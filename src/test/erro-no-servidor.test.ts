// @vitest-environment node
/**
 * @fileoverview Testes do erro que sai do servidor: limite de uso, indisponibilidade e erro técnico
 * @path src/test/erro-no-servidor.test.ts
 *
 * Cobre `_shared/server.ts` (o limite responde como a indisponibilidade), `_shared/customer-error.ts` (o que é para o
 * cliente e o que é técnico) e a resposta da `financial-gateway` e do `orchestrator` quando algo falha: nunca o texto do
 * banco, do parceiro ou de configuração. Banco, Superbid e contador simulados, sem rede.
 *
 * Histórico:
 * - 31/12/2026: o banco simulado aceita os eventos da simulação (v215). O que é conferido não muda.
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 28/12/2026: criação.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { status: number; data: { code: string; message: string } };
const state = vi.hoisted(() => ({
  limit: vi.fn(), alert: vi.fn(), hydrate: vi.fn(), logError: vi.fn(),
  handlers: {} as Record<string, (req: Request, ctx?: unknown) => Promise<unknown>>,
}));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn(() => ({})) }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn(async () => [{ r: { ok: true } }]) }));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "chave-de-teste", getSupabasePublishableKey: () => "chave-de-teste" }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: state.logError }));
vi.mock("../../supabase/functions/_shared/rate-limit.ts", () => ({ checkRateLimit: state.limit, alertRateLimitExceeded: state.alert }));
vi.mock("../../supabase/functions/_shared/client-ip.ts", () => ({ verifySignedClientIp: async () => null, signClientIp: vi.fn() }));
vi.mock("../../supabase/functions/_shared/hydrate-data.ts", () => ({ hydrateVisitContext: state.hydrate, pickThin: (body: object) => body }));
vi.mock("../../supabase/functions/_shared/auth.ts", () => ({ validateRequest: vi.fn() }));
vi.mock("../../supabase/functions/_shared/jwt.ts", () => ({}));
vi.mock("../../supabase/functions/_shared/s2s.ts", () => ({ verifyS2SEntity: vi.fn(), signSigninParameters: vi.fn() }));
vi.mock("../../supabase/functions/financial-gateway/simulation-handler.ts", () => ({ processSimulation: vi.fn() }));
vi.stubGlobal("Deno", { env: { get: () => "https://projeto.invalid" }, serve: vi.fn() });

const UNAVAILABLE = "Serviço indisponível no momento. Tente novamente em alguns instantes.";
const root = "../../supabase/functions/";
const { withSecurity } = await import(/* @vite-ignore */ String(`${root}_shared/server.ts`));
const { customerError } = await import(/* @vite-ignore */ String(`${root}_shared/customer-error.ts`));

/** Importa a Edge Function guardando o tratador dela (sem a camada de sessão, testada em outro arquivo). */
async function handlerOf(name: string) {
  vi.doMock("../../supabase/functions/_shared/server.ts", () => ({
    withSecurity: (fn: string, handler: (req: Request, ctx?: unknown) => Promise<unknown>) => { state.handlers[fn] = handler; return handler; },
  }));
  if (!state.handlers[name]) await import(/* @vite-ignore */ String(`${root}${name}/index.ts`));
  return state.handlers[name];
}

/** Chama a função com a sessão já validada e devolve a resposta de erro. */
async function failWith(name: string, method: "GET" | "POST", error: Error): Promise<Reply> {
  state.hydrate.mockRejectedValue(error);
  const handler = await handlerOf(name);
  const body = JSON.stringify({ action: "SIMULATE", visit_id: "v1", visit_update_id: "u1", offer_id: "1" });
  const req = new Request("https://projeto.invalid/f?visit_id=v1&visit_update_id=u1", {
    method,
    headers: { "x-original-url": "/financiamentos/veiculos" },
    ...(method === "POST" && { body }),
  });
  return (await handler(req, { auth: { valid: true, user_id: "cliente", environment: "production", payload: {} }, rawBody: body })) as Reply;
}

