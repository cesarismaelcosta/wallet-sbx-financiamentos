/**
 * @fileoverview Screening — busca diária de lotes (cron)
 * @path supabase/functions/screening-daily/index.ts
 *
 * Dois usos, os dois com assinatura HMAC:
 * - pg_cron uma vez por dia (corpo `{}`): abre a execução (todas as buscas ativas, "system") e roda a
 *   1ª etapa da busca em segundo plano (`_shared/screening-run.ts`). Modo: domingo (horário de
 *   Brasília) = busca completa (`full`, relê todos os lotes); demais dias = diária (`incremental`,
 *   só lotes novos, habilitados e vencidos);
 * - continuação (corpo `{ "run_id": "<uuid>" }`): a etapa anterior (desta função ou do `screening-run`)
 *   pede a próxima quando o tempo da etapa acaba. Execução que não está rodando: só encerra.
 * Responde na hora (202) com o id da execução.
 *
 * Segurança: assinatura HMAC (headers `x-timestamp` + `x-signature`), validada pelo wrapper
 * `withSecurity` (`requiresHmac: 'SCREENING_DAILY_SECRET'` em `_shared/registry.ts`), mesmo molde do
 * `notification-dispatcher`. O segredo nunca trafega nem aparece no comando do cron.
 * `verify_jwt = false` no `supabase/config.toml` (o cron não manda JWT).
 *
 * Respostas: 202 `{ run_id }` · 400 `{ error: "invalid_run_id" }` ·
 * 409 `{ error: "run_in_progress", running_since }` · 409 `{ error: "scheduled_already_ran" }` (já houve
 * busca agendada, rodando ou concluída, nas últimas 20 h: chamada repetida não roda de novo) ·
 * 422 `{ error: "no_active_search" }` ·
 * 500 `{ error: "start_failed" }`.
 *
 * -------------------------------------------------------------------------
 * SETUP (uma vez por ambiente, no SQL Editor)
 * -------------------------------------------------------------------------
 * -- 1. Segredo HMAC no Vault (gerado no próprio banco) e o MESMO valor no secret da função
 * --    `SCREENING_DAILY_SECRET` (Edge Functions > Secrets). Vault e Secrets são cofres separados.
 * SELECT vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'screening_daily_secret',
 *   'Segredo HMAC do cron do screening-daily');
 *
 * -- 2. URL do projeto no Vault: só se ainda não existir (os outros crons já usam `project_self_url`).
 * -- SELECT vault.create_secret('https://<REF-DESTE-PROJETO>.supabase.co', 'project_self_url',
 * --   'URL deste projeto, usada pelos crons');
 *
 * -- 3. Agenda: todo dia 09:31 UTC = 06:31 de Brasília (UTC-3, sem horário de verão).
 * --    timeout de 10 s no pg_net: a função responde logo (a busca roda em segundo plano).
 * SELECT cron.schedule(
 *   'screening-daily',
 *   '31 9 * * *',
 *   $$
 *   WITH params AS (
 *     SELECT
 *       extract(epoch FROM now())::bigint::text AS ts,
 *       (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'screening_daily_secret') AS secret,
 *       (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_self_url') AS base_url
 *   )
 *   SELECT net.http_post(
 *     url := p.base_url || '/functions/v1/screening-daily',
 *     headers := jsonb_build_object(
 *       'Content-Type', 'application/json',
 *       'x-timestamp', p.ts,
 *       'x-signature', encode(hmac(p.ts, p.secret, 'sha256'), 'hex')
 *     ),
 *     body := '{}'::jsonb,
 *     timeout_milliseconds := 10000
 *   )
 *   FROM params p;
 *   $$
 * );
 *
 * -- Conferir: SELECT jobid, jobname, schedule FROM cron.job WHERE jobname = 'screening-daily';
 * -- Alterar sem perder o histórico: cron.alter_job(job_id := <id>, schedule := '...').
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withSecurity } from "../_shared/server.ts";
import { debugLog } from "../_shared/logger.ts";
import { continueScreeningRun, runInBackground, startScreeningRun } from "../_shared/screening-run.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Domingo em Brasília = busca completa; demais dias = diária. */
function scheduledMode(): "full" | "incremental" {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(new Date());
  return weekday === "Sun" ? "full" : "incremental";
}

serve(withSecurity("screening-daily", async (req: Request) => {
  // Continuação de uma execução (próxima etapa)
  const body = (await req.json().catch(() => ({}))) as { run_id?: unknown };
  if (body?.run_id !== undefined) {
    const runId = String(body.run_id);
    if (!UUID_RE.test(runId)) return { status: 400, data: { error: "invalid_run_id" } };
    await runInBackground(continueScreeningRun(runId));
    return { status: 202, data: { run_id: runId } };
  }

  const started = await startScreeningRun("schedule", "system", null, scheduledMode());
  if (!started.ok) {
    debugLog(`[screening-daily] Execução não aberta: ${started.error}`);
    if (started.error === "run_in_progress") {
      return { status: 409, data: { error: "run_in_progress", running_since: started.runningSince ?? null } };
    }
    if (started.error === "no_active_search") return { status: 422, data: { error: "no_active_search" } };
    // Já houve busca agendada nas últimas 20 h (migração 20261205390000): chamada repetida não roda de novo
    if (started.error === "scheduled_already_ran") return { status: 409, data: { error: "scheduled_already_ran" } };
    return { status: 500, data: { error: "start_failed" } };
  }

  await runInBackground(continueScreeningRun(started.runId));
  return { status: 202, data: { run_id: started.runId } };
}));
