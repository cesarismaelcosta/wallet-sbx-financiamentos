// @vitest-environment node
/**
 * @fileoverview Testes dos avisos novos: e-mail descartado pela fila, lista de ofertas sem login e retorno da Fandi recusado
 * @path src/test/alertas-novos.test.ts
 *
 * Cobre `notification-dispatcher/index.ts`, `public-gateway/index.ts` (`alertOfferSearch`) e
 * `financial-gateway-webhook/fandi-service.ts` (`tratarWebhookFandi`). Banco, envio e rede simulados; nenhum dado real.
 *
 * Histórico:
 * - 31/12/2026: a fila é lida e gravada pela conexão direta; e-mail já reservado por outra rodada e falha ao gravar (v224).
 * - 31/12/2026: retorno da Fandi com assinatura ausente ou falsa avisa a Segurança, no máximo um por hora (v215).
 * - 29/12/2026: o retorno recusado da Fandi não manda e-mail (v201).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 29/12/2026: criação (v190).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Tratador de uma Edge Function. */
type Handler = (req: Request) => Promise<{ status: number; data: Record<string, unknown> }>;
/** O que interessa de um alerta enviado. */
type Alert = { alert: string; visitId?: string; details: { rows: [string, unknown][] } };

/** O que cada teste simula e o que foi enviado ou gravado. */
const state = vi.hoisted(() => ({
  handlers: {} as Record<string, unknown>,
  alert: vi.fn(), queryOffers: vi.fn(), claim: true,
  task: {} as Record<string, unknown>, savedStatus: "processing", updates: [] as Record<string, unknown>[],
  /** A reserva do e-mail deu certo; Error = banco fora. */
  reserved: true as boolean | Error,
}));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({
  createClient: () => ({ from: () => { throw new Error("a fila não é lida pela chave secreta"); } }),
}));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (name: string, handler: unknown) => { state.handlers[name] = handler; return handler; },
}));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  // Fila: devolve a notificação do teste, deixa reservar e guarda o que foi gravado. O resto é o controle de "um aviso por hora"
  sql: async (text: TemplateStringsArray, ...values: unknown[]) => {
    const query = text.join("?").replace(/\s+/g, " ");
    if (!query.includes("notification_outbox")) return [{ ok: state.claim }];
    if (query.includes("WHERE status = 'pending'")) return [state.task];
    if (query.includes("SELECT status")) return [{ status: state.savedStatus }];
    if (query.includes("SET status = 'processing'")) {
      if (state.reserved instanceof Error) throw state.reserved;
      return state.reserved ? [{ id: values[0] }] : [];
    }
    const [status, retry_count, error_message] = values;
    state.updates.push({ status, retry_count, error_message });
    return [];
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: state.alert }));
vi.mock("../../supabase/functions/_shared/alert-request.ts", () => ({
  requestDetails: async () => ({ ids: { visitId: "visita" }, details: { origin: { ip: "192.0.2.1" } } }),
}));
vi.mock("../../supabase/functions/_shared/infrastructure.ts", () => ({
  captureInfrastructure: async () => ({ ip_address: "192.0.2.1" }),
  captureInfrastructureSync: () => ({ ip_address: "192.0.2.1", geoPending: false }),
}));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "chave-de-teste" }));
vi.mock("../../supabase/functions/_shared/internal-signature.ts", () => ({ signInternalCall: async () => ({}) }));
vi.mock("../../supabase/functions/_shared/s2s.ts", () => ({ signSigninParameters: vi.fn() }));
vi.mock("../../supabase/functions/_shared/offer-query.ts", () => ({
  queryOffers: state.queryOffers, readOfferQueryParams: () => ({}),
  offerQueryErrorStatus: (e: { errorCode?: string }) => (e.errorCode === "MISSING_PARAM" ? 400 : 500),
}));
vi.stubGlobal("Deno", { env: { get: () => "https://projeto.invalid" } });

/** Importa a Edge Function e devolve o tratador dela. */
async function load(name: string): Promise<Handler> {
  if (!state.handlers[name]) await import(/* @vite-ignore */ String(`../../supabase/functions/${name}/index.ts`));
  return state.handlers[name] as Handler;
}
/** Alertas disparados. */
const alerts = () => state.alert.mock.calls.map(([, params]) => params as Alert);

beforeEach(() => {
  vi.clearAllMocks();
  state.claim = true;
  state.savedStatus = "processing";
  state.reserved = true;
  state.updates = [];
  state.task = { id: "n1", recipient: "joao.silva@empresa.com", template_slug: "modelo", retry_count: 2, max_retries: 3, visit_id: "visita", status: "pending" };
});

