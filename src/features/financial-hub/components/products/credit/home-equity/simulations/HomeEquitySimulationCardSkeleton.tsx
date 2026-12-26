/**
 * @fileoverview HomeEquitySimulationCardSkeleton — esqueleto do card de crédito com garantia de imóvel (tela Simulações)
 * @path src/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCardSkeleton.tsx
 *
 * Espelho fantasma do card real, sobre o `SimulationCardSkeleton` base (mesmo padrão do skeleton de ofertas).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCardSkeleton } from "@/features/financial-hub/components/shared/simulations/SimulationCardSkeleton";

/** Esqueleto do card de crédito com garantia de imóvel. */
export function HomeEquitySimulationCardSkeleton() {
  return <SimulationCardSkeleton hasOffer={false} rows={5} />;
}
