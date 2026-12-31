/**
 * @fileoverview Consulta de lotes na Superbid (offer-query) — núcleo compartilhado
 * @path supabase/functions/_shared/offer-query.ts
 *
 * Traduz produto + ordenação + filtros (categoria, imóveis: tipo e UF) para a consulta da
 * Superbid, chama a API de ofertas e devolve a lista no mesmo formato do detalhe de oferta
 * (`sbx-offer`). Regras de negócio no cabeçalho de `sbx-offer-query/index.ts`. Keyword só a
 * cadastrada em `orchestrator_configs.offer_query_keyword`; sem cadastro = sem keyword.
 *
 * Lotes abertos (`appendOpenOffersScope`): com keyword e rota que aceita evento privado
 * (`rules.allow_private_events`, ausente = true), `filter=...;statusId:1`, que traz também lote de
 * evento privado (a Superbid os exclui com `searchType=opened`); senão `searchType=opened`.
 * Com keyword, os dois dão o mesmo total para eventos públicos (conferido em 2026-12-03).
 *
 * Usado por `sbx-offer-query` (com sessão: marca os lotes já simulados pelo cliente) e
 * `public-gateway` (`?action=offers`, sem login: sem marcação de simulação).
 * Banco só pela conexão direta (`db_edge_worker`): a palavra da busca e as regras da rota, pela função do banco
 * `get_offer_search_routes`; as simulações da pessoa, em `findSimulatedOffers`.
 *
 * Tabela `orchestrator_configs`: ninguém acessa direto, nem a chave secreta do Supabase; só por função do banco:
 *   revoke all on table public.orchestrator_configs from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [RPC] get_offer_search_routes: palavra da busca e regras das rotas das categorias de um produto
 * -------------------------------------------------------------------------
 * create or replace function public.get_offer_search_routes(p_product_id bigint)
 *  returns jsonb
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select coalesce(jsonb_agg(jsonb_build_object(
 *            'offer_query_keyword', c.offer_query_keyword, 'rules', c.rules) order by c.id), '[]'::jsonb)
 *     from public.orchestrator_configs c
 *     join public.category_types t on t.id = c.lookup_id
 *    where c.config_type = 'CATEGORY'
 *      and c.home_key is not null
 *      and t.product_id = p_product_id;
 * $function$;
 * revoke execute on function public.get_offer_search_routes(bigint) from public, anon, authenticated, service_role;
 * grant execute on function public.get_offer_search_routes(bigint) to db_edge_worker;
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 *
 * Histórico:
 * - 31/12/2026: palavra da busca e regra de evento privado lidas pela RPC `get_offer_search_routes`, e não mais em `orchestrator_configs` e
 *   `category_types` com a chave secreta. A lista não muda (v226).
 * - 31/12/2026: os lotes já simulados são lidos pela conexão direta (`db_edge_worker`), e não mais pela Data API com a chave secreta (v223).
 * - 31/12/2026: o erro da sbX vem marcado (`upstream`), para quem chama registrar a falha (v216).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 */

import { sql } from "./db.ts";
import { debugLog, logError } from "./logger.ts";
import type { Vehicle } from "./types.ts";
import type { UpstreamOffer, UpstreamAuction, UpstreamGroup, UpstreamProperty, UpstreamPhoto } from "./hydrate-data.ts";

/** Imóveis: categoria escolhida na tela → categoria da Superbid (lista fechada). */
export const PROPERTY_CATEGORY_MAP: Record<string, string> = {
  residenciais: "imoveis-residenciais",
  comerciais: "imoveis-comerciais",
  industriais: "imoveis-industriais",
  rurais: "imoveis-rurais",
};

/** Imóveis: UF escolhida na tela → nome do estado como a Superbid filtra (lista fechada). */
export const UF_STATE_MAP: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará",
  DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso",
  MS: "Mato Grosso do Sul", MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná",
  PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina",
  SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};

/**
 * Recorte de lotes abertos na consulta da Superbid. Com keyword e evento privado aceito pela rota:
 * `statusId:1` no filtro (inclui evento privado). Senão: `searchType=opened` (só eventos públicos),
 * como antes. Rotas sem keyword ficam no `opened`: sem keyword os dois recortes dão totais
 * diferentes.
 */
export function appendOpenOffersScope(
  params: URLSearchParams,
  filter: string,
  keyword: string,
  allowPrivateEvents: boolean,
): void {
  if (keyword && allowPrivateEvents) {
    params.append("filter", filter ? `${filter};statusId:1` : "statusId:1");
    return;
  }
  params.append("searchType", "opened");
  if (filter) params.append("filter", filter);
}

