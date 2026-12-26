/**
 * @fileoverview BankCarousel — carrossel de bancos da simulação de financiamento (tela Simulações)
 * @path src/features/financial-hub/components/shared/simulations/BankCarousel.tsx
 *
 * Mostra os bancos que a consulta retornou (vindos da `simulation_consults`, campo `banks` da RPC). O banco
 * selecionado fica em destaque; ao clicar em outro, o card troca os valores (parcela, taxa, financiado) para
 * os desse banco. Nas aprovadas, a lista já vem só com os bancos aprovados.
 *
 * Histórico:
 * - 26/12/2026: bancos no topo, sem rótulo; o selecionado maior e colorido, os demais menores e mais claros (cinza).
 * - 26/12/2026: criação.
 */

import type { CustomerBank } from "@/features/financial-hub/simulations/simulation-rules";

export function BankCarousel({
  banks,
  selected,
  onSelect,
}: {
  banks: CustomerBank[];
  selected: number;
  onSelect: (i: number) => void;
}) {
  if (banks.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {banks.map((b, i) => {
        const active = i === selected;
        return (
          <button
            key={b.consult_id}
            type="button"
            title={b.bank || "Banco"}
            aria-pressed={active}
            onClick={() => onSelect(i)}
            className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[8px] border transition-all ${
              active
                ? "h-11 w-11 border-2 border-[#2246A7] opacity-100 shadow-sm dark:border-[#64A1E7]"
                : "h-8 w-8 border border-neutral-200 opacity-60 grayscale hover:opacity-100 hover:grayscale-0 dark:border-neutral-700"
            }`}
          >
            {b.logo ? (
              <img
                src={b.logo}
                alt={b.bank || "Banco"}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-[9px] font-bold uppercase text-neutral-500 dark:text-neutral-400">
                {(b.bank || "—").slice(0, 3)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
