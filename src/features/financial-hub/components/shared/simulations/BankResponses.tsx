/**
 * @fileoverview BankResponses — resposta de cada banco à proposta enviada (tela Minhas simulações)
 * @path src/features/financial-hub/components/shared/simulations/BankResponses.tsx
 *
 * Um banco por linha, com o nosso status (`status_types`), a partir do último aviso da FlowCredi
 * (`bank_responses` da RPC `get_customer_simulations`). O motivo da recusa não aparece para o cliente.
 * Usado nos cards de Imóveis, Home Equity e Car Equity. Sem resposta, não mostra nada.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */

import type { BankResponse } from "@/features/financial-hub/simulations/simulation-rules";

/** Lista "banco · status" das respostas à proposta. */
export function BankResponses({ responses }: { responses?: BankResponse[] | null }) {
  const items = (responses ?? []).filter((r) => r.bank && r.status_name);
  if (items.length === 0) return null;
  return (
    <div className="mt-2 border-t border-neutral-200 pt-2 dark:border-neutral-800">
      <div className="mb-1 text-[10px] font-normal text-neutral-500 dark:text-neutral-400">Resposta dos bancos</div>
      <dl className="space-y-1 text-xs">
        {items.map((r, i) => (
          <div key={`${r.bank}-${i}`} className="flex items-baseline justify-between gap-3">
            <dt className="text-neutral-500 dark:text-neutral-400">{r.bank}</dt>
            <dd className="text-right font-medium text-neutral-900 dark:text-neutral-100">{r.status_name}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
