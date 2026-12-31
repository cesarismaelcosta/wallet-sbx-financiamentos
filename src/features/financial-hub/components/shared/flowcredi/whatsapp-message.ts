/**
 * @fileoverview Mensagem do WhatsApp de quem já enviou a solicitação à FlowCredi (último passo e Minhas simulações)
 * @path src/features/financial-hub/components/shared/flowcredi/whatsapp-message.ts
 *
 * Usada por Step4Confirm (Imobiliário), Step5Confirm (Home Equity) e Step6Confirm (Car Equity), que passam o texto ao
 * `ButtonWhatsApp`, e pelos cards de Minhas simulações dos três produtos. Leva o produto, o protocolo (`processoId`) e o nome
 * do cliente, e nunca o documento. Sem protocolo não há mensagem nem botão: quem não enviou não está na FlowCredi, e ela não
 * teria como achar o cliente. É a mesma mensagem do e-mail do envio
 * (`supabase/functions/financial-gateway/flowcredi-whatsapp.ts`): mudou aqui, muda lá.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 28/12/2026: mensagem de imóveis com o número do lote e o da oferta (v171).
 * - 28/12/2026: mensagem de solicitação enviada, com o produto e o protocolo, também em Minhas simulações; sem o envio, não
 *   há WhatsApp (v165). Antes, Home e Car Equity só pediam informações.
 * - 27/12/2026: criado (v150). Antes o Imobiliário dizia "sem entrada" e o valor do lote inteiro como financiado.
 */

import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { STATUS } from "@/features/financial-hub/components/shared/types";
import { proposalStage, type CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";
import { commonDownPayment, type FlowCondition, type FlowProduct, type FlowWizardData } from "./flowcredi.types";
import { lotText } from "../../../../../../supabase/functions/_shared/lot-text";

/** Nome do produto na mensagem. */
const PRODUCT_NAMES: Record<FlowProduct, string> = {
  mortgage: "Financiamento Imobiliário",
  home_equity: "Home Equity",
  auto_equity: "Car Equity",
};

/** O que a mensagem diz da solicitação. Valor nulo não aparece no texto. */
interface SentRequest {
  protocol: string | null | undefined;
  name: string | null | undefined;
  /** Imóveis: valor financiado. Home e Car Equity: o crédito pedido. */
  value: number | null | undefined;
  installments?: number | null;
  /** Só imóveis: 0 = sem entrada; nulo = não aparece. */
  downPayment?: number | null;
  offer?: { id: string | number | null | undefined; lot: string | number | null | undefined; description: string | null | undefined; value: number | null | undefined };
  event?: { description: string | null | undefined; endDate: string | null | undefined };
}

/** Valores e lote do financiamento imobiliário, em uma frase. */
const mortgageText = ({ value, downPayment, offer, event }: SentRequest): string => {
  const financed = value ? `alor financiado de ${BRL(value)}` : null;
  let values = "Financiamento";
  if (financed) {
    values = downPayment == null ? `V${financed}` : `${downPayment > 0 ? `Entrada de ${BRL(downPayment)}` : "Sem entrada"} e v${financed}`;
  }
  const endDate = event?.endDate ? new Date(event.endDate) : null;
  const end = endDate && !Number.isNaN(endDate.getTime()) ? ` (Encerramento ${endDate.toLocaleString("pt-BR")})` : "";
  return `${values} do lote "${offer?.description || ""}" (${lotText({ lot_number: offer?.lot, offer_id: offer?.id })}/ Valor Atual ${BRL(Number(offer?.value || 0))}) do evento "${event?.description || ""}"${end}.`;
};

/** Mensagem da solicitação enviada; sem protocolo → `null`. */
const sentMessage = (product: FlowProduct, request: SentRequest): string | null => {
  const protocol = request.protocol?.trim();
  if (!protocol) return null;
  const name = request.name?.trim();
  const credit = request.value ? `Crédito de ${BRL(request.value)}${request.installments ? ` em ${request.installments} meses` : ""}.` : "";
  const details = product === "mortgage" ? mortgageText(request) : credit;
  return `Olá! Enviei uma solicitação de ${PRODUCT_NAMES[product]} pela Superbid. Protocolo: ${protocol}. ${details ? `${details} ` : ""}Gostaria de acompanhar o andamento. Pode me ajudar?${name ? ` (${name})` : ""}`;
};

/** Valor financiado devolvido pela FlowCredi, quando é o mesmo em todas as condições exibidas; senão, `null`. */
const commonFinanced = (values: (number | null | undefined)[]): number | null => {
  const first = values[0];
  return typeof first === "number" && values.every((v) => v === first) ? first : null;
};

/**
 * Mensagem do último passo; sem o protocolo do envio → `null`. Imóveis: entrada e valor financiado que a FlowCredi
 * devolveu, sem conta (entrada diferente por banco não aparece; financiado diferente por banco = o valor pedido). Home e Car
 * Equity: o crédito e o prazo enviados.
 */
export const flowWhatsappMessage = (product: FlowProduct, data: FlowWizardData): string | null => {
  const inputs = data.flowInputs ?? data.flowSimulatedWith;
  // Condições exibidas no passo de ofertas (mesma regra do FlowOffersStep)
  const conditions = (data.flowResults ?? [])
    .filter((r) => r.status_id === STATUS.COM_CONDICOES && r.is_selected && r.details)
    .map((r) => r.details as FlowCondition);
  const sent = data.simulationResult?.consults;
  return sentMessage(product, {
    protocol: (sent?.find((c) => c.is_selected) ?? sent?.[0])?.external_operation_id,
    name: data.entity?.name ?? data.name,
    value: (product === "mortgage" ? commonFinanced(conditions.map((c) => c.valorFinanciado)) : null) ?? inputs?.requested_value,
    installments: inputs?.installments,
    downPayment: conditions.length > 0 ? commonDownPayment(conditions) : null,
    offer: { id: data.offer?.offer_id, lot: data.offer?.lot_number, description: data.offer?.offer_description, value: data.offer?.offer_value },
    event: { description: data.event?.event_description, endDate: data.event?.event_end_date },
  });
};

/**
 * Mensagem do card de Minhas simulações; solicitação não enviada ou sem protocolo → `null`, e o card fica sem WhatsApp.
 * Imóveis: a entrada não aparece, e o valor financiado só quando é o mesmo em todos os bancos.
 */
export const simulationWhatsappMessage = (product: FlowProduct, simulation: CustomerSimulation, name?: string | null): string | null => {
  if (!proposalStage(simulation).sent) return null;
  const { offer, credit, banks } = simulation;
  return sentMessage(product, {
    protocol: simulation.protocol,
    name,
    value: product === "mortgage" ? commonFinanced((banks ?? []).map((b) => b.financed_amount)) : credit?.requested_credit ?? simulation.financed_amount,
    installments: simulation.installments,
    offer: { id: offer?.offer_id, lot: offer?.lot_number, description: offer?.offer_description, value: offer?.offer_current_value ?? offer?.offer_value },
    event: { description: offer?.event_description, endDate: offer?.event_end_date },
  });
};
