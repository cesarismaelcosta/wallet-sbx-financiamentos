/**
 * @fileoverview ConditionOffer — opções de Home e Car Equity com os valores da escolhida
 * @path src/features/financial-hub/components/shared/simulations/ConditionOffer.tsx
 *
 * Usado no passo de ofertas (`flowcredi/FlowOffersStep.tsx`, `large`) e no card de Minhas simulações
 * (`CreditSimulationCard.tsx`). Em cima, uma caixa por opção no `OptionCarousel`; embaixo, o prazo com a 1ª e a última
 * parcela, a taxa de juros e, por último, o "Ver detalhes" de cada tela (`children`).
 * Com uma opção só não há o que escolher: sem carrossel, os valores ficam no meio e a altura é a mesma de quando há mais.
 * Car Equity no Price: uma parcela só, a maior ("12x de até R$ 7.542,71").
 * As opções vêm prontas de `condition-options.ts`.
 *
 * Histórico:
 * - 28/12/2026: valores na mesma altura em todos os cards, também no Home Equity; a opção `top` saiu (v173).
 * - 28/12/2026: uma parcela só quando a opção traz `prefix` (Car Equity); `top`; altura da linha igual com e sem rótulo (v172).
 * - 28/12/2026: com uma opção só, o carrossel não aparece e a altura não muda (v169).
 * - 28/12/2026: com uma opção só, a caixa fica no meio, sem ocupar a linha toda (v167).
 * - 27/12/2026: criação.
 */

import type { ReactNode } from "react";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { OptionCarousel } from "@/features/financial-hub/components/shared/simulations/OptionCarousel";
import type { ConditionOption } from "@/features/financial-hub/components/shared/simulations/condition-options";

/** Uma parcela com o rótulo em cima; sem rótulo, só o valor. */
function Installment({ label, value, large }: { label?: string; value: number; large: boolean }) {
  return (
    <span className="flex flex-col items-center">
      {label && <span className={`${large ? "text-[11px]" : "text-[9px]"} leading-none text-neutral-500 dark:text-neutral-400`}>{label}</span>}
      <span className={`mt-1 whitespace-nowrap font-bold tabular-nums tracking-tight text-[#2246A7] dark:text-[#64A1E7] ${large ? "text-xl sm:text-[26px] sm:leading-8" : "text-[19px] leading-6 @max-[275px]:text-[15px]"}`}>
        {BRL(value)}
      </span>
    </span>
  );
}

/**
 * Caixas das opções e os valores da escolhida; com uma opção só, apenas os valores. `large`: fontes maiores (passo de
 * ofertas). No card, os valores ficam na mesma altura com ou sem o carrossel, para alinhar os cards da linha.
 */
export function ConditionOffer({
  options,
  selected,
  onSelect,
  large = false,
  children,
}: {
  options: ConditionOption[];
  selected: number;
  onSelect: (index: number) => void;
  large?: boolean;
  children?: ReactNode;
}) {
  const current = options[selected] ?? options[0];
  if (!current) return null;
  const single = options.length === 1;
  // Sem o carrossel, a altura dele e o espaço até as parcelas continuam ocupados, e o box não muda de altura. No passo de
  // ofertas (56 + 20 px), metade em cima e metade embaixo; no card (48 + 12 px), tudo em cima: os valores ficam onde
  // ficariam com o carrossel
  const spacing = !single ? "" : large ? "py-[38px]" : "pt-[60px]";
  return (
    // @container: numa coluna estreita (tablet), a letra das parcelas diminui para as duas caberem na mesma linha
    <div className={`@container ${spacing}`}>
      {!single && (
        <OptionCarousel
          fill
          gap="gap-1.5 sm:gap-2"
          height={large ? "h-14" : "h-12"}
          selected={options.indexOf(current)}
          onSelect={onSelect}
          options={options.map((option) => ({
            key: option.id,
            label: `${option.title} ${option.subtitle}`.trim(),
            // A escolhida é mais alta e azul; a letra é do mesmo tamanho nas duas, para a caixa não mudar de largura
            render: (active) => (
              <span
                className={`flex w-full flex-col items-center justify-center whitespace-nowrap rounded-[4px] border px-1.5 leading-tight sm:px-2.5 transition-colors ${
                  active
                    ? `${large ? "h-14" : "h-12"} border-transparent [background-image:var(--gradient-accent)] text-white`
                    : `${large ? "h-[46px]" : "h-10"} border-neutral-300 bg-neutral-50 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:bg-neutral-700`
                }`}
              >
                <span className={`font-bold ${large ? "text-sm" : "text-[12.5px]"} ${active ? "" : "text-brand-accent/65"}`}>{option.title}</span>
                <span className={`${large ? "text-[10px] sm:text-[11px]" : "text-[9.5px]"} ${active ? "text-white/85" : "text-neutral-500 dark:text-neutral-400"}`}>{option.subtitle}</span>
              </span>
            ),
          }))}
        />
      )}
      <div className={`flex flex-wrap items-end justify-center text-neutral-500 dark:text-neutral-400 ${large ? "" : "min-h-[37px]"} ${single ? "" : large ? "mt-5" : "mt-3"} ${large ? "gap-x-2 text-[13px] sm:gap-x-2.5 sm:text-[15px]" : "gap-x-2 text-sm @max-[275px]:gap-x-1.5 @max-[275px]:text-xs"}`}>
        <span className="leading-6">
          {current.installments}x{current.prefix && ` ${current.prefix}`}
        </span>
        <Installment label={current.prefix ? undefined : "1ª parcela"} value={current.first} large={large} />
        {!current.prefix && current.last != null && (
          // Juntos: se mesmo assim não couber (valor muito alto), o "a" desce com a última parcela
          <span className={`flex items-end ${large ? "gap-x-2 sm:gap-x-2.5" : "gap-x-2 @max-[275px]:gap-x-1.5"}`}>
            <span className="leading-6">a</span>
            <Installment label="última parcela" value={current.last} large={large} />
          </span>
        )}
      </div>
      {current.rate && (
        <p className={`text-center text-neutral-500 dark:text-neutral-400 ${large ? "mt-3 text-sm" : "mt-2 text-xs"}`}>
          Taxa de juros{" "}
          <span className={`font-bold text-neutral-900 dark:text-neutral-100 ${large ? "text-[15px]" : "text-[13px]"}`}>{current.rate}</span>
          {current.rateIndex && <span className={large ? "text-xs" : "text-[10px]"}>{current.rateIndex}</span>}
        </p>
      )}
      {children}
    </div>
  );
}
