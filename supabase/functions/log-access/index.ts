/**
 * @fileoverview Resolvedor de Geo Pendente para login_history (Cron Worker)
 * @path supabase/functions/log-access/index.ts
 *
 * ============================================================================
 * [HISTÓRICO — POR QUE ESSE ARQUIVO MUDOU DE FUNÇÃO]
 * ============================================================================
 * Até 2026-09-17, esta pasta (`log-access`) era o endpoint de telemetria/
 * auditoria chamado pelo front-end do backoffice: JWT do Google Auth,
 * allowlist de eventos, rate-limit, staff-check antes de gravar
 * `login_history`. Essa responsabilidade foi migrada para a RPC Postgres
 * `public.log_access_event` (chamada via `supabase.rpc(...)`, autenticada
 * pela própria sessão do PostgREST — sem precisar de uma Edge Function no
 * meio do caminho, já que a RPC lê `current_setting('request.headers')` e
 * `auth.email()` diretamente. Ver migration
 * `20260917120000_create_log_access_event_rpc.sql`).
 *
 * Com o slug de ingestão liberado, esta pasta foi REAPROVEITADA para
 * hospedar o worker de geo — em vez de criar uma Edge Function nova do zero
 * só para isso. O nome ficou "historicamente errado" (não faz mais log de
 * acesso, resolve geo pendente de `login_history`), mas evita manter duas
 * functions deployadas quando uma já estava disponível e livre. Se isso
 * confundir no futuro, dá pra renomear a pasta/slug — mas troque o
 * `registry.ts`, o secret HMAC e o `cron.schedule` junto (ver script de
 * setup abaixo).
 *
 * ============================================================================
 * [O QUE ESTE WORKER FAZ]
 * ============================================================================
 * A RPC `log_access_event` grava `country` a partir do header `cf-ipcountry`
 * (a Cloudflare da própria Supabase entrega de graça em toda requisição ao
 * BANCO; nas Edge Functions esse header não chega — ver
 * `_shared/infrastructure.ts`, item 4, correção de 2026-12-16),
 * mas NUNCA recebe `cf-ipcity`/`cf-region` (exigiria um plano Cloudflare que
 * não controlamos, já que é a CDN da Supabase, não a nossa). Por isso toda
 * linha nasce com `city = 'N/A'`.
 *
 * Este worker varre periodicamente as linhas com `city = 'N/A'`, resolve o
 * geo via `ip-api.com` (mesmo fallback externo que `_shared/infrastructure.ts`
 * sempre teve) e atualiza o banco — de forma DURÁVEL: se uma execução falhar
 * ou a instância for reciclada no meio do caminho, a linha continua "N/A" e
 * é pega de novo na próxima execução do cron. Nenhuma linha fica presa
 * esperando um `waitUntil` que pode não terminar a tempo.
 *
 * ============================================================================
 * [SEGURANÇA: MESMO MOLDE DO notification-dispatcher]
 * ============================================================================
 * Chamador é o `pg_cron` — não pode guardar segredo em texto no comando SQL
 * (`select * from cron.job` expõe qualquer coisa escrita ali). Por isso a
 * autenticação é HMAC (`requiresHmac` em `registry.ts`, `enforcement:
 * 'wrapper'` — o `server.ts` já valida a assinatura ANTES do handler rodar,
 * usando `_shared/hmac.ts`/`verifyHmacSignature`, o segredo lido do Supabase
 * Vault no lado do cron). Este arquivo não faz nenhuma checagem de auth
 * própria — é tudo centralizado no wrapper, igual ao `notification-dispatcher`.
 * O antigo mecanismo `staff-google-auth` (JWT do Google Auth) que esta rota
 * usava até 2026-09-17 foi REMOVIDO por completo — não sobra nenhum código
 * de autenticação de usuário aqui.
 *
 * ============================================================================
 * [DESATIVADO — 2026-11-29]
 * ============================================================================
 * A consulta de cidade/estado no ip-api.com foi desligada (`_shared/infrastructure.ts`, item 4):
 * o plano gratuito não pode ser usado comercialmente. Este worker agora só responde que está
 * desativado, sem ler o banco. O cron `resolver-geo-login-history` pode ser removido em cada
 * ambiente (SQL Editor): SELECT cron.unschedule('resolver-geo-login-history');
 * Para religar com um serviço PAGO: voltar a resolver as linhas com `city = 'N/A'` (código antigo
 * no histórico do git) e reagendar o cron com o setup abaixo.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Claude
 */

