// @vitest-environment node
/**
 * @fileoverview Testes da origem aceita na ponte /gate (quem pode postar o login para a Wallet)
 * @path src/test/gate-origin.test.ts
 *
 * Lê `isAllowedOrigin` direto de `src/routes/gate.ts` (sem carregar a rota inteira) e confere: aceita o próprio site
 * e a Superbid em https, inclusive subdomínios; recusa outro domínio, domínio parecido, origem vazia e http.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho, comentários e nomes dos testes em português (v121). Os testes não mudam.
 */
import { readFileSync } from "node:fs";
import { transpile } from "typescript";
import { describe, expect, it } from "vitest";

/** Trecho de `gate.ts` com `isAllowedOrigin`, compilado aqui com a lista de domínios da Superbid. */
const source = readFileSync("src/routes/gate.ts", "utf8");
const start = source.indexOf("function isAllowedOrigin(");
const end = source.indexOf("async function handlePost(", start);
const isAllowedOrigin = new Function(
  "PARTNER_ORIGIN_DOMAINS",
  `${transpile(source.slice(start, end))}; return isAllowedOrigin;`,
)(["superbid.net"]) as (request: Request) => boolean;
/** POST na ponte com o cabeçalho Origin dado (sem Origin quando vazio). */
const request = (origin?: string) => new Request("https://wallet.example/gate", {
  method: "POST",
  headers: origin ? { origin } : {},
});

describe("ponte /gate: origem de quem posta", () => {
  it("aceita o próprio site", () => {
    expect(isAllowedOrigin(request("https://wallet.example"))).toBe(true);
  });
  it("aceita superbid.net em https e os subdomínios", () => {
    expect(isAllowedOrigin(request("https://superbid.net"))).toBe(true);
    expect(isAllowedOrigin(request("https://exchange.superbid.net"))).toBe(true);
  });
  it("recusa outro domínio e domínio parecido", () => {
    expect(isAllowedOrigin(request("https://attacker.example"))).toBe(false);
    expect(isAllowedOrigin(request("https://superbid.net.attacker.example"))).toBe(false);
    expect(isAllowedOrigin(request("https://fakesuperbid.net"))).toBe(false);
  });
  it("recusa origem vazia, null e http", () => {
    expect(isAllowedOrigin(request())).toBe(false);
    expect(isAllowedOrigin(request("null"))).toBe(false);
    expect(isAllowedOrigin(request("http://exchange.superbid.net"))).toBe(false);
  });
});