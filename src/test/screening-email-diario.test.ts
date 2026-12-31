// @vitest-environment node
/**
 * @fileoverview Testes do e-mail diário do Screening: quem recebe, o que recebe e o texto seguro no HTML
 * @path src/test/screening-email-diario.test.ts
 *
 * Cobre `_shared/screening-email.ts` (`queueScreeningDailyEmail`) e, de `src/features/screening/screening-api.ts`,
 * `sendDaysLabel`, `searchIdsLabel`, `offerChannel` e `defaultEmailAlerts`. O banco é simulado: cada consulta
 * (`get_screening_daily_digest`, `get_screening_digest_sections`, fila e marca de envio) devolve o dado do teste.
 *
 * Histórico:
 * - 28/12/2026: assunto e 1ª frase com nenhum, um e vários lotes novos (v174).
 * - 25/12/2026: criado (estratégia de testes, Screening, que não tinha teste).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Outbox = { recipient: string; subject: string; html: string; meta: Record<string, unknown> };
const state = vi.hoisted(() => ({
  digest: {} as Record<string, unknown>,
  sections: { ok: true, searches: [] as unknown[] } as Record<string, unknown>,
  outbox: [] as Outbox[],
  marked: [] as unknown[],
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    if (text.includes("get_screening_daily_digest")) return [{ r: state.digest }];
    if (text.includes("get_screening_digest_sections")) return [{ r: state.sections }];
    if (text.includes("notification_outbox")) {
      state.outbox.push({ recipient: String(values[0]), subject: String(values[1]), html: String(values[2]), meta: values[4] as Record<string, unknown> });
      return [];
    }
    if (text.includes("mark_screening_digest_sent")) {
      state.marked.push(values[0]);
      return [{ r: { ok: true } }];
    }
    return [];
  },
}));

const run = { status: "success", mode: "daily", started_at: "2026-12-25T09:00:00Z", finished_at: "2026-12-25T09:05:00Z", error_message: null, found: 10, changes: 2 };
/** Pessoa cadastrada para receber o e-mail, com os alertas dados; recebe hoje por padrão. */
const person = (id: string, alerts: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id, email: `${id}@superbid.net`, alerts, search_ids: [], send_today: true, since: "2026-12-24T09:00:00Z", ...extra });
/** Lote do resumo, com título que tenta injetar código e foto de servidor de fora; cada teste troca o que quer. */
const card = (over: Record<string, unknown> = {}) => ({
  offer_id: 1, status: "preselected", lot_number: "1", title: "Carro <script>alert(1)</script>", is_shopping: false, offer_type_id: 1,
  modality_id: 1, modality_desc: "Leilão", event_end_date: null, end_date: null, search_name: "Carros", subcategory_name: "Sedan",
  manufacture_year: 2020, model_year: 2020, visits: 5, city: "São Paulo", state: "SP", capital_distance_km: 0, seller_name: "Vendedor",
  event_id: 9, event_description: "Evento", offer_value: 50000, price_formatted: "R$ 50.000", fipe_search: false, fipe_status: null,
  fipe_code: null, fipe_value: null, fipe_percent: null, fipe_min_percent: null, manager_name: null, mileage_km: 1000,
  photo: "https://golpe.com/foto.jpg", exclusion_reasons: [], matched_terms: [], missing: [], ...over,
});
/** Uma busca do Screening com um pré-selecionado novo. */
const search = (over: Record<string, unknown> = {}) => ({
  search_key: "s1", name: "Carros", new_preselected: [card()], new_preselected_total: 1, open_preselected: [], open_preselected_total: 0,
  new_excluded: {}, new_excluded_total: 0, excluded_sample: [], enabled_new: [], enabled_new_total: 0, enabled_error: [],
  enabled_error_total: 0, enabled_all: [], enabled_all_total: 0, ...over,
});

/** Monta e grava o e-mail diário de uma busca de teste. */
const send = async () => {
  const { queueScreeningDailyEmail } = (await import(/* @vite-ignore */ String("../../supabase/functions/_shared/screening-email.ts"))) as unknown as { queueScreeningDailyEmail: (id: string) => Promise<void> };
  await queueScreeningDailyEmail("00000000-0000-0000-0000-000000000001");
};

beforeEach(() => {
  state.outbox = [];
  state.marked = [];
  state.sections = { ok: true, searches: [search()] };
});

