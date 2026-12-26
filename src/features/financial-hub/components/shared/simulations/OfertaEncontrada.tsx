/**
 * @fileoverview OfertaEncontrada — bloco de valores do financiamento pré-aprovado (tela Simulações)
 * @path src/features/financial-hub/components/shared/simulations/OfertaEncontrada.tsx
 *
 * Reproduz, centralizado, o box "OFERTA ENCONTRADA" do passo de ofertas / e-mail de pré-aprovado:
 * título, parcela em destaque (Nx R$ Y /mês*), divisória e, embaixo, Valor financiado e Taxa de juros.
 * Imóveis (SAC) mostra a última parcela entre o destaque e a divisória. O logo do banco fica discreto no
 * canto superior direito. Usado como `extra` do `SimulationCard` (veículos e imóveis), no vertical e no
 * horizontal. Não aparece em expirada/encerrada (o card base esconde o `extra` nesses casos).
 *
 * Histórico:
 * - 26/12/2026: valor da parcela em destaque em azul (como as parcelas do cartão).
 * - 26/12/2026: criação (padrão do box do e-mail/passo de ofertas, centralizado).
 */

import { BRL, formatPercent } from "@/features/financial-hub/components/shared/formatters";

export function OfertaEncontrada({
  installments,
  installmentValue,
  installmentSuffix = "mês",
  financed,
  rate,
  lastInstallment,
  bankLogoUrl,
  bankName,
}: {
  installments: number;
  installmentValue: number;
  /** Sufixo do destaque: "mês" (price/veículos) ou "1ª" (SAC/imóveis). */
  installmentSuffix?: string;
  financed: number | null;
  rate: number | null;
  /** Última parcela (SAC): some quando igual à primeira. */
  lastInstallment?: number | null;
  bankLogoUrl?: string | null;
  bankName?: string | null;
}) {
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
      <div className="text-[10px] font-normal uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
        Oferta encontrada
      </div>
      <div className="mt-1 flex items-baseline justify-center gap-1.5">
        <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
          {installments}x
        </span>
        <span className="text-xl font-bold tracking-tight text-[#2246A7] dark:text-[#64A1E7]">
          {BRL(installmentValue)}
        </span>
        <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">
          /{installmentSuffix}*
        </span>
      </div>
      {lastInstallment != null && (
        <div className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
          Última parcela{" "}
          <span className="font-medium text-neutral-900 dark:text-neutral-100">
            {BRL(lastInstallment)}
          </span>
        </div>
      )}
      {/* Linha horizontal + duas colunas com a vertical encostando nela (como a grade do cartão). */}
      <div className="mt-2 grid grid-cols-2 divide-x divide-neutral-200 border-t border-neutral-200 pt-2 dark:divide-neutral-800 dark:border-neutral-800">
        <div className="px-3">
          <div className="text-[10px] font-normal text-neutral-500 dark:text-neutral-400">
            Valor financiado
          </div>
          <div className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            {financed != null ? BRL(financed) : "—"}
          </div>
        </div>
        <div className="px-3">
          <div className="text-[10px] font-normal text-neutral-500 dark:text-neutral-400">
            Taxa de juros
          </div>
          <div className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
            {rate != null ? `${formatPercent(rate)} a.m.` : "—"}
          </div>
        </div>
      </div>
    </div>
  );
}
