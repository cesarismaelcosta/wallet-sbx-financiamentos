/**
 * @fileoverview Edge Function: SBX-OFFER-QUERY (BFF - Stateless com Debug Exaustivo e Normalização)
 * @path supabase/functions/sbx-offer-query/index.ts
 *
 * ============================================================================
 * [ARQUITETURA & CLEAN ARCHITECTURE - DOCUMENTAÇÃO DE NEGÓCIO]
 * ============================================================================
 * BFF (Backend for Frontend) responsável por traduzir a intenção do usuário
 * (Produto + Ordenação + Categoria) para a taxonomia complexa da API da Superbid.
 *
 * DIRETRIZES DE ENGENHARIA E PRODUTO APLICADAS:
 *
 * 1. REGRA DE OURO DO FINANCIAMENTO:
 *    Para blindar nosso BFF contra inconsistências de roteamento da Superbid
 *    (urlSeo vs categoryId), nós SEMPRE forçamos a busca utilizando o parâmetro
 *    de filtro raiz (`product.subCategory.category.description`). Isso unifica
 *    o comportamento para Carros, Caminhões, Máquinas e Imóveis.
 *
 * 2. REGRA DO CARTÃO DE CRÉDITO:
 *    Mapeado como uma condição comercial. Ele zera a `keyword` e injeta a
 *    flag booleana direta no parâmetro `filter`
 *    (`commercialCondition.allowsCreditCard:true`).
 *
 * 3. FALLBACK DE ORDENAÇÃO:
 *    Focado em conversão. Se o front-end não enviar ordem, o sistema assume
 *    "encerramento_proximo" (endDate:asc) para gerar senso de urgência.
 *
 * 4. NORMALIZAÇÃO DE PAYLOAD (Contrato Oficial):
 *    Transforma a resposta de listagem da API (array de ofertas) para o contrato
 *    padrão de "Detalhe de Oferta" (sbx-offer), garantindo que a UI consuma
 *    exatamente os mesmos campos, independente da origem.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import type { Vehicle } from "../_shared/types.ts";
import type { UpstreamOffer, UpstreamAuction, UpstreamGroup, UpstreamProperty, UpstreamPhoto } from "../_shared/hydrate-data.ts";

/** Simulação do cliente com os lotes vinculados (select ... simulation_offers!inner(offer_id)). */
type UserSimulation = {
  id: string | number;
  simulation_offers: { offer_id?: string | number } | { offer_id?: string | number }[] | null;
};

/** Imóveis: categoria escolhida na tela → categoria da Superbid (lista fechada). */
const PROPERTY_CATEGORY_MAP: Record<string, string> = {
  residenciais: "imoveis-residenciais",
  comerciais: "imoveis-comerciais",
  industriais: "imoveis-industriais",
  rurais: "imoveis-rurais",
};

/** Imóveis: UF escolhida na tela → nome do estado como a Superbid filtra (lista fechada). */
const UF_STATE_MAP: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará",
  DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso",
  MS: "Mato Grosso do Sul", MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná",
  PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina",
  SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};

const OFFER_BASE_URLS = {
  production: "https://offer-query.superbid.net",
  staging: "https://offer-query.stage.superbid.net",
};

