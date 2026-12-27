/**
 * @fileoverview BankCarousel — carrossel de bancos da simulação de financiamento (tela Simulações)
 * @path src/features/financial-hub/components/shared/simulations/BankCarousel.tsx
 *
 * Mostra os bancos que a consulta retornou (vindos da `simulation_consults`, campo `banks` da RPC). O banco
 * selecionado fica em destaque; ao clicar em outro, o card troca os valores (parcela, taxa, financiado) para
 * os desse banco. São os bancos da última simulação, na condição exibida de cada um; a resposta de cada banco à
 * proposta aparece no lugar dele, com o `AnsweredBanks`. Também usado no passo de ofertas de imóveis (`flowcredi/FlowOffersStep.tsx`).
 * Bancos demais para a largura: a faixa rola (`OptionCarousel`), com setas dos lados.
 *
 * Histórico:
 * - 27/12/2026: bancos que não cabem na linha rolam para o lado (`OptionCarousel`); antes desciam para fora da faixa.
 * - 27/12/2026: usado também no passo de ofertas de imóveis; com um banco só, mostra o logo dele; nome do banco para leitor de tela quando não há logo.
 * - 27/12/2026: comentários corrigidos. Nada muda na tela.
 * - 26/12/2026: bancos no topo, sem rótulo; o selecionado maior e colorido, os demais menores e mais claros (cinza).
 * - 26/12/2026: criação.
 */

import { OptionCarousel } from "@/features/financial-hub/components/shared/simulations/OptionCarousel";
import type { CustomerBank } from "@/features/financial-hub/simulations/simulation-rules";

/** Logos dos bancos da simulação; clicar troca o banco do card. Com um banco só, fica o logo dele. */
export function BankCarousel({
  banks,
  selected,
  onSelect,
}: {
  banks: Pick<CustomerBank, "consult_id" | "bank" | "logo">[];
  selected: number;
  onSelect: (i: number) => void;
}) {
  // Altura do carrossel FIXA (h-11): os slots nunca mudam de tamanho, então o card não "pisca" ao trocar
  // de banco. O selecionado aparece colorido e em tamanho cheio; os demais menores (centralizados no slot)
  // e mais claros (cinza), ganhando cor no hover.
  return (
    <OptionCarousel
      height="h-11"
      selected={selected}
      onSelect={onSelect}
      options={banks.map((b) => ({
        key: b.consult_id,
        label: b.bank || "Banco",
        render: (active) => (
          <span className="flex h-11 w-11 items-center justify-center">
            {b.logo ? (
              // Sem borda nem caixa: só o logo. Selecionado maior e colorido; os demais menores e mais claros.
              <img
                src={b.logo}
                alt={b.bank || "Banco"}
                loading="lazy"
                draggable={false}
                className={`rounded-[8px] object-contain ${
                  active
                    ? "h-11 w-11"
                    : "h-8 w-8 opacity-50 grayscale hover:opacity-100 hover:grayscale-0"
                }`}
              />
            ) : (
              <span className="text-[9px] font-bold uppercase text-neutral-500 dark:text-neutral-400">
                {(b.bank || "—").slice(0, 3)}
              </span>
            )}
          </span>
        ),
      }))}
    />
  );
}
