// @vitest-environment node
/**
 * @fileoverview Testes da chamada da Superbid para Minhas simulações: com o token, cai logada e grava a visita
 * @path src/test/superbid-abre-simulacoes.test.ts
 *
 * Percorre o caminho inteiro com o código real: POST do site da Superbid na ponte `/gate` (`src/routes/gate.ts`), a
 * Edge Function `financial-gateway-gate`, o `orchestrator` e a gravação da visita (`persist-data.ts`). São simulados só a
 * resposta da Superbid, o banco (guarda o que seria gravado), as assinaturas e a camada de sessão. Pessoa e token fictícios.
 *
 * Histórico:
 * - 31/12/2026: a leitura das contas do IP, para o alerta, não conta como gravação (v223). Os testes não mudam.
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 29/12/2026: chamada com oferta que não existe: código, alerta e tela (v191).
 * - 28/12/2026: criado com a chamada de Minhas simulações pelo `?flow=`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildBannerPath, SIMULATION_CALLS } from "@/lib/sandbox-call-guides";

type Handler = (req: Request, ctx?: unknown) => Promise<unknown>;
type Write = { text: string; values: unknown[] };
const state = vi.hoisted(() => ({ handlers: {} as Record<string, unknown>, writes: [] as { text: string; values: unknown[] }[], alert: vi.fn() }));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn(() => ({})) }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (name: string, handler: unknown) => { state.handlers[name] = handler; return handler; },
}));
vi.mock("../../supabase/functions/_shared/db.ts", () => {
  /** Guarda cada comando com os valores, no lugar do banco. A busca das contas do IP (`recentAccounts`) só lê e fica de fora. */
  const run = (parts: TemplateStringsArray, ...values: unknown[]) => {
    const text = parts.join("?").replace(/\s+/g, " ").trim();
    if (!/^SELECT .*ip_address = \?/.test(text)) state.writes.push({ text, values });
    return Promise.resolve([]);
  };
  return { sql: Object.assign(run, { begin: (work: (t: typeof run) => unknown) => work(run) }) };
});
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: state.alert }));
vi.mock("../../supabase/functions/_shared/infrastructure.ts", () => ({ captureInfrastructure: async () => ({}) }));
vi.mock("../../supabase/functions/_shared/backoffice-access.ts", () => ({ hasBackofficeAccess: async () => false }));
vi.mock("../../supabase/functions/_shared/client-ip.ts", () => ({ getEdgeClientIp: () => "192.0.2.1", signedClientIpHeaders: async () => ({}) }));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "teste", getSupabasePublishableKey: () => "teste" }));
vi.mock("../../supabase/functions/_shared/jwt.ts", () => ({
  generateSessionToken: async (_environment: string, userId: string) => ({ session_token: `sessao-de-${userId}` }),
  generateExchangeToken: vi.fn(),
  hashUserAgent: () => "teste",
}));
vi.mock("../../supabase/functions/_shared/s2s.ts", () => ({
  signS2SEntity: async (entity: object) => `assinado:${JSON.stringify(entity)}`,
  verifyS2SEntity: async (token: string) => JSON.parse(token.replace("assinado:", "")),
  signSigninParameters: async (destination: { target_url: string }) => encodeURIComponent(destination.target_url),
}));
// A ponte: o efeito roda na hora e os skeletons não importam aqui
vi.mock("react", async (original) => ({ ...(await original<object>()), useEffect: (run: () => void) => run() }));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: object) => ({ ...options, useSearch: () => ({}) }) }));
vi.mock("@/features/financial-hub/components/layout/FinancialHubLayout", () => ({ AuthGateSkeleton: () => null }));
vi.mock("@/features/financial-hub/components/layout/PublicPageSkeletons", () => ({ HomeSkeleton: () => null, OffersSkeleton: () => null }));

const APP = "https://servicosfinanceiros.sbxos.com";
const PROJECT = "https://projeto.supabase.co";
const TOKEN = "token-ficticio-da-superbid";
const USER = "900001";

/** Situação da Superbid ao conferir o token: 200 (vale) ou 401 (vencido). */
let superbidStatus = 200;
let tab: Map<string, string>;
let opened: string[];
let calls: { url: string; headers: Headers; body: string }[];

