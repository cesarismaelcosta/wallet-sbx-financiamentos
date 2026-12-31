/**
 * @fileoverview Testes do passo do valor nas jornadas da FlowCredi e dos quadrados dos passos
 * @path src/test/flowcredi-valor-e-passos.test.tsx
 *
 * Cobre, em Imóveis (`Step1Simulation`), Home Equity (`Step2Simulation`) e Car Equity (`Step3Credit`): o balão com o
 * percentual do bem no campo do valor, e só nele; o botão "Consultar condições"; e as frases enquanto espera a resposta.
 * Também o percentual sem total (`percentOf`) e os cantos dos quadrados dos passos (`WizardHeader`).
 *
 * Histórico:
 * - 29/12/2026: criado (v178).
 */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Step3Credit } from "@/features/financial-hub/components/products/credit/auto-equity/steps/Step3Credit";
import { Step2Simulation } from "@/features/financial-hub/components/products/credit/home-equity/steps/Step2Simulation";
import { Step1Simulation } from "@/features/financial-hub/components/products/financial/imoveis/steps/Step1Simulation";
import { percentOf } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { WizardHeader } from "@/features/financial-hub/components/shared/WizardHeader";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, call: vi.fn() }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({
  useWizard: () => ({ state: { meta: { step: 1 }, data: mocks.data }, update: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/features/financial-hub/core/services/gateway", () => ({ callSimulation: mocks.call }));
vi.mock("@/features/financial-hub/core/hooks/useSafeCall", () => ({ useSafeCall: () => ({ execute: (fn: () => unknown) => fn() }) }));

/** Cada jornada com dados fictícios, um valor a digitar e o percentual esperado antes e depois. */
const JOURNEYS: { name: string; screen: ReactElement; data: Record<string, unknown>; initial: string; typed: string; after: string }[] = [
  {
    name: "Imóveis",
    screen: <Step1Simulation />,
    data: { offer: { offer_id: 1, offer_value: 100000 }, rules: { max_financing_percentage: 80 } },
    initial: "80%", typed: "5050000", after: "50%", // entrada de 49,5% arredonda para 50%: os dois fecham em 100
  },
  {
    name: "Home Equity com saldo devedor",
    screen: <Step2Simulation />,
    data: { rules: { max_loan_percentage: 60 }, flowInputs: { property_value: 500000, property_paid: false, outstanding_balance: 100000 } },
    initial: "40%", typed: "10000000", after: "20%",
  },
  {
    name: "Car Equity",
    screen: <Step3Credit />,
    data: { rules: { max_loan_percentage: 80, min_loan_amount: 5000 }, flowInputs: { vehicle_value: 120000, vehicle_paid: true, requested_value: 96000, installments: 12, loan_purpose: "Outros" } },
    initial: "80%", typed: "3000000", after: "25%",
  },
];

let root: Root;
let box: HTMLElement;
/** Balões de percentual da tela, com o texto e se estão à vista. */
const badges = () => Array.from(box.querySelectorAll<HTMLElement>("[role=slider] > span")).map((b) => [b.textContent, b.className.includes("opacity-100")]);
/** Botão da tela pelo texto exato. */
const button = (text: string) => Array.from(box.querySelectorAll("button")).find((b) => b.textContent?.trim() === text);
/** Campo do valor (o primeiro da tela). */
const field = () => box.querySelector("input") as HTMLInputElement;
/** Digita no campo do valor, como o cliente. */
const type = (digits: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), digits);
  field().dispatchEvent(new Event("input", { bubbles: true }));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // O jsdom não mede tela: o controle deslizante só precisa que o ResizeObserver exista
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  mocks.call.mockReset().mockReturnValue(new Promise(() => {})); // a FlowCredi ainda não respondeu
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each(JOURNEYS)("passo do valor: $name", ({ screen, data, initial, typed, after }) => {
  it("percentual do bem só no valor, à vista enquanto o campo é editado", async () => {
    mocks.data = data;
    await act(async () => root.render(screen));
    expect(badges()).toEqual([[initial, false]]);
    await act(async () => field().focus());
    expect(badges()).toEqual([[initial, true]]);
    await type(typed);
    expect(badges()).toEqual([[after, true]]);
    await act(async () => field().blur());
    expect(badges()).toEqual([[after, false]]);
  });

  it("\"Consultar condições\" e as frases enquanto espera", async () => {
    vi.useFakeTimers();
    mocks.data = data;
    await act(async () => root.render(screen));
    expect(box.textContent).not.toMatch(/Simular (financiamento|crédito)/);
    await act(async () => button("Consultar condições")?.click());
    expect(mocks.call).toHaveBeenCalledTimes(1);
    expect(button("Consultando condições...")?.disabled).toBe(true);
    await act(async () => vi.advanceTimersByTime(7900));
    expect(button("Consultando condições...")).toBeDefined();
    await act(async () => vi.advanceTimersByTime(200));
    expect(button("Comparando condições...")).toBeDefined();
    await act(async () => vi.advanceTimersByTime(7000));
    expect(button("Finalizando as consultas...")).toBeDefined();
  });
});

describe("apoio", () => {
  it("percentual sem total é 0", () => {
    expect([percentOf(50, 200), percentOf(10, 0)]).toEqual([25, 0]);
  });

  it("quadrados dos passos com cantos de 4 px, em todos os estados", async () => {
    const step = (label: string) => ({ label, title: label, description: "" });
    await act(async () => root.render(<WizardHeader currentStep={2} stepsInfo={{ 1: step("A"), 2: step("B"), 3: step("C") }} />));
    const squares = Array.from(box.querySelectorAll("li > span:first-child"));
    expect(squares.map((s) => s.className.includes("rounded-[4px]"))).toEqual([true, true, true]);
  });
});
