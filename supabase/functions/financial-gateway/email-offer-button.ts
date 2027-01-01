/**
 * @fileoverview Botões dos e-mails de simulação: "Consultar oferta", "Ver minhas simulações" e "Continuar pelo WhatsApp".
 * @path supabase/functions/financial-gateway/email-offer-button.ts
 *
 * "Consultar oferta" (imóveis, veículos e cartão) leva o cliente à página da oferta no site da Superbid. Branco com borda preta;
 * com o mouse por cima fica preto (Gmail web e Apple Mail — nos demais clientes o
 * botão fica sempre branco). A seta "→" é texto: acompanha a cor do botão.
 *
 * "Ver minhas simulações" (os cinco e-mails) tem o mesmo desenho e abre Minhas simulações no produto do e-mail
 * (`/produtos/simulacoes?flow=<nome>`). A página exige login e volta para o mesmo produto. O endereço não leva nada do
 * cliente nem da simulação. Base: `FRONTEND_URL`; sem ela, o botão não aparece.
 *
 * Uso: inclua `OFFER_BUTTON_CSS` e `EMAIL_BUTTONS_CSS` dentro de um <style> no <head> do e-mail e `renderEmailButtons(...)`
 * onde os botões devem aparecer. `renderOfferButton` e `renderOfferButtonCell`, só com o da oferta, e `whatsappButtonCell` são do
 * partner-notifications.ts (sem uso hoje).
 *
 * Histórico:
 * - 01/01/2027: utm_source passa a ser a rota da página em que o cliente estava (botão do e-mail grava email, antes wallet).
 * - 28/12/2026: botões todos da mesma largura (`BUTTON_WIDTH`), a do maior; um embaixo do outro em telas de até 560 px (v171).
 * - 28/12/2026: "Ver minhas simulações" e a montagem dos botões num lugar só (`renderEmailButtons`); no celular, os botões
 *   ocupam a largura toda (v161).
 * - 25/12/2026: @fileoverview no cabeçalho (v114). Nada muda no funcionamento.
 */

/** Campos da oferta usados no link (payload.offer). */
type OfferLink = { offer_id?: string | number | null; offer_description?: string | null } | null | undefined;

