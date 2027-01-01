/**
 * @fileoverview Rate Limiting via Postgres (sem infra externa)
 * @path supabase/functions/_shared/rate-limit.ts
 *
 * SETUP DE INFRAESTRUTURA (rodar uma vez no SQL Editor de CADA ambiente --
 * dev, homologação e produção -- pra manter os ambientes em sincronia.
 * Não roda automaticamente por deploy nenhum -- é responsabilidade manual):
 *
 * -- =============================================================================
 * -- Rate Limiting (Edge Functions) -- tabela + function
 * -- =============================================================================
 * -- Chamado pela API REST (PostgREST) com a service_role -- ver
 * -- [FIX 2026-09-29 v2] abaixo. NÃO usa o db_edge_worker nem o DB_POOLER_URL;
 * -- não cria nenhum role novo, nenhum secret novo.
 * --
 * -- Design: 1 linha por par (função, IP), sobrescrita a cada janela de tempo,
 * -- não 1 linha por requisição -- o tamanho da tabela cresce com o número de
 * -- pares distintos, não com o volume de tráfego.
 *
 * create table if not exists public.edge_rate_limits (
 *   bucket_key text primary key,
 *   window_start timestamptz not null default now(),
 *   request_count integer not null default 1
 * );
 *
 * -- RLS habilitado sem nenhuma policy: bloqueia por padrão qualquer acesso
 * -- via PostgREST (anon/authenticated), mesmo que alguém conceda grant por
 * -- engano no futuro. A service_role (quem chama a RPC) tem BYPASSRLS; o que
 * -- a barra nas tabelas é a falta de permissão (v225).
 * alter table public.edge_rate_limits enable row level security;
 * -- [20261123110000]: política explícita negando o navegador (tira o aviso
 * -- "RLS Enabled No Policy"; o efeito é o mesmo de antes):
 * create policy "Sem_Acesso_Direto" on public.edge_rate_limits
 *   as restrictive for all to anon, authenticated using (false) with check (false);
 *
 * -- =============================================================================
 * -- Log de bloqueios (auditoria) -- NÃO manda alerta, só registra pra não
 * -- jogar fora. Só grava quando a requisição É bloqueada (v_count >
 * -- p_max_requests) -- nunca 1 linha por requisição permitida. 1 linha por
 * -- (bucket, janela realmente estourada), com contador de quantas vezes
 * -- aquele balde bateu 429 naquela janela -- mesmo espírito de
 * -- `edge_rate_limits`, não cresce com o volume de tráfego normal.
 * -- =============================================================================
 * create table if not exists public.edge_rate_limit_blocks (
 *   bucket_key text not null,
 *   window_start timestamptz not null,
 *   blocked_count integer not null default 1,
 *   max_requests integer not null,
 *   window_seconds integer not null,
 *   last_blocked_at timestamptz not null default now(),
 *   primary key (bucket_key, window_start)
 * );
 *
 * alter table public.edge_rate_limit_blocks enable row level security;
 * -- [20261123110000]: política explícita negando o navegador (tira o aviso
 * -- "RLS Enabled No Policy"; o efeito é o mesmo de antes):
 * create policy "Sem_Acesso_Direto" on public.edge_rate_limit_blocks
 *   as restrictive for all to anon, authenticated using (false) with check (false);
 *
 * -- [01/01/2027]: o limite que vale vem da tela Parâmetros (app_settings rate_limit.<função>), pela rate_limit_max; sem
 * -- valor lá, vale o que a Edge Function manda (o do registry.ts). O bloqueio grava o limite que valeu.
 * create or replace function public.rate_limit_max(p_function text, p_default integer)
 *  returns integer
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   -- O da tela Parâmetros, se for número inteiro dentro dos limites da regra; senão, o do código (p_default)
 *   select coalesce((
 *     select (s.value #>> '{}')::integer
 *       from public.app_settings s
 *       join public.app_setting_rules() r on r.key = s.key
 *      where s.key = 'rate_limit.' || p_function
 *        and jsonb_typeof(s.value) = 'number'
 *        and (s.value #>> '{}')::numeric between r.min_value and r.max_value
 *        and (s.value #>> '{}')::numeric = trunc((s.value #>> '{}')::numeric)), p_default)
 * $function$;
 * revoke execute on function public.rate_limit_max(text, integer) from public, anon, authenticated, service_role;
 * grant execute on function public.rate_limit_max(text, integer) to service_role;
 * comment on function public.rate_limit_max(text, integer) is 'Sistema: chamadas por minuto por IP que valem para uma Edge Function: o valor da tela Parâmetros (app_settings rate_limit.<função>) ou, sem ele, o do código. Usada pela check_rate_limit e pelo alerta de limite. Só service_role.';
 *
 * create or replace function public.check_rate_limit(p_bucket_key text, p_max_requests integer, p_window_seconds integer)
 *  returns boolean
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_count integer;
 *   v_window_start timestamptz;
 *   -- Limite que vale: o da tela Parâmetros para a função (início da chave, antes do ":"), ou o que a Edge Function mandou
 *   v_max integer := public.rate_limit_max(split_part(p_bucket_key, ':', 1), p_max_requests);
 * begin
 *   insert into public.edge_rate_limits (bucket_key, window_start, request_count)
 *   values (p_bucket_key, now(), 1)
 *   on conflict (bucket_key) do update set
 *     request_count = case
 *       when public.edge_rate_limits.window_start <= now() - (p_window_seconds || ' seconds')::interval
 *         then 1
 *       else public.edge_rate_limits.request_count + 1
 *     end,
 *     window_start = case
 *       when public.edge_rate_limits.window_start <= now() - (p_window_seconds || ' seconds')::interval
 *         then now()
 *       else public.edge_rate_limits.window_start
 *     end
 *   returning request_count, window_start into v_count, v_window_start;
 *
 *   if v_count > v_max then
 *     -- Só chega aqui quando estoura -- "somente o que estourar jogamos lá".
 *     insert into public.edge_rate_limit_blocks (
 *       bucket_key, window_start, blocked_count, max_requests, window_seconds, last_blocked_at
 *     )
 *     values (p_bucket_key, v_window_start, 1, v_max, p_window_seconds, now())
 *     on conflict (bucket_key, window_start) do update set
 *       blocked_count = public.edge_rate_limit_blocks.blocked_count + 1,
 *       last_blocked_at = now();
 *
 *     return false;
 *   end if;
 *
 *   return true;
 * end;
 * $function$;
 *
 * -- Bloqueios de uma chave (função e IP) na última hora, para o degrau do alerta (`alertRateLimitExceeded`). Sem bloqueio,
 * -- devolve 0 (v225; antes o código lia a tabela direto):
 * create or replace function public.count_rate_limit_blocks(p_bucket_key text)
 *  returns integer
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select coalesce(sum(b.blocked_count), 0)::integer
 *     from public.edge_rate_limit_blocks b
 *    where b.bucket_key = p_bucket_key
 *      and b.last_blocked_at >= now() - interval '1 hour';
 * $function$;
 *
 * -- Permissões: ninguém acessa as tabelas direto, nem a service_role (v225). Ela só
 * -- executa as funções, que são security definer. A limpeza roda como postgres, no
 * -- cron abaixo. anon/authenticated ficam sem acesso nenhum (além do RLS).
 * revoke all on table public.edge_rate_limits, public.edge_rate_limit_blocks from public, anon, authenticated, service_role, db_edge_worker;
 * revoke execute on function public.check_rate_limit(text, integer, integer) from public, anon, authenticated, service_role;
 * grant  execute on function public.check_rate_limit(text, integer, integer) to service_role;
 * revoke execute on function public.count_rate_limit_blocks(text) from public, anon, authenticated, service_role;
 * grant  execute on function public.count_rate_limit_blocks(text) to service_role;
 *
 * -- Limpeza automática: pg_cron já habilitado neste projeto (mesmo
 * -- mecanismo do job de geo do login_history, via a function log-access).
 * -- Roda 1x por dia, apaga linhas de `edge_rate_limits` com mais de 1 dia
 * -- (bem além dos 60s reais de janela hoje -- só margem de segurança
 * -- generosa) e linhas de `edge_rate_limit_blocks` com mais de 90 dias
 * -- (essa é log de auditoria, não contador operacional -- retenção maior
 * -- de propósito; ajuste o intervalo abaixo se quiser outro prazo).
 * -- cron.schedule com um jobname que já existe SUBSTITUI o job antigo
 * -- (seguro rodar de novo, ex: ao replicar em homologação) -- mesmo job,
 * -- agora limpando as duas tabelas.
 * select cron.schedule(
 *   'edge_rate_limits_cleanup',
 *   '0 3 * * *', -- todo dia às 03:00 UTC
 *   $$
 *     delete from public.edge_rate_limits where window_start < now() - interval '1 day';
 *     delete from public.edge_rate_limit_blocks where window_start < now() - interval '90 days';
 *   $$
 * );
 *
 * Chamada via API REST (PostgREST, `supabase.rpc`) -- a function não abre
 * conexão ao pooler. Ver o comentário [FIX 2026-09-29 v2] mais abaixo.
 *
 * Cada bucket (função+IP) é 1 linha só, sobrescrita a cada janela -- o
 * crescimento da tabela é limitado ao número de pares distintos vistos, não
 * ao volume de tráfego. Limpeza das linhas antigas fica a cargo de um job
 * pg_cron diário (ver o `cron.schedule` acima), não deste arquivo.
 *
 * O log de bloqueios (`edge_rate_limit_blocks`) roda inteiro dentro do
 * `check_rate_limit` -- do lado do Deno é uma única chamada RPC por
 * requisição; a function no Postgres é que também grava quando bloqueia.
 * Se a function inteira falhar por qualquer motivo, a checagem é tratada
 * como indisponível (ver [FAIL-CLOSED] abaixo).
 *
 * [FAIL-CLOSED - 2026-10-01]: se a checagem falhar por qualquer motivo (banco
 * fora do ar, timeout de RATE_LIMIT_TIMEOUT_MS, SUPABASE_URL ou chave secreta
 * (`SUPABASE_SECRET_KEYS`, `supabase-keys.ts`)
 * ausentes, falta de grant, etc.), retorna `null` e o wrapper (`server.ts`)
 * RECUSA a requisição com 503. Antes era fail-open (liberava tudo); mudou porque
 * a própria requisição também depende do banco -- liberar não ganhava
 * disponibilidade e tirava a proteção justamente na instabilidade.
 *
 * [ALERTA - 2026-12-23]: chamada barrada gera o alerta `rate_limit_exceeded` (grupo Segurança), por função e
 * IP (`alertRateLimitExceeded`). [29/12/2026]: sai no 1º bloqueio e de novo em 10, 50 e 200 bloqueios na última hora
 * (`ALERT_STEPS`), no máximo um por hora em cada degrau; antes, quem insistia ficava uma hora sem novo aviso. A vez é reservada no banco pela
 * RPC abaixo, que vale para todas as instâncias; usa uma linha de `edge_rate_limits` com a chave
 * `alert:<função>:<ip>` (do 2º degrau em diante, `alert:<função>:<ip>:<degrau>`) (a limpeza diária já a apaga) e não grava em `edge_rate_limit_blocks`:
 *
 * -- versão 1, no baseline (incorporou a 20261223180000)
 * -- devolve true = pode mandar; false = já houve alerta na última hora
 * -- categoria nova (`category-types.ts`) e webhook da FlowCredi também a chamam, pelo
 * -- `sql` (db_edge_worker), que não tem acesso à tabela; por isso é security definer
 * CREATE OR REPLACE FUNCTION public.claim_rate_limit_alert(p_bucket_key text)
 *  RETURNS boolean
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * begin
 *   insert into public.edge_rate_limits (bucket_key, window_start, request_count)
 *   values ('alert:' || p_bucket_key, now(), 1)
 *   on conflict (bucket_key) do update set window_start = now(), request_count = 1
 *     where public.edge_rate_limits.window_start <= now() - interval '1 hour';
 *   return found;
 * end;
 * $function$;
 * revoke execute on function public.claim_rate_limit_alert(text) from public, anon, authenticated;
 * grant execute on function public.claim_rate_limit_alert(text) to db_edge_worker, service_role;
 *
 * Histórico:
 * - 01/01/2027: o limite de cada Edge Function muda na tela Parâmetros (`rate_limit.<função>` na `app_settings`): a
 *   `check_rate_limit` usa a `rate_limit_max`, e o alerta mostra o limite que valeu (não o do código).
 * - 31/12/2026: as duas tabelas ficam sem acesso direto, nem pela chave secreta: `check_rate_limit` passa a security definer e os
 *   bloqueios da hora vêm de `count_rate_limit_blocks` (v225). Limites, mensagens e alertas não mudam.
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: aviso de novo quando a pessoa insiste (10, 50 e 200 bloqueios na hora), com quem tentou, a visita e a
 *   origem (`_shared/alert-request.ts`) (v190). O bloqueio não muda.
 * - 25/12/2026: SQL completo de claim_rate_limit_alert, igual ao do banco (v105).
 * - 25/12/2026: SQL do cabeçalho mostra claim_rate_limit_alert como security definer, com execute para o
 *   db_edge_worker (v92); comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no lugar das migrations apagadas (v95).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

// [FIX 2026-09-29 v2]: a checagem agora vai pela API REST (PostgREST, via
// `supabase.rpc`), NÃO por conexão direta ao pooler (postgres.js/Supavisor).
//
// Por quê (evidência nos logs de dev, function_edge_logs):
//   - Até 27/09 20:25 UTC (deploy do rate limit via pooler), dezenas de pares
//     de requisições simultâneas (OPTIONS+POST da financial-gateway, cron duplo
//     do log-access) rodaram sem nenhuma trava.
//   - A partir de 20:26 UTC, a 2ª requisição simultânea passou a ficar presa
//     75-150s ANTES do handler: esperando conexão ao pooler, liberada só quando
//     outra instância da mesma function morria (tempo de vida ocioso = 75s).
//   - Funções que só usam a API REST (orchestrator-configs, sbx-offer,
//     notification-dispatcher...) nunca travaram, nem com chamadas simultâneas.
//
// Pela API, a function não abre nem segura conexão nenhuma: o PostgREST tem o
// próprio pool, sempre aberto, e empresta uma conexão por milissegundos.
//
// Segurança: chamada com a chave secreta (`sb_secret_`, papel service_role; secret do servidor, nunca vai ao
// navegador). A function SQL é SECURITY DEFINER e ninguém tem permissão nas tabelas, nem a
// service_role; além disso, elas têm RLS e só a política restritiva "Sem_Acesso_Direto". Por ser SECURITY DEFINER,
// a execução da function é restrita à service_role:
//
//   revoke execute on function public.check_rate_limit(text, integer, integer) from public, anon, authenticated, service_role;
//   grant  execute on function public.check_rate_limit(text, integer, integer) to service_role;
//
// RATE_LIMIT_TIMEOUT_MS: quanto esperamos o banco antes de considerar a checagem indisponível (503).
import { createClient } from "./deps/supabase.ts";
import { sendSystemAlert } from "./alert.ts";
import { requestDetails } from "./alert-request.ts";
import { debugLog } from "./logger.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";

const RATE_LIMIT_TIMEOUT_MS = 10000;

const supabaseUrl = Deno.env.get("SUPABASE_URL");
// Chave secreta nova (supabase-keys.ts); ausente vira null e a checagem fica indisponível (503).
const secretKey = (() => {
  try {
    return getSupabaseSecretKey();
  } catch {
    return null;
  }
})();

// Cliente HTTP (fetch) -- não mantém conexão com o banco.
const rateLimitClient = supabaseUrl && secretKey
  ? createClient(supabaseUrl, secretKey, { auth: { persistSession: false } })
  : null;

/**
 * @param bucketKey Chave do balde (ex: `${functionName}:${clientIp}`).
 * @param maxRequests Máximo de requisições permitidas dentro da janela.
 * @param windowSeconds Tamanho da janela, em segundos.
 * @returns `true` se a requisição pode seguir, `false` se deve ser bloqueada
 *   (429), `null` se a checagem não pôde ser feita (falha ou demora acima de
 *   RATE_LIMIT_TIMEOUT_MS) -- o wrapper responde 503 (fail-closed).
 */
