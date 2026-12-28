/**
 * @fileoverview Testes da página que exige login: pede o login e volta para o mesmo lugar
 * @path src/test/login-volta-para-a-pagina.test.tsx
 *
 * Cobre o layout `src/routes/produtos.lazy.tsx` em Minhas simulações: sem sessão, com a sessão que a ponte `/gate` gravou,
 * com sessão e sem visita na URL (grava ou pede o login de novo), com a sessão vencida, e ao sair da conta. Sessão e servidor simulados, sem rede.
 *
 * Histórico:
 * - 28/12/2026: logado sem visita e sessão vencida: uma ida só ao login, com a volta.
 * - 28/12/2026: criado com o login que volta para o produto pedido.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProdutosLayOut } from "@/routes/produtos.lazy";

const state = vi.hoisted(() => ({ token: null as string | null, navigate: vi.fn(), signin: vi.fn(), orchestrator: vi.fn(), logout: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  createLazyFileRoute: () => (options: object) => options,
  Outlet: () => <main>página aberta</main>,
  useNavigate: () => state.navigate,
  useRouterState: () => window.location.pathname,
}));
vi.mock("@/integrations/auth/FinancialAuthContext", () => {
  const profile = { name: "Pessoa Teste" };
  const logout = () => state.logout();
  return { useFinancialAuth: () => ({ sessionToken: state.token, userProfile: state.token ? profile : null, isLoading: false, logout }) };
});
vi.mock("@/services/session", () => ({ USE_COOKIE: false, getTokenForPayload: () => null, getDefaultSbxEnvironment: () => "staging" }));
vi.mock("@/features/financial-hub/core/hooks/useHandoffRedeem", () => ({ useHandoffRedeem: () => ({ isExchanging: false, status: "idle", reason: null }) }));
vi.mock("@/features/financial-hub/core/hooks/useOrchestratorHistorySync", () => ({ useOrchestratorHistorySync: () => {} }));
vi.mock("@/features/financial-hub/components/layout/PublicPageSkeletons", () => ({ HomeSkeleton: () => null, OffersSkeleton: () => null }));
vi.mock("@/features/financial-hub/core/services/gateway", async (original) => ({
  ...(await original<object>()),
  callPublicSignin: state.signin,
  callOrchestrator: state.orchestrator,
}));

let root: Root;
let box: HTMLElement;
/** Abre o endereço com o layout. */
async function open(url: string) {
  window.history.replaceState(null, "", url);
  await act(async () => { root.render(<ProdutosLayOut />); });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.token = null;
  state.navigate.mockReset();
  state.signin.mockReset().mockResolvedValue("/accounts/signin?handoff_token=assinado");
  state.orchestrator.mockReset();
  state.logout.mockReset();
  box = document.createElement("div");
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Minhas simulações sem sessão", () => {
  it("pede o login uma vez, com a volta para o mesmo produto e as UTMs", async () => {
    await open("/produtos/simulacoes?flow=Home+Equity&utm_source=superbid&utm_campaign=wallet_minhas_simulacoes");
    expect(state.signin).toHaveBeenCalledTimes(1);
    const back = new URL(state.signin.mock.calls[0][0].target_url, "https://app.invalid");
    expect(back.pathname).toBe("/produtos/simulacoes");
    expect(Object.fromEntries(back.searchParams)).toEqual({ flow: "Home Equity", utm_source: "superbid", utm_campaign: "wallet_minhas_simulacoes" });
    expect(state.navigate).toHaveBeenCalledTimes(1);
    expect(state.navigate).toHaveBeenCalledWith({ to: "/accounts/signin", search: { handoff_token: "assinado" }, replace: true });
    expect(box.textContent).not.toContain("página aberta");
  });

  it("não conseguiu o destino assinado: login simples", async () => {
    state.signin.mockRejectedValue({ code: "NETWORK_ERROR" });
    await open("/produtos/simulacoes?flow=Cart%C3%A3o");
    expect(state.navigate).toHaveBeenCalledWith({ to: "/accounts/signin", replace: true });
  });
});

describe("Minhas simulações com sessão", () => {
  it("vinda da ponte /gate, já com a visita: abre direto, sem login e sem segunda visita", async () => {
    state.token = "sessao";
    await open("/produtos/simulacoes?flow=Ve%C3%ADculos&visit_id=v1&visit_update_id=u1");
    expect(box.textContent).toContain("página aberta");
    expect(state.signin).not.toHaveBeenCalled();
    expect(state.orchestrator).not.toHaveBeenCalled();
    expect(state.navigate).not.toHaveBeenCalled();
  });

  it("sem visita na URL: grava uma, com o produto no destino, e mantém o flow", async () => {
    state.token = "sessao";
    state.orchestrator.mockResolvedValue({ url: "/produtos/simulacoes?visit_id=v2&visit_update_id=u2" });
    await open("/produtos/simulacoes?flow=Seguros&utm_source=superbid");
    expect(state.orchestrator).toHaveBeenCalledTimes(1);
    expect(state.orchestrator.mock.calls[0][0]).toMatchObject({ action: "VISIT", target_url: "/produtos/simulacoes?flow=Seguros", interaction_context: { utm_source: "superbid" } });
    expect(state.navigate.mock.calls[0][0]).toMatchObject({ to: "/produtos/simulacoes", search: { visit_id: "v2", visit_update_id: "u2", flow: "Seguros" } });
  });

  it.each([
    ["logado sem visita na URL", { code: "PROFILE_UNAVAILABLE", status: 400 }, "assinado"],
    ["sessão vencida", { code: "SESSION_EXPIRED", status: 401, fallback_url: "/accounts/signin?handoff_token=do-servidor" }, "do-servidor"],
  ])("%s: apaga a sessão e vai uma vez só ao login, com a volta", async (_caso, erro, token) => {
    state.token = "sessao";
    state.orchestrator.mockRejectedValue(erro);
    // Como no site: sem a sessão, o layout é desenhado de novo antes de sair da página
    state.logout.mockImplementation(() => {
      state.token = null;
      queueMicrotask(() => root.render(<ProdutosLayOut />));
    });
    await open("/produtos/simulacoes?flow=Seguros");
    await act(async () => { await Promise.resolve(); });
    expect(state.logout).toHaveBeenCalledTimes(1);
    expect(state.navigate.mock.calls.map(([to]) => to)).toEqual([{ to: "/accounts/signin", search: { handoff_token: token }, replace: true }]);
  });

  it("saiu da conta na página: login simples, sem pedir a volta", async () => {
    state.token = "sessao";
    await open("/produtos/simulacoes?visit_id=v1&visit_update_id=u1");
    state.token = null;
    await act(async () => { root.render(<ProdutosLayOut />); });
    expect(state.signin).not.toHaveBeenCalled();
    expect(state.navigate).toHaveBeenCalledWith({ to: "/accounts/signin", replace: true });
  });
});
