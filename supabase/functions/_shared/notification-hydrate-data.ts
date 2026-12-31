/**
 * @fileoverview Notificações: tudo o que as Edge Functions LEEM da fila de e-mails e dos destinatários dos alertas
 * @path supabase/functions/_shared/notification-hydrate-data.ts
 *
 * É o par de leitura do `notification-persist-data.ts`, como o `hydrate-data.ts` é do `persist-data.ts` da jornada. Usa a conexão
 * direta (`_shared/db.ts`, usuário `db_edge_worker`). A chave secreta do Supabase não tem acesso a estas tabelas.
 *
 * Quem usa:
 *  - `notification-dispatcher`: pendentes da fila e se o gateway já desistiu de um e-mail;
 *  - `notification-gateway`: tentativas e dados do e-mail que falhou;
 *  - `_shared/alert.ts` e `manage-backoffice-users`: destinatários ativos dos alertas.
 *
 * Todas lançam se o banco falhar. Quem chama decide o que fazer.
 *
 * -------------------------------------------------------------------------
 * [BANCO] Permissões
 * -------------------------------------------------------------------------
 * notification_outbox (fila): o db_edge_worker lê, inclui e altera, e não apaga. Ninguém mais tem acesso direto:
 *   revoke all on table public.notification_outbox from public, anon, authenticated, service_role;
 *   grant select, insert, update on table public.notification_outbox to db_edge_worker;
 * notifications (enviados) e notification_alert_recipients (destinatários): só por função do banco, para todos:
 *   revoke all on table public.notifications, public.notification_alert_recipients from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [RPC] get_active_alert_recipients: só o e-mail e os grupos dos destinatários ativos
 * -------------------------------------------------------------------------
 * create or replace function public.get_active_alert_recipients()
 *  returns jsonb
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select coalesce(
 *            jsonb_agg(jsonb_build_object('email', r.email, 'alert_categories', to_jsonb(r.alert_categories)) order by r.created_at, r.id),
 *            '[]'::jsonb)
 *     from public.notification_alert_recipients r
 *    where r.is_active;
 * $function$;
 * revoke execute on function public.get_active_alert_recipients() from public, anon, authenticated, service_role;
 * grant execute on function public.get_active_alert_recipients() to db_edge_worker;
 *
 * Histórico:
 * - 31/12/2026: criação (v224). Antes, cada arquivo lia estas tabelas por conta própria, com a chave secreta.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "./db.ts";

/** E-mail da fila, sem o conteúdo: o que é preciso para tentar enviar, contar as tentativas e avisar a equipe se ele se perder. */
export interface QueuedNotification {
  id: string;
  recipient: string | null;
  template_slug: string | null;
  retry_count: number | null;
  max_retries: number | null;
  visit_id: string | null;
  visit_update_id: string | null;
  simulation_id: string | null;
  simulation_update_id: string | null;
  raw_payload: { alert_key?: unknown } | null;
}

/** Destinatário ativo dos alertas, com os grupos que ele recebe (`alert-catalog.ts`). */
export interface AlertRecipient {
  email: string;
  alert_categories: string[] | null;
}

/**
 * E-mails que esperam envio, do mais antigo para o mais novo, até `limit` por vez.
 * Só lê: quem reserva cada um é `markNotificationProcessing`, porque duas rodadas do cron podem ler a mesma lista.
 */
export async function loadPendingNotifications(limit: number): Promise<QueuedNotification[]> {
  return (await sql`
    SELECT id, recipient, template_slug, retry_count, max_retries, visit_id, visit_update_id, simulation_id, simulation_update_id, raw_payload
    FROM notification_outbox
    WHERE status = 'pending'
    ORDER BY created_at
    LIMIT ${limit}
  `) as unknown as QueuedNotification[];
}

/** Um e-mail da fila, em qualquer situação. `null` se ele não está mais lá (já foi enviado e arquivado) ou nunca existiu. */
export async function loadNotification(id: string): Promise<QueuedNotification | null> {
  const [row] = (await sql`
    SELECT id, recipient, template_slug, retry_count, max_retries, visit_id, visit_update_id, simulation_id, simulation_update_id, raw_payload
    FROM notification_outbox
    WHERE id = ${id}
  `) as unknown as QueuedNotification[];
  return row ?? null;
}

/**
 * O envio já desistiu deste e-mail (`dead_letter`)?
 * O dispatcher pergunta antes de avisar a equipe: se o gateway já desistiu, ele já avisou, e o alerta não sai duas vezes.
 */
export async function isNotificationDead(id: string): Promise<boolean> {
  const [row] = (await sql`SELECT status FROM notification_outbox WHERE id = ${id}`) as unknown as { status: string }[];
  return row?.status === "dead_letter";
}

/**
 * Destinatários ativos dos alertas, do cadastro mais antigo para o mais novo. Lista vazia: ninguém ativo.
 * Vem da função `get_active_alert_recipients` (cabeçalho), que devolve só o e-mail e os grupos.
 */
export async function loadActiveAlertRecipients(): Promise<AlertRecipient[]> {
  const [row] = (await sql`SELECT public.get_active_alert_recipients() AS result`) as unknown as { result: AlertRecipient[] | null }[];
  return row?.result ?? [];
}
