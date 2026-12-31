/**
 * @fileoverview OfferValues — valores da oferta nos passos de resultado (veículos, imóveis, Home e Car Equity)
 * @path src/features/financial-hub/components/shared/simulations/OfferValues.tsx
 *
 * Um desenho só para os quatro produtos: parcela em cima, linha e, embaixo, entrada (quando há), valor e custo (CET).
 * - Parcelas iguais: "Nx R$ X /mês*". Diferentes: "Nx R$ 1ª a R$ última", com os rótulos em cima e o "Ver detalhes" (`details`).
 * - Caixa com menos de 400 px (celular): "R$ valor em" fica acima da parcela e, embaixo, só entrada e custo.
 * - A altura e a posição de cada linha não mudam ao trocar de opção: com parcelas iguais, o lugar dos rótulos e do "Ver
 *   detalhes" continua ocupado, sem aparecer nem receber foco. Sem `details` (veículos), não há lugar reservado.
 * Só mostra: nada é calculado aqui. Conferido em `src/test/caixa-de-oferta.test.tsx`. O card de Minhas simulações usa o
 * `OfertaEncontrada` (veículos e imóveis) e o `ConditionOffer` (Home e Car Equity).
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 30/12/2026: criação (v204).
 */

import type { ReactNode } from "react";
import { BRL } from "@/features/financial-hub/components/shared/formatters";

/** Rótulo pequeno em cima da parcela. */
const INSTALLMENT_LABEL = "text-[9px] font-light leading-none text-neutral-400 dark:text-neutral-500";
/** Valor da parcela em destaque. A letra segue a largura da caixa (cqw), para a 1ª e a última caberem na mesma linha. */
const INSTALLMENT_VALUE = "mt-1 h-7 text-[clamp(15px,5.8cqw,20px)] font-bold leading-7 tracking-tight text-[#2246A7] dark:text-[#64A1E7]";

/** Uma coluna embaixo da linha: rótulo e valor. */
function Column({ label, className = "px-2", children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <div className="whitespace-nowrap text-[10px] font-normal text-neutral-500 dark:text-neutral-400">{label}</div>
      <div className="h-5 whitespace-nowrap text-sm font-bold leading-5 text-neutral-900 dark:text-neutral-100">{children}</div>
    </div>
  );
}

/** Parcela, entrada, valor e custo da oferta mostrada. */
export function OfferValues({
  installments,
  first,
  last = null,
  fixed,
  downPayment,
  amount,
  amountLabel = "Valor financiado",
  costLabel,
  cost,
  costIndex = "",
  details,
}: {
  installments: number;
  first: number;
  /** Última parcela; `null` = não informada. */
  last?: number | null;
  /** Todas as parcelas iguais (`isFixedInstallment`, ou parceiro que só devolve parcela fixa). */
  fixed: boolean;
  /** Entrada; vazia ou zero, a coluna não aparece. */
  downPayment?: number | null;
  amount: number | null;
  /** "Valor financiado"; em Home e Car Equity, "Valor solicitado". */
  amountLabel?: string;
  /** Nome do custo: "CET", "CET (SAC)" ou, em simulação sem CET, "Taxa de juros". */
  costLabel: string;
  cost: string;
  /** Índice do pós-fixado (" + TR"). Com entrada, vai no rótulo, porque as três colunas são mais estreitas. */
  costIndex?: string;
  /** Botão "Ver detalhes". Com parcelas iguais não aparece, mas o lugar continua ocupado. */
  details?: ReactNode;
}) {
  const hasDownPayment = !!downPayment && downPayment > 0;
  const reserved = details !== undefined;
  const value = amount != null ? BRL(amount) : "—";
  const columnPadding = hasDownPayment ? "px-1 @min-[400px]:px-2" : "px-2";
  return (
    // @container: o que decide é a largura da caixa, não a da tela
    <div className="@container text-center">
      <div className="h-5 whitespace-nowrap text-[13px] leading-5 text-neutral-500 dark:text-neutral-400 @min-[400px]:hidden">
        <span className="font-bold text-neutral-900 dark:text-neutral-100">{value}</span> em
      </div>
      {fixed && !reserved ? (
        <div className="mt-1 flex items-baseline justify-center gap-1.5 whitespace-nowrap">
          <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400">{installments}x</span>
          <span className="text-xl font-bold tracking-tight text-[#2246A7] dark:text-[#64A1E7]">{BRL(first)}</span>
          <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">/mês*</span>
        </div>
      ) : (
        <div className="my-2 flex items-end justify-center gap-1.5 whitespace-nowrap @min-[400px]:gap-2.5">
          <span className="text-sm font-medium leading-7 text-neutral-500 dark:text-neutral-400">{installments}x</span>
          <div className="flex flex-col items-center">
            <span className={`${INSTALLMENT_LABEL} ${fixed ? "invisible" : ""}`}>1ª parcela</span>
            <span className={INSTALLMENT_VALUE}>{BRL(first)}</span>
          </div>
          {fixed ? (
            <span className="text-xs font-normal leading-7 text-neutral-500 dark:text-neutral-400">/mês*</span>
          ) : last != null ? (
            <>
              <span className="text-sm font-normal leading-7 text-neutral-400 dark:text-neutral-500">a</span>
              <div className="flex flex-col items-center">
                <span className={INSTALLMENT_LABEL}>última parcela</span>
                <span className={INSTALLMENT_VALUE}>{BRL(last)}</span>
              </div>
            </>
          ) : null}
        </div>
      )}
      <div
        className={`mt-2 grid divide-x divide-neutral-200 border-t border-neutral-200 pt-2 dark:divide-neutral-800 dark:border-neutral-800 ${
          hasDownPayment ? "grid-cols-2 @min-[400px]:grid-cols-[auto_auto_auto]" : "grid-cols-1 @min-[400px]:grid-cols-2"
        }`}
      >
        {hasDownPayment && (
          <Column label="Entrada" className={columnPadding}>
            {BRL(downPayment)}
          </Column>
        )}
        {/* Na caixa estreita, este valor já está acima da parcela */}
        <Column label={amountLabel} className="hidden px-2 @min-[400px]:block">
          {value}
        </Column>
        <Column label={`${costLabel}${hasDownPayment ? costIndex : ""}`} className={columnPadding}>
          {cost}
          {!hasDownPayment && costIndex && <span className="text-[10px] font-normal text-neutral-500 dark:text-neutral-400">{costIndex}</span>}
        </Column>
      </div>
      {reserved && <div className={fixed ? "invisible" : ""}>{details}</div>}
    </div>
  );
}
