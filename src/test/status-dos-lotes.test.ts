// @vitest-environment node
/**
 * @fileoverview Testes da situação dos lotes (offer_available) lida na Superbid
 * @path src/test/status-dos-lotes.test.ts
 *
 * Cobre `supabase/functions/_shared/upstream-offer.ts` (`classifyOfferAvailable`, `upstreamOfferValue`,
 * `fetchOffersByIdsRaw`) e `supabase/functions/_shared/offer-status.ts` (`buildOfferStatusItems`,
 * `refreshOfferStatuses`). Os casos de lote vêm do teste da API de 26/12/2026 (lote em leilão com `available` = false
 * e `giveYourBid` = true; lote vencido com `statusId` 1 e `closed` = false). `fetch` e banco simulados.
 *
 * Histórico:
 * - 01/01/2027: `findUpstreamOffer`: lote de evento público com o leilão terminado e sem venda (Oroch 5141528) é achado;
 *   sem `statusId` 1, não.
 * - 27/12/2026: data de fim no horário de São Paulo, em qualquer fuso do servidor, e limite de tempo da consulta.
 * - 27/12/2026: log dos lotes pedidos e devolvidos.
 * - 27/12/2026: lote que a Superbid não devolve não é gravado pela tela Simulações.
 * - 26/12/2026: criado com a tela Simulações.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
const log = vi.hoisted(() => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => log);

const SHARED = "../../supabase/functions/_shared";
const NOW = new Date("2026-12-26T12:00:00Z");

/** Funções de upstream-offer.ts usadas aqui. */
interface UpstreamModule {
  classifyOfferAvailable: (offer: unknown, now?: Date) => boolean;
  upstreamOfferValue: (offer: unknown) => number | null;
  upstreamDateMs: (value: string) => number;
  fetchOffersByIdsRaw: (baseUrl: string, ids: string[], init: RequestInit) => Promise<unknown[]>;
  findUpstreamOffer: (baseUrl: string, id: string, init: RequestInit) => Promise<unknown>;
}

/** Funções de offer-status.ts usadas aqui. */
interface OfferStatusModule {
  buildOfferStatusItems: (ids: string[], offers: unknown[], now?: Date) => { offer_id: string; offer_available: boolean; offer_value: number | null }[];
  refreshOfferStatuses: (sql: unknown, baseUrl: string, ids: string[]) => Promise<unknown[] | null>;
}

/** Carrega upstream-offer.ts (caminho numa variável: o tsc do app não lê o Deno). */
const loadUpstream = async () => (await import(/* @vite-ignore */ `${SHARED}/upstream-offer.ts`)) as UpstreamModule;
/** Carrega offer-status.ts. */
const loadStatus = async () => (await import(/* @vite-ignore */ `${SHARED}/offer-status.ts`)) as OfferStatusModule;

