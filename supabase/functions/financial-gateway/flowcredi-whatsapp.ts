/**
 * @fileoverview WhatsApp e botões dos e-mails da FlowCredi (Imobiliário, Home Equity e Car Equity).
 * @path supabase/functions/financial-gateway/flowcredi-whatsapp.ts
 *
 * Mesmo botão do e-mail da Fandi: aparece quando a rota tem `urlWhatsApp` ou `whatsapp_number` no
 * `integration_details` (Backoffice › Rotas). Em imóveis fica ao lado de "Consultar oferta"; no celular (até 480 px),
 * um embaixo do outro. "Ver minhas simulações" aparece nos três, com ou sem contato na rota. O desenho dos botões está em
 * `email-offer-button.ts`.
 *
 * A mensagem leva o nome do cliente e nunca o documento. É a mesma do último passo do site
 * (`src/features/financial-hub/components/shared/flowcredi/whatsapp-message.ts`): mudou aqui, muda lá.
 *
 * Histórico:
 * - 28/12/2026: botão "Ver minhas simulações"; o desenho dos botões e o CSS do celular passaram para `email-offer-button.ts` (v161).
 * - 27/12/2026: criado (v150).
 */

import type { Consultation, SimulationPayload } from "../_shared/types.ts";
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

/**
 * Mensagem que abre no WhatsApp. Imóveis: entrada e valor financiado que a FlowCredi devolveu, sem conta (entrada
 * diferente por banco não aparece; financiado diferente por banco = o valor pedido). Home e Car Equity: o produto.
 */
export function flowWhatsappMessage(
  product: FlowEmailProduct,
  consults: Consultation[],
  payload: SimulationPayload,
  requestedValue: number,
): string {
  const name = payload.entity?.name?.trim();
  const signature = name ? ` (${name})` : "";
  const offer = payload.offer;
  if (product !== "mortgage" || !offer?.offer_value) {
    return `Olá! Estou na Superbid e gostaria de mais informações sobre ${PRODUCT_NAMES[product]}.${signature}`;
  }
  const downPayment = commonValue(consults, "valorEntrada");
  const financed = commonValue(consults, "valorFinanciado") ?? requestedValue;
  const downPaymentText = downPayment === null ? "com" : downPayment > 0 ? `com entrada de ${BRL(downPayment)} e` : "sem entrada e";
  const end = eventEndText(payload.event?.event_end_date);
  return `Olá! Fiz uma simulação ${downPaymentText} valor financiado de ${BRL(financed)} do lote "${offer.offer_description || ""}" (Lote ${offer.offer_id || ""}/ Valor Atual ${BRL(Number(offer.offer_value))}) do evento "${payload.event?.event_description || ""}"${end ? ` (Encerramento ${end})` : ""}. Gostaria de seguir com minha aprovação. Pode me ajudar?${signature}`;
}

/** Endereço do WhatsApp da rota com a mensagem; rota sem contato → `null`. */
export function flowWhatsappUrl(payload: SimulationPayload, message: string): string | null {
  const config = payload.page_configs?.integration_details || payload.integration_details || {};
  const contact = String(config.urlWhatsApp || config.whatsapp_number || "").trim();
  if (!contact) return null;
  const text = encodeURIComponent(message);
  return contact.startsWith("http") ? `${contact}?text=${text}` : `https://wa.me/${contact.replace(/[^0-9]/g, "")}?text=${text}`;
}

/** Botões do e-mail: "Consultar oferta" (só imóveis), "Ver minhas simulações" e "Continuar pelo WhatsApp" (só com contato na rota). */
export function renderFlowButtons(product: FlowEmailProduct, payload: SimulationPayload, message: string, fontStack: string): string {
  return renderEmailButtons(
    {
      offer: product === "mortgage" ? payload.offer : null,
      flow: PRODUCT_FLOWS[product],
      whatsappUrl: flowWhatsappUrl(payload, message),
    },
    fontStack,
  );
}
