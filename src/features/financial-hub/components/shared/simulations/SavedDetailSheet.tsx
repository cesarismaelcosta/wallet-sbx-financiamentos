/**
 * @fileoverview SavedDetailSheet — "Ver detalhes" das simulações da FlowCredi (tela Minhas simulações)
 * @path src/features/financial-hub/components/shared/simulations/SavedDetailSheet.tsx
 *
 * Abre o mesmo painel do passo de ofertas (`DetailSheet`) com as condições e parcelas gravadas na simulação, lidas
 * pela `sbx-simulation-query` (modo `detail`). Não simula de novo, não chama o parceiro e não grava nada.
 * A leitura (uma vez por card) está em `saved-detail.ts`; aqui ficam o painel e o link.
 * Imóveis: condições do banco escolhido no carrossel. Home e Car Equity: todas (são produtos da própria FlowCredi).
 *
 * Histórico:
 * - 27/12/2026: criação. Antes o "Ver detalhes" refazia a simulação no parceiro.
 */

import { DetailSheet } from "@/features/financial-hub/components/shared/flowcredi/DetailSheet";
import type { FlowProduct, FlowWizardData } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import type { CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";
import { savedDetailOf, type SavedDetailState } from "./saved-detail";

/** Painel lateral com o que foi gravado na simulação. `bank`: banco do carrossel (imóveis) ou null para todos. */
export function SavedDetailSheet({
  simulation,
  product,
  bank,
  detail,
}: {
  simulation: CustomerSimulation;
  product: FlowProduct;
  bank: string | null;
  detail: SavedDetailState;
}) {
  const { main, options, schedules } = savedDetailOf(detail.consults, bank);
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
        className="text-xs font-semibold text-[#2246A7] hover:underline disabled:cursor-wait disabled:opacity-70 dark:text-blue-400"
      >
        {detail.loading ? "Carregando…" : "Ver detalhes →"}
      </button>
      {detail.error && <p className="mt-1 text-[11px] text-red-700 dark:text-red-300">{detail.error}</p>}
    </div>
  );
}