/**
 * A rota aceita evento privado: nenhuma das linhas do botão tem `rules.allow_private_events = false`
 * (ausente = aceita).
 */
export function routesAllowPrivateEvents(rows: Array<{ rules?: unknown }> | null | undefined): boolean {
  return !(rows || []).some(
    (r) => (r.rules as { allow_private_events?: unknown } | null | undefined)?.allow_private_events === false,
  );
}

export const OFFER_BASE_URLS: Record<"production" | "staging", string> = {
  production: "https://offer-query.superbid.net",
  staging: "https://offer-query.stage.superbid.net",
};

export const PRODUCT_MAP: Record<number, string> = {
  1: "Fin. Imobiliário",
  2: "Fin. Carros",
  3: "Fin. Máquinas Agrícolas",
  4: "Fin. Máquinas Amarelas",
  5: "Fin. Caminhões",
  6: "Home Equity",
  7: "Car Equity",
  8: "Cartão de Crédito",
  9: "Seguro Auto",
  10: "Seguro Residencial",
};

export const SORT_MAP: Record<string, string> = {
  encerramento_proximo: "endDate:asc",
  numero_lote: "lotNumber:asc;subLotNumber:asc",
  relevancia: "score:desc",
  maior_valor: "price:desc",
  menor_valor: "price:asc",
  mais_visitados: "visits:desc",
};

/** Parâmetros da consulta de lotes. */
export interface OfferQueryParams {
  productId: string | null;
  pageNumber: number;
  pageSize: number;
  sort: string;
  categoryFilter: string | null;
  /** Imóveis: chave de PROPERTY_CATEGORY_MAP (ex.: "residenciais"). */
  propertyCategory?: string | null;
  /** Imóveis: UF (ex.: "SP"). */
  state?: string | null;
  environment: "production" | "staging";
  /** Cliente logado: marca os lotes que ele já simulou. Sem login: null. */
  userId?: string | null;
}

/** Erro de negócio da consulta (código devolvido à tela). */
export type OfferQueryError = Error & { errorCode?: string; upstream?: boolean };

/** Lê os filtros da URL da requisição (mesmos nomes usados pela tela de ofertas). */
export function readOfferQueryParams(
  searchParams: URLSearchParams,
  environment: "production" | "staging",
  userId?: string | null,
): OfferQueryParams {
  return {
    productId: searchParams.get("productId"),
    pageNumber: Number(searchParams.get("pageNumber")) || 1,
    // Limite de 60 por página (a rota pública não pode pedir listas gigantes)
    pageSize: Math.min(Number(searchParams.get("pageSize")) || 30, 60),
    sort: searchParams.get("sort") || "encerramento_proximo",
    categoryFilter: searchParams.get("categoryFilter") || null,
    propertyCategory: searchParams.get("propertyCategory"),
    state: searchParams.get("state"),
    environment,
    userId: userId ?? null,
  };
}

/**
 * Quais destes lotes a pessoa já simulou neste produto, para o card mostrar "já simulado" e abrir a simulação.
 *
 * Tabelas: `simulations` e `simulation_offers`. O filtro pela pessoa (`entity_id`) é obrigatório e vem da sessão conferida,
 * nunca da tela: é ele que impede de ver a simulação dos outros. A lista de lotes vai num parâmetro só, separada por
 * vírgula (são números da Superbid, sem vírgula dentro). Da mais antiga para a mais nova: quando há mais de uma simulação
 * do mesmo lote, quem monta o mapa fica com a última, a mais nova.
 *
 * @param userId - Código da pessoa na Superbid, da sessão.
 * @param productId - Produto da lista.
 * @param offerIds - Lotes desta página (até 60).
 * @returns Um par lote e simulação por linha. Lança se o banco falhar; quem chama segue sem a marca.
 */
async function findSimulatedOffers(userId: string, productId: number, offerIds: string[]): Promise<{ id: string; offer_id: string }[]> {
  return await sql`
    SELECT s.id, o.offer_id
      FROM simulations s
      JOIN simulation_offers o ON o.simulation_id = s.id
     WHERE s.entity_id = ${userId}
       AND s.product_id = ${productId}
       AND o.offer_id = ANY (string_to_array(${offerIds.join(",")}, ','))
     ORDER BY s.created_at`;
}

