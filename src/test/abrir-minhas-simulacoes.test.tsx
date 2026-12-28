/**
 * @fileoverview Testes de quem abre Minhas simulações: o botão da home e o item do menu do avatar
 * @path src/test/abrir-minhas-simulacoes.test.tsx
 *
 * Cobre `src/routes/produtos.index.lazy.tsx` e `PanelHeader.tsx`: o clique grava a visita e abre a tela no produto; falha
 * ao gravar não impede de abrir; sessão vencida vai ao login. Servidor e navegação simulados, sem rede.
 *
 * Histórico:
 * - 28/12/2026: criado com o `?flow=` de Minhas simulações.
 */
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/produtos.index.lazy";
import { PanelHeader } from "@/features/financial-hub/components/layout/PanelHeader";

const state = vi.hoisted(() => ({ navigate: vi.fn(), orchestrator: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  createLazyFileRoute: () => (options: object) => ({ options }),
  useNavigate: () => state.navigate,
  useRouterState: () => "/produtos",
  Outlet: () => null,
}));
vi.mock("@/integrations/auth/FinancialAuthContext", () => {
  const profile = { name: "Pessoa Teste", login: "login-teste" };
  return { useFinancialAuth: () => ({ sessionToken: "sessao", userProfile: profile, isLoading: false, logout: () => {} }) };
});
vi.mock("@/routes/produtos.lazy", async () => {
  const { createContext } = await import("react");
  return { UserDataContext: createContext({ userData: { login: "login-teste" }, performLogout: () => {}, isVerifying: false }) };
});
vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({ useTheme: () => ({ setTheme: () => {}, resolvedTheme: "light" }) }));
vi.mock("@/services/simulation", () => ({
  fetchSimulationCounts: async () => [
    { product_id: 5, tab: "published", total: 2, current: 2 },
    { product_id: 7, tab: "active", total: 3, current: 3 },
  ],
}));
vi.mock("@/features/financial-hub/core/services/gateway", async (original) => ({
  ...(await original<object>()),
  callOrchestrator: state.orchestrator,
  callOrchestratorConfigs: async () => ({ products: [{ key: "carros", status: "visible" }, { key: "equityCarro", status: "visible" }] }),
}));

const Home = (Route.options as unknown as { component: ComponentType }).component;
let root: Root;
let box: HTMLElement;

/** Clica no botão com o texto (o menu do avatar abre fora da caixa do teste). */
async function click(text: string, index = 0) {
  const button = [...document.querySelectorAll("button")].filter((b) => b.textContent?.includes(text))[index];
  if (!button) throw new Error(`Sem o botão ${text}`);
  await act(async () => { button.click(); });
}
/** Pedido de visita feito ao orquestrador. */
const visit = () => state.orchestrator.mock.calls.at(-1)?.[0];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
  window.history.replaceState(null, "", "/produtos?visit_id=v1&visit_update_id=u1");
  state.navigate.mockReset();
  state.orchestrator.mockReset().mockImplementation(async ({ target_url }: { target_url: string }) => ({ url: `${target_url}${target_url.includes("?") ? "&" : "?"}visit_id=v1&visit_update_id=u2` }));
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("botão Simulações da home", () => {
  it.each([[0, "Veículos"], [1, "Car Equity"]])("botão %i: grava a visita e abre em %s", async (index, flow) => {
    await act(async () => { root.render(<Home />); });
    await click("Simulações", index);
    expect(visit()).toMatchObject({
      action: "VISIT", visit_id: "v1", visit_update_id: "u1",
      target_url: `/produtos/simulacoes?flow=${encodeURIComponent(flow)}`,
      interaction_context: { utm_campaign: "flow_simulacoes" },
    });
    expect(state.navigate).toHaveBeenCalledWith({ to: "/produtos/simulacoes", search: { visit_id: "v1", visit_update_id: "u2", flow } });
  });

  it("falha ao gravar a visita: abre assim mesmo, no produto, com a visita da página", async () => {
    state.orchestrator.mockRejectedValue({ code: "NETWORK_ERROR" });
    await act(async () => { root.render(<Home />); });
    await click("Simulações");
    expect(state.navigate).toHaveBeenCalledWith({ to: "/produtos/simulacoes", search: { visit_id: "v1", visit_update_id: "u1", flow: "Veículos" } });
  });

  it("sessão vencida: não abre a tela (vai para o login do servidor)", async () => {
    state.orchestrator.mockRejectedValue({ code: "SESSION_EXPIRED", fallback_url: "#login" });
    await act(async () => { root.render(<Home />); });
    await click("Simulações");
    expect(state.navigate).not.toHaveBeenCalled();
  });
});

describe("Minhas simulações no menu do avatar", () => {
  it("grava a visita do clique e abre sem flow (o primeiro produto com simulação)", async () => {
    await act(async () => { root.render(<PanelHeader showAuth sessionToken="sessao" userData={{ name: "Pessoa Teste", login: "login-teste" } as never} />); });
    await click("PT");
    await click("Minhas simulações");
    expect(visit()).toMatchObject({ action: "VISIT", action_description: "HEADER_SIMULATIONS_CLICK", target_url: "/produtos/simulacoes", interaction_context: { utm_campaign: "header_simulations_click" } });
    expect(state.navigate).toHaveBeenCalledWith({ to: "/produtos/simulacoes", search: { visit_id: "v1", visit_update_id: "u2" } });
  });
});
