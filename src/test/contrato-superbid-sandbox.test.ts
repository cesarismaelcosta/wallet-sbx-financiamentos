// @vitest-environment node
/**
 * @fileoverview Contrato com a Superbid: as chamadas que o Sandbox ensina batem com o que a Wallet aceita
 * @path src/test/contrato-superbid-sandbox.test.ts
 *
 * A Superbid copia do Sandbox (backoffice) o código dos botões, banners e chamadas. Este teste monta todos os
 * roteiros de `src/lib/sandbox-call-guides.ts` e confere, contra o código que recebe a chamada, que nenhum campo é
 * perdido: os campos postados na ponte `/gate` estão na lista que `src/routes/gate.ts` lê, os enviados direto à
 * Edge Function `financial-gateway-gate` estão no que ela lê, os endereços são de domínio aceito e as UTMs vão
 * junto. Se alguém mudar um lado sem o outro, o teste quebra antes de a integração quebrar.
 *
 * Histórico:
 * - 28/12/2026: roteiros de Minhas simulações (sem parâmetro e um por produto).
 * - 25/12/2026: o endereço dos códigos tem de ser o da produção, não só um domínio aceito (v122).
 * - 25/12/2026: criado (estratégia de testes, contrato da integração com a Superbid).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/config/routes", () => ({ HOME_ROUTE: "/produtos" }));

type GuideCode = { title: string; code: string; fields?: Record<string, string> };
type Guide = { title: string; sandbox: GuideCode[]; superbid: GuideCode[]; tests: { title: string }[] };
type Ctx = { appOrigin: string; gatewayUrl: string; environment: "staging" | "production"; returnUri: string };
type M = {
  PRODUCTION_ORIGIN: string;
  SBX_BANNERS: { key: string; path: string; campaign: string }[];
  buildBannerPath: (b: { path: string; campaign: string }) => string;
  buildOfferGuide: (k: "form" | "newTab" | "ponte" | "ajax", c: Ctx, o: { flowKey: string; label: string; offerId: string; productId: string }) => Guide;
  SIMULATION_CALLS: { key: string; path: string; campaign: string; label: string }[];
  buildSimulationsGuide: (call: unknown, c: Ctx) => Guide;
  buildBannerGuide: (b: unknown, c: Ctx) => Guide;
  buildJourneyGuide: (k: "form" | "ajax" | "public" | "gateNoToken", c: Ctx, j: { title: string; button: string; campaign: string; productId?: string; targetUrl?: string }) => Guide;
  urlFields: (url: string) => Record<string, string>;
};
/** Carrega os roteiros de chamada do Sandbox. */
const load = async () => (await import(/* @vite-ignore */ "@/lib/sandbox-call-guides")) as unknown as M;

/** Campos que a ponte `/gate` lê, tirados do próprio arquivo (o teste acompanha qualquer mudança nele). */
function gateFields(): string[] {
  const src = readFileSync("src/routes/gate.ts", "utf8");
  const block = src.slice(src.indexOf("const GATE_FIELDS = ["), src.indexOf("] as const;", src.indexOf("const GATE_FIELDS = [")));
  return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
}

/** Campos que a Edge Function `financial-gateway-gate` lê do corpo (tipo `GatePayload`). */
function edgeGateFields(): string[] {
  const src = readFileSync("supabase/functions/financial-gateway-gate/index.ts", "utf8");
  const start = src.indexOf("type GatePayload = {");
  const block = src.slice(start, src.indexOf("};", start));
  return [...block.matchAll(/^\s+([a-z_]+)\?:/gm)].map((m) => m[1]);
}

const ctx: Ctx = {
  appOrigin: "https://servicosfinanceiros.sbxos.com",
  gatewayUrl: "https://projeto.supabase.co/functions/v1/financial-gateway-gate",
  environment: "production",
  returnUri: "https://servicosfinanceiros.sbxos.com/backoffice/sandbox",
};

/** Produtos com oferta (botão "Simular" na página do lote). */
const OFFER_PRODUCTS = [
  { flowKey: "Veiculos", label: "Fin. Veículos (Fandi)", offerId: "123", productId: "2" },
  { flowKey: "Imoveis", label: "Fin. Imobiliário", offerId: "123", productId: "1" },
  { flowKey: "Cartao", label: "Cartão de Crédito", offerId: "123", productId: "8" },
];
/** Jornadas sem oferta: home, Home Equity, Car Equity e Seguros. */
const JOURNEYS = [
  { title: "Serviços Financeiros SBX", button: "Abrir", campaign: "flow_produtos", targetUrl: "/produtos" },
  { title: "Home Equity", button: "Simular", campaign: "flow_homeequity", productId: "6" },
  { title: "Car Equity", button: "Simular", campaign: "flow_carequity", productId: "7" },
  { title: "Seguros de Veículos", button: "Cotar", campaign: "flow_seguroauto", productId: "9" },
];

/** Todos os roteiros que o Sandbox mostra, para todos os produtos. */
async function allGuides(): Promise<Guide[]> {
  const m = await load();
  const guides: Guide[] = [];
  for (const o of OFFER_PRODUCTS) for (const k of ["form", "newTab", "ponte", "ajax"] as const) guides.push(m.buildOfferGuide(k, ctx, o));
  for (const j of JOURNEYS) for (const k of ["form", "ajax", "public", "gateNoToken"] as const) guides.push(m.buildJourneyGuide(k, ctx, j));
  for (const b of m.SBX_BANNERS) guides.push(m.buildBannerGuide(b, ctx));
  for (const c of m.SIMULATION_CALLS) guides.push(m.buildSimulationsGuide(c, ctx));
  return guides;
}
/** Códigos de um roteiro: os do Sandbox e os que a Superbid copia. */
const codesOf = (g: Guide) => [...g.sandbox, ...g.superbid];

