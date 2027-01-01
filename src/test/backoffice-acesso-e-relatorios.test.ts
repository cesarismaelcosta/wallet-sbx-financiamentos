// @vitest-environment node
/**
 * @fileoverview Testes do backoffice: quem pode administrar usuários, rótulos dos relatórios e nome das logos
 * @path src/test/backoffice-acesso-e-relatorios.test.ts
 *
 * Cobre a barreira de acesso da Edge Function `manage-backoffice-users` (login corporativo + admin ativo), o alerta de
 * usuário do Screening criado ou alterado, as ações de usuários e de pedidos de acesso (só por RPC), as funções de
 * `src/features/reports/report-ui.tsx` usadas nos gráficos (`barLabel`, `monthOptions`, `fromFirstData`) e os nomes
 * de arquivo das logos dos bancos (`src/lib/bank-logo.ts`). Supabase Auth e banco simulados; nenhum usuário real.
 *
 * O login do backoffice muda com o ambiente: Google (OAuth) em DEV, SAML em homologação e produção. O teste lê em
 * `src/integrations/auth/AuthContext.tsx` qual login a tela usa e confere que a Edge Function aceita esse e recusa o
 * outro. Assim o mesmo arquivo serve aos dois repositórios e acusa a função de um ambiente copiada para o outro.
 *
 * Histórico:
 * - 31/12/2026: parceiros e produtos pela RPC `get_partner_product_names`; a Edge Function não lê nenhuma tabela direto (v227).
 * - 31/12/2026: parceiros de cada produto na lista de pedidos pela RPC `get_active_route_partners` (v226).
 * - 31/12/2026: aviso de alerta mantido ao inativar, pela RPC `get_active_alert_recipients` (v224).
 * - 31/12/2026: domínio do e-mail de quem pede acesso conferido pela RPC, e não mais direto na tabela (v221).
 * - 31/12/2026: usuários e pedidos de acesso só por RPC, conferida em cada ação (v220).
 * - 31/12/2026: alerta do usuário do Screening, lido pela RPC e não pela tabela (v219).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: login conforme o ambiente (Google ou SAML) e mais tempo para carregar os gráficos (v122).
 * - 25/12/2026: criado (estratégia de testes, Backoffice e relatórios, que não tinham teste).
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (req: Request) => Promise<{ status: number; data: Record<string, unknown> }>;
const state = vi.hoisted(() => ({
  handler: undefined as Handler | undefined,
  user: null as null | { email: string },
  profile: null as null | { role: string },
  usersListed: false,
  /** Usuários do Screening no banco simulado; `save_screening_user` grava aqui. */
  screening: [] as { id: string; email: string; role: string; is_active: boolean }[],
  /** Tabelas lidas direto e cabeçalho de login de cada RPC. */
  tables: [] as string[],
  rpcs: [] as { name: string; auth: string | undefined }[],
  alert: vi.fn(),
  email: vi.fn(),
  ban: vi.fn(),
  /** RPCs chamadas com o db_edge_worker, com os parâmetros, e a resposta de cada uma (Error = banco fora). */
  worker: [] as { name: string; args: unknown[] }[],
  replies: {} as Record<string, unknown>,
}));

vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (_name: string, handler: Handler) => {
    state.handler = handler;
    return handler;
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: state.alert }));
vi.mock("../../supabase/functions/_shared/backoffice-access-email.ts", () => ({ queueAccessEmail: state.email }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: async (text: TemplateStringsArray, ...args: unknown[]) => {
    const name = /public\.(\w+)\(/.exec(text.join("?"))![1];
    if (name === "is_backoffice_admin") {
      if (state.replies[name] instanceof Error) throw state.replies[name];
      return [{ ok: state.profile?.role === "admin" }];
    }
    // Nomes para a tela e para os e-mails: em várias ações, por isso fora da lista de RPCs conferida
    if (name === "get_partner_product_names") return [{ result: { partners: [{ id: 7, name: "Parceiro 7" }], products: [{ id: 7, name: "Produto 7" }] } }];
    state.worker.push({ name, args });
    if (state.replies[name] instanceof Error) throw state.replies[name];
    return [{ [name === "get_backoffice_access_state" ? "state" : "result"]: state.replies[name] }];
  },
}));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabasePublishableKey: () => "sb_publishable_teste", getSupabaseSecretKey: () => "sb_secret_teste" }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({
  createClient: (_url: string, _key: string, options?: { global?: { headers?: Record<string, string> } }) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "ilike", "limit", "in"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: null, error: null });
    chain.then = (resolve: (r: unknown) => unknown) => resolve({ data: [{ id: 7, name: "Produto 7", email: "x@superbid.net" }], error: null });
    return {
      auth: {
        getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { message: "invalid" } }),
        admin: { listUsers: async () => ({ data: { users: [{ id: "login-1", email: "pessoa@superbid.net" }] }, error: null }), updateUserById: state.ban },
      },
      from: (table: string) => {
        state.tables.push(table);
        return chain;
      },
      rpc: async (name: string, args?: { p_payload: { id?: string; email: string; role: string; is_active: boolean } }) => {
        state.rpcs.push({ name, auth: options?.global?.headers?.Authorization });
        if (name === "get_backoffice_users_data") {
          state.usersListed = true;
          return { data: { users: [{ email: "x@superbid.net" }] }, error: null };
        }
        if (name === "get_screening_users") return { data: { ok: true, users: state.screening.map((user) => ({ ...user })) }, error: null };
        const { id = "novo", ...fields } = args!.p_payload;
        state.screening = [...state.screening.filter((user) => user.id !== id), { id, ...fields }];
        return { data: { ok: true, id }, error: null };
      },
    };
  },
}));

/** Token falso (não é assinado: quem confere a assinatura é o Supabase Auth, simulado aqui). */
const token = (claims: Record<string, unknown>) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const GOOGLE = { amr: [{ method: "oauth" }], app_metadata: { providers: ["google"] } };
const SAML = { amr: [{ method: "sso/saml" }] };
/** A tela deste repositório entra por SAML (homologação e produção); se não, por Google (DEV). */
const usesSaml = readFileSync("src/integrations/auth/AuthContext.tsx", "utf8").includes("supabase.auth.signInWithSSO(");
const [ACCEPTED, OTHER] = usesSaml ? [SAML, GOOGLE] : [GOOGLE, SAML];
/** Chama a Edge Function com o token dado (sem cabeçalho Authorization quando vazio) e a ação pedida. */
const call = (auth: string | null, action = "list") =>
  state.handler!(new Request("https://x/functions/v1/manage-backoffice-users", {
    method: "POST",
    headers: auth ? { Authorization: `Bearer ${auth}` } : {},
    body: JSON.stringify({ action }),
  }));

describe("manage-backoffice-users: só admin ativo com o login do ambiente", () => {
  beforeEach(async () => {
    vi.stubGlobal("Deno", { env: { get: () => "https://x" } });
    state.user = { email: "Admin@Superbid.net" };
    state.profile = { role: "admin" };
    state.usersListed = false;
    if (!state.handler) await import(/* @vite-ignore */ String("../../supabase/functions/manage-backoffice-users/index.ts"));
  });

  it("admin ativo com o login do ambiente lista os usuários", async () => {
    const r = await call(token(ACCEPTED));
    expect(r.status).toBe(200);
    expect(state.usersListed).toBe(true);
  });

  it("sem token: 401", async () => {
    expect((await call(null)).status).toBe(401);
    expect(state.usersListed).toBe(false);
  });

  it("token que o Supabase Auth não reconhece: 401", async () => {
    state.user = null;
    expect(await call(token(ACCEPTED))).toMatchObject({ status: 401, data: { error: "unauthenticated" } });
  });

  it("outro login (senha, GitHub e o do outro ambiente): 403", async () => {
    for (const claims of [{ amr: [{ method: "password" }], app_metadata: { providers: ["email"] } }, OTHER, { amr: [{ method: "oauth" }], app_metadata: { providers: ["github"] } }]) {
      expect(await call(token(claims))).toMatchObject({ status: 403, data: { error: "forbidden" } });
    }
    expect(state.usersListed).toBe(false);
  });

  it("manager, viewer ou usuário inativo/sem cadastro: 403", async () => {
    state.profile = { role: "manager" };
    expect((await call(token(ACCEPTED))).status).toBe(403);
    state.profile = { role: "viewer" };
    expect((await call(token(ACCEPTED))).status).toBe(403);
    state.profile = null;
    expect((await call(token(ACCEPTED))).status).toBe(403);
  });

  it("só POST e corpo em JSON", async () => {
    expect((await state.handler!(new Request("https://x", { method: "GET" }))).status).toBe(405);
    expect((await state.handler!(new Request("https://x", { method: "POST", body: "não é json" }))).status).toBe(400);
  });
});

