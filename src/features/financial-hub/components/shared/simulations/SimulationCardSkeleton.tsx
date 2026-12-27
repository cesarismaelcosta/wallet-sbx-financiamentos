/**
 * @fileoverview SimulationCardSkeleton — esqueleto do card de simulação (tela /produtos/simulacoes)
 * @path src/features/financial-hub/components/shared/simulations/SimulationCardSkeleton.tsx
 *
 * Espelha a estrutura do `SimulationCard` em modo fantasma (pulse), no mesmo padrão do `CardOfferVSkeleton`
 * das ofertas, para não haver salto visual no carregamento. Cada produto tem seu próprio skeleton em
 * `products/<tipo>/<produto>/simulations/`, que só escolhe se há foto e quantas linhas, como os cards reais.
 * Acompanha o card real: horizontal no desktop (foto · dados · valores) e vertical no celular e no tablet — um só
 * componente responsivo cobre os dois (o "espelho horizontal" e o "vertical").
 * Tons fixos do Tailwind (imune ao tema global; `dark:` só dentro de um wrapper `.dark`), igual ao de ofertas.
 *
 * Histórico:
 * - 27/12/2026: vertical também no tablet e coluna de valores com a largura do card real (360 px).
 * - 26/12/2026: horizontal no desktop / vertical no celular, acompanhando o novo card (foto à esquerda, valores à direita).
 * - 26/12/2026: criação.
 */

/** Esqueleto base: `hasOffer` desenha a foto; `rows` é quantas linhas de valor mostrar. Horizontal no desktop. */
export function SimulationCardSkeleton({
  hasOffer = true,
  rows = 4,
}: {
  hasOffer?: boolean;
  rows?: number;
}) {
  return (
    <div className="flex animate-pulse flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900 lg:min-h-[200px] lg:flex-row">
      {/* Foto fantasma — topo no celular e no tablet, esquerda no desktop */}
      {hasOffer && (
        <div className="relative h-44 w-full shrink-0 overflow-hidden bg-neutral-100 dark:bg-neutral-800 lg:h-auto lg:w-56 xl:w-72">
          <div className="absolute left-2 top-2 h-5 w-20 rounded-none bg-neutral-400/25" />
          <div className="absolute bottom-2 left-2 h-5 w-32 rounded-none bg-neutral-900/20" />
        </div>
      )}

      {/* Meio — modalidade, lote/oferta, título */}
      <div className="flex min-w-0 flex-1 flex-col gap-2 px-4 py-4 md:px-5">
        {hasOffer && (
          <div className="flex items-center justify-between">
            <div className="h-5 w-28 rounded-none border border-neutral-200 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800" />
            <div className="h-5 w-5 rounded-none bg-neutral-400/15" />
          </div>
        )}
        {hasOffer && <div className="h-3 w-32 rounded-none bg-neutral-100 dark:bg-neutral-800" />}
        <div className="h-4 w-3/4 rounded-none bg-neutral-400/15" />
        <div className="h-4 w-1/2 rounded-none bg-neutral-400/15" />
        {!hasOffer && <div className="h-3 w-40 rounded-none bg-neutral-100 dark:bg-neutral-800" />}
      </div>

      {/* Direita — valores e botão */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-neutral-200 p-4 dark:border-neutral-800 lg:w-[360px] lg:border-l lg:border-t-0">
        <div className="h-3 w-24 rounded-none bg-neutral-100 dark:bg-neutral-800" />
        <div className="h-6 w-36 rounded-none bg-neutral-400/15" />
        {Array.from({ length: Math.max(0, rows - 1) }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 pt-1">
            <div className="h-3 w-20 rounded-none bg-neutral-100 dark:bg-neutral-800" />
            <div className="h-3 w-16 rounded-none bg-neutral-400/15" />
          </div>
        ))}
        {/* Botão fantasma */}
        <div className="mt-auto h-11 w-full rounded-none border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900" />
      </div>
    </div>
  );
}
