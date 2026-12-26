/**
 * @fileoverview AutoEquitySimulationCardSkeleton — esqueleto do card de crédito com garantia de veículo (tela Simulações)
 * @path src/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCardSkeleton.tsx
 *
 * Espelho fantasma do card real, sobre o `SimulationCardSkeleton` base (mesmo padrão do skeleton de ofertas).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { SimulationCardSkeleton } from "@/features/financial-hub/components/shared/simulations/SimulationCardSkeleton";

/** Esqueleto do card de crédito com garantia de veículo. */
export function AutoEquitySimulationCardSkeleton() {
  return <SimulationCardSkeleton hasOffer={false} rows={5} />;
}
