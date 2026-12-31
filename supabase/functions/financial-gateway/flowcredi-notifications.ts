/**
 * @fileoverview E-mails das solicitações enviadas à FlowCredi (um módulo por parceiro, como fandi-notifications.ts).
 * @path supabase/functions/financial-gateway/flowcredi-notifications.ts
 *
 * Produtos: "mortgage" (Financiamento Imobiliário), "home_equity" (Crédito com garantia de imóvel) e
 * "auto_equity" (Crédito com garantia de veículo, desde 21/12/2026: mesmo layout do home equity).
 * Um e-mail só, no "Enviar solicitação" (`flowcredi-lead-email.ts`): quem só simulou não recebe e-mail. Traz o protocolo, os
 * valores enviados e, quando houve simulação, uma caixa por condição, igual à do site (`email-offer-box.ts`): parcelas,
 * entrada (imóveis), valor e CET. Duas por linha; no Car Equity, uma embaixo da outra, no centro. Imóveis traz o botão "Consultar oferta" (oferta da Superbid);
 * home equity não tem oferta. Logos via CID (anexos do bucket `logos`).
 * Os três mostram "Ver minhas simulações" e, com WhatsApp na rota e protocolo, "Continuar pelo WhatsApp" (`flowcredi-whatsapp.ts`).
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 30/12/2026: caixa única das ofertas, com entrada, valor e CET, e uma parcela só quando são iguais; a frase com os
 *   valores só aparece quando não há caixa; Home e Car Equity com o CET no lugar da taxa de juros (v204).
 * - 28/12/2026: Car Equity com o box e os textos no centro, uma parcela só e a frase dos seguros no aviso (v172).
 * - 28/12/2026: linha "Lote" com o número do lote e o da oferta (v171).
 * - 28/12/2026: aviso do Car Equity com taxa, valor e prazo finais, igual ao da tela (v167).
 * - 28/12/2026: sai só no envio da solicitação, com o protocolo; antes saía a cada simulação (v165).
 * - 28/12/2026: botão "Ver minhas simulações" nos três (v161).
 * - 27/12/2026: botão "Continuar pelo WhatsApp" quando a rota tem o contato, como no e-mail da Fandi (v150).
 * - 27/12/2026: imóveis com o CET no lugar da taxa de juros (sem o CET, continua a taxa).
 * - 27/12/2026: índice do pós-fixado (IPCA, TR…) vem da FlowCredi, também em imóveis; antes era "+ IPCA" pelo nome.
 * - 25/12/2026: descrição do arquivo no padrão (`@fileoverview`) (v112). Nada muda no funcionamento.
 */

import { Consultation, SimulationPayload, EmailTemplateResult } from "../_shared/types.ts";
import { isFixedInstallment } from "../_shared/installment-text.ts";
import { lotLine } from "../_shared/lot-text.ts";
import { OFFER_BOX_CSS, renderOfferBox } from "./email-offer-box.ts";
import { EMAIL_BUTTONS_CSS, OFFER_BUTTON_CSS } from "./email-offer-button.ts";
import type { FlowConsultation, FlowConditionDetails } from "./flowcredi-service.ts";
import { isPosFixado, rateIndexSuffix } from "./flowcredi-rate.ts";
import { flowWhatsappMessage, renderFlowButtons } from "./flowcredi-whatsapp.ts";