/** Mesmo formato de URL usado pelo front (getSuperbidUrl). */
export function superbidOfferUrl(offer: OfferLink): string | null {
  if (!offer?.offer_id) return null;
  const slug = String(offer.offer_description || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `https://www.superbid.net/oferta/${slug}-${encodeURIComponent(String(offer.offer_id))}`;
}

export const OFFER_BUTTON_CSS =
  "td.sbx-offer-btn:hover{background:#171717 !important;} td.sbx-offer-btn:hover a{color:#ffffff !important;}";

/** Largura dos botões, em px: a que o maior texto ("Continuar pelo WhatsApp") precisa. Todos usam a mesma. */
const BUTTON_WIDTH = 230;

/** Botões um embaixo do outro no celular, na largura toda (vai no `<style>` do e-mail). Até 560 px: abaixo disso dois não cabem lado a lado. */
export const EMAIL_BUTTONS_CSS =
  "@media only screen and (max-width:560px) { td.btn-col { display:block !important; width:auto !important; } td.btn-gap { display:block !important; height:10px !important; } table.btn-row { width:100% !important; } }";

/** Nome do produto no `flow` de Minhas simulações. Os mesmos do site (`SIMULATION_FLOWS`, simulation-rules.ts): mudou lá, muda aqui. */
export type EmailFlow = "Cartão" | "Veículos" | "Imóveis" | "Home Equity" | "Car Equity";

/** Texto seguro dentro de um atributo HTML. */
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Minhas simulações no produto, com as UTMs do e-mail. Sem `FRONTEND_URL`, ou com valor que não é endereço http(s) → `null`. */
export function simulationsPageUrl(flow: EmailFlow): string | null {
  const base = (Deno.env.get("FRONTEND_URL") || "").trim();
  if (!/^https?:\/\/[^/]/i.test(base) || !URL.canParse(base)) return null;
  const url = new URL("/produtos/simulacoes", base);
  url.search = new URLSearchParams({
    flow,
    utm_source: "email",
    utm_medium: "email",
    utm_campaign: "wallet_minhas_simulacoes",
  }).toString();
  return url.toString();
}

/** Célula do "Ver minhas simulações", igual à do "Consultar oferta"; sem endereço, vazia. */
function simulationsButtonCell(flow: EmailFlow, fontStack: string): string {
  const url = simulationsPageUrl(flow);
  if (!url) return "";
  return `
    <td align="center" width="${BUTTON_WIDTH}" class="sbx-offer-btn" bgcolor="#ffffff" style="width:${BUTTON_WIDTH}px; background:#ffffff; border:1px solid #171717; border-radius:0;">
      <a href="${escAttr(url)}" target="_blank" style="font-size:13px; font-family:${fontStack}; font-weight:600; color:#171717; text-decoration:none; padding:12px 0; line-height:18px; display:block; white-space:nowrap; border-radius:0;">
        Ver minhas simulações&nbsp;&rarr;
      </a>
    </td>`;
}

/** Célula do "Continuar pelo WhatsApp" (preto); sem endereço, vazia. */
export function whatsappButtonCell(url: string | null | undefined, fontStack: string): string {
  if (!url) return "";
  return `
    <td align="center" width="${BUTTON_WIDTH}" class="btn-col" style="width: ${BUTTON_WIDTH}px; background-color: #171717; border: 1px solid #171717; border-radius: 0;">
      <a href="${escAttr(url)}" target="_blank" style="font-size: 13px; font-family: ${fontStack}; font-weight: 600; color: #ffffff; text-decoration: none; padding: 12px 0; line-height: 18px; display: block; white-space: nowrap; border-radius: 0;">
        💬 Continuar pelo WhatsApp
      </a>
    </td>`;
}

/** Uma linha de botões centralizada, com 12 px entre eles (no celular, um embaixo do outro). */
function buttonRow(cells: string[], marginTop: number): string {
  const stacked = cells.map((cell) => cell.replace('class="sbx-offer-btn"', 'class="sbx-offer-btn btn-col"'));
  return `
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top: ${marginTop}px;">
      <tr><td align="center">
        <table class="btn-row" border="0" cellspacing="0" cellpadding="0"><tr>${stacked.join('<td class="btn-gap" width="12" style="font-size:0; line-height:0;">&nbsp;</td>')}</tr></table>
      </td></tr>
    </table>`;
}

/**
 * Botões de um e-mail de simulação. Até dois ficam lado a lado: oferta, simulações, WhatsApp. Com os três não cabem na largura do
 * e-mail: oferta e WhatsApp em cima, "Ver minhas simulações" embaixo.
 * @param buttons `offer`: só nos produtos com lote; `flow`: produto que abre em Minhas simulações; `whatsappUrl`: com contato na rota
 */
export function renderEmailButtons(
  buttons: { offer?: OfferLink; flow: EmailFlow; whatsappUrl?: string | null },
  fontStack = "'Inter', Arial, sans-serif",
): string {
  const offer = renderOfferButtonCell(buttons.offer, fontStack);
  const simulations = simulationsButtonCell(buttons.flow, fontStack);
  const whatsapp = whatsappButtonCell(buttons.whatsappUrl, fontStack);
  if (offer && simulations && whatsapp) return buttonRow([offer, whatsapp], 24) + buttonRow([simulations], 12);
  const cells = [offer, simulations, whatsapp].filter(Boolean);
  return cells.length > 0 ? buttonRow(cells, 24) : "";
}

/** Célula do botão (para usar dentro de uma <tr>, sozinha ou ao lado de outro botão). */
export function renderOfferButtonCell(offer: OfferLink, fontStack = "'Inter', Arial, sans-serif"): string {
  const url = superbidOfferUrl(offer);
  if (!url) return "";
  return `
    <td align="center" width="${BUTTON_WIDTH}" class="sbx-offer-btn" bgcolor="#ffffff" style="width:${BUTTON_WIDTH}px; background:#ffffff; border:1px solid #171717; border-radius:0;">
      <a href="${url}" target="_blank" style="font-size:13px; font-family:${fontStack}; font-weight:600; color:#171717; text-decoration:none; padding:12px 0; line-height:18px; display:block; white-space:nowrap; border-radius:0;">
        Consultar oferta&nbsp;&rarr;
      </a>
    </td>`;
}

/** Botão centralizado, em bloco próprio. */
export function renderOfferButton(offer: OfferLink, marginTop = 24, fontStack?: string): string {
  const cell = renderOfferButtonCell(offer, fontStack);
  if (!cell) return "";
  return `
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top:${marginTop}px;">
      <tr><td align="center">
        <table border="0" cellspacing="0" cellpadding="0"><tr>${cell}</tr></table>
      </td></tr>
    </table>`;
}
