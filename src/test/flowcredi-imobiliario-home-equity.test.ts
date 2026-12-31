// @vitest-environment node
/**
 * @fileoverview Testes das entradas do Financiamento Imobiliário e do Home Equity (FlowCredi)
 * @path src/test/flowcredi-imobiliario-home-equity.test.ts
 *
 * Cobre `financial-gateway/flowcredi-mortgage-service.ts` (`buildSimRequest`, `offerCityUf`, `resolveFixedBank`) e
 * `financial-gateway/flowcredi-home-equity-service.ts` (`buildHomeEquityInputs`). Sem chamada à FlowCredi: só a
 * validação do lote e do que o cliente preencheu, contra as regras da rota. Complementa os testes de homologação
 * `flowcredi-balcao` (escolha da taxa) e `flowcredi-home-equity-term` (prazo).
 *
 * Histórico:
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: criado (estratégia de testes, produtos Imobiliário e Home Equity).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

const GW = "../../supabase/functions/financial-gateway";
type Rules = Record<string, unknown>;
type Mortgage = {
  buildSimRequest: (p: Record<string, unknown>, r: Rules) => Record<string, unknown>;
  offerCityUf: (o: Record<string, unknown>) => { cidade: string; uf: string };
  resolveFixedBank: (r: Rules) => string | null;
};
type HomeEquity = { buildHomeEquityInputs: (p: Record<string, unknown>, r: Rules) => { req: Record<string, unknown>; tipo: string; cep: string; cidade: string } };
/** Carrega a validação do Financiamento Imobiliário. */
const loadMortgage = async () => (await import(/* @vite-ignore */ `${GW}/flowcredi-mortgage-service.ts`)) as Mortgage;
/** Carrega a validação do Home Equity. */
const loadHE = async () => (await import(/* @vite-ignore */ `${GW}/flowcredi-home-equity-service.ts`)) as HomeEquity;

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-25T12:00:00Z") }));
afterEach(() => vi.useRealTimers());

/** Pedido de financiamento de um imóvel de R$ 500.000 em São Paulo. */
const mortgage = (sim: Record<string, unknown> = {}, offer: Record<string, unknown> = {}, entity: Record<string, unknown> = {}) => ({
  entity: { entity_type: "F", birth_date: "1985-06-15", ...entity },
  offer: { offer_id: 1, offer_value: 500000, location: { city: "São Paulo", state: "SP" }, ...offer },
  simulation_details: { requested_value: 300000, installments: 360, ...sim },
});

describe("Financiamento Imobiliário: buildSimRequest", () => {
  it("pedido válido vira a simulação de Financiamento com o valor do lote e a UF do imóvel", async () => {
    const { buildSimRequest } = await loadMortgage();
    expect(buildSimRequest(mortgage(), {})).toMatchObject({ valorImovel: 500000, valorFinanciado: 300000, prazo: 360, tipoCredito: "Financiamento", uf: "SP", env: "production" });
  });

  it("financia até 80% do imóvel e pelo menos R$ 10.000 (padrão)", async () => {
    const { buildSimRequest } = await loadMortgage();
    expect(() => buildSimRequest(mortgage({ requested_value: 400000 }), {})).not.toThrow();
    expect(() => buildSimRequest(mortgage({ requested_value: 400001 }), {})).toThrow("80% do valor do imóvel");
    expect(() => buildSimRequest(mortgage({ requested_value: 9000 }), {})).toThrow("R$ 10.000");
  });

  it("prazo entre 36 e 420 meses (padrão); a subcategoria do lote pode mudar o limite", async () => {
    const { buildSimRequest } = await loadMortgage();
    expect(() => buildSimRequest(mortgage({ installments: 30 }), {})).toThrow("entre 36 e 420 meses");
    const rules = { subcategory_limits: { "77": { max_term_months: 120, max_financing_percentage: 70 } } };
    expect(() => buildSimRequest(mortgage({ installments: 180 }, { subcategory_id: 77 }), rules)).toThrow("entre 36 e 120 meses");
    expect(() => buildSimRequest(mortgage({ requested_value: 360000, installments: 120 }, { subcategory_id: 77 }), rules)).toThrow("70% do valor");
  });

  it("imóvel fora da faixa de valor da rota, ou sem valor, não simula", async () => {
    const { buildSimRequest } = await loadMortgage();
    expect(() => buildSimRequest(mortgage({}, { offer_value: 2_000_000 }), { max_property_value: 1_000_000 })).toThrow("fora da faixa");
    expect(() => buildSimRequest(mortgage({}, { offer_value: 0 }), {})).toThrow("Valor do imóvel indisponível");
  });

  it("só pessoa física; banco fixo vem só da rota", async () => {
    const { buildSimRequest } = await loadMortgage();
    expect(() => buildSimRequest(mortgage({}, {}, { entity_type: "PJ" }), {})).toThrow("apenas para pessoa física");
    expect(buildSimRequest(mortgage({ banco: "Banco do cliente" }), { fixed_bank: " Itaú " })).toMatchObject({ banco: "Itaú" });
    expect(buildSimRequest(mortgage(), {})).not.toHaveProperty("banco");
  });
});