/** Valor em reais ("R$ 1.234,56"). */
const BRL = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** Percentual em português ("1,29%"). */
const PCT = (v: number) => `${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
/** Texto seguro dentro do HTML do e-mail. */
const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * URL pública do Storage → caminho "bucket/arquivo" usado nos anexos (CID), trocando a
 * logo 400x400 pela versão de e-mail ({banco}_email_96.png: 96x96, com respiro).
 */
function storagePathOf(url?: string | null): string | null {
  const m = String(url ?? "").match(/\/storage\/v1\/object\/public\/(.+)$/);
  return m ? decodeURIComponent(m[1]).replace(/_400_400\.png$/i, "_email_96.png") : null;
}

/** Produtos da FlowCredi com e-mail de simulação. */
export type FlowEmailProduct = "mortgage" | "home_equity" | "auto_equity";

/**
 * Monta o e-mail da solicitação enviada (HTML e logos anexadas) de um dos três produtos.
 * @param consults condições exibidas na simulação (uma por banco, `is_selected`); vazio = sem os cards
 * @param payload payload hidratado (entity, offer, event, page_configs)
 * @param values o que foi enviado (protocolo, valor do bem, financiado, prazo)
 */
export function generateUserEmailNotificationHtml(
  product: FlowEmailProduct,
  consults: Consultation[],
  payload: SimulationPayload,
  values: { valorImovel: number; valorFinanciado: number; prazo: number; protocolo?: string | null; imovelTexto?: string },
): EmailTemplateResult {
  const isMortgage = product === "mortgage";
  const isAuto = product === "auto_equity";
  const bem = isAuto ? "veículo" : "imóvel"; // bem em garantia (ou o imóvel financiado)
  const fontStack = "'Inter', Arial, sans-serif";
  const ink = "#171717";
  const slate = "#525252";
  const muted = "#737373";
  const line = "#e5e5e5";
  const borderCard = "#d4d4d4";
  const surface = "#f5f5f5";
  const surfaceAlt = "#fafafa";

  const nomeCliente = esc(payload.entity?.name?.trim() || "Cliente");
  const eventoTexto = esc(
    payload.event?.event_id
      ? `${payload.event.event_id} | ${payload.event.event_description || ""}`
      : payload.event?.event_description || "",
  );
  const loteTexto = esc(lotLine(payload.offer));

  const attachments: EmailTemplateResult["attachments"] = [{ content_id: "logo-wallet", storage_path: "logos/wallet-sbx-header-email.png" }];

  // Cards: mesma ordem do site (menor 1ª parcela primeiro)
  // Pós-fixado (taxa + índice): regime da FlowCredi; sem ele, pelo nome do produto (flowcredi-rate.ts)
  const isPos = (d: FlowConditionDetails) => isPosFixado(d);
  // Imóveis: menor 1ª parcela primeiro. Car Equity: da menor taxa para a maior, como na tela. Home equity: Price em cima, SAC embaixo; pré à esquerda, pós à direita.
  const items = consults
    .map((c: FlowConsultation) => ({ c, d: c.details }))
    .filter((x): x is { c: FlowConsultation; d: FlowConditionDetails } => !!x.d)
    .sort((a, b) =>
      isAuto
        ? a.d.taxaJurosMensal - b.d.taxaJurosMensal
        : isMortgage
        ? a.d.primeiraParcela - b.d.primeiraParcela
        : (a.d.tabela === "PRICE" ? 0 : 1) - (b.d.tabela === "PRICE" ? 0 : 1) || Number(isPos(a.d)) - Number(isPos(b.d)),
    );

  /** "SAC" ou "Price", como o cliente lê. */
  const tableOf = (d: FlowConditionDetails) => (d.tabela === "SAC" ? "SAC" : "Price");
  /** "Pré-fixado · Price". */
  const kindOf = (d: FlowConditionDetails) => `${isPos(d) ? "Pós-fixado" : "Pré-fixado"} · ${tableOf(d)}`;

  /** Título da caixa de imóveis: logo do banco (anexada ao e-mail), ou o nome dele, e a tabela. */
  const bankTitle = (c: Consultation, d: FlowConditionDetails, i: number) => {
    const path = storagePathOf(d.logoUrl);
    if (!path) return `${esc(d.banco)} · ${tableOf(d)}`;
    const cid = `logo-bank-${c.financial_institution_id ?? i}`;
    if (!attachments.some((a) => a.content_id === cid)) attachments.push({ content_id: cid, storage_path: path });
    return `<img src="cid:${cid}" width="36" height="36" alt="${esc(d.banco)}" style="border:0; border-radius:10px; vertical-align:middle;" /> <span style="vertical-align:middle; margin-left:6px;">${tableOf(d)}</span>`;
  };

  /**
   * Caixa de uma condição. Imóveis: entrada e financiado que a FlowCredi devolveu para o banco. Home e Car Equity: o valor
   * que o cliente pediu. Sem a tabela mês a mês no e-mail, as parcelas são iguais quando a 1ª e a última são.
   */
  const boxOf = (d: FlowConditionDetails, title: string, small: boolean) =>
    renderOfferBox({
      title,
      tallTitle: isMortgage,
      small,
      installments: Number(d.prazo ?? values.prazo),
      first: d.primeiraParcela,
      last: d.ultimaParcela,
      fixed: isFixedInstallment(d.primeiraParcela, d.ultimaParcela),
      downPayment: isMortgage ? d.valorEntrada : null,
      amount: isMortgage ? d.valorFinanciado ?? values.valorFinanciado : values.valorFinanciado,
      amountLabel: isMortgage ? "Valor Financiado" : "Valor Solicitado",
      costLabel: d.cet ? "CET" : "Taxa de juros",
      cost: d.cet ? `${PCT(d.cet)} a.a.` : isMortgage ? `${PCT(d.taxaJurosAnual)} a.a.` : `${PCT(d.taxaJurosMensal)} a.m.`,
      costIndex: esc(rateIndexSuffix(d)),
    });

  /** Imóveis e Home Equity: meia largura, duas por linha no computador e uma por linha no celular. */
  const card = ({ c, d }: { c: Consultation; d: FlowConditionDetails }, i: number) =>
    `<td class="col" width="50%" valign="top" style="padding:${i % 2 === 0 ? "0 5px 10px 0" : "0 0 10px 5px"};">${boxOf(d, isMortgage ? bankTitle(c, d, i) : kindOf(d), true)}</td>`;

  /** Car Equity: no centro do e-mail, uma embaixo da outra. Com mais de uma, o nome do produto as diferencia. */
  const autoCard = ({ d }: { d: FlowConditionDetails }) => {
    const title = items.length > 1 ? `${esc(d.produto.replace(/\s*\((sac|price)\)\s*$/i, ""))} · ${tableOf(d)}` : kindOf(d);
    return `<tr><td align="center" style="padding:0 0 10px 0;">${boxOf(d, title, false)}</td></tr>`;
  };

  // O "*" fala do CET só quando as caixas mostram o CET (simulação antiga: taxa de juros)
  const allCet = items.every((x) => x.d.cet);
  const someCet = items.some((x) => x.d.cet);
  const costs = allCet ? "CET" : "Taxas";
  const costsMayChange = allCet ? "O CET pode mudar" : "As taxas podem mudar";

  let gridRows = isAuto ? items.map(autoCard).join("") : "";
  for (let i = 0; !isAuto && i < items.length; i += 2) {
    const pair = items.slice(i, i + 2).map((x, j) => card(x, i + j)).join("");
    gridRows += `<tr>${pair}${items.length - i === 1 ? `<td class="col" width="50%" style="padding:0 0 10px 5px;"></td>` : ""}</tr>`;
  }

  const htmlBotoes = renderFlowButtons(product, payload, flowWhatsappMessage(product, consults, payload, values), fontStack);

  const partner = payload.page_configs?.offer_panel?.partner;
  const htmlParceria = partner?.name
    ? `
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top:24px;"><tr><td align="center">
        <div style="max-width:400px; margin:0 auto; padding:10px 12px; border:1px solid ${borderCard}; font-size:11px; color:${muted}; background:${surfaceAlt}; text-align:center;">
          ${esc(partner.label || "Parceria com:")} <span style="font-weight:600; color:${ink};">${esc(partner.name)}</span>
        </div>
      </td></tr></table>`
    : "";

  /** Rodapé da página do produto, com os links configurados no backoffice. */
  const renderFooter = (): string => {
    const config = payload.page_configs?.footer;
    if (!config?.template_text) return "";
    const links = config.links || [];
    return config.template_text
      .split(/\{([^}]+)\}/g)
      .map((part: string) => {
        const link = links.find((l: { text: string; url: string }) => l.text === part);
        return link ? `<a href="${link.url}" style="text-decoration:underline; color:${muted}; font-weight:500;">${part}</a>` : part;
      })
      .join("");
  };

  const html = `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  ${OFFER_BUTTON_CSS}
  ${EMAIL_BUTTONS_CSS}
  ${OFFER_BOX_CSS}
  @media only screen and (max-width:620px) { td.col { display:block !important; width:100% !important; padding:0 0 10px 0 !important; } }
