// @vitest-environment node
/**
 * @fileoverview Testes dos botões de saída do passo do cartão ("Início" e "Consultar outras ofertas")
 * @path src/test/saida-da-jornada.test.ts
 *
 * Cobre `src/features/financial-hub/core/hooks/useVisitNavigation.ts`: grava a visita antes de sair, mantém o `flow` da
 * lista e, com a sessão vencida, vai para o login dentro do site. React, navegação e gateway são simulados.
 *
 * Histórico:
 * - 27/12/2026: criado com os botões de saída do cartão.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ navigate: vi.fn(), callOrchestrator: vi.fn(), callPublicVisit: vi.fn(), sessionToken: "t" as string | null }));

vi.mock("react", () => ({ useState: (v: unknown) => [v, vi.fn()] }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => state.navigate }));
vi.mock("@/integrations/auth/FinancialAuthContext", () => ({ useFinancialAuth: () => ({ sessionToken: state.sessionToken }) }));
vi.mock("@/features/financial-hub/core/services/fastPathCache", () => ({ setFastPathState: vi.fn() }));
vi.mock("@/features/financial-hub/core/services/gateway", () => ({
  callOrchestrator: state.callOrchestrator,
  callPublicVisit: state.callPublicVisit,
  signinUrlWithoutExpiredNotice: (url: string) => url,
}));

const LIST = `/produtos/ofertas?flow=${encodeURIComponent("Cartão")}`;
let location: { origin: string; search: string; href: string };

/** Clica no botão que leva a `target`. */
const go = async (target: string) => {
  const { useVisitNavigation: load } = await import("@/features/financial-hub/core/hooks/useVisitNavigation");
  await load().go(target, "card_other_offers_click");
};

beforeEach(() => {
  location = { origin: "https://site.com", search: "?visit_id=v1&visit_update_id=u1", href: "https://site.com/parcelamento/cartao?visit_id=v1&visit_update_id=u1" };
  vi.stubGlobal("window", { location });
  [state.navigate, state.callOrchestrator, state.callPublicVisit].forEach((f) => f.mockReset());
  state.sessionToken = "t";
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("saída do passo do cartão", () => {
  it("com login: grava a visita e abre a lista do cartão com a visita nova", async () => {
    state.callOrchestrator.mockResolvedValue({ url: "/produtos/ofertas?visit_id=v1&visit_update_id=u2" });
    await go(LIST);
    expect(state.callOrchestrator.mock.calls[0][0]).toMatchObject({ action: "VISIT", target_url: LIST, visit_id: "v1", visit_update_id: "u1" });
    expect(state.navigate).toHaveBeenCalledWith({ to: "/produtos/ofertas", search: { visit_id: "v1", visit_update_id: "u2", flow: "Cartão" } });
  });

  it("sem login: grava a visita anônima", async () => {
    state.sessionToken = null;
    state.callPublicVisit.mockResolvedValue({ url: "/produtos?visit_id=v9&visit_update_id=u9" });
    await go("/produtos");
    expect(state.callOrchestrator).not.toHaveBeenCalled();
    expect(state.navigate).toHaveBeenCalledWith({ to: "/produtos", search: { visit_id: "v9", visit_update_id: "u9" } });
  });

  it("sessão vencida: vai para o login, sempre dentro do site", async () => {
    state.callOrchestrator.mockRejectedValue({ code: "SESSION_EXPIRED", fallback_url: "https://outro.com/accounts/signin?handoff_token=x" });
    await go("/produtos");
    expect(location.href).toBe("/accounts/signin?handoff_token=x");
    expect(state.navigate).not.toHaveBeenCalled();
  });

  it("falha de rede: fica na página", async () => {
    const before = location.href;
    state.callOrchestrator.mockRejectedValue({ code: "NETWORK_ERROR" });
    await go("/produtos");
    expect(location.href).toBe(before);
    expect(state.navigate).not.toHaveBeenCalled();
  });
});
