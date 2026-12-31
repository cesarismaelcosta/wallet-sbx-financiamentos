/**
 * @fileoverview Testes das etapas e da parcela única do Car Equity (FlowCredi)
 * @path src/test/car-equity-parcela.test.tsx
 *
 * Cobre a ordem das etapas (renda antes do crédito, com e sem a etapa de ofertas), a renda enviada na simulação, a regra
 * da parcela (`_shared/installment-text.ts`) e o que o cliente vê no passo de ofertas, em Minhas simulações e no e-mail:
 * uma parcela só, a frase dos seguros e o "Ver detalhes", com o "*" no fim. Home Equity continua com a 1ª e a última parcela.
 * Valores fictícios; não chama a FlowCredi nem envia e-mail.
 *
 * Histórico:
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 28/12/2026: criado (v172).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoEquityManifest, AutoEquityOffersManifest } from "@/features/financial-hub/components/products/credit/auto-equity/auto-equity.manifest";
import { Step2Income } from "@/features/financial-hub/components/products/credit/auto-equity/steps/Step2Income";
import { Step3Credit } from "@/features/financial-hub/components/products/credit/auto-equity/steps/Step3Credit";
import { DetailSheet } from "@/features/financial-hub/components/shared/flowcredi/DetailSheet";
import { FlowOffersStep } from "@/features/financial-hub/components/shared/flowcredi/FlowOffersStep";
import type { FlowCondition, FlowProduct } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { autoEquityNote, HOME_EQUITY_NOTE } from "@/features/financial-hub/components/shared/flowcredi/offer-notes";
import { optionsFromBanks } from "@/features/financial-hub/components/shared/simulations/condition-options";
import { STATUS } from "@/features/financial-hub/components/shared/types";
import type { CustomerBank } from "@/features/financial-hub/simulations/simulation-rules";
import { INSURANCE_NOTE, installmentPrefix } from "../../supabase/functions/_shared/installment-text";

const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown>, step: 2, update: vi.fn(), call: vi.fn() }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({
  useWizard: () => ({ state: { meta: { step: mocks.step }, data: mocks.data }, update: mocks.update, back: vi.fn() }),
}));
vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));
vi.mock("@/features/financial-hub/core/services/gateway", () => ({ callSimulation: mocks.call, saveChosenCondition: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

/** Condição de teste; `last` é a última parcela. */
const condition = (last: number, tabela = "PRICE") => ({
  banco: "Flow", idProduto: "CGA_PRICE", produto: "CGA (Price)", tabela, prazo: 12, primeiraParcela: 7542.71, ultimaParcela: last,
  taxaJurosMensal: 1.85, taxaJurosAnual: 24.6, valorFinanciado: 80000, valorEntrada: 20000, seguradora: null, interestRegime: "PRE", rateIndexer: null,
});

