/**
 * @fileoverview SIMULATION HANDLER - CAMADA DE NORMALIZAÇÃO E PERSISTÊNCIA
 * @path supabase/functions/financial-gateway/simulation-handler.ts
 * 
 * @author Cesar Ismael Pereira da Costa
 * @description Este módulo atua como o motor transacional do Gateway. Sua função é receber payloads 
 * HIDRATADOS de diversas origens (sbX, sbXPAY, Mobile), normalizar os dados para um esquema plano 
 * (Flat) e garantir a gravação íntegra na tabela 'simulations'.
 * 
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: TRUSTED DATA ENGINE
 * ============================================================================
 * [MUDANÇAS ARQUITETURAIS - ZERO TRUST]:
 * 1. {Trusted Input}: Este módulo assume que `payload.entity` e `payload.offer`
 *    foram injetados SERVER-SIDE. Ele opera cego às manipulações do cliente.
 * 2. {Cross-Tampering Defense}: A dupla validação de integridade persiste como 
 *    "Defense in Depth", mas consumindo a Entidade confiável da Hidratação.
 * 3. {Raw Payload Auditing}: Grava no log o "Thin Payload" original enviado pelo 
 *    cliente, preservando o histórico exato do requirimento HTTP.
 *
 * Histórico:
 * - 31/12/2026: `validateSimulationIntegrity` lê o banco pela conexão direta e não recebe mais o cliente do Supabase (v223).
 * - 31/12/2026: `applyFandiPending` e `applyFlowcrediPending` vêm de `_shared` (v216). Nada muda no funcionamento.
 * - 31/12/2026: grava cada etapa em simulation_events e, depois de salvar, aplica o aviso do parceiro que chegou antes da
 *   simulação (v215).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 28/12/2026: FlowCredi: o e-mail ao cliente sai no envio da solicitação, com o protocolo, e não mais na simulação (v165).
 * - 28/12/2026: na falha do parceiro, o texto técnico fica só no banco; ao navegador vai a indisponibilidade.
 * - 27/12/2026: a resposta do parceiro gravada em cada condição (`partner_response`) não vai ao navegador.
 * - 25/12/2026: lint sem erro: chaves nos `case` do Cartão e da Fandi (v124). Nada muda no funcionamento.
 * - 25/12/2026: `processSimulationFandi` não recebe mais o cliente do banco (os alertas saíram de lá).
 * 
 * @version 2.0.0 (Zero-Trust Trusted Data Consumer)
 */

import { createClient } from "../_shared/deps/supabase.ts";
import { insertSimulationData, updateSimulationData } from "./persist-data.ts";
import { sql } from '../_shared/db.ts';
import { validateSimulationIntegrity } from "../_shared/gateKeeper.ts"
import { UNAVAILABLE_MESSAGE } from "../_shared/customer-error.ts";
import { debugLog } from "../_shared/logger.ts";
import { getSafeRedirectUrl } from "../_shared/security.ts";

import { 
  Entity,
  Manager,
  Seller,
  Event,
  Offer,
  SimulationPayload, 
  SimulationResponse,
  Consultation, 
  SimulationFinancials
} from "../_shared/types.ts";
import { STATUS } from "../_shared/types.ts";

import { isPrivateEventBlocked, resolveOrchestratorConfigs } from "../_shared/orchestrator-configs.ts";
import { processSimulationFandi } from "./fandi-service.ts";
import { processSimulationCreditCard } from "./credit-card-service.ts";
import { processFlowcrediMortgage } from "./flowcredi-mortgage-service.ts";
import { processFlowcrediHomeEquity } from "./flowcredi-home-equity-service.ts";
import { processFlowcrediAutoEquity } from "./flowcredi-auto-equity-service.ts";
import { isFlowBusinessError } from "./flowcredi-service.ts";
import { leadNotifications } from "./flowcredi-lead-email.ts";
import { captureInfrastructure } from "../_shared/infrastructure.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";
import { applyPendingWebhooks, createEventTrail, type EventTrail, eventReason, runInBackground } from "../_shared/simulation-events.ts";
import { flowErrorEvents, flowResultEvents } from "./flowcredi-events.ts";
import { resolveFlowAction } from "./flowcredi-service.ts";
// O aviso adiantado é aplicado pelo mesmo código que trata o aviso na hora: um tratamento só para os dois caminhos
import { applyFandiPending } from "../_shared/fandi-notice.ts";
import { applyFlowcrediPending } from "../_shared/flowcredi-notice.ts";

