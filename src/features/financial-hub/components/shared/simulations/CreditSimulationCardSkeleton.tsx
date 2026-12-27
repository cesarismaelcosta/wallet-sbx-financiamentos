/**
 * @fileoverview CreditSimulationCardSkeleton — esqueleto do card de empréstimo (tela /produtos/simulacoes)
 * @path src/features/financial-hub/components/shared/simulations/CreditSimulationCardSkeleton.tsx
 *
 * Espelha o `CreditSimulationCard` em modo fantasma (pulse): faixa, tags, linhas, meio (caixas das opções, parcelas
 * e taxa) e botão, sempre na vertical.
 * Mesmos tons do `SimulationCardSkeleton`.
 *
 * Histórico:
 * - 27/12/2026: meio com as caixas das opções.
 * - 27/12/2026: criação.
 */

/** Esqueleto do card de empréstimo; `rows` é quantas linhas de dados mostrar. */
export function CreditSimulationCardSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex animate-pulse flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
      {/* Faixa fantasma: produto e valor solicitado */}
      <div className="flex h-[118px] shrink-0 flex-col justify-between bg-neutral-100 p-4 dark:bg-neutral-800">
        <div className="h-4 w-28 rounded-none bg-neutral-400/25" />
        <div className="space-y-2">
          <div className="h-2.5 w-24 rounded-none bg-neutral-400/15" />
          <div className="h-7 w-44 rounded-none bg-neutral-400/25" />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="h-5 w-48 rounded-none bg-neutral-400/25" />
        <div className="mt-1.5 h-5 w-40 rounded-none bg-neutral-900/20" />
        <div className="mt-3 space-y-3 py-1">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="h-3 w-24 rounded-none bg-neutral-100 dark:bg-neutral-800" />
              <div className="h-3 w-20 rounded-none bg-neutral-400/15" />
            </div>
          ))}
        </div>
        {/* Meio fantasma: caixas das opções, parcelas e taxa */}
        <div className="mt-2 flex flex-col items-center border-t border-neutral-200 py-3 dark:border-neutral-800">
          <div className="grid h-12 w-full grid-cols-4 items-center gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`rounded-[4px] bg-neutral-400/15 ${i === 0 ? "h-12" : "h-10"}`} />
            ))}
          </div>
          <div className="mt-4 h-6 w-56 max-w-full rounded-none bg-neutral-400/25" />
          <div className="mt-3 h-3 w-40 rounded-none bg-neutral-400/15" />
        </div>
        {/* Botão fantasma */}
        <div className="mt-4 h-10 w-full rounded-none border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900" />
      </div>
    </div>
  );
}
