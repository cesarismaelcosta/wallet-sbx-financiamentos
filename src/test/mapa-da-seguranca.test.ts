// @vitest-environment node
/**
 * @fileoverview Testes do acesso ao banco e do mapa da aba Segurança da Ajuda
 * @path src/test/mapa-da-seguranca.test.ts
 *
 * O acesso direto ao banco é conferido no baseline (`supabase/migrations`), o arquivo que cria um ambiente novo: RLS em
 * toda tabela, nenhuma tabela para `anon`, `authenticated` e `service_role`, e o `db_edge_worker` só na jornada. Só lê os arquivos do projeto: não prova o que está no
 * banco de um ambiente. Sem rede.
 *
 * Histórico:
 * - 01/01/2027: tabela unlogged (`ip_geo_cache`, cache de IPs) também conta como tabela criada.
 * - 31/12/2026: o `bun.lockb` citado no mapa pode faltar em dev, que instala pelo npm, desde que exista o `package-lock.json` (v227).
 * - 31/12/2026: quem entra no backoffice e a chave secreta não têm permissão em nenhuma tabela, e nenhum arquivo do projeto lê tabela
 *   pela Data API (v227).
 * - 31/12/2026: ninguém tem permissão na tabela de rotas; as funções que a leem, só o db_edge_worker (v226).
 * - 31/12/2026: tabelas do rate limit sem acesso direto para ninguém; bancos sem leitura pelo funcionário logado (v225).
 * - 31/12/2026: fila de e-mails, e-mails enviados e destinatários dos alertas (v224).
 * - 31/12/2026: a chave secreta não tem permissão nas tabelas de visita, de simulação e de bancos; o usuário das Edge Functions lê, inclui e altera (v223).
 * - 31/12/2026: ninguém tem permissão nas tabelas do histórico de acessos nem na `register_access_log` (v222).
 * - 31/12/2026: ninguém tem permissão na tabela de domínios de e-mail do backoffice (v221).
 * - 31/12/2026: ninguém tem permissão nas tabelas de usuários do backoffice; as funções de gravação, só o db_edge_worker (v220).
 * - 31/12/2026: ninguém tem permissão nas tabelas do Screening, e a chave secreta não executa função dele (v219).
 * - 31/12/2026: `simulation_events` entra nas tabelas que o usuário das Edge Functions não toca (v215).
 * - 30/12/2026: `profession_types` entra nas tabelas que o usuário das Edge Functions não lê (v209).
 * - 30/12/2026: criação (v208).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Pasta do arquivo que cria o banco. */
const MIGRATIONS = "supabase/migrations";
/** Texto de todas as migrations, sem as linhas de comentário. */
const sql = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .map((file) => readFileSync(`${MIGRATIONS}/${file}`, "utf8"))
  .join("\n")
  .replace(/^\s*--.*$/gm, "");

/** Nomes das tabelas de `public` achados pelo padrão, sem repetir e em ordem. */
const tables = (pattern: RegExp) => [...new Set([...sql.matchAll(pattern)].map((m) => m[1]))].sort();
/** Tabelas criadas. */
const created = tables(/^\s*CREATE (?:UNLOGGED )?TABLE(?: IF NOT EXISTS)? "?public"?\."?(\w+)"?/gim);

/** Permissões dadas a um papel: o que pode fazer e em quê (`TABLE`, `FUNCTION`…). */
const grants = (role: string) =>
  [...sql.matchAll(/^\s*GRANT ([^;]+?) ON (?:(SCHEMA|TABLE|SEQUENCE|FUNCTION|ALL \w+ IN SCHEMA) )?([^;]+?) TO ([^;]+);/gim)]
    .filter((m) => new RegExp(`\\b${role}\\b`).test(m[4]))
    .map((m) => ({ rights: m[1].toUpperCase(), kind: (m[2] ?? "TABLE").toUpperCase(), on: m[3] }));

