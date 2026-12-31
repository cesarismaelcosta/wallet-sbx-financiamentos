/**
 * @fileoverview OfertaEncontrada — bloco de valores do financiamento pré-aprovado (tela Simulações)
 * @path src/features/financial-hub/components/shared/simulations/OfertaEncontrada.tsx
 *
 * Reproduz, centralizado, o box "OFERTA ENCONTRADA" do passo de ofertas / e-mail de pré-aprovado:
 * título, parcela em destaque (Nx R$ Y /mês*), divisória e, embaixo, Valor financiado e Taxa de juros.
 * Imóveis (SAC) mostra a última parcela entre o destaque e a divisória. O logo do banco fica discreto no
 * canto superior direito. Usado como `extra` do `SimulationCard` (veículos e imóveis), no vertical e no
 * horizontal. Não aparece na expirada; na encerrada, só enquanto a simulação está na validade
 * (o card base esconde o `extra` nos outros casos). Os passos de resultado usam o `OfferValues`.
 *
 * Histórico:
 * - 30/12/2026: comentário acima (os passos de resultado têm caixa própria). Nada muda no funcionamento (v204).
 * - 29/12/2026: comentário do rótulo da taxa (veículos usa "CET"). Nada muda no funcionamento (v200).
 * - 27/12/2026: comentário acima atualizado (lote encerrado com a simulação na validade mostra os valores).
 * - 27/12/2026: rótulo do valor da esquerda configurável e sufixo opcional, para as parcelas do cartão ("Total pago", sem "/mês").
 * - 27/12/2026: "Ver detalhes" saiu daqui e virou o `SavedDetailLink`, usado também nos cards de crédito.
 * - 26/12/2026: SAC mostra a faixa "336x 1ª a última" (Nx e "a" na fonte do valor; rótulos 1ª/última parcela discretos acima de cada valor).
 * - 26/12/2026: valor da parcela em destaque em azul (como as parcelas do cartão).
 * - 26/12/2026: criação (padrão do box do e-mail/passo de ofertas, centralizado).
 * - 27/12/2026: opção `large` (fontes maiores, só no passo da simulação do cartão).
 */

import type { ReactNode } from "react";
import { BRL, formatPercent } from "@/features/financial-hub/components/shared/formatters";

/** Parcela em destaque, valor financiado e taxa da simulação. */
export function OfertaEncontrada({
  installments,
  installmentValue,
  installmentSuffix = "mês",
  financed,
  financedLabel = "Valor financiado",
  rate,
  rateLabel,
  rateText,
  lastInstallment,
  bankLogoUrl,
  bankName,
  large = false,
}: {
  installments: number;
  installmentValue: number;
  /** Sufixo do destaque: "mês" (price/veículos) ou "1ª" (SAC/imóveis). O cartão também usa "mês". Vazio: sem sufixo. */
  installmentSuffix?: string;
  financed: number | null;
  /** Rótulo do valor da esquerda. Padrão "Valor financiado"; no cartão, "Total pago". */
  financedLabel?: string;
  rate: number | null;
  /** Rótulo da taxa (ex.: "Taxa de juros (SAC)"; em veículos, "CET"). Padrão "Taxa de juros". */
  rateLabel?: string;
  /** Valor da taxa já formatado (ex.: "9,99% a.a. + IPCA"), como no step. Quando presente, substitui a taxa ao mês. */
  rateText?: ReactNode;
  /** Última parcela (SAC): some quando igual à primeira. */
  lastInstallment?: number | null;
  bankLogoUrl?: string | null;
  bankName?: string | null;
  /** Fontes maiores (passo da simulação do cartão). Padrão: tamanho dos cards. */
  large?: boolean;
}) {
  // SAC: a parcela cai ao longo do contrato (última difere da primeira) → mostra a faixa "Nx 1ª a última".
  const isSac =
    lastInstallment != null && Math.round(lastInstallment) !== Math.round(installmentValue);
  return (
    <div className="relative text-center">
      {bankLogoUrl && (
        <span className="absolute right-0 top-0 h-8 w-8 overflow-hidden rounded-[6px] border border-neutral-200 dark:border-neutral-700">
          <img
            src={bankLogoUrl}
            alt={bankName || "Banco"}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </span>
      )}
      {isSac ? (
        // SAC: "336x  R$ 1ª  a  R$ última". O Nx e o "a" ficam menores e finos (cinza); os valores em destaque
        // (azul). Rótulos "1ª parcela" / "última parcela" discretos, finos e pequenos, acima de cada valor.
        <div className="my-2 flex items-end justify-center gap-2.5">
          <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
            {installments}x
          </span>
          <div className="flex flex-col items-center">
            <span className="text-[9px] font-light leading-none text-neutral-400 dark:text-neutral-500">
              1ª parcela
            </span>
            <span className="mt-1 text-xl font-bold tracking-tight text-[#2246A7] dark:text-[#64A1E7]">
              {BRL(installmentValue)}
            </span>
          </div>
          <span className="text-sm font-normal text-neutral-400 dark:text-neutral-500">a</span>
          <div className="flex flex-col items-center">
            <span className="text-[9px] font-light leading-none text-neutral-400 dark:text-neutral-500">
              última parcela
            </span>
            <span className="mt-1 text-xl font-bold tracking-tight text-[#2246A7] dark:text-[#64A1E7]">
              {BRL(lastInstallment as number)}
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-1 flex items-baseline justify-center gap-1.5">
          <span className={`${large ? "text-base" : "text-sm"} font-medium text-neutral-500 dark:text-neutral-400`}>
            {installments}x
          </span>
          <span className={`${large ? "text-2xl" : "text-xl"} font-bold tracking-tight text-[#2246A7] dark:text-[#64A1E7]`}>
            {BRL(installmentValue)}
          </span>
          {installmentSuffix && (
            <span className={`${large ? "text-sm" : "text-xs"} font-normal text-neutral-500 dark:text-neutral-400`}>
              /{installmentSuffix}*
            </span>
          )}
        </div>
      )}
      {/* Linha horizontal + duas colunas com a vertical encostando nela (como a grade do cartão). */}
      <div className={`${large ? "mx-10 mt-5 pt-3" : "mt-2 pt-2"} grid grid-cols-2 divide-x divide-neutral-200 border-t border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800`}>
        <div className="px-2">
          <div className={`${large ? "text-xs" : "text-[10px]"} font-normal text-neutral-500 dark:text-neutral-400`}>
            {financedLabel}
          </div>
          <div className={`whitespace-nowrap ${large ? "text-base" : "text-sm"} font-bold text-neutral-900 dark:text-neutral-100`}>
            {financed != null ? BRL(financed) : "—"}
          </div>
        </div>
        <div className="px-2">
          <div className={`${large ? "text-xs" : "text-[10px]"} font-normal text-neutral-500 dark:text-neutral-400`}>
            {rateLabel ?? "Taxa de juros"}
          </div>
          <div className={`whitespace-nowrap ${large ? "text-base" : "text-sm"} font-bold text-neutral-900 dark:text-neutral-100`}>
            {rateText ?? (rate != null ? `${formatPercent(rate)} a.m.` : "—")}
          </div>
        </div>
      </div>
    </div>
  );
}
