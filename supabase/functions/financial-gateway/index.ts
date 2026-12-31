/**
 * @fileoverview FINANCIAL GATEWAY - HUB DE INTEGRAÇÃO DE CRÉDITO
 * @path supabase/functions/financial-gateway/index.ts
 *
 * @version 2.1.0
 * @description Ponto central de orquestração entre o ecossistema sbX e parceiros financeiros (Fandi, FlowCredi).
 *
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: ZERO-TRUST & HYDRATION
 * ============================================================================
 * [MUDANÇAS ARQUITETURAIS - THIN PAYLOADS]:
 * 1. {Payload Descarte}: O gateway não confia mais no request. Extrai apenas os IDs
 *    e as opções do usuário usando `pickThin`.
 * 2. {S2S Hydration}: Constrói o contexto da transação lendo dados seguros do
 *    Banco de Dados e da API Superbid (`hydrateVisitContext`).
 * 3. {Gatekeepers}: Os middlewares agora validam o "Trusted Payload" montado
 *    server-side, impossibilitando fraudes via API manipulada.
 *
 * [CORREÇÕES v2.1.0 — BLOQUEANTES DA REFATORAÇÃO]:
 * 4. {Config Rehydration}: `pickThin` descarta `rules`/`page_configs`/`consent_configs`
 *    que antes vinham do cliente. O gateway agora RECONSTRÓI essa config
 *    server-side via `resolveOrchestratorConfigs`, usando event/seller/product/
 *    subcategory/category da oferta confiável. Sem isso o motor de crédito
 *    rodaria sem regra de negócio.
 * 5. {Partner/Product Trust}: `partner_id` deixa de ser palavra final do cliente —
 *    a config resolvida tem precedência; o valor do payload é só sugestão.
 * 6. {Integrity Once}: a validação relacional roda UMA vez aqui, em `mode: "link"`
 *    (o vínculo `visit_offers` pode estar em voo no `waitUntil`), e marca
 *    `__integrity_validated` para o handler não repetir o roundtrip.
 * 7. {Raw Payload Thin}: `raw_client_payload` guarda o THIN sanitizado, não o
 *    corpo bruto — evita persistir PII/valores injetados pelo cliente.
 *
 * Histórico:
 * - 31/12/2026: `validateSimulationIntegrity` lê o banco pela conexão direta e não recebe mais o cliente do Supabase (v223).
 * - 31/12/2026: oferta que não veio porque a sbX falhou é gravada com a origem `sbx` (v216). A resposta ao cliente não muda.
 * - 31/12/2026: cada etapa da simulação vira um evento em simulation_events (`_shared/simulation-events.ts`), inclusive o
 *   pedido recusado antes de simular. A resposta ao cliente não muda (v215).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 28/12/2026: erro técnico responde como indisponibilidade (`_shared/customer-error.ts`); o original vai só para o log.
 * - 27/12/2026: step `CHOOSE_CONDITION`: grava a condição que o cliente marcou no passo de ofertas (`chosen-condition.ts`).
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { serve } from "../_shared/deps/http.ts";
import { createClient } from "../_shared/deps/supabase.ts";

// Importações do ecossistema local e de parceiros
import { processSimulation } from "./simulation-handler.ts";
import { readChosenCondition, saveChosenCondition } from "./chosen-condition.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { SIGNIN_ROUTE } from "../_shared/app-routes.ts";
import { validateOfferAccess, validateSimulationIntegrity } from "../_shared/gateKeeper.ts";
import { customerError } from "../_shared/customer-error.ts";
import { debugLog, logError } from "../_shared/logger.ts";

// 🔥 NOVA ARQUITETURA: Fonte Única da Verdade Server-Side
import { hydrateVisitContext, pickThin } from "../_shared/hydrate-data.ts";
import { isPrivateEventBlocked, resolveOrchestratorConfigs } from "../_shared/orchestrator-configs.ts";
import { sql } from "../_shared/db.ts";
import { lookupErrorText, lookupReason } from "../_shared/lookup-failures.ts";
import type { SimulationPayload } from "../_shared/types.ts";

import { getSafeRedirectUrl } from "../_shared/security.ts";
import { captureInfrastructureSync } from "../_shared/infrastructure.ts";
import { createEventTrail, type SimulationEventName } from "../_shared/simulation-events.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

serve(withSecurity('financial-gateway', async (req: Request, secCtx?: RequestContext) => {
  // Descoberta da Origem da Navegação (Usado para o Fallback de Erro)
  const originPath = getSafeRedirectUrl(req.headers.get("x-original-url") || "/");
  const authPath = getSafeRedirectUrl(req.headers.get("x-auth-fallback-url") || SIGNIN_ROUTE);

  // Escopo amplo para acesso nos Catchs e tratamento de sessão
  let payload: SimulationPayload | null = null;

  // Eventos desta simulação (simulation_events), gravados em segundo plano no fim. `stage`: etapa a que pertence um erro
  // que ninguém registrou até o tratamento final.
  const events = createEventTrail(sql);
  let stage: SimulationEventName = "simulation_requested";
  // Parceiro e produto pedidos: valem no evento enquanto o servidor não resolveu os de verdade
  let asked: { partner_id?: unknown; product_id?: unknown; offer_id?: unknown } = {};

  try {
    // =========================================================================
    // 1. SEGURANÇA BÁSICA: IDENTIDADE JÁ VALIDADA PELO WRAPPER
    // [v2.0.0]: sessão já validada centralmente pelo wrapper (registry.ts:
    // authMode.type === 'session', enforcement: 'wrapper') via
    // `_shared/session-guard.ts` — `secCtx.auth` chega pronto aqui.
    // SESSION_EXPIRED/UNAUTHORIZED (com handoff token) são tratados lá; o
    // handler nem chega a rodar se a sessão for inválida. A checagem manual
    // que existia aqui (`validateRequest` + montagem de handoff token na
    // mão) foi removida. [NOTA]: o parâmetro do wrapper foi nomeado
    // `secCtx` (não `ctx`) de propósito — este arquivo já usa `ctx` como
    // nome local pro contexto hidratado da visita (`hydrateVisitContext`,
    // logo abaixo), e reusar o nome criaria sombreamento confuso.
    // =========================================================================
    const auth = secCtx?.auth;

    // =========================================================================
    // 2. ROTA PRINCIPAL: THIN PAYLOAD & SERVER-SIDE HYDRATION
    // =========================================================================

    // Cliente Supabase Service Role necessário para validações que requerem Bypass de RLS
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), {
      auth: { persistSession: false },
    });

    try {

      if (req.method !== "POST") {
        return { status: 405, data: { error: "Método HTTP não permitido." } };
      }

      // [v2.0.0]: corpo já lido uma vez pelo wrapper (necessário pra montar o
      // handoff token em caso de sessão expirada) e repassado em `secCtx.rawBody`
      // — não podemos ler `req.text()` de novo aqui (stream já consumido).
      const rawBody = secCtx?.rawBody || "";
      if (!rawBody) throw new Error("INVALID_PAYLOAD: Payload ausente na requisição POST.");

      // 🔥 [THIN PAYLOAD ENFORCEMENT]:
      // Joga fora sumariamente qualquer CPF, Valor ou Oferta que o Front-end mandou.
      // Fica apenas com IDs (visit, offer, etc) e inputs selecionados (Prazo, Entrada).
      let rawClientPayload: unknown;
      try {
        rawClientPayload = JSON.parse(rawBody);
      } catch {
        throw new Error("INVALID_PAYLOAD: Corpo da requisição não é um JSON válido.");
      }
      const thin = pickThin(rawClientPayload);

      // Origem sem a consulta externa da cidade: o motor troca pela completa quando ela chega
      const { geoPending: _geoPending, ...fastInfra } = captureInfrastructureSync(req);
      events.infra = fastInfra;
      events.ids = {
        visit_id: thin.visit_id, visit_update_id: thin.visit_update_id, simulation_id: thin.simulation_id,
        product_id: thin.product_id, step: "simulation",
      };
      asked = { partner_id: thin.partner_id, product_id: thin.product_id, offer_id: thin.offer_id };
      if (thin.step === "CHOOSE_CONDITION") {
        stage = "condition_chosen";
        events.ids.step = "offers";
      } else if (thin.step === "SUBMIT_LEAD") {
        stage = "proposal_requested";
        events.ids.step = "personal_data";
      }

      if (!thin.visit_id || !thin.visit_update_id) {
        debugLog("🚨 [Gateway POST] Requisição recusada: visit_id e visit_update_id são estritamente obrigatórios.");
        throw new Error("PROFILE_UNAVAILABLE");
      }

      // 🔄 [SERVER-SIDE HYDRATION]:
      // Constrói a verdade da jornada batendo no Banco de Dados + API Superbid.
      // Simulação SEMPRE em modo "full": precisamos do valor real da oferta.
      debugLog(`🔄 [Gateway POST] Hidratando Jornada Server-Side para Visita: ${thin.visit_id}`);

      const ctx = await hydrateVisitContext({
        sql,
        visitId: thin.visit_id,
        visitUpdateId: thin.visit_update_id,
        offerId: thin.offer_id,
        userId: auth?.user_id,
        environment: auth?.environment as "staging" | "production",
        mode: "full",
      });
      events.hidden = [ctx.trustedEntity?.name, ctx.trustedEntity?.email, ctx.trustedEntity?.document, ctx.trustedEntity?.phone]
        .flatMap((text) => (text ? [String(text)] : []));

      // ⚙️ [CONFIG REHYDRATION]:
      // As regras de negócio NÃO vêm mais do cliente. Reconstruímos a config
      // ativa a partir dos identificadores confiáveis da oferta hidratada.
      const config = await resolveOrchestratorConfigs({
        supabase,
        eventId: ctx.trustedEvent?.event_id ?? null,
        sellerId: ctx.trustedSeller?.seller_id ?? null,
        productId: thin.product_id ?? null,
        subcategoryId: ctx.trustedOffer?.subcategory_id ?? null,
        categoryId: ctx.trustedOffer?.category_id ?? null,
        entityType: ctx.trustedEntity.entity_type,
      });

      // Lote de evento privado em rota que não aceita (rules.allow_private_events = false)
      if (isPrivateEventBlocked(config.rules, ctx.trustedEvent?.is_private_event)) {
        throw new Error("OFFER_NOT_AVAILABLE");
      }

      // Precedência: config do banco > sugestão do cliente. Cliente não escolhe parceiro.
      const trustedPartnerId = config.partner_id ?? thin.partner_id ?? null;
      if (!trustedPartnerId) {
        debugLog("🚨 [Gateway POST] Nenhum parceiro resolvido para o contexto. Abortando.");
        throw new Error("BUSINESS_ERROR: Nenhum parceiro financeiro habilitado para esta oferta.");
      }

      // 🏗️ [REMONTAGEM SEGURA]:
      // Monta o payload gordo para os Parceiros (Fandi/FlowCredi) EXCLUSIVAMENTE com o dado Confiável.
      payload = {
        ...thin, // Traz intention, simulation_details (prazo, entrada) e IDs

        // Identidade e bem — 100% server-side
        entity: ctx.trustedEntity,
        offer: ctx.trustedOffer,
        seller: ctx.trustedSeller,
        event: ctx.trustedEvent,
        manager: ctx.trustedManager,

        // Roteamento e regras — 100% server-side
        partner_id: trustedPartnerId,
        product_id: thin.product_id ?? config.orchestrator_config_id ? thin.product_id ?? null : null,
        is_integrated: config.is_integrated,
        integration_method: config.integration_method,
        integration_details: config.integration_details,
        rules: config.rules,
        consent_configs: config.consent_configs,
        page_configs: config.page_configs,
        orchestrator_config_id: config.orchestrator_config_id,

        // Procedência, para auditoria forense
        hydration_source: ctx.source,
        config_matched_by: config.matched_by,

        // Snapshot sanitizado (THIN) do que o cliente realmente pediu.
        // ⚠️ SECURITY REVIEW: nunca persistir `rawBody` cru — carrega PII/valores injetados.
        raw_client_payload: thin,
      } as unknown as SimulationPayload; // snapshots confiáveis (null quando ausentes) + thin do cliente

      // ---------------------------------------------------------------------
      // 3. GATEKEEPERS AUTÔNOMOS (Sem necessidade de I/O de rede)
      // ---------------------------------------------------------------------

      // 3.1: Valida Ownership da Visita e Disponibilidade da Oferta (IDOR Protection)
      debugLog("🚨 [Gateway POST] Validando ownership e regras da oferta (Gatekeeper)...");
      validateOfferAccess({
        trustedEntity: ctx.trustedEntity,
        trustedOffer: ctx.trustedOffer,
        sessionUserId: auth?.user_id,
      });

      // 3.2: Escudo Anti-Fraude e Cross-Tampering.
      // mode "link": o vínculo em `visit_offers` pode ainda estar em voo no
      // `waitUntil` do Orchestrator — a oferta aqui veio do upstream, não do cliente.
      debugLog("🚨 [Gateway POST] Validando integridade relacional da simulação...");
      await validateSimulationIntegrity(
        thin.visit_id,
        {
          simulation_id: thin.simulation_id ?? null,
          entity_id: ctx.trustedEntity.entity_id,      // Server-Side Origin
          offer_id: ctx.trustedOffer?.offer_id ?? null // Server-Side Origin
        },
        "link",
      );

      // Marca para o motor não repetir o mesmo roundtrip (Defense in Depth sem custo duplo).
      payload.__integrity_validated = true;

      // Condição marcada no "Continuar" do passo de ofertas: só grava a marca, sem simular nem chamar o parceiro.
      if (thin.step === "CHOOSE_CONDITION") {
        const chosen = readChosenCondition(thin);
        if (!chosen) throw new Error("INVALID_PAYLOAD: Condição ausente ou inválida.");
        const saved = await saveChosenCondition(sql, String(thin.simulation_id), chosen);
        if (saved) events.success("wallet", "condition_chosen", { ...chosen });
        else events.failure("wallet", "condition_chosen", "A condição marcada não está na última simulação gravada.", { ...chosen }, "validation_error");
        return { status: 200, data: { success: saved } };
      }

      // ---------------------------------------------------------------------
      // 4. PROCESSAMENTO DE SIMULAÇÃO (Integração Fandi / FlowCredi)
      // ---------------------------------------------------------------------
      // Se chegou até aqui, o usuário é dono da visita, a oferta é real, e os dados são in-hackeáveis.

      // Determina o "step" do funil financeiro (Ex: Eligibility vs Execution)
      const step = thin.step === "SUBMIT_LEAD" ? "SUBMIT_LEAD" : "EXECUTE_SIMULATION";

      debugLog(`🚀 [Gateway POST] Repassando Payload Hidratado para o Motor de Simulação (Step: ${step} | Partner: ${trustedPartnerId})...`);
      const result = await processSimulation(req, payload, step, events);

      return {
        status: 200,
        data: result
      };

    } catch (caught: unknown) {
      const err = caught as Error;
      debugLog("[GATEWAY ERROR]:", err.message);

      // Erro que o motor não registrou (pedido recusado antes de simular)
      if (!events.hasFailure) {
        // A oferta não veio porque a sbX falhou: a falha é dela, e não do pedido
        const upstream = err.message.includes("UPSTREAM_CONNECTION_ERROR");
        if (upstream) events.failure("sbx", "offer_lookup", lookupErrorText("sbx", err), { offer_id: asked.offer_id ?? null }, lookupReason(err));
        else events.failure("wallet", stage, err, { partner_id: payload?.partner_id ?? asked.partner_id ?? null, product_id: payload?.product_id ?? asked.product_id ?? null });
      }

      let errorCode = "BUSINESS_ERROR";
      let userMessage = err.message;

      // REGRA DE OURO DE FALLBACK:
      // Se a jornada for abortada, enviamos o cliente de volta para o item de origem
      // 🛡️ Previne Open Redirect: origin_url vem do payload do cliente e precisa ser saneado.
      let finalFallback = getSafeRedirectUrl((payload as SimulationPayload | null)?.origin_url || originPath);

      if (err.message.includes("OFFER_NOT_AVAILABLE") || err.message.includes("OFFER_NOT_FOUND")) {
          userMessage = "Esta oferta não está mais disponível ou não foi encontrada para simulação.";
          errorCode = "OFFER_NOT_FOUND";
      } else if (err.message.includes("INVALID_RELATIONSHIP") || err.message.includes("FORBIDDEN_OFFER_ACCESS")) {
          userMessage = "Você não tem permissão para simular nesta oferta (Operação Bloqueada).";
          errorCode = "INVALID_RELATIONSHIP";
      } else if (err.message.includes("UPSTREAM_CONNECTION_ERROR")) {
          userMessage = "O serviço de ofertas está instável. Tente novamente em instantes.";
          errorCode = "UPSTREAM_CONNECTION_ERROR";
      } else if (err.message.includes("PROFILE_UNAVAILABLE")) {
          // Fallback específico de sessão fantasma (Thin Payload sem histórico)
          userMessage = "Não foi possível reconstruir sua jornada. Por favor, recarregue a página.";
          errorCode = "PROFILE_UNAVAILABLE";
          finalFallback = authPath;
      } else if (err.message.includes("FORBIDDEN") || err.message.includes("FORBIDDEN_ACCESS") || err.message.includes("INVALID_PAYLOAD")) {
          userMessage = "Inconsistência severa nos dados de segurança (Gatekeeper bloqueou a transação).";
          errorCode = "FORBIDDEN";
      } else {
          // Regra de negócio: o texto é para o cliente. Erro técnico: indisponibilidade na resposta, original só no log.
          const forCustomer = customerError(err);
          errorCode = forCustomer.code;
          userMessage = forCustomer.message;
          if (forCustomer.technical) logError("financial-gateway", err);
      }

      return {
        status: 400,
        data: {
          success: false,
          code: errorCode,
          message: userMessage,
          details: ["BUSINESS_ERROR", "SERVICE_UNAVAILABLE"].includes(errorCode) ? "Consulte os logs." : "Bloqueio de segurança (BFF/Gatekeeper).",
          fallback_url: finalFallback
        }
      };
    }
    finally {
      events.flush();
    }
  } catch (caught: unknown) {
    const fatalError = caught as Error;
    // =========================================================================
    // O FAILSAFE ABSOLUTO (Crash da Function / Banco)
    // =========================================================================
    debugLog(`🚨 [CRASH FATAL INTERCEPTADO]: ${fatalError.message}`);

    return {
        status: 500,
        data: {
            success: false,
            code: "INTERNAL_SERVER_ERROR",
            message: "Ocorreu um erro interno inesperado no Gateway. Tente novamente.",
            fallback_url: getSafeRedirectUrl((payload as SimulationPayload | null)?.origin_url || originPath)
        }
    };
  }
}));