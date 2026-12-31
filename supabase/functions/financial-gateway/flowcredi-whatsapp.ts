/**
 * @fileoverview WhatsApp e botões dos e-mails da FlowCredi (Imobiliário, Home Equity e Car Equity).
 * @path supabase/functions/financial-gateway/flowcredi-whatsapp.ts
 *
 * O e-mail só sai depois do "Enviar solicitação". O botão aparece quando a rota tem `urlWhatsApp` ou `whatsapp_number` no
 * `integration_details` (Backoffice › Rotas) e a solicitação tem protocolo: é por ele que a FlowCredi acha o cliente. Em
 * imóveis fica ao lado de "Consultar oferta"; no celular (até 480 px), um embaixo do outro. "Ver minhas simulações" aparece
 * nos três, com ou sem contato na rota. O desenho dos botões está em `email-offer-button.ts`.
 *
 * A mensagem leva o produto, o protocolo (`processoId`) e o nome do cliente, e nunca o documento. É a mesma do último passo do site
 * (`src/features/financial-hub/components/shared/flowcredi/whatsapp-message.ts`): mudou aqui, muda lá.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 28/12/2026: mensagem de imóveis com o número do lote e o da oferta (v171).
 * - 28/12/2026: mensagem de solicitação enviada, com o produto e o protocolo; sem protocolo, não há botão (v165).
 * - 28/12/2026: botão "Ver minhas simulações"; o desenho dos botões e o CSS do celular passaram para `email-offer-button.ts` (v161).
 * - 27/12/2026: criado (v150).
 */

import type { Consultation, SimulationPayload } from "../_shared/types.ts";
import { lotText } from "../_shared/lot-text.ts";
import { upstreamDateMs } from "../_shared/upstream-offer.ts";
import { type EmailFlow, renderEmailButtons } from "./email-offer-button.ts";
import type { FlowEmailProduct } from "./flowcredi-notifications.ts";
import type { FlowConsultation } from "./flowcredi-service.ts";

/** Nome do produto na mensagem. */
const PRODUCT_NAMES: Record<FlowEmailProduct, string> = {
  mortgage: "Financiamento Imobiliário",
  home_equity: "Home Equity",
  auto_equity: "Car Equity",
};

/** Nome do produto em Minhas simulações (`flow`). */
const PRODUCT_FLOWS: Record<FlowEmailProduct, EmailFlow> = {
  mortgage: "Imóveis",
  home_equity: "Home Equity",
  auto_equity: "Car Equity",
};

/** Valor em reais ("R$ 1.234,56"). */
const BRL = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Valor igual em todas as condições do e-mail; se muda de banco para banco, ou algum não veio, `null`. */
export function commonValue(consults: Consultation[], field: "valorEntrada" | "valorFinanciado"): number | null {
  const values = consults.map((c: FlowConsultation) => c.details?.[field]);
  return values.length > 0 && values.every((v) => typeof v === "number" && v === values[0]) ? (values[0] as number) : null;
}

/** Encerramento do evento no horário de São Paulo (a Superbid manda a data sem o fuso); data inválida → vazio. */
function eventEndText(value: string | null | undefined): string {
  const ms = value ? upstreamDateMs(value) : NaN;
  return Number.isNaN(ms) ? "" : new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/** O que foi enviado à FlowCredi. */
export interface SentLead {
  /** `processoId` devolvido pela FlowCredi. */
  protocolo?: string | null;
  valorFinanciado: number;
  prazo: number;
}

/**
 * Mensagem que abre no WhatsApp; solicitação sem protocolo → `null`. Imóveis: entrada e valor financiado que a FlowCredi
 * devolveu, sem conta (entrada diferente por banco não aparece; financiado diferente por banco = o valor pedido), o lote e o
 * evento. Home e Car Equity: o crédito e o prazo.
 */
export function flowWhatsappMessage(
  product: FlowEmailProduct,
  consults: Consultation[],
  payload: SimulationPayload,
  lead: SentLead,
): string | null {
  const protocol = lead.protocolo?.trim();
  if (!protocol) return null;
  const name = payload.entity?.name?.trim();
  const offer = payload.offer;
  let request = `Crédito de ${BRL(lead.valorFinanciado)} em ${lead.prazo} meses.`;
  if (product === "mortgage") {
    const downPayment = commonValue(consults, "valorEntrada");
    const financed = `alor financiado de ${BRL(commonValue(consults, "valorFinanciado") ?? lead.valorFinanciado)}`;
    const values = downPayment === null ? `V${financed}` : `${downPayment > 0 ? `Entrada de ${BRL(downPayment)}` : "Sem entrada"} e v${financed}`;
    const end = eventEndText(payload.event?.event_end_date);
    request = `${values} do lote "${offer?.offer_description || ""}" (${lotText(offer)}/ Valor Atual ${BRL(Number(offer?.offer_value))}) do evento "${payload.event?.event_description || ""}"${end ? ` (Encerramento ${end})` : ""}.`;
  }
  return `Olá! Enviei uma solicitação de ${PRODUCT_NAMES[product]} pela Superbid. Protocolo: ${protocol}. ${request} Gostaria de acompanhar o andamento. Pode me ajudar?${name ? ` (${name})` : ""}`;
}

/** Endereço do WhatsApp da rota com a mensagem; rota sem contato → `null`. */
export function flowWhatsappUrl(payload: SimulationPayload, message: string): string | null {
  const config = payload.page_configs?.integration_details || payload.integration_details || {};
  const contact = String(config.urlWhatsApp || config.whatsapp_number || "").trim();
  if (!contact) return null;
  const text = encodeURIComponent(message);
  return contact.startsWith("http") ? `${contact}?text=${text}` : `https://wa.me/${contact.replace(/[^0-9]/g, "")}?text=${text}`;
}

/** Botões do e-mail: "Consultar oferta" (só imóveis), "Ver minhas simulações" e "Continuar pelo WhatsApp" (só com contato na rota e protocolo). */
export function renderFlowButtons(product: FlowEmailProduct, payload: SimulationPayload, message: string | null, fontStack: string): string {
  return renderEmailButtons(
    {
      offer: product === "mortgage" ? payload.offer : null,
      flow: PRODUCT_FLOWS[product],
      whatsappUrl: message ? flowWhatsappUrl(payload, message) : null,
    },
    fontStack,
  );
}
