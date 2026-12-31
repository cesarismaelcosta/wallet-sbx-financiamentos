/**
 * @fileoverview Eventos da FlowCredi — traduz o resultado e o erro de cada ação nas etapas de simulation_events
 * @path supabase/functions/financial-gateway/flowcredi-events.ts
 *
 * Chamado por `simulation-handler.ts`, igual para os três produtos (imóveis, Home Equity e Car Equity):
 * - simular → `simulation_result`;
 * - enviar a proposta → `terms_accepted` (API de Termos) e `proposal_sent` (API de Processos). O processo só é criado com os
 *   termos aceitos, por isso um erro no processo quer dizer que os termos deram certo.
 * O pedido e a gravação do envio são `proposal_requested` e `proposal_saved`, registrados por `simulation-handler.ts`.
 * O que veio da FlowCredi está no resultado (`raw.response`) ou no erro (`detail`), montados por `flowcredi-service.ts`.
 *
 * Histórico:
 * - 31/12/2026: criação (v215).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import type { SimulationResponse } from "../_shared/types.ts";
import { type EventTrail, eventReason } from "../_shared/simulation-events.ts";
import { type FlowAction, isFlowBusinessError } from "./flowcredi-service.ts";

/** Detalhe do erro do envio (`createLead`): etapa que falhou e o que a FlowCredi respondeu. */
type FlowErrorDetail = { terms?: unknown; process?: unknown };

/** Registra as etapas que deram certo. Nenhuma condição encontrada também é resposta normal. */
export function flowResultEvents(events: EventTrail, action: FlowAction, result: SimulationResponse): void {
  if (action !== "LEAD") {
    events.success("flowcredi", "simulation_result", { request: result.raw?.request ?? null, conditions: result.raw?.count ?? null });
    return;
  }
  const response = result.raw?.response as { processoId?: string; status?: number; terms?: unknown } | undefined;
  events.success("flowcredi", "terms_accepted", { response: response?.terms ?? null });
  events.success("flowcredi", "proposal_sent", { http_status: response?.status ?? null, external_operation_id: response?.processoId ?? null });
}

/** Registra a etapa que falhou. Erro de validação é nosso (barrado antes de chamar a FlowCredi). */
export function flowErrorEvents(events: EventTrail, action: FlowAction, err: unknown): void {
  const step = action === "LEAD" ? "proposal_sent" : "simulation_result";
  if (isFlowBusinessError(err)) {
    events.failure("wallet", step, err);
    return;
  }
  const detail = ((err as { detail?: unknown } | null)?.detail ?? {}) as FlowErrorDetail;
  if (action === "LEAD" && detail.terms) {
    events.failure("flowcredi", "terms_accepted", err, { response: detail.terms });
    return;
  }
  if (action === "LEAD" && detail.process) events.success("flowcredi", "terms_accepted");
  const reason = eventReason(err);
  // Chave que falta é erro nosso; sem resposta conhecida, a chamada à FlowCredi não se completou
  events.failure("flowcredi", step, err, detail.process ? { response: detail.process } : undefined, reason === "internal_error" && !/_NOT_CONFIGURED/.test(textOf(err)) ? "partner_error" : reason);
}

/** Mensagem original do erro: no envio ela fica em `detail.message`, porque a do erro é a do cliente. */
const textOf = (err: unknown): string => {
  const e = err as { message?: string; detail?: { message?: string } } | null;
  return `${e?.detail?.message ?? ""} ${e?.message ?? ""}`;
};
