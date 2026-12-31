// @vitest-environment node
/**
 * @fileoverview Testes da consulta de simulações do cliente: resumo, "Ver detalhes" e regime/índice da FlowCredi
 * @path src/test/consulta-simulacoes.test.ts
 *
 * - `sbx-simulation-query`: resumo só com as quantidades; uma página por vez, da primeira seção com simulação, com os lotes
 *   conferidos só ao abrir; parâmetros fora do formato não chegam ao banco; detalhe só com o que foi gravado e pode aparecer; a
 *   simulação de outro cliente e o id inválido respondem 404; nada é gravado nem chama o parceiro no detalhe.
 * - `flowcredi-rate`: catálogo da FlowCredi, pré e pós-fixado, índice, e a mesma regra na tela.
 * - `simulateConditions`: grava regime e índice em cada condição; catálogo fora do ar não derruba a simulação.
 * Banco e serviços externos simulados.
 *
 * Histórico:
 * - 31/12/2026: a falha de consulta à sbX é registrada: banco simulado no teste (v216).
 * - 30/12/2026: e-mail com o CET em coluna própria, também em Home Equity (v204).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 27/12/2026: `offers_refreshed` falso quando nenhum lote pedido volta.
 * - 27/12/2026: páginas (seções, aba, página e `refresh`) e resumo só com as quantidades.
 * - 27/12/2026: CET da FlowCredi (gravação, tela e e-mail) e resposta inteira do parceiro.
 * - 27/12/2026: criação.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPosFixado as telaPos, rateIndexSuffix as telaIndice, rateLabel, costOf, type FlowCondition } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";

/** Resposta do handler antes do wrapper. */
type HandlerResult = { status: number; data: Record<string, unknown> };
/** Função que atende a requisição, como o `withSecurity` a recebe. */
type Handler = (req: Request, ctx?: unknown) => Promise<HandlerResult>;

const h = vi.hoisted(() => ({
  handler: null as unknown,
  queries: [] as { text: string; values: unknown[] }[],
  answers: [] as unknown[][],
  refresh: vi.fn(),
}));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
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

