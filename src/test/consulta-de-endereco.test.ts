// @vitest-environment node
/**
 * @fileoverview Testes da consulta de endereço (ViaCEP e IBGE pelo servidor) e do registro das consultas que falham
 * @path src/test/consulta-de-endereco.test.ts
 *
 * Cobre a Edge Function `address-query` (`index.ts` e `lookups.ts`), `_shared/lookup-failures.ts`, a configuração dela em
 * `_shared/registry.ts` e, no site, `src/services/address.ts`, `viacep.ts` e `ibge.ts`. No fim, confere que toda função que
 * consulta a sbX registra a falha com a tela.
 * Sem rede: as respostas do ViaCEP e do IBGE são simuladas, e o banco é uma lista em memória. Nenhum endereço de cliente.
 *
 * Histórico:
 * - 01/01/2027: IBGE com página HTML e HTTP 200: a falha guarda o código e diz que veio fora do formato.
 * - 31/12/2026: criação (v216).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Objeto qualquer. */
type Data = Record<string, unknown>;
/** Resposta da função. */
type Answer = { status: number; data: Data };

/** Banco em memória e a função registrada. */
const state = vi.hoisted(() => ({
  handler: null as unknown, secured: "", events: [] as Record<string, unknown>[], eventsDown: false, logError: vi.fn(),
  owner: "cliente-1",
}));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (name: string, fn: unknown) => { state.secured = name; state.handler = fn; return fn; },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: state.logError }));
vi.mock("../../supabase/functions/_shared/infrastructure.ts", () => ({ captureInfrastructureSync: () => ({ ip_address: "192.0.2.1", geoPending: false }) }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  /** Dono da visita, atualização da visita e a gravação dos eventos. */
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    if (text.includes("save_simulation_events")) {
      if (state.eventsDown) throw new Error("banco fora");
      state.events.push(...(values[0] as Record<string, unknown>[]));
      return [{ r: { ok: true } }];
    }
    if (text.includes("from visit_entities")) return values[1] === state.owner ? [{ found: 1 }] : [];
    if (text.includes("from visit_updates")) return [{ found: 1 }];
    return [];
  },
}));

/** Pasta das Edge Functions. */
const root = "../../supabase/functions/";
/** Carrega um arquivo das Edge Functions. */
const load = (file: string) => import(/* @vite-ignore */ String(root + file));
/** Texto de um arquivo do repositório. */
const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8");
/** Visita dos testes. */
const VISIT = "11111111-1111-4111-8111-111111111111";
/** Atualização da visita. */
const UPDATE = "22222222-2222-4222-8222-222222222222";

