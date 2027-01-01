/**
 * @fileoverview Notification Dispatcher (Scheduler/Carteiro)
 * @path supabase/functions/notification-dispatcher/index.ts
 * * ESTRUTURA DE ORQUESTRAÇÃO:
 * --------------------------------------------------------------------------------
 * Este serviço é o CÉREBRO da fila. Ele varre o banco em busca de tarefas.
 * * 1. OBJETIVO: Mover registros 'pending' para 'processing' e chamar o Gateway, que
 * trava cada um em 'sending' antes de enviar (`notification-gateway/index.ts`).
 * 2. GATILHO (CRON JOB):
 * Deve ser configurado no Supabase para rodar a cada 1 minuto, autenticando
 * via assinatura HMAC (ver bloco de setup abaixo) — NÃO com a chave secreta da Supabase.
 * * 3. SEGURANÇA: A autenticação do chamador (o cron) é validada de forma
 * centralizada pelo wrapper `withSecurity` (`_shared/server.ts`), através do
 * campo `requiresHmac` configurado em `_shared/registry.ts` para esta função.
 * Este arquivo não confere a assinatura do cron — isso vive em `_shared/hmac.ts`
 * (`verifyHmacSignature`), reaproveitável por qualquer outra função.
 * Na saída, ele ASSINA a chamada ao Gateway (`notify:` do SIGNING_SECRET,
 * `_shared/internal-signature.ts`, item 3.2 abaixo); o corpo leva só o `id`.
 * A chave é a única dos jobs do cron (`CRON_SIGNING_SECRET`) e nunca trafega
 * em texto: o chamador manda um `x-timestamp` e uma `x-signature` (HMAC-SHA256
 * de `cron:v1|notification-dispatcher|<timestamp>`), e a função recalcula e
 * compara em tempo constante, rejeitando timestamps fora de uma janela de
 * 15 s (proteção contra replay).
 * 4. CONCORRÊNCIA: Atualiza status para 'processing' antes de chamar o Gateway,
 * evitando que o mesmo e-mail seja enviado duas vezes se o cron disparar rápido.
 * O Gateway completa com a trava 'processing' -> 'sending': uma chamada repetida
 * a ele não envia de novo.
 * 5. VAZÃO: cada execução processa no máximo `BATCH_LIMIT` itens (o cron roda a
 * cada minuto, então não há motivo pra uma única execução tentar drenar uma
 * fila inteira acumulada), e os disparos ao Gateway rodam em paralelo com um
 * teto de `CONCURRENCY` simultâneos em vez de um `for` sequencial — evita que
 * uma fila grande estoure o tempo limite da Edge Function no meio do loop.
 * --------------------------------------------------------------------------------
 *
 * 6. BANCO [2026-12-31]: a fila é lida por `_shared/notification-hydrate-data.ts` e gravada por
 * `_shared/notification-persist-data.ts`, com o db_edge_worker. A chave secreta fica só no cliente
 * que o alerta recebe e não usa mais: os nomes de produto e parceiro vêm de função do banco.
 *
 * Histórico:
 * - 31/12/2026: comentário da chave secreta corrigido: o alerta não lê mais tabela com ela desde o v227 (v228). Nada muda no funcionamento.
 * - 31/12/2026: fila pela conexão direta, e não mais com a chave secreta. Uma falha ao gravar um e-mail não para os outros (v224).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: notificação que a fila descarta avisa a equipe, como já fazia a que falha no envio (v190).
 * - 25/12/2026: SQL de handle_updated_at e nome do gatilho de notifications iguais aos do banco (v104).
 */

