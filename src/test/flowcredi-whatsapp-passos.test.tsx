/**
 * @fileoverview Testes do WhatsApp no último passo das jornadas da FlowCredi
 * @path src/test/flowcredi-whatsapp-passos.test.tsx
 *
 * Cobre Step4Confirm (Imobiliário), Step5Confirm (Home Equity) e Step6Confirm (Car Equity) na tela: botão só com
 * contato na rota e a mensagem que abre (`whatsapp-message.ts`), igual à do e-mail
 * (`financial-gateway/flowcredi-whatsapp.ts`). Confere também que o `ButtonWhatsApp` sem `message` (Fandi e parceiros)
 * continua com o texto de sempre.
 *
 * Histórico:
 * - 27/12/2026: criado (v150).
 */
import { act, type ComponentType, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ButtonWhatsApp } from "@/features/financial-hub/components/layout/ButtonWhatsApp";
import { Step4Confirm } from "@/features/financial-hub/components/products/financial/imoveis/steps/Step4Confirm";
import { Step5Confirm } from "@/features/financial-hub/components/products/credit/home-equity/steps/Step5Confirm";
import { Step6Confirm } from "@/features/financial-hub/components/products/credit/auto-equity/steps/Step6Confirm";
import { flowWhatsappMessage } from "@/features/financial-hub/components/shared/flowcredi/whatsapp-message";
import type { FlowProduct, FlowWizardData } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { STATUS } from "@/features/financial-hub/components/shared/types";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, redirect: vi.fn() }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({
  useWizard: () => ({ state: { data: mocks.data }, update: vi.fn(), goTo: vi.fn() }),
}));
vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));
vi.mock("@/features/financial-hub/core/hooks/useNavigation", () => ({
  useNavigation: () => ({ handleRedirect: mocks.redirect }),
  NAVIGATION_INTENTS: { REDIRECT_PARTNER_WHATSAPP: "REDIRECT_PARTNER_WHATSAPP" },
}));

/** Condição exibida, com a entrada e o financiado da FlowCredi. */
const result = (valorEntrada: number, valorFinanciado: number, is_selected = true) => ({
  status_id: STATUS.COM_CONDICOES, is_selected, details: { banco: "A", valorEntrada, valorFinanciado },
});

/** Dados do wizard no último passo; documento falso, para provar que não sai na mensagem. */
const wizard = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: "Cliente Teste", document: "00000000000",
  entity: { name: "Cliente Teste", document: "00000000000" },
  offer: { offer_id: 123, offer_description: "Apartamento", offer_value: 500000 },
  event: { event_description: "Leilão Teste", event_end_date: "2026-12-30T14:00:00" },
  integration_details: { whatsapp_number: "550000000000" },
  flowSimulatedWith: { requested_value: 400000, installments: 360, monthly_income: 0 },
  flowResults: [result(120000, 380000)],
  ...extra,
});

let root: Root;
let box: HTMLElement;

/** Põe a tela na página de teste. */
const show = (screen: ReactElement) => act(async () => root.render(screen));

/** Clica em "Continuar pelo WhatsApp" e devolve a mensagem, com espaço comum no lugar do espaço fixo dos valores. */
const clickMessage = async (screen: ReactElement) => {
  mocks.redirect.mockClear();
  await show(screen);
  await act(async () => Array.from(box.querySelectorAll("button")).find((b) => b.textContent?.includes("Continuar pelo WhatsApp"))?.click());
  return textOf(mocks.redirect.mock.calls[0][1] as string);
};

/** Mensagem dentro do endereço do WhatsApp. */
const textOf = (url: string) => (new URL(url).searchParams.get("text") ?? "").replace(/\u00a0/g, " ");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.data = wizard();
  box = document.createElement("div");
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const STEPS: [string, ComponentType][] = [["Imobiliário", Step4Confirm], ["Home Equity", Step5Confirm], ["Car Equity", Step6Confirm]];