/** Simula a rede: cada resposta é um JSON, um código HTTP de erro ou um erro. */
const network = (...replies: unknown[]) => {
  const mock = vi.fn(async (_url: string, _init?: RequestInit) => {
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    if (typeof reply === "number") return new Response("erro", { status: reply });
    if (reply instanceof Response) return reply;
    return new Response(JSON.stringify(reply), { status: 200 });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
};
/** Chama a função como o wrapper faz, já com a sessão conferida. */
async function call(body: unknown, userId: string | null = "cliente-1", page = `https://site.invalid/x?visit_id=${VISIT}&visit_update_id=${UPDATE}`) {
  await load("address-query/index.ts");
  const req = new Request("https://x.invalid/address-query", { method: "POST", headers: { "x-original-url": page } });
  const ctx = { rawBody: typeof body === "string" ? body : JSON.stringify(body), auth: userId ? { user_id: userId } : undefined };
  return (state.handler as (r: Request, c: unknown) => Promise<Answer>)(req, ctx);
}
/** Espera a gravação em segundo plano. */
const saved = async () => { await vi.waitFor(() => expect(state.events).not.toHaveLength(0)); return state.events[0]; };
/** Dá tempo para o que roda em segundo plano, quando o esperado é nada acontecer. */
const settle = () => new Promise((done) => setTimeout(done, 20));

beforeEach(async () => {
  Object.assign(state, { events: [], eventsDown: false });
  state.logError.mockClear();
  (await load("address-query/lookups.ts")).clearCache();
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

/** Consulta que passou do tempo. */
const TIMEOUT = Object.assign(new Error("The signal timed out"), { name: "TimeoutError" });
/** Endereço público, como o ViaCEP devolve. */
const SE = { cep: "01001-000", logradouro: "Praça da Sé", complemento: "lado ímpar", bairro: "Sé", localidade: "São Paulo", uf: "SP" };

describe("address-query: quem pode e o que pode pedir", () => {
  it("exige sessão no wrapper, com limite por IP e só POST", async () => {
    await call({ action: "cities", uf: "XX" });
    expect(state.secured).toBe("address-query");
    const { FUNCTION_CONFIGS } = await load("_shared/registry.ts");
    expect(FUNCTION_CONFIGS["address-query"]).toMatchObject({
      rateLimit: { maxRequests: 30, windowSeconds: 60 }, methods: ["POST"], authMode: { type: "session", enforcement: "wrapper" },
    });
  });

  it("sem pessoa na sessão, não consulta nada", async () => {
    const fetchMock = network(SE);
    expect((await call({ action: "cep", cep: "01001000" }, null)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "", "não é json", "[]", { action: "outra", uf: "SP" }, { action: "cep", cep: "0100100" }, { action: "cep", cep: "../../x" }, { action: "cep", cep: 1001000 },
    { action: "cities", uf: "ZZ" }, { action: "cities" }, { action: "address", uf: "SP", city: "SP", street: "Rua Um" },
    { action: "address", uf: "SP", city: "São Paulo", street: "x".repeat(101) }, { action: "address", uf: "SP", city: "../..", street: "////" },
  ])("pedido fora do formato não sai daqui: %j", async (body) => {
    const fetchMock = network(SE);
    expect(await call(body)).toMatchObject({ status: 400, data: { code: "INVALID_REQUEST" } });
    expect(fetchMock).not.toHaveBeenCalled();
    await settle();
    expect(state.events).toEqual([]);
  });
});

describe("address-query: respostas", () => {
  it("CEP: devolve só estado e cidade, e o mesmo CEP não é consultado de novo", async () => {
    const fetchMock = network(SE);
    const answer = await call({ action: "cep", cep: "01001000" });
    expect(answer).toEqual({ status: 200, data: { success: true, location: { uf: "SP", city: "São Paulo" } } });
    expect(await call({ action: "cep", cep: "01001000" })).toEqual(answer);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://viacep.com.br/ws/01001000/json/");
  });

  it.each([true, "true"])("CEP que não existe é resposta normal, e não falha (%j)", async (erro) => {
    network({ erro });
    expect(await call({ action: "cep", cep: "99999999" })).toEqual({ status: 200, data: { success: true, location: null } });
    await settle();
    expect(state.events).toEqual([]);
  });

  it("endereço: tenta sem a primeira palavra e não deixa o texto mudar o caminho", async () => {
    const fetchMock = network([], [SE]);
    const answer = await call({ action: "address", uf: "sp", city: "São Paulo", street: "Praça ../da Sé?x=1" });
    expect(answer.data.addresses).toEqual([{ cep: "01001000", street: "Praça da Sé", complement: "lado ímpar", district: "Sé", uf: "SP", city: "São Paulo" }]);
    expect(fetchMock.mock.calls.map(([url]) => decodeURIComponent(url))).toEqual([
      "https://viacep.com.br/ws/SP/São Paulo/Praça da Sé x 1/json/", "https://viacep.com.br/ws/SP/São Paulo/da Sé x 1/json/",
    ]);
  });

  it("cidades do estado, na ordem do IBGE", async () => {
    network([{ id: 1, nome: "Adamantina" }, { id: 2, nome: "Adolfo" }]);
    expect((await call({ action: "cities", uf: "SP" })).data.cities).toEqual(["Adamantina", "Adolfo"]);
  });
});

describe("falha da consulta", () => {
  it("ViaCEP fora: responde erro genérico e registra a tela e a visita, sem o CEP", async () => {
    network(503);
    expect(await call({ action: "cep", cep: "01001000" })).toEqual({ status: 502, data: { success: false, code: "LOOKUP_FAILED" } });
    expect(await saved()).toMatchObject({
      origin: "viacep", event: "address_lookup", step: "property", status: "failed", reason: "partner_error", ip_address: "192.0.2.1",
      visit_id: VISIT, visit_update_id: UPDATE, error_message: "O ViaCEP respondeu com erro (HTTP 503).", raw_payload: { action: "cep", http_status: 503 },
    });
    expect(JSON.stringify([state.events, state.logError.mock.calls])).not.toContain("01001000");
  });

  it("endereço que demorou: motivo próprio, sem cidade nem rua", async () => {
    network(TIMEOUT);
    await call({ action: "address", uf: "SP", city: "São Paulo", street: "Praça da Sé" });
    expect(await saved()).toMatchObject({ reason: "timeout", error_message: "O ViaCEP demorou demais para responder." });
    expect(JSON.stringify([state.events, state.logError.mock.calls])).not.toMatch(/Praça|São Paulo/);
  });

  it.each([[[]], [{ x: 1 }]])("IBGE com resposta quebrada: %j", async (reply) => {
    network(reply);
    expect((await call({ action: "cities", uf: "SP" })).status).toBe(502);
    expect(await saved()).toMatchObject({ origin: "ibge", event: "cities_lookup", step: "property", error_message: "O IBGE não respondeu ou respondeu fora do esperado." });
  });

  it("IBGE com página HTML e HTTP 200: a falha diz o código, e não o erro do JSON", async () => {
    network(new Response("<!DOCTYPE html><html></html>", { status: 200, headers: { "content-type": "text/html" } }));
    expect((await call({ action: "cities", uf: "SP" })).status).toBe(502);
    expect(await saved()).toMatchObject({ origin: "ibge", error_message: "O IBGE respondeu HTTP 200 fora do formato.", raw_payload: { http_status: 200 } });
  });

  it("falha não fica guardada: a próxima consulta tenta de novo", async () => {
    network(500, SE);
    expect((await call({ action: "cep", cep: "01001000" })).status).toBe(502);
    expect((await call({ action: "cep", cep: "01001000" })).status).toBe(200);
  });

  it("visita de outra pessoa ou inventada não é gravada", async () => {
    network(500, 500);
    await call({ action: "cep", cep: "01001000" }, "cliente-2");
    expect(await saved()).not.toHaveProperty("visit_id");
    state.events = [];
    await call({ action: "cep", cep: "01001000" }, "cliente-1", "https://site.invalid/x?visit_id=1%27%20or%201=1");
    expect(await saved()).not.toHaveProperty("visit_id");
  });

  it("não deu para registrar: o cliente recebe a mesma resposta", async () => {
    state.eventsDown = true;
    network(500);
    expect((await call({ action: "cep", cep: "01001000" })).status).toBe(502);
    await vi.waitFor(() => expect(state.logError).toHaveBeenCalledWith("simulation-events.save", expect.anything()));
  });

  it("o motivo sai também da causa do erro", async () => {
    const { lookupReason, lookupErrorText } = await load("_shared/lookup-failures.ts");
    const error = Object.assign(new Error("UPSTREAM_CONNECTION_ERROR"), { cause: TIMEOUT });
    expect(lookupReason(error)).toBe("timeout");
    expect(lookupErrorText("sbx", error)).toBe("A sbX demorou demais para responder.");
    expect(lookupErrorText("sbx", Object.assign(new Error("x"), { cause: { status: 502 } }))).toBe("A sbX respondeu com erro (HTTP 502).");
  });
});

describe("no site", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { href: "https://site.invalid/emprestimos/home-equity/simulacao" } });
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  });

  it("CEP e cidades são pedidos à nossa função, com o CEP fora do endereço da chamada", async () => {
    const fetchMock = network({ success: true, location: { uf: "SP", city: "São Paulo" } }, { success: true, cities: ["Adolfo"] });
    const { fetchLocationByCep } = await import("@/services/viacep");
    const { fetchCitiesByUf } = await import("@/services/ibge");
    expect(await fetchLocationByCep("01001-000")).toEqual({ uf: "SP", city: "São Paulo" });
    expect(await fetchCitiesByUf("sp")).toEqual(["Adolfo"]);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toMatch(/\/functions\/v1\/address-query$/);
      expect(init?.method).toBe("POST");
    }
    expect(fetchMock.mock.calls[0][1]?.body).toBe('{"action":"cep","cep":"01001000"}');
  });

  it("falha rejeita, para a tela liberar o preenchimento, e a próxima tentativa consulta de novo", async () => {
    const fetchMock = network(502, { success: true, location: null });
    const { fetchLocationByCep } = await import("@/services/viacep");
    await expect(fetchLocationByCep("01001000")).rejects.toThrow("HTTP 502");
    expect(await fetchLocationByCep("01001000")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("nenhum serviço do site chama o ViaCEP ou o IBGE direto", () => {
    for (const file of ["address", "viacep", "ibge"]) {
      expect(read(`src/services/${file}.ts`)).not.toMatch(/https:\/\/(viacep\.com|servicodados\.ibge)/);
    }
  });
});

describe("consultas à sbX", () => {
  it.each([
    ["sbx-event", "event_lookup", "event_page"], ["sbx-offer", "offer_lookup", "offer_page"], ["sbx-offer-query", "offer_lookup", "offer_list"],
    ["public-gateway", "offer_lookup", "offer_list"], ["sbx-simulation-query", "offer_lookup", "my_simulations"], ["orchestrator", "offer_lookup", "page_open"],
    ["financial-gateway-gate", "customer_lookup", "sign_in"], ["sbx-auth-exchange", "customer_lookup", "sign_in"],
  ])("%s registra a falha como %s, na tela %s", (name, event, step) => {
    const calls = [...read(`supabase/functions/${name}/index.ts`).matchAll(/recordLookupFailure\(sql, req, \{([\s\S]*?)\}\)/g)].map((m) => m[1]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(`event: "${event}", step: "${step}"`);
  });

  it("cada tela e cada etapa do código está na aba Falhas da Ajuda", () => {
    const code = read("supabase/functions/_shared/simulation-events.ts");
    const help = read("src/routes/backoffice.sandbox_.help.lazy.tsx");
    for (const [type, rows] of [["SimulationEventStep", "EVENT_STEP_ROWS"], ["SimulationEventName", "EVENT_NAME_ROWS"]]) {
      const names = [...code.slice(code.indexOf(`export type ${type} =`)).split(";")[0].matchAll(/"(\w+)"/g)].map((m) => m[1]);
      const table = help.slice(help.indexOf(`const ${rows}`)).split("\n];")[0];
      expect(names.length).toBeGreaterThan(5);
      expect(names.filter((name) => !table.includes(`[<Code>${name}</Code>`))).toEqual([]);
    }
  });
});
