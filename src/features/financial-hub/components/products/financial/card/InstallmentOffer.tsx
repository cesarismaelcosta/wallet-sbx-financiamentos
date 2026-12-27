/**
 * @fileoverview InstallmentOffer — carrossel de parcelas do cartão com os valores da parcela escolhida
 * @path src/features/financial-hub/components/products/financial/card/InstallmentOffer.tsx
 *
 * Usado no passo da simulação (`steps/Step1Simulation.tsx`) e no card de Minhas simulações
 * (`simulations/CardSimulationCard.tsx`). Uma caixa por prazo simulado (1x, 3x, 6x…); a escolhida fica maior, como no
 * `BankCarousel`, e o que não cabe na linha rola para o lado. Embaixo, o `OfertaEncontrada` com a parcela, o total pago e a tarifa em %.
 * Abre na Parcela Padrão da rota (`rules.default_installments`); sem ela, no maior prazo. Clicar em outra caixa só
 * troca os valores da tela: não simula de novo nem grava. As contas ficam em `simulations/simulation-rules.ts`.
 *
 * Histórico:
 * - 27/12/2026: prazos que não cabem na linha (ex.: 18 opções) rolam para o lado (`OptionCarousel`); antes encolhiam.
 * - 27/12/2026: criação.
 * - 27/12/2026: opção `large` (fontes maiores no passo da simulação).
 * - 27/12/2026: prazo escolhido no azul degradê da pílula da home (`--gradient-accent`), texto branco.
 * - 27/12/2026: "/mês" ao lado do valor da parcela, como em Veículos (Fandi).
 * - 27/12/2026: tarifa = `fee_percent` gravado pela financial-gateway; a tela não calcula mais.
 */

import { useState } from "react";
import { OptionCarousel } from "@/features/financial-hub/components/shared/simulations/OptionCarousel";
import { OfertaEncontrada } from "@/features/financial-hub/components/shared/simulations/OfertaEncontrada";
import { formatPercent } from "@/features/financial-hub/components/shared/formatters";
import { defaultInstallment } from "@/features/financial-hub/simulations/simulation-rules";

/** Uma parcela simulada: prazo e valor. */
export interface InstallmentOption {
  installments: number;
  installment_value: number;
  /** Tarifa do prazo em %, gravada pela financial-gateway. Sem ela (simulações antigas): "—". */
  fee_percent?: number | null;
}

/** Caixas de parcelas e os valores da escolhida. `large`: fontes maiores (passo da simulação). */
export function InstallmentOffer({
  options,
  defaultInstallments,
  large = false,
}: {
  options: InstallmentOption[];
  defaultInstallments?: number | null;
  large?: boolean;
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
  return (
    <div className={`flex flex-col ${large ? "gap-5" : "gap-3"}`}>
      {/* Altura fixa (h-11), como no carrossel de bancos: a tela não se mexe ao trocar de parcela. */}
      <OptionCarousel
        height="h-11"
        gap="gap-1 sm:gap-2"
        selected={options.indexOf(current)}
        onSelect={(i) => setSelected(options[i].installments)}
        options={options.map(({ installments }) => ({
          key: String(installments),
          label: `${installments}x`,
          render: (active) => (
            <span className="flex h-11 w-11 items-center justify-center">
              <span
                className={`flex items-center justify-center rounded-[4px] border font-bold shadow-xs transition-all ${
                  active
                    ? `h-11 w-full border-transparent [background-image:var(--gradient-accent)] ${large ? "text-base" : "text-sm"} text-white`
                    : `h-8 w-8 border-neutral-300 bg-neutral-50 ${large ? "text-xs" : "text-[11px]"} text-brand-accent/60 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:bg-neutral-700`
                }`}
              >
                {installments}x
              </span>
            </span>
          ),
        }))}
      />
      <OfertaEncontrada
        installments={current.installments}
        installmentValue={current.installment_value}
        installmentSuffix="mês"
        financedLabel="Total pago"
        financed={total}
        rate={null}
        rateLabel="Tarifa"
        rateText={formatPercent(current.fee_percent)}
        large={large}
      />
    </div>
  );
}
