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
  // Grade de parcelas: 2 por linha, que CRESCE para preencher toda a coluna da direita (sem "buraco"),
  // com fonte maior e bem visível. Cada parcela na mesma linha: "1x R$ 21,63" (o "Nx" menor e sem negrito,
  // o valor grande e em negrito). Divisores recuados (vertical com folga em cima/embaixo, horizontal nas
  // laterais), então as linhas NÃO se cruzam nos encontros.
  const parcelaRows: { n: string; value: number }[][] = [];
  for (let i = 0; i < options.length; i += 2) parcelaRows.push(options.slice(i, i + 2));
  const parcelasExtra =
    options.length > 0 ? (
      <div className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col">
          {parcelaRows.map((row, ri) => (
            <div key={ri} className="relative flex flex-1 items-stretch">
              {row.map((o, ci) => (
                <div
                  key={o.n}
                  className={`relative flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden px-2.5 py-2 ${
                    ci === 0 ? "justify-end" : "justify-start"
                  }`}
                >
                  {/* Horizontal entre as fileiras: segmento recuado DENTRO da célula (folga nas laterais e no
                      meio), então não encosta na vertical nem corre contínuo. */}
                  {ri > 0 && (
                    <div className="pointer-events-none absolute inset-x-4 top-0 border-t border-neutral-200 dark:border-neutral-800" />
                  )}
                  {/* Vertical entre as colunas: recuada em cima/embaixo (não encosta na horizontal). */}
                  {ci > 0 && (
                    <div className="pointer-events-none absolute inset-y-3 left-0 border-l border-neutral-200 dark:border-neutral-800" />
                  )}
                  {/* Esquerda alinha à direita, direita alinha à esquerda: os valores se juntam no meio. */}
                  <span className="shrink-0 text-[11px] font-normal text-neutral-500 dark:text-neutral-400">
                    {o.n}x
                  </span>
                  <span className="truncate text-sm font-bold tabular-nums text-[#2246A7] dark:text-[#64A1E7] xl:text-base">
                    {BRL(o.value)}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-neutral-400 dark:text-neutral-500">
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
