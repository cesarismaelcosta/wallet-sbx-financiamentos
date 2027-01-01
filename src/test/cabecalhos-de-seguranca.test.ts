// @vitest-environment node
/**
 * @fileoverview Testes da proteção das páginas: quem abre em iframe e o que a página pode carregar
 * @path src/test/cabecalhos-de-seguranca.test.ts
 *
 * Usa o código real de `src/lib/security-headers.ts`, a resposta do POST da ponte (`src/routes/gate.ts`) e a página de
 * erro. No fim, lê os arquivos do site e recusa script sem o código do pedido e evento escrito no HTML.
 *
 * Histórico:
 * - 01/01/2027: pedido do servidor local (npm run dev), que não é o Request do Node, e GET sem corpo.
 * - 31/12/2026: sem o ViaCEP e o IBGE, que o navegador não chama mais (v216).
 * - 30/12/2026: a lista passa a bloquear, no mesmo cabeçalho do iframe (v208).
 * - 30/12/2026: criação (v207).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { contentPolicy, createNonce, CSP_NONCE_HEADER, frameAncestors, requestWithNonce, withSecurityHeaders } from "@/lib/security-headers";
import { renderErrorPage } from "@/lib/error-page";

vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: object) => options }));
vi.mock("@/features/financial-hub/components/layout/FinancialHubLayout", () => ({ AuthGateSkeleton: () => null }));
vi.mock("@/features/financial-hub/components/layout/PublicPageSkeletons", () => ({ HomeSkeleton: () => null, OffersSkeleton: () => null }));

const PRODUCTION = "servicosfinanceiros.sbxos.com";
const STAGING = "wallet-sbx-servicos-financeiros.lovable.app";
const SUPABASE = "https://projeto.supabase.co";
const page = { hostname: PRODUCTION, nonce: "codigo-teste", supabaseUrl: SUPABASE };

/** Endereços de uma regra da política ("img-src" → lista). */
const rule = (policy: string, name: string) =>
  policy.split("; ").find((line) => line.startsWith(`${name} `))?.split(" ").slice(1) ?? [];

/** Página HTML de resposta, com os cabeçalhos pedidos. */
const html = (headers: Record<string, string> = {}, status = 200) =>
  new Response("<html></html>", { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });

describe("quem pode abrir em iframe", () => {
  it("em produção, nenhum outro site", () => {
    expect(frameAncestors(PRODUCTION)).toBe("frame-ancestors 'self'");
  });

  it("fora de produção, só o editor do Lovable", () => {
    expect(frameAncestors(STAGING)).toBe("frame-ancestors 'self' https://lovable.dev https://*.lovable.dev");
  });

  it("domínio parecido com o de produção não é produção, e nenhum deles libera a Superbid", () => {
    expect(frameAncestors("falsosbxos.com")).toContain("lovable.dev");
    for (const host of [PRODUCTION, STAGING]) expect(frameAncestors(host)).not.toContain("superbid");
  });

  it("a ponte, que já proíbe iframe, continua fechada até para o Lovable", () => {
    const response = withSecurityHeaders(html({ "X-Frame-Options": "DENY" }), { ...page, hostname: STAGING });
    expect(response.headers.get("Content-Security-Policy")).toMatch(/; frame-ancestors 'none'$/);
  });
});

describe("o que a página pode carregar", () => {
  const policy = contentPolicy("codigo-teste", `${SUPABASE}/rest/v1`);

  it("script só do site ou com o código do pedido", () => {
    expect(rule(policy, "script-src")).toEqual(["'self'", "'nonce-codigo-teste'"]);
    expect(rule(policy, "object-src")).toEqual(["'none'"]);
    expect(rule(policy, "base-uri")).toEqual(["'self'"]);
  });

  it("imagens, chamadas e formulários nos endereços usados pelo site", () => {
    expect(rule(policy, "img-src")).toEqual(["'self'", "data:", "blob:", SUPABASE, "https://ms.sbwebservices.net"]);
    expect(rule(policy, "connect-src")).toEqual([
      "'self'", SUPABASE, "https://*.flowcredi.com.br",
      "https://api.s4bdigital.net", "https://stgapi.s4bdigital.net",
    ]);
    expect(rule(policy, "form-action")).toEqual(["'self'", SUPABASE]);
  });

  it("nenhum endereço liberado para a internet inteira", () => {
    const sources = policy.split("; ").flatMap((line) => line.split(" ").slice(1));
    for (const open of ["*", "https:", "http:", "'unsafe-eval'"]) expect(sources).not.toContain(open);
  });

  it("sem o endereço do Supabase, a página não quebra", () => {
    expect(rule(contentPolicy("x", ""), "connect-src")[0]).toBe("'self'");
  });
});

