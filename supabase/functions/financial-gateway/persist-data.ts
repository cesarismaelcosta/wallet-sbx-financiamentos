/**
 * @fileoverview FINANCIAL GATEWAY - CAMADA DE PERSISTÊNCIA E AUDITORIA
 * @path supabase/functions/financial-gateway/persist-data.ts
 *
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: FORENSIC AUDITING & BACKOFFICE COMPATIBILITY
 * ============================================================================
 * [MUDANÇAS ARQUITETURAIS - ZERO-TRUST & OLAP]:
 * 1. {Trusted Snapshots}: As colunas `entity_details`, `offer_details`, etc.,
 *    recebem os dados 100% validados e hidratados pelo `hydrate-data.ts`.
 * 2. {Auditoria Uniforme}: O payload mestre de auditoria é gravado de forma
 *    consistente em TODAS as tabelas filhas (consults, updates, offers),
 *    evitando objetos soltos e quebra de relatórios no BI.
 *
 * [MUDANÇAS v2.2.0 - AUDIT PAYLOAD SEM DUPLICAÇÃO DE PII]:
 * 3. {Audit Payload}: `raw_payload` deixa de receber o payload reidratado
 *    INTEIRO e passa a receber `buildAuditPayload(payload)`:
 *      - o THIN original do cliente (IDs, step, simulation_details, consents);
 *      - os blocos de configuração que o Backoffice LÊ de fato do raw_payload:
 *        `page_configs`, `consent_configs`, `page_faqs`, `rules`;
 *      - metadados de proveniência (`hydration_source`, `config_matched_by`).
 *    A PII (nome, CPF, telefone, e-mail, nascimento) e os dados da oferta NÃO
 *    entram: já estão normalizados em `document`/`name`/`phone`/`email`/
 *    `entity_details` e em `simulation_offers.*_details`.
 *    ⚠️ SECURITY REVIEW: gravar o payload enriquecido aqui replicava a PII em
 *    4 tabelas, ampliando a superfície LGPD sem ganho informacional.
 * 4. {Compat Backoffice verificada}: `backoffice.simulations.lazy.tsx` e
 *    `backoffice.consults.lazy.tsx` consomem de `raw_payload` apenas
 *    `page_configs`, `consent_configs` e `page_faqs` — todos preservados na raiz.
 * 5. {BUGFIX}: no UPDATE, `simulations.raw_payload` era sobrescrito por
 *    `{ request, response }`, aninhando `page_configs` sob `request` e
 *    esvaziando as abas de Branding/FAQ/Consentimentos do Backoffice. Agora o
 *    audit payload fica na raiz e a resposta do parceiro em `gateway_response`.
 * 6. {Type Fix}: `insertSimulationData` declarava `{ simulationId,
 *    simulationUpdateId }` mas retorna `{ simulation_id, simulation_update_id }`
 *    (formato consumido pelo `simulation-handler.ts`). Assinatura corrigida.
 * 7. {Exceções deliberadas}: `simulation_consents` mantém PII (prova legal) e
 *    `notification_outbox` mantém o payload cheio no fallback, senão os e-mails
 *    do parceiro renderizariam sem dados do proponente.
 * 8. {Ambiente do parceiro} [2026-12-21]: o audit payload grava também
 *    `partner_environment` ("staging" | "production", de
 *    `integration_details.partner_environment`). O webhook da FlowCredi
 *    (`financial-gateway-webhook/flowcredi-service.ts`) lê esse campo de
 *    `simulations.raw_payload` para consultar a FlowCredi no mesmo ambiente do envio.
 * 9. {Resultado do parceiro}: a mensagem do parceiro passa pelo de-para `result_partner_types`
 *    (`_shared/partner-results.ts`). Cadastrada → vale o status da tabela; nova → entra pendente na
 *    tela Configuração › Resultados, com alerta.
 * 10. {Categoria da oferta}: código da Superbid que não está em `category_types` não derruba a gravação
 *    (`_shared/category-types.ts`): a oferta entra sem categoria e sai um alerta para cadastrar.
 * 11. {Resultado nunca bloqueia} [2026-12-25]: falha no de-para da resposta (`resolvePartnerResult`) grava a
 *    simulação sem `result_partner_id`, com o status do código, como o de-para de banco.
 * 12. {Alerta da resposta} [2026-12-25]: resposta marcada com "Avisa a equipe" na tela Resultados manda um e-mail com
 *    os dados da oferta (`alertPartnerResult`), a cada vez que chega. Vale para qualquer parceiro.
 *
 * 13. {WhatsApp da rota} [2026-12-28]: o audit payload grava `integration_details` só com `urlWhatsApp` e
 *    `whatsapp_number`, o contato que valia na simulação. Minhas simulações lê daqui (`get_customer_simulations`),
 *    e não da rota de hoje. O resto do `integration_details` continua fora.
 *
 * Histórico:
 * - 29/12/2026: o alerta da resposta leva a oferta, o evento, o vendedor, as condições simuladas e o status HTTP (v190).
 * - 28/12/2026: grava o contato de WhatsApp da rota na simulação (item 13).
 * - 27/12/2026: situação do lote (item abaixo) aplicada em homologação; sai a citação da migração, já no baseline.
 * - 26/12/2026: `simulation_offers` grava `offer_current_value` (= valor simulado), `offer_available` e
 *   `offer_checked_at`; `visit_offers` grava `offer_available` e `offer_checked_at`. Linha com `offer_available` =
 *   false não muda mais.
 * - 25/12/2026: lint sem erro: tipo do banco no lugar de `any`, `const`; comentário nas funções (v124). Nada muda no funcionamento.
 * - 25/12/2026: volta do comentário antigo de `buildConsentRows` (v112). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @version 2.4.0 (alerta por resposta do parceiro)
 */

