/**
 * @fileoverview Teste da etapa "Seu imóvel" do Home Equity: espaço reservado da linha "Crédito de até…"
 * @path src/test/home-equity-imovel.test.tsx
 *
 * O jsdom não mede tela: o teste confere que a linha já está na tela, vazia e com altura mínima, antes de o cliente
 * responder se o imóvel está quitado, e que o texto entra nela depois.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Step1Property } from "@/features/financial-hub/components/products/credit/home-equity/steps/Step1Property";
import { WizardProvider } from "@/features/financial-hub/components/shared/WizardProvider";

let root: Root;
let box: HTMLElement;

beforeEach(async () => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () =>
    root.render(
      <WizardProvider initialData={{ flowInputs: { property_value: 1_000_000 } } as never}>
        <Step1Property />
      </WizardProvider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

/** Linha do crédito máximo (a única com altura mínima de texto). */
const line = () => box.querySelector<HTMLElement>('p[class*="min-h-[1lh]"]');
/** Clica em Sim ou Não de "O imóvel está quitado?". */
const answer = (label: string) =>
  act(async () => Array.from(box.querySelectorAll("button")).find((b) => b.textContent === label)?.click());

describe("home equity: linha Crédito de até", () => {
  it("antes da resposta a linha já ocupa o lugar, vazia", () => {
    expect(line()).not.toBeNull();
    expect(line()?.textContent).toBe("");
  });

  it("quitado: o texto entra na mesma linha", async () => {
    const before = line();
    await answer("Sim");
    expect(line()).toBe(before);
    expect(line()?.textContent).toContain("Crédito de até");
    expect(line()?.textContent).not.toContain("saldo devedor");
  });

  it("com saldo devedor: texto maior, com duas linhas reservadas no celular", async () => {
    await answer("Não");
    expect(line()?.textContent).toContain("menos o saldo devedor");
    expect(line()?.className).toContain("min-h-[2lh]");
  });
});