/**
 * SETUP DE INFRAESTRUTURA (rodar uma vez no SQL Editor do projeto):
 *
 * -- Habilita as extensões necessárias (pg_cron e pgcrypto já vêm habilitadas
 * -- por padrão nos projetos Supabase, mas o IF NOT EXISTS torna isso idempotente)
 * CREATE EXTENSION IF NOT EXISTS pg_cron;
 * CREATE EXTENSION IF NOT EXISTS pgcrypto;
 *
 * -- 1. Cria a função que atualiza o timestamp
 * CREATE OR REPLACE FUNCTION public.handle_updated_at()
 *  RETURNS trigger
 *  LANGUAGE plpgsql
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * BEGIN
 *     NEW.updated_at = now();
 *     RETURN NEW;
 * END;
 * $function$;
 * -- EXECUTE: ninguém (só pelos gatilhos)
 *
 * -- 2. Cria o Trigger que liga a função à tabela notifications
 * CREATE TRIGGER trg_updated_at_notifications
 * BEFORE UPDATE ON public.notifications
 * FOR EACH ROW
 * EXECUTE FUNCTION public.handle_updated_at();
 *
 * -- 3. Chave única dos jobs do cron no Vault — rodar só UMA VEZ por projeto
 * --    (os três jobs usam a mesma: ver `_shared/hmac.ts`). O MESMO valor vai
 * --    no Secret `CRON_SIGNING_SECRET` das Edge Functions — Vault e Secrets
 * --    são dois cofres separados, cada um só é lido pelo seu próprio runtime.
 * SELECT vault.create_secret(
 *   '<valor-gerado-aleatoriamente>',
 *   'cron_signing_secret',
 *   'Chave HMAC única dos jobs do cron (CRON_SIGNING_SECRET)'
 * );
 *
 * -- 3.5. Guarda a URL do PRÓPRIO projeto no Vault -- rodar só UMA VEZ por
 * --      projeto (pule este passo se já criou esse mesmo segredo pra outro
 * --      cron, ex: `resolver-geo-login-history` em `log-access/index.ts` --
 * --      os três jobs do cron reaproveitam o MESMO `project_self_url`). Existe pra
 * --      corrigir um bug real que já aconteceu: alguém copia este SQL de
 * --      um ambiente pro outro e esquece de trocar a URL cravada no
 * --      comando do cron -- o cron dispara normalmente, só que contra o
 * --      projeto ERRADO, silenciosamente. Com a URL vinda do Vault,
 * --      corrigir um ambiente errado vira 1 UPDATE aqui, não caçar string
 * --      duplicada em N crons.
 * SELECT vault.create_secret(
 *   'https://<REF-DESTE-PROJETO>.supabase.co',  -- ver em Project Settings → API
 *   'project_self_url',
 *   'URL pública deste MESMO projeto -- usada pelos crons pra chamar suas próprias Edge Functions'
 * );
 *
 * -- 4. Agenda o job. O comando calcula, a cada disparo, um timestamp e a
 * --    assinatura HMAC-SHA256 correspondente via pgcrypto — o valor do
 * --    segredo em si nunca aparece em texto puro no comando do job. A URL
 * --    também vem do Vault (item 3.5) -- nunca mais cravada aqui.
 * SELECT cron.schedule(
 * 'processar-notificacoes-pendentes',
 * '* * * * *', -- Roda a cada minuto
 * $$
 * WITH params AS (
 *   SELECT
 *     extract(epoch FROM now())::bigint::text AS ts,
 *     (SELECT decrypted_secret FROM vault.decrypted_secrets
 *      WHERE name = 'cron_signing_secret') AS secret,
 *     (SELECT decrypted_secret FROM vault.decrypted_secrets
 *      WHERE name = 'project_self_url') AS base_url
 * )
 * SELECT net.http_post(
 *   url := p.base_url || '/functions/v1/notification-dispatcher',
 *   headers := jsonb_build_object(
 *     'Content-Type', 'application/json',
 *     'x-timestamp', p.ts,
 *     'x-signature', encode(hmac('cron:v1|notification-dispatcher|' || p.ts, p.secret, 'sha256'), 'hex')
 *   ),
 *   body := '{}'::jsonb
 * )
 * FROM params p;
 * $$
 * );
 *
 * Para atualizar um job já existente sem perder o histórico de execuções,
 * usar `cron.alter_job(job_id := <id>, command := $$ ... $$)` em vez de
 * apagar e recriar com `cron.schedule`.
 */

/**
 * FUNÇÃO DE LOG PADRONIZADA
 * Centraliza o rastreio do pipeline respeitando a flag DEBUG_MODE.
 */
import { debugLog } from "../_shared/logger.ts";

import { createClient } from '../_shared/deps/supabase.ts'
import { serve } from "../_shared/deps/http.ts";
import { withSecurity } from "../_shared/server.ts";
import { signInternalCall } from "../_shared/internal-signature.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";
import { alertDeadLetter } from "../_shared/dead-letter-alert.ts";
import { isNotificationDead, loadPendingNotifications, type QueuedNotification } from "../_shared/notification-hydrate-data.ts";
import { markNotificationProcessing, nextAttempt, saveNotificationFailure } from "../_shared/notification-persist-data.ts";

// Teto de itens processados por execução do cron (roda a cada minuto —
// não faz sentido uma única chamada tentar drenar uma fila acumulada inteira).
const BATCH_LIMIT = 30;
// Teto de disparos simultâneos ao notification-gateway (evita tanto serializar
// tudo quanto abrir uma rajada descontrolada de requisições).
const CONCURRENCY = 5;

/** Executa `worker` sobre `items` respeitando um teto de concorrência. */
async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  const executing: Promise<void>[] = [];
  for (const item of items) {
    const p = worker(item).then(() => {
      executing.splice(executing.indexOf(p), 1);
    });
    executing.push(p);
    if (executing.length >= limit) {
      await Promise.race(executing);
    }
  }
  await Promise.all(executing);
}