describe("e-mail descartado pela fila", () => {
  /** Roda a fila com o envio respondendo `reply`. */
  async function run(reply: () => Promise<Response>) {
    vi.stubGlobal("fetch", vi.fn(reply));
    await (await load("notification-dispatcher"))(new Request("https://projeto.invalid", { method: "POST" }));
  }

  it("última tentativa barrada: avisa, com o destinatário mascarado", async () => {
    await run(async () => new Response("limite", { status: 429 }));
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatchObject({ alert: "email_dead_letter", visitId: "visita" });
    expect(JSON.stringify(alerts()[0])).not.toContain("joao.silva");
    expect(state.updates.at(-1)).toMatchObject({ status: "dead_letter", retry_count: 3 });
  });

  it("falha de rede na última tentativa: também avisa", async () => {
    await run(async () => { throw new Error("sem rede"); });
    expect(alerts()).toHaveLength(1);
  });

  it("o envio já tinha avisado: não repete", async () => {
    state.savedStatus = "dead_letter";
    await run(async () => new Response("erro", { status: 400 }));
    expect(alerts()).toHaveLength(0);
  });

  it("ainda há tentativa, ou deu certo: não avisa", async () => {
    await run(async () => new Response("ok", { status: 200 }));
    state.task.retry_count = 0;
    await run(async () => new Response("erro", { status: 500 }));
    expect(alerts()).toHaveLength(0);
    expect(state.updates.at(-1)).toMatchObject({ status: "pending", retry_count: 1 });
  });

  it("outra rodada já reservou, ou o banco falhou ao reservar: não envia nem grava", async () => {
    for (const reserved of [false, new Error("banco fora")]) {
      state.reserved = reserved;
      await run(async () => new Response("ok", { status: 200 }));
      expect(fetch).not.toHaveBeenCalled();
    }
    expect(state.updates).toEqual([]);
  });
});

describe("lista de ofertas sem login", () => {
  /** Abre a lista com a busca falhando com este código. */
  async function open(errorCode: string) {
    state.queryOffers.mockRejectedValue(Object.assign(new Error("falhou"), { errorCode }));
    return (await load("public-gateway"))(new Request("https://projeto.invalid/f?action=offers&productId=1&sort=recentes&pageNumber=2"));
  }

  it("falha do servidor: avisa com o código, os filtros e a página, e a resposta não muda", async () => {
    const reply = await open("UPSTREAM_ERROR");
    expect(reply).toMatchObject({ status: 500, data: { code: "UPSTREAM_ERROR", message: "Erro interno ao processar a busca de ofertas." } });
    expect(alerts()[0].alert).toBe("offer_search_error");
    expect(Object.fromEntries(alerts()[0].details.rows)).toMatchObject({ "Código do erro": "UPSTREAM_ERROR", Filtros: "sort: recentes", "Página da lista": "2" });
  });

  it("já avisou na última hora, ou pedido inválido: não avisa", async () => {
    await open("MISSING_PARAM");
    state.claim = false;
    await open("UPSTREAM_ERROR");
    expect(alerts()).toHaveLength(0);
  });
});

describe("retorno da Fandi recusado", () => {
  const SIM = "33333333-3333-4333-8333-333333333333";
  /** Manda um retorno com estes parâmetros de endereço. */
  async function send(params: string[]) {
    const { tratarWebhookFandi } = await import(/* @vite-ignore */ String("../../supabase/functions/financial-gateway-webhook/fandi-service.ts"));
    return tratarWebhookFandi(new Request("https://projeto.invalid", { method: "POST", body: "{}" }), params);
  }

  it.each([
    [[SIM], "Parâmetros de segurança"],
    [[SIM, "u", String(Date.now()), "x"], "Assinatura digital"],
    [[SIM, "u", String(Date.now() - 6 * 60_000), "x"], "Assinatura digital"], // a assinatura é conferida antes do prazo
  ])("assinatura ausente ou falsa: recusa e avisa a Segurança (%#)", async (params, error) => {
    await expect(send(params)).rejects.toThrow(error);
    await vi.waitFor(() => expect(alerts().map((alert) => alert.alert)).toEqual(["webhook_unknown_simulation"]));
  });

  it("já avisou na última hora: recusa sem outro e-mail", async () => {
    state.claim = false;
    await expect(send([SIM])).rejects.toThrow("Parâmetros de segurança");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(alerts()).toHaveLength(0);
  });
});