describe("manage-backoffice-users: alerta de usuário do Screening", () => {
  beforeEach(async () => {
    vi.stubGlobal("Deno", { env: { get: () => "https://x" } });
    state.user = { email: "admin@superbid.net" };
    state.profile = { role: "admin" };
    state.screening = [{ id: "u1", email: "pessoa@superbid.net", role: "viewer", is_active: true }];
    state.tables = [];
    state.rpcs = [];
    state.alert.mockClear();
    if (!state.handler) await import(/* @vite-ignore */ String("../../supabase/functions/manage-backoffice-users/index.ts"));
  });

  /** Salva um usuário do Screening e devolve a resposta e o texto do alerta (vazio sem alerta). */
  const save = async (user: Record<string, unknown>) => {
    const reply = await state.handler!(new Request("https://x/functions/v1/manage-backoffice-users", {
      method: "POST",
      headers: { Authorization: `Bearer ${token(ACCEPTED)}` },
      body: JSON.stringify({ action: "save_screening_user", user }),
    }));
    return { reply, message: String(state.alert.mock.calls[0]?.[1]?.message ?? "") };
  };

  it("perfil alterado: alerta diz o que mudou, com o e-mail mascarado", async () => {
    const { reply, message } = await save({ id: "u1", email: "pessoa@superbid.net", role: "manager", is_active: false });
    expect(reply).toMatchObject({ status: 200, data: { ok: true, id: "u1" } });
    expect(state.alert).toHaveBeenCalledTimes(1);
    expect(state.alert.mock.calls[0][1].alert).toBe("screening_user_changed");
    expect(message).toContain("Perfil: Visualizador → Gerente");
    expect(message).toContain("Usuário inativado");
    expect(message).not.toContain("pessoa@");
  });

  it("cadastro novo: alerta de criação", async () => {
    const { message } = await save({ email: "nova@superbid.net", role: "viewer", is_active: true });
    expect(message).toContain("Cadastro com perfil Visualizador");
  });

  it("nada mudou: sem alerta", async () => {
    await save({ id: "u1", email: "pessoa@superbid.net", role: "viewer", is_active: true });
    expect(state.alert).not.toHaveBeenCalled();
  });

  it("não lê a tabela do Screening: tudo por RPC, com o login do admin", async () => {
    await save({ id: "u1", email: "pessoa@superbid.net", role: "manager", is_active: true });
    expect(state.tables).toEqual([]);
    expect(state.rpcs.map((rpc) => rpc.name)).toEqual(["get_screening_users", "save_screening_user", "get_screening_users"]);
    for (const rpc of state.rpcs) expect(rpc.auth).toBe(`Bearer ${token(ACCEPTED)}`);
  });
});