let root: Root;
let box: HTMLElement;
/** Texto da tela, com espaço comum. */
const text = () => (box.textContent ?? "").replace(/\u00a0/g, " ");
/** Botão da tela pelo texto exato. */
const button = (label: string) => Array.from(box.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);
/** Mostra o passo de ofertas com uma condição. */
const showOffers = (flowProduct: FlowProduct, details: ReturnType<typeof condition>) => {
  mocks.data = { flowProduct, flowResults: [{ status_id: STATUS.COM_CONDICOES, is_selected: true, details }], flowSimulatedWith: { requested_value: 80000, installments: 12, monthly_income: 10000 } };
  return act(async () => root.render(<FlowOffersStep />));
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  mocks.update.mockReset();
  mocks.call.mockReset();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("Car Equity: ordem das etapas", () => {
  /** Nomes da régua, na ordem. */
  const labels = (manifest: typeof AutoEquityManifest) => Object.values(manifest.meta.steps).map((s) => s.label).filter(Boolean);

  it("com ofertas: renda antes do crédito, e só \"Seus dados\" depois do preço", () => {
    expect(labels(AutoEquityOffersManifest)).toEqual(["Seu veículo", "Sua renda", "Seu crédito", "Ofertas", "Seus dados"]);
    expect(AutoEquityOffersManifest.steps[2]).toBe(Step2Income);
    expect(AutoEquityOffersManifest.steps[3]).toBe(Step3Credit);
  });

  it("sem ofertas: a mesma ordem", () => {
    expect(labels(AutoEquityManifest)).toEqual(["Seu veículo", "Sua renda", "Seu crédito", "Seus dados"]);
    expect(AutoEquityManifest.steps[2]).toBe(Step2Income);
    expect(AutoEquityManifest.steps[3]).toBe(Step3Credit);
  });

  const income = { monthly_income: 10000, professional_status: "Assalariado", profession: "Teste", credit_restriction: false };
  const inputs = { ...income, vehicle_value: 100000, vehicle_paid: true, requested_value: 80000, installments: 12, loan_purpose: "Outros" };

  it("a renda vai na simulação e segue até as ofertas", async () => {
    mocks.step = 3;
    mocks.call.mockResolvedValue({ consults: [] });
    mocks.data = { rules: { max_loan_percentage: 80 }, flowInputs: inputs };
    await act(async () => root.render(<Step3Credit />));
    await act(async () => { button("Consultar condições")?.click(); });
    expect(mocks.call.mock.calls[0][0].simulation_details).toMatchObject(income);
    expect(mocks.update.mock.calls[0][0].meta.step).toBe(4);
    expect(mocks.update.mock.calls[0][0].data.flowInputs).toMatchObject(income);
  });

  it("sem ofertas, \"Continuar\" guarda a renda e avança sem simular", async () => {
    mocks.step = 3;
    mocks.data = { rules: { max_loan_percentage: 80, show_offers_step: false }, flowInputs: inputs };
    await act(async () => root.render(<Step3Credit />));
    await act(async () => { button("Continuar")?.click(); });
    expect(mocks.call).not.toHaveBeenCalled();
    expect(mocks.update.mock.calls[0][0].meta.step).toBe(4);
    expect(mocks.update.mock.calls[0][0].data.flowInputs).toMatchObject(income);
  });
});

describe("Car Equity: parcela única", () => {
  it("\"de até\" só no Price com a 1ª maior; igual é \"de\"; o resto mostra as duas", () => {
    expect(installmentPrefix("PRICE", 7542.71, 7527.38)).toBe("de até");
    expect(installmentPrefix("PRICE", 7542.71, 7542.71)).toBe("de");
    expect(installmentPrefix("PRICE", 100, 101)).toBeNull();
    expect(installmentPrefix("PRICE", 100, null)).toBeNull();
    expect(installmentPrefix("SAC", 100, 50)).toBeNull();
  });

  it("passo de ofertas: só a maior, com a frase dos seguros e \"Ver detalhes\"", async () => {
    await showOffers("auto_equity", condition(7527.38));
    expect(text()).toContain("12x de atéR$ 7.542,71");
    expect(text()).not.toMatch(/7\.527,38|1ª parcela|última parcela/);
    expect(button("Ver detalhes →")).toBeDefined();
    expect(text()).toContain(INSURANCE_NOTE);
  });

  it("parcelas iguais: \"12x de\", sem dizer que o seguro diminui", async () => {
    await showOffers("auto_equity", condition(7542.71));
    expect(text()).toContain("12x deR$ 7.542,71");
    expect(text()).not.toContain(INSURANCE_NOTE);
  });

  it("com carrossel: cada opção mostra a sua parcela, e a frase só vale no Price", async () => {
    await showOffers("auto_equity", condition(7527.38));
    const results = mocks.data.flowResults as { details: object }[];
    results.push({ ...results[0], details: { ...condition(900, "SAC"), idProduto: "credito_pessoal", produto: "Crédito Pessoal", taxaJurosMensal: 4.6 } });
    await act(async () => root.render(<FlowOffersStep key="2" />));
    expect(box.querySelectorAll("[data-option]")).toHaveLength(2);
    expect(text()).toContain("12x de atéR$ 7.542,71");
    expect(text()).toContain(INSURANCE_NOTE);
    await act(async () => { box.querySelectorAll<HTMLElement>("[data-option]")[1].click(); });
    expect(text()).toContain("1ª parcelaR$ 7.542,71aúltima parcelaR$ 900,00");
    expect(text()).not.toContain(INSURANCE_NOTE);
  });

  it("Home Equity continua com a 1ª, a última e \"Ver detalhes\"", async () => {
    await showOffers("home_equity", condition(7527.38));
    expect(text()).toContain("12x1ª parcelaR$ 7.542,71aúltima parcelaR$ 7.527,38");
    expect(button("Ver detalhes →")).toBeDefined();
    expect(text()).not.toContain(INSURANCE_NOTE);
  });

  it("o \"*\": seguros no Car Equity só com \"de até\"; e também no fim do Ver detalhes de Home e Car Equity", async () => {
    expect(autoEquityNote("de até")).toContain(INSURANCE_NOTE);
    expect(autoEquityNote(null)).not.toContain("seguro");
    const saved = condition(7527.38) as unknown as FlowCondition;
    for (const [flowProduct, note] of [["home_equity", HOME_EQUITY_NOTE], ["auto_equity", autoEquityNote("de até")]] as const) {
      await act(async () => root.render(
        <DetailSheet key={flowProduct} open onOpenChange={vi.fn()} condition={saved} schedule={[]} options={[saved]} knownSchedules={{}} data={{ flowProduct }} inputs={null} propertyValue={100000} savedOnly />,
      ));
      expect(document.body.textContent).toContain(note);
    }
  });

  it("Minhas simulações: a mesma regra nas condições gravadas", () => {
    const bank = { id_produto: "CGA_PRICE", produto: "CGA (Price)", tabela: "PRICE", taxa_mensal: 1.85, installments: 12, installment_value: 7542.71, last_installment_value: 7527.38 } as CustomerBank;
    expect(optionsFromBanks([bank], "auto_equity")[0]).toMatchObject({ first: 7542.71, prefix: "de até" });
    expect(optionsFromBanks([bank], "home_equity")[0].prefix).toBeNull();
  });
});

describe("Car Equity: e-mail do envio", () => {
  type Render = (product: string, consults: unknown[], payload: unknown, values: unknown) => { html: string };
  /** HTML do e-mail com as condições. */
  const email = async (product: string, ...details: ReturnType<typeof condition>[]) => {
    vi.stubGlobal("Deno", { env: { get: () => "https://wallet.example.invalid" } });
    const path = "../../supabase/functions/financial-gateway/flowcredi-notifications.ts";
    const { generateUserEmailNotificationHtml } = (await import(/* @vite-ignore */ path)) as { generateUserEmailNotificationHtml: Render };
    return generateUserEmailNotificationHtml(product, details.map((d) => ({ details: d })), { entity: { name: "Cliente Teste" } }, { valorImovel: 100000, valorFinanciado: 80000, prazo: 12, protocolo: "p-1" }).html;
  };
  /** Texto visível do e-mail, com espaço comum. */
  const visible = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  it("box no centro, com a taxa e uma parcela só, e a frase dos seguros", async () => {
    const html = await email("auto_equity", condition(7527.38));
    expect(html).toMatch(/<td align="center"[^>]*>\s*<table width="280"/);
    expect(visible(html)).toContain("Pré-fixado · Price 1,85% a.m.*");
    expect(visible(html)).toContain("12x de até R$ 7.542,71");
    expect(visible(html)).not.toMatch(/7\.527,38|última parcela/i);
    expect(visible(html)).toContain(INSURANCE_NOTE);
  });

  it("mais de uma opção: um box por opção, com o nome do produto, da menor taxa para a maior", async () => {
    const html = await email("auto_equity", condition(7527.38), { ...condition(900, "SAC"), idProduto: "credito_pessoal", produto: "Crédito Pessoal", taxaJurosMensal: 4.6 });
    expect(html.match(/<table width="280"/g)).toHaveLength(2);
    expect(visible(html)).toMatch(/CGA · Price 1,85% a\.m\.\* .*12x de até R\$ 7\.542,71 .*Crédito Pessoal · SAC 4,60% a\.m\.\* .*12x R\$ 7\.542,71 a R\$ 900,00/);
    expect(visible(html)).toContain("Na tabela Price, a parcela já inclui seguros e tarifa.");
  });

  it("parcelas iguais: sem a frase; Home Equity sem mudança", async () => {
    expect(visible(await email("auto_equity", condition(7542.71)))).not.toContain(INSURANCE_NOTE);
    const home = visible(await email("home_equity", condition(7527.38)));
    expect(home).toMatch(/1ª parcela R\$ 7\.542,71 Última parcela R\$ 7\.527,38/);
    expect(home).not.toContain(INSURANCE_NOTE);
  });
});