describe("queueScreeningDailyEmail: quem recebe", () => {
  it("busca com falha: só quem tem o aviso de falha recebe, e o envio não é marcado", async () => {
    state.digest = { ok: true, run: { ...run, status: "failed", error_message: "timeout" }, recipients: [person("a", { run_failed: {} }), person("b", { new_preselected: { format: "cards", limit: 30 } })] };
    await send();
    expect(state.outbox.map((o) => o.recipient)).toEqual(["a@superbid.net"]);
    expect(state.outbox[0].meta).toMatchObject({ type: "run_failed" });
    expect(state.marked).toHaveLength(0);
  });

  it("com novidade: quem recebe hoje ganha o resumo, e o envio é marcado", async () => {
    state.digest = { ok: true, run, generated_at: "2026-12-25T09:06:00Z", recipients: [person("a", { new_preselected: { format: "cards", limit: 30 } }), person("b", { new_preselected: { format: "cards", limit: 30 } }, { send_today: false })] };
    await send();
    expect(state.outbox).toHaveLength(1);
    expect(state.outbox[0].recipient).toBe("a@superbid.net");
    expect(state.outbox[0].meta).toMatchObject({ type: "digest" });
    expect(state.marked).toEqual([[{ id: "a" }]]);
  });

  it("pessoas com a mesma configuração recebem um e-mail só, com os dois endereços", async () => {
    const alerts = { new_preselected: { format: "cards", limit: 30 } };
    state.digest = { ok: true, run, recipients: [person("a", alerts), person("b", alerts)] };
    await send();
    expect(state.outbox).toHaveLength(1);
    expect(state.outbox[0].recipient).toBe("a@superbid.net;b@superbid.net");
  });

  it("sem novidade: só quem tem 'sem alterações' recebe aviso; ninguém é marcado", async () => {
    state.sections = { ok: true, searches: [search({ new_preselected: [], new_preselected_total: 0 })] };
    state.digest = { ok: true, run, recipients: [person("a", { run_no_changes: {}, new_preselected: { format: "cards", limit: 30 } }), person("b", { new_preselected: { format: "cards", limit: 30 } })] };
    await send();
    expect(state.outbox.map((o) => [o.recipient, o.meta.type])).toEqual([["a@superbid.net", "run_no_changes"]]);
    expect(state.marked).toHaveLength(0);
  });

  it.each([
    [0, "sem novos pré-selecionados", "sem lotes novos pré-selecionados"],
    [1, "1 novo pré-selecionado", "1 lote novo pré-selecionado"],
    [5, "5 novos pré-selecionados", "5 lotes novos pré-selecionados"],
  ])("%i lote(s) novo(s), com um pré-selecionado aberto: texto do assunto e da 1ª frase", async (total, subject, intro) => {
    state.sections = { ok: true, searches: [search({ new_preselected: [], new_preselected_total: total, open_preselected: [card()], open_preselected_total: 1 })] };
    state.digest = { ok: true, run, recipients: [person("a", { new_preselected: { format: "cards", limit: 30 } })] };
    await send();
    expect(state.outbox[0].subject).toBe(`Screening 25/12/2026: ${subject}`);
    expect(state.outbox[0].html).toContain(`Resultado da busca diária na Superbid: ${intro} desde o último e-mail.`);
  });

  it("resumo indisponível no banco: não envia e não lança", async () => {
    state.digest = { ok: false, error: "sem dados" };
    await expect(send()).resolves.toBeUndefined();
    expect(state.outbox).toHaveLength(0);
  });
});

describe("queueScreeningDailyEmail: HTML seguro", () => {
  it("título do lote vindo da Superbid não vira código, e foto de outro servidor não entra", async () => {
    state.digest = { ok: true, run, recipients: [person("a", { new_preselected: { format: "cards", limit: 30 } })] };
    await send();
    const html = state.outbox[0].html;
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("golpe.com");
  });

  it("foto do servidor de imagens da Superbid entra no card", async () => {
    state.sections = { ok: true, searches: [search({ new_preselected: [card({ photo: "https://ms.sbwebservices.net/fotos/1.jpg", title: "Carro" })] })] };
    state.digest = { ok: true, run, recipients: [person("a", { new_preselected: { format: "cards", limit: 30 } })] };
    await send();
    expect(state.outbox[0].html).toContain("https://ms.sbwebservices.net/fotos/1.jpg");
  });
});

describe("textos da tela de alertas do Screening", () => {
  /** Carrega os textos da tela de alertas do Screening. */
  const load = async () =>
    (await import(/* @vite-ignore */ "@/features/screening/screening-api")) as unknown as {
      sendDaysLabel: (d: number[]) => string;
      searchIdsLabel: (ids: string[], s: { id: string; name: string }[]) => string;
      offerChannel: (o: Record<string, unknown>) => { ids: number[]; names: string[] } | null;
      defaultEmailAlerts: () => Record<string, Record<string, unknown>>;
    };

  it("dias de envio: todos, seg a sex ou a lista", async () => {
    const { sendDaysLabel } = await load();
    expect(sendDaysLabel([1, 2, 3, 4, 5, 6, 7])).toBe("Todos os dias");
    expect(sendDaysLabel([5, 4, 3, 2, 1])).toBe("Seg a sex");
    expect(sendDaysLabel([1, 3])).toBe("Seg · Qua");
  });

  it("buscas: vazio = todas; ids sem nome = travessão", async () => {
    const { searchIdsLabel } = await load();
    const s = [{ id: "1", name: "Carros" }, { id: "2", name: "Motos" }];
    expect(searchIdsLabel([], s)).toBe("Todas");
    expect(searchIdsLabel(["2", "1"], s)).toBe("Carros · Motos");
    expect(searchIdsLabel(["9"], s)).toBe("—");
  });

  it("canal do lote: só números válidos", async () => {
    const { offerChannel } = await load();
    expect(offerChannel({ offer_data: { channel: { ids: ["1", "x", 3], names: ["Shopping"] } } })).toEqual({ ids: [1, 3], names: ["Shopping"] });
    expect(offerChannel({ offer_data: null })).toBeNull();
  });

  it("cadastro novo: os 8 alertas; avisos sem formato, lotes em cards até 30", async () => {
    const { defaultEmailAlerts } = await load();
    const a = defaultEmailAlerts();
    expect(Object.keys(a)).toHaveLength(8);
    expect(a.run_failed).toEqual({});
    expect(a.new_preselected).toEqual({ format: "cards", limit: 30 });
  });
});
