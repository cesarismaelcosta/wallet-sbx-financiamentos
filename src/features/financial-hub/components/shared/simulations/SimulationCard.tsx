/**
 * @fileoverview SimulationCard — card vertical da tela Simulações do cliente (/produtos/simulacoes)
 * @path src/features/financial-hub/components/shared/simulations/SimulationCard.tsx
 *
 * Base visual dos cards de cada produto (`products/<tipo>/<produto>/simulations/`): foto do lote (se houver),
 * título, tags (status da simulação, "Encerrado", "Expirado"), linhas com os valores da simulação, o aviso de valor
 * alterado e o botão "Simular novamente". Cada produto escolhe as linhas; as regras vêm de
 * `simulations/simulation-rules.ts`. Tons neutros e cantos retos, como `CardOfferV` (que não muda por causa disto).
 *
 * Aviso de valor alterado (texto aprovado em 26/12/2026): "Valor atual: R$ X em DD/MM/AAAA HH:MM. O valor pode
 * mudar até o fim do evento."
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { BRL, formatDate } from "@/features/financial-hub/components/shared/formatters";
import { offerValueChanged, type CustomerOffer } from "@/features/financial-hub/simulations/simulation-rules";

/** Uma linha do card: rótulo e valor. Linha sem valor não aparece. */
export interface SimulationCardRow {
  label: string;
  value: ReactNode | null | undefined;
}

/** Propriedades do card base. */
export interface SimulationCardProps {
  title: string;
  /** Foto do lote (miniatura da Superbid). */
  photo?: string | null;
  /** Data e hora da simulação ou da ida ao parceiro. */
  createdAt: string;
  /** Status da simulação (`status_types`), mostrado como tag. */
  statusName?: string | null;
  /** Tag "Encerrado" (lote fora de negócio). */
  closed?: boolean;
  /** Tag "Expirado" (passou a validade). */
  expired?: boolean;
  rows: SimulationCardRow[];
  /** Lote da simulação, para o aviso de valor alterado. */
  offer?: CustomerOffer | null;
  /** Texto curto acima do botão (ex.: tabela de fatores nova no cartão). */
  note?: string | null;
  /** Mostra "Simular novamente". */
  onSimulateAgain?: () => void;
  simulating?: boolean;
  /** Erro da última tentativa, mostrado dentro do card (AGENTS.md §1 item 11). */
  error?: string | null;
}

/** Tag pequena do card. */
function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-700 dark:text-neutral-300 rounded-none">
      {children}
    </span>
  );
}

/** Card vertical de uma simulação. */
export function SimulationCard({ title, photo, createdAt, statusName, closed, expired, rows, offer, note, onSimulateAgain, simulating, error }: SimulationCardProps) {
  const created = formatDate(createdAt);
  const checked = formatDate(offer?.offer_checked_at);
  const visibleRows = rows.filter((row) => row.value !== null && row.value !== undefined && row.value !== "");

  return (
    <article className="flex flex-col border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 rounded-none shadow-xs">
      {photo ? (
        <img src={photo} alt="" loading="lazy" className="h-40 w-full object-cover bg-neutral-100 dark:bg-neutral-900" />
      ) : null}

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {statusName ? <Tag>{statusName}</Tag> : null}
          {closed ? <Tag>Encerrado</Tag> : null}
          {expired ? <Tag>Expirado</Tag> : null}
        </div>

        <h3 className="text-sm font-semibold leading-snug text-neutral-900 dark:text-neutral-100 line-clamp-2">{title}</h3>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
          Simulado em {created.d} {created.h}
        </p>

        {visibleRows.length > 0 && (
          <dl className="space-y-1.5 border-t border-neutral-100 dark:border-neutral-800 pt-3 text-xs">
            {visibleRows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-3">
                <dt className="text-neutral-500 dark:text-neutral-400">{row.label}</dt>
                <dd className="text-right font-medium text-neutral-900 dark:text-neutral-100 tabular-nums">{row.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {offerValueChanged(offer) && offer?.offer_current_value != null && (
          <p className="border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-2 text-[11px] leading-relaxed text-neutral-700 dark:text-neutral-300">
            Valor atual: {BRL(offer.offer_current_value)} em {checked.d} {checked.h}. O valor pode mudar até o fim do evento.
          </p>
        )}

        {note ? <p className="text-[11px] text-neutral-600 dark:text-neutral-400">{note}</p> : null}

        {error ? (
          <p className="border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40 p-2 text-[11px] text-red-700 dark:text-red-300">{error}</p>
        ) : null}

        {onSimulateAgain ? (
          <button
            type="button"
            onClick={onSimulateAgain}
            disabled={simulating}
            className="mt-auto inline-flex h-10 w-full items-center justify-center gap-2 bg-[#2246A7] text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60 rounded-none"
          >
            {simulating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Simular novamente
          </button>
        ) : null}
      </div>
    </article>
  );
}
