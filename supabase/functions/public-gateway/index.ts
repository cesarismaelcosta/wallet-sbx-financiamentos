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
 *   `visit_id`/`visit_update_id` (na URL) e `visit_sig` (só no corpo da resposta: a tela guarda a
 *   assinatura na aba, fora da URL, para um link copiado não levá-la). Um `visit_id` vindo da
 *   tela só continua a visita se vier com a assinatura certa (`visit_sig`, `_shared/visit-signature.ts`), se ela existir e não
 *   tiver dono em `visit_entities`; senão, abre uma visita nova. O dono é gravado no login
 *   (`sbx-auth`), que também confere a assinatura.
 * - `POST ?action=signin` — URL do login com o destino assinado (`handoff_token`) da página
 *   atual, para o "Entrar" do header sem sessão. Os ids da visita (com o `visit_sig`) só entram no
 *   destino se a assinatura conferir, a visita existir, o `visit_update_id` for dela e ela não
 *   tiver dono; no login o `sbx-auth` grava o cliente como dono e volta para a mesma página com a
 *   mesma visita.
 *
 * Ambiente da Superbid: só `production` ou `staging` (padrão `production`); define de qual
 * ambiente vêm os lotes públicos.
 *
 * Banco:
 * - visits / visit_updates / visit_entities: papel `db_edge_worker` (`_shared/db.ts`).
 * - orchestrator_configs / category_types: só pelas funções do banco `get_home_routes` (`_shared/home-products.ts`) e
 *   `get_offer_search_routes` (`_shared/offer-query.ts`), também com o `db_edge_worker`. A chave secreta fica só no cliente
 *   que o alerta à equipe recebe e não usa mais.
 * Erros: código para a tela; detalhe só no log (`logError`).
 *
 * -------------------------------------------------------------------------
 * [BANCO] claim_rate_limit_alert (baseline 20261217210000)
 * -------------------------------------------------------------------------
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
 * grant execute on function public.claim_rate_limit_alert(text) to service_role, db_edge_worker;
 * comment on function public.claim_rate_limit_alert(text) is 'Jornada: reserva o envio de um alerta repetível (no máximo um por hora por chave), em edge_rate_limits. Devolve true se pode enviar.';
 *
 * Histórico:
 * - 31/12/2026: comentário da chave secreta corrigido: o alerta não lê mais tabela com ela desde o v227 (v228). Nada muda no funcionamento.
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 31/12/2026: home e lista de ofertas leem as rotas por função do banco, e não mais com a chave secreta (v226).
 * - 31/12/2026: a falha da sbX na lista de ofertas é gravada em simulation_events (`_shared/lookup-failures.ts`) (v216).
 * - 30/12/2026: com a secret `ENVIRONMENT`, a home e as ofertas vêm só do ambiente dela (v212).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: a lista de ofertas que falha para quem está sem login avisa a equipe, no máximo um por hora por código de
 *   erro (`alertOfferSearch`) (v190). A resposta à tela não muda.
 * - 25/12/2026: lint sem erro: tipo do banco no lugar de `any` (v124). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { serve } from "../_shared/deps/http.ts";
import { createClient } from "../_shared/deps/supabase.ts";
import { fixedEnvironment } from "../_shared/sbx-environment.ts";
import { withSecurity } from "../_shared/server.ts";
import { logError } from "../_shared/logger.ts";
import { sql } from "../_shared/db.ts";
import { recordLookupFailure } from "../_shared/lookup-failures.ts";
import { getSafeRedirectUrl } from "../_shared/security.ts";
import { captureInfrastructure } from "../_shared/infrastructure.ts";
import { stripSecrets } from "../_shared/strip-secrets.ts";
import { signSigninParameters } from "../_shared/s2s.ts";
import { SIGNIN_ROUTE } from "../_shared/app-routes.ts";
import { signVisitId, verifyVisitSignature } from "../_shared/visit-signature.ts";
import { resolveHomeProducts } from "../_shared/home-products.ts";
import {
  offerQueryErrorStatus,
  queryOffers,
  readOfferQueryParams,
  type OfferQueryError,
} from "../_shared/offer-query.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import { requestDetails } from "../_shared/alert-request.ts";
import { getEdgeClientIp } from "../_shared/client-ip.ts";

