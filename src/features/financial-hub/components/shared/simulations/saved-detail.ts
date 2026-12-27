/**
 * @fileoverview Leitura do "Ver detalhes" das simulações da FlowCredi (tela Minhas simulações)
 * @path src/features/financial-hub/components/shared/simulations/saved-detail.ts
 *
 * `useSavedDetail`: lê as condições gravadas pela `sbx-simulation-query` (modo `detail`), uma vez por card.
 * `savedDetailOf`: escolhe a condição que abre o painel, as outras opções e as parcelas gravadas.
 * O painel e o link estão em `SavedDetailSheet.tsx`. Conferido em `src/test/simulacoes-cliente.test.ts`.
 *
 * Histórico:
 * - 27/12/2026: as opções do painel seguem a ordem das caixas do card (`sortForPanel`).
 * - 27/12/2026: abre na opção marcada no card de Home e Car Equity.
 * - 27/12/2026: criação.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { FlowCondition, FlowConsult, FlowParcela, FlowProduct } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { fetchSimulationDetail } from "@/services/simulation";
import { sortForPanel } from "./condition-options";

/** Estado do "Ver detalhes" de um card. */
export interface SavedDetailState {
  open: boolean;
  loading: boolean;
  error: string | null;
  consults: FlowConsult[];
  show: () => void;
  close: () => void;
}

/** Lê as condições gravadas na primeira vez que o cliente pede e abre o painel quando chegam. */
export function useSavedDetail(simulationId: string): SavedDetailState {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consults, setConsults] = useState<FlowConsult[]>([]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  /** Abre o painel; na primeira vez, busca o que foi gravado. */
  const show = useCallback(() => {
    if (loading) return;
    if (consults.length > 0) {
      setOpen(true);
      return;
    }
    controller.current = new AbortController();
    const { signal } = controller.current;
    setLoading(true);
    setError(null);
    fetchSimulationDetail(simulationId, { signal })
      .then((list) => {
        if (list.length === 0) {
          setError("Não há detalhes gravados para esta simulação.");
          return;
        }
        setConsults(list);
        setOpen(true);
      })
      .catch(() => {
        if (!signal.aborted) setError("Não foi possível abrir os detalhes. Tente de novo.");
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
  }, [consults.length, loading, simulationId]);

  return { open, loading, error, consults, show, close: useCallback(() => setOpen(false), []) };
}

/**
 * Condição que abre o painel, as outras do mesmo banco e as parcelas gravadas de cada uma. `conditionId`: a opção marcada
 * no card de Home e Car Equity (`idProduto`), que abre primeiro. `product` define a ordem das opções.
 */
export function savedDetailOf(consults: FlowConsult[], bank: string | null, product: FlowProduct, conditionId: string | null = null) {
  const list = consults.filter((c) => c.details && (!bank || c.details.banco === bank));
  const main = (conditionId ? list.find((c) => c.details?.idProduto === conditionId) : null) ?? list.find((c) => c.is_selected) ?? list[0] ?? null;
  const schedules: Record<string, FlowParcela[]> = {};
  for (const c of list) {
    if (c.details && c.installment_schedule?.length) {
      schedules[`${c.details.idProduto}|${c.details.seguradora?.id ?? ""}`] = c.installment_schedule;
    }
  }
  return {
    main,
    schedules,
    // Mesma ordem do passo de ofertas. Imóveis: Padrão (Balcão) primeiro, depois da menor taxa para a maior
    options: sortForPanel(list.map((c) => c.details as FlowCondition), product),
  };
}
