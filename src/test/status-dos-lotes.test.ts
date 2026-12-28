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
  fetchOffersByIdsRaw: (baseUrl: string, ids: string[], init: RequestInit) => Promise<unknown[]>;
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