describe("Financiamento Imobiliário: cidade e UF do lote", () => {
  it("separa 'Cidade - UF' que vem junto no campo da cidade", async () => {
    const { offerCityUf } = await loadMortgage();
    expect(offerCityUf({ location: { city: "Campinas - SP", state: "" } })).toEqual({ cidade: "Campinas", uf: "SP" });
    expect(offerCityUf({ location: { city: "Santos", state: "sp" } })).toEqual({ cidade: "Santos", uf: "SP" });
  });

  it("'não informado' e UF inválida ficam vazios", async () => {
    const { offerCityUf } = await loadMortgage();
    expect(offerCityUf({ location: { city: "Não informado", state: "XX" } })).toEqual({ cidade: "", uf: "" });
  });

  it("banco fixo vazio ou em branco = sem banco fixo", async () => {
    const { resolveFixedBank } = await loadMortgage();
    expect(resolveFixedBank({ fixed_bank: "  " })).toBeNull();
    expect(resolveFixedBank({})).toBeNull();
  });
});

/** Pedido de Home Equity com um apartamento quitado de R$ 400.000. */
const he = (sim: Record<string, unknown> = {}) => ({
  entity: { entity_type: "F", birth_date: "1985-06-15" },
  simulation_details: {
    property_type: "Apartamento", property_state: "sp", property_city: "  São   Paulo ", property_zip: "01310100",
    property_value: 400000, property_paid: true, requested_value: 100000, installments: 120, ...sim,
  },
});

describe("Home Equity: buildHomeEquityInputs", () => {
  it("pedido válido vira a simulação CGI, com CEP formatado e cidade sem espaços a mais", async () => {
    const { buildHomeEquityInputs } = await loadHE();
    const r = buildHomeEquityInputs(he(), {});
    expect(r.req).toMatchObject({ valorImovel: 400000, valorFinanciado: 100000, prazo: 120, tipoCredito: "CGI", uf: "SP" });
    expect(r.cep).toBe("01310-100");
    expect(r.cidade).toBe("São Paulo");
  });

  it("tipo de imóvel só da lista, e tipos bloqueados pela rota não entram como garantia", async () => {
    const { buildHomeEquityInputs } = await loadHE();
    expect(() => buildHomeEquityInputs(he({ property_type: "Barco" }), {})).toThrow("tipo do imóvel");
    expect(() => buildHomeEquityInputs(he({ property_type: "Rural" }), { blocked_property_types: ["Rural"] })).toThrow("Rural não são aceitos");
  });

  it("crédito máximo = % por tipo do imóvel menos o saldo devedor", async () => {
    const { buildHomeEquityInputs } = await loadHE();
    const rules = { loan_percentage_by_type: { Apartamento: 50 } };
    expect(() => buildHomeEquityInputs(he({ requested_value: 200000 }), rules)).not.toThrow();
    expect(() => buildHomeEquityInputs(he({ requested_value: 200001 }), rules)).toThrow("R$ 200.000");
    const comSaldo = he({ property_paid: false, outstanding_balance: 150000, requested_value: 60000 });
    expect(() => buildHomeEquityInputs(comSaldo, rules)).toThrow("R$ 50.000");
  });

  it("saldo devedor maior que o limite: não há crédito", async () => {
    const { buildHomeEquityInputs } = await loadHE();
    expect(() => buildHomeEquityInputs(he({ property_paid: false, outstanding_balance: 400000 }), {})).toThrow("saldo devedor não permite crédito");
  });

  it("estado, cidade, CEP e valor do imóvel são obrigatórios", async () => {
    const { buildHomeEquityInputs } = await loadHE();
    expect(() => buildHomeEquityInputs(he({ property_state: "" }), {})).toThrow("estado do imóvel");
    expect(() => buildHomeEquityInputs(he({ property_city: "X" }), {})).toThrow("cidade do imóvel");
    expect(() => buildHomeEquityInputs(he({ property_zip: "123" }), {})).toThrow("CEP do imóvel");
    expect(() => buildHomeEquityInputs(he({ property_value: 0 }), {})).toThrow("valor do imóvel");
  });
});
