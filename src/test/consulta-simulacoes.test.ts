// @vitest-environment node
/**
 * @fileoverview Testes da consulta de simulações do cliente: resumo, "Ver detalhes" e regime/índice da FlowCredi
 * @path src/test/consulta-simulacoes.test.ts
 *
 * - `sbx-simulation-query`: resumo sem valores nem contatos; detalhe só com o que foi gravado e pode aparecer; a
 *   simulação de outro cliente e o id inválido respondem 404; nada é gravado nem chama o parceiro no detalhe.
 * - `flowcredi-rate`: catálogo da FlowCredi, pré e pós-fixado, índice, e a mesma regra na tela.
 * - `simulateConditions`: grava regime e índice em cada condição; catálogo fora do ar não derruba a simulação.
 * Banco e serviços externos simulados.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPosFixado as telaPos, rateIndexSuffix as telaIndice, rateLabel, type FlowCondition } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";

/** Resposta do handler antes do wrapper. */
type HandlerResult = { status: number; data: Record<string, unknown> };
type Handler = (req: Request, ctx?: unknown) => Promise<HandlerResult>;

const h = vi.hoisted(() => ({
  handler: null as unknown,
  queries: [] as { text: string; values: unknown[] }[],
  answers: [] as unknown[][],
  refresh: vi.fn(),
}));

