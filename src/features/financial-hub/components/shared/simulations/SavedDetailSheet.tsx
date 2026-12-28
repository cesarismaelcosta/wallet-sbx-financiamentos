/**
 * @fileoverview SavedDetailSheet — "Ver detalhes" das simulações da FlowCredi (tela Minhas simulações)
 * @path src/features/financial-hub/components/shared/simulations/SavedDetailSheet.tsx
 *
 * Abre o mesmo painel do passo de ofertas (`DetailSheet`) com as condições e parcelas gravadas na simulação, lidas
 * pela `sbx-simulation-query` (modo `detail`). Não simula de novo, não chama o parceiro e não grava nada.
 * A leitura (uma vez por card) está em `saved-detail.ts`; aqui ficam o painel e o link.
 * Imóveis: condições do banco escolhido no carrossel. Home e Car Equity: todas (são produtos da própria FlowCredi),
 * aberto na opção marcada no card.
 *
 * Histórico:
 * - 28/12/2026: aviso de erro no padrão do painel da oferta (ícone e texto neutro), sem texto vermelho.
 * - 27/12/2026: opções do painel na mesma ordem das caixas do card.
 * - 27/12/2026: Home e Car Equity abrem na opção marcada no card.
 * - 27/12/2026: "Ver detalhes" carregando com a linha azul girando em volta (mesmo efeito do DetailSheet).
 * - 27/12/2026: criação. Antes o "Ver detalhes" refazia a simulação no parceiro.
 */

import { TriangleAlert } from "lucide-react";
import { DetailSheet } from "@/features/financial-hub/components/shared/flowcredi/DetailSheet";
import type { FlowProduct, FlowWizardData } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import type { CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";
import { savedDetailOf, type SavedDetailState } from "./saved-detail";

/** Painel lateral com o que foi gravado na simulação. `bank`: banco do carrossel (imóveis) ou null para todos. */
export function SavedDetailSheet({
  simulation,
  product,
  bank,
  conditionId,
  detail,
}: {
  simulation: CustomerSimulation;
  product: FlowProduct;
  bank: string | null;
  /** Home e Car Equity: opção marcada no card (`idProduto`), em que o painel abre. */
  conditionId?: string | null;
  detail: SavedDetailState;
}) {
  const { main, options, schedules } = savedDetailOf(detail.consults, bank, product, conditionId);
  if (!detail.open || !main?.details) return null;
  // Valor do bem com que a simulação foi feita (imóvel ou veículo)
  const propertyValue = Number(main.requested_value ?? simulation.requested_value ?? simulation.offer?.offer_value ?? 0);
  return (
    <DetailSheet
      open
      onOpenChange={(open) => !open && detail.close()}
      condition={main.details}
      schedule={main.installment_schedule ?? []}
      options={options}
      knownSchedules={schedules}
      inputs={{
        requested_value: Number(main.financed_amount ?? simulation.financed_amount ?? 0),
        installments: Number(main.installments ?? simulation.installments ?? 0),
        monthly_income: 0,
      }}
      data={{ flowProduct: product } as FlowWizardData}
      propertyValue={propertyValue}
      savedOnly
    />
  );
}

/** Link "Ver detalhes →" dos cards, com o aviso quando a leitura falha. */
export function SavedDetailLink({ detail }: { detail: SavedDetailState }) {
  return (
    <div className="mt-2 text-center">
      <button
        type="button"
        onClick={detail.show}
        disabled={detail.loading}
        className={`relative overflow-hidden rounded-none px-3 py-1.5 text-xs font-semibold text-[#2246A7] disabled:cursor-wait dark:text-blue-400 ${
          detail.loading ? "bg-[#EEF3FC] dark:bg-neutral-800" : "hover:underline"
        }`}
      >
        {/* Carregando: a mesma linha azul girando em volta do painel de condições (DetailSheet) */}
        {detail.loading && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-[150%] animate-spin [animation-duration:1.4s] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_250deg,#2246A7_360deg)]"
            />
            <span aria-hidden="true" className="pointer-events-none absolute inset-[2px] bg-[#EEF3FC] dark:bg-neutral-800" />
          </>
        )}
        <span className="relative">{detail.loading ? "Carregando…" : "Ver detalhes →"}</span>
      </button>
      {detail.error && (
        <p role="alert" className="mt-1 flex items-center gap-1.5 text-[12px] text-neutral-600 dark:text-neutral-300">
          <TriangleAlert size={14} strokeWidth={1.5} className="shrink-0" /> {detail.error}
        </p>
      )}
    </div>
  );
}
