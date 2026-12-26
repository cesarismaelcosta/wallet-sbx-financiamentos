/**
 * @fileoverview VeiculosSimulationCardSkeleton — esqueleto do card de financiamento de veículo (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCardSkeleton.tsx
 *
 * Espelho fantasma do card real, sobre o `SimulationCardSkeleton` base (mesmo padrão do skeleton de ofertas).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCardSkeleton } from "@/features/financial-hub/components/shared/simulations/SimulationCardSkeleton";

/** Esqueleto do card de financiamento de veículo. */
export function VeiculosSimulationCardSkeleton() {
  return <SimulationCardSkeleton hasOffer={true} rows={5} />;
}
