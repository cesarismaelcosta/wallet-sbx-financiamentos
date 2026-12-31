/**
 * @fileoverview Testes do nome e do formato da taxa: CET em veículos (Fandi) e vírgula em todos
 * @path src/test/taxa-e-cet.test.tsx
 *
 * Cobre o resultado da simulação (veículos e parceiros), o card de Minhas simulações, os e-mails de `fandi-notifications.ts`
 * e `partner-notifications.ts`, o detalhe do backoffice (`PanelSimulation`) e o campo da Fandi que vira `cet_rate`.
 *
 * Histórico:
 * - 30/12/2026: resultado de veículos com a caixa única: "CET" em cima do valor, e não mais "CET de" (v204).
 * - 29/12/2026: criado (v200).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Step2Confirm as PartnerConfirm } from "@/features/financial-hub/components/products/financial/partner/steps/Step2Confirm";
import { VeiculosSimulationCard } from "@/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCard";
import { Step2Confirm as VeiculosConfirm } from "@/features/financial-hub/components/products/financial/veiculos/steps/Step2Confirm";
import { PanelSimulation } from "@/features/financial-hub/components/shared/renderes/PanelSimulation";
import { STATUS } from "@/features/financial-hub/components/shared/types";
import type { CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("@/services/simulation", () => ({ fetchSimulationDetail: vi.fn() }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({
  useWizard: () => ({ state: { data: mocks.data }, update: vi.fn(), goTo: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/features/financial-hub/core/hooks/useNavigation", () => ({
  useNavigation: () => ({ handleRedirect: vi.fn() }),
  NAVIGATION_INTENTS: { REDIRECT_PARTNER_WHATSAPP: "REDIRECT_PARTNER_WHATSAPP" },
}));

type Build = (consults: unknown[], payload: unknown) => { html: string };
/** Condição de teste: 48 parcelas a 2,07% ao mês. */
const CONSULT = { is_selected: true, installments: 48, installment_value: 1756.3, financed_amount: 52000, cet_rate: 2.07 };
/** Pedido de teste, sem dado real. */
const PAYLOAD = {
  entity: { name: "Cliente Teste" }, offer: { offer_id: 1, offer_description: "Lote teste", offer_value: 42000 },
  event: { event_id: 9, event_description: "Leilão Teste" }, simulation_details: { requested_value: 42000 },
  page_configs: { footer: { template_text: "", links: [] } }, integration_details: {},
};

/** Texto de um HTML, com espaço comum. */
const textOf = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** Texto do e-mail pronto. */
async function emailText(file: "fandi" | "partner", build: "generateUserEmailNotificationHtml" | "generatePartnerEmailNotificationHtml") {
  const mod = (await import(/* @vite-ignore */ `../../supabase/functions/financial-gateway/${file}-notifications.ts`)) as Record<string, Build>;
  return textOf(mod[build]([CONSULT], PAYLOAD).html);
}

let root: Root;
let box: HTMLElement;
/** Desenha a tela e devolve o texto dela. */
async function textOfScreen(screen: ReactElement) {
  await act(async () => root.render(screen));
  return textOf(box.innerHTML);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("Deno", { env: { get: () => "https://wallet.example.invalid" } });
  box = document.createElement("div");
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("Veículos (Fandi): CET", () => {
  it("o valor gravado em cet_rate é o CET ao mês da Fandi", () => {
    const code = readFileSync(resolve(__dirname, "../../supabase/functions/financial-gateway/fandi-service.ts"), "utf8");
    expect(code).toMatch(/cet_rate: retSimulacao\?\.simulacao\?\.taxa\?\.taxaCetMes/);
  });

  it("resultado da simulação", async () => {
    mocks.data = { ...PAYLOAD, simulationResult: { success: true, status_id: STATUS.PRE_APROVADO, consults: [CONSULT] } };
    const text = await textOfScreen(<VeiculosConfirm />);
    expect(text).toMatch(/CET 2,07% a\.m\./);
    expect(text).not.toMatch(/Taxa de juros|2\.07/i);
  });

  it("card de Minhas simulações", async () => {
    const simulation = {
      ...CONSULT, id: "s1", created_at: "2026-12-27T00:51:00Z", product_id: 5, product_name: "Produto", partner_id: 2, status_id: 12,
      status_name: "Pré-aprovado", requested_value: 42000, down_payment_amount: 0, banks: [], bank_responses: [], credit: null, whatsapp: null,
      offer: { offer_id: "1", offer_description: "Lote", offer_value: 42000, offer_available: true }, rules: { simulation_validity_days: 30 },
    } as unknown as CustomerSimulation;
    const text = await textOfScreen(<VeiculosSimulationCard simulation={simulation} onSimulateAgain={vi.fn()} simulating={false} error={null} onOpenDetail={vi.fn()} now={new Date("2026-12-28T12:00:00Z")} />);
    expect(text).toMatch(/CET 2,07% a\.m\./);
    expect(text).not.toMatch(/Taxa de juros/i);
  });

  it("e-mail do resultado", async () => {
    const text = await emailText("fandi", "generateUserEmailNotificationHtml");
    expect(text).toMatch(/CET 2,07% a\.m\./);
    expect(text).not.toMatch(/Taxa de juros|2\.07/i);
  });

  it("detalhe do backoffice, com uma e com várias condições", async () => {
    expect(await textOfScreen(<PanelSimulation simulation={{ ...CONSULT, partner_id: 2 }} />)).toContain("CET: 2,07% a.m.");
    const several = await textOfScreen(<PanelSimulation simulation={{ ...CONSULT, partner_id: 2 }} consults={[CONSULT, { ...CONSULT, cet_rate: 1.9 }]} />);
    expect(several).toContain("CET 2,07% a.m.");
    expect(several).toContain("CET 1,90% a.m.");
  });
});

describe("Outros parceiros: o nome continua taxa, com vírgula", () => {
  it("resultado da simulação por parceiro", async () => {
    mocks.data = { ...PAYLOAD, simulationResult: { success: true, status_id: STATUS.COM_CONDICOES, consults: [CONSULT] } };
    const text = await textOfScreen(<PartnerConfirm />);
    expect(text).toMatch(/Taxa de juros de 2,07% a\.m\./);
    expect(text).not.toContain("2.07");
  });

  it("e-mails do cliente e da mesa de crédito", async () => {
    expect(await emailText("partner", "generateUserEmailNotificationHtml")).toMatch(/Taxa de Juros 2,07% a\.m\./);
    expect(await emailText("partner", "generatePartnerEmailNotificationHtml")).toMatch(/Taxa de Referência 2,07% a\.m\./);
  });

  it("detalhe do backoffice", async () => {
    const text = await textOfScreen(<PanelSimulation simulation={{ ...CONSULT, partner_id: 1 }} />);
    expect(text).toContain("Taxa: 2,07% a.m.");
    expect(text).not.toContain("CET");
  });
});
