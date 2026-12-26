/**
 * @fileoverview SimulationCardSkeleton — esqueleto do card de simulação (tela /produtos/simulacoes)
 * @path src/features/financial-hub/components/shared/simulations/SimulationCardSkeleton.tsx
 *
 * Espelha a estrutura do `SimulationCard` em modo fantasma (pulse), no mesmo padrão do `CardOfferVSkeleton`
 * das ofertas, para não haver salto visual no carregamento. Cada produto tem seu próprio skeleton em
 * `products/<tipo>/<produto>/simulations/`, que só escolhe se há foto e quantas linhas, como os cards reais.
 * Tons fixos do Tailwind (imune ao tema global; `dark:` só dentro de um wrapper `.dark`), igual ao de ofertas.
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

/** Esqueleto base: `hasOffer` desenha a foto e o bloco do lote; `rows` é quantas linhas de valor mostrar. */
export function SimulationCardSkeleton({ hasOffer = true, rows = 4 }: { hasOffer?: boolean; rows?: number }) {
  return (
    <div className="flex flex-col justify-between rounded-none border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs animate-pulse">
      <div className="flex flex-col h-full">
        {hasOffer && (
          <>
            {/* Mídia fantasma + selo */}
            <div className="relative h-44 w-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden shrink-0 rounded-none">
              <div className="absolute top-2 right-2 h-5 w-20 bg-neutral-400/25 rounded-none" />
            </div>
            <div className="h-px w-full bg-neutral-200 dark:bg-neutral-800" />
          </>
        )}

        <div className="p-4 flex flex-col grow justify-between space-y-3">
          <div className="space-y-3">
            {hasOffer && (
              /* Modalidade + link fantasma */
              <div className="flex items-center justify-between w-full">
                <div className="h-5 w-28 bg-neutral-100 dark:bg-neutral-800 rounded-none border border-neutral-200 dark:border-neutral-700" />
                <div className="h-5 w-5 bg-neutral-400/15 rounded-none" />
              </div>
            )}

            {/* Título fantasma (2 linhas) */}
            <div className="space-y-1.5 min-h-[2.5rem]">
              <div className="h-4 w-full bg-neutral-400/15 rounded-none" />
              <div className="h-4 w-3/4 bg-neutral-400/15 rounded-none" />
            </div>

            {hasOffer && (
              /* Vendedor e local fantasmas */
              <div className="space-y-1 pt-1">
                <div className="h-3 w-32 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
                <div className="h-3 w-24 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
              </div>
            )}

            {/* "Simulado em" fantasma */}
            <div className="h-3 w-40 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
          </div>

          {/* Painel de valor fantasma */}
          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 mt-auto space-y-2">
            <div className="h-3 w-24 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
            <div className="h-6 w-36 bg-neutral-400/15 rounded-none" />
            {Array.from({ length: Math.max(0, rows - 1) }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-3 pt-1">
                <div className="h-3 w-20 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
                <div className="h-3 w-16 bg-neutral-400/15 rounded-none" />
              </div>
            ))}
            {/* Botão fantasma */}
            <div className="h-11 w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-none mt-2" />
          </div>
        </div>
      </div>
    </div>
  );
}
