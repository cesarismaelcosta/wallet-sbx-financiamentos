// @vitest-environment node
/**
 * @fileoverview Testes das entradas do Car Equity (crédito com garantia de veículo) e das regras comuns da FlowCredi
 * @path src/test/flowcredi-car-equity.test.ts
 *
 * Cobre `financial-gateway/flowcredi-auto-equity-service.ts` (`buildAutoEquityInputs`) e, de
 * `financial-gateway/flowcredi-service.ts`, `assertRequiredConsents`, `optionalIncome`, `assertTermByAge`,
 * `flowEnv`, `fmtCpf` e `fmtCep`. Cobre também a simulação (`processFlowcrediAutoEquity`) com a FlowCredi simulada no
 * teste: o pedido vai sem o código do produto, só o produto da rota é gravado e mostrado, e a etapa de ofertas ligada por padrão.
 *
 * Histórico:
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 28/12/2026: pedido sem o código do produto e parcelas com banco e código (v168).
 * - 28/12/2026: produtos da rota e etapa de ofertas por padrão (v167).
 * - 25/12/2026: criado (estratégia de testes, produto Car Equity, que não tinha teste).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

const GW = "../../supabase/functions/financial-gateway";

type Payload = Record<string, unknown>;
type Build = (p: Payload, rules?: Record<string, unknown>) => { req: Record<string, unknown>; placa: string; uf: string; quitado: boolean; saldoDevedor: number };

/** Carrega a validação do Car Equity. */
const loadAuto = async () => ((await import(/* @vite-ignore */ `${GW}/flowcredi-auto-equity-service.ts`)) as { buildAutoEquityInputs: Build }).buildAutoEquityInputs;
/** Carrega as regras comuns da FlowCredi. */
const loadCommon = async () =>
  (await import(/* @vite-ignore */ `${GW}/flowcredi-service.ts`)) as {
    assertRequiredConsents: (p: Payload) => void;
    optionalIncome: (v: unknown, min: unknown) => number | undefined;
    assertTermByAge: (birth: string, prazo: number, limit: unknown) => void;
    flowEnv: (p: Payload) => string;
    fmtCpf: (c: string) => string;
    fmtCep: (c: unknown) => string;
  };

/** Pedido válido de Car Equity; cada teste troca só o que quer testar. */
const payload = (sim: Record<string, unknown> = {}, entity: Record<string, unknown> = {}): Payload => ({
  entity: { entity_type: "F", birth_date: "1985-06-15", ...entity },
  simulation_details: {
    vehicle_plate: "abc1d23", vehicle_year: "2020", vehicle_state: "sp", vehicle_value: 80000,
    vehicle_paid: true, requested_value: 30000, installments: 48, loan_purpose: "Reforma de casa", ...sim,
  },
});

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-25T12:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("buildAutoEquityInputs", () => {
  it("pedido válido vira o corpo da simulação CGA, com placa e UF em maiúsculas", async () => {
    const build = await loadAuto();
    const r = build(payload());
    expect(r.placa).toBe("ABC1D23");
    expect(r.uf).toBe("SP");
    expect(r.req).toMatchObject({ valorImovel: 80000, valorFinanciado: 30000, prazo: 48, tipoCredito: "CGA", dataNascimento: "1985-06-15", env: "production" });
  });

  it("só pessoa física", async () => {
    const build = await loadAuto();
    expect(() => build(payload({}, { entity_type: "J" }))).toThrow("apenas para pessoa física");
  });

  it("recusa placa, ano, UF e nascimento inválidos", async () => {
    const build = await loadAuto();
    expect(() => build(payload({ vehicle_plate: "12345" }))).toThrow("placa");
    expect(() => build(payload({ vehicle_year: "1900" }))).toThrow("ano de fabricação");
    expect(() => build(payload({ vehicle_state: "XX" }))).toThrow("UF de licenciamento");
    expect(() => build(payload({}, { birth_date: "" }))).toThrow("data de nascimento");
  });

  it("UF fora da lista da rota é recusada", async () => {
    const build = await loadAuto();
    expect(() => build(payload({ vehicle_state: "RJ" }), { allowed_licensing_states: ["SP", "MG"] })).toThrow("RJ ainda não são aceitos");
  });

  it("crédito máximo = % do veículo menos o saldo devedor", async () => {
    const build = await loadAuto();
    const rules = { max_loan_percentage: 50, min_loan_amount: 5000 };
    expect(() => build(payload({ requested_value: 40000 }), rules)).not.toThrow();
    expect(() => build(payload({ requested_value: 40001 }), rules)).toThrow("entre R$ 5.000 e R$ 40.000");
    const comSaldo = payload({ vehicle_paid: false, outstanding_balance: 20000, outstanding_bank: "Banco X", requested_value: 20001 });
    expect(() => build(comSaldo, rules)).toThrow("entre R$ 5.000 e R$ 20.000");
  });

  it("saldo devedor que não deixa crédito mínimo é recusado", async () => {
    const build = await loadAuto();
    const p = payload({ vehicle_paid: false, outstanding_balance: 79000, outstanding_bank: "Banco X", requested_value: 1000 });
    expect(() => build(p, { min_loan_amount: 5000 })).toThrow("saldo devedor não permite crédito");
  });

  it("veículo não quitado exige o banco do financiamento", async () => {
    const build = await loadAuto();
    expect(() => build(payload({ vehicle_paid: false, outstanding_balance: 1000, outstanding_bank: "" }))).toThrow("banco do financiamento");
  });

  it("parcelas só da lista da API e até o máximo da rota (60 por padrão)", async () => {
    const build = await loadAuto();
    expect(() => build(payload({ installments: 50 }))).toThrow("número de parcelas");
    expect(() => build(payload({ installments: 66 }))).toThrow("número de parcelas");
    expect(() => build(payload({ installments: 66 }), { max_term_months: 70 })).not.toThrow();
  });

  it("motivo do crédito só da lista", async () => {
    const build = await loadAuto();
    expect(() => build(payload({ loan_purpose: "Viagem" }))).toThrow("motivo do crédito");
  });
});