</style>
</head>
<body style="margin:0; padding:0; background-color:${surface}; font-family:${fontStack};">
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:${surface}; padding:20px 10px;">
  <tr><td align="center">
    <table width="100%" style="width:100%; max-width:640px; background-color:#ffffff; border:1px solid ${line}; border-radius:0;">
      <!-- Cabeçalho = uma imagem só (fundo branco + logo, PNG 960x114 ~2 KB, exibida em 640x76 com altura reservada).
           Leitores de e-mail não alteram imagens, então o cabeçalho continua branco no modo escuro do Gmail.
           O alt estilizado aparece no lugar do ícone enquanto a imagem carrega ou se for bloqueada. -->
      <tr><td align="left" bgcolor="#ffffff" style="padding: 0; background-color: #ffffff; border-bottom: 1px solid ${line};">
        <img src="cid:logo-wallet" alt="Wallet SBX" width="640" height="76" style="display: block; border: 0; width: 100%; max-width: 640px; height: auto; font-family: Arial, Helvetica, sans-serif; font-size: 20px; font-weight: 700; line-height: 76px; color: #1d1d1b;" />
      </td></tr>
      <tr><td class="offer-page" style="padding:36px 32px;">
        <h3 style="font-size:16px; font-weight:700; color:${ink}; text-transform:uppercase; letter-spacing:-0.3px; margin:0 0 8px 0;">${isMortgage ? "Solicitação de financiamento imobiliário enviada" : `Solicitação de crédito com garantia de ${bem} enviada`}</h3>
        <p style="font-size:13px; line-height:1.6; margin:0 0 20px 0; color:${slate};">
          Olá <b style="color:${ink}; font-weight:600;">${nomeCliente}</b>,<br>
          Sua solicitação foi enviada para a FlowCredi.<br>
          <span style="color:${ink}; font-weight:600;">Um especialista vai falar com você pelo e-mail ou pelo celular.</span>
        </p>

        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:${surfaceAlt}; border:1px solid ${line}; margin-bottom:20px;">
          <tr><td style="padding:16px 20px;">
            ${values.protocolo ? `<div style="font-size:13px; color:${slate}; margin-bottom:4px;"><b style="color:${ink}; font-weight:600;">Protocolo:</b> <span style="color:${ink}; word-break:break-all;">${esc(values.protocolo)}</span></div>` : ""}
            ${isMortgage && eventoTexto ? `<div style="font-size:13px; color:${slate}; margin-bottom:4px;"><b style="color:${ink}; font-weight:600;">Evento:</b> ${eventoTexto}</div>` : ""}
            ${isMortgage ? `<div style="font-size:13px; color:${slate}; margin-bottom:4px;"><b style="color:${ink}; font-weight:600;">Lote:</b> ${loteTexto}</div>` : ""}
            ${!isMortgage && values.imovelTexto ? `<div style="font-size:13px; color:${slate}; margin-bottom:4px;"><b style="color:${ink}; font-weight:600;">${isAuto ? "Veículo" : "Imóvel"}:</b> ${esc(values.imovelTexto)}</div>` : ""}
            <div style="font-size:13px; color:${slate};"><b style="color:${ink}; font-weight:600;">Valor do ${bem}:</b> <b style="color:${ink};">${BRL(values.valorImovel)}</b></div>
          </td></tr>
        </table>

        ${items.length > 0
            ? `<table width="100%" border="0" cellspacing="0" cellpadding="0">${gridRows}</table>`
            : `<p style="font-size:13px; color:${slate}; margin:0 0 10px 0;"><b style="color:${ink};">${BRL(values.valorFinanciado)}</b> ${isMortgage ? "financiados" : "de crédito"} em <b style="color:${ink};">${values.prazo} meses</b>.</p>`}

        ${htmlBotoes}
        ${htmlParceria}

        <p style="margin-top:24px; font-size:12px; color:${muted}; line-height:1.6; text-align:left;">
          ${items.length === 0
            ? `* Valores informados na solicitação, sujeitos à análise de crédito e do ${bem}. O envio não é garantia de aprovação.`
            : isAuto
            ? `* ${costs} e valores de referência na data da simulação, sujeitos à análise de crédito e do veículo. Não são garantia de aprovação. As parcelas já incluem seguros e tarifa. ${someCet ? "O CET reúne juros, seguros e tarifa. " : ""}${allCet ? "O CET" : "A taxa"}, o valor e o prazo finais dependem da análise e da política de cada banco.`
            : isMortgage
            ? `* ${costs} e valores de referência na data da simulação, sujeitos à análise de crédito e do imóvel pelo banco. Não são garantia de aprovação. As parcelas já incluem seguros (MIP e DFI) e tarifa; no SAC, as parcelas diminuem mês a mês. Mostramos as condições de cada banco. ${costsMayChange} na análise do banco. ${someCet ? "O CET reúne juros, seguros e tarifa e não inclui a correção por índice (TR, IPCA), quando houver. " : ""}ITBI, registro e avaliação do imóvel não estão incluídos.`
            : `* ${costs} e valores de referência na data da simulação, sujeitos à análise de crédito e do imóvel pelo banco. Não são garantia de aprovação. As parcelas já incluem seguros (MIP e DFI) e tarifa. No SAC, as parcelas diminuem mês a mês. ${someCet ? "O CET reúne juros, seguros e tarifa e não inclui a correção por índice (IPCA), quando houver. " : ""}${costsMayChange} na análise do banco. No pós-fixado, as parcelas são corrigidas pelo IPCA, que não está incluído na simulação. Registro e avaliação do imóvel não estão incluídos.`}
        </p>
      </td></tr>
      <tr><td style="background-color:${surfaceAlt}; padding:20px 32px; border-top:1px solid ${line}; text-align:center;">
        <p style="margin:0; font-size:11px; color:${muted}; line-height:1.6;">${renderFooter()}</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`.trim();

  return { html, attachments };
}
