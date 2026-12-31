// @vitest-environment node
/**
 * @fileoverview Testes da orchestrator-configs: botões da home por perfil (PF ou PJ, lido da última visita da própria pessoa) e regras da rota de um card
 * @path src/test/home-perfil-pf-pj.test.ts
 *
 * Cobre `supabase/functions/orchestrator-configs/index.ts` (`?mode=home` e a consulta por card) com o cálculo real dos botões
 * (`_shared/home-products.ts`) e a busca real do cadastro (`_shared/own-entity.ts`). Banco simulado, sem rede.
 *
 * Histórico:
 * - 31/12/2026: rotas lidas por função do banco, pela conexão direta; consulta da rota de um card (v226).
 * - 31/12/2026: criação (v221).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { status: number; data: { code?: string; data: { products: { key: string }[]; rules: unknown } } };
type Handler = (req: Request, ctx: { auth: { user_id: string; login: string; environment: string } }) => Promise<Reply>;
const h = vi.hoisted(() => ({
  handler: undefined as unknown,
  /** Cadastro da última visita: linhas do banco, ou Error = banco fora. */
  person: [] as unknown[] | Error,
  values: [] as unknown[][],
  /** Rotas que o banco devolve (home ou card), ou Error = banco fora, e as funções do banco chamadas. */
  routes: [] as unknown[] | Error,
  rpcs: [] as { name: string; args: unknown[] }[],
  logError: vi.fn(),
}));

/** Rotas da home: um botão só de PF, um só de PJ e um dos dois. */
const ROUTES = [["soPF", "PF"], ["soPJ", "PJ"], ["ambos", "PF+PJ"]].map(([home_key, entity_type], n) => ({
  home_key, entity_type, home_status: "visible", home_order: n, home_offer_filter: null, offer_query_keyword: null, is_active: true, rules: {},
}));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (_name: string, handler: unknown) => {
    h.handler = handler;
    return handler;
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: h.logError }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: async (text: TemplateStringsArray, ...values: unknown[]) => {
    const name = /public\.(get_\w+_routes)\(/.exec(text.join("?"))?.[1];
    if (name) {
      h.rpcs.push({ name, args: values });
      if (h.routes instanceof Error) throw h.routes;
      return [{ result: h.routes }];
    }
    h.values.push(values);
    if (h.person instanceof Error) throw h.person;
    return h.person;
  },
}));
/** Chama a Edge Function, com sessão, com os parâmetros dados. */
const ask = (query: string, login = "login-teste") =>
  (h.handler as Handler)(new Request(`https://x/functions/v1/orchestrator-configs?${query}`), {
    auth: { user_id: "900001", login, environment: "staging" },
  });
/** Carrega a Edge Function uma vez e limpa o que o teste anterior deixou. */
const start = async () => {
  vi.stubGlobal("Deno", { env: { get: () => "https://x" } });
  h.values.length = 0;
  h.rpcs.length = 0;
  h.logError.mockClear();
  if (!h.handler) await import(/* @vite-ignore */ String("../../supabase/functions/orchestrator-configs/index.ts"));
};

/** Botões que a home recebe para a pessoa logada. */
const home = async (login = "login-teste") => {
  const reply = await ask("mode=home", login);
  expect(reply.status).toBe(200);
  return reply.data.data.products.map((p) => p.key);
};

describe("home: botões do perfil da pessoa", () => {
  beforeEach(async () => {
    await start();
    h.routes = ROUTES;
  });

  it("PF vê os de PF e PJ vê os de PJ, procurando pelo código e pelo login do token", async () => {
    h.person = [{ entity_id: "900001", entity_type: "F", entity_details: {} }];
    expect(await home()).toEqual(["soPF", "ambos"]);
    h.person = [{ entity_id: "900001", entity_type: "J", entity_details: {} }];
    expect(await home()).toEqual(["soPJ", "ambos"]);
    expect(h.values).toEqual([["900001", "login-teste"], ["900001", "login-teste"]]);
    expect(h.rpcs.map((rpc) => rpc.name)).toEqual(["get_home_routes", "get_home_routes"]);
  });

  it("sem visita recente ou sem login no token: os botões dos dois perfis", async () => {
    h.person = [];
    expect(await home()).toEqual(["soPF", "soPJ", "ambos"]);
    expect(await home("")).toEqual(["soPF", "soPJ", "ambos"]);
    expect(h.logError).not.toHaveBeenCalled();
  });

  it("banco fora na busca do cadastro: a home abre com os botões dos dois perfis, e a falha vai para o log", async () => {
    h.person = new Error("detalhe interno do banco");
    expect(await home()).toEqual(["soPF", "soPJ", "ambos"]);
    expect(h.logError).toHaveBeenCalledTimes(1);
  });

  it("banco fora na leitura das rotas: erro 500 sem o texto do banco, que vai só para o log", async () => {
    h.person = [];
    h.routes = new Error("detalhe interno do banco");
    const reply = await ask("mode=home");
    expect(reply.status).toBe(500);
    expect(JSON.stringify(reply)).not.toContain("detalhe interno");
    expect(h.logError).toHaveBeenCalledTimes(1);
  });
});

describe("consulta da rota de um card", () => {
  /** Rota ativa do tipo e id dados; `secret` é um campo que não pode sair na resposta. */
  const route = (config_type: string, lookup_id: number, rules: unknown) => ({ config_type, lookup_id, rules, integration_details: { secret: "interno" } });
  /** Regras devolvidas para os parâmetros dados. */
  const rulesOf = async (query: string) => (await ask(query)).data.data.rules;

  beforeEach(async () => {
    await start();
    h.person = [];
  });

  it("vale a mais específica (evento > vendedor > produto > categoria) e só as regras saem", async () => {
    h.routes = [route("CATEGORY", 13, { a: 1 }), route("PRODUCT", 1, { a: 2 }), route("EVENT", 5, { a: 3 })];
    const reply = await ask("event_id=5&product_id=1&category_id=13&entity_type=PJ");
    expect(reply).toEqual({ status: 200, data: { success: true, data: { rules: { a: 3 } } } });
    expect(h.rpcs).toEqual([{ name: "get_journey_routes", args: [5, null, 1, null, 13, "PJ"] }]);
    h.routes = [route("CATEGORY", 13, null)];
    expect(await rulesOf("product_id=1&category_id=13")).toEqual({});
  });

  it("duas rotas ativas para o mesmo contexto não valem: passa para o próximo", async () => {
    h.routes = [route("PRODUCT", 1, { a: 1 }), route("PRODUCT", 1, { a: 2 }), route("CATEGORY", 13, { a: 3 })];
    expect(await rulesOf("product_id=1&category_id=13")).toEqual({ a: 3 });
  });

  it("id que não é número fica fora da consulta e não atrapalha os outros", async () => {
    h.routes = [route("CATEGORY", 13, { a: 1 })];
    expect(await rulesOf("event_id=abc&seller_id=undefined&product_id=1.5&category_id=13")).toEqual({ a: 1 });
    expect(h.rpcs[0].args).toEqual([null, null, null, null, 13, "PF"]);
    expect((await ask("event_id=abc")).status).toBe(404);
    expect(h.rpcs).toHaveLength(1);
  });

  it("sem rota ou com o banco fora: 404, sem o erro do banco", async () => {
    for (const routes of [[], new Error("detalhe interno do banco")]) {
      h.routes = routes;
      const reply = await ask("product_id=1");
      expect(reply).toMatchObject({ status: 404, data: { code: "CONFIG_NOT_FOUND" } });
      expect(JSON.stringify(reply)).not.toContain("detalhe interno");
    }
  });
});
