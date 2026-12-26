/**
 * @fileoverview ImoveisSimulationCardSkeleton — esqueleto do card de financiamento imobiliário (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCardSkeleton.tsx
 *
 * Espelho fantasma do card real, sobre o `SimulationCardSkeleton` base (mesmo padrão do skeleton de ofertas).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCardSkeleton } from "@/features/financial-hub/components/shared/simulations/SimulationCardSkeleton";

/** Esqueleto do card de financiamento imobiliário. */
export function ImoveisSimulationCardSkeleton() {
  return <SimulationCardSkeleton hasOffer={true} rows={7} />;
}
