/**
 * @fileoverview SeguroAutoSimulationCardSkeleton — esqueleto do card de ida ao site do parceiro do seguro (tela Simulações)
 * @path src/features/financial-hub/components/products/insurance/auto/simulations/SeguroAutoSimulationCardSkeleton.tsx
 *
 * Espelho fantasma do card real, sobre o `SimulationCardSkeleton` base (mesmo padrão do skeleton de ofertas).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCardSkeleton } from "@/features/financial-hub/components/shared/simulations/SimulationCardSkeleton";

/** Esqueleto do card de ida ao site do parceiro do seguro. */
export function SeguroAutoSimulationCardSkeleton() {
  return <SimulationCardSkeleton hasOffer={false} rows={1} />;
}