describe("regras comuns da FlowCredi", () => {
  it("aceites obrigatórios: falta um, a proposta não sai", async () => {
    const { assertRequiredConsents } = await loadCommon();
    const consent_configs = [{ id: 1, is_required: true }, { id: 2, is_required: false }];
    expect(() => assertRequiredConsents({ consent_configs, consents: [{ consent_id: 1, acceptedConsents: true }] })).not.toThrow();
    expect(() => assertRequiredConsents({ consent_configs, consents: [{ consent_id: 2 }] })).toThrow("termos obrigatórios");
    expect(() => assertRequiredConsents({ consent_configs, consents: [{ consent_id: 1, acceptedConsents: false }] })).toThrow("termos obrigatórios");
  });

  it("renda opcional: vazia passa; abaixo do mínimo da rota é recusada", async () => {
    const { optionalIncome } = await loadCommon();
    expect(optionalIncome("", 3000)).toBeUndefined();
    expect(optionalIncome(5000.555, 3000)).toBe(5000.56);
    expect(() => optionalIncome(2000, 3000)).toThrow("pelo menos R$ 3.000");
  });

  it("prazo pela idade: o prazo não pode passar do limite de idade no fim do contrato", async () => {
    const { assertTermByAge } = await loadCommon();
    // nascido em 25/12/1956 = 70 anos (840 meses) em 25/12/2026; limite 900 meses => até 60 meses
    expect(() => assertTermByAge("1956-12-25", 60, 900)).not.toThrow();
    expect(() => assertTermByAge("1956-12-25", 61, 900)).toThrow("prazo máximo é de 60 meses");
    expect(() => assertTermByAge("1940-01-01", 12, 900)).toThrow("não é possível contratar");
    expect(() => assertTermByAge("1940-01-01", 12, null)).not.toThrow();
  });

  it("ambiente do parceiro: só staging explícito vai para homologação da FlowCredi", async () => {
    const { flowEnv } = await loadCommon();
    expect(flowEnv({ integration_details: { partner_environment: "Staging" } })).toBe("staging");
    expect(flowEnv({ integration_details: { partner_environment: "qualquer" } })).toBe("production");
    expect(flowEnv({})).toBe("production");
  });

  it("CPF e CEP no formato da API", async () => {
    const { fmtCpf, fmtCep } = await loadCommon();
    expect(fmtCpf("12345678901")).toBe("123.456.789-01");
    expect(fmtCep("01310100")).toBe("01310-100");
    expect(fmtCep("01310-100")).toBe("01310-100");
    expect(fmtCep("123")).toBe("");
  });
});

