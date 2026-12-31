// @vitest-environment node
/**
 * @fileoverview Testes da trava de ambiente no servidor (secret `ENVIRONMENT`)
 * @path src/test/trava-de-ambiente.test.ts
 *
 * Cobre `supabase/functions/_shared/sbx-environment.ts`, a criação e a leitura do login em `_shared/jwt.ts`, a leitura da sessão
 * pelas funções (`_shared/auth.ts`) e o uso da trava na `public-gateway` e na `screening-financing` (pelo código, sem rodar).
 * Também cruza o `.env` do site (`VITE_SBX_ENVIRONMENT`, `src/services/session.ts`) com a secret: iguais, diferentes ou faltando.
 * A biblioteca de assinatura é simulada, sem rede. A escolha do ambiente no Sandbox fica em `sandbox-login.test.tsx`.
 *
 * Histórico:
 * - 30/12/2026: criado com a trava de ambiente (v212).
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDefaultSbxEnvironment, isEnvironmentLocked } from "@/services/session";

const log = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/jose.ts", () => {
  class SignJWT {
    constructor(private payload: Record<string, unknown>) {}
    setProtectedHeader() { return this; }
    setIssuedAt() { return this; }
    setExpirationTime() { return this; }
    async sign() { return `x.${btoa(JSON.stringify(this.payload)).replace(/=/g, "")}.x`; }
  }
  const jwtVerify = async (token: string) => ({ payload: JSON.parse(atob(token.split(".")[1])) });
  return { SignJWT, jwtVerify };
});
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: log.error }));

const env: Record<string, string | undefined> = {};
// `set` e `delete`: o `vi.stubEnv` passa por eles quando os testes rodam no Deno
vi.stubGlobal("Deno", { env: {
  get: (name: string) => env[name],
  set: (name: string, value: string) => { env[name] = value; },
  delete: (name: string) => { delete env[name]; },
} });

const root = "../../supabase/functions/_shared/";
const load = (path: string) => import(/* @vite-ignore */ String(root + path));
const { fixedEnvironment, isEnvironmentAllowed } = await load("sbx-environment.ts");
const { generateSessionToken, verifySessionToken, generateExchangeToken, verifyExchangeToken, hashUserAgent } = await load("jwt.ts");
const { validateRequest } = await load("auth.ts");

const SITE = "https://servicosfinanceiros.sbxos.com";
const UA = "Mozilla Chrome";
/** Cria o login de um ambiente. */
const session = (environment: string) => generateSessionToken(environment, "1", "Pessoa de Teste", "pessoa").then((s: { session_token: string }) => s.session_token);
/** Cria o token de chegada (`#xt=`) de um ambiente. */
const arrival = (environment: string) => generateExchangeToken({ environment, userId: "1", userName: "Pessoa de Teste", login: "pessoa", aud: SITE, uah: hashUserAgent(UA) });
/** Resultado da leitura do token de chegada. */
const redeem = (token: string) => verifyExchangeToken(token, { expectedAud: SITE, userAgent: UA });

beforeEach(() => { env.SIGNING_SECRET = "chave-de-teste"; delete env.ENVIRONMENT; log.error.mockReset(); });
afterEach(() => { delete env.ENVIRONMENT; });

describe("secret ENVIRONMENT", () => {
  it("não criada ou vazia: aceita os dois ambientes", () => {
    for (const value of [undefined, "", "  "]) {
      env.ENVIRONMENT = value;
      expect(fixedEnvironment()).toBeNull();
      expect(isEnvironmentAllowed("production")).toBe(true);
      expect(isEnvironmentAllowed("staging")).toBe(true);
    }
  });

  it.each([
    ["production", "production"], ["PRODUCTION", "production"], [" Production ", "production"],
    ["staging", "staging"], ["STAGING", "staging"],
    ["prod", "production"], ["stage", "production"], ["qualquer", "production"],
  ])("com o valor %j, só vale %s", (value, expected) => {
    env.ENVIRONMENT = value;
    expect(fixedEnvironment()).toBe(expected);
    expect(isEnvironmentAllowed("production")).toBe(expected === "production");
    expect(isEnvironmentAllowed("staging")).toBe(expected === "staging");
  });
});