/** Faz o papel da rede: Superbid simulada; as duas Edge Functions são as reais. */
async function network(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  // Sem o .env, o endereço do projeto vem vazio: completa com o de teste
  const url = new URL(String(input instanceof Request ? input.url : input), PROJECT).href;
  const headers = new Headers(init?.headers);
  calls.push({ url, headers, body: String(init?.body ?? "") });
  if (url.endsWith("/account/v2/user/me")) {
    return Response.json(
      { userAccounts: [{ id: USER, type: "F", basicInfo: { fullName: "Pessoa Teste" }, credentials: { login: "login-teste" } }] },
      { status: superbidStatus },
    );
  }
  if (url.includes("/offers")) return Response.json({ offers: [], total: 0 }); // a Superbid não tem a oferta
  if (url.endsWith("/functions/v1/financial-gateway-gate")) {
    headers.set("origin", APP); // o navegador informa a origem sozinho
    return (await (state.handlers["financial-gateway-gate"] as Handler)(new Request(url, { ...init, headers }))) as Response;
  }
  if (url.endsWith("/functions/v1/orchestrator")) {
    // A camada de sessão (testada à parte) entrega ao orquestrador a pessoa do token de sessão
    const user = headers.get("x-session-token")?.replace("sessao-de-", "");
    const context = { auth: { valid: true, user_id: user, environment: "production", payload: {} }, rawBody: String(init?.body) };
    const reply = (await (state.handlers.orchestrator as Handler)(new Request(url, { ...init, headers }), context)) as { status: number; data: object };
    return Response.json(reply.data, { status: reply.status });
  }
  throw new Error(`Chamada inesperada: ${url}`);
}

/** O site posta na ponte, a página da ponte abre na aba e segue sozinha. Devolve a resposta do POST. */
async function superbidCalls(fields: Record<string, string>, origin = "https://www.superbid.net"): Promise<Response> {
  vi.resetModules(); // a ponte roda uma vez por página aberta
  const { Route } = (await import("@/routes/gate")) as unknown as {
    Route: { server: { handlers: { POST: (c: { request: Request }) => Promise<Response> } }; component: () => unknown };
  };
  const request = new Request(`${APP}/gate`, { method: "POST", headers: { origin }, body: new URLSearchParams(fields) });
  const response = await Route.server.handlers.POST({ request });
  if (response.status !== 200) return response;
  const script = (await response.clone().text()).match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
  new Function("sessionStorage", "location", script)(sessionStorage, { replace: () => {} });
  Route.component();
  await vi.waitFor(() => expect(opened).toHaveLength(1));
  return response;
}

/** Campos que o Sandbox ensina a Superbid a mandar para um destino. */
const fieldsOf = (call: (typeof SIMULATION_CALLS)[number]) => ({
  environment: "production",
  auth_token: TOKEN,
  target_url: call.path,
  return_uri: "https://www.superbid.net/minha-conta",
  utm_source: "superbid",
  utm_medium: "banner",
  utm_campaign: call.campaign,
});
/** Gravações numa tabela. */
const writesIn = (table: string): Write[] => state.writes.filter((w) => w.text.startsWith(`INSERT INTO ${table} `));

vi.stubGlobal("Deno", { env: { get: (name: string) => (name === "SUPABASE_URL" ? PROJECT : name === "FRONTEND_URL" ? APP : undefined) } });
const root = "../../supabase/functions/";
await import(/* @vite-ignore */ String(`${root}financial-gateway-gate/index.ts`));
await import(/* @vite-ignore */ String(`${root}orchestrator/index.ts`));

beforeEach(() => {
  superbidStatus = 200;
  state.writes.length = 0;
  tab = new Map();
  opened = [];
  calls = [];
  const storage = { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => void tab.set(k, v), removeItem: (k: string) => void tab.delete(k) };
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { location: { origin: APP, hostname: new URL(APP).hostname, replace: (url: string) => opened.push(url) }, sessionStorage: storage, localStorage: storage });
  vi.stubGlobal("fetch", network);
});
afterEach(() => { vi.clearAllMocks(); });

