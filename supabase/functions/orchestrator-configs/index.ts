/**
 * @fileoverview EDGE FUNCTION: Orchestrator Configs (Consulta Segura de Rotas)
 * @path supabase/functions/orchestrator-configs/index.ts
 * 
 * ============================================================================
 * ARQUITETURA DE REDE E ROTEAMENTO (sbX Core - Módulo de Configuração)
 * ============================================================================
 * Este módulo fornece acesso protegido, restrito e isolado (backend-to-database) 
 * às configurações de rotas, regras de negócio, FAQs, offer_panel e consentimentos 
 * armazenados na tabela `orchestrator_configs`. A tabela não é lida direto: as rotas vêm das funções do banco
 * `get_journey_routes` (`_shared/orchestrator-configs.ts`) e `get_home_routes` (`_shared/home-products.ts`), com o `db_edge_worker`.
 * 
 * - MODO LEITURA (GET): resolve a rota pelo contexto do card (event, seller, product, category)
 *   e perfil do cliente (PF/PJ), na cascata de prioridade oficial, e devolve SÓ `rules`
 *   (`{ success, data: { rules } }`; 2026-12-05). Quem chama tem só a sessão do hub (cliente):
 *   o resto da linha (integration_details, filtros, palavra de financiamento, page_configs…) é
 *   interno e não sai daqui. Único uso do cliente: faixa de valor em produtos.ofertas
 *   (rules.min_property_value / max_property_value). A equipe vê a linha inteira no Sandbox pela
 *   RPC get_backoffice_route_config (migração 20261205380000, só backoffice). A jornada não usa
 *   esta função: orchestrator e financial-gateway leem a config no servidor
 *   (_shared/orchestrator-configs.ts).
 *
 * - MODO HOME (GET ?mode=home[&entity_type=PF|PJ]): devolve como cada botão
 *   da home (/produtos) deve aparecer, a partir das colunas home_key,
 *   home_status e home_order de `orchestrator_configs`:
 *     { products: [{ key, status: "visible" | "coming_soon" | "no_offers", order }] }
 *   - Considera só linhas com home_key preenchido e compatíveis com o perfil
 *     (PF, PJ ou PF+PJ; sem perfil conhecido, considera todas). O perfil vem do cadastro da
 *     última visita da própria pessoa (`_shared/own-entity.ts`, tabela `visit_entities`), pelo
 *     código e pelo login do token; `entity_type` na URL vale no lugar dele.
 *   - Mais de uma linha para o mesmo botão (ex.: Carros PF e PJ): vale o
 *     estado mais aberto (visible > coming_soon > hidden) e a menor ordem.
 *   - `hidden` e botões sem linha na tabela NÃO vêm na resposta (não aparecem).
 *   - Linha inativa (is_active = false) conta como `hidden` (2026-11-30): rota
 *     desativada não aparece na home, qualquer que seja o home_status. Antes a home
 *     ignorava o is_active, e um botão `visible` de rota inativa dava erro no clique.
 *   - Lotes abertos (coluna home_offer_filter, migração 20261128100000): botão
 *     `visible` com filtro preenchido é conferido na Superbid (offer-query, mesma
 *     consulta da `sbx-offer-query`: keyword + o filtro, pageSize=1, lê o `total`).
 *     Keyword = coluna offer_query_keyword (migração 20261128120000) das linhas do
 *     botão: a primeira preenchida; todas vazias = sem keyword (todos os lotes
 *     abertos do filtro, para teste). Mesma regra da `sbx-offer-query`. Total 0 → status `no_offers` (a home
 *     mostra o botão desabilitado com "Aguarde novos lotes"). Ambiente da
 *     Superbid vem do token (`auth.environment`). As consultas rodam em
 *     paralelo com limite de 8 s; se a Superbid falhar, o botão fica `visible`
 *     e o erro vai para o log (`logError`). Filtro vazio = não consulta
 *     (cartão, equity, seguros).
 *   - O cálculo fica em `_shared/home-products.ts`, o mesmo usado pela `public-gateway`
 *     (home sem login).
 * 
 * Histórico:
 * - 31/12/2026: rotas lidas pelas funções do banco `get_journey_routes` e `get_home_routes`, e não mais na tabela com a chave secreta. A
 *   ordem de prioridade e a resposta não mudam (v226).
 * - 31/12/2026: PF ou PJ lido da última visita da pessoa; antes procurava na tabela `entities`, que não existe, e a home
 *   nunca sabia o perfil. Sem cadastro ou com falha do banco, mostra os botões dos dois perfis, como antes (v221).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 28/12/2026: erro interno responde como indisponibilidade; o texto original fica só no log.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @description Single Source of Truth para metadados e regras de páginas do ecossistema sbX.
 */

