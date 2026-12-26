/**
 * @fileoverview SeguroAutoSimulationCard — card da ida ao site do parceiro do seguro auto (tela Simulações)
 * @path src/features/financial-hub/components/products/insurance/auto/simulations/SeguroAutoSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * O seguro não grava simulação: o card mostra a ida ao site do parceiro (`visit_updates`, REDIRECT_PARTNER_PAGE),
 * com a validade da rota (`rules.simulation_validity_days`) e "Simular novamente" (abre a rota do seguro).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { InsuranceRedirectCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { isExpired } from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma ida ao site do parceiro do seguro. */
export function SeguroAutoSimulationCard({ redirect, onSimulateAgain, simulating, error, now = new Date() }: InsuranceRedirectCardProps) {
  return (
    <SimulationCard
      title={redirect.product_name || "Seguro Auto"}
      createdAt={redirect.created_at}
      expired={isExpired(redirect.created_at, redirect.rules?.simulation_validity_days, now)}
      rows={[{ label: "Parceiro", value: redirect.partner_name }]}
      onSimulateAgain={onSimulateAgain}
      simulating={simulating}
      error={error}
    />
  );
}
