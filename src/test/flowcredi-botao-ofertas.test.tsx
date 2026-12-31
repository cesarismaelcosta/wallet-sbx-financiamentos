/**
 * @fileoverview Testes do botão de seguir no passo de ofertas das jornadas da FlowCredi
 * @path src/test/flowcredi-botao-ofertas.test.tsx
 *
 * Cobre `FlowOffersStep` na tela: "Solicitar análise" nos três produtos; o clique, que leva ao próximo passo sem enviar
 * a solicitação; e, no Car Equity, o aviso do rodapé e a opção única, sem carrossel. No passo
 * do crédito do Car Equity (`Step3Credit`), o texto do botão com e sem a etapa de ofertas.
 *
 * Histórico:
 * - 28/12/2026: opção única conferida no Home Equity; a do Car Equity está em `car-equity-parcela.test.tsx` (v172).
 * - 28/12/2026: opção única sem carrossel e botão "Consultar condições" do Car Equity (v169).
 * - 28/12/2026: Car Equity também com "Solicitar análise", aviso e caixa única (v167).
 * - 28/12/2026: criado (v166).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Step3Credit } from "@/features/financial-hub/components/products/credit/auto-equity/steps/Step3Credit";
import { FlowOffersStep } from "@/features/financial-hub/components/shared/flowcredi/FlowOffersStep";
import type { FlowProduct } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { STATUS } from "@/features/financial-hub/components/shared/types";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, update: vi.fn() }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({
  useWizard: () => ({ state: { meta: { step: 2 }, data: mocks.data }, update: mocks.update, back: vi.fn() }),
}));
vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));

/** Uma condição exibida, com dados fictícios. */
const consult = {
  status_id: STATUS.COM_CONDICOES,
  is_selected: true,
  details: {
    banco: "Banco Teste", idProduto: "produto-1", produto: "Produto Teste", tabela: "SAC", prazo: 120, primeiraParcela: 3000,
    ultimaParcela: 1500, taxaJurosMensal: 1, taxaJurosAnual: 12, valorFinanciado: 200000, valorEntrada: 50000, seguradora: null,
  },
};

let root: Root;
let box: HTMLElement;

/** Mostra o passo de ofertas do produto. */
const show = (flowProduct: FlowProduct) => {
  mocks.data = { flowProduct, flowResults: [consult], flowSimulatedWith: { requested_value: 200000, installments: 120, monthly_income: 0 } };
  return act(async () => root.render(<FlowOffersStep />));
};

/** Botão da tela pelo texto exato. */
const button = (text: string) => Array.from(box.querySelectorAll("button")).find((b) => b.textContent?.trim() === text);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // O jsdom não mede tela: o controle deslizante do valor só precisa que o ResizeObserver exista
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  mocks.update.mockClear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("botão do passo de ofertas", () => {
  it.each<FlowProduct>(["mortgage", "home_equity", "auto_equity"])("%s: \"Solicitar análise\" leva ao próximo passo", async (product) => {
    await show(product);
    expect(button("Continuar")).toBeUndefined();
    const next = button("Solicitar análise");
    expect(next).toBeDefined();
    await act(async () => next?.click());
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update.mock.calls[0][0].meta.step).toBe(3);
  });

  it("Car Equity: aviso de que taxa, valor e prazo finais dependem da análise", async () => {
    await show("auto_equity");
    expect(box.textContent).toContain("A taxa, o valor e o prazo finais dependem da análise e da política de cada banco.");
  });

  it("Home Equity, uma opção só: sem carrossel, com as parcelas, a taxa e \"Ver detalhes\"", async () => {
    await show("home_equity");
    expect(box.querySelectorAll("[data-option]")).toHaveLength(0);
    const text = (box.textContent ?? "").replace(/\u00a0/g, " ");
    expect(text).toContain("R$ 3.000,00");
    expect(text).toContain("R$ 1.500,00");
    expect(text).toContain("Taxa de juros");
    expect(button("Ver detalhes →")).toBeDefined();
  });

  it.each([[true, "Consultar condições"], [false, "Continuar"]])("Car Equity, passo do crédito com a etapa de ofertas %s: botão \"%s\"", async (on, label) => {
    mocks.data = { rules: { show_offers_step: on }, flowInputs: { vehicle_value: 80000, vehicle_paid: true } };
    await act(async () => root.render(<Step3Credit />));
    expect(button(label)).toBeDefined();
    expect(button("Simular crédito")).toBeUndefined();
  });
});