/**
 * Consulta os lotes na Superbid e devolve `{ total, metadata, offers }` no formato da tela.
 * @throws OfferQueryError com `errorCode` (MISSING_PARAM, INVALID_PRODUCT,
 *   UNSUPPORTED_CATALOG_PRODUCT, UNMAPPED_PRODUCT_RULE, UPSTREAM_ERROR).
 */
export async function queryOffers(params: OfferQueryParams) {
  const productId = params.productId;
  const pageNumber = params.pageNumber;
  const pageSize = params.pageSize;
  const sort = params.sort;
  const categoryFilter = params.categoryFilter;
  const propertyCategory = PROPERTY_CATEGORY_MAP[params.propertyCategory || ""] || null;
  const stateName = UF_STATE_MAP[(params.state || "").toUpperCase()] || null;

  debugLog(
    `[DEBUG] 🔍 Parâmetros extraídos -> productId: ${productId}, sort: ${sort}, page: ${pageNumber}, size: ${pageSize}, categoryFilter: ${categoryFilter}`,
  );

  if (!productId) {
    throw Object.assign(new Error("O parâmetro 'productId' é obrigatório."), { errorCode: "MISSING_PARAM" });
  }

  const productName = PRODUCT_MAP[Number(productId)];
  if (!productName) {
    throw Object.assign(new Error(`Produto ID ${productId} não reconhecido.`), { errorCode: "INVALID_PRODUCT" });
  }

  const orderBy = SORT_MAP[sort] || "endDate:asc";

  debugLog(
    `[sbx-offer-query] Iniciando busca: [Produto: ${productName}] [Sort: ${orderBy}] [Página: ${pageNumber}]`,
  );

  // =========================================================================
  // FASE 3: ROTEAMENTO INTELIGENTE E TAXONOMIA
  // =========================================================================
  // Keyword: só a cadastrada na rota (abaixo). `readKeyword` = produto que usa a keyword da rota.
  let keyword = "";
  let readKeyword = false;
  let filter = "";

  switch (productName) {
    case "Fin. Carros":
      readKeyword = true;
      filter = "product.subCategory.category.description:carros";
      break;
    case "Fin. Caminhões":
      readKeyword = true;
      filter = "product.subCategory.category.description:caminhoes";
      break;
    case "Fin. Máquinas Agrícolas":
      readKeyword = true;
      filter = "product.subCategory.category.description:maquinas_agricolas";
      break;
    case "Fin. Máquinas Amarelas":
      readKeyword = true;
      filter = "product.subCategory.category.description:maquinas_pesadas";
      break;
    case "Fin. Imobiliário":
      // Keyword da rota de imóveis (offer_query_keyword, abaixo).
      readKeyword = true;
      filter = "product.productType.description:imoveis";
      if (propertyCategory) filter += `;product.subCategory.category.description:${propertyCategory}`;
      if (stateName) filter += `;product.location.state:${stateName}`;
      break;
    case "Cartão de Crédito":
      keyword = "";
      filter = "commercialCondition.allowsCreditCard:true";
      break;
    case "Home Equity":
    case "Car Equity":
    case "Seguro Auto":
    case "Seguro Residencial":
      throw Object.assign(new Error(`O produto '${productName}' não possui listagem de ofertas em catálogo.`), {
        errorCode: "UNSUPPORTED_CATALOG_PRODUCT",
      });
    default:
      throw Object.assign(new Error(`Regra de filtro não mapeada para: ${productName}`), {
        errorCode: "UNMAPPED_PRODUCT_RULE",
      });
  }

  // Keyword configurável (orchestrator_configs.offer_query_keyword, migração 20261128120000):
  // linhas do botão da home da categoria do produto (category_types.product_id).
  // A primeira preenchida vale; vazia, sem linha ou erro na leitura = sem keyword (todos
  // os lotes abertos do filtro). Mesma regra da contagem da home (orchestrator-configs ?mode=home).
  let allowPrivateEvents = true;
  if (readKeyword) {
    try {
      const [row] = (await sql`SELECT public.get_offer_search_routes(${Number(productId)}::bigint) AS result`) as unknown as {
        result: { offer_query_keyword: string | null; rules: unknown }[] | null;
      }[];
      const rows = row?.result ?? [];
      if (rows.length > 0) {
        const configured = rows
          .map((r) => (r.offer_query_keyword || "").trim())
          .find((kw) => kw !== "");
        keyword = configured || "";
        allowPrivateEvents = routesAllowPrivateEvents(rows);
      }
    } catch (cfgErr) {
      keyword = "";
      logError("sbx-offer-query: leitura de offer_query_keyword (segue sem keyword)", cfgErr, { productId });
    }
  }

  debugLog(
    `[DEBUG] ⚙️ Rota definida -> Produto: ${productName} | Keyword: '${keyword}' | Filter: '${filter}' | OrderBy: '${orderBy}' | CategoryId: '${categoryFilter || "N/A"}'`,
  );

  // =========================================================================
  // FASE 4: MONTAGEM DA REQUISIÇÃO UPSTREAM (Endpoint Dinâmico)
  // =========================================================================
  const env = params.environment;
  const offerBaseUrl = OFFER_BASE_URLS[env] || OFFER_BASE_URLS.staging;

  const queryParams = new URLSearchParams();
  queryParams.append("portalId", "[2,15]");
  queryParams.append("locale", "pt_BR");
  queryParams.append("timeZoneId", "America/Sao_Paulo");
  queryParams.append("preOrderBy", "orderByFirstOpenedOffersAndSecondHasPhoto");
  queryParams.append("requestOrigin", "marketplace");

  if (keyword) queryParams.append("keyword", keyword);
  appendOpenOffersScope(queryParams, filter, keyword, allowPrivateEvents);

  let endpoint = "/offers/";
  if (categoryFilter) {
    endpoint = "/seo/offers/";
    queryParams.append("urlSeo", `https://www.superbid.net/categorias/${categoryFilter}`);
  }

  queryParams.append("orderBy", orderBy);
  queryParams.append("pageNumber", pageNumber.toString());
  queryParams.append("pageSize", pageSize.toString());

  const superbidUrl = `${offerBaseUrl}${endpoint}?${queryParams.toString()}`;
  debugLog(`[DEBUG] 🌐 URL gerada para chamada Upstream: ${superbidUrl}`);

  const fetchOptions = {
    method: "GET",
    headers: {
      Accept: "application/json",
      Origin: "https://www.superbid.net",
      Referer: "https://www.superbid.net/",
    },
  };

  debugLog(`[sbx-offer-query] Executando chamada Upstream: ${superbidUrl}`);
  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(superbidUrl, fetchOptions);
  } catch (err) {
    throw Object.assign(err as Error, { upstream: true }); // o mesmo erro, marcado: a sbX não respondeu
  }
  debugLog(`[DEBUG] 📡 Status da resposta Upstream: ${upstreamResponse.status} ${upstreamResponse.statusText}`);

  if (!upstreamResponse.ok) {
    const errorBodyText = await upstreamResponse.text();
    debugLog(`[DEBUG] ❌ Erro Retornado pelo Upstream: ${errorBodyText}`);
    throw Object.assign(new Error(`Falha no Upstream (Superbid API): Status ${upstreamResponse.status}`), {
      errorCode: "UPSTREAM_ERROR",
      upstream: true,
      status: upstreamResponse.status,
    });
  }

  const upstreamData = await upstreamResponse.json();
  const rawOffers = upstreamData.offers || upstreamData.template?.groups || [];
  const totalCount = upstreamData.total || upstreamData.totalElements || rawOffers.length;

  debugLog(`[DEBUG] ✨ Sucesso Upstream! Total elements: ${totalCount} | Ofertas retornadas: ${rawOffers.length}`);

  // =========================================================================
  // FASE 5: ENRIQUECIMENTO DE SIMULAÇÕES DO CLIENTE (Esquema DDL Correto)
  // =========================================================================
  const offerIds = rawOffers.map((o: UpstreamOffer) => String(o.id));
  const simulatedMap = new Map<string, string>();

  if (offerIds.length > 0 && params.userId) {
    try {
      for (const { offer_id, id } of await findSimulatedOffers(params.userId, Number(productId), offerIds)) simulatedMap.set(String(offer_id), id);
    } catch (e) {
      debugLog("[WARNING] Erro ao buscar simulações no banco:", e);
    }
  }

  // =========================================================================
  // FASE 6: NORMALIZAÇÃO DE DADOS (Payload Idêntico ao de sbx-offer)
  // =========================================================================
  const normalizedOffers = rawOffers.map((rawOffer: UpstreamOffer) => {
    const simulationId = simulatedMap.get(String(rawOffer.id)) || null;
    // EXATAMENTE IGUAL À SBX-OFFER (card montado por buildOfferCard)
    return {
      status: 200,
      data: {
        ...buildOfferCard(rawOffer),
        is_simulated: !!simulationId, // 👈 Informações da simulação
        simulation_id: simulationId, // 👈 Informações da simulação
      },
    };
  });


  return {
    success: true,
    total: totalCount,
    metadata: {
      total_elements: totalCount,
      page_number: pageNumber,
      page_size: pageSize,
    },
    offers: normalizedOffers,
  };
}

