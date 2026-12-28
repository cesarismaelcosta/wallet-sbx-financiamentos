/**
 * @fileoverview Mensagem do WhatsApp no último passo das jornadas da FlowCredi
 * @path src/features/financial-hub/components/shared/flowcredi/whatsapp-message.ts
 *
 * Usada por Step4Confirm (Imobiliário), Step5Confirm (Home Equity) e Step6Confirm (Car Equity), que passam o texto ao
 * `ButtonWhatsApp`. Leva o nome do cliente e nunca o documento. É a mesma mensagem do e-mail da simulação
 * (`supabase/functions/financial-gateway/flowcredi-whatsapp.ts`): mudou aqui, muda lá.
 *
 * Histórico:
 * - 27/12/2026: criado (v150). Antes o Imobiliário dizia "sem entrada" e o valor do lote inteiro como financiado.
 */

import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { STATUS } from "@/features/financial-hub/components/shared/types";
import { commonDownPayment, type FlowCondition, type FlowProduct, type FlowWizardData } from "./flowcredi.types";

/** Nome do produto na mensagem. */
const PRODUCT_NAMES: Record<FlowProduct, string> = {
  mortgage: "Financiamento Imobiliário",
  home_equity: "Home Equity",
  auto_equity: "Car Equity",
};

/** Valor financiado devolvido pela FlowCredi, quando é o mesmo em todas as condições exibidas; senão, `null`. */
const commonFinanced = (conditions: FlowCondition[]): number | null => {
  const first = conditions[0]?.valorFinanciado;
  return typeof first === "number" && conditions.every((c) => c.valorFinanciado === first) ? first : null;
};

/**
 * Mensagem que abre no WhatsApp. Imóveis: entrada e valor financiado que a FlowCredi devolveu, sem conta (entrada
 * diferente por banco não aparece; financiado diferente por banco = o valor pedido). Sem simulação na tela, e em Home e
 * Car Equity: pedido de informações sobre o produto.
 */
export const flowWhatsappMessage = (product: FlowProduct, data: FlowWizardData): string => {
  const name = (data.entity?.name ?? data.name)?.trim();
  const signature = name ? ` (${name})` : "";
  const { offer, event } = data;
  // Condições exibidas no passo de ofertas (mesma regra do FlowOffersStep)
  const conditions = (data.flowResults ?? [])
    .filter((r) => r.status_id === STATUS.COM_CONDICOES && r.is_selected && r.details)
    .map((r) => r.details as FlowCondition);
  const financed = commonFinanced(conditions) ?? data.flowSimulatedWith?.requested_value;

  if (product !== "mortgage" || !offer?.offer_value || !financed) {
    return `Olá! Estou na Superbid e gostaria de mais informações sobre ${PRODUCT_NAMES[product]}.${signature}`;
  }
  const downPayment = conditions.length > 0 ? commonDownPayment(conditions) : null;
  const downPaymentText = downPayment === null ? "com" : downPayment > 0 ? `com entrada de ${BRL(downPayment)} e` : "sem entrada e";
  const endDate = event?.event_end_date ? new Date(event.event_end_date) : null;
  const end = endDate && !Number.isNaN(endDate.getTime()) ? ` (Encerramento ${endDate.toLocaleString("pt-BR")})` : "";
  return `Olá! Fiz uma simulação ${downPaymentText} valor financiado de ${BRL(financed)} do lote "${offer.offer_description || ""}" (Lote ${offer.offer_id || ""}/ Valor Atual ${BRL(Number(offer.offer_value))}) do evento "${event?.event_description || ""}"${end}. Gostaria de seguir com minha aprovação. Pode me ajudar?${signature}`;
};
