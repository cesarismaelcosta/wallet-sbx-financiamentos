/**
 * @fileoverview Botão "Continuar pelo WhatsApp" dos e-mails da FlowCredi (Imobiliário, Home Equity e Car Equity).
 * @path supabase/functions/financial-gateway/flowcredi-whatsapp.ts
 *
 * Mesmo botão do e-mail da Fandi: aparece quando a rota tem `urlWhatsApp` ou `whatsapp_number` no
 * `integration_details` (Backoffice › Rotas). Em imóveis fica ao lado de "Consultar oferta"; no celular (até 480 px),
 * um embaixo do outro. Sem contato na rota, imóveis continua só com "Consultar oferta" e os outros dois ficam sem botão.
 *
 * A mensagem leva o nome do cliente e nunca o documento. É a mesma do último passo do site
 * (`src/features/financial-hub/components/shared/flowcredi/whatsapp-message.ts`): mudou aqui, muda lá.
 *
 * Histórico:
 * - 27/12/2026: criado (v150).
 */

import type { Consultation, SimulationPayload } from "../_shared/types.ts";
import { upstreamDateMs } from "../_shared/upstream-offer.ts";
import { renderOfferButton, renderOfferButtonCell } from "./email-offer-button.ts";
import type { FlowEmailProduct } from "./flowcredi-notifications.ts";
import type { FlowConsultation } from "./flowcredi-service.ts";

/** Botões um embaixo do outro no celular (vai no `<style>` do e-mail). Mesma regra do e-mail da Fandi. */
export const FLOW_BUTTONS_CSS =
  "@media only screen and (max-width:480px) { td.btn-col { display:block !important; width:100% !important; } td.btn-gap { display:block !important; height:10px !important; } }";

/** Nome do produto na mensagem. */
const PRODUCT_NAMES: Record<FlowEmailProduct, string> = {
  mortgage: "Financiamento Imobiliário",
  home_equity: "Home Equity",
  auto_equity: "Car Equity",
};

/** Valor em reais ("R$ 1.234,56"). */
const BRL = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Texto seguro dentro de um atributo HTML. */
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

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

/** Botões do e-mail: "Consultar oferta" (só imóveis) e "Continuar pelo WhatsApp" (só com contato na rota). */
export function renderFlowButtons(product: FlowEmailProduct, payload: SimulationPayload, message: string, fontStack: string): string {
  const url = flowWhatsappUrl(payload, message);
  const isMortgage = product === "mortgage";
  if (!url) return isMortgage ? renderOfferButton(payload.offer, 24, fontStack) : "";
  const offerCell = isMortgage ? renderOfferButtonCell(payload.offer, fontStack) : "";
  return `
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top: 24px;">
        <tr>
          <td align="center">
            <table border="0" cellspacing="0" cellpadding="0">
              <tr>
                ${offerCell ? `${offerCell.replace('<td align="center" class="sbx-offer-btn"', '<td align="center" class="sbx-offer-btn btn-col"')}<td class="btn-gap" width="12" style="font-size:0; line-height:0;">&nbsp;</td>` : ""}
                <td align="center" class="btn-col" style="background-color: #171717; border-radius: 0;">
                  <a href="${escAttr(url)}" target="_blank" style="font-size: 13px; font-family: ${fontStack}; font-weight: 600; color: #ffffff; text-decoration: none; padding: 12px 24px; display: inline-block; border-radius: 0;">
                    💬 Continuar pelo WhatsApp
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>`;
}
