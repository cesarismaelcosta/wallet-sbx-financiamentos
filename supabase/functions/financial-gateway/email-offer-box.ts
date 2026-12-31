/**
 * @fileoverview Caixa da oferta nos e-mails de veículos, imóveis, Home e Car Equity
 * @path supabase/functions/financial-gateway/email-offer-box.ts
 *
 * O mesmo desenho do site (`OfferValues.tsx`): título, parcela, linha e, embaixo, entrada (quando há), valor e custo (CET).
 * No celular, "R$ valor em" aparece acima da parcela e a coluna do valor some. Quem abre num leitor que ignora o CSS do
 * `<style>` vê o desenho do computador: o valor fica na coluna, nunca nos dois lugares nem em nenhum.
 * Alturas fixas: caixas lado a lado ficam iguais, com parcelas iguais ou diferentes.
 *
 * Uso: `OFFER_BOX_CSS` dentro do `<style>` do e-mail, `class="offer-page"` na célula do conteúdo e `renderOfferBox(...)`.
 * Conferido em `src/test/caixa-de-oferta.test.tsx`.
 *
 * Histórico:
 * - 30/12/2026: criação (v204).
 */

/** Regras do celular. Até 359 px (celular bem pequeno), margens e letras menores, para nada passar da largura. */
export const OFFER_BOX_CSS =
  "@media only screen and (max-width:620px) { div.offer-above { display:block !important; } td.offer-amount { display:none !important; } } " +
  "@media only screen and (max-width:359px) { td.offer-page { padding:36px 14px !important; } div.offer-box { padding-left:4px !important; padding-right:4px !important; } span.offer-large { font-size:22px !important; } }";

/** Dados de uma caixa. Os textos entram no HTML como vieram: quem chama escapa o que é de fora. */
export interface OfferBox {
  /** Título, em HTML pronto (texto escapado ou logo do banco). */
  title: string;
  /** Título com logo: linha mais alta. */
  tallTitle?: boolean;
  installments: number;
  first: number;
  last: number | null;
  /** Todas as parcelas iguais (`isFixedInstallment`, ou parceiro que só devolve parcela fixa). */
  fixed: boolean;
  downPayment?: number | null;
  amount: number;
  amountLabel: string;
  costLabel: string;
  cost: string;
  /** Índice do pós-fixado (" + TR"). Com entrada, vai no rótulo, porque as três colunas são mais estreitas. */
  costIndex?: string;
  /** Caixa de meia largura (duas por linha no computador). */
  small?: boolean;
}

/** Valor em reais ("R$ 1.234,56"). */
const BRL = (value: number) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const INK = "#171717";
const MUTED = "#737373";
const LINE = "#e5e5e5";
const BORDER = "#d4d4d4";

/** HTML de uma caixa. */
export function renderOfferBox(box: OfferBox): string {
  const { small = false, tallTitle = false, fixed, costIndex = "" } = box;
  const hasDownPayment = !!box.downPayment && box.downPayment > 0;
  const installmentSize = small ? (fixed ? 20 : 15) : fixed ? 26 : 17;
  const titleHeight = tallTitle ? 36 : 16;
  const index = costIndex && !hasDownPayment ? `<span style="font-size:10px; font-weight:500; color:${MUTED};">${costIndex}</span>` : "";

  /** Valor de uma parcela. */
  const installment = (value: number) =>
    `<span${!small && fixed ? ' class="offer-large"' : ""} style="color:${INK}; font-size:${installmentSize}px; font-weight:700; letter-spacing:-0.5px;">${BRL(value)}</span>`;
  /** Uma coluna embaixo da linha. */
  const column = (label: string, value: string, { last = false, className = "" } = {}) =>
    `<td align="center"${className ? ` class="${className}"` : ""}${hasDownPayment ? "" : ' width="50%"'} style="white-space:nowrap; padding:0 ${hasDownPayment ? 2 : 4}px;${last ? "" : ` border-right:1px solid ${LINE};`}">
            <div style="color:${MUTED}; font-size:${small ? 10 : 11}px; line-height:14px; height:14px; margin-bottom:4px; font-weight:500;">${label}</div>
            <div style="color:${INK}; font-size:${hasDownPayment && small ? 11 : 13}px; line-height:16px; height:16px; font-weight:600;">${value}</div>
          </td>`;

  const installments = fixed
    ? `${installment(box.first)} <span style="font-size:${small ? 12 : 13}px; color:${MUTED};">/mês*</span>`
    : `${installment(box.first)}${box.last != null ? ` <span style="font-size:13px; color:${MUTED};">a</span> ${installment(box.last)}` : ""}<span style="font-size:12px; color:${MUTED};">*</span>`;

  return `
      <div class="offer-box" style="background:#ffffff; border:1px solid ${BORDER}; padding:${small ? `14px ${hasDownPayment ? 4 : 8}px` : "24px 12px"}; max-width:400px; margin:0 auto; text-align:center;">
        <div style="font-size:11px; line-height:${titleHeight}px; height:${titleHeight}px; color:${MUTED}; font-weight:600; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:8px; white-space:nowrap;">${box.title}</div>
        <div class="offer-above" style="display:none; mso-hide:all; font-size:13px; line-height:20px; color:${MUTED}; white-space:nowrap;"><b style="color:${INK};">${BRL(box.amount)}</b> em</div>
        <div style="height:32px; line-height:32px; margin-bottom:${small ? 10 : 18}px; white-space:nowrap;"><span style="color:${MUTED}; font-size:${small ? 13 : 15}px; font-weight:500;">${box.installments}x</span> ${installments}</div>
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-top:1px solid ${LINE}; padding-top:${small ? 10 : 16}px;"><tr>
          ${hasDownPayment ? column("Entrada", BRL(Number(box.downPayment))) : ""}
          ${column(box.amountLabel, BRL(box.amount), { className: "offer-amount" })}
          ${column(`${box.costLabel}${hasDownPayment ? costIndex : ""}`, `${box.cost}${index}`, { last: true })}
        </tr></table>
      </div>`;
}
