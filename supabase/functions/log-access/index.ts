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
 * `registry.ts` e o `cron.schedule` junto (o nome da função entra na assinatura do cron) (ver script de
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
 * geo com `resolveGeoFallback` (`_shared/infrastructure.ts`, item 3: ipgeolocation.io,
 * secret `IP_GEOLOCATION_API_KEY`) e
 * atualiza o banco — de forma DURÁVEL: se uma execução falhar ou a instância
 * for reciclada no meio do caminho, a linha continua "N/A" e é pega de novo na
 * próxima execução do cron. Visitas, simulações e consentimentos NÃO passam por
 * aqui: são resolvidos na própria gravação (`captureInfrastructure`).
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
 * [HISTÓRICO DO GEO]
 * ============================================================================
 * De 2026-11-29 a 2026-12-17 ficou desativado: o serviço anterior (gratuito) não
 * podia ser usado comercialmente. Religado em 2026-12-17 com o ipgeolocation.io
 * (plano gratuito com uso comercial permitido pelos termos). Sem a chave
 * `IP_GEOLOCATION_API_KEY`, nenhuma linha é resolvida (continuam "N/A").
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Claude
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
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
 * -- 2. Chave única dos jobs do cron no Vault (`cron_signing_secret`, o MESMO
 * --    valor do Secret `CRON_SIGNING_SECRET`): só se ainda não existir — o
 * --    comando de criação está em `notification-dispatcher/index.ts`, item 3.
 * --    A assinatura inclui o nome da função (ver `_shared/hmac.ts`).
 *
 * -- 2.5. Guarda a URL do PRÓPRIO projeto no Vault -- rodar só UMA VEZ por
 * --      projeto (pule este passo se já criou esse mesmo segredo pro
 * --      `notification-dispatcher` -- os três jobs do cron reaproveitam o MESMO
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
 *        WHERE name = 'cron_signing_secret') AS secret,
 *       (SELECT decrypted_secret FROM vault.decrypted_secrets
 *        WHERE name = 'project_self_url') AS base_url
 *   )
 *   SELECT net.http_post(
 *     url := p.base_url || '/functions/v1/log-access',
 *     headers := jsonb_build_object(
 *       'Content-Type', 'application/json',
 *       'x-timestamp', p.ts,
 *       'x-signature', encode(hmac('cron:v1|log-access|' || p.ts, p.secret, 'sha256'), 'hex')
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

import { createClient } from "../_shared/deps/supabase.ts";
import { serve } from "../_shared/deps/http.ts";
import { withSecurity } from "../_shared/server.ts";
import { resolveGeoFallback } from "../_shared/infrastructure.ts";
import { debugLog } from "../_shared/logger.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

// Teto de linhas processadas por execução (roda a cada 5 min — não precisa
// tentar drenar uma fila acumulada inteira numa única chamada).
const BATCH_LIMIT = 30;
// Teto de consultas simultâneas ao serviço de geo (mesmo espírito do
// notification-dispatcher: nem serializa tudo, nem estoura em rajada).
const CONCURRENCY = 5;

const supabaseAdmin = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey());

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

serve(
  withSecurity("log-access", async (_req: Request) => {
    debugLog("1. --- GEO RESOLVER (slug log-access) INICIADO ---");

    // Filtra por `city`, não por `country` — o país já vem do `cf-ipcountry`
    // no insert (ver `log_access_event` na migration). O que fica pendente é
    // cidade/estado.
    const { data: pending, error: fetchError } = await supabaseAdmin
      .from("login_history")
      .select("id, ip_address")
      .eq("city", "N/A")
      .order("created_at", { ascending: true })
      .limit(BATCH_LIMIT);

    if (fetchError) {
      debugLog("Erro ao buscar linhas pendentes:", fetchError);
      return { status: 500, data: { error: "fetch_failed" } };
    }

    if (!pending || pending.length === 0) {
      debugLog("Nenhuma linha com geo pendente.");
      return { status: 200, data: { message: "sem_pendencias" } };
    }

    debugLog(`Encontradas ${pending.length} linhas pendentes. Resolvendo com concorrência ${CONCURRENCY}.`);

    let resolved = 0;
    let stillPending = 0;

    await runWithConcurrency(pending as { id: string | number; ip_address: string }[], CONCURRENCY, async (row) => {
      const geo = await resolveGeoFallback(row.ip_address);

      if (!geo) {
        // Continua "N/A" — pega de novo na próxima execução do cron.
        stillPending++;
        return;
      }

      const { error: updateError } = await supabaseAdmin
        .from("login_history")
        .update({ country: geo.country, state: geo.state, city: geo.city })
        .eq("id", row.id);

      if (updateError) {
        debugLog(`Falha ao atualizar geo da linha ${row.id}:`, updateError);
        stillPending++;
        return;
      }

      resolved++;
    });

    debugLog(`Concluído: ${resolved} resolvidas, ${stillPending} ainda pendentes.`);
    return { status: 200, data: { resolved, still_pending: stillPending } };
  }),
);
