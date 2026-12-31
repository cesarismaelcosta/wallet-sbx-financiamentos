/**
 * @fileoverview Edge Function: FIPE-LOOKUP — consulta manual da FIPE dos lotes do Screening
 * @path supabase/functions/fipe-lookup/index.ts
 *
 * Botão "Consultar FIPE" das abas Pré-selecionados, Habilitados e Habilitado com erro (legado e falhas da consulta do
 * motor). Só essas abas: a consulta gratuita (parallelum) aceita 500 por dia, sem token.
 *
 * POST { action: "lookup", screening_offer_ids: uuid[] (1 a 25) }
 *   Para cada lote (get_screening_fipe_targets; só pré-selecionados e aprovados abertos): busca em
 *   `_shared/fipe.ts` (resolveFipe) e grava (save_screening_offer_fipe). Fonte fora do ar não grava
 *   (o lote continua pendente). Pré-selecionado abaixo do % mínimo da FIPE vai para Fora dos filtros.
 *   -> 200 { ok, results[{ id, offer_id, status, reason, below_fipe, candidates[] }] }
 * POST { action: "choose", screening_offer_id, fipe_code }
 *   Lote com mais de uma versão (options): grava a escolhida entre as já gravadas.
 *   -> 200 { ok, status, below_fipe } · 409 fipe_not_in_candidates
 * POST { action: "code", screening_offer_id, fipe_code, save? }
 *   Consulta manual pelo Código Fipe: valor pelo código informado e o ano do lote (tabela da busca
 *   e, se não achar, a outra). Item C (06/12): sem `save` só consulta e devolve a versão (a janela
 *   mostra no topo da lista, "pelo código"); com `save: true` (a pessoa clicou na versão) consulta
 *   o código de novo e grava o valor da FIPE (não o da tela) como encontrada.
 *   -> 200 { ok, saved, status?, below_fipe?, candidate } · 404 fipe_code_not_found · 503 fipe_unavailable
 *
 * Quem chama: mesma regra da `screening-run` — sessão Google do Supabase Auth (isGoogleSession;
 * em homologação, SAML) e perfil manager ou admin no Screening (grava no lote).
 * Erros: 401 unauthenticated · 403 google_only / forbidden · 400 invalid_payload · 404 not_found.
 * A consulta grava a FIPE no nosso banco; o Código Fipe vai para o Webdesk ao habilitar (screening-financing). Sem secret.
 *
 * -------------------------------------------------------------------------
 * [BANCO] migração 20261206110000_screening_fipe (SQL completo na migração)
 * -------------------------------------------------------------------------
 * get_screening_fipe_targets(p_ids uuid[], p_limit int) -> { ok, offers[{id, offer_id, vehicle_type,
 *   title, description, model_year, fipe_code}] }  p_ids vazio = pendentes (sem consulta); só preselected/approved
 *   abertos. description (texto sem HTML, até 3000) desde a migração 20261206130000.
 * save_screening_offer_fipe(p_screening_offer_id uuid, p_result jsonb, p_actor text) -> { ok, status, below_fipe }
 *   p_result = resultado da busca { status found|options|not_found, candidates[] } ou { status: 'chosen', fipe_code };
 *   grava fipe_code, fipe_model, fipe_value, fipe_reference, fipe_status, fipe_candidates, fipe_checked_at;
 *   pré-selecionado com offer_value < fipe_value × min_fipe_percent/100 → excluded (below_fipe, histórico EXCLUDE).
 *   (ambas security definer; só o db_edge_worker)
 * get_screening_user_role(p_email text) — versão 2, no baseline (perfil ativo ou null; exige também
 *   cadastro ativo em backoffice_users; SQL no topo de screening-run/index.ts)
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
import { logError } from "../_shared/logger.ts";
import { lookupFipeByCode, resolveFipe, type FipeTarget } from "../_shared/fipe.ts";
import { getSupabasePublishableKey } from "../_shared/supabase-keys.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLISHABLE_KEY = getSupabasePublishableKey();
const ROLES = ["admin", "manager"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IDS = 25;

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

serve(withSecurity("fipe-lookup", async (req: Request) => {
  const who = await ensureReviewer(req.headers.get("authorization"));
  if (!who.ok) return { status: who.status, data: { error: who.error } };
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    // --------------------------------------------------------------- choose
    if (body.action === "choose") {
      const id = String(body.screening_offer_id ?? "");
      const code = typeof body.fipe_code === "string" ? body.fipe_code.trim() : "";
      if (!UUID_RE.test(id) || !/^\d{6}-\d$/.test(code)) return { status: 400, data: { error: "invalid_payload" } };
      const [row] = await sql`
        select public.save_screening_offer_fipe(${id}::uuid, ${{ status: "chosen", fipe_code: code } as never}::jsonb, ${who.email}) as r`;
      const r = (row?.r ?? {}) as { ok?: boolean; error?: string; status?: string; below_fipe?: boolean };
      if (r.ok !== true) return { status: r.error === "not_found" ? 404 : 409, data: { error: r.error || "save_failed" } };
      return { status: 200, data: { ok: true, status: r.status, below_fipe: r.below_fipe === true } };
    }

    // ----------------------------------------------------------------- code
    if (body.action === "code") {
      const id = String(body.screening_offer_id ?? "");
      const code = typeof body.fipe_code === "string" ? body.fipe_code.trim() : "";
      if (!UUID_RE.test(id) || !/^\d{6}-\d$/.test(code)) return { status: 400, data: { error: "invalid_payload" } };
      const [row] = await sql`select public.get_screening_fipe_targets(${`{${id}}`}::uuid[], 1) as r`;
      const t = ((row?.r as { offers?: FipeTarget[] })?.offers ?? [])[0];
      if (!t) return { status: 404, data: { error: "not_found" } };
      if (!t.model_year) return { status: 422, data: { error: "year_missing" } };
      let c;
      try {
        c = await lookupFipeByCode(t.vehicle_type, code, t.model_year);
      } catch {
        return { status: 503, data: { error: "fipe_unavailable" } };
      }
      if (!c) return { status: 404, data: { error: "fipe_code_not_found" } };
      if (body.save !== true) return { status: 200, data: { ok: true, saved: false, candidate: c } };
      const [saved] = await sql`
        select public.save_screening_offer_fipe(${id}::uuid, ${{ status: "found", candidates: [c] } as never}::jsonb, ${who.email}) as r`;
      const r = (saved?.r ?? {}) as { ok?: boolean; error?: string; status?: string; below_fipe?: boolean };
      if (r.ok !== true) return { status: 409, data: { error: r.error || "save_failed" } };
      return { status: 200, data: { ok: true, saved: true, status: r.status, below_fipe: r.below_fipe === true, candidate: c } };
    }

    // --------------------------------------------------------------- lookup
    if (body.action !== "lookup") return { status: 400, data: { error: "invalid_payload" } };
    const ids = Array.isArray(body.screening_offer_ids) ? body.screening_offer_ids.map(String) : [];
    if (!ids.length || ids.length > MAX_IDS || ids.some((v) => !UUID_RE.test(v))) {
      return { status: 400, data: { error: "invalid_payload" } };
    }
    const [row] = await sql`select public.get_screening_fipe_targets(${`{${ids.join(",")}}`}::uuid[], ${MAX_IDS}) as r`;
    const targets = ((row?.r as { offers?: FipeTarget[] })?.offers ?? []);
    const results = [];
    for (const t of targets) {
      const r = await resolveFipe(t);
      let below = false;
      if (r.reason !== "source_unavailable") {
        const [saved] = await sql`
          select public.save_screening_offer_fipe(${t.id}::uuid, ${{ status: r.status, candidates: r.candidates } as never}::jsonb, ${who.email}) as r`;
        below = (saved?.r as { below_fipe?: boolean })?.below_fipe === true;
      }
      results.push({ id: t.id, offer_id: t.offer_id, status: r.status, reason: r.reason, below_fipe: below, candidates: r.candidates });
    }
    return { status: 200, data: { ok: true, results } };
  } catch (err) {
    logError("[fipe-lookup] Falha", err);
    return { status: 500, data: { error: "lookup_failed" } };
  }
}));
