// @vitest-environment node
/**
 * @fileoverview Testes das assinaturas entre funções, dos jobs (cron), do IP do cliente, dos domínios aceitos e do config.toml
 * @path src/test/seguranca-assinaturas.test.ts
 *
 * Cobre `_shared/internal-signature.ts`, `_shared/hmac.ts`, `_shared/client-ip.ts`, `_shared/crypto.ts` e
 * `_shared/allowed-domains.ts`. Segredos falsos, sem rede: confere que assinatura certa passa e que assinatura
 * errada, vencida, de outro escopo ou sem segredo é recusada.
 *
 * `localhost` só está na lista do repositório de DEV (diferença proposital, explicada em `allowed-domains.ts`): o
 * teste lê a lista e confere o resultado certo em cada repositório.
 *
 * `supabase/config.toml`: toda Edge Function tem a sua entrada com `verify_jwt = false`. Sem ela, publicar sem
 * `--no-verify-jwt` liga a conferência do Supabase, que recusa as chamadas do site antes de chegar no nosso código.
 *
 * Histórico:
 * - 27/12/2026: entrada de cada função no config.toml.
 * - 25/12/2026: localhost conforme a lista do ambiente (v122).
 * - 25/12/2026: criado (estratégia de testes, camada de segurança).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SHARED = "../../supabase/functions/_shared";
const SECRET = "segredo-falso-de-teste";

/** Carrega um módulo das Edge Functions com as variáveis de ambiente dadas. */
async function load<T>(file: string, env: Record<string, string | undefined>): Promise<T> {
  vi.resetModules();
  vi.stubGlobal("Deno", { env: { get: (name: string) => env[name] } });
  return (await import(/* @vite-ignore */ `${SHARED}/${file}`)) as T;
}

/** Request com os cabeçalhos dados. */
const req = (headers: Record<string, string>) => new Request("https://projeto.supabase.co/functions/v1/x", { headers });

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-25T12:00:00Z") }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("assinatura entre funções (internal-signature)", () => {
  type M = {
    signInternalCall: (scope: "notify", body: string) => Promise<Record<string, string>>;
    verifyInternalCall: (r: Request, scope: "notify", body: string) => Promise<boolean>;
  };

  it("aceita a assinatura feita com o mesmo segredo e o mesmo corpo", async () => {
    const m = await load<M>("internal-signature.ts", { SIGNING_SECRET: SECRET });
    const headers = await m.signInternalCall("notify", '{"id":1}');
    expect(await m.verifyInternalCall(req(headers), "notify", '{"id":1}')).toBe(true);
  });

  it("recusa se o corpo mudou depois de assinado", async () => {
    const m = await load<M>("internal-signature.ts", { SIGNING_SECRET: SECRET });
    const headers = await m.signInternalCall("notify", '{"id":1}');
    expect(await m.verifyInternalCall(req(headers), "notify", '{"id":2}')).toBe(false);
  });

  it("recusa assinatura com mais de 60 s", async () => {
    const m = await load<M>("internal-signature.ts", { SIGNING_SECRET: SECRET });
    const headers = await m.signInternalCall("notify", "{}");
    vi.advanceTimersByTime(61_000);
    expect(await m.verifyInternalCall(req(headers), "notify", "{}")).toBe(false);
  });

  it("recusa assinatura feita com outro segredo", async () => {
    const outro = await load<M>("internal-signature.ts", { SIGNING_SECRET: "outro-segredo" });
    const headers = await outro.signInternalCall("notify", "{}");
    const m = await load<M>("internal-signature.ts", { SIGNING_SECRET: SECRET });
    expect(await m.verifyInternalCall(req(headers), "notify", "{}")).toBe(false);
  });

  it("recusa sem cabeçalhos ou com horário que não é número", async () => {
    const m = await load<M>("internal-signature.ts", { SIGNING_SECRET: SECRET });
    expect(await m.verifyInternalCall(req({}), "notify", "{}")).toBe(false);
    expect(await m.verifyInternalCall(req({ "x-internal-ts": "abc", "x-internal-sig": "00" }), "notify", "{}")).toBe(false);
  });

  it("sem SIGNING_SECRET: quem envia para com erro e quem recebe recusa", async () => {
    const m = await load<M>("internal-signature.ts", {});
    await expect(m.signInternalCall("notify", "{}")).rejects.toThrow("MISSING_SIGNING_SECRET");
    const ts = String(Math.floor(Date.now() / 1000));
    expect(await m.verifyInternalCall(req({ "x-internal-ts": ts, "x-internal-sig": "00" }), "notify", "{}")).toBe(false);
  });
});

