/**
 * @fileoverview Edge Function: SCREENING-FINANCING — liga/desliga o financiamento do lote na Superbid
 * @path supabase/functions/screening-financing/index.ts
 *
 * Quem chama: manager ou admin do Screening (sessão Google do Supabase Auth, como a screening-run;
 * em homologação, SAML). A gravação na Superbid sai no nome da pessoa, com o token do login dela
 * na Superbid (Keycloak, cliente público `platform-client`, Authorization Code + PKCE).
 *
 * POST { action: "login", environment, code, verifier, redirect_uri }
 *   -> { access_token, refresh_token, expires_in, environment, email }  troca o código do login da
 *      Superbid pelo token (o Keycloak não libera CORS para o navegador). redirect_uri tem de ser
 *      <origem>/backoffice/screening/superbid-callback, com a origem num domínio aceito (_shared/allowed-domains.ts).
 * POST { action: "refresh", environment, refresh_token } -> idem, renovado.
 * POST { action: "logout", environment, refresh_token } -> { ok }  encerra a sessão na Superbid
 *   (sai do Webdesk também); chamada ao sair do Screening.
 * POST { action: "enable" | "back_to_approved" | "reject", screening_offer_id, superbid_token, reason? }
 *   enable           (Aprovados)   palavra da rota na descrição + "Aceita financiamento" = Sim + Código Fipe
 *                                  (FIPE encontrada no Screening) → Habilitado
 *   back_to_approved (Habilitados) tira a palavra + "Aceita financiamento" = Não → Aprovado
 *   reject           (Habilitados) idem, com motivo obrigatório → Retirado
 *   Habilitado com erro (item F, migração 20261206170000): Corrigir = enable (completa palavra, Sim e
 *   Código Fipe → Habilitado; faltando o Código Fipe e sem FIPE encontrada: fipe_required, a tela
 *   abre a FIPE antes); Retirar = reject (tira palavra, "Aceita financiamento" = Não → Retirado).
 *   Passos: 1. lote no status certo (get_screening_financing_target); 2. ambiente pelo emissor do
 *   token; produto guardado pelo motor (offer_data.offer.product_id; lote antigo: API pública);
 *   categoria do produto pela Tabela FIPE da busca (cars 10000, trucks 10022; sem tabela:
 *   search_without_fipe_table); 3. produto no Webdesk (GET), na categoria da
 *   Tabela FIPE; 4. PUT; 5. grava a mudança e o histórico
 *   (save_screening_financing). Sem consulta à API de ofertas depois (o Webdesk já respondeu).
 *   -> 200 { ok, status, product_id, environment, keyword_changed }
 * Erros (código; só webdesk_error traz o texto da resposta da Superbid): unauthenticated, google_only, forbidden, invalid_payload,
 *   not_found, invalid_status, reason_required, keyword_not_configured, superbid_login_required,
 *   superbid_session_expired (Webdesk 401), webdesk_error (outra resposta da Superbid/Webdesk: devolve
 *   http_status e detail = texto da resposta, como veio), offer_not_found (API de ofertas sem a oferta),
 *   category_mismatch, search_without_fipe_table, fipe_required, superbid_unavailable (sem resposta).
 *
 * -------------------------------------------------------------------------
 * [BANCO] migração 20261206120000_screening_financing (resumo; SQL completo abaixo)
 * -------------------------------------------------------------------------
 * get_screening_financing_target(p_screening_offer_id uuid) -> { ok, offer_id, product_id (20261206150000), fipe_vehicle_type (20261206160000), status, closed_at,
 *   search_key, keyword, title, model_year, financing (20261206170000), fipe{code,value,status} }  (security definer; só o db_edge_worker)
 * save_screening_financing(p_screening_offer_id uuid, p_actor text, p_payload jsonb) -> { ok, status }
 *   payload.action enable (approved→enabled, ENABLE) | back_to_approved (enabled→approved, DISABLE)
 *   | reject (enabled→rejected, REJECT, payload.reason); na 20261206170000 enable parte também de
 *   enabled_error e reject também de enabled_error; histórico em screening_offer_updates
 *   (details: action, product_id, environment).
 * get_screening_user_role(p_email text) — versão 2, no baseline (perfil ativo ou null; exige também
 *   cadastro ativo em backoffice_users; SQL abaixo)
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_financing_target (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_financing_target(p_screening_offer_id uuid)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_offer public.screening_offers%rowtype;
 *   v_key text;
 *   v_type text;
 * begin
 *   select * into v_offer from public.screening_offers where id = p_screening_offer_id;
 *   if not found then
 *     return jsonb_build_object('ok', false, 'error', 'not_found');
 *   end if;
 *   select s.search_key, s.fipe_vehicle_type into v_key, v_type from public.screening_searches s where s.id = v_offer.search_id;
 *   return jsonb_build_object(
 *     'ok', true,
 *     'screening_offer_id', v_offer.id,
 *     'offer_id', v_offer.offer_id,
 *     'product_id', case when v_offer.offer_data->'offer'->>'product_id' ~ '^[0-9]{1,15}$'
 *                        then (v_offer.offer_data->'offer'->>'product_id')::bigint end,
 *     'status', v_offer.status,
 *     'closed_at', v_offer.closed_at,
 *     'search_key', v_key,
 *     'fipe_vehicle_type', v_type,
 *     'keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc
 *                  where oc.home_key = v_key and nullif(btrim(oc.offer_query_keyword), '') is not null),
 *     'title', coalesce(v_offer.offer_data->'offer'->>'offer_description', ''),
 *     'model_year', v_offer.model_year,
 *     'financing', v_offer.offer_data->'financing',
 *     'fipe', jsonb_build_object('code', v_offer.fipe_code, 'value', v_offer.fipe_value, 'status', v_offer.fipe_status));
 * end;
 * $function$;
 * revoke execute on function public.get_screening_financing_target(uuid) from public, anon, authenticated, service_role;
 * grant execute on function public.get_screening_financing_target(uuid) to db_edge_worker;
 * comment on function public.get_screening_financing_target(uuid) is 'Screening: dados do lote para ligar/desligar o financiamento na Superbid, com o número do produto (só Edge Function screening-financing).';
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_user_role (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_user_role(p_email text)
 *  RETURNS text
 *  LANGUAGE sql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 *   select role from public.screening_users
 *   where p_email is not null
 *     and length(btrim(p_email)) between 3 and 200
 *     and lower(email) = lower(btrim(p_email))
 *     and is_active = true
 *     and public.has_active_backoffice_user(email)
 *   limit 1;
 * $function$;
 * revoke execute on function public.get_screening_user_role(text) from public, anon, authenticated, service_role;
 * grant execute on function public.get_screening_user_role(text) to db_edge_worker;
 * comment on function public.get_screening_user_role(text) is 'Screening: perfil ativo (viewer, manager, admin) do e-mail em screening_users, ou null. Exige também cadastro ativo em backoffice_users. Usado por screening-run, screening-financing e fipe-lookup.';
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_financing (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.save_screening_financing(p_screening_offer_id uuid, p_actor text, p_payload jsonb)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_offer public.screening_offers%rowtype;
 *   v_actor text := lower(btrim(coalesce(p_actor, '')));
 *   v_action text := p_payload->>'action';
 *   v_reason text := nullif(btrim(coalesce(p_payload->>'reason', '')), '');
 *   v_status text;
 *   v_operation text;
 * begin
 *   if v_actor !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or p_payload is null or jsonb_typeof(p_payload) <> 'object'
 *      or v_action is null or v_action not in ('enable', 'back_to_approved', 'reject') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   if v_reason is not null and length(v_reason) > 500 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
 *   if not found then
 *     return jsonb_build_object('ok', false, 'error', 'not_found');
 *   end if;
 *
 *   if v_action = 'enable' and v_offer.status in ('approved', 'enabled_error') then
 *     v_status := 'enabled'; v_operation := 'ENABLE';
 *   elsif v_action = 'back_to_approved' and v_offer.status = 'enabled' then
 *     v_status := 'approved'; v_operation := 'DISABLE';
 *   elsif v_action = 'reject' and v_offer.status in ('enabled', 'enabled_error') then
 *     if v_reason is null then
 *       return jsonb_build_object('ok', false, 'error', 'reason_required');
 *     end if;
 *     v_status := 'rejected'; v_operation := 'REJECT';
 *   else
 *     return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'status', v_offer.status);
 *   end if;
 *
 *   update public.screening_offers set
 *     status = v_status,
 *     exclusion_reasons = case when v_status = 'enabled' then v_offer.exclusion_reasons else '{}' end,
 *     -- Corrigido pelo Webdesk: palavra + Sim + Código Fipe gravados (a próxima busca confirma)
 *     offer_data = case when v_action = 'enable' and v_offer.offer_data ? 'financing'
 *                       then jsonb_set(v_offer.offer_data, '{financing,missing}', '[]'::jsonb) else v_offer.offer_data end,
 *     enabled_at = case when v_status = 'enabled' then now() else enabled_at end,
 *     reviewed_by = case when v_operation = 'REJECT' then v_actor else reviewed_by end,
 *     reviewed_at = case when v_operation = 'REJECT' then now() else reviewed_at end,
 *     review_reason = case when v_operation = 'REJECT' then v_reason else null end
 *   where id = v_offer.id;
 *
 *   insert into public.screening_offer_updates (
 *     screening_offer_id, operation, previous_status, status, actor, reason, ip_address, country, user_agent, details
 *   ) values (
 *     v_offer.id, v_operation, v_offer.status, v_status, v_actor, v_reason,
 *     left(nullif(p_payload->>'ip', ''), 100), left(nullif(p_payload->>'country', ''), 10),
 *     left(nullif(p_payload->>'user_agent', ''), 500),
 *     jsonb_build_object(
 *       'source', 'financing_button',
 *       'action', v_action,
 *       'product_id', p_payload->'product_id',
 *       'environment', left(coalesce(p_payload->>'environment', ''), 20))
 *   );
 *   return jsonb_build_object('ok', true, 'status', v_status);
 * end;
 * $function$;
 * revoke execute on function public.save_screening_financing(uuid, text, jsonb) from public, anon, authenticated, service_role;
 * grant execute on function public.save_screening_financing(uuid, text, jsonb) to db_edge_worker;
 * comment on function public.save_screening_financing(uuid, text, jsonb) is 'Screening: depois de gravar o produto no Webdesk — enable (aprovado→habilitado), back_to_approved (habilitado→aprovado) ou reject (habilitado→retirado, com motivo).';
 *
 * Histórico:
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 31/12/2026: a chave secreta (`service_role`) não acessa mais o Screening (v219).
 * - 30/12/2026: com a secret `ENVIRONMENT`, só o Webdesk do ambiente dela é aceito (v212).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: supabase-js 2.45.0 → 2.103.3, a mesma do site (alerta de segurança) (v118).
 * - 25/12/2026: comentário na função `isEnv` (v112). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createClient } from "../_shared/deps/supabase.ts";
import { serve } from "../_shared/deps/http.ts";
import { isEnvironmentAllowed } from "../_shared/sbx-environment.ts";
import { withSecurity } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { logError } from "../_shared/logger.ts";
import {
  envFromToken, exchangeCode, fetchOffer, getProduct, logout, refreshToken, setFinancing, SuperbidError, type SuperbidEnv,
} from "../_shared/superbid-webdesk.ts";
import { getSupabasePublishableKey } from "../_shared/supabase-keys.ts";
import { isSafeReturnUrl } from "../_shared/security.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLISHABLE_KEY = getSupabasePublishableKey();
const ROLES = ["admin", "manager"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Categoria do produto na Superbid aceita pela Tabela FIPE da busca (grupo "Financiamento" existe nelas). */
const CATEGORY_BY_FIPE_TABLE: Record<string, number[]> = { cars: [10000], trucks: [10022] };