vi.mock("https://deno.land/std@0.168.0/http/server.ts", () => ({ serve: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (_name: string, fn: unknown) => {
    h.handler = fn;
    return fn;
  },
}));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => {
    h.queries.push({ text: strings.join("?"), values });
    return Promise.resolve(h.answers.shift() ?? []);
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/offer-query.ts", () => ({ OFFER_BASE_URLS: { staging: "https://teste", production: "https://prod" } }));
vi.mock("../../supabase/functions/_shared/offer-status.ts", () => ({ refreshOfferStatuses: h.refresh }));

const ID = "11111111-2222-4333-8444-555555555555";
const CTX = { auth: { user_id: "cliente-1", environment: "staging" } };

/** Chama a função com a query string e a sessão informadas. */
async function call(query: string, ctx: unknown = CTX): Promise<HandlerResult> {
  const path = "../../supabase/functions/sbx-simulation-query/index.ts";
  await import(/* @vite-ignore */ path);
  return (h.handler as Handler)(new Request(`https://funcao.test/?${query}`), ctx);
}

/** Linha de simulation_consults de teste. */
const row = (idProduto: string, extra: Record<string, unknown> = {}, details: Record<string, unknown> = {}) => ({
  status_id: 9, is_selected: false, requested_value: "500000", financed_amount: "400000", installments: 360,
  installment_value: "4000.55", last_installment_value: "1200", installment_schedule: null,
  details: { banco: "Caixa", idProduto, ...details }, ...extra,
});

beforeEach(() => {
  h.queries.length = 0;
  h.answers.length = 0;
  h.refresh.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("sbx-simulation-query: Ver detalhes", () => {
  it("devolve as condições gravadas, com números, sem a condição escondida", async () => {
    h.answers.push([{ id: ID }], [
      row("Balcao", { is_selected: true, installment_schedule: [{ parcela: 1 }] }),
      row("Escondida", {}, { visivel: false }),
      row("Sem", { details: null }),
    ]);
    const res = await call(`mode=detail&simulation_id=${ID}`);
    expect(res.status).toBe(200);
    const consults = res.data.consults as Record<string, unknown>[];
    expect(consults).toHaveLength(1);
    expect(consults[0]).toMatchObject({ is_selected: true, installment_value: 4000.55, financed_amount: 400000, installment_schedule: [{ parcela: 1 }] });
  });

  it("confere o dono pelo usuário da sessão e só lê (não grava nem consulta a Superbid)", async () => {
    h.answers.push([{ id: ID }], []);
    await call(`mode=detail&simulation_id=${ID}&entity_id=outro`);
    expect(h.queries[0].values).toEqual([ID, "cliente-1"]);
    expect(h.queries.every((q) => /^\s*select/i.test(q.text) && !/insert|update|delete/i.test(q.text))).toBe(true);
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("simulação de outro cliente, inexistente ou id inválido: 404 igual, sem ler as condições", async () => {
    h.answers.push([]);
    const other = await call(`mode=detail&simulation_id=${ID}`);
    expect(h.queries).toHaveLength(1);
    const invalid = await call("mode=detail&simulation_id=1%27%20or%201=1");
    expect(h.queries).toHaveLength(1);
    expect(other).toEqual({ status: 404, data: { success: false, code: "not_found" } });
    expect(invalid).toEqual(other);
  });

  it("sem usuário na sessão não lê o banco", async () => {
    expect((await call("mode=full", { auth: null })).status).toBe(401);
    expect(h.queries).toHaveLength(0);
  });
});

describe("sbx-simulation-query: resumo e lista", () => {
  const simulation = {
    id: ID, created_at: "2026-12-20T00:00:00Z", product_id: 1, financed_amount: 400000, whatsapp: "contato",
    banks: [{ bank: "Caixa" }], offer: { offer_id: "55", offer_available: true, photos: [{ link: "foto" }] },
    rules: { simulation_validity_days: 30, outra: 1 },
  };

  it("o resumo leva só o que serve para contar e não consulta a Superbid", async () => {
    h.answers.push([{ r: { ok: true, simulations: [simulation], partner_redirects: [] } }]);
    const res = await call("mode=light");
    expect(res.data.simulations).toEqual([{
      id: ID, created_at: "2026-12-20T00:00:00Z", product_id: 1, offer: { offer_available: true },
      rules: { simulation_validity_days: 30, payment_factors_valid_from: null },
    }]);
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("a lista confere só os lotes que ainda podem mudar e lê de novo; na falha, mostra o que está no banco", async () => {
    const closed = { ...simulation, offer: { offer_id: "66", offer_available: false } };
    const answer = [{ r: { ok: true, simulations: [simulation, closed], partner_redirects: [] } }];
    h.answers.push(answer, answer);
    h.refresh.mockResolvedValueOnce([]);
    expect((await call("mode=full")).data.offers_refreshed).toBe(true);
    expect(h.refresh.mock.calls[0].slice(1)).toEqual(["https://teste", ["55"]]);
    h.answers.push(answer);
    h.refresh.mockResolvedValueOnce(null);
    const failed = await call("mode=full");
    expect(failed.data.offers_refreshed).toBe(false);
    expect(failed.data.simulations).toHaveLength(2);
  });
});

/** Catálogo como na documentação da FlowCredi (GET /tipos-credito/{tipo}/bancos). */
const CATALOG = [
  { banco: "Itaú", produtos: [{ id_produto: "Balcao", interestRegime: "POS", rateIndexer: "TR" }] },
  { banco: "Flow", produtos: [{ id_produto: "CGI_PRE_SAC", interestRegime: "PRE", rateIndexer: null }] },
];

describe("FlowCredi: regime e índice da taxa", () => {
  /** Regras do servidor (e-mail e gravação). */
  const server = () => {
    const path = "../../supabase/functions/financial-gateway/flowcredi-rate.ts";
    return import(/* @vite-ignore */ path);
  };

  it("acha o produto pelo banco (sem acento) e pelo id; formato inesperado vira catálogo vazio", async () => {
    const { parseRateCatalog, rateKey } = await server();
    const map = parseRateCatalog(CATALOG);
    expect(map.get(rateKey("ITAU", "Balcao"))).toEqual({ interestRegime: "POS", rateIndexer: "TR" });
    expect(map.get(rateKey("Itaú", "Outro"))).toBeUndefined();
    for (const bad of [null, {}, "x", [{ banco: "A" }], [null]]) expect(parseRateCatalog(bad).size).toBe(0);
  });

  it("tela e e-mail mostram o mesmo índice, e só quando é pós-fixado", async () => {
    const { isPosFixado, rateIndexSuffix } = await server();
    const cases: [Record<string, string | null>, boolean, string][] = [
      [{ interestRegime: "POS", rateIndexer: "TR", produto: "Taxa Balcão" }, true, " + TR"],
      [{ interestRegime: "POS_FIXADO", rateIndexer: "POUPANCA" }, true, " + poupança"],
      [{ interestRegime: "PRE", rateIndexer: null, produto: "CGI Pós indexado IPCA" }, false, ""],
      [{ interestRegime: "POS", rateIndexer: null, produto: "Prime" }, true, ""],
      [{ interestRegime: null, rateIndexer: null, idProduto: "CGI_POS_IPCA_SAC" }, true, " + IPCA"], // simulação antiga
      [{ produto: "Taxa Balcão", idProduto: "Balcao" }, false, ""], // imóvel antigo: sem informação, sem índice
    ];
    for (const [fields, pos, suffix] of cases) {
      expect([isPosFixado(fields), rateIndexSuffix(fields)]).toEqual([pos, suffix]);
      expect([telaPos(fields), telaIndice(fields)]).toEqual([pos, suffix]);
    }
  });

  it("taxa de imóveis ao ano e de crédito ao mês, com o índice", () => {
    const condition = { taxaJurosAnual: 11.17, taxaJurosMensal: 0.89, interestRegime: "POS", rateIndexer: "TR" } as FlowCondition;
    expect(rateLabel(condition, "mortgage")).toBe("11,17% a.a. + TR");
    expect(rateLabel(condition, "home_equity")).toBe("0,89% a.m. + TR");
  });

  /** Simula com a FlowCredi respondendo uma condição e o catálogo informado (`null` = catálogo fora do ar). */
  async function simulate(catalog: unknown) {
    vi.resetModules();
    const item = {
      tipoCredito: "Financiamento", idProduto: "Balcao", produto: "Taxa Balcão", banco: "Itaú",
      seguradora: { id: "s", nomeProduto: "S", nomeSeguradora: "S" }, primeiraParcela: 2000, ultimaParcela: 1000,
      amortizacao: 1, juros: 1, dfi: 0, mip: 0, tac: 0, rendaMinima: 6000, valorFinanciado: 100000, valorSubsidio: 0,
      valorEntrada: 50000, taxaJurosMensal: 1, taxaJurosAnual: 12, prazo: 120, tabela: "SAC", uf: "SP", regiao: "Sudeste",
    };
    const fetchMock = vi.fn(async (url: string) => {
      if (!url.includes("/tipos-credito/")) return new Response(JSON.stringify([item]), { status: 200 });
      return catalog === null ? new Response("erro", { status: 500 }) : new Response(JSON.stringify(catalog), { status: 200 });
    });
    vi.stubGlobal("Deno", { env: { get: () => "test-only-token" } });
    vi.stubGlobal("fetch", fetchMock);
    const path = "../../supabase/functions/financial-gateway/flowcredi-service.ts";
    const { simulateConditions } = await import(/* @vite-ignore */ path);
    const request = { valorImovel: 150000, valorFinanciado: 100000, prazo: 120, dataNascimento: "1990-01-01", tipoCredito: "Financiamento", env: "staging" };
    const result = await simulateConditions(request);
    await simulateConditions(request);
    return { details: result.consults[0].details, catalogCalls: fetchMock.mock.calls.filter(([url]) => url.includes("/tipos-credito/Financiamento/bancos")).length };
  }

  it("grava regime e índice na condição e pede o catálogo uma vez só", async () => {
    const { details, catalogCalls } = await simulate(CATALOG);
    expect(details).toMatchObject({ interestRegime: "POS", rateIndexer: "TR" });
    expect(catalogCalls).toBe(1);
  });

  it("catálogo fora do ar: a simulação segue, sem regime e índice", async () => {
    const { details } = await simulate(null);
    expect(details).toMatchObject({ banco: "Itaú", interestRegime: null, rateIndexer: null });
  });
});