describe("manage-backoffice-users: usuários e pedidos de acesso só por RPC", () => {
  const PERSON = { id: "u1", email: "pessoa@superbid.net", name: "Pessoa", role: "viewer", is_active: true, allowed_partners: ["1"], allowed_products: ["7"] };

  beforeEach(async () => {
    vi.stubGlobal("Deno", { env: { get: () => "https://x" } });
    state.user = { email: "Admin@Superbid.net" };
    state.profile = { role: "admin" };
    state.tables = [];
    state.worker = [];
    state.replies = {};
    state.alert.mockClear();
    state.email.mockClear();
    state.ban.mockReset().mockResolvedValue({ error: null });
    if (!state.handler) await import(/* @vite-ignore */ String("../../supabase/functions/manage-backoffice-users/index.ts"));
  });

  /** Chama a Edge Function com o corpo dado e confere que nenhuma tabela foi lida direto. */
  const send = async (body: Record<string, unknown>) => {
    const reply = await state.handler!(new Request("https://x/functions/v1/manage-backoffice-users", {
      method: "POST",
      headers: { Authorization: `Bearer ${token(ACCEPTED)}` },
      body: JSON.stringify(body),
    }));
    expect(state.tables).toEqual([]);
    return reply;
  };
  /** Texto do último alerta. */
  const alertText = () => String(state.alert.mock.calls.at(-1)?.[1]?.message ?? "");

  it("cadastro: grava pela RPC com o e-mail do admin e manda o alerta", async () => {
    state.replies.save_backoffice_user = { ok: true, before: null, user: PERSON };
    const reply = await send({ action: "register", email: "pessoa@superbid.net", name: "Pessoa", role: "viewer", allowed_partners: ["1"], allowed_products: ["7"] });
    expect(reply).toMatchObject({ status: 200, data: { user: { id: "u1" } } });
    expect(state.worker).toEqual([{ name: "save_backoffice_user", args: ["admin@superbid.net", { email: "pessoa@superbid.net", name: "Pessoa", sbx_login: null, role: "viewer", allowed_partners: ["1"], allowed_products: ["7"] }] }]);
    expect(alertText()).toContain("Cadastro com perfil Visualizador");
    expect(alertText()).not.toContain("pessoa@");
  });

  it("perfil e permissões: manda só o que mudou, e o alerta compara antes e depois", async () => {
    state.replies.save_backoffice_user = { ok: true, before: PERSON, user: { ...PERSON, role: "manager" } };
    await send({ action: "set_role", id: "u1", role: "manager" });
    expect(state.worker[0].args[1]).toEqual({ id: "u1", role: "manager" });
    expect(alertText()).toContain("Perfil: Visualizador → Gerente");

    state.replies.save_backoffice_user = { ok: true, before: PERSON, user: { ...PERSON, allowed_products: ["7", "8"] } };
    await send({ action: "update_permissions", id: "u1", allowed_partners: ["1"], allowed_products: ["7", "8"] });
    expect(state.worker[1].args[1]).toEqual({ id: "u1", allowed_partners: ["1"], allowed_products: ["7", "8"] });
    expect(alertText()).toContain("Produtos permitidos alterados");
  });

  it("inativar bloqueia a conta de login; ativar desbloqueia", async () => {
    state.replies.save_backoffice_user = { ok: true, before: PERSON, user: { ...PERSON, is_active: false } };
    state.replies.get_active_alert_recipients = [{ email: PERSON.email.toUpperCase(), alert_categories: ["ACCESS"] }];
    expect(await send({ action: "set_active", id: "u1", is_active: false })).toMatchObject({ status: 200, data: { alert_kept: true } });
    expect(state.ban).toHaveBeenLastCalledWith("login-1", { ban_duration: "876000h" });
    expect(alertText()).toContain("Usuário inativado");

    state.replies.save_backoffice_user = { ok: true, before: { ...PERSON, is_active: false }, user: PERSON };
    await send({ action: "set_active", id: "u1", is_active: true });
    expect(state.ban).toHaveBeenLastCalledWith("login-1", { ban_duration: "none" });
  });

  it("ao inativar, só avisa que o alerta ficou se a pessoa ainda é destinatária ativa; falha nessa busca não desfaz nada", async () => {
    state.replies.save_backoffice_user = { ok: true, before: PERSON, user: { ...PERSON, is_active: false } };
    for (const reply of [[], [{ email: `outra.${PERSON.email}`, alert_categories: ["ACCESS"] }], new Error("banco fora")]) {
      state.replies.get_active_alert_recipients = reply;
      expect(await send({ action: "set_active", id: "u1", is_active: false })).toMatchObject({ status: 200, data: { alert_kept: false } });
    }
  });

  it("recusa do banco vira o status certo, sem alerta, sem e-mail e sem mexer no login", async () => {
    for (const [error, status] of [["forbidden", 403], ["user_not_found", 404], ["email_in_use", 409], ["sbx_login_in_use", 409], ["invalid_payload", 400]] as const) {
      state.replies.save_backoffice_user = { ok: false, error };
      expect(await send({ action: "set_active", id: "u1", is_active: false })).toEqual({ status, data: { error } });
    }
    expect(state.alert).not.toHaveBeenCalled();
    expect(state.ban).not.toHaveBeenCalled();
  });

  it("banco fora: erro genérico ao gravar, e ninguém passa por admin", async () => {
    state.replies.save_backoffice_user = new Error("detalhe interno do banco");
    expect(await send({ action: "set_sbx_login", id: "u1", sbx_login: "pessoa" })).toEqual({ status: 500, data: { error: "database_error" } });
    state.replies.is_backoffice_admin = new Error("detalhe interno do banco");
    expect(await send({ action: "list" })).toEqual({ status: 403, data: { error: "forbidden" } });
  });

  it("liberar pedido: vai o id do pedido, nunca o e-mail da tela, e a pessoa é avisada", async () => {
    state.replies.save_backoffice_user = { ok: true, before: null, user: PERSON };
    await send({ action: "approve_request", id: "p1", email: "outra@superbid.net", name: "Pessoa", role: "viewer", allowed_partners: ["1"], allowed_products: ["7"] });
    expect(state.worker[0].args[1]).toMatchObject({ request_id: "p1" });
    expect(state.worker[0].args[1]).not.toHaveProperty("email");
    expect(state.email.mock.calls[0][0]).toMatchObject({ kind: "liberado", to: ["pessoa@superbid.net"] });
  });

  it("lista e recusa de pedidos: pela RPC, com o e-mail do admin", async () => {
    state.replies.get_backoffice_access_requests = { ok: true, requests: [{ id: "p1", email: "pessoa@superbid.net", products: ["7"] }] };
    expect(await send({ action: "list_requests" })).toMatchObject({ status: 200, data: { requests: [{ id: "p1", product_partners: { 7: [] } }] } });
    state.replies.reject_backoffice_access_request = { ok: true, request: { email: "pessoa@superbid.net", name: "Pessoa" } };
    expect((await send({ action: "reject_request", id: "p1", reason: " Sem necessidade " })).status).toBe(200);
    expect(state.worker.map((rpc) => [rpc.name, rpc.args[0]])).toEqual([["get_backoffice_access_requests", "admin@superbid.net"], ["get_active_route_partners", undefined], ["reject_backoffice_access_request", "admin@superbid.net"]]);
    expect(state.worker[2].args[2]).toBe("Sem necessidade");
    expect(state.email.mock.calls[0][0]).toMatchObject({ kind: "recusado", to: ["pessoa@superbid.net"] });
  });

  it("lista de pedidos: traz os parceiros com rota ativa em cada produto pedido; sem as rotas, abre sem eles", async () => {
    state.replies.get_backoffice_access_requests = { ok: true, requests: [{ id: "p1", products: ["7", "2"] }, { id: "p2", products: ["9"] }] };
    state.replies.get_active_route_partners = [{ product_id: 2, partner_id: 2 }, { product_id: 7, partner_id: 3 }, { product_id: 2, partner_id: 2 }, { product_id: 7, partner_id: 2 }];
    expect(await send({ action: "list_requests" })).toMatchObject({ status: 200, data: { requests: [
      { id: "p1", product_partners: { 7: ["3", "2"], 2: ["2"] }, suggested_partners: ["2", "3"] },
      { id: "p2", product_partners: { 9: [] }, suggested_partners: [] },
    ] } });
    state.replies.get_active_route_partners = new Error("banco fora");
    expect(await send({ action: "list_requests" })).toMatchObject({ status: 200, data: { requests: [{ id: "p1", product_partners: { 7: [], 2: [] } }, { id: "p2" }] } });
    expect(state.tables.filter((table) => ["orchestrator_configs", "category_types"].includes(table))).toEqual([]);
  });

  it("pedir acesso: só quem não tem cadastro, com o e-mail do login, e avisa os admins", async () => {
    state.user = { email: "Nova@Superbid.net" };
    state.replies.get_backoffice_access_state = { domain_allowed: true, registered: false, request: null };
    state.replies.create_backoffice_access_request = { ok: true, request: { id: "p2", status: "pending" }, admin_emails: ["admin@superbid.net"] };
    const reply = await send({ action: "request_access", email: "outra@superbid.net", products: ["7", "999"], reason: "Preciso ver" });
    expect(reply).toMatchObject({ status: 200, data: { request: { id: "p2" } } });
    expect(state.worker[1]).toEqual({ name: "create_backoffice_access_request", args: ["nova@superbid.net", null, ["7"], "Preciso ver"] });
    expect(state.email.mock.calls[0][0]).toMatchObject({ kind: "pedido", to: ["admin@superbid.net"], email: "nova@superbid.net" });

    state.replies.get_backoffice_access_state = { domain_allowed: true, registered: true, request: null };
    expect(await send({ action: "request_access", products: ["7"], reason: "x" })).toEqual({ status: 409, data: { error: "already_registered" } });
    state.replies.get_backoffice_access_state = { domain_allowed: true, registered: false, request: { id: "p2", status: "pending" } };
    expect(await send({ action: "request_access", products: ["7"], reason: "x" })).toEqual({ status: 409, data: { error: "request_pending" } });
  });

  it("pedir acesso: domínio fora do cadastro Domínios é recusado, sem ler a tabela direto e sem gravar nada", async () => {
    state.user = { email: "Pessoa@Outro.com" };
    state.tables.length = 0;
    for (const domain_allowed of [false, undefined]) {
      state.replies.get_backoffice_access_state = { domain_allowed, registered: false, request: null };
      for (const action of ["my_access_request", "request_access"]) {
        expect(await send({ action, products: ["7"], reason: "x" })).toEqual({ status: 403, data: { error: "domain_not_allowed" } });
      }
    }
    expect(state.worker.map((rpc) => rpc.name)).toEqual(Array(4).fill("get_backoffice_access_state"));
    expect(state.worker[0].args).toEqual(["pessoa@outro.com"]);
    expect(state.tables).not.toContain("allowed_email_domains");
    expect(state.email).not.toHaveBeenCalled();
  });
});

