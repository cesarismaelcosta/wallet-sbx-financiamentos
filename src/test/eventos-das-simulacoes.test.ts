// @vitest-environment node
/**
 * @fileoverview Testes do registro das simulações (simulation_events), do aviso que chega antes e do aviso que não é nosso
 * @path src/test/eventos-das-simulacoes.test.ts
 *
 * Cobre `_shared/simulation-events.ts`, `financial-gateway/simulation-handler.ts` e `flowcredi-events.ts` (etapas e motivos),
 * os webhooks da Fandi e da FlowCredi (aviso adiantado, falso, vencido e repetido) e `foreign-webhook.ts` (alerta). O banco é
 * uma lista em memória que imita as três funções; as regras delas no banco de verdade são conferidas à parte, no SQL.
 * No fim, os gatilhos: o que está no arquivo que cria o banco, e se cada um está na aba Triggers da Ajuda; e os parceiros do
 * webhook, na aba Webhooks.
 * Sem rede; pessoas, documentos e chaves inventados.
 *
 * Histórico:
 * - 01/01/2027: FlowCredi com erro HTTP no simulador e no processo: o evento guarda `http_status`, como a Fandi.
 * - 01/01/2027: Fandi com página HTML (503 na sessão, 502 na simulação) e erro com JSON no contexto: o evento guarda o código HTTP,
 *   sem a página e sem o erro do JSON.
 * - 31/12/2026: a simulação do aviso da Fandi é lida pela conexão direta (v223). Os testes não mudam.
 * - 31/12/2026: produto e tela em cada evento (v216).
 * - 31/12/2026: criação (v215).
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Objeto qualquer. */
type Data = Record<string, unknown>;
/** Evento como fica no banco simulado. */
type Saved = Data & { id: string; origin: string; event: string; status: string; reason?: string | null; error_message?: string | null };

/** Banco em memória, falhas simuladas e o que foi enviado. */
const state = vi.hoisted(() => ({
  events: [] as Record<string, unknown>[],
  simulations: [] as { id: string; partner_id: number; external_operation_id?: string | null; status_id: number; updates: string[] }[],
  claims: [] as string[],
  eventsDown: false,
  saveDown: false,
  statusWrites: 0,
  alert: vi.fn(), logError: vi.fn(), card: vi.fn(), flow: vi.fn(),
}));

