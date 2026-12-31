// @vitest-environment node
/**
 * @fileoverview Testes da consulta de ofertas (lista de lotes do catálogo e da página pública)
 * @path src/test/consulta-ofertas.test.ts
 *
 * Cobre `_shared/offer-query.ts`: `readOfferQueryParams`, `queryOffers`, `appendOpenOffersScope`,
 * `routesAllowPrivateEvents` e `offerQueryErrorStatus`. A API da Superbid (`fetch`) e o banco são simulados; o
 * teste confere o endereço montado para a Superbid, o limite por página e a marca de "já simulado".
 *
 * Histórico:
 * - 31/12/2026: os lotes já simulados são lidos pela conexão direta, só os da pessoa e do produto; banco fora não derruba a lista (v223).
 * - 25/12/2026: criado (estratégia de testes, consulta de ofertas, que não tinha teste).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Simulações do banco de mentira, erro a devolver e os valores de cada consulta. */
const db = vi.hoisted(() => ({
  simulations: [] as { id: string; entity_id: string; product_id: number; offer_id: string }[],
  error: null as null | Error,
  calls: [] as unknown[][],
}));
// Conexão direta: a pessoa, o produto e os lotes separados por vírgula, nesta ordem
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: async (_parts: string[], ...values: unknown[]) => {
    db.calls.push(values);
    if (db.error) throw db.error;
    const [userId, productId, offers] = values;
    return db.simulations.filter((s) => s.entity_id === userId && s.product_id === productId && String(offers).split(",").includes(s.offer_id));
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));

type Params = { productId: string | null; pageNumber: number; pageSize: number; sort: string; categoryFilter: string | null; propertyCategory?: string | null; state?: string | null; environment: "production" | "staging"; userId?: string | null };
type M = {
  readOfferQueryParams: (s: URLSearchParams, env: "production" | "staging", userId?: string | null) => Params;
  queryOffers: (supabase: never, p: Params) => Promise<{ total: number; offers: { data: { offer: { offer_id: string }; is_simulated: boolean; simulation_id: unknown } }[] }>;
  appendOpenOffersScope: (p: URLSearchParams, filter: string, keyword: string, allowPrivate: boolean) => void;
  routesAllowPrivateEvents: (rows: { rules?: unknown }[] | null) => boolean;
  offerQueryErrorStatus: (e: { errorCode?: string }) => number;
};
/** Carrega a consulta de ofertas das Edge Functions. */
const load = async () => (await import(/* @vite-ignore */ String("../../supabase/functions/_shared/offer-query.ts"))) as unknown as M;

/** Banco de mentira: cada tabela devolve as linhas dadas, em qualquer combinação de filtros. */
function fakeSupabase(tables: Record<string, unknown[] | { error: string }>) {
  /** Consulta de uma tabela: qualquer filtro encadeado devolve as linhas dadas para ela. */
  const from = (table: string) => {
    const t = tables[table] ?? [];
    const result = Array.isArray(t) ? { data: t, error: null } : { data: null, error: { message: t.error } };
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "not", "or"]) chain[m] = () => chain;
    chain.then = (resolve: (r: unknown) => unknown) => resolve(result);
    return chain;
  };
  return { from } as never;
}

/** Parâmetros de uma consulta de carros, página 1; cada teste troca só o que quer testar. */
const params = (over: Partial<Params> = {}): Params => ({ productId: "2", pageNumber: 1, pageSize: 30, sort: "encerramento_proximo", categoryFilter: null, environment: "production", userId: null, ...over });

let fetchMock: ReturnType<typeof vi.fn>;
/** Endereço que foi pedido à Superbid na última chamada. */
const calledUrl = () => new URL(String(fetchMock.mock.calls.at(-1)?.[0]));

