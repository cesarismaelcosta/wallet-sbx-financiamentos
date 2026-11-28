/**
 * @fileoverview Edge Function: public-gateway (páginas públicas, sem login)
 * @path supabase/functions/public-gateway/index.ts
 *
 * Porta de entrada das páginas que abrem sem login (home /produtos, lista de ofertas e /sbxpay).
 * Não lê nem devolve dado de cliente. Cadastrada no `registry.ts` como `authMode: 'public'`, com
 * limite de chamadas por IP aplicado pelo `withSecurity`.
 *
 * Ações (parâmetro `action` na URL):
 * - `GET ?action=home&environment=` — estado dos botões da home (mesmo cálculo da
 *   `orchestrator-configs ?mode=home`, em `_shared/home-products.ts`), sem filtro PF/PJ.
 * - `GET ?action=offers&environment=&productId=…` — lista de lotes (mesma consulta da
 *   `sbx-offer-query`, em `_shared/offer-query.ts`), sem marcação de lotes já simulados.
 * - `POST ?action=visit` — grava a visita anônima (visits + visit_updates) com as UTMs da URL,
 *   IP (`cf-connecting-ip`, via `captureInfrastructure`) e navegador, e devolve
 *   `visit_id`/`visit_update_id`. Um `visit_id` vindo da tela só continua a visita se ela
 *   existir e não tiver dono em `visit_entities`; senão, abre uma visita nova. O dono é gravado
 *   no login (`sbx-auth`).
 *
 * Ambiente da Superbid: só `production` ou `staging` (padrão `production`); define de qual
 * ambiente vêm os lotes públicos.
 *
 * Banco:
 * - visits / visit_updates / visit_entities: papel `db_edge_worker` (`_shared/db.ts`).
 * - orchestrator_configs / category_types: cliente com service role, só leitura, como já
 *   fazem `orchestrator-configs` e `sbx-offer-query` (o `db_edge_worker` não lê essas tabelas).
 * Erros: código para a tela; detalhe só no log (`logError`).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { withSecurity } from "../_shared/server.ts";
import { logError } from "../_shared/logger.ts";
import { sql } from "../_shared/db.ts";
import { getSafeRedirectUrl } from "../_shared/security.ts";
import { captureInfrastructure } from "../_shared/infrastructure.ts";
import { stripSecrets } from "../_shared/strip-secrets.ts";
import { resolveHomeProducts } from "../_shared/home-products.ts";
import {
  offerQueryErrorStatus,
  queryOffers,
  readOfferQueryParams,
  type OfferQueryError,
} from "../_shared/offer-query.ts";

/** Tamanho máximo dos textos gravados na visita (UTMs e URLs). */
const MAX_UTM_LENGTH = 100;
const MAX_URL_LENGTH = 2048;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Corpo do `POST ?action=visit`. */
interface PublicVisitBody {
  target_url?: string;
  origin_url?: string;
  visit_id?: string;
  interaction_context?: {
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
  };
}

/** Ambiente pedido pela tela: só `production` ou `staging`; qualquer outro valor vira `production`. */
function readEnvironment(searchParams: URLSearchParams): "production" | "staging" {
  return searchParams.get("environment") === "staging" ? "staging" : "production";
}

/** Texto limpo e limitado (UTMs e URLs vindas da tela). */
function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** Destino sempre relativo ao app (`/caminho?query`); qualquer outra coisa vira a home. */
function toRelativePath(url: string): string {
  try {
    const parsed = new URL(url, "http://app.local");
    const path = parsed.pathname + parsed.search;
    return path.startsWith("/") && !path.startsWith("//") ? path : "/produtos";
  } catch {
    return "/produtos";
  }
}

/** Cliente Supabase com service role, só para leitura de configuração (home e ofertas). */
function configReader() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

/**
 * Grava a visita anônima e devolve a URL de destino com `visit_id`/`visit_update_id`.
 * Continua a visita informada só se ela existir e não tiver dono; senão, abre uma nova.
 */
