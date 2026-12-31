/**
 * @fileoverview Testes do WhatsApp no último passo das jornadas da FlowCredi
 * @path src/test/flowcredi-whatsapp-passos.test.tsx
 *
 * Cobre Step4Confirm (Imobiliário), Step5Confirm (Home Equity) e Step6Confirm (Car Equity) na tela: botão só com
 * contato na rota e com o protocolo do envio, e a mensagem que abre (`whatsapp-message.ts`), igual à do e-mail
 * (`financial-gateway/flowcredi-whatsapp.ts`). Confere também que o `ButtonWhatsApp` sem `message` (Fandi e parceiros)
 * continua com o texto de sempre.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 28/12/2026: o texto traz o número do lote e o da oferta (v171).
 * - 28/12/2026: mensagem de solicitação enviada, com o produto e o protocolo; sem protocolo, sem botão (v165).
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

/** Protocolo falso, no formato da FlowCredi. */
const PROTOCOL = "3f2b8c14-0000-4000-8000-1a2b3c4d5e6f";
/** Resposta do envio, com ou sem protocolo. */
const sent = (external_operation_id: string | null = PROTOCOL) => ({ success: true, consults: [{ status_id: STATUS.ENVIADO, is_selected: true, external_operation_id }] });

/** Dados do wizard no último passo; documento falso, para provar que não sai na mensagem. */
const wizard = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: "Cliente Teste", document: "00000000000",
  entity: { name: "Cliente Teste", document: "00000000000" },
  offer: { offer_id: 123, lot_number: 45, offer_description: "Apartamento", offer_value: 500000 },
  event: { event_description: "Leilão Teste", event_end_date: "2026-12-30T14:00:00" },
  integration_details: { whatsapp_number: "550000000000" },
  flowSimulatedWith: { requested_value: 400000, installments: 360, monthly_income: 0 },
  flowInputs: { requested_value: 400000, installments: 360, monthly_income: 0 },
  flowResults: [result(120000, 380000)],
  simulationResult: sent(),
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

  it.each(STEPS)("%s: sem o protocolo do envio, não aparece", async (_name, Step) => {
    for (const simulationResult of [undefined, sent(null), sent(" "), { success: true, consults: [] }]) {
      mocks.data = wizard({ simulationResult });
      await show(<Step />);
      expect(box.textContent).toContain("Um especialista da FlowCredi");
      expect(box.textContent).not.toContain("WhatsApp");
    }
  });

  it.each(STEPS)("%s: a mensagem leva o protocolo e o nome e não leva o documento", async (_name, Step) => {
    const text = await clickMessage(<Step />);
    expect(text).toContain(`Protocolo: ${PROTOCOL}.`);
    expect(text).toContain("(Cliente Teste)");
    expect(text).not.toMatch(/000\.000|00000000000/);
  });

  it("Imobiliário: entrada e financiado são os da FlowCredi, não o valor do lote inteiro", async () => {
    expect(await clickMessage(<Step4Confirm />)).toMatch(
      /^Olá! Enviei uma solicitação de Financiamento Imobiliário pela Superbid\. Protocolo: \S+\. Entrada de R\$ 120\.000,00 e valor financiado de R\$ 380\.000,00 do lote "Apartamento" \(Lote 45 · Oferta 123\/ Valor Atual R\$ 500\.000,00\) do evento "Leilão Teste" \(Encerramento 30\/12\/2026, 14:00:00\)\. Gostaria de acompanhar o andamento\. Pode me ajudar\? \(Cliente Teste\)$/,
    );
  });

  it("Imobiliário: condição não exibida não conta; bancos diferentes = sem entrada no texto e o valor pedido", async () => {
    mocks.data = wizard({ flowResults: [result(120000, 380000), result(1, 2, false)] });
    expect(await clickMessage(<Step4Confirm />)).toContain("Entrada de R$ 120.000,00");
    mocks.data = wizard({ flowResults: [result(120000, 380000), result(90000, 410000)] });
    const text = await clickMessage(<Step4Confirm />);
    expect(text).toContain(". Valor financiado de R$ 400.000,00 do lote");
    expect(text).not.toMatch(/entrada/i);
  });

  it("Imobiliário: entrada zero diz 'Sem entrada'; sem as condições na tela, o valor enviado", async () => {
    mocks.data = wizard({ flowResults: [result(0, 500000)] });
    expect(await clickMessage(<Step4Confirm />)).toContain("Sem entrada e valor financiado de R$ 500.000,00 do lote");
    mocks.data = wizard({ flowResults: undefined, flowSimulatedWith: undefined });
    expect(await clickMessage(<Step4Confirm />)).toContain(". Valor financiado de R$ 400.000,00 do lote");
  });

  it("Home e Car Equity: o crédito e o prazo enviados, mesmo com um lote guardado na jornada", async () => {
    const message = (product: string) => `Olá! Enviei uma solicitação de ${product} pela Superbid. Protocolo: ${PROTOCOL}. Crédito de R$ 400.000,00 em 360 meses. Gostaria de acompanhar o andamento. Pode me ajudar? (Cliente Teste)`;
    expect(await clickMessage(<Step5Confirm />)).toBe(message("Home Equity"));
    expect(await clickMessage(<Step6Confirm />)).toBe(message("Car Equity"));
  });
});

describe("Mensagem do site e do e-mail", () => {
  it.each<FlowProduct>(["mortgage", "home_equity", "auto_equity"])("%s: as duas são iguais", async (product) => {
    const path = "../../supabase/functions/financial-gateway/flowcredi-whatsapp.ts";
    const email = (await import(/* @vite-ignore */ path)) as { flowWhatsappMessage: (p: FlowProduct, c: unknown, d: unknown, v: unknown) => string | null };
    // O navegador usa o próprio fuso; aqui o evento vai sem data, para o teste não depender do fuso da máquina
    for (const flowResults of [[result(120000, 380000)], [result(0, 500000)], [result(120000, 380000), result(90000, 410000)]]) {
      const data = wizard({ flowResults, event: { event_description: "Leilão Teste" } });
      expect(flowWhatsappMessage(product, data as FlowWizardData)).toBe(email.flowWhatsappMessage(product, flowResults, data, { protocolo: PROTOCOL, valorFinanciado: 400000, prazo: 360 }));
    }
    expect(flowWhatsappMessage(product, wizard({ simulationResult: sent(null) }) as FlowWizardData)).toBeNull();
    expect(email.flowWhatsappMessage(product, [], wizard(), { protocolo: null, valorFinanciado: 400000, prazo: 360 })).toBeNull();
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
