/**
 * @fileoverview E-mails das solicitações enviadas à FlowCredi (um módulo por parceiro, como fandi-notifications.ts).
 * @path supabase/functions/financial-gateway/flowcredi-notifications.ts
 *
 * Produtos: "mortgage" (Financiamento Imobiliário), "home_equity" (Crédito com garantia de imóvel) e
 * "auto_equity" (Crédito com garantia de veículo, desde 21/12/2026: mesmo layout do home equity).
 * Um e-mail só, no "Enviar solicitação" (`flowcredi-lead-email.ts`): quem só simulou não recebe e-mail. Traz o protocolo, os
 * valores enviados e, quando houve simulação, os mesmos cards do site (um por banco: logo,
 * tabela e taxa, 1ª e última parcela; no Car Equity, uma parcela só e o box no centro). Imóveis traz o botão "Consultar oferta" (oferta da Superbid);
 * home equity não tem oferta. Logos via CID (anexos do bucket `logos`).
 * Os três mostram "Ver minhas simulações" e, com WhatsApp na rota e protocolo, "Continuar pelo WhatsApp" (`flowcredi-whatsapp.ts`).
 *
 * Histórico:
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
import { INSURANCE_NOTE, installmentPrefix } from "../_shared/installment-text.ts";
import { lotLine } from "../_shared/lot-text.ts";
import { EMAIL_BUTTONS_CSS, OFFER_BUTTON_CSS } from "./email-offer-button.ts";
import type { FlowConsultation, FlowConditionDetails } from "./flowcredi-service.ts";
import { isPosFixado, rateIndexSuffix } from "./flowcredi-rate.ts";
import { commonValue, flowWhatsappMessage, renderFlowButtons } from "./flowcredi-whatsapp.ts";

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
  const blue = "#2246A7";

  const nomeCliente = esc(payload.entity?.name?.trim() || "Cliente");
  const eventoTexto = esc(
    payload.event?.event_id
      ? `${payload.event.event_id} | ${payload.event.event_description || ""}`
      : payload.event?.event_description || "",
  );
  const loteTexto = esc(lotLine(payload.offer));
  // Entrada = a que a FlowCredi devolveu (imóvel − subsídio − financiado), quando é a mesma em
  // todas as condições do e-mail; se o subsídio muda por banco, o texto geral não mostra entrada.
  const entrada = commonValue(consults, "valorEntrada");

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

  /** Card de uma condição: logo do banco, taxa e parcelas. */
  const card = ({ c, d }: { c: Consultation; d: FlowConditionDetails }, i: number) => {
    const path = storagePathOf(d.logoUrl);
    let logo = "";
    if (path) {
      const cid = `logo-bank-${c.financial_institution_id ?? i}`;
      if (!attachments.some((a) => a.content_id === cid)) attachments.push({ content_id: cid, storage_path: path });
      logo = `<td valign="middle" style="padding-right:12px;"><img src="cid:${cid}" width="36" height="36" alt="${esc(d.banco)}" style="display:block; border:0; border-radius:10px;" /></td>`;
    }
    const nome = !isMortgage
      ? `<div style="font-size:13px; font-weight:600; color:${ink};">${isPos(d) ? "Pós-fixado" : "Pré-fixado"} · ${d.tabela === "SAC" ? "SAC" : "Price"}</div>`
      : path ? "" : `<div style="font-size:13px; font-weight:600; color:${ink};">${esc(d.banco)}</div>`;
    // 1ª e última parcela em todos os produtos: no Price o seguro varia e a parcela muda (item 27); o Car Equity usa o `autoCard`.
    // Imóveis na tabela Price: o rótulo é "Parcela" [22/12/2026].
    const parcelaLabel = isMortgage && d.tabela === "PRICE" ? "Parcela" : "1ª parcela";
    return `
      <td class="col" width="50%" valign="top" style="padding:${i % 2 === 0 ? "0 5px 10px 0" : "0 0 10px 5px"};">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:${surfaceAlt}; border:1px solid ${borderCard};">
          <tr><td style="padding:10px 16px 0;">
            <table border="0" cellspacing="0" cellpadding="0"><tr>
              ${logo}
              <td valign="middle">
                ${nome}
                <div style="font-size:12px; font-weight:500; color:#404040;">${
                  isMortgage ? `${esc(d.tabela)} · ${d.cet ? `CET ${PCT(d.cet)}` : PCT(d.taxaJurosAnual)} a.a.${esc(rateIndexSuffix(d))}*` : `${PCT(d.taxaJurosMensal)} a.m.${esc(rateIndexSuffix(d))}*`
                }</div>
              </td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:10px 16px 0;"><div style="height:1px; line-height:1px; font-size:0; background:${line};">&nbsp;</div></td></tr>
          <tr><td style="padding:10px 16px;">
            <table width="100%" border="0" cellspacing="0" cellpadding="0"><tr>
              <td width="50%" valign="top">
                <div style="font-size:10px; font-weight:500; text-transform:uppercase; letter-spacing:0.8px; color:${muted};">${parcelaLabel}</div>
                <div style="font-size:13px; font-weight:700; color:${blue}; margin-top:2px;">${BRL(d.primeiraParcela)}</div>
              </td>
              <td width="50%" valign="top">
                <div style="font-size:10px; font-weight:500; text-transform:uppercase; letter-spacing:0.8px; color:${muted};">Última parcela</div>
                <div style="font-size:13px; font-weight:500; color:${slate}; margin-top:2px;">${BRL(d.ultimaParcela)}</div>
              </td>
            </tr></table>
          </td></tr>
        </table>
      </td>`;
  };

  /** Car Equity: condição no centro do e-mail, com tudo centralizado e, no Price, uma parcela só (a maior). Com mais de uma, o nome do produto as diferencia. */
  const autoCard = ({ d }: { d: FlowConditionDetails }) => {
    const prefix = installmentPrefix(d.tabela, d.primeiraParcela, d.ultimaParcela);
    const amount = (v: number) => `<b style="font-size:16px; font-weight:700; color:${blue}; white-space:nowrap;">${BRL(v)}</b>`;
    const installment = prefix ? `${prefix} ${amount(d.primeiraParcela)}` : `${amount(d.primeiraParcela)} a ${amount(d.ultimaParcela)}`;
    return `
      <tr><td align="center" style="padding:0 0 10px 0;">
        <table width="280" border="0" cellspacing="0" cellpadding="0" style="background:${surfaceAlt}; border:1px solid ${borderCard};">
          <tr><td align="center" style="padding:14px 16px 0; text-align:center;">
            <div style="font-size:13px; font-weight:600; color:${ink};">${items.length > 1 ? esc(d.produto.replace(/\s*\((sac|price)\)\s*$/i, "")) : isPosFixado(d) ? "Pós-fixado" : "Pré-fixado"} · ${d.tabela === "SAC" ? "SAC" : "Price"}</div>
            <div style="font-size:12px; font-weight:500; color:#404040; margin-top:2px;">${PCT(d.taxaJurosMensal)} a.m.${esc(rateIndexSuffix(d))}*</div>
          </td></tr>
          <tr><td style="padding:10px 16px 0;"><div style="height:1px; line-height:1px; font-size:0; background:${line};">&nbsp;</div></td></tr>
          <tr><td align="center" style="padding:10px 16px 14px; text-align:center; font-size:13px; color:${slate};">${esc(d.prazo ?? values.prazo)}x ${installment}</td></tr>
        </table>
      </td></tr>`;
  };
  // A frase dos seguros só quando alguma parcela diz "de até"; com outra tabela junto, a frase diz que vale para o Price
  const upTo = isAuto ? items.filter((x) => installmentPrefix(x.d.tabela, x.d.primeiraParcela, x.d.ultimaParcela) === "de até").length : 0;
  const insuranceNote = upTo === 0 ? "" : upTo === items.length ? `${INSURANCE_NOTE} ` : `Na tabela Price, a${INSURANCE_NOTE.slice(1)} `;

  let gridRows = isAuto ? items.map(autoCard).join("") : "";
  for (let i = 0; !isAuto && i < items.length; i += 2) {
    const pair = items.slice(i, i + 2).map((x, j) => card(x, i + j)).join("");
    gridRows += `<tr>${pair}${items.length - i === 1 ? `<td class="col" width="50%" style="padding:0 0 10px 5px;"></td>` : ""}</tr>`;
  }

  const tabelas = [...new Set(items.map((x) => x.d.tabela))].join(" e ");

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
  @media only screen and (max-width:480px) { td.col { display:block !important; width:100% !important; padding:0 0 10px 0 !important; } }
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
      <tr><td style="padding:36px 32px;">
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

        <p style="font-size:13px; color:${slate}; margin:0 0 10px 0;">
          ${isMortgage
            ? `${entrada !== null ? `<b style="color:${ink};">${BRL(entrada)}</b> de entrada + ` : ""}<b style="color:${ink};">${BRL(values.valorFinanciado)}</b> financiados em <b style="color:${ink};">${values.prazo} meses</b>`
            : `<b style="color:${ink};">${BRL(values.valorFinanciado)}</b> de crédito em <b style="color:${ink};">${values.prazo} meses</b>`}${tabelas ? `, tabela ${esc(tabelas)}` : ""}.
        </p>

        <table width="100%" border="0" cellspacing="0" cellpadding="0">${gridRows}</table>

        ${htmlBotoes}
        ${htmlParceria}

        <p style="margin-top:24px; font-size:12px; color:${muted}; line-height:1.6; text-align:left;">
          ${items.length === 0
            ? `* Valores informados na solicitação, sujeitos à análise de crédito e do ${bem}. O envio não é garantia de aprovação.`
            : isAuto
            ? `* Taxas e valores de referência na data da simulação, sujeitos à análise de crédito e do veículo. Não são garantia de aprovação. ${insuranceNote}A taxa, o valor e o prazo finais dependem da análise e da política de cada banco.`
            : `* Taxas e valores de referência na data da simulação, sujeitos à análise de crédito e do imóvel pelo banco. Não são garantia de aprovação. A 1ª parcela é a maior do contrato e já inclui seguros (MIP e DFI) e tarifa; no SAC, as parcelas diminuem mês a mês. Mostramos as condições de cada banco. As taxas podem mudar na análise do banco. ${isMortgage ? `${items.some((x) => x.d.cet) ? "O CET reúne juros, seguros e tarifa e não inclui a correção por índice (TR, IPCA), quando houver. " : ""}ITBI, registro e avaliação do imóvel não estão incluídos.` : "No pós-fixado, as parcelas são corrigidas pelo IPCA, que não está incluído na simulação. Registro e avaliação do imóvel não estão incluídos."}`}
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
