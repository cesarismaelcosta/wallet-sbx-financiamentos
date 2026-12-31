/**
 * @fileoverview Screening — execução manual da busca (botão "Atualizar agora")
 * @path supabase/functions/screening-run/index.ts
 *
 * POST `{ search_id?: uuid, mode?: "incremental" | "full" }`: sem `search_id`, todas as buscas ativas;
 * com ele, só essa (ativa). `mode` incremental (padrão; "Buscar na Superbid": só lotes novos,
 * habilitados e vencidos) ou full ("Busca completa": relê todos os lotes; só admin).
 * Abre a execução (`trigger_type = manual`, `triggered_by` = e-mail de quem pediu) e roda a 1ª etapa
 * da busca em segundo plano (`_shared/screening-run.ts`; as etapas seguintes vão pelo
 * `screening-daily`); responde na hora com o id da execução. A tela acompanha o andamento pela
 * última execução. Execução manual não manda avisos.
 *
 * Segurança (checada aqui, `authMode: staff-google-auth` / `enforcement: 'manual'` em `registry.ts`):
 * 1. JWT do Supabase Auth válido (`auth.getUser`) e sessão de login GOOGLE (`isGoogleSession`, mesma
 *    regra do `manage-backoffice-users` e das funções do banco, migração 20261123140000).
 * 2. Pessoa ATIVA em `screening_users` e em `backoffice_users`, com perfil `admin` ou `manager` (`get_screening_user_role`,
 *    só o perfil volta; o db_edge_worker não lê a tabela).
 * O e-mail não vai para o log.
 *
 * Respostas: 202 `{ run_id }` · 400 `{ error: "invalid_search_id" | "invalid_mode" }` · 401 `unauthenticated` ·
 * 403 `google_only` / `forbidden` · 409 `{ error: "run_in_progress", running_since }` ·
 * 422 `search_not_active` / `no_active_search` · 500 `start_failed`.
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_user_role — versão 2 (23/12/2026: exige cadastro ativo no backoffice)
 * Migration: 20261217210000_baseline.sql (incorporou a 20261223190000)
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
 *
 * Demais funções do banco usadas na execução: ver `_shared/screening-run.ts`.
 *
 * Histórico:
 * - 31/12/2026: a chave secreta (`service_role`) não acessa mais o Screening (v219).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: supabase-js 2.45.0 → 2.103.3, a mesma do site (alerta de segurança) (v118).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createClient } from "../_shared/deps/supabase.ts";
import { serve } from "../_shared/deps/http.ts";
import { withSecurity } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { continueScreeningRun, runInBackground, startScreeningRun } from "../_shared/screening-run.ts";
import { getSupabasePublishableKey } from "../_shared/supabase-keys.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLISHABLE_KEY = getSupabasePublishableKey();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Perfis que podem disparar a busca. */
const RUNNER_ROLES = ["admin", "manager"];

/**
 * Sessão de login GOOGLE: o token (já validado por auth.getUser) tem amr com método "oauth" e
 * app_metadata.providers com "google". Cópia da regra do `manage-backoffice-users`.
 */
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

/** Quem pede: sessão Google válida e perfil admin/manager ativo no Screening. */
async function ensureRunner(authHeader: string | null) {
  if (!authHeader) return { ok: false as const, status: 401, error: "unauthenticated" };
  const token = authHeader.replace(/bearer\s+/i, "").trim();
  const userClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await userClient.auth.getUser(token);
  if (error || !user?.email) return { ok: false as const, status: 401, error: "unauthenticated" };
  if (!isGoogleSession(token)) return { ok: false as const, status: 403, error: "google_only" };

  const email = user.email.toLowerCase();
  const [row] = await sql`select public.get_screening_user_role(${email}) as role`;
  if (!RUNNER_ROLES.includes(String(row?.role ?? ""))) return { ok: false as const, status: 403, error: "forbidden" };
  return { ok: true as const, email, role: String(row?.role) };
}

serve(withSecurity("screening-run", async (req: Request) => {
  const runner = await ensureRunner(req.headers.get("authorization"));
  if (!runner.ok) return { status: runner.status, data: { error: runner.error } };

  const body = (await req.json().catch(() => ({}))) as { search_id?: unknown; mode?: unknown };
  const searchId = body?.search_id !== undefined && body.search_id !== null && body.search_id !== "" ? String(body.search_id) : null;
  if (searchId !== null && !UUID_RE.test(searchId)) return { status: 400, data: { error: "invalid_search_id" } };
  const mode = body?.mode === undefined ? "incremental" : body.mode;
  if (mode !== "incremental" && mode !== "full") return { status: 400, data: { error: "invalid_mode" } };
  // Busca completa: só admin do Screening
  if (mode === "full" && runner.role !== "admin") return { status: 403, data: { error: "forbidden" } };

  try {
    const started = await startScreeningRun("manual", runner.email, searchId, mode);
    if (!started.ok) {
      debugLog(`[screening-run] Execução não aberta: ${started.error}`);
      if (started.error === "run_in_progress") {
        return { status: 409, data: { error: "run_in_progress", running_since: started.runningSince ?? null } };
      }
      if (started.error === "search_not_active" || started.error === "no_active_search") {
        return { status: 422, data: { error: started.error } };
      }
      return { status: 500, data: { error: "start_failed" } };
    }

    await runInBackground(continueScreeningRun(started.runId));
    return { status: 202, data: { run_id: started.runId } };
  } catch (err) {
    logError("[screening-run] Falha ao abrir a execução", err);
    return { status: 500, data: { error: "start_failed" } };
  }
}));