const PRODUCT_MAP: Record<number, string> = {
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

const SORT_MAP: Record<string, string> = {
  encerramento_proximo: "endDate:asc",
  numero_lote: "lotNumber:asc;subLotNumber:asc",
  relevancia: "score:desc",
  maior_valor: "price:desc",
  menor_valor: "price:asc",
  mais_visitados: "visits:desc",
};

serve(
  withSecurity("sbx-offer-query", async (req: Request, ctx?: RequestContext) => {
    debugLog(`[DEBUG] 🚀 Requisição recebida na Edge Function sbx-offer-query`);

    // =========================================================================
    // FASE 1: [v2.0.0] SESSÃO JÁ VALIDADA PELO WRAPPER
    // Sessão validada centralmente pelo wrapper (registry.ts: authMode.type
    // === 'session', enforcement: 'wrapper') via `_shared/session-guard.ts`
    // — `ctx.auth` chega pronto aqui. SESSION_EXPIRED/UNAUTHORIZED (com
    // handoff token) são tratados lá; o handler nem chega a rodar se a
    // sessão for inválida. A checagem manual (`validateRequest` + montagem
    // de handoff token na mão) que existia aqui foi removida.
    //
    // [v2.1.0]: esta rota era POST; a extração de visit_id/visit_update_id
    // da query do x-original-url mesmo sendo POST era coberta por uma
    // extensão específica do session-guard (v2.0.1). Agora que a rota é GET,
    // isso já é o comportamento padrão do branch genérico (não-POST) do
    // session-guard — a extensão v2.0.1 continua lá, só deixou de ser
    // necessária pra esta chamada especificamente.
    // =========================================================================
    const auth = ctx?.auth;
    debugLog(`[DEBUG] ✅ Sessão validada pelo wrapper. Ambiente: ${auth?.environment || "staging"}`);

    // =========================================================================
    // ✨ INSTANCIAÇÃO DO CLIENTE SUPABASE (Escopo Global da Edge Function)
    // =========================================================================
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });

    // =========================================================================
    // FASE 2: PARSE DO REQUEST & APLICAÇÃO DE FALLBACKS (PRODUTO)
    // =========================================================================
    try {
      // [v2.1.0 — GET]: rota convertida de POST pra GET (é uma consulta pura
      // de catálogo, sem efeito colateral — a própria chamada upstream que
      // ela faz mais abaixo já é um GET). Parâmetros agora vêm da query
      // string da requisição, não mais do corpo.
      const incomingParams = new URL(req.url).searchParams;
      debugLog(`[DEBUG] 📦 Query recebida: ${incomingParams.toString()}`);

      const productId = incomingParams.get("productId");
      const pageNumber = Number(incomingParams.get("pageNumber")) || 1;
      const pageSize = Number(incomingParams.get("pageSize")) || 30;
      const sort = incomingParams.get("sort") || "encerramento_proximo";
      const categoryFilter = incomingParams.get("categoryFilter") || null;
      // Imóveis: filtros da tela (só valores das listas fechadas acima)
      const propertyCategory = PROPERTY_CATEGORY_MAP[incomingParams.get("propertyCategory") || ""] || null;
      const stateName = UF_STATE_MAP[(incomingParams.get("state") || "").toUpperCase()] || null;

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
      let keyword = "";
      let filter = "";

      switch (productName) {
        case "Fin. Carros":
          keyword = "financiamentosuperbidpay";
          filter = "product.subCategory.category.description:carros";
          break;
        case "Fin. Caminhões":
          keyword = "financiamentosuperbidpay";
          filter = "product.subCategory.category.description:caminhoes";
          break;
        case "Fin. Máquinas Agrícolas":
          keyword = "financiamentosuperbidpay";
          filter = "product.subCategory.category.description:maquinas_agricolas";
          break;
        case "Fin. Máquinas Amarelas":
          keyword = "financiamentosuperbidpay";
          filter = "product.subCategory.category.description:maquinas_pesadas";
          break;
        case "Fin. Imobiliário":
          // Mesma marcação dos veículos: só imóveis com "financiamentosuperbidpay"
          // na descrição do lote (padrão; configurável em offer_query_keyword, abaixo).
          keyword = "financiamentosuperbidpay";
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
      // A primeira preenchida vale; todas vazias = sem keyword (todos os lotes abertos,
      // para teste). Sem linha ou erro na leitura: mantém o padrão acima. Mesma regra
      // da contagem da home (orchestrator-configs ?mode=home).
      if (keyword) {
        try {
          const { data: categories, error: catError } = await supabase
            .from("category_types")
            .select("id")
            .eq("product_id", Number(productId));
          if (catError) throw catError;
          const categoryIds = (categories || []).map((c: { id: number }) => c.id);
          if (categoryIds.length > 0) {
            const { data: rows, error: cfgError } = await supabase
              .from("orchestrator_configs")
              .select("offer_query_keyword")
              .eq("config_type", "CATEGORY")
              .in("lookup_id", categoryIds)
              .not("home_key", "is", null);
            if (cfgError) throw cfgError;
            if (rows && rows.length > 0) {
              const configured = rows
                .map((r: { offer_query_keyword: string | null }) => (r.offer_query_keyword || "").trim())
                .find((kw: string) => kw !== "");
              keyword = configured || "";
            }
          }
        } catch (cfgErr) {
          logError("sbx-offer-query: leitura de offer_query_keyword (mantém o padrão)", cfgErr, { productId });
        }
      }

      debugLog(
        `[DEBUG] ⚙️ Rota definida -> Produto: ${productName} | Keyword: '${keyword}' | Filter: '${filter}' | OrderBy: '${orderBy}' | CategoryId: '${categoryFilter || "N/A"}'`,
      );

      // =========================================================================
      // FASE 4: MONTAGEM DA REQUISIÇÃO UPSTREAM (Endpoint Dinâmico)
      // =========================================================================
      const env = auth!.environment || "staging";
      const offerBaseUrl = OFFER_BASE_URLS[env] || OFFER_BASE_URLS.staging;

      const queryParams = new URLSearchParams();
      queryParams.append("portalId", "[2,15]");
      queryParams.append("locale", "pt_BR");
      queryParams.append("timeZoneId", "America/Sao_Paulo");
      queryParams.append("searchType", "opened");
      queryParams.append("preOrderBy", "orderByFirstOpenedOffersAndSecondHasPhoto");
      queryParams.append("requestOrigin", "marketplace");

      if (keyword) queryParams.append("keyword", keyword);
      if (filter) queryParams.append("filter", filter);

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
      const upstreamResponse = await fetch(superbidUrl, fetchOptions);
      debugLog(`[DEBUG] 📡 Status da resposta Upstream: ${upstreamResponse.status} ${upstreamResponse.statusText}`);

      if (!upstreamResponse.ok) {
        const errorBodyText = await upstreamResponse.text();
        debugLog(`[DEBUG] ❌ Erro Retornado pelo Upstream: ${errorBodyText}`);
        throw Object.assign(new Error(`Falha no Upstream (Superbid API): Status ${upstreamResponse.status}`), {
          errorCode: "UPSTREAM_ERROR",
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
      const simulatedMap = new Map();

      if (offerIds.length > 0 && auth?.user_id) {
        try {
          const { data: userSims, error: simError } = await supabase
            .from("simulations")
            .select(
              `
            id,
            product_id,
            entity_id,
            simulation_offers!inner (
              offer_id
            )
          `,
            )
            .eq("entity_id", auth?.user_id)
            .eq("product_id", Number(productId))
            .in("simulation_offers.offer_id", offerIds);

          if (simError) {
            debugLog(`[ERROR] Erro na query do Supabase: ${JSON.stringify(simError)}`);
          } else if (userSims) {
            (userSims as unknown as UserSimulation[]).forEach((sim) => {
              const offers = Array.isArray(sim.simulation_offers) ? sim.simulation_offers : [sim.simulation_offers];

              offers.forEach((so) => {
                if (so?.offer_id) {
                  simulatedMap.set(String(so.offer_id), sim.id);
                }
              });
            });
          }
        } catch (e) {
          debugLog("[WARNING] Erro ao buscar simulações no banco:", e);
        }
      }

      // =========================================================================
      // FASE 6: NORMALIZAÇÃO DE DADOS (Payload Idêntico ao de sbx-offer)
      // =========================================================================
      const normalizedOffers = rawOffers.map((rawOffer: UpstreamOffer) => {
        const offerIdStr = String(rawOffer.id);
        const simulationId = simulatedMap.get(offerIdStr) || null;
        const isSimulated = !!simulationId;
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

        // EXATAMENTE IGUAL À SBX-OFFER
        return {
          status: 200,
          data: {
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
            is_simulated: isSimulated, // 👈 Informações da simulação
            simulation_id: simulationId, // 👈 Informações da simulação
          },
        };
      });

      // =========================================================================
      // FASE 7: CONTRATO DE RESPOSTA BFF (Padrão Unificado com withSecurity)
      // =========================================================================
      return {
        status: 200,
        data: {
          success: true,
          total: totalCount,
          metadata: {
            total_elements: totalCount,
            page_number: pageNumber,
            page_size: pageSize,
          },
          offers: normalizedOffers,
        },
      };
    } catch (caught: unknown) {
      const err = caught as Error & { errorCode?: string };
      debugLog(`[DEBUG] 💥 ERRO OPERACIONAL: ${err.message} | Code: ${err.errorCode || "UNKNOWN"}`);
      const statusCode = ["MISSING_PARAM", "INVALID_PRODUCT", "UNSUPPORTED_CATALOG_PRODUCT"].includes(err.errorCode as string)
        ? 400
        : 500;

      return {
        status: statusCode,
        data: {
          success: false,
          code: err.errorCode || "UNKNOWN_ERROR",
          message: err.message || "Erro interno ao processar a busca de ofertas.",
        },
      };
    }
  }),
);
