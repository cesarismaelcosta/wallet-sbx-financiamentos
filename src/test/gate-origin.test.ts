import { readFileSync } from "node:fs";
import { transpile } from "typescript";
import { describe, expect, it } from "vitest";

const source = readFileSync("src/routes/gate.ts", "utf8");
const start = source.indexOf("function isAllowedOrigin(");
const end = source.indexOf("async function handlePost(", start);
const isAllowedOrigin = new Function(
  "PARTNER_ORIGIN_DOMAINS",
  `${transpile(source.slice(start, end))}; return isAllowedOrigin;`,
)(["superbid.net"]) as (request: Request) => boolean;
const request = (origin?: string) => new Request("https://wallet.example/gate", {
  method: "POST",
  headers: origin ? { origin } : {},
});

describe("partner bridge origin boundary", () => {
  it("accepts the app's own origin", () => {
    expect(isAllowedOrigin(request("https://wallet.example"))).toBe(true);
  });
  it("accepts HTTPS superbid.net and its subdomains", () => {
    expect(isAllowedOrigin(request("https://superbid.net"))).toBe(true);
    expect(isAllowedOrigin(request("https://exchange.superbid.net"))).toBe(true);
  });
  it("rejects unrelated domains and deceptive suffixes", () => {
    expect(isAllowedOrigin(request("https://attacker.example"))).toBe(false);
    expect(isAllowedOrigin(request("https://superbid.net.attacker.example"))).toBe(false);
    expect(isAllowedOrigin(request("https://fakesuperbid.net"))).toBe(false);
  });
  it("rejects missing, null and insecure partner origins", () => {
    expect(isAllowedOrigin(request())).toBe(false);
    expect(isAllowedOrigin(request("null"))).toBe(false);
    expect(isAllowedOrigin(request("http://exchange.superbid.net"))).toBe(false);
  });
});