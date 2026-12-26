/**
 * @fileoverview AutoEquitySimulationCard — card da simulação de crédito com garantia de veículo (tela Simulações)
 * @path src/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { isExpired } from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de crédito com garantia de veículo. */
export function AutoEquitySimulationCard({ simulation, onSimulateAgain, simulating, error, now = new Date() }: ProductSimulationCardProps) {
  const expired = isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now);
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem valores, só o botão
  return (
    <SimulationCard
      title={simulation.product_name || "crédito com garantia de veículo"}
      createdAt={simulation.created_at}
      statusName={simulation.status_name}
      expired={expired}
      rows={[
        { label: "Valor do veículo", value: simulation.requested_value != null ? BRL(simulation.requested_value) : null },
        { label: "Valor do crédito", value: simulation.financed_amount != null ? BRL(simulation.financed_amount) : null },
        { label: "Prazo", value: simulation.installments ? `${simulation.installments} meses` : null },
        { label: "Parcela", value: simulation.installment_value != null ? BRL(simulation.installment_value) : null },
      ]}
      noValues={noOffer}
      bankLogoUrl={simulation.financial_institution?.logo_url}
      bankName={simulation.financial_institution?.name}
      whatsappContact={simulation.whatsapp}
      onSimulateAgain={expired || noOffer ? onSimulateAgain : undefined}
      simulating={simulating}
      error={error}
    />
  );
}
