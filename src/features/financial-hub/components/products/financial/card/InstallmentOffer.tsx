/**
 * @fileoverview InstallmentOffer — carrossel de parcelas do cartão com os valores da parcela escolhida
 * @path src/features/financial-hub/components/products/financial/card/InstallmentOffer.tsx
 *
 * Usado no passo da simulação (`steps/Step1Simulation.tsx`) e no card de Minhas simulações
 * (`simulations/CardSimulationCard.tsx`). Uma caixa por prazo simulado (1x, 3x, 6x…); a escolhida fica maior, como no
 * `BankCarousel`. Embaixo, o `OfertaEncontrada` com a parcela, o total pago e a tarifa em %.
 * Abre na Parcela Padrão da rota (`rules.default_installments`); sem ela, no maior prazo. Clicar em outra caixa só
 * troca os valores da tela: não simula de novo nem grava. As contas ficam em `simulations/simulation-rules.ts`.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */

import { useState } from "react";
import { OfertaEncontrada } from "@/features/financial-hub/components/shared/simulations/OfertaEncontrada";
import { formatPercent } from "@/features/financial-hub/components/shared/formatters";
import { cardFeePercent, defaultInstallment } from "@/features/financial-hub/simulations/simulation-rules";

/** Uma parcela simulada: prazo e valor. */
export interface InstallmentOption {
  installments: number;
  installment_value: number;
}

/** Caixas de parcelas e os valores da escolhida. `amount` é o valor simulado, base da tarifa. */
export function InstallmentOffer({
  options,
  defaultInstallments,
  amount,
}: {
  options: InstallmentOption[];
  defaultInstallments?: number | null;
  amount: number | null | undefined;
}) {
  const [selected, setSelected] = useState(() =>
    defaultInstallment(
      options.map((o) => o.installments),
      defaultInstallments,
    ),
  );
  const current = options.find((o) => o.installments === selected);
  if (!current) return null;
  const total = current.installments * current.installment_value;
  const fee = cardFeePercent(total, amount);
  return (
    <div className="flex flex-col gap-3">
      {/* Altura fixa (h-11), como no carrossel de bancos: a tela não se mexe ao trocar de parcela. */}
      <div className="flex h-11 items-center justify-center gap-1 sm:gap-2">
        {options.map(({ installments }) => {
          const active = installments === selected;
          return (
            <button
              key={installments}
              type="button"
              aria-label={`${installments}x`}
              aria-pressed={active}
              onClick={() => setSelected(installments)}
              className="flex h-11 min-w-0 max-w-11 flex-1 items-center justify-center"
            >
              <span
                className={`flex items-center justify-center rounded-[4px] border font-bold shadow-xs transition-all ${
                  active
                    ? "h-11 w-full border-[#2246A7] bg-white text-sm text-brand-accent dark:bg-brand-accent-muted"
                    : "h-8 w-8 border-neutral-300 bg-neutral-50 text-[11px] text-brand-accent/60 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:bg-neutral-700"
                }`}
              >
                {installments}x
              </span>
            </button>
          );
        })}
      </div>
      <OfertaEncontrada
        installments={current.installments}
        installmentValue={current.installment_value}
        installmentSuffix=""
        financedLabel="Total pago"
        financed={total}
        rate={null}
        rateLabel="Tarifa"
        rateText={formatPercent(fee)}
      />
    </div>
  );
}
