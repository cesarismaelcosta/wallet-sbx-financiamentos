/**
 * @fileoverview MOTOR DE CÁLCULO: CARTÃO DE CRÉDITO (COM VALIDAÇÃO)
 * @path supabase/functions/financial-gateway/credit-card-service.ts
 * 
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: INTERNAL COMPUTE ENGINE
 * ============================================================================
 * [MUDANÇAS ARQUITETURAIS]:
 * 1. {SRP / Dead Code}: Removida a função `darken()` que pertencia à camada de UI.
 * 2. {Math Safety}: Adicionada proteção contra divisão por zero (`n <= 0`) no 
 *    Método da Secante.
 * 3. {Smart Selection}: O Grid agora auto-seleciona a parcela mais longa (ex: 12x)
 *    por padrão, garantindo que o botão de avançar na UI não nasça bloqueado.
 * 4. {Doc Sync}: Corrigida a tipagem JSDoc do `calculateRate` que prometia 
 *    decimal mas entregava percentual.
 * 
 * Histórico:
 * - 27/12/2026: prazos e parcelas saem só da tarifa cadastrada na rota (`rules.payment_fees`); o cartão não usa mais
 *   fator (`payment_factors`), que era a mesma tarifa arredondada.
 * - 27/12/2026: cada prazo grava `fee_percent` (tarifa do fator da rota), mostrado na tela como "Tarifa".
 * - 27/12/2026: a condição principal é a Parcela Padrão da rota (`rules.default_installments`); sem ela, o maior prazo.
 * - 25/12/2026: lint sem erro: `const` no que nunca muda (v124). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { 
  SimulationResponse,
  Consultation,  
  SimulationPayload,
  SimulationFinancials
} from "../_shared/types.ts";

import { Entity, Offer, JourneyRules } from "../_shared/types.ts";
import { STATUS } from "../_shared/types.ts";
import { generateUserEmailNotificationHtml } from "./credit-card-notifications.ts";
import { debugLog } from "../_shared/logger.ts";
import { validateCardBounds } from "../_shared/simulation-bounds.ts";

/**
 * ============================================================================
 * 🧮 HELPERS MATEMÁTICOS
 * ============================================================================
 */

/**
 * Calcula a taxa de juros mensal usando o Método Numérico da Secante.
 * 
 * @param pv - Valor presente (Principal) financiado.
 * @param pmt - Valor da parcela mensal.
 * @param n - Número de parcelas (prazo).
 * @returns {number} A taxa de juros em formato percentual arredondada a 2 casas (ex: 1.78).
 */
function calculateRate(pv: number, pmt: number, n: number): number {
  // 🛡️ GUARD CLAUSE: Proteção contra loop infinito e divisão por zero
  if (n <= 0) return 0;

  // Ajuste de sinal (Segurança contra erro de fluxo financeiro)
  // Se o usuário passar os dois positivos, força a parcela a ser negativa
  const pmt_calc = (Math.sign(pv) === Math.sign(pmt)) ? -pmt : pmt;

  // Se o principal for igual à soma das parcelas, a taxa é exatamente zero
  if (Math.abs(pv) === Math.abs(pmt_calc * n)) return 0;

  // Parâmetros do Algoritmo Numérico
  let r0 = 0.01; // Chute inicial 1%
  let r1 = 0.02; // Chute inicial 2%
  const maxIterations = 100;
  const tolerance = 0.0000001;

  for (let i = 0; i < maxIterations; i++) {
    const f0 = pv + pmt_calc * ((1 - Math.pow(1 + r0, -n)) / r0);
    const f1 = pv + pmt_calc * ((1 - Math.pow(1 + r1, -n)) / r1);

    if (Math.abs(f1 - f0) < 1e-15) break; // Evita divisão por zero (assíntota)

    const r2 = r1 - f1 * (r1 - r0) / (f1 - f0);

    if (Math.abs(r2 - r1) < tolerance) {
      return Number((r2 * 100).toFixed(2)); // Retorna 1.78 e não 0.0178
    }

    r0 = r1;
    r1 = r2;
  }

  return Number((r1 * 100).toFixed(2));
}


/**
 * ============================================================================
 * 🚀 MOTOR PRINCIPAL DE PROCESSAMENTO (CARTÃO DE CRÉDITO)
 * ============================================================================
 */

/**
 * Prazos do cartão com a sua tarifa (`rules.payment_fees`), do menor para o maior. Prazo sem tarifa válida (número de
 * 0 para cima) fica de fora: nunca vira parcela sem tarifa.
 */
function cardTerms(rules: JourneyRules | null | undefined): { term: number; fee: number }[] {
  return Object.entries(rules?.payment_fees ?? {})
    .flatMap(([term, fee]) => (typeof fee === "number" && Number.isFinite(fee) && fee >= 0 ? [{ term: Number(term), fee }] : []))
    .filter(({ term }) => Number.isInteger(term) && term > 0)
    .sort((a, b) => a.term - b.term);
}

/**
 * Valor da parcela: (valor + tarifa) ÷ prazo, arredondado no centavo (meio centavo sobe).
 * A conta é feita em centavos inteiros, com a tarifa em até 4 casas: o único arredondamento é o do fim.
 */
