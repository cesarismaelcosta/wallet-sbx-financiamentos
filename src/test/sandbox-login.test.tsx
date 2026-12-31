/**
 * @fileoverview Testes da tela de login do Sandbox: ambiente escolhido (Stage ou Produção)
 * @path src/test/sandbox-login.test.tsx
 *
 * Cobre `src/routes/backoffice.sandbox.lazy.tsx` sem login: o ambiente aparece uma vez, no seletor, e continua o mesmo
 * quando o token da Superbid vence. Sem rede: a sessão, as ofertas e o banco são simulados. O login de verdade não é testado aqui.
 *
 * Histórico:
 * - 30/12/2026: ambiente fixo pelo `.env`: sem a escolha (v212).
 * - 28/12/2026: criado ao tirar a etiqueta STAGE repetida.
 */
import { act, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/backoffice.sandbox.lazy";

const state = vi.hoisted(() => ({ logout: vi.fn(), fetchOffer: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ createLazyFileRoute: () => (options: object) => ({ options }), useNavigate: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/integrations/auth/FinancialAuthContext", () => ({
  FinancialAuthProvider: ({ children }: { children: ReactNode }) => children,
  useFinancialAuth: () => ({ sessionToken: null, userProfile: null, isLoading: false, login: vi.fn(), logout: state.logout }),
}));
vi.mock("@/services/offer", () => ({ fetchOfferDetails: state.fetchOffer, fetchOffersQuery: state.fetchOffer }));
vi.mock("@/services/event", () => ({ fetchEventDetails: state.fetchOffer }));
vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeToggle", () => ({ ThemeToggle: () => null }));

const Sandbox = (Route as unknown as { options: { component: ComponentType } }).options.component;
let root: Root;
let box: HTMLElement;

/** Abre a tela do Sandbox. */
const open = () => act(async () => { root.render(<Sandbox />); });
/** Botões do seletor com o texto pedido. */
const button = (label: string) => [...box.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
/** Ambiente marcado no seletor. */
const marked = () => ["STAGE", "PRODUÇÃO"].filter((label) => button(label).className.includes("shadow-sm"));
/** Quantas vezes o texto aparece sozinho num elemento. */
const times = (label: string) => [...box.querySelectorAll("*")].filter((e) => e.children.length === 0 && e.textContent?.trim() === label).length;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("VITE_SBX_ENVIRONMENT", ""); // Sem depender do .env do ambiente
  sessionStorage.clear();
  state.logout.mockReset();
  state.fetchOffer.mockReset();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("login do Sandbox: ambiente", () => {
  it("Stage e Produção aparecem uma vez cada, no seletor, e a escolha fica guardada na aba", async () => {
    sessionStorage.setItem("sandbox_active_env", "staging");
    await open();
    expect(marked()).toEqual(["STAGE"]);
    expect(times("STAGE")).toBe(1);
    await act(async () => button("PRODUÇÃO").click());
    expect(marked()).toEqual(["PRODUÇÃO"]);
    expect(times("STAGE")).toBe(1);
    expect(sessionStorage.getItem("sandbox_active_env")).toBe("production");
  });

  it.each([["staging", "STAGE"], ["production", "PRODUÇÃO"]])("token vencido em %s: volta ao login no mesmo ambiente, sem o token", async (env, label) => {
    sessionStorage.setItem("sandbox_active_env", env);
    sessionStorage.setItem("access_token_sbx", `teste.${btoa(JSON.stringify({ exp: 1 }))}.teste`);
    await open();
    expect(state.logout).toHaveBeenCalled();
    expect(state.fetchOffer).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("access_token_sbx")).toBeNull();
    expect(marked()).toEqual([label]);
    expect(sessionStorage.getItem("sandbox_active_env")).toBe(env);
  });

  it("com VITE_SBX_ENVIRONMENT preenchida (produção): sem a escolha, e o ambiente guardado na aba não vale", async () => {
    vi.stubEnv("VITE_SBX_ENVIRONMENT", "production");
    sessionStorage.setItem("sandbox_active_env", "staging");
    await open();
    expect(button("STAGE")).toBeUndefined();
    expect(button("PRODUÇÃO")).toBeUndefined();
    expect(box.querySelector("input[type=password]")).not.toBeNull();
    expect(sessionStorage.getItem("sandbox_active_env")).toBe("production");
  });
});