/** Sessão do Supabase Auth feita com Google (mesma regra da screening-run). */
function isGoogleSession(token: string): boolean {
  try {
    const part = token.split(".")[1] || "";
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    const amr = Array.isArray(json?.amr) ? json.amr : [];
    const providers = Array.isArray(json?.app_metadata?.providers) ? json.app_metadata.providers : [];
    return amr.some((m: { method?: string }) => m?.method === "oauth") && providers.includes("google");
  } catch (_) {
    return false;
  }
}

/** Quem pede: sessão Google válida e perfil manager/admin no Screening. */
async function ensureReviewer(authHeader: string | null) {
  if (!authHeader) return { ok: false as const, status: 401, error: "unauthenticated" };
  const token = authHeader.replace(/bearer\s+/i, "").trim();
  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user?.email) return { ok: false as const, status: 401, error: "unauthenticated" };
  if (!isGoogleSession(token)) return { ok: false as const, status: 403, error: "google_only" };
  const email = user.email.toLowerCase();
  const [row] = await sql`select public.get_screening_user_role(${email}) as role`;
  if (!ROLES.includes(String(row?.role ?? ""))) return { ok: false as const, status: 403, error: "forbidden" };
  return { ok: true as const, email };
}

/** O ambiente informado é staging ou production e este servidor o aceita (secret `ENVIRONMENT`). Qualquer outro valor é recusado. */
const isEnv = (v: unknown): v is SuperbidEnv => (v === "staging" || v === "production") && isEnvironmentAllowed(v);