/** Tamanho máximo dos textos gravados na visita (UTMs e URLs). */
const MAX_UTM_LENGTH = 100;
const MAX_URL_LENGTH = 2048;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Corpo do `POST ?action=visit`. */
interface PublicVisitBody {
  target_url?: string;
  origin_url?: string;
  visit_id?: string;
  /** Assinatura da visita anônima (`visit_sig` da URL); sem ela, a visita não continua. */
  visit_sig?: string;
  interaction_context?: {
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
  };
}

/** Corpo do `POST ?action=signin`. */
interface PublicSigninBody {
  target_url?: string;
  visit_id?: string;
  visit_update_id?: string;
  /** Assinatura da visita anônima (`visit_sig` da URL). */
  visit_sig?: string;
  /** Link de uma jornada (páginas de simulação): a visita com dono também vai no destino. */
  journey_link?: boolean;
}

/** Ambiente da secret `ENVIRONMENT`; sem ela, o pedido pela tela: só `production` ou `staging`, qualquer outro valor vira `production`. */
function readEnvironment(searchParams: URLSearchParams): "production" | "staging" {
  return fixedEnvironment() ?? (searchParams.get("environment") === "staging" ? "staging" : "production");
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

/** Cliente Supabase com a chave secreta, só para passar ao alerta à equipe (`alertOfferSearch`), que não lê mais tabela com ele. */
function alertClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), {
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

  // Visita informada: só continua com a assinatura certa, se existir e for anônima (sem dono)
  let visitId: string | null = null;
  const informedVisitId = cleanText(body.visit_id, 64);
  if (
    informedVisitId &&
    UUID_PATTERN.test(informedVisitId) &&
    (await verifyVisitSignature(informedVisitId, cleanText(body.visit_sig, 64)))
  ) {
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

  // Mesmo tipo de transação usado em orchestrator/persist-data.ts
  await sql.begin(async (t: typeof sql) => {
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
  const visitSignature = await signVisitId(finalVisitId);
  params.set("visit_id", finalVisitId);
  params.set("visit_update_id", finalUpdateId);
  // A assinatura não vai na URL (um link copiado não pode levá-la): só no corpo da resposta
  params.delete("visit_sig");

  return {
    action: "REDIRECT",
    url: `${path}?${params.toString()}`,
    visit_id: finalVisitId,
    visit_update_id: finalUpdateId,
    visit_sig: visitSignature,
  };
}

/**
 * Monta a URL do login com o destino assinado (`handoff_token`): a página atual e, se a visita
 * for anônima, os ids dela. Visita inexistente, com dono, ou update de outra visita: o destino
 * vai sem os ids e o login abre uma visita nova.
 */
async function buildSigninUrl(body: PublicSigninBody): Promise<string> {
  const targetPath = toRelativePath(getSafeRedirectUrl(cleanText(body.target_url, MAX_URL_LENGTH) || "/produtos"));
  const informedVisitId = cleanText(body.visit_id, 64);
  const informedUpdateId = cleanText(body.visit_update_id, 64);

  // Visita informada: só vale se existir e o update for dela. Sem dono, exige a assinatura certa;
  // com dono, só no link de uma jornada (`journey_link`), sem assinatura: o `sbx-auth` só a
  // devolve se o dono for quem entrou
  let visitId: string | null = null;
  let updateId: string | null = null;
  let ownedVisit = false;
  const informedSignature = cleanText(body.visit_sig, 64);
  if (
    informedVisitId &&
    informedUpdateId &&
    UUID_PATTERN.test(informedVisitId) &&
    UUID_PATTERN.test(informedUpdateId)
  ) {
    const [visit] = await sql`
      SELECT EXISTS (
               SELECT 1 FROM public.visit_updates u
                WHERE u.id = ${informedUpdateId} AND u.visit_id = ${informedVisitId}
             ) AS found,
             EXISTS (SELECT 1 FROM public.visit_entities e WHERE e.visit_id = ${informedVisitId}) AS has_owner`;
    if (visit?.found && visit.has_owner && body.journey_link === true) {
      visitId = informedVisitId;
      updateId = informedUpdateId;
      ownedVisit = true;
    } else if (visit?.found && !visit.has_owner && (await verifyVisitSignature(informedVisitId, informedSignature))) {
      visitId = informedVisitId;
      updateId = informedUpdateId;
    }
  }

  // Destino: a página atual com os ids da visita (quando valem) e sem os ids informados
  const [path, query = ""] = targetPath.split("?");
  const params = new URLSearchParams(query);
  params.delete("visit_id");
  params.delete("visit_update_id");
  params.delete("visit_sig");
  if (visitId && updateId) {
    params.set("visit_id", visitId);
    params.set("visit_update_id", updateId);
    // Visita sem dono: o `sbx-auth` confere a assinatura de novo antes de gravar o dono
    if (!ownedVisit && informedSignature) params.set("visit_sig", informedSignature);
  }
  const targetUrl = params.toString() ? `${path}?${params.toString()}` : path;

  const handoffToken = await signSigninParameters({
    visit_id: visitId,
    visit_update_id: updateId,
    target_url: targetUrl,
    origin_url: targetUrl,
  });
  return `${SIGNIN_ROUTE}?handoff_token=${handoffToken}`;
}

/**
 * Avisa que a lista de ofertas falhou para quem está sem login (com login, quem avisa é a tela). No máximo um por hora
 * por código de erro, contado para todas as instâncias (`claim_rate_limit_alert`). Não lança.
 */
async function alertOfferSearch(req: Request, searchParams: URLSearchParams, err: OfferQueryError): Promise<void> {
  const code = String(err.errorCode || "UNKNOWN_ERROR").slice(0, 60);
  try {
    const [claim] = await sql`select public.claim_rate_limit_alert(${`offer-search-public:${code}`}) as ok`;
    if (claim?.ok !== true) return;
    const client = alertClient();
    const { ids, details } = await requestDetails(client, "public-gateway", req, getEdgeClientIp(req));
    const filters = ["sort", "categoryFilter", "propertyCategory", "state"]
      .map((name) => [name, searchParams.get(name)]).filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`).join(", ");
    await sendSystemAlert(client, {
      alert: "offer_search_error",
      context: "public-gateway: lista de ofertas sem login",
      subject: `Erro na Busca de Ofertas sem login (${code})`,
      message: err.message || "Erro desconhecido",
      ...ids,
      details: {
        ...details,
        productId: details.productId ?? searchParams.get("productId"),
        rows: [["Código do erro", code], ["Filtros", filters.slice(0, 200)], ["Página da lista", searchParams.get("pageNumber")]],
      },
      rawPayload: { error_code: code, timestamp: new Date().toISOString() },
    });
  } catch (caught: unknown) {
    logError("public-gateway: alerta da lista de ofertas", caught);
  }
}

serve(withSecurity("public-gateway", async (req: Request) => {
  const searchParams = new URL(req.url).searchParams;
  const action = searchParams.get("action");

  // ---------------------------------------------------------------------------
  // GET ?action=home — estado dos botões da home
  // ---------------------------------------------------------------------------
  if (req.method === "GET" && action === "home") {
    try {
      const products = await resolveHomeProducts(null, readEnvironment(searchParams));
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
      return { status: 200, data: await queryOffers(params) };
    } catch (caught: unknown) {
      const err = caught as OfferQueryError;
      const status = offerQueryErrorStatus(err);
      if (status === 500) {
        logError("public-gateway: lista de ofertas", err, { code: err.errorCode });
        // Página sem login: não há como conferir de quem é a visita, e ela fica vazia
        if (err.upstream) {
          recordLookupFailure(sql, req, {
            origin: "sbx", event: "offer_lookup", step: "offer_list", error: err, productId: searchParams.get("productId"), raw: { list: true },
          });
        }
        await alertOfferSearch(req, searchParams, err);
      }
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

  // ---------------------------------------------------------------------------
  // POST ?action=signin — login com o destino assinado da página atual
  // ---------------------------------------------------------------------------
  if (req.method === "POST" && action === "signin") {
    let body: PublicSigninBody;
    try {
      body = (await req.json()) as PublicSigninBody;
    } catch {
      return { status: 400, data: { success: false, code: "INVALID_PAYLOAD", message: "Corpo da requisição inválido." } };
    }
    try {
      return { status: 200, data: { success: true, data: { url: await buildSigninUrl(body) } } };
    } catch (err) {
      logError("public-gateway: destino assinado do login", err);
      return { status: 500, data: { success: false, code: "SIGNIN_UNAVAILABLE", message: "Não foi possível preparar o login." } };
    }
  }

  return { status: 400, data: { success: false, code: "INVALID_ACTION", message: "Ação não reconhecida." } };
}));