import { serve } from "../_shared/deps/http.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { UNAVAILABLE_MESSAGE } from "../_shared/customer-error.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { getSafeRedirectUrl } from "../_shared/security.ts";
import { resolveHomeProducts } from "../_shared/home-products.ts";
import { sql } from "../_shared/db.ts";
import { findOwnEntity } from "../_shared/own-entity.ts";
import { getJourneyRoutes, type JourneyRouteIds, type OrchestratorConfigRow } from "../_shared/orchestrator-configs.ts";

/**
 * ============================================================================
 * HELPER FUNCTIONS (Motor de Decisão e Cascata Hierárquica Flexível)
 * ============================================================================
 */

/**
 * @function resolveOrchestratorConfigs
 * @description Réplica exata da lógica de cascata adaptada para múltiplos contextos de cards.
 * Opera via "Filtro de Prioridade": EVENT > SELLER > PRODUCT > CATEGORY,
 * validando estritamente o perfil da entidade (PF vs PJ) e o status ativo.
 * 
 * @param {any} [eventId] - Identificador do Evento.
 * @param {any} [sellerId] - Identificador do Seller.
 * @param {any} [categoryId] - Identificador da Categoria.
 * @param {any} [productId] - Identificador do Produto.
 * @param {string} [entityType] - Tipo explícito da entidade ("F", "J", "PF", "PJ").
 * @returns {Promise<any|null>} O registro de configuração correspondente ou nulo.
 */
async function resolveOrchestratorConfigs(
  eventId?: string | null,
  sellerId?: string | null,
  categoryId?: string | null,
  productId?: string | null,
  entityType?: "F" | "J" | "PF" | "PJ" | string | null, 
) {
  // 1. Determinação do Perfil Ativo Blindada (PF vs PJ)
  // Corrige o bug caso o input já venha explicitamente como "PJ" ou "PF"
  const currentProfile = (entityType === "J" || entityType === "PJ") ? "PJ" : "PF";

  // 2. Ordem de prioridade oficial da arquitetura sbX cobrindo todos os contextos de cards
  const priorities: { type: keyof JourneyRouteIds; id?: string | null }[] = [
    { type: "EVENT", id: eventId },
    { type: "SELLER", id: sellerId },
    { type: "PRODUCT", id: productId },
    { type: "CATEGORY", id: categoryId },
  ];

  // Id que não é número inteiro não acha rota: fica fora da consulta, sem atrapalhar os outros contextos
  const valid = priorities
    .map((priority) => ({ type: priority.type, id: Number(priority.id) }))
    .filter((priority) => Number.isSafeInteger(priority.id) && priority.id > 0);
  if (valid.length === 0) return null;

  let rows: OrchestratorConfigRow[];
  try {
    rows = await getJourneyRoutes(Object.fromEntries(valid.map((priority) => [priority.type, priority.id])), currentProfile);
  } catch (error) {
    debugLog(`[resolveOrchestratorConfigs] Erro na query: ${(error as Error).message}`);
    return null;
  }

  // 3. Execução da Cascata de Prioridade Baseada no Contexto Disponível
  for (const priority of valid) {
    const matches = rows.filter((row) => row.config_type === priority.type && Number(row.lookup_id) === priority.id);
    // Duas rotas ativas para o mesmo contexto e perfil: não há como escolher, passa para o próximo
    if (matches.length > 1) {
      debugLog(`[resolveOrchestratorConfigs] Mais de uma rota ativa para ${priority.type} com ID: ${priority.id}`);
      continue;
    }
    if (matches.length === 1) {
      debugLog(`[resolveOrchestratorConfigs] Match cravado via tipo: ${priority.type}`);
      return matches[0];
    }
  }

  return null;
}

/**
 * ============================================================================
 * HANDLER PRINCIPAL (E/S SEGURA DE CONFIGURAÇÕES DE ROTA)
 * ============================================================================
 */
