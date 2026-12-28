/**
 * @fileoverview Serviço: simulações do cliente logado (Edge Function `sbx-simulation-query`)
 * @path src/services/simulation.ts
 *
 * Chamada GET com a sessão sbX (cookie em produção, `authHeaders()` em DEV) e os cabeçalhos obrigatórios do
 * `registry.ts` (`x-original-url`, `x-auth-fallback-url`), no mesmo padrão de `fetchOffersQuery` (`services/offer.ts`).
 * - `mode: "full"` (`fetchSimulationsPage`: tela /produtos/simulacoes): uma página da seção e da aba pedidas, com a
 *   quantidade de cada produto e aba. Ao abrir a tela, o servidor confere os lotes na Superbid antes de responder;
 *   ao trocar de página, aba ou seção, não.
 * - `mode: "light"` (`fetchSimulationCounts`: botão da home e menu do avatar): só o banco e só as quantidades. A home e
 *   o menu pedem ao mesmo tempo: uma chamada só. A resposta não fica guardada: abrir a home ou outra tela com o menu busca de novo.
 * - `mode: "detail"` (`fetchSimulationDetail`: "Ver detalhes"): condições e parcelas gravadas de uma simulação.
 * Sessão expirada ou ausente: dispara o evento `session_expired`, como os outros serviços.
 *
 * Histórico:
 * - 28/12/2026: a contagem da home e do menu não fica mais guardada por 1 minuto: quem simulava e voltava via o número antigo.
 * - 28/12/2026: selo da aba (`partnership`), nulo quando as simulações dela têm selos diferentes.
 * - 28/12/2026: sem o selo da seção, que a tela não usa mais (o de cada simulação vai no card).
 * - 28/12/2026: selo da seção com o tipo `Partnership`; nulo quando as simulações têm selos diferentes.
 * - 27/12/2026: páginas: `fetchSimulationsPage` no lugar de `fetchSimulationsQuery` e `fetchSimulationCounts` no lugar de
 *   `fetchSimulationsSummary`.
 * - 27/12/2026: `fetchSimulationsSummary` (uma chamada para a home e o menu) e `fetchSimulationDetail`.
 * - 26/12/2026: criação.
 */

import { fetchOptions, authHeaders } from "@/services/session";
import { publicKeyHeaders } from "@/lib/supabase-public-key";
import { ROOT_ROUTE } from "@/config/routes";
import type { BFFErrorResponse } from "@/features/financial-hub/components/shared/types";
import type { FlowConsult } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import type { CustomerSimulation, PartnerRedirect, Partnership, SimulationCount, SimulationTab } from "@/features/financial-hub/simulations/simulation-rules";

/** Página pedida pela tela. */
export interface SimulationsPageQuery {
  /** Produtos de cada seção, em ordem de preferência: vale a primeira em que o cliente tem algo. */
  sections: number[][];
  /** Aba; nula = a primeira com simulação. */
  tab: SimulationTab | null;
  page: number;
  /** Conferir os lotes na Superbid antes de responder (só ao abrir a tela). */
  refresh: boolean;
}

/** Resposta da `sbx-simulation-query` no modo full: uma página. */
export interface SimulationsPage {
  /** Os lotes foram conferidos na Superbid (false = falhou e mostra o que está no banco; null = não foi pedido). */
  offers_refreshed: boolean | null;
  counts: SimulationCount[];
  /** Produtos da seção escolhida. */
  products: number[];
  tab: SimulationTab | null;
  page: number;
  page_size: number;
  /** Total da seção na aba. */
  total: number;
  /** Selo "Parceria com:" da aba, contando todas as páginas; nulo quando as simulações têm selos diferentes. */
  partnership: Partnership | null;
  simulations: CustomerSimulation[];
  partner_redirects: PartnerRedirect[];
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

/** Busca uma página das simulações do cliente logado (tela Minhas simulações). */
export async function fetchSimulationsPage({ sections, tab, page, refresh }: SimulationsPageQuery, { signal }: { signal?: AbortSignal } = {}): Promise<SimulationsPage> {
  const data = await callSimulationQuery<SimulationsPage>(
    {
      mode: "full",
      sections: sections.map((products) => products.join(",")).join(";"),
      page: String(page),
      ...(tab ? { tab } : {}),
      ...(refresh ? {} : { refresh: "0" }),
    },
    signal,
  );
  return {
    offers_refreshed: data.offers_refreshed ?? null,
    counts: data.counts ?? [],
    products: data.products ?? sections[0],
    tab: data.tab ?? null,
    page: data.page ?? 1,
    page_size: data.page_size ?? 24,
    total: data.total ?? 0,
    partnership: data.partnership ?? null,
    simulations: data.simulations ?? [],
    partner_redirects: data.partner_redirects ?? [],
  };
}

/** Pedido de quantidades em andamento, com o login de quem pediu (outro login nunca recebe a resposta dele). */
let pending: { login: string; result: Promise<SimulationCount[]> } | null = null;

/**
 * Quantidades das simulações do cliente logado (`login`), por produto e aba, para a home e o menu do avatar. Os dois
 * pedem ao mesmo tempo e usam a mesma chamada. Depois da resposta, ou da falha, o próximo pedido busca de novo.
 */
export function fetchSimulationCounts(login: string): Promise<SimulationCount[]> {
  if (pending?.login === login) return pending.result;
  const result = callSimulationQuery<{ counts: SimulationCount[] }>({ mode: "light" }).then((data) => data.counts ?? []);
  const entry = { login, result };
  pending = entry;
  const release = () => {
    if (pending === entry) pending = null;
  };
  result.then(release, release);
  return result;
}

/** Condições e parcelas gravadas de uma simulação do cliente logado ("Ver detalhes"). */
export async function fetchSimulationDetail(simulationId: string, { signal }: { signal?: AbortSignal } = {}): Promise<FlowConsult[]> {
  const data = await callSimulationQuery<{ consults: FlowConsult[] }>({ mode: "detail", simulation_id: simulationId }, signal);
  return data.consults ?? [];
}