import { sql } from './../_shared/db.ts';
import type { sql as Database } from './../_shared/db.ts';

import { 
  OriginDetails, 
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
import { STAGE, STAGE_OF_STATUS } from "../_shared/types.ts";

import { debugLog, logError } from "../_shared/logger.ts";
import { stripSecrets } from "../_shared/strip-secrets.ts";
import { alertNewPartnerResults, alertPartnerResult, findOrCreatePartnerResult, statusFromTable } from "../_shared/partner-results.ts";
import { resolveCategoryId } from "../_shared/category-types.ts";
import { type AlertDetails, conditionsText } from "../_shared/alert-details.ts";
import { offerAvailableOf } from "../_shared/offer-status.ts";

/**
 * BUILD AUDIT PAYLOAD
 * @description Monta o objeto gravado nas colunas `raw_payload`.
 *
 * REGRA: reflete o REQUISITO HTTP (thin, já sanitizado) somado ao CONTEXTO DE
 * RENDERIZAÇÃO que o Backoffice precisa reexibir. Nunca PII.
 *
 * Contrato consumido pelo Backoffice (NÃO remover estas chaves da raiz):
 *   - `page_configs`    -> aba de Branding da simulação
 *   - `consent_configs` -> aba de Consentimentos renderizados
 *   - `page_faqs`       -> aba de FAQ
 * Lido pela tela Minhas simulações (`get_customer_simulations`): `rules`, `page_configs` e `integration_details`.
 */
export function buildAuditPayload(payload: SimulationPayload): Record<string, unknown> {
  // Mesma escolha dos e-mails (fandi, partner e flowcredi)
  const channels = payload.page_configs?.integration_details || payload.integration_details || {};
  const thin = payload.raw_client_payload ?? {
    // Fallback defensivo: se o Gateway não anexou o thin (invocação por job,
    // reprocessamento ou teste), reconstruímos a superfície mínima de IDs.
    visit_id: payload.visit_id ?? null,
    visit_update_id: payload.visit_update_id ?? null,
    offer_id: (payload.offer as Offer)?.offer_id ?? null,
    simulation_id: payload.simulation_id ?? null,
    product_id: payload.product_id ?? null,
    partner_id: payload.partner_id ?? null,
    action: payload.action ?? null,
    action_description: payload.action_description ?? null,
    step: payload.step ?? null,
    target_url: payload.target_url ?? null,
    interaction_context: payload.interaction_context ?? null,
    simulation_details: payload.simulation_details ?? null,
    consents: payload.consents ?? null,
  };

  return {
    ...thin,

    // Contexto de renderização — lido pelo Backoffice a partir do raw_payload.
    page_configs: payload.page_configs ?? {},
    consent_configs: payload.consent_configs ?? [],
    page_faqs: payload.page_faqs ?? [],
    rules: payload.rules ?? {},

    // Roteamento resolvido server-side (sem PII).
    is_integrated: payload.is_integrated ?? false,
    integration_method: payload.integration_method ?? null,
    // [2026-12-21] Ambiente do parceiro usado no envio (orchestrator_configs.integration_details
    // .partner_environment: "staging" | "production"). O webhook da FlowCredi lê daqui para
    // consultar o mesmo servidor para onde a proposta foi, sem ler orchestrator_configs.
    partner_environment: typeof payload.integration_details?.partner_environment === "string"
      ? payload.integration_details.partner_environment
      : null,

    // Só o contato de WhatsApp mostrado ao cliente; sem contato na rota, fica nulo.
    integration_details: {
      urlWhatsApp: channels.urlWhatsApp ?? null,
      whatsapp_number: channels.whatsapp_number ?? null,
    },

    // Proveniência forense: de onde veio a oferta e qual config casou.
    hydration_source: payload.hydration_source ?? null,
    config_matched_by: payload.config_matched_by ?? null,
    orchestrator_config_id: payload.orchestrator_config_id ?? null,
  };
}

/**
 * GARANTIA (simulation_collateral_vehicle / simulation_collateral_home)
 * @description Grava o bem dado em garantia nas jornadas FlowCredi a partir de
 * `simulation_details` (informado pelo cliente): veículo (`vehicle_*`, Car Equity)
 * ou imóvel (`property_*`, Home Equity). Uma linha por simulação: atualiza se já
 * existe (cliente refez a simulação), senão insere. Sem DELETE (padrão das filhas).
 * Financiamento imobiliário não tem garantia informada (o imóvel é a oferta).
 */
async function persistCollateral(t: typeof Database, simulationId: string | number, payload: SimulationPayload): Promise<void> {
  const sim = (payload.simulation_details ?? {}) as Record<string, unknown>;
  /** Número, ou null se vazio ou inválido. */
  const n = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
  /** Número inteiro (corta as casas), ou null. */
  const int = (v: unknown) => { const x = n(v); return x === null ? null : Math.trunc(x); };
  /** Texto sem espaços nas pontas, ou null se vazio. */
  const str = (v: unknown) => (v === undefined || v === null || String(v).trim() === "" ? null : String(v).trim());

  if (sim.vehicle_plate) {
    const paid = sim.vehicle_paid === true;
    const row = {
      license_plate: str(sim.vehicle_plate)?.toUpperCase() ?? null,
      licensing_state: str(sim.vehicle_state),
      brand: str(sim.vehicle_brand),
      model: str(sim.vehicle_model),
      manufacture_year: int(sim.vehicle_year),
      model_year: int(sim.vehicle_model_year),
      doors: int(sim.vehicle_doors),
      declared_value: n(sim.vehicle_value),
      is_debt_free: paid,
      debt_amount: paid ? 0 : n(sim.outstanding_balance) ?? 0,
      kinship_degree: sim.vehicle_owner === true ? "SELF" : "OTHERS",
      // Dados da garantia sem coluna própria (CGA FlowCredi): banco do saldo devedor e restrição SPC/Serasa
      collateral_details: t.json(Object.fromEntries(Object.entries({
        fuel_type: str(sim.vehicle_fuel),
        outstanding_bank: paid ? null : str(sim.outstanding_bank),
        credit_restriction: typeof sim.credit_restriction === "boolean" ? sim.credit_restriction : null,
      }).filter(([, v]) => v !== null))),
    };
    const [existing] = await t`SELECT id FROM simulation_collateral_vehicle WHERE simulation_id = ${simulationId} LIMIT 1`;
    if (existing) {
      await t`UPDATE simulation_collateral_vehicle SET ${t(row)} WHERE id = ${existing.id}`;
    } else {
      await t`INSERT INTO simulation_collateral_vehicle ${t({ simulation_id: simulationId, ...row })}`;
    }
    return;
  }

  if (sim.property_type) {
    const paid = sim.property_paid === true;
    const row = {
      real_estate_type: str(sim.property_type),
      estimated_value: n(sim.property_value),
      is_debt_free: paid,
      debt_amount: paid ? 0 : n(sim.outstanding_balance) ?? 0,
      city: str(sim.property_city),
      state: str(sim.property_state),
      // CEP do imóvel (sem coluna própria): fica no JSON de detalhes da garantia
      collateral_details: t.json(str(sim.property_zip) ? { zip_code: str(sim.property_zip) } : {}),
    };
    const [existing] = await t`SELECT id FROM simulation_collateral_home WHERE simulation_id = ${simulationId} LIMIT 1`;
    if (existing) {
      await t`UPDATE simulation_collateral_home SET ${t(row)} WHERE id = ${existing.id}`;
    } else {
      await t`INSERT INTO simulation_collateral_home ${t({ simulation_id: simulationId, ...row })}`;
    }
  }
}

/**
 * RESULTADO DO PARCEIRO (result_partner_types)
 * @description Liga a mensagem do parceiro à linha do de-para e devolve o id dela (simulations.result_partner_id).
 * Mensagem nova → linha pendente com o status que o código deu, e alerta (_shared/partner-results.ts).
 * Mensagem cadastrada → o status da tabela vale no lugar do status do código, já na resposta ao site: `consult`
 * é o mesmo objeto da resposta. Aprovação (Pré-aprovado, Com ofertas) é sempre do código.
 * Roda com `sql` (fora da transação principal) para a trava do parceiro durar só esta gravação.
 * Resposta com `alert_enabled` → e-mail para a equipe, com os dados da oferta (`alertDetails`).
 * Nunca bloqueia (25/12/2026): falha aqui grava a simulação sem a resposta (`result_partner_id` vazio, status do
 * código), como o de-para de banco.
 */
async function resolvePartnerResult(
  partnerId: number,
  consult: { status_id: number | null; message: string | null },
  context: {
    simulationId?: string | null; visitId?: string | null; visitUpdateId?: string | null;
    details?: Record<string, unknown>;
    journey?: AlertDetails;
  },
): Promise<string | null> {
  if (!consult.message || !partnerId || !consult.status_id) return null;
  try {
    const result = await findOrCreatePartnerResult(partnerId, consult.message, consult.status_id);
    if (!result) return null;
    consult.status_id = statusFromTable(consult.status_id, result);
    if (result.created) await alertNewPartnerResults(partnerId, [consult.message], context);
    await alertPartnerResult(partnerId, consult.message, result, context);
    return result.id;
  } catch (error) {
    logError("resolvePartnerResult: falha ao gravar a resposta do parceiro", error);
    return null; // Grava sem a resposta, com o status do código
  }
}

/** Dados do e-mail da resposta com alerta: só da oferta e do vendedor, nada do cliente. */
function alertDetails(payload: SimulationPayload, gatewayResult: SimulationResponse, step: string): Record<string, unknown> {
  const offer = (payload.offer as Offer) ?? {};
  const eventId = (payload.event as Event)?.event_id;
  const raw = (gatewayResult as { raw?: { etapa?: unknown; http_status?: unknown } }).raw;
  return {
    // Etapa em que o parceiro recusou, quando o serviço dele informa (ex.: guid); senão, a etapa da chamada
    etapa: typeof raw?.etapa === 'string' ? raw.etapa : step,
    http_status: raw?.http_status, // só o número: o corpo da resposta pode ter dado do cliente
    codigo_parceiro: eventId && offer.offer_id ? `${eventId}/${offer.offer_id}` : null,
    seller_id: (payload.seller as Seller)?.seller_id,
    offer_id: offer.offer_id,
    fipe_code: offer.vehicle_details?.fipe_code,
    ano_fabricacao: offer.vehicle_details?.manufacture_year,
    ano_modelo: offer.vehicle_details?.model_year,
  };
}

/** Oferta, evento, vendedor e condições do alerta. A simulação ainda não foi gravada: vêm do que está sendo processado. */
function alertJourney(payload: SimulationPayload, consult: object): AlertDetails {
  const offer = payload.offer as Offer | undefined;
  const event = payload.event as Event | undefined;
  const seller = payload.seller as Seller | undefined;
  return {
    productId: payload.product_id,
    partnerId: payload.partner_id,
    offer: {
      id: offer?.offer_id, description: offer?.offer_description, eventId: event?.event_id, eventDescription: event?.event_description,
      sellerId: seller?.seller_id, sellerName: seller?.trade_name || seller?.legal_name,
    },
    rows: [["Condições", conditionsText(consult as Record<string, unknown>)]],
  };
}

/**
 * ETAPA DO REGISTRO
 * @description A etapa vem do status (cada status pertence a uma etapa: STAGE_OF_STATUS).
 * Status sem etapa própria (Falha, Cancelada, Pendente envio) ficam na etapa da chamada:
 * envio do lead → Lead; Fandi (pré-análise direta) → Pré-análise; demais → Simulação.
 */
function stageFor(statusId: number | null | undefined, step: string, partnerId: unknown): number {
  const byStatus = statusId != null ? STAGE_OF_STATUS[statusId] : undefined;
  if (byStatus) return byStatus;
  if (step === 'SUBMIT_LEAD') return STAGE.LEAD;
  if (Number(partnerId) === 2) return STAGE.PRE_ANALISE;
  return STAGE.SIMULACAO;
}

/**
 * CONSENTIMENTOS (simulation_consents)
 * @description Linhas de aceite com o snapshot legal (prova de consentimento, LGPD).
 * Usado no INSERT e no UPDATE: nas jornadas em que a simulação vem antes (FlowCredi
 * imóveis/home equity), os aceites só chegam no envio do lead, que é um UPDATE.
 */
/** Aceite como chega do front (accepted ou acceptedConsents). */
type ConsentInput = {
  consent_id?: string;
  accepted?: boolean;
  acceptedConsents?: boolean;
  accepted_at?: string;
  acceptedConsents_at?: string;
  legal_text_snapshot?: unknown;
};

/**
 * CONSENTIMENTOS (simulation_consents)
 * @description Linhas de aceite com o snapshot legal (prova de consentimento, LGPD).
 * Usado no INSERT e no UPDATE: nas jornadas em que a simulação vem antes (FlowCredi
 * imóveis/home equity), os aceites só chegam no envio do lead, que é um UPDATE.
 */
function buildConsentRows(t: typeof Database, simulationId: string | number, payload: SimulationPayload, infra: OriginDetails): Record<string, unknown>[] {
  const consents = payload.consents ?? [];
  if (!Array.isArray(consents) || consents.length === 0) return [];
  const entity = (payload.entity as Entity) ?? {};
  const manager = (payload.manager as Manager) ?? {};
  const seller = (payload.seller as Seller) ?? {};
  const event = (payload.event as Event) ?? {};
  const offer = (payload.offer as Offer) ?? {};
  return consents.map((c: ConsentInput) => {
    const isAccepted = c.accepted === true || c.acceptedConsents === true;
    const acceptedAt = c.accepted_at || c.acceptedConsents_at || new Date().toISOString();
    return {
      simulation_id: simulationId, consent_id: c.consent_id ?? null, accepted: isAccepted, accepted_at: acceptedAt, 
      partner_id: payload.partner_id ?? null, product_id: payload.product_id,
      entity_id: entity.entity_id ?? null, document: entity.document ?? null, name: entity.name ?? null, 
      email: entity.email ?? null, phone: entity.phone ?? null, birth_date: entity.birth_date ?? null, gender: entity.gender ?? null, 
      entity_details: t.json(entity ?? {}), ip_address: infra.ip_address ?? null, country: infra.country ?? null, 
      state: infra.state ?? null, city: infra.city ?? null, user_agent: infra.user_agent ?? null, 
      device_type: infra.device_type ?? null, operating_system: infra.operating_system ?? null,
      origin_details: t.json(infra ?? {}), manager_details: t.json(manager ?? {}), seller_details: t.json(seller ?? {}), 
      event_details: t.json(event ?? {}), offer_details: t.json(offer ?? {}),
      page_snapshot: t.json({ 
          branding: payload.page_configs || {}, rules: payload.rules || {}, faq: payload.page_faqs || [], 
          consents_rendered: payload.consent_configs || [], legal_text: c.legal_text_snapshot || {} 
      }), 
      raw_payload: t.json(stripSecrets(payload))
    };
  });
}

/**
 * PERSISTE DADOS DA SIMULAÇÃO (INSERT)
 * @description Executa a escrita primária de uma nova simulação. 
 * Realiza o "Triple-Write" (Simulations, Offers, Updates) de forma atômica.
 */
export async function insertSimulationData(
  sql: typeof Database,
  payload: SimulationPayload, 
  infra: OriginDetails,
  gatewayResult: SimulationResponse,
  action: 'VISIT' | 'CONSULT' | 'REDIRECT' | 'SIMULATE' | 'CONTACT',
  action_description: string,
  step: 'EXECUTE_SIMULATION' | 'SUBMIT_LEAD' = 'EXECUTE_SIMULATION',
  syncVisit: boolean = true 
): Promise<{ simulation_id: string, simulation_update_id: string }> {

  try {
    const entity = (payload.entity as Entity) ?? {};
    const manager = (payload.manager as Manager) ?? {};
    const seller = (payload.seller as Seller) ?? {};
    const event = (payload.event as Event) ?? {};
    const offer = (payload.offer as Offer) ?? {};
    const simulation = (payload.simulation_details as SimulationFinancials) ?? {};
    const consents = payload.consents ?? [];

    // Segredos (chaves, tokens, URL assinada) nunca vão para raw_payload: _shared/strip-secrets.ts
    const auditPayload = stripSecrets(buildAuditPayload(payload));


    let bestConsult: Consultation = {
      status_id: null, is_selected: null, message: null, external_operation_id: null,
      financial_institution_id: null, financial_institution_name: null,
      requested_value: simulation.requested_value ?? null,
      down_payment_amount: simulation.down_payment_amount ?? null,
      down_payment_percentage: simulation.down_payment_percentage ?? null,
      financed_amount: simulation.financed_amount ?? null,
      installments: simulation.installments ?? null,
      cet_rate: simulation.cet_rate ?? null,
      installment_value: simulation.installment_value ?? null,
      amortization_type: null,
      last_installment_value: null,
    };

    let mainResultPartnerId = null;

    // SUBMIT_LEAD também: no Car Equity o envio do lead é a primeira chamada (cria o registro).
    if (step === 'EXECUTE_SIMULATION' || step === 'SUBMIT_LEAD') {
      const selectedConsult = gatewayResult.consults.find(c => c.is_selected === true) || gatewayResult.consults[0];
      if (selectedConsult) {
        bestConsult = selectedConsult;
        // 🔒 [PERFORMANCE] Fora do `sql.begin()` abaixo: a trava do parceiro dura só a gravação da resposta
        // nova, não a transação inteira. Antes de `stageFor`: o status pode vir da tabela.
        mainResultPartnerId = await resolvePartnerResult(Number(payload.partner_id), bestConsult, {
          visitId: payload.visit_id, visitUpdateId: payload.visit_update_id, simulationId: payload.simulation_id,
          details: alertDetails(payload, gatewayResult, step), journey: alertJourney(payload, bestConsult),
        });
      }
    }

    const stageId = stageFor(bestConsult.status_id, step, payload.partner_id);
    // Fora da transação: só lê (e avisa, quando a categoria não está cadastrada)
    const categoryId = offer.offer_id ? await resolveCategoryId(offer, { visitId: payload.visit_id, simulationId: payload.simulation_id }) : null;

    return await sql.begin(async (t: typeof Database) => {

      // INSERT MESTRE: Salva a proposta na tabela 'simulations'.
      const [sim] = await t`
        INSERT INTO simulations (
          id, visit_id, is_integrated, integration_method, partner_id, product_id,
          entity_id, entity_type, document, name, phone, email, birth_date, gender, entity_details,
          financial_institution_id, amortization_type, installment_value, last_installment_value,
          requested_value, down_payment_amount, down_payment_percentage,
          financed_amount, installments, cet_rate, simulation_details,
          stage_id, status_id, result_partner_id, external_operation_id, raw_payload
        ) VALUES (
          ${payload.simulation_id}, ${payload.visit_id}, ${payload.is_integrated ?? false}, ${payload.integration_method}, ${payload.partner_id}, ${payload.product_id},
          ${entity.entity_id}, ${entity.entity_type}, ${entity.document}, ${entity.name}, ${entity.phone}, ${entity.email}, ${entity.birth_date}, ${entity.gender}, ${entity}::jsonb,
          ${bestConsult.financial_institution_id}, ${bestConsult.amortization_type ?? null}, ${bestConsult.installment_value}, ${bestConsult.last_installment_value ?? null},
          ${bestConsult.requested_value}, ${bestConsult.down_payment_amount}, ${bestConsult.down_payment_percentage},
          ${bestConsult.financed_amount}, ${bestConsult.installments}, ${bestConsult.cet_rate}, ${bestConsult}::jsonb,
          ${stageId}, ${bestConsult.status_id}, ${mainResultPartnerId}, ${bestConsult.external_operation_id}, ${ stripSecrets({ ...auditPayload, gateway_response: gatewayResult }) }::jsonb
        )
        RETURNING id
      `;
      const simulationId = sim.id;

      // INSERT UPDATES (Precisa rodar antes do promise.all por causa do simulationUpdateId)
      const [update] = await t`
        INSERT INTO simulation_updates (
          simulation_id, operation, stage_id, status_id, result_partner_id,
          ip_address, country, state, city, user_agent, device_type, operating_system,
          origin_details, simulation_details, raw_payload
        ) VALUES (
          ${simulationId}, 'INSERT', ${stageId}, ${bestConsult.status_id}, ${mainResultPartnerId},
          ${infra.ip_address}, ${infra.country}, ${infra.state}, ${infra.city}, ${infra.user_agent},
          ${infra.device_type}, ${infra.operating_system}, ${infra}::jsonb, ${bestConsult}::jsonb, ${auditPayload}::jsonb
        )
        RETURNING id
      `;
      const simulationUpdateId = update.id;

      // =========================================================================
      // 🚀 EXECUÇÃO PARALELA DE I/O (PIPELINING DA REDE)
      // =========================================================================
      const parallelTasks = [];

      // 📦 PERSISTÊNCIA DA OFERTA COM O SEU ON CONFLICT INTACTO
      if (offer && offer.offer_id) {
        parallelTasks.push(t`
          INSERT INTO simulation_offers (
            simulation_id, category_id, subcategory_id, subcategory, manager_name, manager_details, seller_id, legal_name, 
            trade_name, economic_group, seller_details, event_id, event_description, 
            event_start_date, event_end_date, event_details, offer_id, offer_description, 
            offer_value, offer_current_value, offer_available, offer_checked_at, offer_details, raw_payload
          ) VALUES (
            ${simulationId}, ${categoryId}, ${offer.subcategory_id ? Number(offer.subcategory_id) : null}, ${offer.subcategory || null}, ${manager.manager_name || null}, ${manager}::jsonb, ${seller.seller_id || null}, ${seller.legal_name || null},
            ${seller.trade_name || null}, ${seller.economic_group || null}, ${seller}::jsonb, ${event.event_id || null}, ${event.event_description || null},
            ${event.event_start_date || null}, ${event.event_end_date || null}, ${event}::jsonb, ${offer.offer_id || null}, ${offer.offer_description || null},
            ${offer.offer_value || null}, ${offer.offer_value || null}, ${offerAvailableOf(offer)}, ${offerAvailableOf(offer) === null ? null : new Date()},
            ${offer}::jsonb, ${auditPayload}::jsonb
          )
          ON CONFLICT (simulation_id, offer_id) DO UPDATE SET
            category_id = EXCLUDED.category_id,
            subcategory_id = EXCLUDED.subcategory_id,
            subcategory = EXCLUDED.subcategory,
            manager_name = EXCLUDED.manager_name,
            manager_details = EXCLUDED.manager_details,
            seller_id = EXCLUDED.seller_id,
            legal_name = EXCLUDED.legal_name,
            trade_name = EXCLUDED.trade_name,
            economic_group = EXCLUDED.economic_group,
            seller_details = EXCLUDED.seller_details,
            event_id = EXCLUDED.event_id,
            event_description = EXCLUDED.event_description,
            event_start_date = EXCLUDED.event_start_date,
            event_end_date = EXCLUDED.event_end_date,
            event_details = EXCLUDED.event_details,
            offer_description = EXCLUDED.offer_description,
            offer_value = EXCLUDED.offer_value,
            offer_current_value = EXCLUDED.offer_current_value,
            offer_available = coalesce(EXCLUDED.offer_available, simulation_offers.offer_available),
            offer_checked_at = coalesce(EXCLUDED.offer_checked_at, simulation_offers.offer_checked_at),
            offer_details = EXCLUDED.offer_details
          WHERE simulation_offers.offer_available IS NOT FALSE
        `);
      }

      // 📦 PERSISTE CONSULTAS (BULK INSERT)
      if (gatewayResult.consults && gatewayResult.consults.length > 0) {
        const consultsRows = gatewayResult.consults.map(consult => ({
            simulation_id: simulationId, 
            financial_institution_id: consult.financial_institution_id?.toString() ?? null, 
            is_selected: consult.is_selected === true,
            status_id: consult.status_id ?? null, 
            requested_value: consult.requested_value ?? null,
            down_payment_amount: consult.down_payment_amount ?? null,
            down_payment_percentage: consult.down_payment_percentage ?? null,
            financed_amount: consult.financed_amount ?? null,
            installments: consult.installments ?? null,
            cet_rate: consult.cet_rate ?? null,
            installment_value: consult.installment_value ?? null,
            amortization_type: consult.amortization_type ?? null,
            last_installment_value: consult.last_installment_value ?? null,
            external_operation_id: consult.external_operation_id ?? null,
            simulation_details: t.json(consult ?? {}), 
            raw_payload: t.json(auditPayload)
        }));
        parallelTasks.push(t`INSERT INTO simulation_consults ${t(consultsRows)}`);
      }

      // 📦 PERSISTE CONSENTIMENTOS (BULK INSERT)
      const consentRows = buildConsentRows(t, simulationId, payload, infra);
      if (consentRows.length > 0) {
        parallelTasks.push(t`INSERT INTO simulation_consents ${t(consentRows)}`);
      }

      // 📦 PERSISTE NOTIFICAÇÕES (BULK INSERT)
      const notifications = gatewayResult.raw?.notifications;
      if (Array.isArray(notifications) && notifications.length > 0) {
        const notifRows = notifications.map(n => ({
          context_type: 'SIMULATION', visit_id: payload.visit_id || null, visit_update_id: payload.visit_update_id || null,
          simulation_id: simulationId, simulation_update_id: simulationUpdateId || null, channel: n.channel,
          template_slug: n.template_slug, recipient_type: n.recipient_type, recipient: n.recipient,
          subject: n.subject || null, rendered_content: n.email_body, attachments: n.attachments ? t.json(n.attachments) : null,
          raw_payload: t.json(stripSecrets(n.raw_payload || payload))
        }));
        parallelTasks.push(t`INSERT INTO public.notification_outbox ${t(notifRows)}`);
      }

      // 🚗🏠 GARANTIA (Car Equity / Home Equity)
      parallelTasks.push(persistCollateral(t, simulationId, payload));

      // 📦 ATUALIZAÇÃO DO FUNIL DE VISITAS
      if (syncVisit && payload.visit_id) {
        parallelTasks.push((async () => {
          // Atualiza a âncora principal
          await t`
            UPDATE visits SET action = ${action}, action_description = ${action_description ?? null}, updated_at = NOW() 
            WHERE id = ${payload.visit_id}
          `;

          let finalVisitUpdateId = payload.visit_update_id || crypto.randomUUID();
          
          if (payload.visit_update_id && (action === 'SIMULATE' || action === 'REDIRECT')) {
            // Tenta evoluir um UPDATE existente apenas se ele for um 'CONSULT'
            const updatedVisitLog = await t`
              UPDATE visit_updates 
              SET action = ${action}, action_description = ${action_description ?? null}, ip_address = ${infra.ip_address ?? null},
                  country = ${infra.country ?? null}, state = ${infra.state ?? null}, city = ${infra.city ?? null},
                  user_agent = ${infra.user_agent ?? null}, device_type = ${infra.device_type ?? null},
                  operating_system = ${infra.operating_system ?? null}, origin_details = ${infra}::jsonb, raw_payload = ${auditPayload}::jsonb
              WHERE id = ${payload.visit_update_id} AND visit_id = ${payload.visit_id} AND action = 'CONSULT'
              RETURNING id
            `;

            // Se atualizou com sucesso, garante que a oferta está vinculada
            if (updatedVisitLog.length > 0) {
              if (payload.offer && payload.offer.offer_id) {
                await t`
                  INSERT INTO visit_offers (
                    visit_id, visit_update_id, manager_name, manager_details, seller_id, legal_name, 
                    economic_group, trade_name, seller_details, event_id, event_description, 
                    event_start_date, event_end_date, event_details, offer_id, offer_description, 
                    offer_value, offer_available, offer_checked_at, category_id, subcategory_id, subcategory, offer_details, created_at
                  ) VALUES (
                    ${payload.visit_id}, ${finalVisitUpdateId}, ${manager.manager_name ?? null}, ${manager}::jsonb, 
                    ${seller.seller_id ?? null}, ${seller.legal_name ?? null}, ${seller.economic_group ?? null}, 
                    ${seller.trade_name ?? null}, ${seller}::jsonb, ${event.event_id ?? null}, ${event.event_description ?? null}, 
                    ${event.event_start_date ?? null}, ${event.event_end_date ?? null}, ${event}::jsonb, 
                    ${offer.offer_id ?? null}, ${offer.offer_description ?? null}, ${offer.offer_value ?? null},
                    ${offerAvailableOf(offer)}, ${offerAvailableOf(offer) === null ? null : new Date()},
                    ${categoryId}, ${offer.subcategory_id ? Number(offer.subcategory_id) : null}, 
                    ${offer.subcategory ?? null}, ${offer}::jsonb, NOW()
                  )
                  ON CONFLICT (visit_id, visit_update_id, offer_id) DO UPDATE SET
                    offer_value = EXCLUDED.offer_value, manager_details = EXCLUDED.manager_details, seller_details = EXCLUDED.seller_details,
                    offer_available = coalesce(EXCLUDED.offer_available, visit_offers.offer_available),
                    offer_checked_at = coalesce(EXCLUDED.offer_checked_at, visit_offers.offer_checked_at)
                    WHERE visit_offers.offer_available IS NOT FALSE
                `;
              }
              payload.visit_update_id = finalVisitUpdateId;
              return; // Terminou o fluxo de update com sucesso
            }
          }

          // Se chegou aqui, ou não tinha visit_update_id, ou ele não era um 'CONSULT'.
          // Gera um novo log (INSERT)
          finalVisitUpdateId = crypto.randomUUID();
          await t`
            INSERT INTO visit_updates (
              id, visit_id, partner_id, product_id, utm_source, utm_medium, utm_campaign, 
              action, action_description, origin_url, target_url,
              ip_address, country, state, city, user_agent, device_type, operating_system, origin_details,
              raw_payload, created_at
            ) VALUES (
              ${finalVisitUpdateId}, ${payload.visit_id}, ${payload.partner_id ?? null}, ${payload.product_id ?? null}, 
              ${payload.interaction_context?.utm_source || 'direct'}, ${payload.interaction_context?.utm_medium || null},
              ${payload.interaction_context?.utm_campaign || null}, ${action}, ${action_description ?? null},
              ${payload.interaction_context?.origin_url || null}, ${payload.target_url ? payload.target_url.split('?')[0] : null},
              ${infra.ip_address ?? null}, ${infra.country ?? null}, ${infra.state ?? null}, ${infra.city ?? null},
              ${infra.user_agent ?? null}, ${infra.device_type ?? null}, ${infra.operating_system ?? null},
              ${infra}::jsonb, ${auditPayload}::jsonb, NOW()
            )
          `;

          if (payload.offer && payload.offer.offer_id) {
            // [BUGFIX]: este bloco só existia como comentário-placeholder —
            // a oferta nunca era gravada em visit_offers quando o fluxo
            // criava um visit_update NOVO (ao contrário do caminho acima,
            // que evolui um CONSULT existente e já fazia esse INSERT).
            // Mesma query do bloco irmão (linha ~409), só trocando
            // payload.visit_update_id pelo finalVisitUpdateId recém-criado.
            await t`
              INSERT INTO visit_offers (
                visit_id, visit_update_id, manager_name, manager_details, seller_id, legal_name,
                economic_group, trade_name, seller_details, event_id, event_description,
                event_start_date, event_end_date, event_details, offer_id, offer_description,
                offer_value, offer_available, offer_checked_at, category_id, subcategory_id, subcategory, offer_details, created_at
              ) VALUES (
                ${payload.visit_id}, ${finalVisitUpdateId}, ${manager.manager_name ?? null}, ${manager}::jsonb,
                ${seller.seller_id ?? null}, ${seller.legal_name ?? null}, ${seller.economic_group ?? null},
                ${seller.trade_name ?? null}, ${seller}::jsonb, ${event.event_id ?? null}, ${event.event_description ?? null},
                ${event.event_start_date ?? null}, ${event.event_end_date ?? null}, ${event}::jsonb,
                ${offer.offer_id ?? null}, ${offer.offer_description ?? null}, ${offer.offer_value ?? null},
                ${offerAvailableOf(offer)}, ${offerAvailableOf(offer) === null ? null : new Date()},
                ${categoryId}, ${offer.subcategory_id ? Number(offer.subcategory_id) : null},
                ${offer.subcategory ?? null}, ${offer}::jsonb, NOW()
              )
              ON CONFLICT (visit_id, visit_update_id, offer_id) DO UPDATE SET
                offer_value = EXCLUDED.offer_value, manager_details = EXCLUDED.manager_details, seller_details = EXCLUDED.seller_details,
                offer_available = coalesce(EXCLUDED.offer_available, visit_offers.offer_available),
                offer_checked_at = coalesce(EXCLUDED.offer_checked_at, visit_offers.offer_checked_at)
                WHERE visit_offers.offer_available IS NOT FALSE
            `;
          }

          payload.visit_update_id = finalVisitUpdateId;
        })());
      }

      // 🔥 Dispara TODAS as operações independentes juntas
      await Promise.all(parallelTasks);

      return { 
        simulation_id: simulationId, 
        simulation_update_id: simulationUpdateId 
      };

    });
  } catch (error) {
    logError("FATAL: erro na inserção de dados da simulação", error);
    throw error;
  }
}

/**
 * ATUALIZA DADOS DA SIMULAÇÃO (UPDATE)
 */
export async function updateSimulationData(
  sql: typeof Database,
  simulationId: string | number,
  payload: SimulationPayload,
  infra: OriginDetails,
  gatewayResult: SimulationResponse,
  action: string,
  action_description: string,
  step: 'EXECUTE_SIMULATION' | 'SUBMIT_LEAD' = 'EXECUTE_SIMULATION'
): Promise<string | number> {
  try {
    // Segredos (chaves, tokens, URL assinada) nunca vão para raw_payload: _shared/strip-secrets.ts
    const auditPayload = stripSecrets(buildAuditPayload(payload));

    const bestConsult = gatewayResult.consults.find(c => c.is_selected === true) || gatewayResult.consults[0];
    if (!bestConsult.is_selected) bestConsult.is_selected = true;

    // 🔒 [PERFORMANCE] Fora da transação, como no insertSimulationData. Antes de `stageFor`: o status pode vir da tabela.
    const mainResultPartnerId = await resolvePartnerResult(Number(payload.partner_id), bestConsult, {
      visitId: payload.visit_id, visitUpdateId: payload.visit_update_id, simulationId: String(simulationId),
      details: alertDetails(payload, gatewayResult, step), journey: alertJourney(payload, bestConsult),
    });

    const stageId = stageFor(bestConsult.status_id, step, payload.partner_id);

    return await sql.begin(async (t: typeof Database) => {

      // Insert do Update primeiro para pegar o ID
      const [update] = await t`
        INSERT INTO simulation_updates (
          simulation_id, operation, stage_id, status_id, result_partner_id,
          ip_address, country, state, city, user_agent, device_type, operating_system,
          origin_details, simulation_details, raw_payload
        ) VALUES (
          ${simulationId}, 'UPDATE', ${stageId}, ${bestConsult.status_id}, ${mainResultPartnerId},
          ${infra.ip_address}, ${infra.country}, ${infra.state}, ${infra.city}, ${infra.user_agent},
          ${infra.device_type}, ${infra.operating_system}, ${infra}::jsonb, ${bestConsult}::jsonb, ${auditPayload}::jsonb
        )
        RETURNING id
      `;
      const simulationUpdateId = update.id;

      // =========================================================================
      // 🚀 EXECUÇÃO PARALELA DE I/O (UPDATE)
      // =========================================================================
      const parallelTasks = [];

      parallelTasks.push(t`
        UPDATE simulations SET
          status_id = ${bestConsult.status_id},
          stage_id = ${stageId},
          result_partner_id = ${mainResultPartnerId},
          external_operation_id = ${bestConsult.external_operation_id},
          -- O código do banco no parceiro (de-para) continua na simulação: é por ele que a tela Bancos corrige o banco
          simulation_details = ${gatewayResult}::jsonb || jsonb_strip_nulls(jsonb_build_object(
            'financial_institution_partner_code', simulation_details->>'financial_institution_partner_code')),
          raw_payload = ${ stripSecrets({ ...auditPayload, gateway_response: gatewayResult }) }::jsonb,
          updated_at = NOW()
        WHERE id = ${simulationId}
      `);

      if (gatewayResult.consults && gatewayResult.consults.length > 0) {
        const consultsRows = gatewayResult.consults.map(consult => ({
          simulation_id: simulationId,
          financial_institution_id: consult.financial_institution_id?.toString() ?? null,
          is_selected: consult.is_selected === true,
          status_id: consult.status_id ?? null,
          requested_value: consult.requested_value ?? null,
          down_payment_amount: consult.down_payment_amount ?? null,
          down_payment_percentage: consult.down_payment_percentage ?? null,
          financed_amount: consult.financed_amount ?? null,
          installments: consult.installments ?? null,
          cet_rate: consult.cet_rate ?? null,
          installment_value: consult.installment_value ?? null,
          amortization_type: consult.amortization_type ?? null,
          last_installment_value: consult.last_installment_value ?? null,
          external_operation_id: consult.external_operation_id ?? null,
          simulation_details: t.json(consult ?? {}),
          raw_payload: t.json(auditPayload)
        }));
        parallelTasks.push(t`INSERT INTO simulation_consults ${t(consultsRows)}`);
      }

      const notifications = gatewayResult.raw?.notifications;
      if (Array.isArray(notifications) && notifications.length > 0) {
        const notifRows = notifications.map(n => ({
          context_type: 'SIMULATION', visit_id: payload.visit_id || null, visit_update_id: payload.visit_update_id || null,
          simulation_id: simulationId, simulation_update_id: simulationUpdateId || null, channel: n.channel,
          template_slug: n.template_slug, recipient_type: n.recipient_type, recipient: n.recipient,
          subject: n.subject || null, rendered_content: n.email_body, attachments: n.attachments ? t.json(n.attachments) : null,
          raw_payload: t.json(stripSecrets(n.raw_payload || payload))
        }));
        parallelTasks.push(t`INSERT INTO public.notification_outbox ${t(notifRows)}`);
      }

      // 📦 CONSENTIMENTOS (aceites do envio do lead)
      const consentRows = buildConsentRows(t, simulationId, payload, infra);
      if (consentRows.length > 0) {
        parallelTasks.push(t`INSERT INTO simulation_consents ${t(consentRows)}`);
      }

      // 🚗🏠 GARANTIA (Car Equity / Home Equity)
      parallelTasks.push(persistCollateral(t, simulationId, payload));

      await Promise.all(parallelTasks);

      return simulationUpdateId;
    });
  } catch (error) {
    logError("FATAL: erro na atualização de dados da simulação", error);
    throw error;
  }
}