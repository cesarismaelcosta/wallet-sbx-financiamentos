/**
 * @fileoverview Notificações: tudo o que as Edge Functions de e-mail GRAVAM na fila e no histórico
 * @path supabase/functions/_shared/notification-persist-data.ts
 *
 * É o par de gravação do `notification-hydrate-data.ts`, como o `persist-data.ts` é do `hydrate-data.ts` da jornada. Usa a conexão
 * direta (`_shared/db.ts`, usuário `db_edge_worker`). A chave secreta do Supabase não tem acesso a estas tabelas. As permissões
 * estão no cabeçalho do `notification-hydrate-data.ts`.
 *
 * Situação do e-mail na fila (`notification_outbox.status`), e quem muda:
 *  1. `pending`: entrou na fila (`queueNotification`);
 *  2. `processing`: o dispatcher reservou (`markNotificationProcessing`);
 *  3. `sending`: o gateway travou para enviar (`claimNotificationForSending`);
 *  4. enviado: sai da fila e vai para `notifications` (`archiveSentNotification`);
 *  5. falhou: volta para `pending`, ou `dead_letter` se acabaram as tentativas (`saveNotificationFailure`).
 *
 * Quem usa: `notification-dispatcher`, `notification-gateway`, `_shared/alert.ts` e `_shared/backoffice-access-email.ts`.
 * Dois lugares põem e-mail na fila sem passar por aqui: o `financial-gateway/persist-data.ts`, porque o e-mail entra na mesma
 * transação da simulação (ou grava tudo, ou nada), e o `_shared/screening-email.ts`, que tem a gravação dele.
 *
 * Todas lançam se o banco falhar. Quem chama decide o que fazer.
 *
 * -------------------------------------------------------------------------
 * [RPC] archive_sent_notification: passa o e-mail enviado da fila para o histórico, numa operação só
 * -------------------------------------------------------------------------
 * O db_edge_worker não apaga linha de nenhuma tabela nem tem acesso a `notifications`; por isso é uma função do banco.
 *
 * create or replace function public.archive_sent_notification(p_id uuid)
 *  returns boolean
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * begin
 *   -- Uma operação só: se a gravação no histórico falhar, a linha continua na fila
 *   with sent as (
 *     delete from public.notification_outbox
 *      where id = p_id
 *        and status = 'sending'
 *     returning *
 *   )
 *   insert into public.notifications
 *     (id, context_type, visit_id, visit_update_id, simulation_id, simulation_update_id, channel, template_slug,
 *      recipient_type, recipient, subject, rendered_content, attachments, raw_payload, status, created_at)
 *   select id, context_type, visit_id, visit_update_id, simulation_id, simulation_update_id, channel, template_slug,
 *          recipient_type, recipient, subject, rendered_content, attachments, raw_payload, 'sent', created_at
 *     from sent;
 *   return found;
 * end;
 * $function$;
 * revoke execute on function public.archive_sent_notification(p_id uuid) from public, anon, authenticated, service_role;
 * grant execute on function public.archive_sent_notification(p_id uuid) to db_edge_worker;
 *
 * Histórico:
 * - 31/12/2026: criação (v224). Antes, cada arquivo gravava nestas tabelas por conta própria, com a chave secreta.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "./db.ts";

/** Imagem do e-mail: `content_id` é o nome usado no HTML (`cid:`) e `storage_path`, o arquivo no bucket `logos`. */
export interface NotificationAttachment {
  content_id: string;
  storage_path: string;
}

/** E-mail interno (alerta ou acesso ao backoffice) a pôr na fila. */
export interface NewNotification {
  context_type: "SYSTEM_ERROR" | "BACKOFFICE_ACCESS";
  template_slug: string;
  /** Um ou mais e-mails, separados por ";". */
  recipient: string;
  subject: string;
  rendered_content: string;
  attachments?: NotificationAttachment[];
  raw_payload: Record<string, unknown>;
  visit_id?: string | null;
  visit_update_id?: string | null;
  simulation_id?: string | null;
  simulation_update_id?: string | null;
}

/** E-mail travado para envio: só o que o gateway usa para mandar. */
export interface ClaimedNotification {
  id: string;
  channel: string;
  recipient: string;
  subject: string | null;
  rendered_content: string | null;
  attachments: NotificationAttachment[] | null;
}

