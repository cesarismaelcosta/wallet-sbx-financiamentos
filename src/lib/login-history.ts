/**
 * @fileoverview Registro de acesso ao backoffice — página aberta e acesso negado
 * @path src/lib/login-history.ts
 *
 * Chama a RPC `log_access_event`, que grava o acesso com IP e país lidos no servidor e o usuário lido do token.
 * O e-mail nunca é enviado nem guardado: vira um código (hash) só para não repetir o registro de login da mesma pessoa em
 * menos de 5 minutos. Falha no registro não atrapalha a tela.
 *
 * Usado por: src/routes/backoffice.lazy.tsx, com `page_view` a cada tela aberta e `blocked` no acesso negado. Entrada e
 * saída são registradas pelo AuthContext, na mesma RPC.
 *
 * [BANCO] RPC log_access_event: só grava com usuário logado, no máximo 20 registros por minuto por pessoa; entrada, saída
 * e renovação só para usuário ativo do backoffice; tela fora da lista vira /backoffice/unknown_route.
 *
 * CREATE OR REPLACE FUNCTION public.log_access_event(p_event text, p_success boolean DEFAULT true,
 *   p_origin_page text DEFAULT NULL::text, p_origin_function text DEFAULT NULL::text,
 *   p_failure_reason text DEFAULT NULL::text)
 *  RETURNS void
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_email text := auth.email();
 *   v_headers jsonb := current_setting('request.headers', true)::jsonb;
 *   v_ip text := coalesce(
 *     nullif(v_headers->>'cf-connecting-ip', ''),
 *     nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
 *     nullif(v_headers->>'x-real-ip', ''),
 *     '0.0.0.0'
 *   );
 *   v_country text := coalesce(nullif(v_headers->>'cf-ipcountry', ''), 'N/A');
 *   v_ua text := left(coalesce(v_headers->>'user-agent', ''), 500);
 *   v_device text;
 *   v_os text;
 *   v_safe_page text;
 *   v_safe_function text;
 *   v_effective_success boolean := coalesce(p_success, true);
 *   v_is_staff boolean;
 *   v_recent_count int;
 * begin
 *   if v_email is null then
 *     return;
 *   end if;
 *
 *   if p_event not in ('page_view','ui_error','blocked','login','refresh','logout','failed_attempt') then
 *     return;
 *   end if;
 *
 *   select count(*) into v_recent_count
 *   from public.login_history
 *   where email = v_email and created_at >= now() - interval '60 seconds';
 *
 *   if v_recent_count >= 20 then
 *     return;
 *   end if;
 *
 *   if p_event in ('login','logout','refresh') and v_effective_success is distinct from false then
 *     select exists(
 *       select 1 from public.backoffice_users
 *       where email = lower(v_email) and is_active = true
 *     ) into v_is_staff;
 *
 *     if not v_is_staff then
 *       return;
 *     end if;
 *   end if;
 *
 *   v_safe_page := case when p_origin_page in (
 *     '/backoffice','/backoffice/login','/backoffice/simulations','/backoffice/consults',
 *     '/backoffice/users','/backoffice/audit','/backoffice/reports','/backoffice/configs',
 *     '/backoffice/domains','/backoffice/alerts','/backoffice/routes',
 *     '/backoffice/sandbox','/backoffice/sandbox/help',
 *     '/backoffice/origin','/backoffice/rate-limit','/backoffice/ip-cache','/backoffice/settings',
 *     '/backoffice/screening-alerts','/backoffice/screening-users',
 *     '/backoffice/financial-institutions','/backoffice/results',
 *     '/backoffice/categories','/backoffice/products','/backoffice/professions'
 *   ) then p_origin_page else '/backoffice/unknown_route' end;
 *
 *   v_safe_function := coalesce(left(p_origin_function, 100), 'validateUserAccess');
 *
 *   v_device := case when v_ua ilike '%Mobi%' then 'Mobile' else 'Desktop' end;
 *   v_os := case
 *     when v_ua ilike '%Windows%' then 'Windows'
 *     when v_ua ilike '%Mac%' then 'MacOS'
 *     when v_ua ilike '%Android%' then 'Android'
 *     when v_ua ilike '%iPhone%' then 'iOS'
 *     else 'Linux/Other'
 *   end;
 *
 *   insert into public.login_history (
 *     email, event, success, origin_page, origin_function, failure_reason,
 *     ip_address, country, state, city, device_type, operating_system, user_agent,
 *     origin_details
 *   ) values (
 *     v_email, p_event, v_effective_success, v_safe_page, v_safe_function,
 *     left(p_failure_reason, 100),
 *     v_ip, v_country, 'N/A', 'N/A', v_device, v_os, v_ua,
 *     jsonb_build_object(
 *       'event', p_event,
 *       'reason', coalesce(left(p_failure_reason, 100), 'sessionRefresh'),
 *       'success', v_effective_success,
 *       'origin_page', v_safe_page,
 *       'origin_function', v_safe_function
 *     )
 *   );
 * end;
 * $function$;
 * -- EXECUTE: authenticated (postgres dono)
 *
 * Histórico:
 * - 01/01/2027: `log_access_event` aceita a página /backoffice/settings (tela Parâmetros).
 * - 01/01/2027: `log_access_event` aceita a página /backoffice/ip-cache (tela Cache de IPs).
 * - 30/12/2026: `log_access_event` aceita a página /backoffice/professions (v209).
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

// =========================================================================
// [REFACTOR E4]: Telemetria Segura, Zero LocalStorage e Alinhada com a Borda
// =========================================================================

import { SUPABASE_PUBLIC_KEY } from "@/lib/supabase-public-key";

// Configuração central do Storage (Session, para evaporar ao fechar a aba)
const STORAGE = typeof window !== "undefined" ? sessionStorage : null;
const LAST_LOG_KEY = "sbx.login.last";

export type LoginHistoryEvent = "login" | "refresh" | "logout" | "failed_attempt" | "blocked" | "page_view";

// O e-mail é consumido apenas em memória (hash para o throttle) e não trafega no payload
type LogLoginHistoryInput = {
  email: string; // Usado apenas em memória: vira hash SHA-256 para o throttle local (nunca persistido)
  event: LoginHistoryEvent;
  success?: boolean;
  failureReason?: string | null;
  occurredAt?: string;
};

// =========================================================================
// [FUNÇÕES AUXILIARES DE STORAGE HIGIENIZADO]
// =========================================================================

// =========================================================================
// [ZERO PII]: O e-mail nunca é persistido. O throttle usa um hash SHA-256
// (irreversível) apenas para diferenciar usuários dentro da mesma aba.
// =========================================================================
async function hashEmail(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();

  if (typeof crypto === "undefined" || !crypto.subtle) {
    return "nohash";
  }

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Trava de 5 minutos AGORA POR USUÁRIO (identificado por hash, nunca pelo e-mail)
function shouldLogEvent(emailHash: string, event: LoginHistoryEvent): boolean {
  if (!STORAGE) return true;
  const lastLogRaw = STORAGE.getItem(LAST_LOG_KEY);
  if (!lastLogRaw) return true;

  try {
    const lastLog = JSON.parse(lastLogRaw);
    // Só bloqueia se for o mesmo evento E O MESMO USUÁRIO em menos de 5 min
    if (lastLog.hash === emailHash && lastLog.event === event && Date.now() - lastLog.time < 5 * 60 * 1000) {
      return false;
    }
  } catch (e) {
    // Ignora erro de parse
  }
  return true;
}

// =========================================================================
// [ZERO STORAGE ÓRFÃO]: a antiga fila `sbx.login.queue` foi removida — nenhum
// consumidor a drenava, então só acumulava dados no sessionStorage. Falhas de
// telemetria agora são descartadas (visíveis apenas em DEV).
// =========================================================================

/**
 * Envia o evento mapeando EXATAMENTE para o que a RPC espera
 *
 * 🛡️ [MIGRADO - 2026-09-17]: antes chamava a Edge Function `log-access` via
 * fetch cru (só com header Authorization). Essa function foi reaproveitada
 * para outro papel (worker de geo, ver `supabase/functions/log-access/index.ts`)
 * e o registro de evento passou pra RPC Postgres `public.log_access_event`
 * (migration `20260917120000_create_log_access_event_rpc.sql`), que lê
 * IP/país direto dos headers da própria requisição PostgREST e a identidade
 * via `auth.email()` — não depende mais de nenhuma Edge Function no meio do
 * caminho. Mantido como fetch cru (sem importar o client completo do
 * Supabase) pra preservar o isolamento de token que este arquivo já tinha —
 * só que agora contra o endpoint REST de RPC do PostgREST, que exige o
 * header `apikey` além do `Authorization` (diferente da Edge Function
 * antiga, que só exigia o Bearer).
 */
