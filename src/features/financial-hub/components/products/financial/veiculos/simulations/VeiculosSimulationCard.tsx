/**
 * @fileoverview VeiculosSimulationCard — card da simulação de financiamento de carro ou caminhão (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6).
 *
 * Histórico:
 * - 26/12/2026: Encerrada só mostra (sem botão); Expirada pede Simular novamente.
 * - 26/12/2026: card base no padrão das ofertas; sem a prop photo (o lote já vem no mesmo formato do card de ofertas).
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL, formatPercent } from "@/features/financial-hub/components/shared/formatters";
import { isExpired, needsNewSimulation } from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de financiamento de veículo. */
export function VeiculosSimulationCard({ simulation, onSimulateAgain, simulating, error, onOpenDetail, now = new Date() }: ProductSimulationCardProps) {
  const offer = simulation.offer;
  const closed = offer?.offer_available === false;
  const expired = !closed && isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now);
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem valores, só o botão
  return (
    <SimulationCard
      title={offer?.offer_description || simulation.product_name || "financiamento de veículo"}
      createdAt={simulation.created_at}
      statusName={simulation.status_name}
      closed={closed}
      expired={expired}
      offer={offer}
      rows={[
        { label: "Valor simulado", value: offer?.offer_value != null ? BRL(offer.offer_value) : null },
        { label: "Entrada", value: simulation.down_payment_amount != null ? BRL(simulation.down_payment_amount) : null },
        { label: "Parcelas", value: simulation.installments && simulation.installment_value != null ? `${simulation.installments}x de ${BRL(simulation.installment_value)}` : null },
        { label: "CET", value: simulation.cet_rate != null ? formatPercent(simulation.cet_rate) : null },
      ]}
      noValues={noOffer}
      bankLogoUrl={simulation.financial_institution?.logo_url}
      bankName={simulation.financial_institution?.name}
      onOpenDetail={onOpenDetail}
      onSimulateAgain={needsNewSimulation(simulation, now) || noOffer ? onSimulateAgain : undefined}
      simulating={simulating}
      error={error}
    />
  );
}