describe("cabeçalhos na resposta", () => {
  it("a lista e o iframe valem juntos, sem modo de aviso", () => {
    const { headers } = withSecurityHeaders(html(), page);
    expect(headers.get("Content-Security-Policy")).toBe(`${contentPolicy(page.nonce, SUPABASE)}; frame-ancestors 'self'`);
    expect(headers.has("Content-Security-Policy-Report-Only")).toBe(false);
  });

  it("mantém corpo, status e os outros cabeçalhos", async () => {
    const response = withSecurityHeaders(html({ "Referrer-Policy": "no-referrer" }, 500), page);
    expect(response.status).toBe(500);
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(await response.text()).toBe("<html></html>");
  });

  it("arquivo e redirecionamento passam sem mudança", () => {
    const redirect = new Response(null, { status: 302, headers: { location: "/produtos" } });
    const json = Response.json({ ok: true });
    expect(withSecurityHeaders(redirect, page)).toBe(redirect);
    expect(withSecurityHeaders(json, page)).toBe(json);
  });
});

describe("código dos scripts", () => {
  it("muda a cada página", () => {
    expect(new Set(Array.from({ length: 200 }, createNonce)).size).toBe(200);
    expect(createNonce()).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it("o código mandado pelo navegador é trocado, e o resto do pedido segue igual", async () => {
    const request = new Request(`https://${PRODUCTION}/gate`, {
      method: "POST", body: "flow=home", headers: { [CSP_NONCE_HEADER]: "do-navegador", origin: "https://www.superbid.net" },
    });
    const sent = requestWithNonce(request, "do-servidor");
    expect(sent.headers.get(CSP_NONCE_HEADER)).toBe("do-servidor");
    expect(sent.headers.get("origin")).toBe("https://www.superbid.net");
    expect(sent.method).toBe("POST");
    expect(await sent.text()).toBe("flow=home");
  });

  it("aceita o pedido do servidor local (npm run dev), que não é o Request do Node, e mantém endereço, método e corpo", async () => {
    // Objeto parecido com o do servidor de desenvolvimento (srvx): tem os campos, mas não é um Request nativo
    const native = new Request(`http://localhost:8080/produtos?x=1`, {
      method: "POST", body: "a=1", headers: { [CSP_NONCE_HEADER]: "do-navegador", cookie: "c=1" },
    });
    const local = {
      url: native.url, method: native.method, headers: native.headers, body: native.body, signal: native.signal,
    } as unknown as Request;
    const sent = requestWithNonce(local, "do-servidor");
    expect(sent).toBeInstanceOf(Request);
    expect(sent.url).toBe("http://localhost:8080/produtos?x=1");
    expect(sent.method).toBe("POST");
    expect(sent.headers.get(CSP_NONCE_HEADER)).toBe("do-servidor");
    expect(sent.headers.get("cookie")).toBe("c=1");
    expect(await sent.text()).toBe("a=1");
  });

  it("GET não leva corpo", () => {
    const sent = requestWithNonce(new Request(`https://${PRODUCTION}/produtos`), "do-servidor");
    expect(sent.method).toBe("GET");
    expect(sent.body).toBeNull();
    expect(sent.headers.get(CSP_NONCE_HEADER)).toBe("do-servidor");
  });

  it("a ponte põe o código do pedido no script dela", async () => {
    const { Route } = await import("@/routes/gate");
    const { POST } = (Route as unknown as { server: { handlers: { POST: (c: { request: Request }) => Promise<Response> } } }).server.handlers;
    const request = new Request(`https://${PRODUCTION}/gate`, {
      method: "POST",
      body: new URLSearchParams({ target_url: "/produtos" }),
      headers: { origin: "https://www.superbid.net", [CSP_NONCE_HEADER]: "codigo-teste" },
    });
    expect(await (await POST({ request })).text()).toContain('<script nonce="codigo-teste">');
  });
});

describe("nenhuma página depende do que a CSP bloqueia", () => {
  /** Arquivos .ts e .tsx do site, sem os testes e sem os comentários. */
  const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/^test[\\/]/.test(file))
    .map((file) => ({ file, text: readFileSync(join("src", file), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "") }));

  it("todo script escrito numa página leva o código", () => {
    const loose = sources.flatMap(({ file, text }) => [...text.matchAll(/<script\b[^>]{0,80}/g)].filter(([tag]) => !tag.includes("nonce")).map(([tag]) => `${file}: ${tag}`));
    expect(sources.length).toBeGreaterThan(100);
    expect(loose).toEqual([]);
  });

  it("nenhum evento escrito no HTML, eval ou new Function", () => {
    const found = sources.filter(({ text }) => /\son(click|load|error|submit|change)="|\beval\(|new Function\(/.test(text)).map(({ file }) => file);
    expect(found).toEqual([]);
  });

  it("a página de erro tenta de novo sem script", () => {
    expect(renderErrorPage()).toContain('<a class="btn primary" href="">Tentar novamente</a>');
    expect(renderErrorPage()).not.toMatch(/<script|onclick/);
  });
});
