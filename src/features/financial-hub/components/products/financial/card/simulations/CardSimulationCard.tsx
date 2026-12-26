/**
 * @fileoverview CardSimulationCard — card da simulação de parcelamento no cartão (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/card/simulations/CardSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6). Simulação feita antes da vigência dos fatores
 * (`rules.payment_factors_valid_from`) não mostra as parcelas e pede "Simular novamente".
 *
 * Histórico:
 * - 26/12/2026: sem o status (status_name) no card: no cartão é sempre "COM OFERTAS", não informa nada.
 * - 26/12/2026: card base no padrão das ofertas; sem a prop photo (o lote já vem no mesmo formato do card de ofertas).
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { isFactorTableOutdated } from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de parcelamento no cartão. */
export function CardSimulationCard({ simulation, onSimulateAgain, simulating, error, onOpenDetail }: ProductSimulationCardProps) {
  const offer = simulation.offer;
  const closed = offer?.offer_available === false;
  const outdated = isFactorTableOutdated(simulation.created_at, simulation.rules?.payment_factors_valid_from);
  return (
    <SimulationCard
      title={offer?.offer_description || simulation.product_name || "Parcelamento no cartão"}
      createdAt={simulation.created_at}
      closed={closed}
      offer={offer}
      rows={[
        { label: "Valor simulado", value: offer?.offer_value != null ? BRL(offer.offer_value) : null },
        {
          label: "Parcelas",
          value: !outdated && simulation.installments && simulation.installment_value != null ? `${simulation.installments}x de ${BRL(simulation.installment_value)}` : null,
        },
      ]}
      note={!closed && outdated ? "A tabela de parcelas mudou. Simule de novo para ver as parcelas atuais." : null}
      onOpenDetail={onOpenDetail}
      onSimulateAgain={!closed && outdated ? onSimulateAgain : undefined}
      simulating={simulating}
      error={error}
    />
  );
}