/** Tentativas usadas quando a linha da fila não diz o limite. */
const DEFAULT_MAX_RETRIES = 3;

/** Põe um e-mail interno na fila, como `pending`. Ele sai na próxima rodada do cron, em até um minuto. */
export async function queueNotification(item: NewNotification): Promise<void> {
  await sql`
    INSERT INTO notification_outbox
      (context_type, visit_id, visit_update_id, simulation_id, simulation_update_id, channel, template_slug,
       recipient_type, recipient, subject, rendered_content, attachments, raw_payload, status)
    VALUES
      (${item.context_type}, ${item.visit_id || null}, ${item.visit_update_id || null}, ${item.simulation_id || null},
       ${item.simulation_update_id || null}, 'email', ${item.template_slug}, 'INTERNAL', ${item.recipient}, ${item.subject},
       ${item.rendered_content}, ${(item.attachments ?? null) as never}::jsonb, ${item.raw_payload as never}::jsonb, 'pending')
  `;
}

/**
 * Reserva um e-mail para esta rodada do dispatcher (`pending` → `processing`).
 * Só reserva se ele AINDA estiver `pending`, numa única operação: com duas rodadas ao mesmo tempo, só uma recebe `true`, e o
 * e-mail não sai duas vezes.
 */
export async function markNotificationProcessing(id: string): Promise<boolean> {
  const rows = await sql`
    UPDATE notification_outbox SET status = 'processing', updated_at = now()
    WHERE id = ${id} AND status = 'pending'
    RETURNING id
  `;
  return rows.length > 0;
}

/**
 * Trava o e-mail para envio (`processing` → `sending`) e devolve o conteúdo dele, na mesma operação.
 * `null`: outra chamada já travou, ou ele não está mais em `processing`. Nesse caso o gateway não envia.
 */
export async function claimNotificationForSending(id: string): Promise<ClaimedNotification | null> {
  const [row] = (await sql`
    UPDATE notification_outbox SET status = 'sending', updated_at = now()
    WHERE id = ${id} AND status = 'processing'
    RETURNING id, channel, recipient, subject, rendered_content, attachments
  `) as unknown as ClaimedNotification[];
  return row ?? null;
}

/**
 * Passa o e-mail enviado da fila para o histórico (`archive_sent_notification`, no cabeçalho). Ou faz as duas coisas, ou nenhuma.
 * `false`: ele não estava em `sending`, e nada mudou.
 */
export async function archiveSentNotification(id: string): Promise<boolean> {
  const [row] = (await sql`SELECT public.archive_sent_notification(${id}::uuid) AS result`) as unknown as { result: boolean }[];
  return row?.result === true;
}

/**
 * Anota na fila que o e-mail foi enviado, mas não foi para o histórico. A situação continua `sending`, de propósito: ninguém reenvia
 * o que está em `sending`, então o cliente não recebe duas vezes, e a linha fica como prova do envio.
 */
export async function saveArchiveFailure(id: string, reason: string): Promise<void> {
  await sql`UPDATE notification_outbox SET error_message = ${`Enviada; falha ao arquivar: ${reason}`}, updated_at = now() WHERE id = ${id}`;
}

/** Conta mais uma tentativa que falhou: quantas já foram e se era a última (`dead`). Só calcula, não grava. */
export function nextAttempt(item: { retry_count?: number | null; max_retries?: number | null }): { attempts: number; dead: boolean } {
  const attempts = (item.retry_count || 0) + 1;
  return { attempts, dead: attempts >= (item.max_retries || DEFAULT_MAX_RETRIES) };
}

/** Grava a tentativa que falhou, com o motivo: volta para `pending`, para tentar de novo, ou vira `dead_letter`, se era a última. */
export async function saveNotificationFailure(id: string, attempt: { attempts: number; dead: boolean }, error: string): Promise<void> {
  await sql`
    UPDATE notification_outbox
    SET status = ${attempt.dead ? "dead_letter" : "pending"}, retry_count = ${attempt.attempts}, error_message = ${error}, updated_at = now()
    WHERE id = ${id}
  `;
}