describe("assinatura dos jobs do pg_cron (hmac)", () => {
  type M = {
    signCronCall: (fn: string) => Promise<Record<string, string> | null>;
    verifyHmacSignature: (r: Request, envVar: string, fn: string, tol?: number) => Promise<boolean>;
  };

  it("aceita a assinatura da própria função", async () => {
    const m = await load<M>("hmac.ts", { CRON_SIGNING_SECRET: SECRET });
    const headers = (await m.signCronCall("screening-daily"))!;
    expect(await m.verifyHmacSignature(req(headers), "CRON_SIGNING_SECRET", "screening-daily")).toBe(true);
  });

  it("recusa a assinatura de uma função usada em outra", async () => {
    const m = await load<M>("hmac.ts", { CRON_SIGNING_SECRET: SECRET });
    const headers = (await m.signCronCall("log-access"))!;
    expect(await m.verifyHmacSignature(req(headers), "CRON_SIGNING_SECRET", "screening-daily")).toBe(false);
  });

  it("recusa depois de 15 s (janela padrão)", async () => {
    const m = await load<M>("hmac.ts", { CRON_SIGNING_SECRET: SECRET });
    const headers = (await m.signCronCall("screening-daily"))!;
    vi.advanceTimersByTime(16_000);
    expect(await m.verifyHmacSignature(req(headers), "CRON_SIGNING_SECRET", "screening-daily")).toBe(false);
  });

  it("sem o segredo: não assina e não aceita", async () => {
    const m = await load<M>("hmac.ts", {});
    expect(await m.signCronCall("screening-daily")).toBeNull();
    const ts = String(Math.floor(Date.now() / 1000));
    expect(await m.verifyHmacSignature(req({ "x-timestamp": ts, "x-signature": "00" }), "CRON_SIGNING_SECRET", "screening-daily")).toBe(false);
  });
});