/** Lote como a Superbid devolve, com os campos de situação. */
function lot(id: number, status: Record<string, boolean>, endDate = "2026-12-30T12:00:00Z", price = 2200) {
  return { id, statusId: 1, price, endDate, offerStatus: { closed: false, removed: false, sold: false, available: false, giveYourBid: false, makeYourProposal: false, ...status } };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("findUpstreamOffer: lote pelo id para simular", () => {
  /** A 1ª busca (só abertos) não acha; a 2ª devolve o lote dado. */
  const stubTwoSearches = (second: unknown) => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({ offers: String(url).includes("searchType=opened") ? [] : second ? [second] : [] }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("evento público, leilão terminado e sem venda (Oroch 5141528): achado, como na lista de ofertas", async () => {
    const { findUpstreamOffer } = await loadUpstream();
    const oroch = { ...lot(5141528, { giveYourBid: false }, "2026-12-30 13:32:30"), auction: { permissionTypeId: 1, allOffersOfThisAuctionIsClosed: true } };
    const fetchMock = stubTwoSearches(oroch);
    expect(await findUpstreamOffer("https://offer-query.superbid.net", "5141528", {})).toEqual(oroch);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sem statusId 1 (fora da lista de ofertas): não achado", async () => {
    const { findUpstreamOffer } = await loadUpstream();
    stubTwoSearches({ ...lot(1, {}), statusId: 3 });
    expect(await findUpstreamOffer("https://offer-query.superbid.net", "1", {})).toBeNull();
  });
});

describe("classifyOfferAvailable: lote aberto para negócio", () => {
  it("lote em leilão (giveYourBid) está aberto, mesmo com available = false", async () => {
    const { classifyOfferAvailable } = await loadUpstream();
    expect(classifyOfferAvailable(lot(5083386, { giveYourBid: true }), NOW)).toBe(true);
  });

  it("venda direta (available) e proposta (makeYourProposal) estão abertas", async () => {
    const { classifyOfferAvailable } = await loadUpstream();
    expect(classifyOfferAvailable(lot(5002452, { available: true }), NOW)).toBe(true);
    expect(classifyOfferAvailable(lot(1, { makeYourProposal: true }), NOW)).toBe(true);
  });

  it("lote com a data de fim vencida não está aberto, mesmo com statusId 1 e closed = false", async () => {
    const { classifyOfferAvailable } = await loadUpstream();
    expect(classifyOfferAvailable(lot(4973280, { giveYourBid: true }, "2026-12-20T00:00:00Z"), NOW)).toBe(false);
  });

  it("vendido, encerrado, removido ou sem nenhum campo de negócio não está aberto", async () => {
    const { classifyOfferAvailable } = await loadUpstream();
    expect(classifyOfferAvailable(lot(1, { giveYourBid: true, sold: true }), NOW)).toBe(false);
    expect(classifyOfferAvailable(lot(1, { giveYourBid: true, closed: true }), NOW)).toBe(false);
    expect(classifyOfferAvailable(lot(1, { giveYourBid: true, removed: true }), NOW)).toBe(false);
    expect(classifyOfferAvailable(lot(4360686, {}), NOW)).toBe(false);
  });

  it("lote que não voltou na consulta não está aberto", async () => {
    const { classifyOfferAvailable } = await loadUpstream();
    expect(classifyOfferAvailable(null, NOW)).toBe(false);
  });
});

describe("data de fim: hora de São Paulo, sem fuso no texto", () => {
  it("lê o texto da Superbid como São Paulo, sem depender do fuso do servidor", async () => {
    const { upstreamDateMs } = await loadUpstream();
    // O mesmo lote consultado na API: 10:59 em São Paulo e 13:59 em UTC
    expect(new Date(upstreamDateMs("2026-12-31 10:59:00")).toISOString()).toBe("2026-12-31T13:59:00.000Z");
    expect(new Date(upstreamDateMs("2026-12-31T10:59:00")).toISOString()).toBe("2026-12-31T13:59:00.000Z");
    expect(new Date(upstreamDateMs("2026-12-31")).toISOString()).toBe("2026-12-31T03:00:00.000Z");
  });

  it("texto que já traz o fuso é respeitado; inválido não vira data", async () => {
    const { upstreamDateMs } = await loadUpstream();
    for (const text of ["2026-12-31T13:59:00Z", "2026-12-31T10:59:00-03:00", "2026-12-31 13:59:00+0000"]) {
      expect(new Date(upstreamDateMs(text)).toISOString()).toBe("2026-12-31T13:59:00.000Z");
    }
    expect(upstreamDateMs("sem data")).toBeNaN();
    expect(upstreamDateMs("")).toBeNaN();
  });

  it("o lote fica aberto até o último minuto e encerra na hora marcada", async () => {
    const { classifyOfferAvailable } = await loadUpstream();
    const item = lot(3121232, { giveYourBid: true }, "2026-12-31 10:59:00");
    const at = (hour: string) => classifyOfferAvailable(item, new Date(`2026-12-31T${hour}:00-03:00`));
    expect([at("07:58"), at("08:00"), at("10:58"), at("10:59"), at("11:00")]).toEqual([true, true, true, false, false]);
  });
});

describe("buildOfferStatusItems: o que vai para o banco", () => {
  it("lote aberto leva o valor; fechado ou ausente vai como false e sem valor", async () => {
    const { buildOfferStatusItems } = await loadStatus();
    const items = buildOfferStatusItems(
      ["5083386", "4973280", "4624266"],
      [lot(5083386, { giveYourBid: true }), lot(4973280, { giveYourBid: true }, "2026-12-20T00:00:00Z")],
      NOW,
    );
    expect(items).toEqual([
      { offer_id: "5083386", offer_available: true, offer_value: 2200 },
      { offer_id: "4973280", offer_available: false, offer_value: null },
      { offer_id: "4624266", offer_available: false, offer_value: null },
    ]);
  });
});

describe("fetchOffersByIdsRaw: vários lotes numa chamada", () => {
  it("manda os ids juntos no filtro id:[...] e em grupos de até 60", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(async () => new Response(JSON.stringify({ offers: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchOffersByIdsRaw } = await loadUpstream();
    const ids = Array.from({ length: 61 }, (_, i) => String(1000 + i));
    await fetchOffersByIdsRaw("https://offer-query.example", ids, {});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(firstUrl.searchParams.get("filter")).toBe(`id:[${ids.slice(0, 60).join(",")}]`);
    expect(firstUrl.searchParams.get("searchType")).toBeNull();
  });

  it("ignora id que não é número", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(async () => new Response(JSON.stringify({ offers: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchOffersByIdsRaw } = await loadUpstream();
    await fetchOffersByIdsRaw("https://offer-query.example", ["123", "abc;drop"], {});
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("filter")).toBe("id:[123]");
  });
});

describe("refreshOfferStatuses: falha da Superbid não grava nada", () => {
  it("devolve null e não chama o banco quando a Superbid responde erro", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    const sql = vi.fn();
    const { refreshOfferStatuses } = await loadStatus();
    expect(await refreshOfferStatuses(sql, "https://offer-query.example", ["123"])).toBeNull();
    expect(sql).not.toHaveBeenCalled();
  });
});

describe("refreshOfferStatuses: mais de 60 lotes e limite de tempo", () => {
  afterEach(() => vi.restoreAllMocks());

  it("150 lotes: três chamadas de até 60, uma depois da outra, com um limite de 5 segundos só", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    let open = 0;
    const sizes: number[] = [];
    const signals: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit) => {
      expect(++open).toBe(1);
      const ids = new URL(input).searchParams.get("filter")!.slice(4, -1).split(",");
      sizes.push(ids.length);
      signals.push(init.signal);
      await Promise.resolve();
      open--;
      return new Response(JSON.stringify({ offers: ids.map((id) => lot(Number(id), { giveYourBid: true }, "2099-01-01 00:00:00")) }), { status: 200 });
    }));
    const { refreshOfferStatuses } = await loadStatus();
    const ids = Array.from({ length: 150 }, (_, i) => String(1000 + i));
    expect(await refreshOfferStatuses(vi.fn(async () => [{ r: { ok: true } }]), "https://offer-query.example", ids)).toHaveLength(150);
    expect(sizes).toEqual([60, 60, 30]);
    expect(limit.mock.calls).toEqual([[5000]]);
    expect(new Set(signals).size).toBe(1);
  });

  it("passou do tempo, na chamada ou no meio da resposta: não grava nada", async () => {
    const { refreshOfferStatuses } = await loadStatus();
    const sql = vi.fn();
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(new DOMException("tempo", "TimeoutError")));
    vi.stubGlobal("fetch", vi.fn(async (_input: string, init: RequestInit) => { throw init.signal?.reason; }));
    expect(await refreshOfferStatuses(sql, "https://offer-query.example", ["1"])).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"offers":[', { status: 200 })));
    expect(await refreshOfferStatuses(sql, "https://offer-query.example", ["1"])).toBeNull();
    expect(sql).not.toHaveBeenCalled();
    expect(log.logError.mock.calls.map((c) => c[0])).toEqual(["offer-status.fetch", "offer-status.fetch"]);
  });
});

