/**
 * @fileoverview Testes do número do lote nas telas, nos e-mails e no WhatsApp, e da largura dos botões dos e-mails
 * @path src/test/numero-do-lote.test.tsx
 *
 * Cobre `_shared/lot-text.ts`, os e-mails de cartão, veículos, imóveis e parceiros, a mensagem do `ButtonWhatsApp` e a
 * confirmação de veículos e de parceiros na tela: o número do lote e o da oferta aparecem cada um com o seu nome. Nas telas de
 * simulação (cartão, veículos, parceiros e imóveis), confere só a leitura de `lot_number` no código. Os botões de cada e-mail
 * têm todos a mesma largura.
 *
 * Histórico:
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 28/12/2026: criado (v171).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ButtonWhatsApp } from "@/features/financial-hub/components/layout/ButtonWhatsApp";
import { Step2Confirm as PartnerConfirm } from "@/features/financial-hub/components/products/financial/partner/steps/Step2Confirm";
import { Step2Confirm as VeiculosConfirm } from "@/features/financial-hub/components/products/financial/veiculos/steps/Step2Confirm";
import { STATUS } from "@/features/financial-hub/components/shared/types";
import { lotLine, lotText } from "../../supabase/functions/_shared/lot-text";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, redirect: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({
  useWizard: () => ({ state: { data: mocks.data }, update: vi.fn(), goTo: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/features/financial-hub/core/hooks/useNavigation", () => ({
  useNavigation: () => ({ handleRedirect: mocks.redirect }),
  NAVIGATION_INTENTS: { REDIRECT_PARTNER_WHATSAPP: "REDIRECT_PARTNER_WHATSAPP" },
}));

const GW = "../../supabase/functions/financial-gateway";
type Data = Record<string, unknown>;
type Email = "cartao" | "veiculos" | "imoveis" | "home" | "car" | "parceiro" | "mesa";
const FLOW_PRODUCTS: Partial<Record<Email, string>> = { imoveis: "mortgage", home: "home_equity", car: "auto_equity" };
const FILES: Partial<Record<Email, string>> = { cartao: "credit-card", veiculos: "fandi", parceiro: "partner", mesa: "partner" };
const OFFER = { offer_id: 5146871, lot_number: 123, offer_description: "Apartamento", offer_value: 50000 };

/** Dados de teste, com contato de WhatsApp na rota; documento falso. */
const payload = (offer: Data = OFFER): Data => ({
  entity: { name: "Cliente Teste", document: "00000000000", email: "cliente@example.invalid" }, offer,
  event: { event_id: 9, event_description: "Leilão Teste" },
  simulation_details: { requested_value: 50000 },
  page_configs: { footer: { template_text: "", links: [] }, integration_details: { whatsapp_number: "0000" } },
  integration_details: { whatsapp_number: "0000" },
});

/** HTML do e-mail pronto. */
async function emailOf(email: Email, offer?: Data): Promise<string> {
  const data = payload(offer);
  const product = FLOW_PRODUCTS[email];
  type Build = (...args: unknown[]) => { html: string };
  const mod = (await import(/* @vite-ignore */ `${GW}/${product ? "flowcredi" : FILES[email]}-notifications.ts`)) as { generateUserEmailNotificationHtml: Build; generatePartnerEmailNotificationHtml: Build };
  if (product) return mod.generateUserEmailNotificationHtml(product, [], data, { valorImovel: 50000, valorFinanciado: 40000, prazo: 360, protocolo: "p-1" }).html;
  const consults = [{ installments: 12, installment_value: 5000, financed_amount: 40000, is_selected: true }];
  return (email === "mesa" ? mod.generatePartnerEmailNotificationHtml : mod.generateUserEmailNotificationHtml)(consults, data).html;
}
/** Texto visível, com espaço comum. */
const textOf = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

let root: Root;
let box: HTMLElement;
/** Põe a tela na página de teste. */
const show = (screen: ReactElement) => act(async () => root.render(screen));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("Deno", { env: { get: () => "https://wallet.example.invalid" } });
  mocks.redirect.mockClear();
  box = document.createElement("div");
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("Texto do lote", () => {
  it("lote e oferta, cada um com o seu nome; o que não veio fica fora", () => {
    expect(lotText(OFFER)).toBe("Lote 123 · Oferta 5146871");
    expect(lotText({ offer_id: "5146871" })).toBe("Oferta 5146871");
    expect(lotText({ lot_number: 123, offer_id: null })).toBe("Lote 123");
    expect([lotText(null), lotText({}), lotLine(undefined)]).toEqual(["", "", ""]);
    expect(lotLine(OFFER)).toBe("123 · Oferta 5146871 | Apartamento");
    expect(lotLine({ offer_description: "Apartamento" })).toBe("Apartamento");
  });
});