/** Status HTTP de um erro da consulta: 400 para pedido inválido, 500 para o resto. */
export function offerQueryErrorStatus(err: OfferQueryError): number {
  return ["MISSING_PARAM", "INVALID_PRODUCT", "UNSUPPORTED_CATALOG_PRODUCT"].includes(err.errorCode as string) ? 400 : 500;
}

/**
 * Card do lote no formato da vitrine e do detalhe (`sbx-offer`): offer, manager, event, seller.
 * Usado pela vitrine (queryOffers) e pelo Screening (`_shared/screening-run.ts`, offer_data).
 */
export function buildOfferCard(rawOffer: UpstreamOffer) {
  const productTypeId = rawOffer.product?.productType?.id;
  const isVehicleCategory = [10, 11].includes(productTypeId as number);
  let vehicleData: Vehicle | undefined;

  if (isVehicleCategory) {
    const groups = rawOffer.product?.template?.groups || [];
    const getGroupProp = (groupId: string, propId: string) =>
      groups.find((g: UpstreamGroup) => g.id === groupId)?.properties.find((p: UpstreamProperty) => p.id === propId)?.value;

    vehicleData = {
      manufacture_year: Number(getGroupProp("identificacao", "anofabricacao")) || 0,
      model_year: Number(getGroupProp("identificacao", "anomodelo")) || 0,
      fipe_code: getGroupProp("financiamento", "codigofipe") || "",
    };
  }

  const eventData: UpstreamAuction = rawOffer.auction || {};

  return {
    offer: {
      offer_id: String(rawOffer.id),
      lot_number: rawOffer.lotNumber || 1,
      offer_description: rawOffer.product?.shortDesc || rawOffer.offerDescription?.offerDescription || "",
      offer_detailed_description: rawOffer.offerDescription?.offerDescription || "",
      offer_value: rawOffer.price || rawOffer.offerDetail?.referenceValue || 0,
      price_formatted: rawOffer.priceFormatted || rawOffer.offerDetail?.referenceValueFormatted || "",
      system_metric: rawOffer.systemMetric || null,
      category_id: rawOffer.product?.productType?.id || 0,
      category: rawOffer.product?.productType?.description || "",
      subcategory_id: rawOffer.product?.subCategory?.id || "",
      subcategory: rawOffer.product?.subCategory?.description || "",
      offer_status: rawOffer.offerStatus || "",
      sale_status: rawOffer.saleStatus || "",
      end_date: rawOffer.endDate || "",
      is_shopping: rawOffer.isShopping || false,
      offer_type_id: rawOffer.offerTypeId ?? null,
      location: {
        neighborhood: rawOffer.product?.location?.neighborhood || "Não informado",
        city: rawOffer.product?.location?.city || "Não informado",
        state: rawOffer.product?.location?.state || "Não informado",
        country: rawOffer.product?.location?.country || "Brasil",
      },
      ...(vehicleData && { vehicle_details: vehicleData }),
      photos:
        rawOffer.product?.galleryJson?.map((p: UpstreamPhoto) => ({
          highlight: p.highlight || false,
          link: p.link,
          thumbnail: p.thumbnailUrl,
          file_name: p.originalFileName,
          type: p.type || "photo",
          content_type: p.contentType || "image/jpeg",
        })) || [],
    },
    manager: {
      manager_id: rawOffer.manager?.id || 0,
      manager_name: rawOffer.manager?.name || "N/A",
    },
    event: {
      event_id: String(eventData.id || ""),
      event_description: eventData.desc || "",
      event_start_date: eventData.beginDate || "",
      event_end_date: eventData.endDate || "",
      modality_id: eventData.modalityId ?? null,
      modality_desc: eventData.modalityDesc || "",
      status_id: eventData.statusId ?? null,
    },
    seller: {
      seller_id: String(rawOffer.seller?.id || ""),
      legal_name: rawOffer.seller?.name || "N/A",
      trade_name: rawOffer.seller?.company?.[0]?.fantasyName || "N/A",
      economic_group: rawOffer.seller?.company?.[0]?.fantasyName || "N/A",
    },
  };
}