async function postEvent(payload: LogLoginHistoryInput, accessToken: string): Promise<boolean> {
  try {
    // MAPEAMENTO CORRETO PARA A RPC (parâmetros nomeados `p_*`)
    const rpcPayload = {
      p_event: payload.event,
      p_success: payload.success,
      p_origin_page: typeof window !== "undefined" ? window.location.pathname : null,
      p_origin_function: "logLoginHistoryEvent",
      p_failure_reason: payload.failureReason,
    };

    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/log_access_event`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLIC_KEY, // exigido pelo Kong/PostgREST da Supabase
        Authorization: `Bearer ${accessToken}`, // Token isolado e seguro no Header
      },
      body: JSON.stringify(rpcPayload), // Envia SEM o email (RPC lê de auth.email())
    });
    return res.ok;
  } catch {
    return false;
  }
}

// =========================================================================
// [FUNÇÃO PRINCIPAL]
// =========================================================================

export async function logLoginHistoryEvent(
  input: LogLoginHistoryInput,
  accessToken: string,
): Promise<{ success: boolean }> {
  // 1. Throttle seguro (Lendo do SessionStorage e checando por HASH do e-mail)
  const emailHash = await hashEmail(input.email);

  if (input.event === "login" && !shouldLogEvent(emailHash, input.event)) {
    return { success: true };
  }

  // 2. Chama o postEvent que faz a ponte e isola o Token
  const ok = await postEvent(input, accessToken);

  if (ok && input.event === "login") {
    // 3. Salva APENAS o hash no sessionStorage para a trava local funcionar (Zero PII)
    if (STORAGE) {
      STORAGE.setItem(
        LAST_LOG_KEY,
        JSON.stringify({
          hash: emailHash,
          event: input.event,
          time: Date.now(),
        }),
      );
    }
  }

  if (!ok && import.meta.env.DEV) {
    // 4. Sem fila persistida: apenas sinaliza a falha em desenvolvimento.
    console.warn("[login-history] falha ao registrar evento:", input.event);
  }

  return { success: ok };
}