describe("Último passo da FlowCredi: botão do WhatsApp", () => {
  it.each(STEPS)("%s: sem contato na rota, não aparece", async (_name, Step) => {
    mocks.data = wizard({ integration_details: {} });
    await show(<Step />);
    expect(box.textContent).toContain("Um especialista da FlowCredi");
    expect(box.textContent).not.toContain("WhatsApp");
  });

  it.each(STEPS)("%s: a mensagem leva o nome e não leva o documento", async (_name, Step) => {
    const text = await clickMessage(<Step />);
    expect(text).toContain("(Cliente Teste)");
    expect(text).not.toMatch(/000\.000|00000000000/);
  });

  it("Imobiliário: entrada e financiado são os da FlowCredi, não o valor do lote inteiro", async () => {
    expect(await clickMessage(<Step4Confirm />)).toContain("com entrada de R$ 120.000,00 e valor financiado de R$ 380.000,00 do lote");
  });

  it("Imobiliário: condição não exibida não conta; bancos diferentes = sem entrada no texto e o valor pedido", async () => {
    mocks.data = wizard({ flowResults: [result(120000, 380000), result(1, 2, false)] });
    expect(await clickMessage(<Step4Confirm />)).toContain("com entrada de R$ 120.000,00");
    mocks.data = wizard({ flowResults: [result(120000, 380000), result(90000, 410000)] });
    const text = await clickMessage(<Step4Confirm />);
    expect(text).toContain("simulação com valor financiado de R$ 400.000,00");
    expect(text).not.toContain("entrada");
  });

  it("Imobiliário: sem simulação na tela, pede informações do produto e não inventa valores", async () => {
    mocks.data = wizard({ flowResults: undefined, flowSimulatedWith: undefined });
    expect(await clickMessage(<Step4Confirm />)).toBe("Olá! Estou na Superbid e gostaria de mais informações sobre Financiamento Imobiliário. (Cliente Teste)");
  });

  it("Home e Car Equity: falam do produto, mesmo com um lote guardado na jornada", async () => {
    expect(await clickMessage(<Step5Confirm />)).toBe("Olá! Estou na Superbid e gostaria de mais informações sobre Home Equity. (Cliente Teste)");
    expect(await clickMessage(<Step6Confirm />)).toBe("Olá! Estou na Superbid e gostaria de mais informações sobre Car Equity. (Cliente Teste)");
  });
});

describe("Mensagem do site e do e-mail", () => {
  it.each<FlowProduct>(["mortgage", "home_equity", "auto_equity"])("%s: as duas são iguais", async (product) => {
    const path = "../../supabase/functions/financial-gateway/flowcredi-whatsapp.ts";
    const email = (await import(/* @vite-ignore */ path)) as { flowWhatsappMessage: (p: FlowProduct, c: unknown, d: unknown, v: number) => string };
    // O navegador usa o próprio fuso; aqui o evento vai sem data, para o teste não depender do fuso da máquina
    for (const flowResults of [[result(120000, 380000)], [result(0, 500000)], [result(120000, 380000), result(90000, 410000)]]) {
      const data = wizard({ flowResults, event: { event_description: "Leilão Teste" } });
      expect(flowWhatsappMessage(product, data as FlowWizardData)).toBe(email.flowWhatsappMessage(product, flowResults, data, 400000));
    }
  });
});

describe("ButtonWhatsApp sem mensagem pronta (Fandi e parceiros)", () => {
  it("continua com a entrada da simulação e a identificação do cliente", async () => {
    const text = await clickMessage(
      <ButtonWhatsApp config={{ whatsapp_number: "550000000000" }} data={{ ...wizard(), valorEntrada: 100000 } as never} />,
    );
    expect(text).toContain("com entrada de R$ 100.000,00 e valor financiado de R$ 400.000,00");
    expect(text).toContain("(Cliente Teste | ");
  });
});
