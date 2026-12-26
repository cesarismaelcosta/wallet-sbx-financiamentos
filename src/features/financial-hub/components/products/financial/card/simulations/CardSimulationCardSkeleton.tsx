/**
 * @fileoverview CardSimulationCardSkeleton — esqueleto do card de parcelamento no cartão (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/card/simulations/CardSimulationCardSkeleton.tsx
 *
 * Espelho fantasma do card real, sobre o `SimulationCardSkeleton` base (mesmo padrão do skeleton de ofertas).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCardSkeleton } from "@/features/financial-hub/components/shared/simulations/SimulationCardSkeleton";

/** Esqueleto do card de parcelamento no cartão. */
export function CardSimulationCardSkeleton() {
  return <SimulationCardSkeleton hasOffer={true} rows={2} />;
}
