/**
 * @fileoverview Testes dos botões do passo do cartão durante o carregamento
 * @path src/test/botoes-no-skeleton-do-cartao.test.tsx
 *
 * Cobre `card/steps/Step1Simulation.tsx`: enquanto a simulação não chega, "Início" e "Consultar outras ofertas" ficam no
 * skeleton, sem botão para clicar; com as parcelas, os dois botões aparecem. Tema, wizard, navegação e gateway são simulados.
 *
 * Histórico:
 * - 01/01/2027: criado.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, callSimulation: vi.fn() }));

vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({
  useTheme: () => ({ theme: "light", resolvedTheme: "light" }),
}));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({
  useWizard: () => ({ state: { data: mocks.data }, update: vi.fn() }),
}));
vi.mock("@/features/financial-hub/core/hooks/useVisitNavigation", () => ({
  useVisitNavigation: () => ({ go: vi.fn(), busy: null }),
}));
vi.mock("@/features/financial-hub/core/services/gateway", () => ({
  callSimulation: mocks.callSimulation,
}));
vi.mock("@/features/financial-hub/core/services/fastPathCache", () => ({
  setFastPathState: vi.fn(),
}));
vi.mock("@/features/financial-hub/core/hooks/useSafeCall", () => ({
  useSafeCall: () => ({ execute: (fn: () => Promise<unknown>) => fn() }),
}));

const OFFER = {
  offer_id: 1,
  lot_number: 159,
  offer_description: "Lote de teste",
  offer_value: 4500,
};

let root: Root;
let box: HTMLElement;

/** Textos dos botões na tela. */
const buttons = () => [...box.querySelectorAll("button")].map((b) => b.textContent?.trim());

/** Mostra o passo do cartão com os dados do wizard. */
async function show(data: Record<string, unknown>) {
  mocks.data = data;
  const { Step1Simulation } =
    await import("@/features/financial-hub/components/products/financial/card/steps/Step1Simulation");
  await act(async () => root.render(<Step1Simulation />));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // Simulação que nunca termina: a tela fica carregando
  mocks.callSimulation.mockReset().mockReturnValue(new Promise(() => {}));
  box = document.createElement("div");
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("Cartão: botões no skeleton", () => {
  it("carregando: sem os botões, com os blocos do skeleton no lugar", async () => {
    await show({ offer: OFFER, rules: {} });
    expect(buttons()).not.toContain("Início");
    expect(buttons()).not.toContain("Consultar outras ofertas");
    expect(box.querySelector('[aria-hidden="true"] .h-12.animate-pulse')).not.toBeNull();
  });

  it("com as parcelas: os dois botões aparecem e o skeleton sai", async () => {
    await show({
      offer: OFFER,
      rules: { installment_options: [1, 3], default_installments: 3 },
      simulationResult: { consults: [{ installments: 3, installment_value: 1500 }] },
    });
    expect(buttons()).toEqual(expect.arrayContaining(["Início", "Consultar outras ofertas"]));
    expect(box.querySelector('[aria-hidden="true"] .h-12.animate-pulse')).toBeNull();
  });
});