beforeEach(() => {
  Object.assign(db, { simulations: [], error: null, calls: [] });
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ offers: [{ id: 101 }, { id: 102 }], total: 2 }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("readOfferQueryParams", () => {
  it("valores padrão e limite de 60 por página", async () => {
    const { readOfferQueryParams } = await load();
    const p = readOfferQueryParams(new URLSearchParams("productId=2&pageSize=500"), "production");
    expect(p).toMatchObject({ productId: "2", pageNumber: 1, pageSize: 60, sort: "encerramento_proximo", categoryFilter: null });
    expect(readOfferQueryParams(new URLSearchParams("pageNumber=abc"), "staging").pageNumber).toBe(1);
  });
});

describe("queryOffers: endereço montado para a Superbid", () => {
  it("carros sem keyword na rota: só lotes abertos da categoria carros, na API de produção", async () => {
    const { queryOffers } = await load();
    await queryOffers(fakeSupabase({}), params());
    const url = calledUrl();
    expect(url.origin).toBe("https://offer-query.superbid.net");
    expect(url.searchParams.get("searchType")).toBe("opened");
    expect(url.searchParams.get("filter")).toBe("product.subCategory.category.description:carros");
    expect(url.searchParams.get("keyword")).toBeNull();
    expect(url.searchParams.get("orderBy")).toBe("endDate:asc");
  });

  it("caminhões: só lotes abertos da categoria caminhões", async () => {
    const { queryOffers } = await load();
    await queryOffers(fakeSupabase({}), params({ productId: "5" }));
    expect(calledUrl().searchParams.get("filter")).toBe("product.subCategory.category.description:caminhoes");
  });

  it("com keyword cadastrada na rota da categoria: busca pela keyword e só lotes abertos (statusId:1)", async () => {
    const { queryOffers } = await load();
    const db = fakeSupabase({ category_types: [{ id: 11 }], orchestrator_configs: [{ offer_query_keyword: " financiamentosuperbidpay ", rules: {} }] });
    await queryOffers(db, params());
    const url = calledUrl();
    expect(url.searchParams.get("keyword")).toBe("financiamentosuperbidpay");
    expect(url.searchParams.get("filter")).toBe("product.subCategory.category.description:carros;statusId:1");
    expect(url.searchParams.get("searchType")).toBeNull();
  });

  it("rota que não aceita evento privado: volta para lotes abertos (searchType=opened)", async () => {
    const { queryOffers } = await load();
    const db = fakeSupabase({ category_types: [{ id: 11 }], orchestrator_configs: [{ offer_query_keyword: "kw", rules: { allow_private_events: false } }] });
    await queryOffers(db, params());
    expect(calledUrl().searchParams.get("searchType")).toBe("opened");
  });

  it("erro ao ler a keyword não derruba a lista: segue sem keyword", async () => {
    const { queryOffers } = await load();
    await queryOffers(fakeSupabase({ category_types: { error: "timeout" } }), params());
    expect(calledUrl().searchParams.get("keyword")).toBeNull();
  });

  it("imóveis: filtra por tipo, categoria e estado escolhidos; staging usa a API de staging", async () => {
    const { queryOffers } = await load();
    await queryOffers(fakeSupabase({}), params({ productId: "1", propertyCategory: "residenciais", state: "sp", environment: "staging" }));
    const url = calledUrl();
    expect(url.origin).toBe("https://offer-query.stage.superbid.net");
    expect(url.searchParams.get("filter")).toBe(
      "product.productType.description:imoveis;product.subCategory.category.description:imoveis-residenciais;product.location.state:São Paulo",
    );
  });

  it("cartão: só lotes que aceitam cartão; ordem pedida e página", async () => {
    const { queryOffers } = await load();
    await queryOffers(fakeSupabase({}), params({ productId: "8", sort: "menor_valor", pageNumber: 3 }));
    const url = calledUrl();
    expect(url.searchParams.get("filter")).toBe("commercialCondition.allowsCreditCard:true");
    expect(url.searchParams.get("orderBy")).toBe("price:asc");
    expect(url.searchParams.get("pageNumber")).toBe("3");
  });

  it("produtos sem catálogo (Home Equity, Car Equity, Seguros) e produto inexistente dão erro 400", async () => {
    const { queryOffers, offerQueryErrorStatus } = await load();
    for (const productId of ["6", "7", "9", "10"]) {
      const err = await queryOffers(fakeSupabase({}), params({ productId })).catch((e) => e);
      expect(err.errorCode).toBe("UNSUPPORTED_CATALOG_PRODUCT");
      expect(offerQueryErrorStatus(err)).toBe(400);
    }
    const semProduto = await queryOffers(fakeSupabase({}), params({ productId: null })).catch((e) => e);
    expect(offerQueryErrorStatus(semProduto)).toBe(400);
    const inexistente = await queryOffers(fakeSupabase({}), params({ productId: "99" })).catch((e) => e);
    expect(inexistente.errorCode).toBe("INVALID_PRODUCT");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("erro da Superbid vira UPSTREAM_ERROR (500)", async () => {
    const { queryOffers, offerQueryErrorStatus } = await load();
    fetchMock.mockResolvedValueOnce(new Response("fora do ar", { status: 503 }));
    const err = await queryOffers(fakeSupabase({}), params()).catch((e) => e);
    expect(err.errorCode).toBe("UPSTREAM_ERROR");
    expect(offerQueryErrorStatus(err)).toBe(500);
  });
});

describe("queryOffers: lote já simulado pelo cliente", () => {
  it("marca is_simulated só nos lotes que o próprio cliente já simulou", async () => {
    const { queryOffers } = await load();
    db.simulations = [
      { id: "sim-antiga", entity_id: "cliente-1", product_id: 2, offer_id: "102" },
      { id: "sim-9", entity_id: "cliente-1", product_id: 2, offer_id: "102" },
      { id: "de-outra-pessoa", entity_id: "cliente-2", product_id: 2, offer_id: "101" },
      { id: "de-outro-produto", entity_id: "cliente-1", product_id: 5, offer_id: "101" },
    ];
    const r = await queryOffers(fakeSupabase({}), params({ userId: "cliente-1" }));
    expect(db.calls).toEqual([["cliente-1", 2, "101,102"]]);
    const byId = Object.fromEntries(r.offers.map((o) => [o.data.offer.offer_id, o.data]));
    expect(byId["101"]).toMatchObject({ is_simulated: false, simulation_id: null });
    expect(byId["102"]).toMatchObject({ is_simulated: true, simulation_id: "sim-9" });
    expect(r.total).toBe(2);
  });

  it("sem login não consulta simulações", async () => {
    const { queryOffers } = await load();
    const r = await queryOffers(fakeSupabase({}), params());
    expect(r.offers.every((o) => o.data.is_simulated === false)).toBe(true);
    expect(db.calls).toEqual([]);
  });

  it("banco fora: a lista vem inteira, só sem a marca", async () => {
    const { queryOffers } = await load();
    db.error = new Error("banco fora");
    const r = await queryOffers(fakeSupabase({}), params({ userId: "cliente-1" }));
    expect(r.offers).toHaveLength(2);
    expect(r.offers.every((o) => o.data.is_simulated === false)).toBe(true);
  });
});

describe("regras auxiliares", () => {
  it("routesAllowPrivateEvents: basta uma rota proibir", async () => {
    const { routesAllowPrivateEvents } = await load();
    expect(routesAllowPrivateEvents([{ rules: {} }, { rules: { allow_private_events: true } }])).toBe(true);
    expect(routesAllowPrivateEvents([{ rules: {} }, { rules: { allow_private_events: false } }])).toBe(false);
    expect(routesAllowPrivateEvents(null)).toBe(true);
  });

  it("appendOpenOffersScope: sem filtro e sem keyword fica só searchType=opened", async () => {
    const { appendOpenOffersScope } = await load();
    const p = new URLSearchParams();
    appendOpenOffersScope(p, "", "", true);
    expect(p.toString()).toBe("searchType=opened");
  });
});