/** Cliente de serviço (ignora o RLS), criado uma vez: só para a conferência de integridade e a config da rota. */
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  getSupabaseSecretKey()
);

/**
 * PROCESS SIMULATION HANDLER
 * @description O motor principal de simulação. Atua como o orquestrador de estado e transação:
 * 1. Sanitiza e normaliza dados de entrada.
 * 2. Executa a Persistência Integral (Triple-Write).
 * 3. Delega o processamento financeiro aos parceiros.
 * 4. Resolve o estado da jornada (Consultas vs Simulações).
 * 
 * @param req - Objeto de requisição HTTP (utilizado para extração infra/geo).
 * @param payload - `SimulationPayload` hidratado com os Trusted Types.
 * @param step - Fase do fluxo ('EXECUTE_SIMULATION' | 'SUBMIT_LEAD').
 * @param events - Eventos da simulação (simulation_events). Grava tudo ao terminar, com sucesso ou com erro.
 */
export async function processSimulation(
  req: Request, 
  payload: SimulationPayload, 
  step: 'EXECUTE_SIMULATION' | 'SUBMIT_LEAD' = 'EXECUTE_SIMULATION',
  events: EventTrail = createEventTrail()
) {

  if (!payload) throw new Error("INVALID_PAYLOAD: Payload não fornecido para a simulação.");

  // 🚀 [PERFORMANCE]: dispara aqui SEM await — roda em paralelo com a validação
  // de integridade e o resolveOrchestratorConfigs logo abaixo (ambos round-trips
  // de banco), em vez de bloquear a simulação esperando a consulta de geo
  // (`resolveGeoFallback`, até 2 s) sozinha, na frente da fila. Mesmo padrão já usado no
  // orchestrator/index.ts. Só é `await`ado lá embaixo, no primeiro ponto onde
  // `infra` é de fato consumido (insertSimulationData/updateSimulationData).
  const infraPromise = captureInfrastructure(req);

  // =========================================================================
  // 🛡️ ZERO-TRUST GUARD: DEFESA EM PROFUNDIDADE (CROSS-TAMPERING)
  // -------------------------------------------------------------------------
  // [v2.1.0] O Gateway já executou este cruzamento em `mode: "link"` e marcou
  // `__integrity_validated`. Repetir aqui custaria 1-2 roundtrips por simulação
  // sem ganho de segurança (o payload não passou por rede entre os dois pontos).
  // Mantemos a validação para quando o motor é invocado por OUTRO caminho
  // (job, reprocessamento, teste), onde a marca não existe.
  // =========================================================================
  if (!payload.__integrity_validated) {
  try {
    // IMPORTANTE: Aqui usamos o `entity_id` já garantido (Server-Side) pelo Gateway Hydration
    await validateSimulationIntegrity(
      payload.visit_id,
      {
        simulation_id: payload.simulation_id ?? null,
        entity_id: String(payload.entity?.entity_id), // Dado Seguro (Não vem da UI)
        offer_id: payload.offer?.offer_id ?? null     // Dado Seguro (Não vem da UI)
      },
      "link", // Consistência eventual do vínculo visit_offers (waitUntil em voo)
    );
  } catch (caught: unknown) {
    const err = caught as Error;
    debugLog("🚨 [Motor Simulação] Falha na validação de integridade:", err.message);

    let userMessage = "Ocorreu um erro ao processar sua simulação.";
    let errorCode = "UNKNOWN_ERROR";
    // 🛡️ Previne Open Redirect: origin_url vem do payload do cliente e precisa ser saneado.
    const targetFallback = getSafeRedirectUrl(payload.interaction_context?.origin_url);

    if (err.message.includes("OFFER_NOT_FOUND") || err.message.includes("OFFER_NOT_AVAILABLE")) {
        userMessage = "Esta oferta não está mais disponível ou não foi encontrada.";
        errorCode = "OFFER_NOT_FOUND";
    } else if (err.message.includes("INVALID_RELATIONSHIP")) {
        userMessage = "Você não tem permissão para simular nesta oferta ou carrinho.";
        errorCode = "INVALID_RELATIONSHIP";
    } else if (err.message.includes("FORBIDDEN") || err.message.includes("INVALID_PAYLOAD")) {
        userMessage = "Inconsistência nos dados de segurança (Bloqueio).";
        errorCode = "FORBIDDEN";
    }

    const errorForUI: Error & { errorCode?: string; fallback_url?: string } = new Error(userMessage);
    errorForUI.errorCode = errorCode;
    errorForUI.fallback_url = targetFallback;

    throw errorForUI;
  }
  } else {
    debugLog("⚡ [Motor Simulação] Integridade já validada pelo Gateway. Pulando roundtrip duplicado.");
  }

  // =========================================================================
  // PASSO 1: EXTRAÇÃO SEGURA (CADA OBJETO AQUI JÁ É "TRUSTED" SERVER-SIDE)
  // =========================================================================
  const entity = (payload.entity as Entity) ?? {};
  const manager = (payload.manager as Manager) ?? {};
  const seller = (payload.seller as Seller) ?? {};
  const event = (payload.event as Event) ?? {};
  const offer = (payload.offer as Offer) ?? {};
  
  // Detalhes financeiros (Os únicos dados que de fato vieram do Front-end: prazos/entradas)
  const simulation = (payload.simulation_details as SimulationFinancials) ?? {};
  const vehicle = (offer as Offer)?.vehicle_details ?? {};

  // ✨ [ZERO-TRUST SERVER-SIDE HYDRATION ROBUSTA]: 
  // Sempre busca as configs do orquestrador e preenche o que estiver faltando no payload.
  const resolvedConfig = await resolveOrchestratorConfigs({
    supabase,
    eventId: event.event_id ?? null,
    sellerId: seller.seller_id ?? null,
    productId: payload.product_id ?? offer.category_id ?? null,
    subcategoryId: offer.subcategory_id ?? null,
    categoryId: offer.category_id ?? null,
    entityType: entity.entity_type ?? "F",
  });

  // Lote de evento privado em rota que não aceita (rules.allow_private_events = false):
  // mesma resposta de oferta indisponível do bloco de integridade acima.
  if (isPrivateEventBlocked(resolvedConfig.rules, event.is_private_event)) {
    throw Object.assign(new Error("Esta oferta não está mais disponível ou não foi encontrada."), {
      errorCode: "OFFER_NOT_FOUND",
      fallback_url: getSafeRedirectUrl(payload.interaction_context?.origin_url),
    });
  }

  // Mescla inteligente: mantém o que veio do client/upstream ou aplica o resolvido pelo servidor
  payload.page_configs = (payload.page_configs && Object.keys(payload.page_configs).length > 0) 
    ? payload.page_configs 
    : resolvedConfig.page_configs;

  payload.consent_configs = (Array.isArray(payload.consent_configs) && payload.consent_configs.length > 0) 
    ? payload.consent_configs 
    : resolvedConfig.consent_configs;

  payload.page_faqs = (Array.isArray(payload.page_faqs) && payload.page_faqs.length > 0) 
    ? payload.page_faqs 
    : resolvedConfig.page_faqs;

  payload.rules = (payload.rules && Object.keys(payload.rules).length > 0) 
    ? payload.rules 
    : resolvedConfig.rules;

  payload.is_integrated = payload.is_integrated ?? resolvedConfig.is_integrated;
  payload.integration_method = payload.integration_method ?? resolvedConfig.integration_method;

  // Logging Exclusivo do Servidor (Seguro para Debug)
  debugLog("✅ [Motor Simulação] Payload Confiável Pronto -> ENTITY:", entity.document);
  debugLog("✅ [Motor Simulação] Payload Confiável Pronto -> OFFER:", offer.offer_id);
  debugLog("✅ [Motor Simulação] Payload Confiável Pronto -> SIMULATION:", simulation);

  // 🚀 [PERFORMANCE]: só resolve aqui — depois de já ter rodado em paralelo com
  // validateSimulationIntegrity + resolveOrchestratorConfigs acima. Na prática
  // o `await` abaixo tende a ser imediato (a promise já deve ter resolvido).
  const infra = await infraPromise;
  events.infra = infra;

  /** Envio do lead (FlowCredi): pedido e gravação com nomes próprios, para não contar como mais uma simulação. */
  const isLead = step === "SUBMIT_LEAD";
  /** Nome da etapa "gravação". */
  const savedEvent = isLead ? "proposal_saved" : "simulation_saved";

  /** Etapa "pedido": gravada logo, antes do parceiro. Se a função for interrompida no meio, fica a prova de que começou. */
  const registerRequest = () => {
    events.ids.simulation_id = payload.simulation_id;
    events.success("wallet", isLead ? "proposal_requested" : "simulation_requested", {
      partner_id: payload.partner_id, product_id: payload.product_id, step, simulation_details: payload.simulation_details,
    });
    events.flush();
  };

  /**
   * Etapa "gravação": salva a simulação e registra se deu certo, com os números que nasceram nela. Depois, aplica o aviso
   * do parceiro que tenha chegado antes (race condition), em segundo plano.
   */
  const saveAndRegister = async (save: () => Promise<{ simulation_id?: string; simulation_update_id: string }>, result: SimulationResponse) => {
    let saved: { simulation_id?: string; simulation_update_id: string };
    try {
      saved = await save();
    } catch (err: unknown) {
      events.failure("wallet", savedEvent, err, undefined, eventReason(err) === "timeout" ? "timeout" : "save_error");
      throw err;
    }
    events.ids = {
      ...events.ids, visit_id: payload.visit_id, visit_update_id: payload.visit_update_id,
      simulation_id: payload.simulation_id, simulation_update_id: String(saved.simulation_update_id),
    };
    const consult = result.consults.find((c) => c.is_selected === true) || result.consults[0];
    events.success("wallet", savedEvent, { partner_id: payload.partner_id, product_id: payload.product_id, consults: result.consults.length });
    const emails = result.raw?.notifications;
    if (Array.isArray(emails) && emails.length > 0) {
      events.success("wallet", "email_queued", { templates: emails.map((email: { template_slug?: string }) => email.template_slug) });
    }

    const apply = payload.partner_id === 2 ? applyFandiPending : payload.partner_id === 3 ? applyFlowcrediPending : null;
    if (apply) {
      const simulationId = String(payload.simulation_id);
      const operationId = consult?.external_operation_id ? String(consult.external_operation_id) : null;
      runInBackground("simulation-handler: aviso pendente", () =>
        applyPendingWebhooks(sql, simulationId, operationId, (pending) => apply(simulationId, pending)));
    }
    return saved;
  };

  // =========================================================================
  // PASSO 2: SINCRONIZAÇÃO COM PARCEIROS EXTERNOS (MOTOR DE CRÉDITO)
  // =========================================================================
  let gatewayResult: SimulationResponse | null = null;
  const action = 'SIMULATE'; // Ação master de funil para o Painel

  // ✨ FUNÇÃO DE AUTO-CURA: Gera um retorno padronizado quando qualquer parceiro cai.
  const buildFallbackResult = (err: unknown): SimulationResponse => ({
    success: false,
    message: "Serviço indisponível no parceiro no momento.",
    consults: [{
      status_id: STATUS.FALHA, // Falha (status_types 8): parceiro fora do ar / timeout
      is_selected: true,
      message: (err as Error | null | undefined)?.message || "Timeout/Falha na API do Parceiro",
      // Campos do contrato Consultation: gravados no UPDATE/INSERT (postgres.js recusa undefined)
      external_operation_id: null,
      financial_institution_id: null,
      financial_institution_name: null,
      requested_value: null,
      down_payment_amount: null,
      down_payment_percentage: null,
      financed_amount: null,
      installments: null,
      cet_rate: null,
      installment_value: null,
    }],
    raw: { error: (err as Error | null | undefined)?.message, stack: (err as Error | null | undefined)?.stack }
  });

  switch (payload.partner_id) {
    
    // -----------------------------------------------------------------------
    // PARCEIRO 1: sbxPAY (Cartão de Crédito)
    // -----------------------------------------------------------------------
    case 1: 
      payload.simulation_id = payload.simulation_id || crypto.randomUUID();
      payload.action_description = 'SIMULATE_CONDITIONS';
      
      registerRequest();
      try {
        debugLog("💳 INICIO SIMULAÇÃO CARTÃO: ", payload.simulation_id);
        // 🛡️ Passa `resolvedConfig.rules` explicitamente (nunca `payload.rules`, que pode
        // ter sido ecoado do cliente) — o motor especializado valida contra isso.
        gatewayResult = await processSimulationCreditCard(payload, resolvedConfig.rules ?? {});
        if (gatewayResult.success) events.success("wallet", "simulation_result", { conditions: gatewayResult.consults.length });
        else events.failure("wallet", "simulation_result", gatewayResult.message, undefined, "internal_error");
      } catch (err: unknown) {
        events.failure("wallet", "simulation_result", err);
        const failed = gatewayResult = buildFallbackResult(err);
        await saveAndRegister(() => insertSimulationData(sql, payload, infra, failed, action, payload.action_description!, 'EXECUTE_SIMULATION', true), failed);
        throw err; // Propaga o erro para a UI após garantir a persistência
      }
      
      {
        const result = gatewayResult;
        const resultCC = await saveAndRegister(() => insertSimulationData(sql, payload, infra, result, action, payload.action_description!, 'EXECUTE_SIMULATION', true), result);
        payload.simulation_update_id = String(resultCC.simulation_update_id);
      }
      break;

    // -----------------------------------------------------------------------
    // PARCEIRO 2: Fandi (Financiamento B2B/B2C)
    // -----------------------------------------------------------------------
    case 2: 
      payload.simulation_id = payload.simulation_id || crypto.randomUUID();
      payload.action_description = 'SIMULATE_ELIGIBILITY';

      registerRequest();
      try {
        debugLog("🏢 REQUISITANDO MOTOR INTEGRADO (FANDI API): ", payload.simulation_id);
        // 🛡️ Passa `resolvedConfig.rules` explicitamente (nunca `payload.rules`, que pode
        // ter sido ecoado do cliente) — o motor especializado valida ANTES de acionar
        // a API real da Fandi.
        gatewayResult = await processSimulationFandi(payload, resolvedConfig.rules ?? {}, events);
      } catch (err: unknown) {
        // As falhas de chamada à Fandi já foram registradas na etapa delas; aqui chega a regra que barrou antes de chamar
        if (!events.hasFailure) events.failure("wallet", "simulation_result", err);
        const failed = gatewayResult = buildFallbackResult(err);
        await saveAndRegister(() => insertSimulationData(sql, payload, infra, failed, action, payload.action_description!, 'EXECUTE_SIMULATION', true), failed);
        throw err;
      }
      
      {
        const result = gatewayResult;
        const resultFandi = await saveAndRegister(() => insertSimulationData(sql, payload, infra, result, action, payload.action_description!, 'EXECUTE_SIMULATION', true), result);
        payload.simulation_id = String(resultFandi.simulation_id);
        payload.simulation_update_id = String(resultFandi.simulation_update_id);
      }
      break;

    // -----------------------------------------------------------------------
    // PARCEIRO 3: FLOWCREDI (id que antes era da Creditas) — Garantia de Veículos/Imóveis
    // e Financiamento Imobiliário
    // -----------------------------------------------------------------------
    case 3: 
      debugLog(`🏦 INICIO FLUXO PARCEIRO 3 - PRODUTO: ${payload.product_id} | FASE: ${step}`, payload.simulation_id);

      // 🏠🚗 FLOWCREDI — por produto: 1 Financiamento Imobiliário, 6 Home Equity, 7 Car Equity.
      // step EXECUTE_SIMULATION: simular (com as parcelas da melhor condição de cada banco) · SUBMIT_LEAD: enviar o lead.
      // Imóveis e Home Equity simulam antes do envio; Car Equity também, a não ser com rules.show_offers_step = false
      // (envio direto). Se o envio chegar sem simulação anterior, o simulation_id nasce aqui
      // (vai no refId).
      {
        const FLOW_BY_PRODUCT: Record<number, typeof processFlowcrediMortgage> = {
          1: processFlowcrediMortgage,
          6: processFlowcrediHomeEquity,
          7: processFlowcrediAutoEquity,
        };
        const processFlow = FLOW_BY_PRODUCT[Number(payload.product_id)];
        if (!processFlow) throw new Error("BUSINESS_ERROR: Produto temporariamente indisponível.");
        const isNewSimulation = !payload.simulation_id;
        if (isNewSimulation) payload.simulation_id = crypto.randomUUID();
        // Parcelas de outra condição (DETAIL) é só leitura: não é uma simulação nova e só vira evento se falhar
        const flowAction = resolveFlowAction(payload, step);
        if (flowAction === "DETAIL") Object.assign(events.ids, { simulation_id: payload.simulation_id, step: "offers" });
        else registerRequest();
        let flow: Awaited<ReturnType<typeof processFlowcrediMortgage>>;
        try {
          // IP e user-agent do cliente: exigidos pela API de Termos da FlowCredi
          flow = await processFlow(payload, resolvedConfig.rules ?? {}, step, { ip: infra?.ip_address, userAgent: infra?.user_agent });
        } catch (err: unknown) {
          flowErrorEvents(events, flowAction, err);
          // Erro de validação (mensagem amigável) não vira registro; falha do parceiro sim.
          // Sem simulação anterior (primeira simulação ou envio direto): a falha cria o registro,
          // como no cartão e na Fandi [22/12/2026: antes a primeira simulação não era gravada].
          if (!isFlowBusinessError(err)) {
            gatewayResult = buildFallbackResult(err);
            const detail = (err as { detail?: unknown } | null)?.detail;
            if (detail) gatewayResult.raw = { ...gatewayResult.raw, detail };
            const failed = gatewayResult;
            await saveAndRegister(async () => {
              if (isNewSimulation) return await insertSimulationData(sql, payload, infra, failed, action, 'FLOWCREDI_ERROR', step, true);
              return { simulation_update_id: String(await updateSimulationData(sql, payload.simulation_id!, payload, infra, failed, action, 'FLOWCREDI_ERROR', step)) };
            }, failed);
          }
          if (isNewSimulation) payload.simulation_id = undefined as unknown as string;
          throw err;
        }

        gatewayResult = flow.result;
        if (!flow.persist) {
          if (isNewSimulation) payload.simulation_id = undefined as unknown as string;
          break;
        }

        flowResultEvents(events, flow.action, gatewayResult);

        // Solicitação enviada: único e-mail da FlowCredi ao cliente (quem só simulou não recebe)
        if (flow.action === 'LEAD') {
          gatewayResult.raw = { ...gatewayResult.raw, notifications: await leadNotifications(sql, payload, gatewayResult.consults[0]) };
        }

        payload.action_description = flow.action === 'LEAD' ? 'SUBMIT_PROPOSAL' : 'SIMULATE_CONDITIONS';
        if (isNewSimulation) {
          const result = gatewayResult;
          const resultFlow = await saveAndRegister(() => insertSimulationData(sql, payload, infra, result, action, payload.action_description!, step, true), result);
          payload.simulation_id = String(resultFlow.simulation_id);
          payload.simulation_update_id = String(resultFlow.simulation_update_id);
        } else {
          const result = gatewayResult;
          const { simulation_update_id: simulationUpdateId } = await saveAndRegister(async () => ({
            simulation_update_id: String(await updateSimulationData(sql, payload.simulation_id!, payload, infra, result, action, payload.action_description!, step)),
          }), result);
          payload.simulation_update_id = String(simulationUpdateId);
        }
        break;
      }

    // -----------------------------------------------------------------------
    // FALLBACK DE ROTEAMENTO
    // -----------------------------------------------------------------------
    default:
      throw new Error(
        `PARTNER_NOT_CONFIGURED: Parceiro (ID: ${payload.partner_id}) não configurado no Motor. ` +
        `Config resolvida via ${payload.config_matched_by ?? "nenhum eixo"}.`
      );
  }

  // =========================================================================
  // PASSO 3: CONSOLIDAÇÃO DA RESPOSTA PARA O FRONT-END
  // =========================================================================
  
  // Normaliza o bloco de consultoria vencedor/ativo
  const finalConsult = gatewayResult?.consults?.find(c => c.is_selected === true) || gatewayResult?.consults?.[0];

  // A resposta inteira do parceiro (`partner_response`) fica só no banco
  // e, na falha, o texto técnico dela também (HTTP, nome do parceiro): ao navegador vai a indisponibilidade
  const consults = (gatewayResult?.consults || []).map(({ partner_response: _response, ...consult }) =>
    consult.status_id === STATUS.FALHA ? { ...consult, message: UNAVAILABLE_MESSAGE } : consult,
  );

  const payloadFinal = {
    success: gatewayResult?.success || false,
    status_id: finalConsult?.status_id,
    simulation_id: payload.simulation_id,
    simulation_update_id: payload.simulation_update_id,
    mensagem: gatewayResult?.message,
    consults,
    // ✨ INCLUSÃO DA HIDRATEÇÃO SERVER-SIDE (O .state que o Front-end precisa)
    state: {
      entity: payload.entity,
      offer: payload.offer,
      seller: payload.seller,
      event: payload.event,
      manager: payload.manager,
      rules: payload.rules,
      page_configs: payload.page_configs,
      consent_configs: payload.consent_configs,
      simulationResult: {
        consults,
        simulation_id: payload.simulation_id,
        simulation_update_id: payload.simulation_update_id,
      }
    }
  };

  // 🛡️ Não serializar aqui: passar o objeto puro deixa o deepRedact do logger
  // mascarar CPF/nome/etc. Se virar string antes, o mascaramento não enxerga os campos.
  debugLog("📡 [Motor Simulação] JSON FINAL DESPACHADO PARA O GATEWAY HTTP:", payloadFinal);

  return payloadFinal;
}