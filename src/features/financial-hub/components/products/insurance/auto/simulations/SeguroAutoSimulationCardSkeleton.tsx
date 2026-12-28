/**
 * @fileoverview SeguroAutoSimulationCardSkeleton — esqueleto do card de consulta de seguro (tela Simulações)
 * @path src/features/financial-hub/components/products/insurance/auto/simulations/SeguroAutoSimulationCardSkeleton.tsx
 *
 * Espelho fantasma do card real (`SeguroAutoSimulationCard`): faixa, duas tags e botão. Mesmos tons do
 * `CreditSimulationCardSkeleton`.
 *
 * Histórico:
 * - 28/12/2026: vertical, com a faixa, no lugar do `SimulationCardSkeleton` base.
 * - 26/12/2026: criação.
 */

/** Esqueleto do card de consulta de seguro. */
export function SeguroAutoSimulationCardSkeleton() {
  return (
    <div className="flex animate-pulse flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex h-[72px] shrink-0 items-center bg-neutral-100 p-4 dark:bg-neutral-800">
        <div className="h-4 w-28 rounded-none bg-neutral-400/25" />
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="h-5 w-44 rounded-none bg-neutral-400/25" />
        <div className="mt-1.5 h-5 w-52 rounded-none bg-neutral-900/20" />
        <div className="mt-5 h-10 w-full rounded-none border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900" />
      </div>
    </div>
  );
}
