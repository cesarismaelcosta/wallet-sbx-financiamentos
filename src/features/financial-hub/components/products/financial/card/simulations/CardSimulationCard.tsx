/**
 * @fileoverview CardSimulationCard — card da simulação de parcelamento no cartão (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/card/simulations/CardSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6). Simulação feita antes da vigência dos fatores
 * (`rules.payment_factors_valid_from`) conta como Expirada (selo na foto, como os outros produtos): esconde
 * os valores e pede "Simular novamente".
 *
 * Histórico:
 * - 26/12/2026: parcelas mais baixas e estreitas, só com divisores verticais finos (como no veículo); as duas fileiras não se cruzam.
 * - 26/12/2026: Encerrada só mostra (sem botão); Expirada pede Simular novamente.
 * - 26/12/2026: parcelas em grade de caixinhas (estilo do step, cinza claro, 2 por linha) via prop `extra`; valores = valor do lote × fator da tabela vigente (rules.payment_factors).
 * - 26/12/2026: cartão com fatores desatualizados vira Expirada (selo na foto + só o botão), em vez do texto "tabela mudou".
 * - 26/12/2026: sem o status (status_name) no card: no cartão é sempre "COM OFERTAS", não informa nada.
 * - 26/12/2026: card base no padrão das ofertas; sem a prop photo (o lote já vem no mesmo formato do card de ofertas).
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { isFactorTableOutdated } from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de parcelamento no cartão. */
export function CardSimulationCard({
  simulation,
  onSimulateAgain,
  simulating,
  error,
  onOpenDetail,
}: ProductSimulationCardProps) {
  const offer = simulation.offer;
  const closed = offer?.offer_available === false;
  // Fatores desatualizados: conta como Expirada (selo na foto + só o botão), como os outros produtos.
  const expired =
    !closed &&
    isFactorTableOutdated(simulation.created_at, simulation.rules?.payment_factors_valid_from);
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem valores, só o botão
  // Todas as parcelas: valor do lote × cada fator da tabela vigente (1x, 3x, 6x, 12x, 15x, 18x).
  const factors = simulation.rules?.payment_factors;
  const lotValue = offer?.offer_value;
  const options =
    factors && lotValue != null
      ? Object.entries(factors)
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .map(([n, f]) => ({ n, value: lotValue * f }))
      : [];
  // Grade de parcelas: 3 por linha, baixas e estreitas, só com divisores verticais finos entre as colunas
  // (como no veículo). Entre as duas fileiras há uma horizontal RECUADA (mx-): começa um pouco depois da
  // borda e termina um pouco antes, sem encostar nas pontas nem cruzar as verticais nas extremidades.
  const parcelaRows: { n: string; value: number }[][] = [];
  for (let i = 0; i < options.length; i += 3) parcelaRows.push(options.slice(i, i + 3));
  const parcelasExtra =
    options.length > 0 ? (
      <div>
        <div>
          {parcelaRows.map((row, ri) => (
            <div key={ri}>
              {ri > 0 && (
                <div className="mx-5 border-t border-neutral-200 dark:border-neutral-800" />
              )}
              <div className="grid grid-cols-3 divide-x divide-neutral-200 dark:divide-neutral-800">
                {row.map((o) => (
                  <div key={o.n} className="px-1.5 py-1 text-center">
                    <div className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                      {o.n}x
                    </div>
                    <div className="text-[11px] font-bold tabular-nums text-neutral-900 dark:text-neutral-100">
                      {BRL(o.value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-neutral-400 dark:text-neutral-500">
          * Sobre o valor do lote, sem comissões ou taxas.
        </p>
      </div>
    ) : null;
  // Sem os fatores da tabela, cai no que foi gravado (parcela única).
  const fallbackRow =
    options.length === 0 && simulation.installments && simulation.installment_value != null
      ? [
          {
            label: "Parcelas",
            value: `${simulation.installments}x de ${BRL(simulation.installment_value)}`,
          },
        ]
      : [];
  return (
    <SimulationCard
      title={offer?.offer_description || simulation.product_name || "Parcelamento no cartão"}
      createdAt={simulation.created_at}
      closed={closed}
      expired={expired}
      offer={offer}
      rows={fallbackRow}
      extra={parcelasExtra}
      noValues={noOffer}
      valueAlign="left"
      whatsappContact={simulation.whatsapp}
      onOpenDetail={onOpenDetail}
      onSimulateAgain={!closed ? onSimulateAgain : undefined}
      simulating={simulating}
      error={error}
    />
  );
}
