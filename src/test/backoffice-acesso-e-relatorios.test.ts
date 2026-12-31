// @vitest-environment node
/**
 * @fileoverview Testes do backoffice: quem pode administrar usuários, rótulos dos relatórios e nome das logos
 * @path src/test/backoffice-acesso-e-relatorios.test.ts
 *
 * Cobre a barreira de acesso da Edge Function `manage-backoffice-users` (login corporativo + admin ativo), o alerta de
 * usuário do Screening criado ou alterado, as funções de
 * `src/features/reports/report-ui.tsx` usadas nos gráficos (`barLabel`, `monthOptions`, `fromFirstData`) e os nomes
 * de arquivo das logos dos bancos (`src/lib/bank-logo.ts`). Supabase Auth e banco simulados; nenhum usuário real.
 *
 * O login do backoffice muda com o ambiente: Google (OAuth) em DEV, SAML em homologação e produção. O teste lê em
 * `src/integrations/auth/AuthContext.tsx` qual login a tela usa e confere que a Edge Function aceita esse e recusa o
 * outro. Assim o mesmo arquivo serve aos dois repositórios e acusa a função de um ambiente copiada para o outro.
 *
 * Histórico:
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
vi.mock("../../supabase/functions/_shared/backoffice-access-email.ts", () => ({ queueAccessEmail: vi.fn() }));
vi.mock("../../supabase/functions/_shared/supabase-keys.ts", () => ({ getSupabasePublishableKey: () => "sb_publishable_teste", getSupabaseSecretKey: () => "sb_secret_teste" }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({
  createClient: (_url: string, _key: string, options?: { global?: { headers?: Record<string, string> } }) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "ilike", "limit", "in"]) chain[m] = () => chain;
    chain.single = async () => ({ data: state.profile, error: state.profile ? null : { message: "0 rows" } });
    chain.then = (resolve: (r: unknown) => unknown) => {
      state.usersListed = true;
      return resolve({ data: [{ email: "x@superbid.net" }], error: null });
    };
    return {
      auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { message: "invalid" } }) },
      from: (table: string) => {
        state.tables.push(table);
        return chain;
      },
      rpc: async (name: string, args?: { p_payload: { id?: string; email: string; role: string; is_active: boolean } }) => {
        state.rpcs.push({ name, auth: options?.global?.headers?.Authorization });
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
    expect(state.tables).toEqual(["backoffice_users"]);
    expect(state.rpcs.map((rpc) => rpc.name)).toEqual(["get_screening_users", "save_screening_user", "get_screening_users"]);
    for (const rpc of state.rpcs) expect(rpc.auth).toBe(`Bearer ${token(ACCEPTED)}`);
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
