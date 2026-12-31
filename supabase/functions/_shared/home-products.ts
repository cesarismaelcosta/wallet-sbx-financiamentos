/**
 * @fileoverview Estado dos botões da home (/produtos) — cálculo compartilhado
 * @path supabase/functions/_shared/home-products.ts
 *
 * Lê as colunas home_key, home_status, home_order, home_offer_filter e offer_query_keyword de
 * `orchestrator_configs` e devolve como cada botão deve aparecer (visible / coming_soon /
 * no_offers; hidden não volta). Botão `visible` com filtro é conferido na Superbid (total 0 →
 * `no_offers`; falha → mantém `visible`). Lotes abertos pelo mesmo recorte da vitrine
 * (`appendOpenOffersScope`: com keyword e evento privado aceito pela rota, inclui evento privado). Linha inativa (`is_active = false`) conta como `hidden`
 * (2026-11-30): rota desativada não aparece na home. Regras completas no cabeçalho de
 * `orchestrator-configs/index.ts`.
 *
 * Usado por `orchestrator-configs` (`?mode=home`, com sessão) e `public-gateway`
 * (`?action=home`, sem login). As rotas vêm da função do banco `get_home_routes`, pela conexão direta (`db_edge_worker`).
 *
 * Tabela `orchestrator_configs`: ninguém acessa direto, nem a chave secreta do Supabase; só por função do banco:
 *   revoke all on table public.orchestrator_configs from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [RPC] get_home_routes: rotas que têm botão na home, só com as colunas do botão
 * -------------------------------------------------------------------------
 * create or replace function public.get_home_routes()
 *  returns jsonb
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select coalesce(jsonb_agg(jsonb_build_object(
 *            'home_key', c.home_key, 'home_status', c.home_status, 'home_order', c.home_order,
 *            'home_offer_filter', c.home_offer_filter, 'offer_query_keyword', c.offer_query_keyword,
 *            'entity_type', c.entity_type, 'is_active', c.is_active, 'rules', c.rules) order by c.id), '[]'::jsonb)
 *     from public.orchestrator_configs c
 *    where c.home_key is not null;
 * $function$;
 * revoke execute on function public.get_home_routes() from public, anon, authenticated, service_role;
 * grant execute on function public.get_home_routes() to db_edge_worker;
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 *
 * Histórico:
 * - 31/12/2026: rotas lidas pela RPC `get_home_routes`, com a conexão direta, e não mais na tabela com a chave secreta. O cálculo dos botões
 *   não muda (v226).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 */

import { sql } from "./db.ts";
import { logError } from "./logger.ts";
import { appendOpenOffersScope, OFFER_BASE_URLS, routesAllowPrivateEvents } from "./offer-query.ts";


/** Rota com botão na home, como a função do banco `get_home_routes` devolve. */
type HomeRoute = {
  home_key: string;
  home_status: string;
  home_order: number | null;
  home_offer_filter: string | null;
  offer_query_keyword: string | null;
  entity_type: string | null;
  is_active: boolean | null;
  rules: unknown;
};

/** Tempo máximo de espera pela Superbid na contagem da home. */
const HOME_COUNT_TIMEOUT_MS = 8000;

/**
 * @function countOpenOffers
 * @description Total de lotes abertos para um filtro da Superbid (mesmos parâmetros da
 * `sbx-offer-query`, pedindo só 1 lote). `keyword` vazia = sem palavra-chave.
 * @returns {Promise<number|null>} Total, ou null se a Superbid falhar (quem chama mantém o botão).
 */
export async function countOpenOffers(
  environment: "production" | "staging",
  filter: string,
  keyword: string,
  allowPrivateEvents = false,
): Promise<number | null> {
  const params = new URLSearchParams();
  params.append("portalId", "[2,15]");
  params.append("locale", "pt_BR");
  params.append("timeZoneId", "America/Sao_Paulo");
  params.append("requestOrigin", "marketplace");
  if (keyword) params.append("keyword", keyword);
  appendOpenOffersScope(params, filter, keyword, allowPrivateEvents);
  params.append("pageNumber", "1");
  params.append("pageSize", "1");

  try {
    const response = await fetch(`${OFFER_BASE_URLS[environment]}/offers/?${params.toString()}`, {
      method: "GET",
      signal: AbortSignal.timeout(HOME_COUNT_TIMEOUT_MS),
      headers: {
        Accept: "application/json",
        Origin: "https://www.superbid.net",
        Referer: "https://www.superbid.net/",
      },
    });
    if (!response.ok) throw new Error(`Superbid respondeu ${response.status}`);
    const data = await response.json();
    const total = Number(data?.total ?? data?.totalElements);
    if (!Number.isFinite(total)) throw new Error("Resposta da Superbid sem total");
    return total;
  } catch (err) {
    logError("home-products: contagem de lotes da home", err, { environment, filter, keyword });
    return null;
  }
}