/** Endereço de volta do login: só a rota do Screening, num domínio da lista única (_shared/allowed-domains.ts). */
function validRedirect(uri: unknown): uri is string {
  try {
    const u = new URL(String(uri));
    return isSafeReturnUrl(u) && u.pathname === "/backoffice/screening/superbid-callback" && !u.search && !u.hash;
  } catch {
    return false;
  }
}

serve(withSecurity("screening-financing", async (req: Request) => {
  const who = await ensureReviewer(req.headers.get("authorization"));
  if (!who.ok) return { status: who.status, data: { error: who.error } };
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    // ---------------------------------------------------------------- login
    if (body.action === "login" || body.action === "refresh") {
      if (!isEnv(body.environment)) return { status: 400, data: { error: "invalid_payload" } };
      let tokens;
      if (body.action === "login") {
        const code = typeof body.code === "string" ? body.code : "";
        const verifier = typeof body.verifier === "string" ? body.verifier : "";
        if (!code || code.length > 4000 || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !validRedirect(body.redirect_uri)) {
          return { status: 400, data: { error: "invalid_payload" } };
        }
        tokens = await exchangeCode(body.environment, code, verifier, body.redirect_uri);
      } else {
        const refresh = typeof body.refresh_token === "string" ? body.refresh_token : "";
        if (!refresh || refresh.length > 8000) return { status: 400, data: { error: "invalid_payload" } };
        tokens = await refreshToken(body.environment, refresh);
      }
      const info = envFromToken(tokens.access_token);
      if (!info || info.env !== body.environment) return { status: 401, data: { error: "superbid_login_failed" } };
      return { status: 200, data: { ...tokens, environment: info.env, email: info.email } };
    }

    // --------------------------------------------------------------- logout
    if (body.action === "logout") {
      const refresh = typeof body.refresh_token === "string" ? body.refresh_token : "";
      if (!isEnv(body.environment) || !refresh || refresh.length > 8000) return { status: 400, data: { error: "invalid_payload" } };
      return { status: 200, data: { ok: await logout(body.environment, refresh) } };
    }

    // ------------------------------------------- enable / back_to_approved / reject
    const action = String(body.action ?? "");
    // Situação de onde cada ação parte. Habilitado com erro (item F): Corrigir = enable; Retirar = reject
    const expected: Record<string, string[]> = { enable: ["approved", "enabled_error"], back_to_approved: ["enabled"], reject: ["enabled", "enabled_error"] };
    if (!expected[action]) return { status: 400, data: { error: "invalid_payload" } };
    const on = action === "enable";
    const id = String(body.screening_offer_id ?? "");
    const token = typeof body.superbid_token === "string" ? body.superbid_token : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!UUID_RE.test(id) || reason.length > 500) return { status: 400, data: { error: "invalid_payload" } };
    if (action === "reject" && !reason) return { status: 400, data: { error: "reason_required" } };
    const info = token ? envFromToken(token) : null;
    if (!info || !isEnv(info.env)) return { status: 401, data: { error: "superbid_login_required" } };
    if (info.exp * 1000 < Date.now()) return { status: 401, data: { error: "superbid_session_expired" } };

    const [row] = await sql`select public.get_screening_financing_target(${id}::uuid) as r`;
    const target = (row?.r ?? {}) as { ok?: boolean; error?: string; offer_id?: number; product_id?: number | null; status?: string; search_key?: string; fipe_vehicle_type?: string | null; keyword?: string; fipe?: { code?: string | null; status?: string | null }; financing?: { missing?: string[] } | null };
    if (target.ok !== true) return { status: 404, data: { error: "not_found" } };
    if (!expected[action].includes(String(target.status))) return { status: 409, data: { error: "invalid_status", status: target.status } };
    if (on && !CATEGORY_BY_FIPE_TABLE[String(target.fipe_vehicle_type ?? "")]) return { status: 422, data: { error: "search_without_fipe_table" } };
    const keyword = String(target.keyword ?? "").trim();
    if (!keyword) return { status: 422, data: { error: "keyword_not_configured" } };

    // Produto guardado pelo motor; lote antigo (sem o número): pergunta à API de ofertas
    let productId = Number(target.product_id) || 0;
    if (!productId) {
      productId = (await fetchOffer(info.env, Number(target.offer_id))).productId;
      if (!productId) throw new SuperbidError("offer_not_found", 404);
    }
    const offer = { productId };
    const product = await getProduct(info.env, token, offer.productId);
    const allowed = CATEGORY_BY_FIPE_TABLE[String(target.fipe_vehicle_type ?? "")] ?? [];
    if (on && !allowed.includes(Number(product.categoryId))) {
      return { status: 422, data: { error: "category_mismatch", category_id: product.categoryId } };
    }
    // Código Fipe do Screening (FIPE encontrada) vai junto ao habilitar
    const fipeCode = target.fipe?.status === "found" && /^\d{6}-\d$/.test(String(target.fipe?.code ?? "")) ? String(target.fipe?.code) : null;
    // Corrigir sem o Código Fipe na Superbid e sem FIPE encontrada no Screening: a tela abre a FIPE antes
    if (on && target.status === "enabled_error" && !fipeCode && (target.financing?.missing ?? []).includes("fipe_code")) {
      return { status: 422, data: { error: "fipe_required" } };
    }
    const result = await setFinancing(info.env, token, product, keyword, on, fipeCode);

    const [saved] = await sql`
      select public.save_screening_financing(${id}::uuid, ${who.email}, ${{
        action, reason: reason || null, product_id: offer.productId, environment: info.env,
        ip: req.headers.get("cf-connecting-ip") ?? "", country: req.headers.get("cf-ipcountry") ?? "",
        user_agent: (req.headers.get("user-agent") ?? "").slice(0, 500),
      } as never}::jsonb) as r`;
    const s = (saved?.r ?? {}) as { ok?: boolean; error?: string; status?: string };
    if (s.ok !== true) return { status: 409, data: { error: s.error || "save_failed", product_id: offer.productId } };

    return { status: 200, data: { ok: true, status: s.status, product_id: offer.productId, environment: info.env, keyword_changed: result.keywordChanged } };
  } catch (err) {
    if (err instanceof SuperbidError) {
      logError("[screening-financing] Superbid", err, { code: err.code, http_status: err.httpStatus, response: err.responseText });
      return { status: err.status, data: { error: err.code, http_status: err.httpStatus, detail: err.responseText || null } };
    }
    logError("[screening-financing] Falha inesperada", err);
    return { status: 502, data: { error: "superbid_unavailable" } };
  }
}));
