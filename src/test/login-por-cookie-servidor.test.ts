// @vitest-environment node
/**
 * @fileoverview Testes do login por cookie no servidor: quem está logado, "Sair" e quem pode usar o cookie
 * @path src/test/login-por-cookie-servidor.test.ts
 *
 * Cobre `supabase/functions/wallet-session/index.ts` com a camada de segurança real (`_shared/server.ts`, `registry.ts`,
 * `security.ts`, `jwt.ts` e `session-cookie.ts`), `_shared/auth.ts` (cookie só do endereço da Wallet), o token fora do
 * corpo na `sbx-auth-exchange` e na `sbx-auth`, e a aba nova já logada (`_shared/own-entity.ts`). A biblioteca de
 * assinatura, o banco e o limite por IP são simulados, sem rede.
 *
 * Histórico:
 * - 31/12/2026: `own-entity.ts` agora fica em `_shared/` (v221).
 * - 31/12/2026: a falha de consulta à sbX é registrada: banco simulado no teste (v216).
 * - 30/12/2026: a Edge Function `sbx-session` passa a se chamar `wallet-session` (v214).
 * - 30/12/2026: criado com o login por cookie (v211).
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (req: Request) => Promise<Response>;
const h = vi.hoisted(() => ({ served: [] as unknown[], now: 1_800_000_000, rows: [] as unknown[], queries: [] as { text: string; values: unknown[] }[] }));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: (handler: unknown) => { h.served.push(handler); } }));
vi.mock("../../supabase/functions/_shared/deps/jose.ts", () => {
  /** Assinatura falsa: o conteúdo e a chave juntos. Mudou um dos dois, não confere. */
  const seal = (body: string, key: Uint8Array) => btoa(`${body}|${new TextDecoder().decode(key)}`).replace(/=/g, "");
  class SignJWT {
    constructor(private payload: Record<string, unknown>) {}
    setProtectedHeader() { return this; }
    setIssuedAt() { this.payload.iat = h.now; return this; }
    setAudience(aud: string) { this.payload.aud = aud; return this; }
    setExpirationTime(time: string) { this.payload.exp = h.now + parseInt(time); return this; }
    async sign(key: Uint8Array) {
      const body = btoa(JSON.stringify(this.payload)).replace(/=/g, "");
      return `x.${body}.${seal(body, key)}`;
    }
  }
  const jwtVerify = async (token: string, key: Uint8Array) => {
    const [, body, signature] = token.split(".");
    if (!body || signature !== seal(body, key)) throw new Error("signature verification failed");
    const payload = JSON.parse(atob(body));
    if (payload.exp <= h.now) throw new Error('"exp" claim timestamp check failed');
    return { payload };
  };
  return { SignJWT, jwtVerify };
});
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn(async () => []) }));
vi.mock("../../supabase/functions/_shared/rate-limit.ts", () => ({ checkRateLimit: async () => true, alertRateLimitExceeded: vi.fn() }));
vi.mock("../../supabase/functions/_shared/client-ip.ts", () => ({ verifySignedClientIp: async () => null }));
vi.mock("../../supabase/functions/_shared/backoffice-access.ts", () => ({ hasBackofficeAccess: async () => true }));

const WALLET = "https://servicosfinanceiros.sbxos.com";
const API = "https://api-servicosfinanceiros.sbxos.com/functions/v1";
const ENV: Record<string, string> = { FRONTEND_URL: WALLET, SIGNING_SECRET: "chave-de-teste" };
vi.stubGlobal("Deno", { env: { get: (name: string) => ENV[name] } });

const root = "../../supabase/functions/";
const load = (path: string) => import(/* @vite-ignore */ String(root + path));
const { generateSessionToken } = await load("_shared/jwt.ts");
const { validateRequest } = await load("_shared/auth.ts");
const { FUNCTION_CONFIGS } = await load("_shared/registry.ts");
const { findOwnEntity } = await load("_shared/own-entity.ts");
await load("wallet-session/index.ts");
const session = h.served.at(-1) as Handler;

/** Token assinado de uma pessoa. */
const tokenOf = async (backofficeAccess = false): Promise<string> =>
  (await generateSessionToken("production", "900001", "Pessoa Teste", "login-teste", undefined, { backofficeAccess })).session_token;

/** Chamada do navegador: o cookie e a origem vão sozinhos. */
const request = (method: string, cookie?: string, origin: string | null = WALLET) =>
  new Request(`${API}/wallet-session`, { method, headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) } });
const ask = async (cookie?: string, origin?: string | null) => (await session(request("GET", cookie, origin))).json();

beforeEach(() => {
  h.now = 1_800_000_000;
  ENV.FRONTEND_URL = WALLET;
});

describe("wallet-session: quem está logado", () => {
  const NO = { success: true, authenticated: false };

  it("sem cookie (outra máquina, outro navegador ou aba anônima): não", async () => {
    expect(await ask()).toEqual(NO);
  });

  it("com o cookie: só nome, login e o link do backoffice", async () => {
    const reply = await session(request("GET", `session_token=${await tokenOf(true)}`));
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    expect(await reply.json()).toEqual({ success: true, authenticated: true, user: { name: "Pessoa Teste", login: "login-teste", backoffice_access: true } });
  });

  it("login alterado, vencido ou com outro nome de cookie: não", async () => {
    const token = await tokenOf();
    const [head, , signature] = token.split(".");
    const forged = btoa(JSON.stringify({ typ: "session", userId: "1", userName: "Outra", exp: h.now + 99 })).replace(/=/g, "");
    expect(await ask(`session_token=${head}.${forged}.${signature}`)).toEqual(NO);
    expect(await ask(`evil_session_token=${token}`)).toEqual(NO);
    h.now += 7201;
    expect(await ask(`session_token=${token}`)).toEqual(NO);
  });

  it.each([["https://outro.sbxos.com"], ["https://www.superbid.net"], ["https://site-de-fora.example"], [null]])("chamada de %s, com o cookie: não", async (origin) => {
    expect(await ask(`session_token=${await tokenOf()}`, origin)).toEqual(NO);
  });

  it("sem FRONTEND_URL: não aceita o cookie de ninguém", async () => {
    const token = await tokenOf();
    ENV.FRONTEND_URL = "";
    expect(await ask(`session_token=${token}`)).toEqual(NO);
  });

  it("token no cabeçalho não vale aqui: só o cookie", async () => {
    const reply = await session(new Request(`${API}/wallet-session`, { headers: { origin: WALLET, "x-session-token": await tokenOf() } }));
    expect(await reply.json()).toEqual(NO);
  });
});

