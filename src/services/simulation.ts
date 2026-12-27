/**
 * @fileoverview Serviço: simulações do cliente logado (Edge Function `sbx-simulation-query`)
 * @path src/services/simulation.ts
 *
 * Chamada GET com a sessão sbX (cookie em produção, `authHeaders()` em DEV) e os cabeçalhos obrigatórios do
 * `registry.ts` (`x-original-url`, `x-auth-fallback-url`), no mesmo padrão de `fetchOffersQuery` (`services/offer.ts`).
 * - `mode: "full"` (tela /produtos/simulacoes): o servidor confere os lotes na Superbid antes de responder.
 * - `mode: "light"` (`fetchSimulationsSummary`: botão da home e menu do avatar): só o banco e só o resumo para
 *   contar. A home e o menu pedem ao mesmo tempo: uma chamada só, guardada por 1 minuto.
 * - `mode: "detail"` (`fetchSimulationDetail`: "Ver detalhes"): condições e parcelas gravadas de uma simulação.
 * Sessão expirada ou ausente: dispara o evento `session_expired`, como os outros serviços.
 *
 * Histórico:
 * - 27/12/2026: `fetchSimulationsSummary` (uma chamada para a home e o menu) e `fetchSimulationDetail`.
 * - 26/12/2026: criação.
 */

import { fetchOptions, authHeaders } from "@/services/session";
import { publicKeyHeaders } from "@/lib/supabase-public-key";
import { ROOT_ROUTE } from "@/config/routes";
import type { BFFErrorResponse } from "@/features/financial-hub/components/shared/types";
import type { FlowConsult } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import type { CustomerSimulation, PartnerRedirect, SimulationSummary } from "@/features/financial-hub/simulations/simulation-rules";

/** Resposta da `sbx-simulation-query` no modo full. */
export interface SimulationsQueryResult {
  /** Os lotes foram conferidos na Superbid nesta chamada (false = mostra o que está no banco). */
  offers_refreshed: boolean;
  simulations: CustomerSimulation[];
  partner_redirects: PartnerRedirect[];
}

/** Resposta no modo light. */
export interface SimulationsSummaryResult {
  simulations: SimulationSummary[];
  partner_redirects: SimulationSummary[];
}

/** Chama a `sbx-simulation-query` e devolve os dados. Erro no formato dos outros serviços (`BFFErrorResponse`). */
async function callSimulationQuery<T extends object>(query: Record<string, string>, signal?: AbortSignal): Promise<Partial<T>> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const url = `${supabaseUrl}/functions/v1/sbx-simulation-query?${new URLSearchParams(query)}`;
  const currentUrl = typeof window !== "undefined" ? window.location.href : "/";
  const loginFallbackUrl = `/accounts/signin?redirect_uri=${encodeURIComponent(currentUrl)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      signal,
      ...fetchOptions,
      headers: {
        ...publicKeyHeaders(),
        "Content-Type": "application/json",
        Accept: "application/json",
        ...authHeaders(),
        "x-original-url": currentUrl,
        "x-auth-fallback-url": loginFallbackUrl,
      },
    });
  } catch (caught) {
    if ((caught as Error)?.name === "AbortError") throw caught;
    throw { success: false, code: "NETWORK_ERROR", message: "Falha de conexão. Verifique sua internet.", fallback_url: ROOT_ROUTE } as BFFErrorResponse;
  }

  const body = (await response.json().catch(() => null)) as (Partial<T> & Partial<BFFErrorResponse> & { data?: Partial<T> }) | null;
  const data = body?.data ?? body;

  if (!response.ok || !data || (data as { success?: boolean }).success === false) {
    const error: BFFErrorResponse = {
      success: false,
      code: body?.code || (data as BFFErrorResponse | null)?.code || `HTTP_${response.status}`,
      message: body?.message || `HTTP ${response.status}`,
      fallback_url: body?.fallback_url || ROOT_ROUTE,
    };
    if ((error.code === "SESSION_EXPIRED" || error.code === "UNAUTHORIZED") && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("session_expired"));
    }
    throw error;
  }
  return data as Partial<T>;
}

/** Busca as simulações do cliente logado (tela Minhas simulações). */
export async function fetchSimulationsQuery({ signal }: { signal?: AbortSignal } = {}): Promise<SimulationsQueryResult> {
  const data = await callSimulationQuery<SimulationsQueryResult>({ mode: "full" }, signal);
  return {
    offers_refreshed: Boolean(data.offers_refreshed),
    simulations: data.simulations ?? [],
    partner_redirects: data.partner_redirects ?? [],
  };
}

/** Resumo já pedido, com o login de quem pediu (outro login nunca recebe o resumo guardado). */
let summary: { login: string; at: number; result: Promise<SimulationsSummaryResult> } | null = null;
const SUMMARY_TTL_MS = 60 * 1000;

/**
 * Resumo das simulações do cliente logado (`login`), para a home e o menu do avatar. Os dois usam a mesma chamada,
 * que vale por 1 minuto (a função aceita 10 por minuto por IP). Falha não fica guardada.
 */
export function fetchSimulationsSummary(login: string): Promise<SimulationsSummaryResult> {
  if (summary && summary.login === login && Date.now() - summary.at < SUMMARY_TTL_MS) return summary.result;
  const result = callSimulationQuery<SimulationsSummaryResult>({ mode: "light" }).then((data) => ({
    simulations: data.simulations ?? [],
    partner_redirects: data.partner_redirects ?? [],
  }));
  const entry = { login, at: Date.now(), result };
  summary = entry;
  result.catch(() => {
    if (summary === entry) summary = null;
  });
  return result;
}

/** Condições e parcelas gravadas de uma simulação do cliente logado ("Ver detalhes"). */
export async function fetchSimulationDetail(simulationId: string, { signal }: { signal?: AbortSignal } = {}): Promise<FlowConsult[]> {
  const data = await callSimulationQuery<{ consults: FlowConsult[] }>({ mode: "detail", simulation_id: simulationId }, signal);
  return data.consults ?? [];
}