describe("sbx-simulation-query: quantidades e páginas", () => {
  const counts = [{ product_id: 1, tab: "published", total: 30, current: 30 }, { product_id: 5, tab: "closed", total: 2, current: 0 }];
  /** Resposta da RPC, com as quantidades, dois lotes a conferir e uma página. */
  const answer = (extra: Record<string, unknown> = {}) => [{
    r: { ok: true, counts, pending_offers: ["55", "66"], tab: "published", page: 1, page_size: 24, total: 30, partnership: null, simulations: [{ id: ID }], partner_redirects: [], ...extra },
  }];
  /** Parâmetros de cada leitura da RPC: cliente, produtos, aba, página e tamanho. */
  const reads = () => h.queries.map((q) => q.values);

  it("o resumo leva só as quantidades, sem simulação nem lote, e não consulta a Superbid", async () => {
    h.answers.push(answer());
    const res = await call("mode=light");
    expect(res.data).toEqual({ success: true, mode: "light", counts });
    expect(reads()).toEqual([["cliente-1", null, null, 1, 24]]);
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("ao abrir: confere os lotes e devolve a primeira seção em que o cliente tem algo", async () => {
    h.answers.push(answer(), answer());
    h.refresh.mockResolvedValueOnce([{ offer_id: "55", offer_available: true, offer_value: 1 }]);
    const res = await call("mode=full&sections=8;2,3,4,5;1&page=1");
    expect(h.refresh.mock.calls[0].slice(1)).toEqual(["https://teste", ["55", "66"], expect.any(Function)]); // a função registra a falha da sbX
    expect(reads()).toEqual([["cliente-1", null, null, 1, 24], ["cliente-1", "{2,3,4,5}", null, 1, 24]]);
    expect(res.data).toMatchObject({ offers_refreshed: true, products: [2, 3, 4, 5], page: 1, page_size: 24, total: 30, simulations: [{ id: ID }] });
    expect(res.data).not.toHaveProperty("pending_offers");
  });

  it("ao trocar de página ou aba: uma leitura só, sem conferir os lotes", async () => {
    h.answers.push(answer({ page: 2 }));
    const res = await call("mode=full&sections=1&tab=published&page=2&refresh=0");
    expect(reads()).toEqual([["cliente-1", "{1}", "published", 2, 24]]);
    expect(h.refresh).not.toHaveBeenCalled();
    expect(res.data).toMatchObject({ offers_refreshed: null, page: 2 });
  });

  it("Superbid fora do ar: avisa e mostra o que está no banco; sem lote a conferir, nem chama", async () => {
    h.answers.push(answer(), answer());
    h.refresh.mockResolvedValueOnce(null);
    const failed = await call("mode=full&sections=1");
    expect(failed.data).toMatchObject({ offers_refreshed: false, simulations: [{ id: ID }] });
    h.answers.push(answer({ pending_offers: [] }), answer());
    expect((await call("mode=full&sections=1")).data.offers_refreshed).toBe(true);
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("Superbid respondeu sem nenhum dos lotes pedidos: não diz que atualizou", async () => {
    h.answers.push(answer(), answer());
    h.refresh.mockResolvedValueOnce([]);
    expect((await call("mode=full&sections=1")).data).toMatchObject({ offers_refreshed: false, simulations: [{ id: ID }] });
  });

  it("seções fora do formato: 400 sem ler o banco; aba e página inválidas viram a primeira", async () => {
    for (const bad of ["", "1;", "a", "1,2;x", "1)%20or%201=1", "12345", "1;".repeat(80) + "1"]) {
      expect(await call(`mode=full&sections=${bad}`)).toEqual({ status: 400, data: { success: false, code: "invalid_sections" } });
    }
    expect(h.queries).toHaveLength(0);
    for (const page of ["0", "-1", "1.5", "x", "99999"]) {
      h.answers.push(answer());
      await call(`mode=full&sections=1&refresh=0&tab=outra&page=${page}`);
    }
    expect(reads().every((v) => v[2] === null && v[3] === 1)).toBe(true);
  });

  it("falha do banco: 500 com o código, sem dado", async () => {
    h.answers.push([{ r: { ok: false, error: "database_error" } }]);
    expect(await call("mode=light")).toEqual({ status: 500, data: { success: false, code: "database_error" } });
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
      [{ interestRegime: "PRE", rateIndexer: "NONE", idProduto: "CGI_PRE_SAC" }, false, ""], // como a FlowCredi manda o pré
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
  async function simulate(catalog: unknown, extra: Record<string, unknown> = {}) {
    vi.resetModules();
    const item = {
      tipoCredito: "Financiamento", idProduto: "Balcao", produto: "Taxa Balcão", banco: "Itaú",
      seguradora: { id: "s", nomeProduto: "S", nomeSeguradora: "S" }, primeiraParcela: 2000, ultimaParcela: 1000,
      amortizacao: 1, juros: 1, dfi: 0, mip: 0, tac: 0, rendaMinima: 6000, valorFinanciado: 100000, valorSubsidio: 0,
      valorEntrada: 50000, taxaJurosMensal: 1, taxaJurosAnual: 12, prazo: 120, tabela: "SAC", uf: "SP", regiao: "Sudeste", ...extra,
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
    return { consult: result.consults[0], details: result.consults[0].details, catalogCalls: fetchMock.mock.calls.filter(([url]) => url.includes("/tipos-credito/Financiamento/bancos")).length };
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

  it("grava o CET ao ano fora da coluna mensal e guarda a resposta inteira, sem segredo e sem repetir as parcelas", async () => {
    const { consult, details } = await simulate(CATALOG, { cet: 14.05, cesh: 0.57, campoNovo: "x", token: "segredo", parcelas: [{ parcela: 1 }] });
    expect(details.cet).toBe(14.05);
    expect(consult.cet_rate).toBeNull();
    expect(consult.partner_response).toMatchObject({ banco: "Itaú", cet: 14.05, cesh: 0.57, campoNovo: "x", tipoCredito: "Financiamento" });
    expect(consult.partner_response).not.toHaveProperty("parcelas");
    expect(JSON.stringify(consult.partner_response)).not.toContain("segredo");
  });

  it("sem CET na resposta: fica nulo e a tela mostra a taxa de juros", async () => {
    for (const extra of [{}, { cet: null }, { cet: 0 }, { cet: "x" }]) expect((await simulate(CATALOG, extra)).details.cet).toBeNull();
    expect(costOf(null, 12.95)).toEqual({ label: "Taxa de juros", value: "12,95% a.a." });
  });

  it("imóveis: o CET entra no lugar da taxa, com o índice à parte; crédito continua com a taxa ao mês", () => {
    const condition = { taxaJurosAnual: 12.95, taxaJurosMensal: 1.02, cet: 14.05, interestRegime: "POS", rateIndexer: "TR" } as FlowCondition;
    expect(costOf(14.05, 12.95)).toEqual({ label: "CET", value: "14,05% a.a." });
    expect(rateLabel(condition, "mortgage")).toBe("CET 14,05% a.a. + TR");
    expect(rateLabel(condition, "home_equity")).toBe("1,02% a.m. + TR");
  });

  it("e-mail de imóveis e Home Equity: CET no lugar da taxa; sem CET, a taxa", async () => {
    const path = "../../supabase/functions/financial-gateway/flowcredi-notifications.ts";
    const { generateUserEmailNotificationHtml } = await import(/* @vite-ignore */ path);
    /** Texto do e-mail com a condição informada. */
    const html = async (product: string, extra: Record<string, unknown>) =>
      (generateUserEmailNotificationHtml(product, [(await simulate(null, extra)).consult], {}, { valorImovel: 1, valorFinanciado: 1, prazo: 120 }).html as string)
        .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const withCet = await html("mortgage", { cet: 14.05 });
    expect(withCet).toMatch(/ CET 14,05% a\.a\./);
    expect(withCet).not.toContain("12,00%");
    expect(withCet).toContain("não inclui a correção por índice");
    const without = await html("mortgage", {});
    expect(without).toMatch(/ Taxa de juros 12,00% a\.a\./);
    expect(without).not.toContain("CET");
    expect(await html("home_equity", { cet: 14.05 })).toMatch(/ CET 14,05% a\.a\./);
    expect(await html("home_equity", {})).not.toContain("CET");
  });
});