function installmentAmount(amount: number, fee: number, term: number): number {
  const cents = Math.round(amount * 100);
  const withFee = cents * Math.round((100 + fee) * 10000);
  return Math.round(withFee / (1000000 * term)) / 100;
}

/**
 * @description Centraliza o pipeline de simulação de parcelamento de cartão.
 * Itera sobre todos os prazos configurados nas regras do Orchestrator e 
 * retorna o grid financeiro completo e pré-calculado.
 */
export async function processSimulationCreditCard(
  payload: SimulationPayload,
  trustedRules: JourneyRules,
): Promise<SimulationResponse> {

  // 1. EXTRAÇÃO PADRONIZADA
  const simulation = (payload.simulation_details as SimulationFinancials) || {};
  const rules = trustedRules;

  // 🛡️ ZERO-TRUST GUARD: valida requested_value/down_payment ANTES de qualquer
  // cálculo, contra `trustedRules` (resolvido server-side em simulation-handler.ts,
  // nunca `payload.rules` cru).
  validateCardBounds(rules, payload.offer, simulation);

  const requestedValue = simulation.requested_value || 0;
  const downPayment = simulation.down_payment_amount || 0;

  // 2. CÁLCULOS BASE
  const amountToFinance = requestedValue - downPayment;
  const downPaymentPercent = requestedValue > 0 ? (downPayment / requestedValue) * 100 : 0;

  debugLog("Processando simulação em massa para Cartão:", {requestedValue, downPayment, amountToFinance});

  // 3. 🛡️ GUARD CLAUSE: Validação de Regras
  const terms = cardTerms(rules);
  if (terms.length === 0) {
    return {
      success: false,
      message: "Nenhuma regra de parcelamento disponível para esta oferta.",
      consults: [],
      raw: { error: "No payment_fees found in the provided rules." }
    } as SimulationResponse;
  }

  // 🛡️ EXTRAÇÃO E ORDENAÇÃO DE PRAZOS
  // Como as chaves de objetos em JS nem sempre garantem ordem, a ordenação é vital.
  const prazosDisponiveis = terms.map(({ term }) => term);
  
  // Parcela Padrão da rota (`default_installments`), quando é um dos prazos com tarifa; senão, o maior prazo:
  // ✨ SMART SELECTION UI: Seleciona o maior prazo por padrão (ex: 12x)
  // UX Strategy: A parcela mais longa gera o menor ticket mensal, aumentando a conversão.
  // Garante que o Front-end não renderize um grid totalmente desmarcado.
  const prazoConfigurado = Number(rules.default_installments);
  const prazoPadrao = prazosDisponiveis.includes(prazoConfigurado)
    ? prazoConfigurado
    : prazosDisponiveis[prazosDisponiveis.length - 1];

  // 4. MAPEAMENTO DO GRID DE PARCELAS (CPU-Bound Math)
  // Processamento intencionalmente síncrono para velocidade máxima na V8 Engine
  const consults: Consultation[] = terms.map(({ term: prazo, fee }) => {
    const installmentValue = installmentAmount(amountToFinance, fee, prazo);
    const cetRate = calculateRate(-amountToFinance, installmentValue, prazo);
  
    return {
      status_id: STATUS.COM_CONDICOES, // Simulação · Com condições (condição comercial gerada)
      is_selected: prazo === prazoPadrao, // Acende `true` apenas na parcela padrão
      external_operation_id: `SIM-CARD-${Date.now()}-${prazo}`, // Mock de rastreabilidade
      message: "Condição comercial gerada.",
      
      // Barramento Financeiro
      financial_institution_id: null, // Cartão de crédito padrão geralmente é multi-adquirente
      financial_institution_name: null,
      requested_value: requestedValue,
      down_payment_amount: downPayment,
      down_payment_percentage: Number(downPaymentPercent.toFixed(2)),
      financed_amount: amountToFinance,
      installments: prazo,
      cet_rate: cetRate, 
      // Tarifa do prazo: a cadastrada na rota, como está. Nunca é calculada: é a informação contratual do cliente.
      fee_percent: fee,
      installment_value: installmentValue
    };
  });

  // 5. PREPARAÇÃO DO OUTBOX DE NOTIFICAÇÕES
  const notificationsConfig = [];
  
  if (consults.length > 0) {
    const emailTemplateData = generateUserEmailNotificationHtml(consults, payload);
    
    notificationsConfig.push({
      channel: 'email',
      template_slug: 'simulation-result',
      recipient_type: "ENTITY",
      recipient: payload.entity?.email,
      subject: "Sua simulação de parcelamento na Superbid 🚀",
      email_body: emailTemplateData.html,
      attachments: emailTemplateData.attachments 
    });
  }

  // 6. RETORNO PADRONIZADO
  return {
    success: true,
    message: "Grid de simulação gerado com sucesso.",
    consults: consults,
    raw: {
      rules_snapshot_id: rules?.id || "not-provided",
      executed_at: new Date().toISOString(),
      notifications: notificationsConfig 
    }
  } as SimulationResponse;
}