vi.mock("../../supabase/functions/_shared/db.ts", () => {
  /** Comando dentro da transação: guarda o registro e conta a troca de status da simulação. */
  const tx = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?").toLowerCase();
    if (text.includes("insert into simulation_updates")) {
      const found = state.simulations.find((s) => values.includes(s.id));
      // A Fandi manda o id do registro; na FlowCredi, quem cria é o banco
      const id = values[1] === found?.id ? String(values[0]) : "registro-novo";
      found?.updates.push(id);
      return [{ id }];
    }
    if (text.includes("update simulations")) state.statusWrites += 1;
    if (text.includes("select status_id")) return [{ status_id: 4 }];
    return [];
  };
  /** Banco em memória: as três funções dos eventos, o limite do alerta e as leituras dos webhooks. */
  const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?").toLowerCase();
    if (text.includes("save_simulation_events")) {
      if (state.eventsDown) throw new Error("banco fora");
      for (const row of values[0] as Record<string, unknown>[]) state.events.push({ ...row, id: `evento-${state.events.length + 1}` });
      return [{ r: { ok: true } }];
    }
    if (text.includes("claim_pending_simulation_events")) {
      const found = state.events.filter((e) => e.status === "pending" && !e.claimed
        && (e.simulation_id === values[0] || (!e.simulation_id && (e.raw_payload as Data).external_operation_id === values[1])));
      found.forEach((e) => { e.claimed = true; });
      return [{ r: found }];
    }
    if (text.includes("finish_simulation_event")) {
      const [id, status, reason, error_message, simulation_id, simulation_update_id] = values;
      const found = state.events.find((e) => e.id === id)!;
      Object.assign(found, { status, reason: reason ?? found.reason, error_message, simulation_id, ...(simulation_update_id ? { simulation_update_id } : {}) });
      return [{ ok: true }];
    }
    if (text.includes("claim_rate_limit_alert")) {
      const isFirst = !state.claims.includes(String(values[0]));
      state.claims.push(String(values[0]));
      return [{ ok: isFirst }];
    }
    // `partner_id` é bigint: a conexão direta devolve texto
    if (text.includes("from simulation_updates u")) {
      return state.simulations.filter((s) => s.id === values[0]).map((s) => ({ id: s.id, partner_id: String(s.partner_id), simulation_updates: s.updates.map((id) => ({ id })) }));
    }
    if (text.includes("select 1 as found from simulations")) return state.simulations.filter((s) => s.id === values[0]);
    if (text.includes("external_operation_id =")) return state.simulations.filter((s) => s.external_operation_id === values[0]).map((s) => ({ ...s, env: "staging" }));
    if (text.includes("from result_partner_types")) return [{ id: "de-para-1", status_id: 1, description: "APROVADO", alert_enabled: false }];
    if (text.includes("financial_institutions")) return [{ id: 341 }];
    return [];
  };
  return { sql: Object.assign(sql, { begin: async (run: (t: typeof tx) => unknown) => run(tx) }) };
});
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: () => ({}) }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: state.logError }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: state.alert }));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "chave-de-teste" }));
vi.mock("../../supabase/functions/_shared/financial-institutions.ts", () => ({
  normalizeInstitution: (name: string) => name.toLowerCase(), resolveInstitutions: async () => new Map(),
}));
vi.mock("../../supabase/functions/_shared/partner-results.ts", () => ({
  alertNewPartnerResults: vi.fn(), alertPartnerResult: vi.fn(), findOrCreatePartnerResult: vi.fn(async () => null),
}));
vi.mock("../../supabase/functions/_shared/infrastructure.ts", () => {
  const infra = { ip_address: "192.0.2.1", country: "BR", state: "SP", city: "São Paulo", user_agent: "teste", device_type: "Desktop", operating_system: "Linux" };
  return { captureInfrastructure: async () => infra, captureInfrastructureSync: () => ({ ...infra, geoPending: false }) };
});
vi.mock("../../supabase/functions/_shared/orchestrator-configs.ts", () => ({ isPrivateEventBlocked: () => false, resolveOrchestratorConfigs: async () => ({ rules: {} }) }));
vi.mock("../../supabase/functions/financial-gateway/credit-card-service.ts", () => ({ processSimulationCreditCard: state.card }));
vi.mock("../../supabase/functions/financial-gateway/flowcredi-mortgage-service.ts", () => ({ processFlowcrediMortgage: state.flow }));
vi.mock("../../supabase/functions/financial-gateway/flowcredi-lead-email.ts", () => ({ leadNotifications: async () => [{ template_slug: "envio" }] }));
vi.mock("../../supabase/functions/financial-gateway/persist-data.ts", () => {
  /** Salva a simulação na lista em memória, como a transação do gateway. */
  const save = (payload: Data, result: { consults: Data[] }) => {
    if (state.saveDown) throw new Error("banco recusou a gravação");
    const id = String(payload.simulation_id);
    if (!state.simulations.some((s) => s.id === id)) {
      state.simulations.push({ id, partner_id: Number(payload.partner_id), external_operation_id: result.consults[0]?.external_operation_id as string, status_id: 4, updates: [] });
    }
    return id;
  };
  return {
    insertSimulationData: async (_sql: unknown, payload: Data, _infra: unknown, result: { consults: Data[] }) => ({ simulation_id: save(payload, result), simulation_update_id: "registro-1" }),
    updateSimulationData: async (_sql: unknown, _id: string, payload: Data, _infra: unknown, result: { consults: Data[] }) => { save(payload, result); return "registro-2"; },
  };
});

/** Segredo inventado das assinaturas. */
const SECRET = "segredo-falso";
/** Simulação dos testes. */
const SIM = "11111111-1111-4111-8111-111111111111";
/** Registro que vem no endereço do aviso da Fandi. */
const UPDATE = "22222222-2222-4222-8222-222222222222";
/** Processo da FlowCredi. */
const PROCESS = "processo-1";
/** Pasta das Edge Functions. */
const root = "../../supabase/functions/";
/** Carrega um arquivo das Edge Functions. */
const load = (file: string) => import(/* @vite-ignore */ String(root + file));