describe("Superbid chama Minhas simulações com o token", () => {
  it.each(SIMULATION_CALLS)("$label: cai logada, no produto pedido, com a visita gravada", async (call) => {
    await superbidCalls(fieldsOf(call));

    // Logada: a sessão está na aba e o que abriu é a página, não o login
    expect([...tab.values()]).toContain(`sessao-de-${USER}`);
    const page = new URL(opened[0], APP);
    expect(page.pathname).toBe("/produtos/simulacoes");
    expect(page.searchParams.get("flow")).toBe(new URL(call.path, APP).searchParams.get("flow"));

    // Visita gravada: cabeçalho e registro, com a página e as UTMs da chamada
    expect(writesIn("visits")).toHaveLength(1);
    expect(writesIn("visit_updates")).toHaveLength(1);
    const [visit] = writesIn("visits");
    const visitId = page.searchParams.get("visit_id");
    expect(visit.values[0]).toBe(visitId);
    expect(visit.values).toEqual(expect.arrayContaining(["VISIT", "/produtos/simulacoes", "superbid", "banner", "wallet_minhas_simulacoes"]));
    expect(writesIn("visit_updates")[0].values.slice(0, 2)).toEqual([page.searchParams.get("visit_update_id"), visitId]);

    // A pessoa da Superbid é a dona da visita
    expect(writesIn("visit_entities")).toHaveLength(1);
    expect(writesIn("visit_entities")[0].values.slice(0, 2)).toEqual([visitId, USER]);
  });

  it("o token só vai no cabeçalho da chamada: não aparece na URL, no banco nem fica na aba", async () => {
    await superbidCalls(fieldsOf(SIMULATION_CALLS[1]));
    expect(calls.find((c) => c.url.endsWith("financial-gateway-gate"))?.headers.get("x-access-token")).toBe(TOKEN);
    expect(calls.some((c) => c.url.includes(TOKEN) || c.body.includes(TOKEN))).toBe(false);
    expect(opened[0]).not.toContain(TOKEN);
    expect(JSON.stringify(state.writes)).not.toContain(TOKEN);
    expect(JSON.stringify([...tab])).not.toContain(TOKEN);
  });
});

describe("Superbid chama Minhas simulações sem poder entrar direto", () => {
  it("token vencido: vai ao login com a volta para o mesmo produto e as UTMs, sem gravar visita", async () => {
    superbidStatus = 401;
    const call = SIMULATION_CALLS.find((c) => c.label === "Home Equity")!;
    await superbidCalls(fieldsOf(call));
    const page = new URL(opened[0], APP);
    expect(page.pathname).toBe("/accounts/signin");
    const back = new URL(decodeURIComponent(page.searchParams.get("handoff_token")!), APP);
    expect(back.pathname).toBe("/produtos/simulacoes");
    expect(Object.fromEntries(back.searchParams)).toEqual({ flow: "Home Equity", utm_source: "superbid", utm_medium: "banner", utm_campaign: "wallet_minhas_simulacoes" });
    expect(state.writes).toEqual([]);
    expect([...tab.values()].some((v) => v.startsWith("sessao-de-"))).toBe(false);
  });

  it("sem o token: abre a página com o flow e as UTMs; quem pede o login é ela", async () => {
    const call = SIMULATION_CALLS.find((c) => c.label === "Seguros")!;
    const { auth_token: _token, ...fields } = fieldsOf(call);
    await superbidCalls(fields);
    expect(new URL(opened[0], APP).href).toBe(new URL(buildBannerPath(call), APP).href);
    expect(calls).toEqual([]);
  });

  it("de outro site: recusada, sem ler o token e sem entrar", async () => {
    const response = await superbidCalls(fieldsOf(SIMULATION_CALLS[0]), "https://site-de-fora.example");
    expect(response.headers.get("Location")).toContain("GATE_ORIGIN_NOT_ALLOWED");
    expect(calls).toEqual([]);
    expect(tab.size).toBe(0);
  });
});

describe("Superbid chama com uma oferta que não existe", () => {
  /** Campos do botão de simular, com um lote inexistente. */
  const fields = { environment: "production", auth_token: TOKEN, offer_id: "9999", product_id: "2", return_uri: "https://www.superbid.net/oferta/9999" };

  it("a tela recebe OFFER_NOT_FOUND e o alerta vai para Operação, com a pessoa e a oferta", async () => {
    await superbidCalls(fields);
    expect(new URL(opened[0], APP).searchParams.get("code")).toBe("OFFER_NOT_FOUND");
    expect(state.alert).toHaveBeenCalledTimes(1);
    expect(state.alert.mock.calls[0][1]).toMatchObject({
      alert: "gate_offer_error",
      subject: "Erro de Jornada no Gate: OFFER_NOT_FOUND",
      details: { who: { userId: USER, login: "login-teste" }, offer: { id: "9999" } },
    });
    expect(state.writes).toEqual([]);
  });

  it("outro erro do orquestrador continua genérico, no grupo Integração", async () => {
    const real = state.handlers.orchestrator;
    state.handlers.orchestrator = async () => ({ status: 400, data: { code: "UNKNOWN_ERROR", message: "Serviço indisponível no momento." } });
    try { await superbidCalls(fields); } finally { state.handlers.orchestrator = real; }
    expect(new URL(opened[0], APP).searchParams.get("code")).toBe("GENERIC_ERROR");
    expect(state.alert.mock.calls[0][1]).toMatchObject({ alert: "gate_integration_error" });
  });
});