describe("produtos da rota e etapa de ofertas", () => {
  /** Resposta da FlowCredi com os valores da simulação real de 21/12/2026 (R$ 40.000 em 48 meses). */
  const item = (idProduto: string, produto: string, tabela: string, taxaJurosMensal: number, primeiraParcela: number, ultimaParcela: number) => ({
    tipoCredito: "CGA", idProduto, produto, banco: "Flow", seguradora: { id: "S1", nomeProduto: "x", nomeSeguradora: "x" }, tabela, taxaJurosMensal,
    taxaJurosAnual: 24.6, primeiraParcela, ultimaParcela, valorFinanciado: 40000, valorEntrada: 40000, valorSubsidio: 0, prazo: 48,
  });
  const ALL = [
    item("CGA_PRICE", "CGA (Price)", "PRICE", 1.85, 1303.46, 1295.31),
    item("credito_pessoal", "Crédito Pessoal", "SAC", 4.6, 2698.33, 896.83),
    item("cheque_especial", "Cheque Especial", "SAC", 8, 4058.33, 925.17),
  ];
  const RULES = { visible_bank_conditions: { Flow: ["CGA_PRICE"] } };
  type Consult = { is_selected: boolean; installment_value: number | null; details?: { idProduto: string } };
  type Process = (p: Payload, rules: Record<string, unknown>, step: string) => Promise<{ action: string; result: { consults: Consult[] } }>;
  let bodies: Record<string, unknown>[] = [];

  /**
   * Simula com a FlowCredi falsa: código sem banco volta vazio (como na simulação real de 28/12/2026); banco e código
   * juntos devolvem só aquela condição, com as parcelas.
   */
  const simulate = async (rules: Record<string, unknown>, answer: typeof ALL = ALL) => {
    bodies = [];
    vi.stubGlobal("Deno", { env: { get: () => "chave-falsa" } });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === "GET") return new Response("[]", { status: 200 });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      bodies.push(body);
      if (!body.idProduto) return new Response(JSON.stringify(answer), { status: 200 });
      if (!body.banco) return new Response("{}", { status: 404 });
      const one = answer.filter((i) => i.idProduto === body.idProduto && i.banco === body.banco);
      return new Response(JSON.stringify(one.map((i) => ({ ...i, parcelas: [{ mes: 1, parcelaTotal: i.primeiraParcela }, { mes: 48, parcelaTotal: i.ultimaParcela }] }))), { status: 200 });
    }));
    const { processFlowcrediAutoEquity } = (await import(/* @vite-ignore */ `${GW}/flowcredi-auto-equity-service.ts`)) as { processFlowcrediAutoEquity: Process };
    return processFlowcrediAutoEquity(payload({ requested_value: 40000 }), rules, "EXECUTE_SIMULATION");
  };
  afterEach(() => vi.unstubAllGlobals());

  it("pede sem o código do produto, e só o CGA é gravado e mostrado", async () => {
    const r = await simulate(RULES);
    expect(bodies[0]).toMatchObject({ tipoCredito: "CGA" });
    expect(bodies[0]).not.toHaveProperty("idProduto");
    expect(r.result.consults.map((c) => c.details?.idProduto)).toEqual(["CGA_PRICE"]);
    expect(r.result.consults[0]).toMatchObject({ is_selected: true, installment_value: 1303.46 });
  });

  it("parcelas mês a mês: pedidas só para o CGA, com banco e código juntos", async () => {
    await simulate(RULES);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toMatchObject({ banco: "Flow", idProduto: "CGA_PRICE", retornarParcelas: true });
  });

  it("sem o CGA na resposta: sem condições, e não os outros produtos", async () => {
    const r = await simulate(RULES, ALL.slice(1));
    expect(r.result.consults).toHaveLength(1);
    expect(r.result.consults[0].details).toBeUndefined();
  });

  it("rota sem a lista: pede sem filtro e mostra todos", async () => {
    const r = await simulate({});
    expect(bodies[0]).not.toHaveProperty("idProduto");
    expect(r.result.consults).toHaveLength(3);
  });

  it("etapa de ofertas: ligada sem a chave; desligada, a simulação é recusada sem chamar a FlowCredi", async () => {
    expect((await simulate(RULES)).action).toBe("SIMULATE");
    await expect(simulate({ ...RULES, show_offers_step: false })).rejects.toThrow("A simulação não está disponível para este produto.");
    expect(bodies).toHaveLength(0);
  });
});