describe("IP do cliente entre funções (client-ip)", () => {
  type M = {
    getEdgeClientIp: (r: Request) => string;
    signedClientIpHeaders: (ip: string) => Promise<Record<string, string>>;
    verifySignedClientIp: (r: Request) => Promise<string | null>;
  };

  it("lê o IP na ordem cf-connecting-ip, x-forwarded-for (primeiro), x-real-ip", async () => {
    const m = await load<M>("client-ip.ts", { SIGNING_SECRET: SECRET });
    expect(m.getEdgeClientIp(req({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(m.getEdgeClientIp(req({ "x-forwarded-for": "2.2.2.2, 3.3.3.3" }))).toBe("2.2.2.2");
    expect(m.getEdgeClientIp(req({ "x-real-ip": "4.4.4.4" }))).toBe("4.4.4.4");
    expect(m.getEdgeClientIp(req({}))).toBe("0.0.0.0");
  });

  it("aceita o IP assinado e recusa o IP trocado depois da assinatura", async () => {
    const m = await load<M>("client-ip.ts", { SIGNING_SECRET: SECRET });
    const headers = await m.signedClientIpHeaders("8.8.8.8");
    expect(await m.verifySignedClientIp(req(headers))).toBe("8.8.8.8");
    expect(await m.verifySignedClientIp(req({ ...headers, "x-client-ip": "9.9.9.9" }))).toBeNull();
  });

  it("recusa x-client-ip sem assinatura (qualquer navegador pode mandar)", async () => {
    const m = await load<M>("client-ip.ts", { SIGNING_SECRET: SECRET });
    expect(await m.verifySignedClientIp(req({ "x-client-ip": "8.8.8.8" }))).toBeNull();
  });

  it("recusa assinatura com mais de 60 s", async () => {
    const m = await load<M>("client-ip.ts", { SIGNING_SECRET: SECRET });
    const headers = await m.signedClientIpHeaders("8.8.8.8");
    vi.advanceTimersByTime(61_000);
    expect(await m.verifySignedClientIp(req(headers))).toBeNull();
  });

  it("sem segredo: manda o IP sem assinatura, e ele não é aceito", async () => {
    const m = await load<M>("client-ip.ts", {});
    const headers = await m.signedClientIpHeaders("8.8.8.8");
    expect(headers).toEqual({ "x-client-ip": "8.8.8.8" });
    expect(await m.verifySignedClientIp(req(headers))).toBeNull();
  });
});

describe("assinatura do endereço de retorno da Fandi (crypto)", () => {
  it("mesmo texto e mesmo segredo dão a mesma assinatura; qualquer mudança troca a assinatura", async () => {
    const { generateSignature } = await load<{ generateSignature: (p: string, s: string) => Promise<string> }>("crypto.ts", {});
    const a = await generateSignature("sim/1/upd/2/1798200000", SECRET);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await generateSignature("sim/1/upd/2/1798200000", SECRET)).toBe(a);
    expect(await generateSignature("sim/1/upd/3/1798200000", SECRET)).not.toBe(a);
    expect(await generateSignature("sim/1/upd/2/1798200000", "outro")).not.toBe(a);
  });
});

describe("domínios aceitos (allowed-domains)", () => {
  type M = {
    isAllowedDomain: (host: string, production: boolean) => boolean;
    isAllowedUrl: (url: URL, production: boolean) => boolean;
    isProductionHost: (host: string) => boolean;
    DEV_DOMAIN_SUFFIXES: string[];
  };

  it("aceita os nossos domínios e subdomínios deles", async () => {
    const m = await load<M>("allowed-domains.ts", {});
    expect(m.isAllowedDomain("servicosfinanceiros.sbxos.com", true)).toBe(true);
    expect(m.isAllowedDomain("www.superbid.net", true)).toBe(true);
  });

  it("recusa domínio parecido que não é nosso", async () => {
    const m = await load<M>("allowed-domains.ts", {});
    expect(m.isAllowedDomain("superbid.net.golpe.com", true)).toBe(false);
    expect(m.isAllowedDomain("falsosuperbid.net", true)).toBe(false);
    expect(m.isAllowedDomain("sbxos.com.br", false)).toBe(false);
  });

  it("Lovable e localhost só fora de produção", async () => {
    const m = await load<M>("allowed-domains.ts", {});
    expect(m.isAllowedDomain("app.lovable.app", false)).toBe(true);
    expect(m.isAllowedDomain("app.lovable.app", true)).toBe(false);
    expect(m.isAllowedDomain("localhost", true)).toBe(false);
  });

  it("endereço: só https; http só em localhost, no repositório de DEV", async () => {
    const m = await load<M>("allowed-domains.ts", {});
    expect(m.isAllowedUrl(new URL("https://servicosfinanceiros.sbxos.com/x"), true)).toBe(true);
    expect(m.isAllowedUrl(new URL("http://servicosfinanceiros.sbxos.com/x"), true)).toBe(false);
    expect(m.isAllowedUrl(new URL("http://localhost:8080/x"), false)).toBe(m.DEV_DOMAIN_SUFFIXES.includes("localhost"));
    expect(m.isAllowedUrl(new URL("http://app.lovable.app/x"), false)).toBe(false);
    expect(m.isAllowedUrl(new URL("http://localhost:8080/x"), true)).toBe(false);
    expect(m.isAllowedUrl(new URL("javascript:alert(1)"), false)).toBe(false);
  });

  it("produção é só sbxos.com", async () => {
    const m = await load<M>("allowed-domains.ts", {});
    expect(m.isProductionHost("servicosfinanceiros.sbxos.com")).toBe(true);
    expect(m.isProductionHost("www.superbid.net")).toBe(false);
  });
});

describe("config.toml: publicar uma função não muda a conferência do login", () => {
  const root = resolve(__dirname, "../../supabase");
  const config = readFileSync(resolve(root, "config.toml"), "utf8").replace(/\r\n/g, "\n");
  const names = readdirSync(resolve(root, "functions")).filter((name) => existsSync(resolve(root, "functions", name, "index.ts")));

  it.each(names)("%s tem verify_jwt = false", (name) => {
    const section = config.split(`\n[functions.${name}]\n`);
    expect(section).toHaveLength(2);
    expect(section[1].split("\n[")[0]).toMatch(/^verify_jwt = false$/m);
  });
});
