/**
 * @fileoverview Serviço: simulações do cliente logado (Edge Function `sbx-simulation-query`)
 * @path src/services/simulation.ts
 *
 * Chamada GET com a sessão sbX (cookie em produção, `authHeaders()` em DEV) e os cabeçalhos obrigatórios do
 * `registry.ts` (`x-original-url`, `x-auth-fallback-url`), no mesmo padrão de `fetchOffersQuery` (`services/offer.ts`).
 * - `mode: "full"` (tela /produtos/simulacoes): o servidor confere os lotes na Superbid antes de responder.
 * - `mode: "light"` (botão "Minhas simulações" da home): só o banco.
 * Sessão expirada ou ausente: dispara o evento `session_expired`, como os outros serviços.
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { fetchOptions, authHeaders } from "@/services/session";
import { publicKeyHeaders } from "@/lib/supabase-public-key";
import { ROOT_ROUTE } from "@/config/routes";
import type { BFFErrorResponse } from "@/features/financial-hub/components/shared/types";
import type { CustomerSimulation, PartnerRedirect } from "@/features/financial-hub/simulations/simulation-rules";

/** Resposta da `sbx-simulation-query`. */
export interface SimulationsQueryResult {
  mode: "full" | "light";
  /** Os lotes foram conferidos na Superbid nesta chamada (false = mostra o que está no banco). */
  offers_refreshed: boolean;
  simulations: CustomerSimulation[];
  partner_redirects: PartnerRedirect[];
}

/** Busca as simulações do cliente logado. */
export async function fetchSimulationsQuery(
  mode: "full" | "light",
  { signal, originUrl }: { signal?: AbortSignal; originUrl?: string } = {},
): Promise<SimulationsQueryResult> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const url = `${supabaseUrl}/functions/v1/sbx-simulation-query?mode=${mode}`;
  const currentUrl = originUrl || (typeof window !== "undefined" ? window.location.href : "/");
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

  const body = (await response.json().catch(() => null)) as (Partial<SimulationsQueryResult> & Partial<BFFErrorResponse> & { data?: Partial<SimulationsQueryResult> }) | null;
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

  return {
    mode: data.mode === "light" ? "light" : "full",
    offers_refreshed: Boolean(data.offers_refreshed),
    simulations: data.simulations ?? [],
    partner_redirects: data.partner_redirects ?? [],
  };
}
