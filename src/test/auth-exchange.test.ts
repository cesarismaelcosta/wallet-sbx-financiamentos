// @vitest-environment node
/**
 * @fileoverview Testes da troca de token do login do cliente (Edge Function sbx-auth-exchange)
 * @path src/test/auth-exchange.test.ts
 *
 * Cobre os dois modos de `supabase/functions/sbx-auth-exchange/index.ts`: "issue" (token da Superbid vira um token de
 * transição de 60 s, que só vai no corpo da resposta) e "redeem" (o token de transição vira a sessão definitiva, com
 * nome e login preservados). A Superbid (`fetch`), os tokens (`_shared/jwt.ts`) e o servidor são simulados.
 *
 * Histórico:
 * - 31/12/2026: a falha de consulta à sbX é registrada: banco simulado no teste (v216).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: cabeçalho e histórico no padrão (v121). Os testes não mudam.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ handler: undefined as undefined | ((req: Request) => Promise<{ status: number; data: Record<string, unknown> }>), issue: vi.fn(), session: vi.fn(), verify: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({ withSecurity: (_name: string, handler: typeof state.handler) => { state.handler = handler; return handler; } }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn(async () => []) }));
vi.mock("../../supabase/functions/_shared/jwt.ts", () => ({ EXCHANGE_TTL_SECONDS: 60, generateExchangeToken: state.issue, generateSessionToken: state.session, verifyExchangeToken: state.verify, hashUserAgent: () => "test-agent" }));
vi.mock("../../supabase/functions/_shared/backoffice-access.ts", () => ({ hasBackofficeAccess: async () => false }));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("token de transição", () => {
  it("inclui nome e login do upstream e retorna o token só no corpo", async () => {
    state.issue.mockResolvedValue("test-exchange");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ userAccounts: [{ id: "test-user", basicInfo: { fullName: "Nome Teste" }, credentials: { login: "login-teste" } }] })));
    const servicePath = "../../supabase/functions/sbx-auth-exchange/index.ts";
    await import(/* @vite-ignore */ servicePath);
    if (!state.handler) throw new Error("Handler não registrado");
    const result = await state.handler(new Request("https://example.test/exchange", { method: "POST", headers: { "content-type": "application/json", origin: "https://example.test", "x-access-token": "test-only", "user-agent": "test-agent" }, body: JSON.stringify({ environment: "staging" }) }));
    expect(state.issue).toHaveBeenCalledWith({ userId: "test-user", environment: "staging", userName: "Nome Teste", login: "login-teste", aud: "https://example.test", uah: "test-agent" });
    expect(result.status).toBe(200);
    expect(result.data.exchange_token).toBe("test-exchange");
    expect(result.data.expires_in).toBe(60);
    expect(result).not.toHaveProperty("headers.Location");
  });

  it("preserva nome e login no resgate para a sessão definitiva", async () => {
    state.verify.mockResolvedValue({ valid: true, userId: "test-user", environment: "staging", userName: "Nome Teste", login: "login-teste" });
    state.session.mockResolvedValue({ session_token: "test-session", userId: "test-user", userName: "Nome Teste", login: "login-teste", expires_in: 7200 });
    const servicePath = "../../supabase/functions/sbx-auth-exchange/index.ts";
    await import(/* @vite-ignore */ servicePath);
    if (!state.handler) throw new Error("Handler não registrado");
    const result = await state.handler(new Request("https://example.test/exchange", { method: "POST", headers: { origin: "https://example.test", "x-exchange-token": "test-exchange" } }));
    expect(state.session).toHaveBeenCalledWith("staging", "test-user", "Nome Teste", "login-teste", undefined, { backofficeAccess: false });
    expect(result.status).toBe(200);
    expect(result.data.userName).toBe("Nome Teste");
    expect(result.data.login).toBe("login-teste");
  });
});