describe("refreshOfferStatuses: só grava o que a Superbid devolveu", () => {
  /** Banco simulado: guarda os itens enviados à RPC. */
  const fakeSql = () => vi.fn(async (_parts: TemplateStringsArray, _items: unknown) => [{ r: { ok: true } }]);

  it("lote que não voltou (outro ambiente) fica de fora; o que voltou encerrado vira false", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      offers: [lot(1, { giveYourBid: true }, "2099-01-01T00:00:00Z"), lot(2, { closed: true, giveYourBid: true }, "2099-01-01T00:00:00Z")],
    }), { status: 200 })));
    const sql = fakeSql();
    const { refreshOfferStatuses } = await loadStatus();
    const expected = [
      { offer_id: "1", offer_available: true, offer_value: 2200 },
      { offer_id: "2", offer_available: false, offer_value: null },
    ];
    expect(await refreshOfferStatuses(sql, "https://offer-query.example", ["1", "2", "3"])).toEqual(expected);
    expect(sql.mock.calls[0][1]).toEqual(expected);
    expect(log.debugLog).toHaveBeenCalledWith("[offer-status] 3 pedidos, 2 devolvidos (offer-query.example)");
    expect(log.logError).not.toHaveBeenCalled();
  });

  it("nenhum lote voltou: não chama o banco e registra no log, com o ambiente e sem o número do lote", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ offers: [] }), { status: 200 })));
    const sql = fakeSql();
    const { refreshOfferStatuses } = await loadStatus();
    expect(await refreshOfferStatuses(sql, "https://offer-query.stage.example", ["5083386", "4973280"])).toEqual([]);
    expect(sql).not.toHaveBeenCalled();
    expect(log.logError).toHaveBeenCalledTimes(1);
    const [name, error] = log.logError.mock.calls[0] as [string, Error];
    expect([name, error.message]).toEqual(["offer-status.none_returned", "2 pedidos, 0 devolvidos (offer-query.stage.example)"]);
  });
});
