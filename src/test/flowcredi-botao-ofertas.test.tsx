/**
 * @fileoverview Testes do botão de seguir no passo de ofertas das jornadas da FlowCredi
 * @path src/test/flowcredi-botao-ofertas.test.tsx
 *
 * Cobre `FlowOffersStep` na tela: "Solicitar análise" em Imobiliário e Home Equity, "Continuar" em Car Equity, e o
 * clique, que leva ao próximo passo sem enviar a solicitação.
 *
 * Histórico:
 * - 28/12/2026: criado (v166).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  mocks.update.mockClear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

describe("botão do passo de ofertas", () => {
  it.each<FlowProduct>(["mortgage", "home_equity"])("%s: \"Solicitar análise\" leva ao próximo passo", async (product) => {
    await show(product);
    expect(button("Continuar")).toBeUndefined();
    const next = button("Solicitar análise");
    expect(next).toBeDefined();
    await act(async () => next?.click());
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update.mock.calls[0][0].meta.step).toBe(3);
  });

  it("Car Equity continua com \"Continuar\"", async () => {
    await show("auto_equity");
    expect(button("Continuar")).toBeDefined();
    expect(button("Solicitar análise")).toBeUndefined();
  });
});