/** Eventos gravados. */
const events = () => state.events as Saved[];
/** Etapas gravadas, no formato "origem evento situação motivo". */
const steps = () => events().map((e) => [e.origin, e.event, e.status, e.reason].filter(Boolean).join(" "));
/** Espera a tarefa em segundo plano chegar ao resultado esperado. */
const eventually = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 5 });
/** Dá tempo para o que roda em segundo plano terminar, quando o esperado é nada acontecer. */
const settle = () => vi.advanceTimersByTimeAsync(50);
/** Alertas enviados. */
const alerts = () => state.alert.mock.calls.map(([, params]) => params as { alert: string; subject: string; details: { rows: [string, unknown][] } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.clearAllMocks();
  Object.assign(state, { events: [], simulations: [], claims: [], eventsDown: false, saveDown: false, statusWrites: 0 });
  const env: Record<string, string> = {
    WEBHOOK_MASTER_SECRET: SECRET, FLOWCREDI_WEBHOOK_SECRET: SECRET, FLOWCREDI_API_KEY: "chave-falsa", FANDI_API_KEY: "chave-falsa", SUPABASE_URL: "https://x.invalid",
  };
  vi.stubGlobal("Deno", { env: { get: (name: string) => env[name] } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("o que é gravado em cada evento", () => {
  it.each([
    [Object.assign(new Error("The signal timed out"), { name: "TimeoutError" }), "timeout"],
    [new Error("OFFER_NOT_FOUND"), "offer_unavailable"],
    [new Error("FORBIDDEN: visita de outra pessoa"), "access_denied"],
    [Object.assign(new Error("Informe o prazo."), { flowBusiness: true }), "validation_error"],
    [new Error("FLOWCREDI_NOT_CONFIGURED: chave ausente"), "internal_error"],
    [new Error("FANDI_HTTP_500: erro"), "partner_error"],
    [new Error("qualquer outro"), "internal_error"],
  ])("motivo da falha %#", async (error, reason) => {
    const { eventReason } = await load("_shared/simulation-events.ts");
    expect(eventReason(error)).toBe(reason);
  });

  it("dado pessoal e segredo não entram no conteúdo nem no texto do erro", async () => {
    const { eventPayload, eventErrorText } = await load("_shared/simulation-events.ts");
    const saved = JSON.stringify(eventPayload({
      cliente: { nome: "Maria Teste", cpfCnpj: "00000000000", email: "maria@exemplo.invalid", celular: "11900000000" },
      veiculo: { placa: "ABC1D23", valor: 80000 }, texto: "responder para maria@exemplo.invalid", api_key: "chave-secreta-1",
    }));
    for (const hidden of ["Maria", "00000000000", "maria@", "11900000000", "ABC1D23", "chave-secreta-1"]) expect(saved).not.toContain(hidden);
    expect(saved).toContain("80000");
    const text = eventErrorText("Cliente MARIA TESTE (maria@exemplo.invalid) recusado", ["Maria Teste"]);
    expect(text).not.toMatch(/maria teste|maria@/i);
    expect(text).toContain("recusado");
  });

  it("conteúdo grande demais: fica só o tamanho", async () => {
    const { eventPayload } = await load("_shared/simulation-events.ts");
    expect(eventPayload({ texto: "x ".repeat(60_000) })).toMatchObject({ truncated: true });
  });
});

describe("etapas da simulação", () => {
  /** Roda o motor de simulação e grava os eventos, como o financial-gateway. */
  async function simulate(partner: number, step = "EXECUTE_SIMULATION", details: Data = {}) {
    const { processSimulation } = await load("financial-gateway/simulation-handler.ts");
    const { createEventTrail } = await load("_shared/simulation-events.ts");
    const { sql } = await load("_shared/db.ts");
    const trail = createEventTrail(sql);
    trail.ids = { visit_id: "visita", visit_update_id: "atualização", product_id: partner === 3 ? 1 : 2, step: step === "SUBMIT_LEAD" ? "personal_data" : "simulation" };
    const payload = {
      __integrity_validated: true, visit_id: "visita", visit_update_id: "atualização", partner_id: partner, product_id: partner === 3 ? 1 : 2, simulation_id: SIM,
      entity: { entity_id: "1", name: "Cliente", document: "00000000000", phone: "11900000000", birth_date: "1985-06-15" },
      offer: { offer_id: 55, offer_value: 200000, vehicle_details: { manufacture_year: 2019, model_year: 2020, fipe_code: "509001-1" } },
      event: { event_id: 900 }, seller: { seller_id: 4 },
      integration_details: { cnpjLoja: "00000000000000" }, simulation_details: { requested_value: 200000, down_payment_amount: 50000, installments: 48, ...details },
    };
    try {
      return await processSimulation(new Request("https://x.invalid"), payload, step, trail);
    } finally {
      trail.flush();
    }
  }
  /** Uma condição do resultado. */
  const consult = (over: Data = {}) => ({ is_selected: true, status_id: 4, ...over });
  /** Respostas da Fandi, na ordem das chamadas: sessão, contexto, simulação e envio. */
  const fandi = (...replies: (Data | Error | Response)[]) => vi.stubGlobal("fetch", vi.fn(async () => {
    const reply = replies.shift();
    if (!reply || reply instanceof Error) throw reply ?? new Error("chamada a mais");
    if (reply instanceof Response) return reply;
    return new Response(JSON.stringify(reply), { status: 200 });
  }));
  /** Página HTML de erro, como a Fandi devolve fora do ar. */
  const htmlPage = (status: number) => new Response("<!DOCTYPE html><html><body>Service Unavailable</body></html>", { status, headers: { "content-type": "text/html" } });
  const SESSION = [{ retorno: "guid" }, { retorno: { urlFandi: "https://fandi.invalid", tokenAcesso: "token" } }];

  it("cartão: pedido, resposta e gravação, com a visita e a simulação", async () => {
    state.card.mockResolvedValue({ success: true, message: "ok", consults: [consult()] });
    await simulate(1);
    await eventually(() => expect(steps()).toEqual(["wallet simulation_requested success", "wallet simulation_result success", "wallet simulation_saved success"]));
    expect(events()[2]).toMatchObject({ visit_id: "visita", visit_update_id: "atualização", simulation_id: SIM, simulation_update_id: "registro-1", ip_address: "192.0.2.1" });
  });

  it("produto e tela vão em todos os eventos, também depois de salvar", async () => {
    state.flow.mockResolvedValue({ action: "LEAD", persist: true, result: { success: true, consults: [consult({ external_operation_id: PROCESS })], raw: {} } });
    await simulate(3, "SUBMIT_LEAD");
    await eventually(() => expect(steps()).toContain("wallet email_queued success"));
    expect(new Set(events().map((e) => `${e.product_id} ${e.step}`))).toEqual(new Set(["1 personal_data"]));
  });

  it("FlowCredi, parcelas de outra oferta: a falha é da tela Ofertas", async () => {
    state.flow.mockRejectedValue(Object.assign(new Error("Informe o prazo."), { flowBusiness: true }));
    await expect(simulate(3, "EXECUTE_SIMULATION", { selected: { bank_code: "341" } })).rejects.toThrow("Informe o prazo.");
    await eventually(() => expect(events()).toHaveLength(1));
    expect(events()[0]).toMatchObject({ step: "offers", product_id: 1, status: "refused" });
  });

  it("Fandi negou o crédito: a etapa deu certo, não é falha", async () => {
    fandi(...SESSION, { retorno: null, message: "Proposta negada pela política" }, { retorno: 123 });
    await simulate(2);
    await eventually(() => expect(steps()).toContain("wallet simulation_saved success"));
    expect(steps()).toContain("fandi partner_session success");
    expect(steps()).toContain("fandi simulation_result success");
    expect(steps().join()).not.toMatch(/failed|refused/);
  });

  it("Fandi não respondeu na sessão: falha na etapa certa, uma vez só, e a simulação é salva", async () => {
    fandi(new Error("connection reset"));
    await simulate(2);
    await eventually(() => expect(steps()).toEqual(["wallet simulation_requested success", "fandi partner_session failed partner_error", "wallet simulation_saved success"]));
    expect(events()[1].error_message).toContain("connection reset");
  });

  it("Fandi fora do ar na sessão (503 com página HTML): o evento guarda o código, e não o erro do JSON nem a página", async () => {
    fandi(htmlPage(503));
    await simulate(2);
    await eventually(() => expect(steps()).toEqual(["wallet simulation_requested success", "fandi partner_session failed partner_error", "wallet simulation_saved success"]));
    expect(events()[1].error_message).toBe("Fandi respondeu HTTP 503, sem JSON.");
    expect(events()[1].raw_payload).toMatchObject({ call: "guid", http_status: 503 });
    expect(JSON.stringify(events()[1])).not.toMatch(/DOCTYPE|Unexpected token/);
  });

  it("Fandi com erro no contexto: a mensagem leva o código e a mensagem da Fandi, sem a página", async () => {
    fandi(SESSION[0], new Response(JSON.stringify({ message: "Chave inválida" }), { status: 401 }));
    await simulate(2);
    await eventually(() => expect(steps()).toContain("fandi partner_session failed partner_error"));
    const failure = events().find((e) => e.event === "partner_session" && e.status === "failed");
    expect(failure?.error_message).toBe("Fandi respondeu HTTP 401: Chave inválida");
    expect(failure?.raw_payload).toMatchObject({ call: "context", http_status: 401 });
  });

  it("Fandi com página HTML na simulação: falha da simulação com o código", async () => {
    fandi(...SESSION, htmlPage(502));
    await simulate(2);
    await eventually(() => expect(steps()).toContain("fandi simulation_result failed partner_error"));
    const failure = events().find((e) => e.event === "simulation_result");
    expect(failure?.error_message).toBe("Fandi respondeu HTTP 502, sem JSON.");
  });

  it("FlowCredi fora do ar no simulador: o evento guarda o código HTTP no mesmo lugar da Fandi", async () => {
    state.flow.mockRejectedValue(Object.assign(new Error("FLOWCREDI_SIMULATOR_ERROR: HTTP 503"), { status: 503 }));
    await expect(simulate(3)).rejects.toThrow();
    await eventually(() => expect(events().some((e) => e.origin === "flowcredi" && e.status === "failed")).toBe(true));
    const failure = events().find((e) => e.origin === "flowcredi");
    expect(failure?.raw_payload).toMatchObject({ http_status: 503 });
    expect(failure?.error_message).toContain("HTTP 503");
  });

  it("FlowCredi recusou a proposta: o código vem do detalhe do processo", async () => {
    state.flow.mockRejectedValue(Object.assign(new Error("FlowCredi respondeu HTTP 409 ao criar o processo."), { detail: { process: { status: 409, code: "X", details: null } } }));
    await expect(simulate(3, "SUBMIT_LEAD")).rejects.toThrow();
    await eventually(() => expect(events().some((e) => e.event === "proposal_sent" && e.status === "failed")).toBe(true));
    expect(events().find((e) => e.event === "proposal_sent")?.raw_payload).toMatchObject({ http_status: 409, response: { status: 409 } });
  });

  it("FlowCredi sem ofertas: a etapa deu certo", async () => {
    state.flow.mockResolvedValue({ action: "SIMULATE", persist: true, result: { success: true, consults: [consult({ status_id: 5 })], raw: { count: 0 } } });
    await simulate(3);
    await eventually(() => expect(steps()).toEqual(["wallet simulation_requested success", "flowcredi simulation_result success", "wallet simulation_saved success"]));
  });

  it("FlowCredi, envio com a gravação falhando: a falha é do envio, e não da simulação", async () => {
    state.flow.mockResolvedValue({ action: "LEAD", persist: true, result: { success: true, consults: [consult({ external_operation_id: PROCESS })], raw: {} } });
    state.saveDown = true;
    await expect(simulate(3, "SUBMIT_LEAD")).rejects.toThrow("banco recusou");
    await eventually(() => expect(steps()).toContain("wallet proposal_saved failed save_error"));
    expect(steps().join()).not.toContain("simulation_");
  });

  it("FlowCredi, envio: termos, proposta e e-mail", async () => {
    state.flow.mockResolvedValue({ action: "LEAD", persist: true, result: { success: true, consults: [consult({ external_operation_id: PROCESS })], raw: { response: { processoId: PROCESS, status: 200, terms: { ok: true } } } } });
    await simulate(3, "SUBMIT_LEAD");
    await eventually(() => expect(steps()).toEqual([
      "wallet proposal_requested success", "flowcredi terms_accepted success", "flowcredi proposal_sent success", "wallet proposal_saved success", "wallet email_queued success",
    ]));
  });

  it("dado fora da regra é barrado por nós, e não falha do parceiro", async () => {
    state.flow.mockRejectedValue(Object.assign(new Error("Informe o prazo."), { flowBusiness: true }));
    await expect(simulate(3)).rejects.toThrow("Informe o prazo.");
    await eventually(() => expect(steps()).toEqual(["wallet simulation_requested success", "wallet simulation_result refused validation_error"]));
  });

  it("o parceiro respondeu e a gravação falhou: fica o registro do que se perdeu", async () => {
    state.card.mockResolvedValue({ success: true, message: "ok", consults: [consult()] });
    state.saveDown = true;
    await expect(simulate(1)).rejects.toThrow("banco recusou");
    await eventually(() => expect(steps()).toContain("wallet simulation_saved failed save_error"));
  });

  it("não deu para registrar os eventos: a simulação responde igual", async () => {
    state.card.mockResolvedValue({ success: true, message: "ok", consults: [consult()] });
    state.eventsDown = true;
    await expect(simulate(1)).resolves.toBeTruthy();
    await eventually(() => expect(state.logError).toHaveBeenCalled());
    expect(events()).toHaveLength(0);
  });

  it("o aviso chegou antes: é aplicado quando a simulação termina de ser salva, uma vez só", async () => {
    state.events.push({ id: "guardado", origin: "flowcredi", event: "webhook_received", status: "pending", raw_payload: { external_operation_id: PROCESS, event: { id: "aviso-1", data: { processId: PROCESS } } } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ banks: [{ bankCode: "341", status: "APROVADO" }] }), { status: 200 })));
    state.flow.mockResolvedValue({ action: "LEAD", persist: true, result: { success: true, consults: [consult({ external_operation_id: PROCESS })], raw: {} } });
    await simulate(3, "SUBMIT_LEAD");
    await eventually(() => expect(events()[0]).toMatchObject({ status: "success", simulation_id: SIM, simulation_update_id: "registro-novo" }));
    expect(state.simulations[0].updates).toEqual(["registro-novo"]);
  });
});

describe("avisos da Fandi", () => {
  /** Simulação da Fandi já salva. */
  const mine = (over: Data = {}) => [{ id: SIM, partner_id: 2, status_id: 4, updates: [] as string[], ...over }];
  /** Manda um aviso da Fandi. `ts` e `secret` mudam o horário e a chave da assinatura. */
  async function notify({ ts = Date.now(), secret = SECRET, body = "" } = {}) {
    const { tratarWebhookFandi } = await load("financial-gateway-webhook/fandi-service.ts");
    const { generateSignature } = await load("_shared/crypto.ts");
    const text = body || JSON.stringify({ CodigoProposta: 777, Simulacao: { CodigoBacen: "341", QuantidadeParcelas: 48 } });
    return tratarWebhookFandi(new Request("https://x.invalid", { method: "POST", body: text }), [SIM, UPDATE, String(ts), await generateSignature(`${SIM}.${UPDATE}.${ts}`, secret)]);
  }

  it("aviso certo: grava a simulação e registra", async () => {
    state.simulations = mine();
    await expect(notify()).resolves.toMatchObject({ success: true, status_applied: 1 });
    await eventually(() => expect(steps()).toEqual(["fandi webhook_received success"]));
    expect(events()[0]).toMatchObject({ simulation_id: SIM, simulation_update_id: UPDATE, step: "after_submit" });
  });

  it("chegou antes de a simulação ser salva: guarda, responde sucesso e aplica depois, sem alerta", async () => {
    await expect(notify()).resolves.toMatchObject({ success: true, message: "Aviso recebido" });
    expect(steps()).toEqual(["fandi webhook_received pending simulation_not_found"]);
    expect(events()[0].step).toBe("after_submit");
    await settle();
    expect(state.statusWrites).toBe(0);
    state.simulations = mine();
    await vi.advanceTimersByTimeAsync(60_000);
    await eventually(() => expect(steps()).toEqual(["fandi webhook_received success simulation_not_found"]));
    expect(state.simulations[0].updates).toEqual([UPDATE]);
    expect(alerts()).toHaveLength(0);
  });

  it("chegou antes e a simulação salva é de outro parceiro: recusado, e não erro nosso", async () => {
    await notify();
    await settle();
    state.simulations = mine({ partner_id: 3 });
    await vi.advanceTimersByTimeAsync(60_000);
    await eventually(() => expect(steps()).toEqual(["fandi webhook_received refused access_denied"]));
    expect(state.simulations[0].updates).toEqual([]);
  });

  it("o gateway e o webhook tentam aplicar ao mesmo tempo: só um aplica", async () => {
    await notify();
    await settle();
    state.simulations = mine();
    const { applyPendingWebhooks } = await load("_shared/simulation-events.ts");
    const { applyFandiPending } = await load("_shared/fandi-notice.ts");
    const { sql } = await load("_shared/db.ts");
    const apply = (): Promise<number> => applyPendingWebhooks(sql, SIM, null, (pending: unknown) => applyFandiPending(SIM, pending));
    expect((await Promise.all([apply(), apply()])).sort()).toEqual([0, 1]);
    expect(events()[0].status).toBe("success");
    expect(state.statusWrites).toBe(1);
  });

  it("não deu para guardar o aviso adiantado: responde erro, para a Fandi tentar de novo", async () => {
    state.eventsDown = true;
    await expect(notify()).rejects.toThrow("SIMULATION_NOT_FOUND");
  });

  it("assinatura falsa: recusa, registra o IP e avisa a Segurança", async () => {
    state.simulations = mine();
    await expect(notify({ secret: "outra-chave" })).rejects.toThrow("Assinatura digital inválida");
    await eventually(() => expect(alerts()).toHaveLength(1));
    expect(steps()).toEqual(["fandi webhook_received refused invalid_signature"]);
    expect(events()[0].ip_address).toBe("192.0.2.1");
    expect(alerts()[0]).toMatchObject({ alert: "webhook_unknown_simulation", subject: "Alerta Fandi: aviso falso recusado ⚠️" });
    expect(state.statusWrites).toBe(0);
  });

  it("aviso vencido com a nossa assinatura: registra como vencido, sem alerta", async () => {
    await expect(notify({ ts: Date.now() - 6 * 60_000 })).rejects.toThrow("Janela de validade");
    await eventually(() => expect(steps()).toEqual(["fandi webhook_received refused expired"]));
    await settle();
    expect(alerts()).toHaveLength(0);
  });

  it("aviso repetido e conteúdo quebrado não gravam na simulação", async () => {
    state.simulations = mine({ updates: [UPDATE] });
    await notify();
    await expect(notify({ body: "não é json" })).rejects.toThrow("JSON válido");
    await eventually(() => expect(steps()).toEqual(["fandi webhook_received ignored duplicate", "fandi webhook_received refused invalid_payload"]));
    expect(state.statusWrites).toBe(0);
  });

  it("simulação de outro parceiro: recusa e avisa a Segurança", async () => {
    state.simulations = mine({ partner_id: 3 });
    await expect(notify()).rejects.toThrow("Cross-Tenant");
    await eventually(() => expect(alerts()[0]?.subject).toBe("Alerta Fandi: aviso de simulação de outro parceiro ⚠️"));
    expect(steps()).toEqual(["fandi webhook_received refused access_denied"]);
  });
});

describe("avisos da FlowCredi", () => {
  /** Simulação da FlowCredi já salva. */
  const mine = () => [{ id: SIM, partner_id: 3, external_operation_id: PROCESS, status_id: 4, updates: [] as string[] }];
  /** Manda um aviso da FlowCredi, assinado como na documentação. */
  async function notify({ secret = SECRET, type = "bank.status_changed" } = {}): Promise<Response> {
    const { tratarWebhookFlowcredi } = await load("financial-gateway-webhook/flowcredi-service.ts");
    const { generateSignature } = await load("_shared/crypto.ts");
    const body = JSON.stringify({ id: "aviso-1", type, data: { processId: PROCESS } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    return tratarWebhookFlowcredi(new Request("https://x.invalid", {
      method: "POST", body, headers: { "x-flowcredi-timestamp": timestamp, "x-flowcredi-signature": `sha256=${await generateSignature(`${timestamp}.${body}`, secret)}` },
    }));
  }
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ banks: [{ bankCode: "341", status: "APROVADO" }] }), { status: 200 })));
  });

  it("aviso certo: grava e registra com o número do registro", async () => {
    state.simulations = mine();
    expect(await (await notify()).json()).toEqual({ ok: true, updated: true });
    await eventually(() => expect(events()[0]).toMatchObject({ status: "success", simulation_id: SIM, simulation_update_id: "registro-novo", step: "after_submit" }));
  });

  it("processo que ainda não existe: guarda, responde 200 e aplica quando a simulação é salva", async () => {
    const response = await notify();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ignored: "unknown" });
    expect(steps()).toEqual(["flowcredi webhook_received pending simulation_not_found"]);
    await settle();
    state.simulations = mine();
    await vi.advanceTimersByTimeAsync(60_000);
    await eventually(() => expect(events()[0]).toMatchObject({ status: "success", simulation_id: SIM }));
    expect(alerts()).toHaveLength(0);
  });

  /** Guarda um aviso adiantado, salva a simulação e deixa passar 1 minuto, quando o webhook tenta aplicar. */
  async function applyLater() {
    await notify();
    await settle();
    state.simulations = mine();
    await vi.advanceTimersByTimeAsync(60_000);
  }

  it("aviso guardado que falha ao ser aplicado: tenta de novo e aplica", async () => {
    const answer = vi.fn(async () => new Response(JSON.stringify({ banks: [{ bankCode: "341", status: "APROVADO" }] }), { status: 200 }));
    answer.mockImplementationOnce(async () => new Response("", { status: 500 }));
    vi.stubGlobal("fetch", answer);
    await applyLater();
    await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(1));
    expect(events()[0].status).toBe("pending");
    await vi.advanceTimersByTimeAsync(5000);
    await eventually(() => expect(steps()).toEqual(["flowcredi webhook_received success simulation_not_found"]));
    expect(answer).toHaveBeenCalledTimes(2);
    expect(state.simulations[0].updates).toEqual(["registro-novo"]);
  });

  it("aviso guardado que falha nas 3 tentativas: fica como falha, com o erro, sem e-mail", async () => {
    const answer = vi.fn(async () => new Response("", { status: 500 }));
    vi.stubGlobal("fetch", answer);
    await applyLater();
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(5000);
    await eventually(() => expect(events()[0].status).toBe("failed"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(answer).toHaveBeenCalledTimes(3);
    expect(String(events()[0].error_message)).toContain("HTTP 500");
    expect(state.simulations[0].updates).toEqual([]);
    expect(alerts()).toHaveLength(0);
  });

  it("processo que continua sem existir: alerta só depois de 1 minuto, e o aviso segue guardado", async () => {
    await notify();
    await vi.advanceTimersByTimeAsync(50_000);
    expect(alerts()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(10_000);
    await eventually(() => expect(alerts()).toHaveLength(1));
    expect(alerts()[0]).toMatchObject({ alert: "webhook_unknown_simulation", subject: "Alerta FlowCredi: aviso de simulação que não existe ⚠️" });
    expect(alerts()[0].details.rows).toContainEqual(["Processo no aviso", PROCESS]);
    expect(events()[0].status).toBe("pending");
  });

  it("assinatura falsa e tipo que não usamos", async () => {
    expect((await notify({ secret: "outra-chave" })).status).toBe(401);
    expect((await notify({ type: "outro.tipo" })).status).toBe(200);
    await eventually(() => expect(steps()).toEqual(["flowcredi webhook_received refused invalid_signature", "flowcredi webhook_received ignored unsupported_event"]));
  });
});

describe("alerta do aviso que não é nosso", () => {
  it("é do grupo Segurança", async () => {
    const { ALERTS } = await load("_shared/alert-catalog.ts");
    expect(ALERTS.webhook_unknown_simulation.group).toBe("SECURITY");
  });

  it("no máximo um por hora por parceiro e motivo", async () => {
    const { alertForeignWebhook } = await load("financial-gateway-webhook/foreign-webhook.ts");
    for (let i = 0; i < 3; i++) await alertForeignWebhook({ partner: "fandi", kind: "signature" });
    await alertForeignWebhook({ partner: "fandi", kind: "simulation" });
    await alertForeignWebhook({ partner: "flowcredi", kind: "simulation" });
    expect(alerts()).toHaveLength(3);
  });
});

describe("gatilhos do banco", () => {
  const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
  const help = readFileSync("src/routes/backoffice.sandbox_.help.lazy.tsx", "utf8");
  /** Nomes dos gatilhos criados no baseline. */
  const triggers = [...baseline.matchAll(/^CREATE OR REPLACE TRIGGER "([a-z_]+)"/gm)].map((m) => m[1]);

  it("apagar a simulação ou a visita apaga os eventos dela", () => {
    for (const table of ["simulations", "visits"]) {
      expect(baseline).toContain(`"trg_delete_events_${table}" AFTER DELETE ON "public"."${table}" FOR EACH ROW EXECUTE FUNCTION "public"."delete_simulation_events"()`);
    }
  });

  it("a função do gatilho não pode ser chamada por ninguém", () => {
    expect(baseline).toContain('REVOKE ALL ON FUNCTION public.delete_simulation_events() FROM PUBLIC, "anon", "authenticated", "service_role";');
    expect(baseline).not.toMatch(/GRANT [^;]*delete_simulation_events/);
  });

  it("reservar o aviso não espera por quem o está usando ou apagando", () => {
    const start = baseline.indexOf("create or replace function public.claim_pending_simulation_events");
    expect(baseline.slice(start, baseline.indexOf("$$;", start))).toContain("for update skip locked");
  });

  it("todo gatilho está na aba Triggers, com a quantidade certa", () => {
    const updatedAt = triggers.filter((name) => name.startsWith("trg_updated_at_"));
    expect(help).toContain(`"${updatedAt.length} tabelas"`);
    expect(help).toContain(`São ${triggers.length}, com quatro funções`);
    for (const name of triggers.filter((item) => !updatedAt.includes(item))) expect(help).toContain(`<Code>${name}</Code>`);
  });
});

describe("aba Webhooks da Ajuda", () => {
  it("todo parceiro que o webhook atende está na aba", () => {
    const router = readFileSync("supabase/functions/financial-gateway-webhook/index.ts", "utf8");
    const help = readFileSync("src/routes/backoffice.sandbox_.help.lazy.tsx", "utf8");
    const partners = [...router.matchAll(/case "([a-z]+)":/g)].map((m) => m[1]);
    expect(partners).toEqual(["fandi", "flowcredi"]);
    const rows = help.slice(help.indexOf("const WEBHOOK_PARTNER_ROWS"), help.indexOf("const WEBHOOK_OUTCOME_ROWS"));
    for (const partner of partners) expect(rows).toContain(`/financial-gateway-webhook/${partner}`);
  });
});