describe("contrato: campos enviados x campos lidos", () => {
  it("todo código que posta na ponte /gate só usa campos que a ponte lê", async () => {
    const allowed = gateFields();
    expect(allowed).toContain("auth_token");
    for (const g of await allGuides()) {
      for (const c of codesOf(g).filter((c) => c.fields && /\/gate\b/.test(c.code) && !c.code.includes("financial-gateway-gate"))) {
        const extra = Object.keys(c.fields!).filter((f) => !allowed.includes(f));
        expect(extra, `${g.title} › ${c.title}`).toEqual([]);
      }
    }
  });

  it("todo código que chama a Edge Function financial-gateway-gate só usa campos que ela lê", async () => {
    const allowed = [...edgeGateFields(), "x-access-token"];
    expect(allowed).toContain("offer_id");
    for (const g of await allGuides()) {
      for (const c of codesOf(g).filter((c) => c.fields && c.code.includes("financial-gateway-gate"))) {
        const extra = Object.keys(c.fields!).filter((f) => !allowed.includes(f));
        expect(extra, `${g.title} › ${c.title}`).toEqual([]);
      }
    }
  });

  it("botão de oferta: leva lote, produto ou volta, e as três UTMs", async () => {
    const m = await load();
    for (const o of OFFER_PRODUCTS) {
      const g = m.buildOfferGuide("form", ctx, o);
      for (const c of codesOf(g).filter((c) => c.fields?.offer_id)) {
        expect(c.fields, `${o.label} › ${c.title}`).toMatchObject({ offer_id: expect.any(String), return_uri: expect.any(String) });
        expect(Object.keys(c.fields!), `${o.label} › ${c.title}`).toEqual(expect.arrayContaining(["utm_source", "utm_medium", "utm_campaign"]));
      }
    }
  });

  it("ambiente enviado é sempre staging ou production", async () => {
    for (const g of await allGuides()) {
      for (const c of codesOf(g).filter((c) => c.fields?.environment)) {
        expect(["staging", "production"], `${g.title} › ${c.title}`).toContain(c.fields!.environment);
      }
    }
  });

  it("todo roteiro tem pelo menos um teste descrito para a Superbid ou para o Sandbox", async () => {
    for (const g of await allGuides()) expect(g.tests.length, g.title).toBeGreaterThan(0);
  });
});

describe("contrato: endereços e banners", () => {
  it("o endereço de produção dos códigos é o da Wallet em produção (sbxos.com)", async () => {
    const { PRODUCTION_ORIGIN } = await load();
    vi.stubGlobal("Deno", { env: { get: () => undefined } });
    const { isAllowedUrl, isProductionHost } = (await import(/* @vite-ignore */ String("../../supabase/functions/_shared/allowed-domains.ts"))) as unknown as { isAllowedUrl: (u: URL, p: boolean) => boolean; isProductionHost: (h: string) => boolean };
    expect(isAllowedUrl(new URL(PRODUCTION_ORIGIN), true)).toBe(true);
    expect(isProductionHost(new URL(PRODUCTION_ORIGIN).hostname)).toBe(true);
    vi.unstubAllGlobals();
  });

  it("banners: caminho interno da home, com utm_source=superbid, utm_medium=banner e a campanha de cada um", async () => {
    const { SBX_BANNERS, buildBannerPath, urlFields } = await load();
    expect(SBX_BANNERS.length).toBeGreaterThan(0);
    for (const b of SBX_BANNERS) {
      const path = buildBannerPath(b);
      expect(path.startsWith("/produtos"), b.key).toBe(true);
      expect(urlFields(path), b.key).toMatchObject({ utm_source: "superbid", utm_medium: "banner", utm_campaign: b.campaign });
    }
  });

  it("Minhas simulações: a chamada sem parâmetro e uma por produto, com o flow que a tela entende", async () => {
    const { SIMULATION_CALLS, buildBannerPath, buildSimulationsGuide, urlFields } = await load();
    const { productsOfFlow } = await import("@/features/financial-hub/simulations/simulation-rules");
    expect(SIMULATION_CALLS.map((c) => c.label)).toEqual(["Sem parâmetro", "Cartão", "Veículos", "Imóveis", "Empréstimos", "Home Equity", "Car Equity", "Seguros"]);
    expect(SIMULATION_CALLS[0].path).toBe("/produtos/simulacoes");
    for (const call of SIMULATION_CALLS) {
      const { flow, ...utm } = urlFields(buildBannerPath(call));
      expect(utm, call.label).toEqual({ utm_source: "superbid", utm_medium: "banner", utm_campaign: "wallet_minhas_simulacoes" });
      if (call !== SIMULATION_CALLS[0]) expect(productsOfFlow(flow).length, call.label).toBeGreaterThan(0);
      expect(buildSimulationsGuide(call, ctx).superbid[0].fields).toMatchObject({ target_url: call.path, auth_token: expect.any(String), environment: "production" });
    }
  });

  it("campanhas dos banners não se repetem (o relatório separa por campanha)", async () => {
    const { SBX_BANNERS } = await load();
    const campaigns = SBX_BANNERS.map((b) => b.campaign);
    expect(new Set(campaigns).size).toBe(campaigns.length);
  });
});
