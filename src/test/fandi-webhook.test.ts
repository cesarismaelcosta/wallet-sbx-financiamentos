// @vitest-environment node
/**
 * @fileoverview Testes da Fandi (carros e caminhões): simulação enviada e retorno (webhook) com assinatura e status
 * @path src/test/fandi-webhook.test.ts
 *
 * Cobre `financial-gateway-webhook/fandi-service.ts` (`tratarWebhookFandi`) e `financial-gateway/fandi-service.ts`
 * (`processSimulationFandi`: pedido enviado e endereço de retorno, que o webhook tem de aceitar). Banco, cliente do
 * Supabase, alerta e captura de IP simulados; a assinatura é calculada de verdade com um segredo falso.
 *
 * Histórico:
 * - 31/12/2026: a simulação é lida pela conexão direta, com o parceiro em texto, como o banco devolve; banco fora recusa (v223).
 * - 31/12/2026: assinatura certa e simulação que ainda não existe: guarda o aviso e responde sucesso (v215).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: criado (estratégia de testes, produto Fandi, que não tinha teste).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** O que cada teste simula e o que foi gravado. */
const state = vi.hoisted(() => ({
  simulations: [] as unknown[],
  dbError: null as null | { message: string },
  knownBanks: [] as { id: number }[],
  writes: [] as { text: string; values: unknown[] }[],
  alert: vi.fn(),
}));

// Nada mais é lido pelo cliente do Supabase: uma leitura por ele quebraria o teste
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: () => ({}) }));
vi.mock("../../supabase/functions/_shared/db.ts", () => {
  /** Comando dentro da transação: guarda o texto e os valores, e devolve o id gravado. */
  const tx = (strings: TemplateStringsArray, ...values: unknown[]) => {
    state.writes.push({ text: strings.join("?"), values });
    return Promise.resolve([{ id: values[0] }]);
  };
  const sql = Object.assign(
    (strings: TemplateStringsArray, ..._values: unknown[]) => {
      const text = strings.join("");
      if (text.includes("save_simulation_events")) return Promise.resolve([{ r: { ok: true } }]);
      if (text.includes("FROM simulations s")) return state.dbError ? Promise.reject(state.dbError) : Promise.resolve(state.simulations);
      return Promise.resolve(text.includes("financial_institutions") ? state.knownBanks : []);
    },
    { begin: async (cb: (t: typeof tx) => unknown) => cb(tx) },
  );
  return { sql };
});
vi.mock("../../supabase/functions/_shared/infrastructure.ts", () => ({
  captureInfrastructureSync: () => ({ ip_address: "1.1.1.1", geoPending: false }),
  captureInfrastructure: async () => ({ ip_address: "1.1.1.1", country: "BR", state: "SP", city: "SP", user_agent: "t", device_type: "Desktop", operating_system: "Linux" }),
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: state.alert }));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "sb_secret_teste" }));

/** Segredo inventado da assinatura. */
const SECRET = "segredo-falso-webhook";
/** Simulação do teste. */
const SIM = "sim-1";
/** Registro a gravar, que vem no endereço do aviso. */
const UPD = "upd-1";

/** Monta os parâmetros da URL assinados como o financial-gateway assina para a Fandi. */
async function signedParams(ts = Date.now(), sim = SIM, upd = UPD, secret = SECRET) {
  const { generateSignature } = (await import(/* @vite-ignore */ String("../../supabase/functions/_shared/crypto.ts"))) as unknown as {
    generateSignature: (p: string, s: string) => Promise<string>;
  };
  return [sim, upd, String(ts), await generateSignature(`${sim}.${upd}.${ts}`, secret)];
}

/** Aviso da Fandi com o código do banco dado (sem código = proposta recusada). */
const body = (bacen?: string) =>
  new Request("https://x/functions/v1/financial-gateway-webhook/fandi", {
    method: "POST",
    body: JSON.stringify({
      CodigoProposta: 777,
      Simulacao: { CodigoBacen: bacen, QuantidadeParcelas: 48, ValorEntrada: 10000, ValorParcela: 1500, NomeIF: "Banco Teste" },
      Veiculo: { Valor: 80000 },
    }),
  });

/** Carrega o tratamento do aviso da Fandi (webhook). */
async function handler() {
  const m = (await import(/* @vite-ignore */ String("../../supabase/functions/financial-gateway-webhook/fandi-service.ts"))) as unknown as {
    tratarWebhookFandi: (r: Request, p: string[]) => Promise<Record<string, unknown>>;
  };
  return m.tratarWebhookFandi;
}

beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: (n: string) => ({ WEBHOOK_MASTER_SECRET: SECRET, SUPABASE_URL: "https://x" })[n] } });
  state.simulations = [{ id: SIM, partner_id: "2", simulation_updates: [] }];
  state.dbError = null;
  state.knownBanks = [{ id: 341 }];
  state.writes = [];
  state.alert.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("tratarWebhookFandi: segurança", () => {
  it("recusa URL sem todos os parâmetros", async () => {
    const fn = await handler();
    await expect(fn(body("341"), [SIM, UPD])).rejects.toThrow("Parâmetros de segurança ausentes");
  });

  it("recusa aviso com mais de 5 minutos", async () => {
    const fn = await handler();
    await expect(fn(body("341"), await signedParams(Date.now() - 6 * 60 * 1000))).rejects.toThrow("Janela de validade");
  });

  it("recusa assinatura feita com outro segredo ou para outra simulação", async () => {
    const fn = await handler();
    await expect(fn(body("341"), await signedParams(Date.now(), SIM, UPD, "outro"))).rejects.toThrow("Assinatura digital inválida");
    const [, , ts, sig] = await signedParams(Date.now(), "sim-2");
    await expect(fn(body("341"), [SIM, UPD, ts, sig])).rejects.toThrow("Assinatura digital inválida");
  });

  it("sem WEBHOOK_MASTER_SECRET não aceita nada", async () => {
    vi.stubGlobal("Deno", { env: { get: () => undefined } });
    const fn = await handler();
    await expect(fn(body("341"), await signedParams())).rejects.toThrow("WEBHOOK_MASTER_SECRET");
  });

  it("simulação que ainda não existe: guarda o aviso, sem gravar nada na simulação", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] }); // a segunda conferência é só depois de 1 minuto
    const fn = await handler();
    state.simulations = [];
    await expect(fn(body("341"), await signedParams())).resolves.toMatchObject({ success: true, message: "Aviso recebido" });
    expect(state.writes).toHaveLength(0);
    vi.useRealTimers();
  });

  it("banco fora na busca da simulação: erro sem detalhe do banco, e nada é gravado", async () => {
    const fn = await handler();
    state.dbError = { message: "permission denied for table simulations" };
    await expect(fn(body("341"), await signedParams())).rejects.toThrow("Falha interna de banco de dados");
    expect(state.writes).toHaveLength(0);
  });

  it("recusa simulação que não é da Fandi", async () => {
    const fn = await handler();
    state.simulations = [{ id: SIM, partner_id: "5", simulation_updates: [] }];
    await expect(fn(body("341"), await signedParams())).rejects.toThrow("Cross-Tenant");
    expect(state.writes).toHaveLength(0);
  });
});

describe("tratarWebhookFandi: gravação", () => {
  it("aviso repetido responde sucesso e não grava de novo", async () => {
    const fn = await handler();
    state.simulations = [{ id: SIM, partner_id: "2", simulation_updates: [{ id: UPD }] }];
    const r = await fn(body("341"), await signedParams());
    expect(r).toMatchObject({ success: true, message: "Evento já registrado" });
    expect(state.writes).toHaveLength(0);
  });

  it("com código do banco: Aprovada (1), grava o banco e os valores", async () => {
    const fn = await handler();
    const r = await fn(body("341"), await signedParams());
    expect(r).toMatchObject({ success: true, status_applied: 1, fandi_id: 777 });
    const update = state.writes.find((w) => w.text.includes("UPDATE simulations"))!;
    expect(update.values).toEqual([1, 341, SIM]);
    const insert = state.writes.find((w) => w.text.includes("INSERT INTO simulation_updates"))!;
    expect(insert.values[0]).toBe(UPD);
    expect(insert.values).toContainEqual(expect.objectContaining({ installments: 48, down_payment: 10000, installment_value: 1500, requested_value: 80000, bacen_code: "341" }));
    expect(state.alert).not.toHaveBeenCalled();
  });

  it("sem código do banco: Recusada (2), sem banco", async () => {
    const fn = await handler();
    const r = await fn(body(undefined), await signedParams());
    expect(r).toMatchObject({ status_applied: 2 });
    expect(state.writes.find((w) => w.text.includes("UPDATE simulations"))!.values).toEqual([2, null, SIM]);
  });

  it("banco fora do cadastro: grava sem o banco e avisa a equipe", async () => {
    const fn = await handler();
    state.knownBanks = [];
    const r = await fn(body("999"), await signedParams());
    expect(r).toMatchObject({ status_applied: 1 });
    expect(state.writes.find((w) => w.text.includes("UPDATE simulations"))!.values).toEqual([1, null, SIM]);
    expect(state.alert).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ alert: "financial_institution_unmapped" }));
  });
});

