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
    // Altura do carrossel FIXA (h-11): os slots nunca mudam de tamanho, então o card não "pisca" ao trocar
    // de banco. O selecionado aparece colorido e em tamanho cheio; os demais menores (centralizados no slot)
    // e mais claros (cinza), ganhando cor no hover.
    <div className="flex h-11 flex-wrap items-center justify-center gap-2">
      {banks.map((b, i) => {
        const active = i === selected;
        return (
          <button
            key={b.consult_id}
            type="button"
            title={b.bank || "Banco"}
            aria-pressed={active}
            onClick={() => onSelect(i)}
            className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border transition-colors ${
              active
                ? "border-2 border-[#2246A7] shadow-sm dark:border-[#64A1E7]"
                : "border border-neutral-200 opacity-60 grayscale hover:opacity-100 hover:grayscale-0 dark:border-neutral-700"
            }`}
          >
            {b.logo ? (
              <img
                src={b.logo}
                alt={b.bank || "Banco"}
                loading="lazy"
                className={`object-cover transition-all ${active ? "h-full w-full" : "h-7 w-7 rounded-[4px]"}`}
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
