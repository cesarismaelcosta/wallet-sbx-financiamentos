// @vitest-environment node
/**
 * @fileoverview Testes do job que completa a cidade dos acessos ao backoffice (Edge Function `log-access`)
 * @path src/test/cidade-dos-acessos.test.ts
 *
 * Confere que a função lê e grava só pelas RPCs `get_pending_login_locations` e `save_login_location`, e que uma falha não para
 * as outras. Banco e consulta de geo simulados, sem rede. A assinatura do cron é de `seguranca-assinaturas.test.ts`.
 *
 * Histórico:
 * - 01/01/2027: acessos do mesmo IP procuram a cidade uma vez só e gravam em todos.
 * - 31/12/2026: criação (v222).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (req: Request) => Promise<{ status: number; data: Record<string, unknown> }>;
const h = vi.hoisted(() => ({
  handler: undefined as unknown,
  /** Acessos sem cidade, ou Error = banco fora na busca. */
  pending: [] as { id: string; ip_address: string | null }[] | Error,
  /** Resposta da gravação por acesso; sem entrada = gravou. */
  saved: {} as Record<string, boolean | Error>,
  calls: [] as { name: string; args: unknown[] }[],
  logError: vi.fn(),
  /** IPs procurados na consulta de geo. */
  geoCalls: [] as string[],
}));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (_name: string, handler: unknown) => {
    h.handler = handler;
    return handler;
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: h.logError }));
vi.mock("../../supabase/functions/_shared/infrastructure.ts", () => ({
  resolveGeoFallback: async (ip: string) => (h.geoCalls.push(ip), ip.startsWith("203.") ? { country: "BR", state: "São Paulo", city: "Campinas" } : null),
}));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: async (text: TemplateStringsArray, ...args: unknown[]) => {
    const name = /public\.(\w+)\(/.exec(text.join("?"))![1];
    h.calls.push({ name, args });
    const reply = name === "get_pending_login_locations" ? h.pending : (h.saved[String(args[0])] ?? true);
    if (reply instanceof Error) throw reply;
    return [{ result: reply }];
  },
}));

/** Uma execução do job. */
const run = () => (h.handler as Handler)(new Request("https://x/functions/v1/log-access", { method: "POST", body: "{}" }));

describe("log-access: cidade dos acessos ao backoffice", () => {
  beforeEach(async () => {
    h.calls.length = 0;
    h.geoCalls.length = 0;
    h.saved = {};
    h.logError.mockClear();
    if (!h.handler) await import(/* @vite-ignore */ String("../../supabase/functions/log-access/index.ts"));
  });

  it("sem pendência: só busca, no máximo 30, e não grava", async () => {
    h.pending = [];
    expect(await run()).toEqual({ status: 200, data: { message: "sem_pendencias" } });
    expect(h.calls).toEqual([{ name: "get_pending_login_locations", args: [30] }]);
  });

  it("grava país, estado e cidade; IP sem resposta ou vazio fica para a próxima", async () => {
    h.pending = [{ id: "a", ip_address: "203.0.113.1" }, { id: "b", ip_address: "0.0.0.0" }, { id: "c", ip_address: null }];
    expect(await run()).toEqual({ status: 200, data: { resolved: 1, still_pending: 2 } });
    expect(h.calls.slice(1)).toEqual([{ name: "save_login_location", args: ["a", "BR", "São Paulo", "Campinas"] }]);
  });

  it("falha ou recusa ao gravar um acesso não para os outros", async () => {
    h.pending = ["a", "b", "c"].map((id) => ({ id, ip_address: "203.0.113.1" }));
    h.saved = { a: new Error("detalhe interno do banco"), b: false };
    expect(await run()).toEqual({ status: 200, data: { resolved: 1, still_pending: 2 } });
    expect(h.logError).toHaveBeenCalledTimes(1);
  });

  it("5 acessos do mesmo IP: procura a cidade uma vez e grava nos 5", async () => {
    h.pending = ["a", "b", "c", "d", "e"].map((id) => ({ id, ip_address: "203.0.113.7" }));
    expect(await run()).toEqual({ status: 200, data: { resolved: 5, still_pending: 0 } });
    expect(h.geoCalls).toEqual(["203.0.113.7"]);
    expect(h.calls.slice(1).map((c) => c.args[0])).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("IP sem resposta: todos os acessos dele ficam para a próxima, com uma consulta só", async () => {
    h.pending = [{ id: "a", ip_address: "0.0.0.0" }, { id: "b", ip_address: "0.0.0.0" }];
    expect(await run()).toEqual({ status: 200, data: { resolved: 0, still_pending: 2 } });
    expect(h.geoCalls).toEqual(["0.0.0.0"]);
  });

  it("banco fora na busca: erro genérico, sem o texto do banco", async () => {
    h.pending = new Error("detalhe interno do banco");
    expect(await run()).toEqual({ status: 500, data: { error: "fetch_failed" } });
  });
});