serve(withSecurity('notification-dispatcher', async (req: Request) => {
  // 1. REGISTRO DE ACESSO:
  debugLog("1. --- DISPATCHER INICIADO ---");

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    getSupabaseSecretKey()
  );

  /**
   * Grava a tentativa que falhou e, se era a última, avisa a equipe. Se o gateway já deu a notificação como perdida, ele já
   * avisou, e o alerta não sai duas vezes. Nunca lança: a falha de uma notificação não para as outras.
   */
  async function handleFailure(task: QueuedNotification, error: string, alertError: string): Promise<void> {
    try {
      const attempt = nextAttempt(task);
      const alerted = attempt.dead && (await isNotificationDead(task.id));
      await saveNotificationFailure(task.id, attempt, error);
      if (attempt.dead && !alerted) {
        await alertDeadLetter(supabase, task, attempt.attempts, alertError, "notification-dispatcher");
      }
    } catch (caught: unknown) {
      debugLog(`7.1. Falha ao gravar a tentativa do ID ${task.id}:`, caught);
    }
  }

  try {
    // 2. BUSCA DE REGISTROS PENDENTES NA FILA QUENTE (com teto por execução —
    //    o cron roda a cada minuto, então não há motivo pra uma única execução
    //    tentar engolir uma fila inteira acumulada):
    debugLog("2. Buscando notificações pendentes...");
    const tasks = await loadPendingNotifications(BATCH_LIMIT);

    // 🚨 CORREÇÃO: Usando a variável 'tasks' corretamente
    if (tasks.length === 0) {
      debugLog("3. Nenhuma pendência encontrada.");
      return { status: 200, data: { message: "Sem pendências" } };
    }

    debugLog(`4. Encontrei ${tasks.length} itens. Iniciando disparo com concorrência ${CONCURRENCY}.`);

    // 3. PROCESSAMENTO COM CONCORRÊNCIA CONTROLADA:
    async function processTask(task: QueuedNotification): Promise<void> {
      debugLog(`5. Processando ID: ${task.id}`);

      // 3.1. LOCK DE SEGURANÇA (atômico, 2026-12-05): só trava se AINDA estiver 'pending'. Duas
      // rodadas sobrepostas (ou uma chamada repetida) não pegam o mesmo item: a segunda não acha
      // linha para travar e pula, então o e-mail não sai duas vezes.
      let claimed: boolean;
      try {
        claimed = await markNotificationProcessing(task.id);
      } catch (updateError: unknown) {
        debugLog(`6. Falha ao travar o ID ${task.id}:`, updateError);
        return;
      }
      if (!claimed) {
        debugLog(`6. ID ${task.id} já foi pego por outra rodada; pulando.`);
        return;
      }

      // 3.2. ACIONAMENTO DO GATEWAY:
      // [2026-12-17]: a chamada vai assinada com o SIGNING_SECRET e o prefixo `notify:`
      // (`_shared/internal-signature.ts`), cobrindo a hora e o corpo. Nenhum segredo vai no
      // cabeçalho (nem a service role: o gateway roda com verify_jwt desligado).
      // O corpo leva só o `id`: o gateway lê destinatário, assunto e conteúdo do banco, então
      // nenhum dado do cliente trafega na chamada.
      try {
        const gatewayBody = JSON.stringify({ id: task.id });
        const response = await fetch(
          `${Deno.env.get("SUPABASE_URL")}/functions/v1/notification-gateway`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(await signInternalCall("notify", gatewayBody)),
            },
            body: gatewayBody,
          }
        );

        if (!response.ok) {
          const errorText = await response.text();
          debugLog(`7. Falha no Gateway para ID ${task.id}:`, errorText);

          // 🚨 CONTROLE DE RETENTATIVAS CORRIGIDO
          await handleFailure(task, `Dispatcher HTTP Error: ${response.status} - ${errorText}`, `O envio respondeu HTTP ${response.status}`);
        } else {
          debugLog(`8. Gateway confirmou o envio do ID: ${task.id}`);
        }

      } catch (caught: unknown) {
        const networkError = caught as Error;
        debugLog(`7. Erro de rede ao chamar Gateway para ID ${task.id}:`, networkError);

        // 🚨 CONTROLE DE RETENTATIVAS PARA FALHA DE REDE CORRIGIDO
        await handleFailure(task, `Dispatcher Network Error: ${networkError.message}`, `Falha de rede: ${networkError.message}`);
      }
    }

    await runWithConcurrency(tasks, CONCURRENCY, processTask);

    return { status: 200, data: { message: "Processamento finalizado" } };

  } catch (caught: unknown) {
    const e = caught as Error;
    debugLog("8. ERRO CRÍTICO NO DISPATCHER:", e);
    return { status: 500, data: { error: "Erro no processamento" } };
  }
}));