/**
 * @function resolveHomeProducts
 * @description Estado de exibição dos botões da home (modo `?mode=home`).
 * @param {string|null} [entityType] - "F" | "J" | "PF" | "PJ" (opcional).
 * @param {"production"|"staging"} environment - Ambiente da Superbid (do token da sessão ou, sem
 *   login, o escolhido pela `public-gateway`).
 * @returns {Promise<Array<{key: string, status: string, order: number|null}>>}
 */
export async function resolveHomeProducts(
  entityType: string | null | undefined,
  environment: "production" | "staging",
) {
  let data: HomeRoute[];
  try {
    const [row] = (await sql`SELECT public.get_home_routes() AS result`) as unknown as { result: HomeRoute[] | null }[];
    data = row?.result ?? [];
  } catch (error) {
    throw new Error(`Falha ao ler configurações da home: ${(error as Error).message}`);
  }

  const profile = entityType === "J" || entityType === "PJ"
    ? "PJ"
    : entityType === "F" || entityType === "PF"
      ? "PF"
      : null;

  const rank: Record<string, number> = { hidden: 0, coming_soon: 1, visible: 2 };
  const byKey = new Map<string, { key: string; status: string; order: number | null }>();
  // Filtro de lotes por botão (primeira linha com filtro preenchido)
  const filterByKey = new Map<string, string>();
  // Keyword por botão, de todas as linhas do botão (PF e PJ): a primeira preenchida;
  // todas vazias = "" (sem keyword). Mesma regra da sbx-offer-query.
  const keywordByKey = new Map<string, string>();
  // Evento privado aceito por botão: nenhuma linha do botão com rules.allow_private_events = false
  const rowsByKey = new Map<string, Array<{ rules?: unknown }>>();
  for (const row of data) {
    const kw = typeof row.offer_query_keyword === "string" ? row.offer_query_keyword.trim() : "";
    if (!keywordByKey.get(row.home_key)) keywordByKey.set(row.home_key, kw);
    rowsByKey.set(row.home_key, [...(rowsByKey.get(row.home_key) || []), row]);
  }

  for (const row of data) {
    if (profile && row.entity_type && row.entity_type !== "PF+PJ" && row.entity_type !== profile) continue;
    // Rota inativa: nunca aparece na home (o clique não acharia configuração ativa na cascata)
    const status = row.is_active === false
      ? "hidden"
      : rank[row.home_status] !== undefined ? row.home_status : "hidden";
    const order = typeof row.home_order === "number" ? row.home_order : null;
    const current = byKey.get(row.home_key);
    const offerFilter = typeof row.home_offer_filter === "string" ? row.home_offer_filter.trim() : "";
    if (offerFilter && !filterByKey.has(row.home_key)) filterByKey.set(row.home_key, offerFilter);

    if (!current || rank[status] > rank[current.status]) {
      byKey.set(row.home_key, { key: row.home_key, status, order });
    } else if (rank[status] === rank[current.status] && order !== null && (current.order === null || order < current.order)) {
      current.order = order;
    }
  }

  const products = [...byKey.values()]
    .filter((p) => p.status !== "hidden")
    .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));

  // Lotes abertos: só botões visíveis com filtro; total 0 → no_offers; falha → mantém visible
  await Promise.all(products.map(async (p) => {
    const offerFilter = filterByKey.get(p.key);
    if (p.status !== "visible" || !offerFilter) return;
    const total = await countOpenOffers(
      environment,
      offerFilter,
      keywordByKey.get(p.key) || "",
      routesAllowPrivateEvents(rowsByKey.get(p.key)),
    );
    if (total === 0) p.status = "no_offers";
  }));

  return products;
}