serve(withSecurity('orchestrator-configs', async (req: Request, ctx?: RequestContext) => {
  // Captura preventiva do header de rastreio (usado no fallback do erro interno, mais abaixo)
  const originPath = getSafeRedirectUrl(req.headers.get("x-original-url") || "/");

  try {
    // 1. Restrição Estrita de Método HTTP (Apenas Leitura via GET)
    if (req.method !== "GET") {
      return {
        status: 405,
        data: { success: false, code: "METHOD_NOT_ALLOWED", message: "Método HTTP não permitido." }
      };
    }

    // =========================================================================
    // 2. SEGURANÇA: Validação de Identidade
    // [v2.0.0]: sessão já validada centralmente pelo wrapper (registry.ts:
    // authMode.type === 'session', enforcement: 'wrapper') — `ctx.auth`
    // chega pronto aqui. SESSION_EXPIRED (com handoff token) e UNAUTHORIZED
    // são tratados em `_shared/session-guard.ts`; o handler nem chega a
    // rodar se a sessão for inválida.
    // =========================================================================
    const auth = ctx?.auth;

    // =========================================================================
    // 3. EXTRACÃO DE PARÂMETROS DA URL (Contexto Multidimensional de Cards)
    // =========================================================================
    const url = new URL(req.url);
    const eventId = url.searchParams.get("event_id");
    const sellerId = url.searchParams.get("seller_id");
    const categoryId = url.searchParams.get("category_id");
    const productId = url.searchParams.get("product_id");
    const entityType = url.searchParams.get("entity_type");
    const mode = url.searchParams.get("mode");

    if (mode !== "home" && !eventId && !sellerId && !productId && !categoryId) {
      return {
        status: 400,
        data: { 
          success: false, 
          code: "MISSING_PARAMETER", 
          message: "É obrigatório informar ao menos um parâmetro de contexto do card (event_id, seller_id, product_id ou category_id)." 
        }
      };
    }

    // =========================================================================
    // 4. PERFIL DO USUÁRIO (PF ou PJ): cadastro da última visita da própria pessoa.
    //    Falha do banco não derruba a home: segue sem perfil, como quem não tem visita.
    // =========================================================================
    let resolvedType: string | null | undefined = entityType;

    if (!resolvedType && auth) {
      try {
        resolvedType = (await findOwnEntity(sql, auth))?.entity_type;
      } catch (err) {
        logError("orchestrator-configs: perfil da pessoa", err);
      }
    }

    // =========================================================================
    // 4.1 MODO HOME: estado de exibição dos botões da home (/produtos)
    // =========================================================================
    if (mode === "home") {
      const environment = auth?.environment === "production" ? "production" : "staging";
      const products = await resolveHomeProducts(resolvedType, environment);
      return {
        status: 200,
        data: { success: true, data: { products } }
      };
    }

    // =========================================================================
    // 5. RESOLUÇÃO DE CONFIGURAÇÕES VIA MOTOR DE CASCATA
    // =========================================================================
    const configData = await resolveOrchestratorConfigs(
      eventId,
      sellerId,
      categoryId,
      productId,
      resolvedType
    );

    if (!configData) {
      return {
        status: 404,
        data: { success: false, code: "CONFIG_NOT_FOUND", message: "Nenhuma configuração ativa encontrada para os parâmetros informados." }
      };
    }

    // =========================================================================
    // 6. RESPOSTA: só `rules` (o resto da linha é interno; ver cabeçalho)
    // =========================================================================
    const parseJson = (val: unknown, fallback: unknown): unknown => {
      if (!val) return fallback;
      if (typeof val === 'object') return val;
      try { return JSON.parse(String(val)); } catch { return fallback; }
    };

    return {
      status: 200,
      data: {
        success: true,
        data: { rules: parseJson(configData.rules, {}) }
      }
    };

  } catch (caught: unknown) {
    const err = caught as Error;
    logError("orchestrator-configs", err);
    
    // Failsafe de Erro Crítico
    return {
      status: 500,
      data: { 
        success: false, 
        code: "INTERNAL_SERVER_ERROR", 
        message: UNAVAILABLE_MESSAGE, // o texto original (banco, configuração) fica só no log
        fallback_url: originPath
      }
    };
  }
}));