describe("wallet-session: Sair", () => {
  it("apaga o cookie do navegador que chamou", async () => {
    const reply = await session(request("POST", `session_token=${await tokenOf()}`));
    expect(reply.status).toBe(200);
    expect(reply.headers.get("set-cookie")).toBe("session_token=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  });

  it("outro subdomínio não consegue deslogar a pessoa", async () => {
    const reply = await session(request("POST", undefined, "https://outro.sbxos.com"));
    expect(reply.status).toBe(403);
    expect(reply.headers.get("set-cookie")).toBeNull();
  });

  it("só GET e POST, com limite por IP", async () => {
    expect((await session(request("DELETE"))).status).toBe(405);
    expect(FUNCTION_CONFIGS["wallet-session"].rateLimit).toEqual({ maxRequests: 30, windowSeconds: 60 });
  });
});

describe("Cookie nas outras funções", () => {
  const call = (headers: Record<string, string>) => validateRequest(new Request(`${API}/orchestrator`, { headers }));

  it("vale em chamada da Wallet e diz que veio do cookie", async () => {
    expect(await call({ origin: WALLET, cookie: `a=1; session_token=${await tokenOf()}` })).toMatchObject({ user_id: "900001", login: "login-teste", source: "cookie" });
  });

  it("de outro subdomínio ou sem origem, é como não ter login", async () => {
    const cookie = `session_token=${await tokenOf()}`;
    await expect(call({ origin: "https://outro.sbxos.com", cookie })).rejects.toThrow("UNAUTHORIZED");
    await expect(call({ cookie })).rejects.toThrow("UNAUTHORIZED");
  });

  it("login na aba (cabeçalho) continua igual, de qualquer origem aceita", async () => {
    expect(await call({ origin: "https://wallet.lovable.app", "x-session-token": await tokenOf() })).toMatchObject({ user_id: "900001", source: "header" });
  });
});

describe("O login não vai no corpo da resposta", () => {
  it("sbx-auth-exchange: no login por cookie, só no cookie; na aba, como antes", async () => {
    const { generateExchangeToken, hashUserAgent } = await load("_shared/jwt.ts");
    await load("sbx-auth-exchange/index.ts");
    const exchange = h.served.at(-1) as Handler;
    const redeem = async (body: object) => {
      const token = await generateExchangeToken({ environment: "staging", userId: "900001", userName: "Pessoa Teste", login: "login-teste", aud: WALLET, uah: await hashUserAgent("teste") });
      return exchange(new Request(`${API}/sbx-auth-exchange`, { method: "POST", headers: { origin: WALLET, "user-agent": "teste", "x-exchange-token": token }, body: JSON.stringify(body) }));
    };

    const byCookie = await redeem({ session_mode: "cookie" });
    expect(byCookie.status).toBe(200);
    expect(await byCookie.json()).not.toHaveProperty("session_token");
    const cookie = byCookie.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^session_token=x\..+; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    expect(await ask(cookie.split(";")[0])).toMatchObject({ authenticated: true });

    expect(await (await redeem({})).json()).toHaveProperty("session_token");
  });

  it.each(["sbx-auth", "sbx-auth-exchange", "financial-gateway-gate"])("%s: tira o token quando o site avisa que usa o cookie", (name) => {
    expect(readFileSync(`supabase/functions/${name}/index.ts`, "utf8")).toMatch(/session_mode === "cookie" \?/);
  });
});

describe("Aba nova já logada: cadastro da própria pessoa", () => {
  const sql = (parts: TemplateStringsArray, ...values: unknown[]) => {
    h.queries.push({ text: parts.join("?"), values });
    return Promise.resolve(h.rows);
  };
  const auth = { session_token: "x", user_id: "900001", login: "login-teste", environment: "production", source: "cookie" };

  it("procura pelo código e pelo login do token, e devolve o cadastro completo", async () => {
    h.queries.length = 0;
    h.rows = [{ entity_id: "900001", entity_type: "F", name: "Pessoa Teste", entity_details: { login: "login-teste", address: { city: "Cidade" }, name: "antigo" } }];
    const entity = await findOwnEntity(sql, auth);
    expect(h.queries[0].values).toEqual(["900001", "login-teste"]);
    expect(entity).toMatchObject({ entity_id: "900001", name: "Pessoa Teste", login: "login-teste", address: { city: "Cidade" }, metadata: {} });
  });

  it("sem visita recente ou sem login no token: nada", async () => {
    h.rows = [];
    expect(await findOwnEntity(sql, auth)).toBeNull();
    h.queries.length = 0;
    expect(await findOwnEntity(sql, { ...auth, login: "" })).toBeNull();
    expect(h.queries).toHaveLength(0);
  });
});