describe("login do cliente", () => {
  it.each(["production", "staging"])("sem a secret, o login de %s é criado e aceito, como o site pediu", async (environment) => {
    expect(await verifySessionToken(await session(environment))).toMatchObject({ valid: true, environment });
    expect(await redeem(await arrival(environment))).toMatchObject({ valid: true, environment });
  });

  it("em produção, o login de produção continua igual", async () => {
    env.ENVIRONMENT = "production";
    expect(await verifySessionToken(await session("production"))).toMatchObject({ valid: true, environment: "production" });
    expect(await redeem(await arrival("production"))).toMatchObject({ valid: true, environment: "production" });
  });

  it("em produção, o login de staging não é criado, e o motivo fica só no log", async () => {
    env.ENVIRONMENT = "production";
    for (const create of [session, arrival]) {
      const error = await create("staging").catch((e: Error) => e);
      // `SESSION_EXPIRED`: a ponte da Superbid leva a pessoa para o login
      expect(error.message.toUpperCase()).toContain("SESSION_EXPIRED");
      // Formato que a `sbx-auth` lê: a tela mostra só a mensagem
      expect(JSON.parse(error.message)).toEqual({ code: "SESSION_EXPIRED", message: "Não foi possível entrar com esta conta.", status: 401 });
    }
    expect(log.error).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.error.mock.calls)).not.toMatch(/Pessoa|pessoa/);
  });

  it("em produção, a sessão e a chegada criadas antes em staging deixam de valer", async () => {
    const [old, link] = [await session("staging"), await arrival("staging")];
    env.ENVIRONMENT = "production";
    expect(await verifySessionToken(old)).toMatchObject({ valid: false, errorCode: "JWT_ENVIRONMENT_NOT_ALLOWED" });
    expect(await redeem(link)).toMatchObject({ valid: false, errorCode: "EXCHANGE_ENVIRONMENT_NOT_ALLOWED" });
  });

  it("em produção, um token sem o ambiente gravado não vale", async () => {
    const token = `x.${btoa(JSON.stringify({ typ: "session", userId: "1" })).replace(/=/g, "")}.x`;
    expect((await verifySessionToken(token)).valid).toBe(true);
    env.ENVIRONMENT = "production";
    expect((await verifySessionToken(token)).valid).toBe(false);
  });

  it("as funções com sessão recusam o login de staging em produção", async () => {
    const token = await session("staging");
    const request = () => new Request("https://api.test/functions/v1/orchestrator", { headers: { "x-session-token": token } });
    expect(await validateRequest(request())).toMatchObject({ environment: "staging" });
    env.ENVIRONMENT = "production";
    await expect(validateRequest(request())).rejects.toThrow(/SESSION_EXPIRED/);
  });
});

describe(".env do site e secret juntos", () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  // site: VITE_SBX_ENVIRONMENT; secret: ENVIRONMENT; entra: ambientes que a tela permite pedir e o servidor aceita
  it.each([
    { site: "production", secret: "production", entra: ["production"] },
    { site: "", secret: "", entra: ["production", "staging"] },
    { site: "production", secret: "", entra: ["production"] },
    { site: "", secret: "production", entra: ["production"] },
    { site: "staging", secret: "production", entra: [] },
    { site: "production", secret: "staging", entra: [] },
  ])(".env $site e secret $secret: entra $entra", async ({ site, secret, entra }) => {
    vi.stubEnv("VITE_SBX_ENVIRONMENT", site);
    env.ENVIRONMENT = secret;
    expect(isEnvironmentLocked()).toBe(site !== "");
    const requested = isEnvironmentLocked() ? [getDefaultSbxEnvironment()] : ["production", "staging"];
    const accepted: string[] = [];
    for (const environment of requested) await session(environment).then(() => accepted.push(environment), () => undefined);
    expect(accepted).toEqual(entra);
  });

  it("chamada direta à API, sem passar pela tela: só a secret decide", async () => {
    vi.stubEnv("VITE_SBX_ENVIRONMENT", "production");
    await expect(session("staging")).resolves.toBeTruthy();
    env.ENVIRONMENT = "production";
    await expect(session("staging")).rejects.toThrow(/SESSION_EXPIRED/);
  });
});

describe("funções sem o login do cliente", () => {
  const code = (name: string) => readFileSync(`supabase/functions/${name}/index.ts`, "utf8");

  it("home e ofertas sem login usam o ambiente da secret antes do pedido pela tela", () => {
    expect(code("public-gateway")).toContain('return fixedEnvironment() ?? (searchParams.get("environment") === "staging" ? "staging" : "production");');
    expect(code("public-gateway").match(/searchParams\.get\("environment"\)/g)).toHaveLength(1);
  });

  it("Webdesk: o ambiente do login e o do token passam pela trava", () => {
    const text = code("screening-financing");
    expect(text).toContain('(v === "staging" || v === "production") && isEnvironmentAllowed(v)');
    expect(text).toContain("if (!info || !isEnv(info.env))");
  });
});
