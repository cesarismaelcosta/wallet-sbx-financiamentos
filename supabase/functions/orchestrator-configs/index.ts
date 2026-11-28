/**
 * @fileoverview EDGE FUNCTION: Orchestrator Configs (Consulta Segura de Rotas)
 * @path supabase/functions/orchestrator-configs/index.ts
 * 
 * ============================================================================
 * ARQUITETURA DE REDE E ROTEAMENTO (sbX Core - Módulo de Configuração)
 * ============================================================================
 * Este módulo fornece acesso protegido, restrito e isolado (backend-to-database) 
 * às configurações de rotas, regras de negócio, FAQs, offer_panel e consentimentos 
 * armazenados na tabela `orchestrator_configs`.
 * 
 * - MODO LEITURA (GET): Hidrata componentes e drawers do front-end com base no 
 *   contexto flexível do card (event, seller, product, category) 
 *   e perfil do cliente (PF/PJ), replicando a cascata de prioridade oficial.
 *
 * - MODO HOME (GET ?mode=home[&entity_type=PF|PJ]): devolve como cada botão
 *   da home (/produtos) deve aparecer, a partir das colunas home_key,
 *   home_status e home_order de `orchestrator_configs`:
 *     { products: [{ key, status: "visible" | "coming_soon" | "no_offers", order }] }
 *   - Considera só linhas com home_key preenchido e compatíveis com o perfil
 *     (PF, PJ ou PF+PJ; sem perfil conhecido, considera todas).
 *   - Mais de uma linha para o mesmo botão (ex.: Carros PF e PJ): vale o
 *     estado mais aberto (visible > coming_soon > hidden) e a menor ordem.
 *   - `hidden` e botões sem linha na tabela NÃO vêm na resposta (não aparecem).
 *   - Independe de is_active (que segue valendo só para a cascata).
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
 * 
 * @author César Ismael Pereira da Costa
 * @description Single Source of Truth para metadados e regras de páginas do ecossistema sbX.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { getSafeRedirectUrl } from "../_shared/security.ts";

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
 * @param {any} supabase - Cliente Supabase com privilégios de Service Role.
 * @param {any} [eventId] - Identificador do Evento.
 * @param {any} [sellerId] - Identificador do Seller.
 * @param {any} [categoryId] - Identificador da Categoria.
 * @param {any} [productId] - Identificador do Produto.
 * @param {string} [entityType] - Tipo explícito da entidade ("F", "J", "PF", "PJ").
 * @returns {Promise<any|null>} O registro de configuração correspondente ou nulo.
 */
async function resolveOrchestratorConfigs(
  supabase: SupabaseClient,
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
  const priorities = [
    { type: "EVENT", id: eventId },
    { type: "SELLER", id: sellerId },
    { type: "PRODUCT", id: productId },
    { type: "CATEGORY", id: categoryId },
  ];

  // 3. Execução da Cascata de Prioridade Baseada no Contexto Disponível
  for (const priority of priorities) {
    if (priority.id && priority.id !== "undefined") {
      debugLog(`[resolveOrchestratorConfigs] Tentando match para tipo: ${priority.type} com ID: ${priority.id} para perfil: ${currentProfile}`);

      const { data, error } = await supabase
        .from("orchestrator_configs")
        .select("*")
        .eq("lookup_id", String(priority.id)) // 👈 Cópia como String garante compatibilidade no DB caso a coluna seja texto/varchar
        .eq("config_type", priority.type)
        .eq("is_active", true)
        .in("entity_type", [currentProfile, "PF+PJ"])
        .maybeSingle();

      if (error) {
        debugLog(`[resolveOrchestratorConfigs] Erro na query: ${error.message}`);
        continue;
      }
      
      if (data) {
        debugLog(`[resolveOrchestratorConfigs] Match cravado via tipo: ${priority.type}`);
        return data;
      }
    }
  }

  return null;
}

/** URL da consulta de ofertas da Superbid por ambiente (mesma da sbx-offer-query). */
const OFFER_BASE_URLS: Record<"production" | "staging", string> = {
  production: "https://offer-query.superbid.net",
  staging: "https://offer-query.stage.superbid.net",
};

/** Tempo máximo de espera pela Superbid na contagem da home. */
const HOME_COUNT_TIMEOUT_MS = 8000;

/**
 * @function countOpenOffers
 * @description Total de lotes abertos para um filtro da Superbid (mesmos parâmetros da
 * `sbx-offer-query`, pedindo só 1 lote). `keyword` vazia = sem palavra-chave.
 * @returns {Promise<number|null>} Total, ou null se a Superbid falhar (quem chama mantém o botão).
 */