describe("relatórios: rótulos e meses", () => {
  /** Carrega as funções dos gráficos dos relatórios. */
  const load = async () =>
    (await import(/* @vite-ignore */ "@/features/reports/report-ui")) as {
      barLabel: (b: { start: string }, p: "day" | "week" | "month") => string;
      monthOptions: (first: string, current: string) => string[];
      fromFirstData: <T>(bars: T[], p: "day" | "week" | "month", v: (b: T) => number) => T[];
    };

  it("barra: dia mostra o número do dia; semana DD/MM; mês mmm/AA", async () => {
    const { barLabel } = await load();
    expect(barLabel({ start: "2026-12-05" }, "day")).toBe("5");
    expect(barLabel({ start: "2026-12-21" }, "week")).toBe("21/12");
    expect(barLabel({ start: "2026-12-01" }, "month")).toBe("dez/26");
  }, 20_000); // o primeiro a carregar os gráficos: passa dos 5 s padrão com o computador ocupado

  it("meses do filtro: do atual para trás até o primeiro com dado, virando o ano", async () => {
    const { monthOptions } = await load();
    expect(monthOptions("2026-11-01", "2027-02-01")).toEqual(["2027-02-01", "2027-01-01", "2026-12-01", "2026-11-01"]);
    expect(monthOptions("2026-12-01", "2026-12-01")).toEqual(["2026-12-01"]);
  });

  it("semana e mês começam no primeiro período com dado; dia mostra todos", async () => {
    const { fromFirstData } = await load();
    const bars = [{ v: 0 }, { v: 0 }, { v: 3 }, { v: 0 }];
    expect(fromFirstData(bars, "month", (b) => b.v)).toEqual([{ v: 3 }, { v: 0 }]);
    expect(fromFirstData(bars, "day", (b) => b.v)).toHaveLength(4);
    expect(fromFirstData([{ v: 0 }], "week", (b) => b.v)).toEqual([{ v: 0 }]);
  });
});

describe("logos dos bancos: nome do arquivo", () => {
  /** Carrega as funções de nome das logos dos bancos. */
  const load = async () =>
    (await import(/* @vite-ignore */ "@/lib/bank-logo")) as { logoSlug: (n: string) => string; slugOfUrl: (u: string | null) => string | null; emailLogoUrl: (u: string) => string };

  it("nome do banco vira nome de arquivo sem acento nem símbolo", async () => {
    const { logoSlug } = await load();
    expect(logoSlug("Itaú Unibanco S.A.")).toBe("itau_unibanco_s_a");
    expect(logoSlug("  Banco do Brasil  ")).toBe("banco_do_brasil");
  });

  it("lê o nome da logo pelo endereço e acha a versão do e-mail", async () => {
    const { slugOfUrl, emailLogoUrl } = await load();
    const url = "https://x.supabase.co/storage/v1/object/public/logos/itau_400_400.png";
    expect(slugOfUrl(url)).toBe("itau");
    expect(slugOfUrl("https://golpe.com/x.png")).toBeNull();
    expect(emailLogoUrl(url)).toBe("https://x.supabase.co/storage/v1/object/public/logos/itau_email_96.png");
  });
});
