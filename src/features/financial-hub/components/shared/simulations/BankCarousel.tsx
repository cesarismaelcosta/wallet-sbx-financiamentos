/**
 * @fileoverview BankCarousel — carrossel de bancos da simulação de financiamento (tela Simulações)
 * @path src/features/financial-hub/components/shared/simulations/BankCarousel.tsx
 *
 * Mostra os bancos que a consulta retornou (vindos da `simulation_consults`, campo `banks` da RPC). O banco
 * selecionado fica em destaque; ao clicar em outro, o card troca os valores (parcela, taxa, financiado) para
 * os desse banco. Nas aprovadas, a lista já vem só com os bancos aprovados.
 *
 * Histórico:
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
    <div className="mt-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
      <div className="mb-1.5 text-[10px] font-normal uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">
        Bancos ({banks.length})
      </div>
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {banks.map((b, i) => (
          <button
            key={b.consult_id}
            type="button"
            title={b.bank || "Banco"}
            onClick={() => onSelect(i)}
            className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border transition-colors ${
              i === selected
                ? "border-2 border-[#2246A7] dark:border-[#64A1E7]"
                : "border border-neutral-200 opacity-70 hover:opacity-100 dark:border-neutral-700"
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
        ))}
      </div>
    </div>
  );
}