describe("E-mails", () => {
  it.each<[Email, string]>([
    ["cartao", "Lote: 123 · Oferta 5146871 | Apartamento"],
    ["veiculos", "Lote: 123 · Oferta 5146871 | Apartamento"],
    ["imoveis", "Lote: 123 · Oferta 5146871 | Apartamento"],
    ["parceiro", "Lote: 123 · Oferta 5146871 | Apartamento"],
    ["mesa", "Lote 123 · Oferta 5146871 - Apartamento"],
  ])("%s: o número do lote é o do leilão", async (email, line) => {
    const html = await emailOf(email);
    expect(textOf(html)).toContain(line);
    expect(html.replace(/%20/g, " ")).not.toMatch(/Lote:? 5146871/);
  });

  it.each<Email>(["cartao", "veiculos", "imoveis", "parceiro"])("%s: sem lote nem oferta não sobra texto quebrado", async (email) => {
    expect(await emailOf(email, { offer_value: 50000 })).not.toMatch(/undefined|Lote null/);
  });

  it.each<Email>(["cartao", "veiculos", "imoveis"])("%s: texto do lote continua com escape", async (email) => {
    expect(await emailOf(email, { ...OFFER, offer_description: "<script>x</script>" })).not.toContain("<script>");
  });

  it.each<Email>(["veiculos", "imoveis", "parceiro"])("%s: WhatsApp com o lote e a oferta", async (email) => {
    const href = /<a href="([^"]*)"[^>]*>\s*💬/.exec(await emailOf(email))?.[1].replace(/&amp;/g, "&") ?? "";
    expect(new URL(href).searchParams.get("text")).toContain('do lote "Apartamento" (Lote 123 · Oferta 5146871');
  });

  it.each<[Email, number]>([["cartao", 2], ["veiculos", 3], ["imoveis", 3], ["home", 2], ["car", 2], ["parceiro", 2]])("%s: os %i botões têm a mesma largura e a mesma borda", async (email, count) => {
    const cells = (await emailOf(email)).match(/<td[^>]*class="[^"]*btn-col[^>]*>/g) ?? [];
    expect(cells).toHaveLength(count);
    for (const cell of cells) expect(cell).toMatch(/ width="230".*width: ?230px;.*border: ?1px solid #171717/);
  });
});

describe("Telas", () => {
  it.each([["veículos", VeiculosConfirm, STATUS.PRE_APROVADO], ["parceiros", PartnerConfirm, STATUS.COM_CONDICOES]] as const)("confirmação de %s: mostra o lote do leilão", async (_name, Step, status_id) => {
    mocks.data = { ...payload(), simulationResult: { success: true, status_id, consults: [{ status_id, is_selected: true, installments: 12, installment_value: 5000, financed_amount: 40000 }] } };
    await show(<Step />);
    expect(box.textContent).toContain("Lote 123 •");
  });

  it("todas as telas da jornada leem o número do lote", () => {
    for (const file of ["card/steps/Step1Simulation", "veiculos/steps/Step1Simulation", "veiculos/steps/Step2Confirm", "partner/steps/Step1Simulation", "partner/steps/Step2Confirm", "imoveis/steps/Step1Simulation", "imoveis/steps/Step4Confirm"]) {
      const code = readFileSync(resolve(__dirname, `../features/financial-hub/components/products/financial/${file}.tsx`), "utf8");
      expect(code, file).toMatch(/loteSubIndex = .*offer\?\.lot_number/);
    }
  });

  it("WhatsApp sem mensagem pronta: o lote e a oferta", async () => {
    await show(<ButtonWhatsApp config={{ whatsapp_number: "550000000000" }} data={payload() as never} />);
    await act(async () => box.querySelector("button")?.click());
    expect(new URL(mocks.redirect.mock.calls[0][1] as string).searchParams.get("text")).toContain("(Lote 123 · Oferta 5146871/ Valor Atual");
  });
});