export async function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<boolean | null> {
  if (!rateLimitClient) {
    console.error("[rate-limit] SUPABASE_URL ou chave secreta ausentes -- checagem indisponível (503).");
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RATE_LIMIT_TIMEOUT_MS);

  try {
    const { data, error } = await rateLimitClient
      .rpc("check_rate_limit", {
        p_bucket_key: bucketKey,
        p_max_requests: maxRequests,
        p_window_seconds: windowSeconds,
      })
      .abortSignal(controller.signal);

    if (error) {
      console.error("[rate-limit] Falha no check_rate_limit (RPC) -- recusando (503):", error.message);
      return null;
    }
    return data !== false;
  } catch (err) {
    console.error("[rate-limit] Erro/timeout no check_rate_limit (RPC) -- recusando (503):", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Última tentativa de alerta por chave nesta instância: evita ir ao banco a cada chamada barrada. */
const lastAlertAttempt = new Map<string, number>();
const ALERT_INTERVAL_MS = 60 * 60 * 1000;

/** Degraus do aviso, do maior para o menor: bloqueios na última hora e o começo do assunto do e-mail. */
const ALERT_STEPS = [
  { blocks: 200, title: "possível ataque" },
  { blocks: 50, title: "insistência alta" },
  { blocks: 10, title: "continua tentando" },
  { blocks: 1, title: "limite de chamadas ultrapassado" },
] as const;

/** Limite que vale para a função: o da tela Parâmetros ou, sem ele (ou sem resposta), o do código. */
async function effectiveMax(functionName: string, fallback: number): Promise<number> {
  const { data, error } = await rateLimitClient!
    .rpc("rate_limit_max", { p_function: functionName, p_default: fallback })
    .abortSignal(AbortSignal.timeout(RATE_LIMIT_TIMEOUT_MS));
  if (error) console.error("[rate-limit] Falha ao ler o limite da função:", error.message);
  const value = Number(data);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** Bloqueios desta função e IP na última hora. Sem resposta do banco, conta só o de agora. */
async function blocksInLastHour(bucketKey: string): Promise<number> {
  const { data, error } = await rateLimitClient!
    .rpc("count_rate_limit_blocks", { p_bucket_key: bucketKey })
    .abortSignal(AbortSignal.timeout(RATE_LIMIT_TIMEOUT_MS));
  if (error) console.error("[rate-limit] Falha ao contar os bloqueios da hora:", error.message);
  return Math.max(1, Number(data ?? 0));
}

/**
 * Alerta de limite ultrapassado (grupo Segurança), por função e IP: no 1º bloqueio e em cada degrau de `ALERT_STEPS`,
 * no máximo um por hora em cada degrau. O e-mail diz quem tentou, quando a chamada conta (`requestDetails`).
 * Não lança: falha no alerta não muda a resposta 429.
 */
export async function alertRateLimitExceeded(
  functionName: string,
  clientIp: string,
  codeMaxRequests: number,
  windowSeconds: number,
  req: Request,
): Promise<void> {
  if (!rateLimitClient) return;
  const bucketKey = `${functionName}:${clientIp}`;
  /** Chave do degrau; a do 1º é a mesma de antes dos degraus. */
  const stepKey = (blocks: number) => (blocks === 1 ? bucketKey : `${bucketKey}:${blocks}`);
  const now = Date.now();
  /** true se esta instância já tentou avisar este degrau na última hora. */
  const tried = (blocks: number) => now - (lastAlertAttempt.get(stepKey(blocks)) ?? 0) < ALERT_INTERVAL_MS;
  if (tried(ALERT_STEPS[0].blocks)) return; // já avisou no maior degrau: nem conta
  try {
    const total = await blocksInLastHour(bucketKey);
    const step = ALERT_STEPS.find(({ blocks }) => total >= blocks)!;
    if (tried(step.blocks)) return;
    if (lastAlertAttempt.size > 1000) lastAlertAttempt.clear(); // muitos IPs: não deixa a memória crescer
    lastAlertAttempt.set(stepKey(step.blocks), now);
    const { data: claimed, error } = await rateLimitClient
      .rpc("claim_rate_limit_alert", { p_bucket_key: stepKey(step.blocks) })
      .abortSignal(AbortSignal.timeout(RATE_LIMIT_TIMEOUT_MS));
    if (error) {
      console.error("[rate-limit] Falha ao reservar o alerta:", error.message);
      return;
    }
    if (claimed !== true) return;
    // O limite do e-mail é o que valeu no bloqueio (tela Parâmetros), não o do código
    const maxRequests = await effectiveMax(functionName, codeMaxRequests);
    const { ids, details } = await requestDetails(rateLimitClient, functionName, req, clientIp);
    await sendSystemAlert(rateLimitClient, {
      alert: "rate_limit_exceeded",
      context: `rate-limit: ${functionName}`,
      subject: `Alerta de Segurança: ${step.title} (${functionName}) ⚠️`,
      message: `Um IP passou do limite da função ${functionName} (${maxRequests} chamadas em ${windowSeconds} s) e foi barrado. Veja todos os bloqueios em Backoffice › Segurança › Rate limit.`,
      ...ids,
      details: { ...details, rows: [["Bloqueios na última hora", `${total} (limite de ${maxRequests} chamadas em ${windowSeconds} s)`]] },
      rawPayload: {
        function_name: functionName,
        client_ip: clientIp,
        max_requests: maxRequests,
        window_seconds: windowSeconds,
        blocks_last_hour: total,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (caught: unknown) {
    debugLog("[rate-limit] Falha ao disparar alerta:", (caught as Error)?.message);
  }
}
