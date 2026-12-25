// @vitest-environment node
/**
 * @fileoverview Testes da saída para o parceiro (Seguro Auto) e para o WhatsApp: registro antes de abrir
 * @path src/test/seguro-saida-parceiro.test.ts
 *
 * Cobre `src/features/financial-hub/core/hooks/useNavigation.ts` (`useNavigation`, `NAVIGATION_INTENTS`), usado pelo
 * Step1PartnersPanel do Seguro Auto e pelo botão de WhatsApp de todas as jornadas. React, a jornada (WizardProvider),
 * o orquestrador e o navegador são simulados: o teste confere o que é gravado e para onde o cliente vai.
 *
 * Histórico:
 * - 25/12/2026: criado (estratégia de testes, Seguros, que não tinha teste).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ callOrchestrator: vi.fn(), wizardData: { visit_id: "v-1", offer_id: 10 } as Record<string, unknown> }));

vi.mock("react", () => ({ useState: (v: unknown) => [v, vi.fn()] }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({ useWizard: () => ({ state: { data: state.wizardData } }) }));
vi.mock("@/features/financial-hub/core/services/gateway", () => ({ callOrchestrator: state.callOrchestrator }));

type Intent = { action: string; action_description: string; target: string };
type M = {
  NAVIGATION_INTENTS: Record<"REDIRECT_PARTNER_PAGE" | "REDIRECT_PARTNER_WHATSAPP", Intent>;
  useNavigation: () => { handleRedirect: (intent: Intent, url?: string, consents?: Record<string, unknown>[]) => Promise<unknown> };
};
/** Carrega o hook de saída para o parceiro e o WhatsApp. */
const load = async () => (await import(/* @vite-ignore */ "@/features/financial-hub/core/hooks/useNavigation")) as M;

let open: ReturnType<typeof vi.fn>;
let location: { origin: string; pathname: string; search: string; href: string };

beforeEach(() => {
  open = vi.fn();
  location = { origin: "https://servicosfinanceiros.sbxos.com", pathname: "/seguros/auto", search: "?visit_id=v-url", href: "" };
  vi.stubGlobal("window", { open, location });
  state.callOrchestrator.mockReset();
  state.wizardData = { visit_id: "v-1", offer_id: 10 };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("NAVIGATION_INTENTS", () => {
  it("página do parceiro na mesma aba (REDIRECT); WhatsApp em aba nova (CONTACT)", async () => {
    const { NAVIGATION_INTENTS } = await load();
    expect(NAVIGATION_INTENTS.REDIRECT_PARTNER_PAGE).toMatchObject({ action: "REDIRECT", target: "_self" });
    expect(NAVIGATION_INTENTS.REDIRECT_PARTNER_WHATSAPP).toMatchObject({ action: "CONTACT", target: "_blank" });
  });
});

describe("handleRedirect", () => {
  it("grava no orquestrador (visita, ação, destino e aceites) e só depois abre a página do parceiro", async () => {
    const { NAVIGATION_INTENTS, useNavigation } = await load();
    const order: string[] = [];
    state.callOrchestrator.mockImplementation(async () => order.push("gravou"));
    open.mockImplementation(() => order.push("abriu"));
    const consents = [{ consent_id: 3, acceptedConsents: true }];

    await useNavigation().handleRedirect(NAVIGATION_INTENTS.REDIRECT_PARTNER_PAGE, "https://seguradora.com/cotar", consents);

    expect(order).toEqual(["gravou", "abriu"]);
    const [payload, method] = state.callOrchestrator.mock.calls[0];
    expect(method).toBe("POST");
    expect(payload).toMatchObject({
      visit_id: "v-1", offer_id: 10, action: "REDIRECT", action_description: "REDIRECT_PARTNER_PAGE",
      target_url: "https://seguradora.com/cotar", origin_url: "https://servicosfinanceiros.sbxos.com/seguros/auto", consents,
    });
    expect(open).toHaveBeenCalledWith("https://seguradora.com/cotar", "_self");
  });

  it("sem visit_id na jornada, usa o da URL", async () => {
    const { NAVIGATION_INTENTS, useNavigation } = await load();
    state.wizardData = {};
    await useNavigation().handleRedirect(NAVIGATION_INTENTS.REDIRECT_PARTNER_WHATSAPP, "https://wa.me/551199999999");
    expect(state.callOrchestrator.mock.calls[0][0]).toMatchObject({ visit_id: "v-url", action: "CONTACT" });
    expect(open).toHaveBeenCalledWith("https://wa.me/551199999999", "_blank");
  });

  it("se a gravação falhar, o cliente não sai da página e o erro volta para a tela", async () => {
    const { NAVIGATION_INTENTS, useNavigation } = await load();
    state.callOrchestrator.mockRejectedValue({ code: "NETWORK", message: "falhou" });
    await expect(useNavigation().handleRedirect(NAVIGATION_INTENTS.REDIRECT_PARTNER_PAGE, "https://seguradora.com")).rejects.toMatchObject({ code: "NETWORK" });
    expect(open).not.toHaveBeenCalled();
  });

  it("sessão vencida: vai para o login que o servidor mandou, sempre dentro do nosso site", async () => {
    const { NAVIGATION_INTENTS, useNavigation } = await load();
    state.callOrchestrator.mockRejectedValue({ code: "SESSION_EXPIRED", fallback_url: "https://golpe.com/accounts/signin?x=1" });
    void useNavigation().handleRedirect(NAVIGATION_INTENTS.REDIRECT_PARTNER_PAGE, "https://seguradora.com");
    await vi.waitFor(() => expect(location.href).toBe("/accounts/signin?x=1"));
    expect(open).not.toHaveBeenCalled();
  });
});