async function recordPublicVisit(req: Request, body: PublicVisitBody) {
  const targetPath = toRelativePath(getSafeRedirectUrl(cleanText(body.target_url, MAX_URL_LENGTH) || "/produtos"));
  const originUrl = cleanText(body.origin_url, MAX_URL_LENGTH);
  const utmSource = cleanText(body.interaction_context?.utm_source, MAX_UTM_LENGTH) || "direct";
  const utmMedium = cleanText(body.interaction_context?.utm_medium, MAX_UTM_LENGTH);
  const utmCampaign = cleanText(body.interaction_context?.utm_campaign, MAX_UTM_LENGTH);

  // Visita informada: só continua se existir e for anônima (sem dono em visit_entities)
  let visitId: string | null = null;
  const informedVisitId = cleanText(body.visit_id, 64);
  if (informedVisitId && UUID_PATTERN.test(informedVisitId)) {
    const [visit] = await sql`
      SELECT v.id,
             EXISTS (SELECT 1 FROM public.visit_entities e WHERE e.visit_id = v.id) AS has_owner
        FROM public.visits v
       WHERE v.id = ${informedVisitId}
       LIMIT 1`;
    if (visit && !visit.has_owner) visitId = informedVisitId;
  }

  const isNewVisit = !visitId;
  const finalVisitId = visitId || crypto.randomUUID();
  const finalUpdateId = crypto.randomUUID();
  const cleanPath = targetPath.split("?")[0] || "/produtos";
  const infra = await captureInfrastructure(req);
  const rawPayload = stripSecrets({
    action: "VISIT",
    action_description: "PUBLIC_VISIT",
    target_url: cleanPath,
    origin_url: originUrl,
    interaction_context: { utm_source: utmSource, utm_medium: utmMedium, utm_campaign: utmCampaign },
  });

  // deno-lint-ignore no-explicit-any -- mesmo tipo de transação usado em orchestrator/persist-data.ts
  await sql.begin(async (t: any) => {
    if (isNewVisit) {
      await t`
        INSERT INTO visits (
          id, action, action_description, origin_url, target_url, raw_payload, utm_source, utm_medium, utm_campaign,
          ip_address, country, state, city, user_agent, device_type, operating_system, origin_details
        ) VALUES (
          ${finalVisitId}, 'VISIT', 'PUBLIC_VISIT', ${originUrl}, ${cleanPath}, ${rawPayload}::jsonb,
          ${utmSource}, ${utmMedium}, ${utmCampaign},
          ${infra.ip_address ?? null}, ${infra.country ?? null}, ${infra.state ?? null}, ${infra.city ?? null},
          ${infra.user_agent ?? null}, ${infra.device_type ?? null}, ${infra.operating_system ?? null}, ${infra}::jsonb
        )`;
    }
    await t`
      INSERT INTO visit_updates (
        id, visit_id, action, action_description, origin_url, target_url, raw_payload,
        utm_source, utm_medium, utm_campaign,
        ip_address, country, state, city, user_agent, device_type, operating_system, origin_details
      ) VALUES (
        ${finalUpdateId}, ${finalVisitId}, 'VISIT', 'PUBLIC_VISIT', ${originUrl}, ${cleanPath}, ${rawPayload}::jsonb,
        ${utmSource}, ${utmMedium}, ${utmCampaign},
        ${infra.ip_address ?? null}, ${infra.country ?? null}, ${infra.state ?? null}, ${infra.city ?? null},
        ${infra.user_agent ?? null}, ${infra.device_type ?? null}, ${infra.operating_system ?? null}, ${infra}::jsonb
      )`;
  });

  const [path, query = ""] = targetPath.split("?");
  const params = new URLSearchParams(query);
  params.set("visit_id", finalVisitId);
  params.set("visit_update_id", finalUpdateId);

  return {
    action: "REDIRECT",
    url: `${path}?${params.toString()}`,
    visit_id: finalVisitId,
    visit_update_id: finalUpdateId,
  };
}

serve(withSecurity("public-gateway", async (req: Request) => {
  const searchParams = new URL(req.url).searchParams;
  const action = searchParams.get("action");

  // ---------------------------------------------------------------------------
  // GET ?action=home — estado dos botões da home
  // ---------------------------------------------------------------------------
  if (req.method === "GET" && action === "home") {
    try {
      const products = await resolveHomeProducts(configReader(), null, readEnvironment(searchParams));
      return { status: 200, data: { success: true, data: { products } } };
    } catch (err) {
      logError("public-gateway: estado dos botões da home", err);
      return { status: 500, data: { success: false, code: "HOME_UNAVAILABLE", message: "Não foi possível carregar os produtos." } };
    }
  }

  // ---------------------------------------------------------------------------
  // GET ?action=offers — lista de lotes
  // ---------------------------------------------------------------------------
  if (req.method === "GET" && action === "offers") {
    try {
      const params = readOfferQueryParams(searchParams, readEnvironment(searchParams), null);
      return { status: 200, data: await queryOffers(configReader(), params) };
    } catch (caught: unknown) {
      const err = caught as OfferQueryError;
      const status = offerQueryErrorStatus(err);
      if (status === 500) logError("public-gateway: lista de ofertas", err, { code: err.errorCode });
      return {
        status,
        data: {
          success: false,
          code: err.errorCode || "UNKNOWN_ERROR",
          message: status === 400 ? err.message : "Erro interno ao processar a busca de ofertas.",
        },
      };
    }
  }

  // ---------------------------------------------------------------------------
  // POST ?action=visit — visita anônima
  // ---------------------------------------------------------------------------
  if (req.method === "POST" && action === "visit") {
    let body: PublicVisitBody;
    try {
      body = (await req.json()) as PublicVisitBody;
    } catch {
      return { status: 400, data: { success: false, code: "INVALID_PAYLOAD", message: "Corpo da requisição inválido." } };
    }
    try {
      return { status: 200, data: { success: true, data: await recordPublicVisit(req, body) } };
    } catch (err) {
      logError("public-gateway: gravação da visita anônima", err);
      return { status: 500, data: { success: false, code: "VISIT_UNAVAILABLE", message: "Não foi possível registrar a visita." } };
    }
  }

  return { status: 400, data: { success: false, code: "INVALID_ACTION", message: "Ação não reconhecida." } };
}));
