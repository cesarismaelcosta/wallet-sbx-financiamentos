// @vitest-environment node
/**
 * @fileoverview Testes dos botões da home por perfil: PF ou PJ, lido da última visita da própria pessoa
 * @path src/test/home-perfil-pf-pj.test.ts
 *
 * Cobre `supabase/functions/orchestrator-configs/index.ts` (`?mode=home`) com o cálculo real dos botões
 * (`_shared/home-products.ts`) e a busca real do cadastro (`_shared/own-entity.ts`). Banco simulado, sem rede.
 *
 * Histórico:
 * - 31/12/2026: criação (v221).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { status: number; data: { data: { products: { key: string }[] } } };
type Handler = (req: Request, ctx: { auth: { user_id: string; login: string; environment: string } }) => Promise<Reply>;
const h = vi.hoisted(() => ({
  handler: undefined as unknown,
  /** Cadastro da última visita: linhas do banco, ou Error = banco fora. */
  person: [] as unknown[] | Error,
  values: [] as unknown[][],
  tables: [] as string[],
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
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabaseSecretKey: () => "sb_secret_teste" }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: async (_text: TemplateStringsArray, ...values: unknown[]) => {
    h.values.push(values);
    if (h.person instanceof Error) throw h.person;
    return h.person;
  },
}));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({
  createClient: () => ({
    from: (table: string) => {
      h.tables.push(table);
      return { select: () => ({ not: async () => ({ data: ROUTES, error: null }) }) };
    },
  }),
}));

/** Botões que a home recebe para a pessoa logada. */
const home = async (login = "login-teste") => {
  const reply = await (h.handler as Handler)(new Request("https://x/functions/v1/orchestrator-configs?mode=home"), {
    auth: { user_id: "900001", login, environment: "staging" },
  });
  expect(reply.status).toBe(200);
  return reply.data.data.products.map((p) => p.key);
};

describe("home: botões do perfil da pessoa", () => {
  beforeEach(async () => {
    vi.stubGlobal("Deno", { env: { get: () => "https://x" } });
    h.values.length = 0;
    h.tables.length = 0;
    h.logError.mockClear();
    if (!h.handler) await import(/* @vite-ignore */ String("../../supabase/functions/orchestrator-configs/index.ts"));
  });

  it("PF vê os de PF e PJ vê os de PJ, procurando pelo código e pelo login do token", async () => {
    h.person = [{ entity_id: "900001", entity_type: "F", entity_details: {} }];
    expect(await home()).toEqual(["soPF", "ambos"]);
    h.person = [{ entity_id: "900001", entity_type: "J", entity_details: {} }];
    expect(await home()).toEqual(["soPJ", "ambos"]);
    expect(h.values).toEqual([["900001", "login-teste"], ["900001", "login-teste"]]);
    expect(new Set(h.tables)).toEqual(new Set(["orchestrator_configs"]));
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
});