describe("acesso direto ao banco (baseline)", () => {
  it("toda tabela tem RLS ligado e ao menos uma política", () => {
    expect(created.length).toBeGreaterThan(30);
    expect(tables(/ALTER TABLE(?: ONLY)? "?public"?\."?(\w+)"? ENABLE ROW LEVEL SECURITY/gi)).toEqual(created);
    expect(tables(/CREATE POLICY "[^"]+"\s+ON "?public"?\."?(\w+)"?/gi)).toEqual(created);
  });

  it("a chave pública (anon) não recebe tabela nem função", () => {
    expect(grants("anon").map((g) => g.kind)).toEqual(["SCHEMA"]);
    // PUBLIC vale para todo papel, inclusive o anon
    expect(grants("PUBLIC")).toEqual([]);
  });

  it("quem entra no backoffice e a chave secreta não têm permissão em nenhuma tabela nem sequência: só por função do banco", () => {
    for (const role of ["authenticated", "service_role"]) {
      expect(grants(role).filter((g) => /TABLE|SEQUENCE/.test(g.kind))).toEqual([]);
      expect(grants(role).some((g) => g.kind === "FUNCTION")).toBe(true);
    }
  });

  it("tabelas de domínio: o usuário das Edge Functions só lê categorias e só lê, inclui e altera resultados; os nomes, por função do banco", () => {
    const rights = (table: string) => grants("db_edge_worker").filter((g) => g.kind.includes("TABLE") && g.on.includes(`"${table}"`)).map((g) => g.rights);
    const domain = { partners: [], product_types: [], stage_types: [], status_types: [], category_types: ["SELECT"], result_partner_types: ["SELECT,INSERT,UPDATE"] };
    for (const [table, expected] of Object.entries(domain)) {
      expect(created).toContain(table);
      expect(rights(table)).toEqual(expected);
    }
    const roles = ["anon", "authenticated", "service_role", "db_edge_worker"];
    const allowed = (name: string) => roles.filter((role) => grants(role).some((g) => g.kind === "FUNCTION" && g.on.includes(`"${name}"`)));
    expect(allowed("get_backoffice_filter_options")).toEqual(["authenticated"]);
    expect(allowed("get_backoffice_result_statuses")).toEqual(["authenticated"]);
    expect(allowed("get_partner_product_names")).toEqual(["db_edge_worker"]);
  });

  it("eventos das simulações: ninguém tem permissão na tabela, nem a chave secreta", () => {
    expect(created).toContain("simulation_events");
    for (const role of ["anon", "authenticated", "service_role", "db_edge_worker"]) {
      expect(grants(role).filter((g) => g.on.includes("simulation_events") && g.kind.includes("TABLE"))).toEqual([]);
    }
  });

  it("Screening: ninguém tem permissão nas tabelas, e a chave secreta não executa nenhuma função dele", () => {
    const screening = created.filter((table) => table.startsWith("screening_"));
    expect(screening).toHaveLength(9);
    for (const role of ["anon", "authenticated", "service_role", "db_edge_worker"]) {
      const direct = grants(role).filter((g) => g.kind.includes("TABLE"));
      expect(direct.filter((g) => screening.some((table) => g.on.includes(`"${table}"`)))).toEqual([]);
    }
    expect(grants("service_role").filter((g) => g.kind === "FUNCTION" && g.on.includes("screening"))).toEqual([]);
    // O motor continua com as funções dele
    expect(grants("db_edge_worker").filter((g) => g.on.includes('"start_screening_run"'))).toHaveLength(1);
  });

  it("usuários e domínios do backoffice: ninguém tem permissão nas tabelas; gravar e pedir acesso, só pelo servidor", () => {
    const users = ["backoffice_users", "backoffice_user_details", "backoffice_access_requests", "allowed_email_domains"];
    expect(created).toEqual(expect.arrayContaining(users));
    for (const role of ["anon", "authenticated", "service_role", "db_edge_worker"]) {
      const direct = grants(role).filter((g) => g.kind.includes("TABLE"));
      expect(direct.filter((g) => users.some((table) => g.on.includes(`"${table}"`)))).toEqual([]);
    }
    const server = ["is_backoffice_admin", "get_backoffice_access_state", "create_backoffice_access_request", "get_backoffice_access_requests", "reject_backoffice_access_request", "save_backoffice_user"];
    for (const name of server) {
      const allowed = ["anon", "authenticated", "service_role", "db_edge_worker"].filter((role) => grants(role).some((g) => g.kind === "FUNCTION" && g.on.includes(`"${name}"`)));
      expect(allowed).toEqual(["db_edge_worker"]);
    }
  });

  it("histórico de acessos: ninguém tem permissão nas tabelas; a cidade, só pelo servidor", () => {
    const history = ["login_history", "login_history_details"];
    expect(created).toEqual(expect.arrayContaining(history));
    const roles = ["anon", "authenticated", "service_role", "db_edge_worker"];
    for (const role of roles) {
      const direct = grants(role).filter((g) => g.kind.includes("TABLE"));
      expect(direct.filter((g) => history.some((table) => g.on.includes(`"${table}"`)))).toEqual([]);
    }
    const allowed = (name: string) => roles.filter((role) => grants(role).some((g) => g.kind === "FUNCTION" && g.on.includes(`"${name}"`)));
    expect(allowed("get_pending_login_locations")).toEqual(["db_edge_worker"]);
    expect(allowed("save_login_location")).toEqual(["db_edge_worker"]);
    expect(allowed("register_access_log")).toEqual([]);
  });

  it("visitas e simulações: só o usuário das Edge Functions tem permissão, para ler, incluir e alterar; nem a chave secreta", () => {
    // `simulation_events` é ainda mais fechada: tem o próprio teste, acima
    const journey = created.filter((table) => /^(visit|simulation)(s$|_)/.test(table) && table !== "simulation_events");
    expect(journey).toHaveLength(13);
    for (const table of journey) {
      for (const role of ["anon", "authenticated", "service_role"]) {
        expect(grants(role).filter((g) => g.kind.includes("TABLE") && g.on.includes(`"${table}"`))).toEqual([]);
      }
      const worker = grants("db_edge_worker").filter((g) => g.kind.includes("TABLE") && g.on.includes(`"${table}"`));
      expect(worker.map((g) => g.rights.split(/, ?/).sort())).toEqual([["INSERT", "SELECT", "UPDATE"]]);
    }
  });

  it("rate limit: ninguém tem permissão nas tabelas; contar e saber os bloqueios, só por função, com a chave secreta", () => {
    const roles = ["anon", "authenticated", "service_role", "db_edge_worker"];
    for (const table of ["edge_rate_limits", "edge_rate_limit_blocks"]) {
      expect(created).toContain(table);
      for (const role of roles) expect(grants(role).filter((g) => g.kind.includes("TABLE") && g.on.includes(`"${table}"`))).toEqual([]);
    }
    for (const name of ["check_rate_limit", "count_rate_limit_blocks"]) {
      expect(roles.filter((role) => grants(role).some((g) => g.kind === "FUNCTION" && g.on.includes(`"${name}"`)))).toEqual(["service_role"]);
      // Sem isto a função gravaria com a permissão de quem chama, que não tem nenhuma: todas as chamadas seriam recusadas
      expect(sql).toMatch(new RegExp(`FUNCTION "public"\\."${name}"\\([^;]*?SECURITY DEFINER`));
    }
  });

  it("bancos: nem a chave secreta nem o funcionário logado têm permissão; o usuário das Edge Functions lê os dois e só inclui no de-para", () => {
    const rights = (role: string, table: string) => grants(role).filter((g) => g.kind.includes("TABLE") && g.on.includes(`"${table}"`)).map((g) => g.rights);
    for (const table of ["financial_institutions", "financial_institution_partners"]) {
      expect(created).toContain(table);
      expect(rights("service_role", table)).toEqual([]);
      expect(rights("authenticated", table)).toEqual([]);
      expect(rights("anon", table)).toEqual([]);
    }
    expect(rights("db_edge_worker", "financial_institutions")).toEqual(["SELECT"]);
    expect(rights("db_edge_worker", "financial_institution_partners")).toEqual(["SELECT,INSERT"]);
  });

  it("notificações: a chave secreta não tem permissão; o usuário das Edge Functions só usa a fila, e o resto por função do banco", () => {
    const rights = (role: string, table: string) => grants(role).filter((g) => g.kind.includes("TABLE") && g.on.includes(`"${table}"`)).map((g) => g.rights);
    const roles = ["anon", "authenticated", "service_role", "db_edge_worker"];
    for (const table of ["notification_outbox", "notifications", "notification_alert_recipients"]) {
      expect(created).toContain(table);
      for (const role of roles) expect(rights(role, table)).toEqual(role === "db_edge_worker" && table === "notification_outbox" ? ["SELECT,INSERT,UPDATE"] : []);
    }
    for (const name of ["archive_sent_notification", "get_active_alert_recipients"]) {
      expect(roles.filter((role) => grants(role).some((g) => g.kind === "FUNCTION" && g.on.includes(`"${name}"`)))).toEqual(["db_edge_worker"]);
    }
  });

  it("rotas: ninguém tem permissão na tabela; ler, só por função do banco, com o usuário das Edge Functions", () => {
    const roles = ["anon", "authenticated", "service_role", "db_edge_worker"];
    expect(created).toContain("orchestrator_configs");
    for (const role of roles) expect(grants(role).filter((g) => g.kind.includes("TABLE") && g.on.includes('"orchestrator_configs"'))).toEqual([]);
    for (const name of ["get_journey_routes", "get_home_routes", "get_offer_search_routes", "get_active_route_partners"]) {
      expect(roles.filter((role) => grants(role).some((g) => g.kind === "FUNCTION" && g.on.includes(`"${name}"`)))).toEqual(["db_edge_worker"]);
    }
  });

  it("nenhuma tela e nenhuma Edge Function lê ou grava tabela pela Data API", () => {
    const files = ["src", "supabase/functions"].flatMap((folder) =>
      readdirSync(folder, { recursive: true, encoding: "utf8" }).map((file) => `${folder}/${file.replaceAll("\\", "/")}`))
      .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("src/test/"));
    expect(files.length).toBeGreaterThan(200);
    // Linhas de comentário fora. As imagens (`storage.from`) não são tabela
    const read = new RegExp(`(?<!storage\\s*)\\.from\\(\\s*["'\`](?:${created.join("|")})["'\`]`);
    const direct = files.filter((file) => {
      const text = readFileSync(file, "utf8");
      return text.includes(".from(") && read.test(text.replace(/^\s*(\*|\/\/).*$/gm, ""));
    });
    expect(direct).toEqual([]);
  });

  it("o usuário das Edge Functions não apaga nem lê tabela do backoffice, do rate limit e do Screening", () => {
    const direct = grants("db_edge_worker").filter((g) => g.kind.includes("TABLE"));
    expect(direct.length).toBeGreaterThan(10);
    for (const { rights, on } of direct) {
      expect(rights).toMatch(/^(SELECT|INSERT|UPDATE)(, ?(SELECT|INSERT|UPDATE))*$/);
      expect(on).not.toMatch(/"(backoffice_\w+|login_history\w*|allowed_email_domains|orchestrator_configs|edge_rate\w+|screening_\w+|profession_types|simulation_events)"/);
    }
  });
});

describe("mapa da aba Segurança", () => {
  it("todo arquivo citado no mapa existe", () => {
    const help = readFileSync("src/routes/backoffice.sandbox_.help.lazy.tsx", "utf8");
    const map = help.slice(help.indexOf("const SECURITY_ROWS"), help.indexOf("];", help.indexOf("const SECURITY_ROWS")));
    const cited = [...map.matchAll(/<Code>([^<]+)<\/Code>/g)].map((m) => m[1]);
    expect(cited.length).toBeGreaterThan(15);
    // Cada ambiente instala por um arquivo: homologação, `bun.lockb`; dev, `package-lock.json` (npm)
    const otherLock = (path: string) => path === "bun.lockb" && existsSync("package-lock.json");
    const missing = cited.filter((path) => !otherLock(path) &&
      [path, `supabase/functions/${path}`, `src/routes/${path}`, `src/lib/${path}`].every((candidate) => !existsSync(candidate)),
    );
    expect(missing).toEqual([]);
  });
});