describe("simulação da Fandi (carros e caminhões): pedido enviado e endereço de retorno", () => {
  type Sim = (p: Record<string, unknown>, rules: Record<string, unknown>) => Promise<{ success: boolean; consults: { status_id: number }[] }>;
  /** Carrega a simulação da Fandi (financial-gateway). */
  const loadSim = async () => ((await import(/* @vite-ignore */ String("../../supabase/functions/financial-gateway/fandi-service.ts"))) as unknown as { processSimulationFandi: Sim }).processSimulationFandi;

  /** Simulação de um caminhão de R$ 200.000 com R$ 50.000 de entrada, cliente com documento e celular pontuados. */
  const payload = (over: Record<string, unknown> = {}) => ({
    simulation_id: SIM,
    entity: { entity_id: "1", name: "Cliente", document: "123.456.789-01", phone: "(11) 99999-0000", birth_date: "1985-06-15" },
    offer: { offer_id: 55, offer_value: 200000, vehicle_details: { manufacture_year: 2019, model_year: 2020, fipe_code: "509001-1" } },
    event: { event_id: 900 },
    seller: { seller_id: 4 },
    integration_details: { cnpjLoja: "12345678000199" },
    simulation_details: { requested_value: 200000, down_payment_amount: 50000, installments: 48 },
    ...over,
  });

  type GuidBody = { cliente: Record<string, unknown>; veiculo: Record<string, unknown>; simulacao: Record<string, unknown>; config: Record<string, unknown> & { urlCallback: string } };
  let guidBody: GuidBody | undefined;
  beforeEach(() => {
    guidBody = undefined;
    vi.stubGlobal("Deno", { env: { get: (n: string) => ({ WEBHOOK_MASTER_SECRET: SECRET, SUPABASE_URL: "https://x", FANDI_API_KEY: "chave-falsa" })[n] } });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      guidBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ retorno: null, message: "parado no teste" }), { status: 200 });
    }));
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("manda à Fandi o cliente só com números, o veículo e o código do lote (evento/oferta)", async () => {
    const sim = await loadSim();
    const r = await sim(payload(), {});
    expect(r.success).toBe(false);
    expect(r.consults[0].status_id).toBe(8);
    expect(guidBody!.cliente).toMatchObject({ cpfCnpj: "12345678901", celular: "11999990000" });
    expect(guidBody!.veiculo).toMatchObject({ valorVeiculo: 200000, anoFabricacao: 2019, anoModelo: 2020, fipe: "509001-1" });
    expect(guidBody!.simulacao).toEqual({ valorEntrada: 50000, quantidadeParcelas: 48 });
    expect(guidBody!.config).toMatchObject({ chaveAcesso: "chave-falsa", cnpjLoja: "12345678000199", codigoParceiro: "900/55" });
    expect(guidBody!.config).not.toHaveProperty("cpfVendedor");
  });

  it("contrato: o endereço de retorno que vai para a Fandi é aceito pelo nosso webhook", async () => {
    const sim = await loadSim();
    await sim(payload(), {});
    const callback = new URL(guidBody!.config.urlCallback);
    expect(callback.origin).toBe("https://x");
    const params = callback.pathname.split("/fandi/")[1].split("/");
    expect(params[0]).toBe(SIM);
    state.simulations = [{ id: SIM, partner_id: "2", simulation_updates: [] }];
    const fn = await handler();
    await expect(fn(body("341"), params)).resolves.toMatchObject({ success: true, status_applied: 1, update_id: params[1] });
  });

  it("valor pedido fora do lote é recusado antes de chamar a Fandi", async () => {
    const sim = await loadSim();
    await expect(sim(payload({ simulation_details: { requested_value: 150000, installments: 48 } }), {})).rejects.toThrow("fora da faixa");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sem FANDI_API_KEY não simula", async () => {
    vi.stubGlobal("Deno", { env: { get: (n: string) => ({ WEBHOOK_MASTER_SECRET: SECRET })[n] } });
    const sim = await loadSim();
    await expect(sim(payload(), {})).rejects.toThrow("FANDI_API_KEY");
  });
});