/**
 * SETUP DE INFRAESTRUTURA (rodar uma vez no SQL Editor do projeto -- em
 * cada ambiente separadamente; nenhum passo aqui roda automaticamente por
 * deploy).
 *
 * [NOTA -- 2026-09-28]: este bloco antes só apontava pra um arquivo solto
 * (`login_geo_resolver_cron_setup.sql`) entregue fora do repositório e
 * nunca versionado -- foi exatamente essa falta de um template canônico
 * que, na prática, levou alguém a copiar o comando já rodado de OUTRO
 * projeto (com a URL de destino já cravada) em vez de partir de um
 * template limpo, deixando o cron de homologação apontando pro projeto
 * errado por semanas sem nenhum erro visível. O setup completo agora vive
 * aqui, com a URL sempre vinda do Vault (nunca cravada em texto).
 *
 * -- 1. Garante a extensão (pg_cron já vem habilitada por padrão nos
 * --    projetos Supabase, mas IF NOT EXISTS torna isso idempotente)
 * CREATE EXTENSION IF NOT EXISTS pg_cron;
 *
 * -- 2. Guarda o segredo HMAC no Vault (o MESMO valor deve ser configurado
 * --    como env var `LOGIN_GEO_RESOLVER_SECRET` desta Edge Function via
 * --    `supabase secrets set` ou o painel -- Vault e Secrets de Function
 * --    são dois cofres separados, cada um só é lido pelo seu próprio
 * --    runtime)
 * SELECT vault.create_secret(
 *   '<valor-gerado-aleatoriamente>',
 *   'login_geo_resolver_secret',
 *   'Segredo HMAC para autenticar o cron do resolvedor de geo (log-access)'
 * );
 *
 * -- 2.5. Guarda a URL do PRÓPRIO projeto no Vault -- rodar só UMA VEZ por
 * --      projeto (pule este passo se já criou esse mesmo segredo pro
 * --      `notification-dispatcher` -- os dois crons reaproveitam o MESMO
 * --      `project_self_url`, ver `notification-dispatcher/index.ts` para
 * --      o racional completo).
 * SELECT vault.create_secret(
 *   'https://<REF-DESTE-PROJETO>.supabase.co',  -- ver em Project Settings → API
 *   'project_self_url',
 *   'URL pública deste MESMO projeto -- usada pelos crons pra chamar suas próprias Edge Functions'
 * );
 *
 * -- 3. Agenda o job. Roda a cada 5 minutos, calcula a assinatura HMAC na
 * --    hora (o segredo em si nunca aparece em texto puro no comando), e
 * --    monta a URL a partir do Vault (item 2.5) -- nunca cravada aqui.
 * SELECT cron.schedule(
 *   'resolver-geo-login-history',
 *   '*\/5 * * * *',
 *   $$
 *   WITH params AS (
 *     SELECT
 *       extract(epoch FROM now())::bigint::text AS ts,
 *       (SELECT decrypted_secret FROM vault.decrypted_secrets
 *        WHERE name = 'login_geo_resolver_secret') AS secret,
 *       (SELECT decrypted_secret FROM vault.decrypted_secrets
 *        WHERE name = 'project_self_url') AS base_url
 *   )
 *   SELECT net.http_post(
 *     url := p.base_url || '/functions/v1/log-access',
 *     headers := jsonb_build_object(
 *       'Content-Type', 'application/json',
 *       'x-timestamp', p.ts,
 *       'x-signature', encode(hmac(p.ts, p.secret, 'sha256'), 'hex')
 *     ),
 *     body := '{}'::jsonb
 *   )
 *   FROM params p;
 *   $$
 * );
 *
 * Para atualizar um job já existente sem perder o histórico de execuções,
 * usar `cron.alter_job(job_id := <id>, command := $$ ... $$)` em vez de
 * apagar e recriar com `cron.schedule`.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withSecurity } from "../_shared/server.ts";
import { debugLog } from "../_shared/logger.ts";

// [DESATIVADO 2026-11-29] Sem consulta de cidade/estado (ip-api gratuito não pode ser usado
// comercialmente): responde na hora, sem ler nem gravar o banco.
serve(withSecurity('log-access', async (_req: Request) => {
  debugLog("[log-access] Resolvedor de geo desativado (sem serviço de geolocalização contratado).");
  return { status: 200, data: { message: "geo_cidade_estado_desativado" } };
}));