beforeEach(() => { vi.clearAllMocks(); });

describe("limite de uso por IP", () => {
  /** Resposta da camada de segurança, com o contador devolvendo `allowed`. */
  async function reply(allowed: boolean | null) {
    state.limit.mockResolvedValue(allowed);
    const handler = vi.fn();
    const response: Response = await withSecurity("public-gateway", handler)(new Request("https://projeto.invalid/f", { headers: { "x-real-ip": "192.0.2.1" } }));
    expect(handler).not.toHaveBeenCalled();
    return { status: response.status, body: await response.json() };
  }

  it("passou do limite: o mesmo corpo da indisponibilidade, com o alerta interno", async () => {
    const limited = await reply(false);
    const down = await reply(null);
    expect(limited.status).toBe(429);
    expect(down.status).toBe(503);
    expect(limited.body).toEqual(down.body);
    expect(limited.body).toEqual({ success: false, code: "SERVICE_UNAVAILABLE", message: UNAVAILABLE });
    expect(state.alert).toHaveBeenCalledTimes(1);
  });
});

describe("o que é para o cliente e o que é técnico", () => {
  it("regra de negócio: sem o prefixo interno", () => {
    expect(customerError(new Error("BUSINESS_ERROR: Valor fora da faixa."))).toEqual({ code: "BUSINESS_ERROR", message: "Valor fora da faixa.", technical: false });
  });
  it("mensagem já escrita para o cliente: passa como está", () => {
    for (const mark of [{ flowBusiness: true }, { customerMessage: true }]) {
      expect(customerError(Object.assign(new Error("Informe a placa."), mark))).toEqual({ code: "BUSINESS_ERROR", message: "Informe a placa.", technical: false });
    }
    expect(customerError(Object.assign(new Error("Oferta fora."), { errorCode: "OFFER_NOT_FOUND" }))).toMatchObject({ code: "OFFER_NOT_FOUND", message: "Oferta fora." });
  });
  it.each(["FLOWCREDI_SIMULATOR_ERROR: HTTP 500", "duplicate key value violates unique constraint", ""])("técnico (%s): indisponibilidade", (text) => {
    expect(customerError(new Error(text))).toEqual({ code: "SERVICE_UNAVAILABLE", message: UNAVAILABLE, technical: true });
  });
});

describe("resposta das funções das jornadas", () => {
  it("financial-gateway: erro técnico não vai ao cliente e fica no log", async () => {
    const { data } = await failWith("financial-gateway", "POST", new Error("connection terminated unexpectedly"));
    expect(data).toMatchObject({ code: "SERVICE_UNAVAILABLE", message: UNAVAILABLE });
    expect(state.logError).toHaveBeenCalledTimes(1);
  });
  it("financial-gateway: oferta que saiu do ar continua com o aviso próprio", async () => {
    const { data } = await failWith("financial-gateway", "POST", new Error("OFFER_NOT_AVAILABLE"));
    expect(data.code).toBe("OFFER_NOT_FOUND");
    expect(state.logError).not.toHaveBeenCalled();
  });
  it("orchestrator: erro técnico não vai ao cliente e fica no log", async () => {
    const { data } = await failWith("orchestrator", "GET", new Error("relation \"visits\" does not exist"));
    expect(data.message).toBe(UNAVAILABLE);
    expect(JSON.stringify(data)).not.toContain("visits");
    expect(state.logError).toHaveBeenCalledTimes(1);
  });
  it("orchestrator: erro já tratado mantém o código e a mensagem", async () => {
    const { data } = await failWith("orchestrator", "GET", Object.assign(new Error("Oferta fora."), { errorCode: "OFFER_NOT_FOUND" }));
    expect(data).toMatchObject({ code: "OFFER_NOT_FOUND", message: "Oferta fora." });
  });
});