async function countOpenOffers(
  environment: "production" | "staging",
  filter: string,
  keyword: string,
): Promise<number | null> {
  const params = new URLSearchParams();
  params.append("portalId", "[2,15]");
  params.append("locale", "pt_BR");
  params.append("timeZoneId", "America/Sao_Paulo");
  params.append("searchType", "opened");
  params.append("requestOrigin", "marketplace");
  if (keyword) params.append("keyword", keyword);
  params.append("filter", filter);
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
    logError("orchestrator-configs: contagem de lotes da home", err, { environment, filter, keyword });
    return null;
  }
}

/**
 * @function resolveHomeProducts
 * @description Estado de exibição dos botões da home (modo `?mode=home`).
 * @param {any} supabase - Cliente Supabase com privilégios de Service Role.
 * @param {string|null} [entityType] - "F" | "J" | "PF" | "PJ" (opcional).
 * @param {"production"|"staging"} environment - Ambiente da Superbid (do token da sessão).
 * @returns {Promise<Array<{key: string, status: string, order: number|null}>>}
 */
async function resolveHomeProducts(
  supabase: SupabaseClient,
  entityType: string | null | undefined,
  environment: "production" | "staging",
) {
  const { data, error } = await supabase
    .from("orchestrator_configs")
    .select("home_key, home_status, home_order, home_offer_filter, offer_query_keyword, entity_type")
    .not("home_key", "is", null);

  if (error) throw new Error(`Falha ao ler configurações da home: ${error.message}`);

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
  for (const row of data || []) {
    const kw = typeof row.offer_query_keyword === "string" ? row.offer_query_keyword.trim() : "";
    if (!keywordByKey.get(row.home_key)) keywordByKey.set(row.home_key, kw);
  }

  for (const row of data || []) {
    if (profile && row.entity_type && row.entity_type !== "PF+PJ" && row.entity_type !== profile) continue;
    const status = rank[row.home_status] !== undefined ? row.home_status : "hidden";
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
    const total = await countOpenOffers(environment, offerFilter, keywordByKey.get(p.key) || "");
    if (total === 0) p.status = "no_offers";
  }));

  return products;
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
    // 4. CONEXÃO SEGURA COM O BANCO DE DADOS (Service Role Privileged)
    // =========================================================================
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } }
    );

    // =========================================================================
    // 5. HIDRATAÇÃO DO PERFIL DO USUÁRIO (Fallback via tabela entities)
    // =========================================================================
    let resolvedType = entityType;

    if (!resolvedType && auth?.user_id) {
      const { data: entityData } = await supabase
        .from("entities")
        .select("entity_type")
        .eq("id", auth.user_id)
        .maybeSingle();

      if (entityData) {
        resolvedType = entityData.entity_type;
      }
    }

    // =========================================================================
    // 5.1 MODO HOME: estado de exibição dos botões da home (/produtos)
    // =========================================================================
    if (mode === "home") {
      const environment = auth?.environment === "production" ? "production" : "staging";
      const products = await resolveHomeProducts(supabase, resolvedType, environment);
      return {
        status: 200,
        data: { success: true, data: { products } }
      };
    }

    // =========================================================================
    // 6. RESOLUÇÃO DE CONFIGURAÇÕES VIA MOTOR DE CASCATA
    // =========================================================================
    const configData = await resolveOrchestratorConfigs(
      supabase,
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
    // 7. SANITIZAÇÃO E PARSEAMENTO DE CAMPOS JSON/JSONB
    // (Garante nomes perfeitamente casados com a sua tabela)
    // =========================================================================
    const parseJson = (val: unknown, fallback: unknown): unknown => {
      if (!val) return fallback;
      if (typeof val === 'object') return val;
      try { return JSON.parse(String(val)); } catch { return fallback; }
    };

    const hydratedConfig = {
      ...configData,
      integration_details: parseJson(configData.integration_details, {}),
      rules: parseJson(configData.rules, {}),
      consent_configs: parseJson(configData.consent_configs, []),
      page_configs: parseJson(configData.page_configs, {}),
      page_faqs: parseJson(configData.page_faqs, []),
    };

    // =========================================================================
    // 8. RETORNO DE SUCESSO ESTRUTURADO (200 OK)
    // =========================================================================
    return {
      status: 200,
      data: {
        success: true,
        data: hydratedConfig
      }
    };

  } catch (caught: unknown) {
    const err = caught as Error;
    debugLog(`[orchestrator-configs Fatal Error]: ${err.message}`);
    
    // Failsafe de Erro Crítico
    return {
      status: 500,
      data: { 
        success: false, 
        code: "INTERNAL_SERVER_ERROR", 
        message: err.message || "Erro interno ao buscar configuração da rota.",
        fallback_url: originPath
      }
    };
  }
}));