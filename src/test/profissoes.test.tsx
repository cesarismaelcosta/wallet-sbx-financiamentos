/**
 * @fileoverview Testes do cadastro de Profissões: arquivos da CBO, sugestões do Car Equity, Edge Function e tela
 * @path src/test/profissoes.test.tsx
 *
 * Cobre `src/lib/cbo-csv.ts`, `src/services/profession.ts`, `ProfessionInput.tsx`, a `profession-query` e
 * `src/routes/backoffice.professions.lazy.tsx`. Confere no baseline quem executa as funções do banco e, na carga
 * inicial, o formato. Rede e RPCs são simuladas: o que a importação grava é conta do banco e não é testado aqui.
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-profession-query` passa a se chamar `profession-query` (v214).
 * - 30/12/2026: criação (v209).
 */
import { readFileSync } from "node:fs";
import { act, useState, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCboItems, decodeCboFile, parseCboCsv } from "@/lib/cbo-csv";
import { RPC_CATALOG } from "@/lib/sandbox-rpc-catalog";
import { indexProfessions, suggestProfessions, type Profession } from "@/services/profession";
import { Route } from "@/routes/backoffice.professions.lazy";

type HandlerResult = { status: number; data: Record<string, unknown> };
type Handler = (req: Request, ctx?: unknown) => Promise<HandlerResult>;
const h = vi.hoisted(() => ({
  rpc: vi.fn(), success: vi.fn(), error: vi.fn(), role: "admin", handler: null as unknown, secured: "", queries: [] as string[], fail: false,
}));
vi.mock("@tanstack/react-router", () => ({ createLazyFileRoute: () => (options: object) => ({ options }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/integrations/auth/AuthContext", () => ({ useAuth: () => ({ backofficeUser: { role: h.role } }) }));
vi.mock("sonner", () => ({ toast: { success: h.success, error: h.error } }));
vi.mock("../../supabase/functions/_shared/deps/http.ts", () => ({ serve: vi.fn() }));
vi.mock("../../supabase/functions/_shared/server.ts", () => ({
  withSecurity: (name: string, fn: unknown) => { h.secured = name; h.handler = fn; return fn; },
}));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({
  sql: (strings: TemplateStringsArray) => {
    h.queries.push(strings.join("?"));
    return h.fail ? Promise.reject(new Error("fora")) : Promise.resolve([{ professions: [{ name: "Do lar", synonyms: [], is_featured: true }] }]);
  },
}));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ logError: vi.fn() }));

const profession = (name: string, synonyms: string[] = [], is_featured = false): Profession => ({ name, synonyms, is_featured });
const LIST = indexProfessions([
  profession("Aposentado", [], true),
  profession("Motorista de aplicativo", [], true),
  profession("Ajudante de motorista"),
  profession("Engenheiro civil", ["Engenheiro de obras"]),
  profession("Motorista de caminhão", ["Carreteiro", "Caminhoneiro"]),
  profession("Motorista de táxi", ["Taxista"]),
]);
const names = (typed: string) => suggestProfessions(LIST, typed).map((s) => s.name);

/** Bytes de um texto em Windows-1252, como os arquivos do Ministério (só letras até U+00FF). */
const cp1252 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** Espera a tela terminar o que a ação começou (leitura de arquivo, RPC e novo desenho). */
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
/** Preenche um campo como o navegador faz. */
const fill = (input: Element | null, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });

let box: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  h.role = "admin";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  h.fail = false;
  h.queries.length = 0;
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("arquivos da CBO", () => {
  it("lê o arquivo do Ministério (Windows-1252) e o mesmo em UTF-8, com acento e sem espaço dobrado", () => {
    const text = "CODIGO;TITULO\r\n010105;Oficial  general da aeronáutica\r\n\r\n";
    const expected = [{ code: "010105", title: "Oficial general da aeronáutica" }];
    expect(parseCboCsv(decodeCboFile(cp1252(text).buffer))).toEqual(expected);
    expect(parseCboCsv(decodeCboFile(new TextEncoder().encode(`\uFEFF${text}`).buffer))).toEqual(expected);
  });

  it("recusa o que não é da CBO: outro cabeçalho, código fora do formato ou nenhuma linha", () => {
    for (const text of ["", "NOME;CPF\n1;2", "CODIGO;TITULO\n", "CODIGO;TITULO\n12;Curto", "CODIGO;TITULO\n010105"]) {
      expect(() => parseCboCsv(text)).toThrow("invalid_file");
    }
  });

  it("junta os sinônimos na ocupação, sem repetir e sem o próprio nome", () => {
    const row = (code: string, title: string) => ({ code, title });
    expect(buildCboItems([row("782510", "Motorista de caminhão"), row("111111", "Outra")], [row("782510", "Carreteiro"), row("782510", "Carreteiro"), row("782510", "Motorista de caminhão")])).toEqual([
      { code: "782510", name: "Motorista de caminhão", synonyms: ["Carreteiro"] },
      { code: "111111", name: "Outra", synonyms: [] },
    ]);
  });

  it("avisa quando os arquivos estão trocados ou são de versões diferentes", () => {
    const row = { code: "782510", title: "Carreteiro" };
    expect(() => buildCboItems([row, row], [])).toThrow("código repetido");
    expect(() => buildCboItems([row], [{ code: "999999", title: "X" }])).toThrow("não está no outro arquivo");
  });
});

describe("sugestões de profissão", () => {
  it("campo vazio mostra só as que aparecem primeiro", () => {
    expect(names("  ")).toEqual(["Aposentado", "Motorista de aplicativo"]);
  });

  it("quem começa com o texto vem antes, e entre elas as marcadas; depois quem só tem a palavra", () => {
    expect(names("motorista")).toEqual(["Motorista de aplicativo", "Motorista de caminhão", "Motorista de táxi", "Ajudante de motorista"]);
  });

  it("acha sem acento, sem maiúscula e com as palavras em outra ordem", () => {
    expect(names("MOTORISTA DE CAMINHAO")).toEqual(["Motorista de caminhão"]);
    expect(names("caminhao motorista")).toEqual(["Motorista de caminhão"]);
  });

  it("acha pelo sinônimo e diz qual foi", () => {
    expect(suggestProfessions(LIST, "carret")).toEqual([{ name: "Motorista de caminhão", synonym: "Carreteiro" }]);
    expect(suggestProfessions(LIST, "engenheiro")).toEqual([{ name: "Engenheiro civil", synonym: null }]);
  });

  it("acha a escrita no feminino, que a CBO não tem", () => {
    expect(names("engenheira civil")).toEqual(["Engenheiro civil"]);
    expect(names("aposentada")).toEqual(["Aposentado"]);
  });

  it("continuar a digitar diminui a lista; \"de\" e \"em\" não atrapalham", () => {
    const list = indexProfessions(["Engenheiro civil (ferrovias e metrovias)", "Engenheiro eletricista", "Técnico em informática"].map((n) => profession(n)));
    const found = (typed: string) => suggestProfessions(list, typed).map((s) => s.name);
    expect(found("engenh")).toHaveLength(2);
    expect(found("engenheiro e")).toEqual(["Engenheiro eletricista"]);
    expect(found("tecnico de informatica")).toEqual(["Técnico em informática"]);
  });

  it("só o começo da palavra vale, e o parêntese não atrapalha", () => {
    const list = indexProfessions([profession("Trabalhador (raízes e tubérculos)")]);
    expect(suggestProfessions(list, "uber")).toEqual([]);
    expect(suggestProfessions(list, "raizes")).toHaveLength(1);
  });

  it("mostra todas as que combinam, e nenhuma para o que não existe", () => {
    const many = indexProfessions(Array.from({ length: 68 }, (_, i) => profession(`Engenheiro ${i}`)));
    expect(suggestProfessions(many, "engenh")).toHaveLength(68);
    expect(names("astronauta de mármore")).toEqual([]);
  });
});

describe("campo Profissão do Car Equity", () => {
  /** Monta o campo com a resposta dada pela função; devolve o input. O módulo é novo a cada teste, porque a lista fica em memória. */
  async function mountField(answer: () => Promise<Response>) {
    const fetchMock = vi.fn((_url: string, _init: RequestInit) => answer());
    vi.stubGlobal("fetch", fetchMock);
    const { ProfessionInput } = await import("@/features/financial-hub/components/products/credit/auto-equity/ProfessionInput");
    const Field = () => {
      const [value, setValue] = useState("");
      return <ProfessionInput id="ae-profession" value={value} onChange={setValue} />;
    };
    await act(async () => root.render(<Field />));
    await settle();
    return { input: box.querySelector("input") as HTMLInputElement, fetchMock };
  }
  const options = () => Array.from(box.querySelectorAll('[role="option"]')).map((o) => o.textContent);
  /** Aperta uma tecla; devolve se o campo a usou (senão, ela segue o caminho normal). */
  const press = async (input: Element, key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    await act(async () => { input.dispatchEvent(event); });
    return event.defaultPrevented;
  };
  const ok = async () => Response.json({ success: true, professions: [profession("Do lar", [], true), profession("Motorista de caminhão", ["Carreteiro"]), { name: "" }] });

  it("sugere pelo sinônimo e preenche com a escolhida pelas setas; a lista é buscada uma vez só", async () => {
    const { input, fetchMock } = await mountField(ok);
    await fill(input, "carret");
    expect(options()).toEqual(["Motorista de caminhãoCarreteiro"]);
    await press(input, "ArrowDown");
    expect(await press(input, "Enter")).toBe(true);
    expect(input.value).toBe("Motorista de caminhão");
    expect(options()).toEqual([]);
    await fill(input, "lar");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/functions\/v1\/profession-query$/);
  });

  it("o Enter sem escolher nenhuma mantém o que o cliente escreveu", async () => {
    const { input } = await mountField(ok);
    await fill(input, "motorista");
    expect(options()).toHaveLength(1);
    expect(await press(input, "Enter")).toBe(false);
    expect(input.value).toBe("motorista");
  });

  it("sem a lista, é um campo de texto comum e não derruba a sessão", async () => {
    const expired = vi.fn();
    window.addEventListener("session_expired", expired);
    for (const answer of [async () => new Response("{}", { status: 401 }), async () => Response.json({}), () => Promise.reject(new Error("rede"))]) {
      vi.resetModules();
      const { input } = await mountField(answer);
      await fill(input, "Dentista");
      expect(options()).toEqual([]);
      expect(input.value).toBe("Dentista");
    }
    window.removeEventListener("session_expired", expired);
    expect(expired).not.toHaveBeenCalled();
  });
});

describe("profession-query", () => {
  /** Chama a função com a sessão informada. */
  async function call(ctx: unknown) {
    const path = "../../supabase/functions/profession-query/index.ts";
    await import(/* @vite-ignore */ path);
    return (h.handler as Handler)(new Request("https://funcao.test/?mode=x"), ctx);
  }

  it("com sessão, devolve a lista da RPC; passa pelo wrapper de segurança", async () => {
    const result = await call({ auth: { user_id: "cliente-1" } });
    expect(h.secured).toBe("profession-query");
    expect(result).toEqual({ status: 200, data: { success: true, professions: [{ name: "Do lar", synonyms: [], is_featured: true }] } });
    expect(h.queries).toEqual(["select public.get_profession_types() as professions"]);
  });

  it("sem sessão, 401 e sem ir ao banco; banco fora, 500 sem detalhe", async () => {
    expect(await call({})).toEqual({ status: 401, data: { success: false, code: "UNAUTHORIZED" } });
    expect(h.queries).toHaveLength(0);
    h.fail = true;
    expect(await call({ auth: { user_id: "cliente-1" } })).toEqual({ status: 500, data: { success: false, code: "database_error" } });
  });

  it("no registro: só GET, sessão validada pelo wrapper e limite por minuto", async () => {
    const registry = readFileSync("supabase/functions/_shared/registry.ts", "utf8");
    const entry = registry.slice(registry.indexOf("'profession-query': {"), registry.indexOf("5. ADMINISTRAÇÃO E LOGS"));
    expect(entry).toContain("methods: ['GET']");
    expect(entry).toMatch(/type: 'session',\s+enforcement: 'wrapper'/);
    expect(entry).toContain("maxRequests: 10");
  });
});

describe("tela Profissões", () => {
  const base = {
    is_active: true, is_manual: false, is_featured: false, synonyms: [], cbo_version: null, cbo_code: null,
    created_at: "2026-12-30T12:00:00Z", updated_at: "2026-12-30T12:00:00Z", created_by: "seed", updated_by: "seed",
  };
  const PAGE = {
    cbo_version: "2025-06-06",
    professions: [
      { ...base, id: 1, name: "Do lar", is_manual: true, is_featured: true },
      { ...base, id: 2, name: "Motorista de caminhão", cbo_code: "782510", cbo_version: "2025-06-06", synonyms: ["Carreteiro"] },
      { ...base, id: 3, name: "Datilógrafo", cbo_code: "412105", is_active: false },
    ],
  };
  const SUMMARY = { total: 1, added: ["Motorista de caminhão"], linked: [], changed: [], returned: [], removed: ["Datilógrafo"] };
  const calls = (name: string) => h.rpc.mock.calls.filter(([fn]) => fn === name).map(([, args]) => args);
  const button = (text: string) => Array.from(document.querySelectorAll("button")).filter((b) => b.textContent?.trim() === text).pop();
  const click = async (text: string) => { await act(async () => button(text)?.click()); await settle(); };
  const sheet = () => document.querySelector('[role="dialog"]');
  /** Escolhe um arquivo no campo com aquele nome. */
  const choose = async (label: string, name: string, text: string) => {
    const input = document.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [new File([cp1252(text)], name)] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();
  };
  const mountPage = async () => {
    h.rpc.mockImplementation(async (name: string) => ({
      data: name === "get_backoffice_profession_types" ? PAGE : name === "import_backoffice_profession_types" ? SUMMARY : null, error: null,
    }));
    const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
    await act(async () => root.render(<Page />));
    await settle();
  };

  it("abas com a quantidade e busca por nome, sinônimo ou código", async () => {
    await mountPage();
    expect(button("Ativas2")).toBeDefined();
    expect(button("Cadastradas à mão1")).toBeDefined();
    const rows = () => Array.from(box.querySelectorAll("tbody tr")).map((r) => r.querySelectorAll("td")[1]?.querySelector("div")?.textContent);
    for (const typed of ["caminhao", "carreteiro", "7825"]) {
      await fill(box.querySelector('input[aria-label="Buscar profissão"]'), typed);
      expect(rows()).toEqual(["Motorista de caminhão"]);
    }
    await fill(box.querySelector('input[aria-label="Buscar profissão"]'), "");
    await click("Cadastradas à mão1");
    expect(rows()).toEqual(["Do lar"]);
    expect(box.querySelector("tbody")?.textContent).toContain("Cadastrada à mão");
    await click("Inativas1");
    expect(rows()).toEqual(["Datilógrafo"]);
    expect(box.textContent).toContain("Saiu da CBO");
  });

  it("\"Sobre a lista\" diz a origem, a versão em uso e a frequência sugerida", async () => {
    await mountPage();
    await click("Sobre a lista");
    const text = sheet()?.textContent ?? "";
    expect(text).toContain("Classificação Brasileira de Ocupações, do Ministério do Trabalho e Emprego");
    expect(text).toContain("Arquivo do Ministério de 06/06/2025, com 1 ocupações");
    expect(text).toContain("Uma vez por ano");
    expect(sheet()?.querySelector("a")?.getAttribute("href")).toMatch(/^https:\/\/www\.gov\.br\//);
  });

  it("importação: conferir mostra o que muda sem gravar; só o segundo clique grava", async () => {
    await mountPage();
    await click("Importar CBO");
    await click("Conferir");
    expect(h.error).toHaveBeenLastCalledWith("Escolha os dois arquivos: ocupações e sinônimos.");
    await choose("Ocupações", "cbo2002-ocupacao.csv", "CODIGO;TITULO\r\n782510;Motorista de caminhão\r\n");
    await choose("Sinônimos", "cbo2002-sinonimo.csv", "CODIGO;TITULO\r\n782510;Carreteiro\r\n");
    await click("Conferir");
    expect(calls("import_backoffice_profession_types")).toHaveLength(0);
    await fill(document.querySelector("#cbo-version"), "2026-06-01");
    await click("Conferir");
    const items = [{ code: "782510", name: "Motorista de caminhão", synonyms: ["Carreteiro"] }];
    expect(calls("import_backoffice_profession_types")).toEqual([{ p_version: "2026-06-01", p_items: items, p_save: false }]);
    expect(sheet()?.textContent).toContain("Nada foi gravado ainda");
    expect(sheet()?.textContent).toContain("Datilógrafo");
    await click("Importar");
    expect(calls("import_backoffice_profession_types")[1]).toEqual({ p_version: "2026-06-01", p_items: items, p_save: true });
    expect(h.success).toHaveBeenCalledWith("Lista da CBO de 01/06/2026 importada.");
    expect(sheet()).toBeNull();
  });

  it("trocar o arquivo ou a data depois de conferir pede nova conferência", async () => {
    await mountPage();
    await click("Importar CBO");
    await choose("Ocupações", "a.csv", "CODIGO;TITULO\n782510;Motorista de caminhão");
    await choose("Sinônimos", "b.csv", "CODIGO;TITULO\n782510;Carreteiro");
    await fill(document.querySelector("#cbo-version"), "2026-06-01");
    await click("Conferir");
    await fill(document.querySelector("#cbo-version"), "2026-06-02");
    expect(button("Importar")).toBeUndefined();
    await click("Conferir");
    await choose("Ocupações", "c.csv", "CODIGO;TITULO\n782510;Outro nome");
    expect(button("Importar")).toBeUndefined();
    expect(calls("import_backoffice_profession_types").every((c) => c.p_save === false)).toBe(true);
  });

  it("arquivo de outro tipo é recusado na escolha", async () => {
    await mountPage();
    await click("Importar CBO");
    await choose("Ocupações", "planilha.csv", "NOME;VALOR\nx;1");
    expect(h.error).toHaveBeenLastCalledWith("Este não é um arquivo da CBO. Escolha o cbo2002-ocupacao.csv.");
    expect(sheet()?.textContent).not.toContain("planilha.csv");
  });

  it("nova profissão vai com os sinônimos, um por linha; nome repetido mostra o aviso em português", async () => {
    await mountPage();
    await click("Nova profissão");
    await fill(document.querySelector("#profession-name"), " Diarista ");
    const area = document.querySelector("#profession-synonyms");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "Faxineira\n\n Arrumadeira ");
      area?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "name_in_use" } });
    await click("Cadastrar");
    expect(calls("create_backoffice_profession_type")).toEqual([{ p_name: "Diarista", p_synonyms: ["Faxineira", "Arrumadeira"], p_is_featured: false }]);
    expect(h.error).toHaveBeenLastCalledWith("Já existe uma profissão com este nome.");
  });

  it("a edição mostra quem cadastrou e quem alterou", async () => {
    await mountPage();
    await click("Editar");
    expect(sheet()?.textContent).toMatch(/Cadastrado em 30\/12\/2026.*na carga inicial.*Alterado em 30\/12\/2026/);
  });

  it("quem não é admin não vê botão de alterar nem de importar", async () => {
    h.role = "viewer";
    await mountPage();
    for (const text of ["Importar CBO", "Nova profissão", "Editar", "Inativar"]) expect(button(text)).toBeUndefined();
    expect(button("Sobre a lista")).toBeDefined();
  });
});

describe("profissões no banco (baseline e carga inicial)", () => {
  const sql = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8").replace(/\r/g, "");
  const functions = RPC_CATALOG.filter((rpc) => rpc.name.includes("profession_type"));

  it("a jornada só pelo db_edge_worker; o backoffice só por authenticated e só admin", () => {
    expect(functions).toHaveLength(6);
    for (const { name } of functions) {
      const role = name === "get_profession_types" ? "db_edge_worker" : "authenticated";
      const granted = [...sql.matchAll(new RegExp(`GRANT ALL ON FUNCTION "public"."${name}"\\([^)]*\\) TO "(\\w+)"`, "g"))].map((m) => m[1]);
      expect(granted, name).toEqual([role]);
      expect(sql, name).toMatch(new RegExp(`REVOKE ALL ON FUNCTION "public"."${name}"\\([^)]*\\) FROM PUBLIC;`));
      const start = sql.indexOf(`CREATE OR REPLACE FUNCTION "public"."${name}"`);
      const body = sql.slice(start, sql.indexOf("$function$;", start));
      expect(body).toContain("SECURITY DEFINER");
      expect(body).toContain("SET search_path TO 'public', 'pg_temp'");
      if (role === "authenticated") expect(body).toMatch(/current_backoffice_actor\(\);\s+if v_actor\.role is null or v_actor\.role != 'admin' then\s+raise exception 'forbidden'/);
    }
  });

  it("ninguém tem permissão direta na tabela", () => {
    expect(sql).not.toMatch(/GRANT [^;]+ ON (TABLE|SEQUENCE) "public"\."profession_types/);
  });

  it("a carga inicial tem código de 6 números sem repetir e as cadastradas à mão marcadas, tudo com os campos de controle", () => {
    const seed = readFileSync("supabase/seed_professions.sql", "utf8");
    const codes = [...seed.matchAll(/^\('(\d{6})', '/gm)].map((m) => m[1]);
    expect(codes).toHaveLength(2694);
    expect(new Set(codes).size).toBe(codes.length);
    for (const name of ["Do lar", "Aposentado", "Pensionista", "Estudante", "Empresário", "Autônomo", "Servidor público", "Motorista de aplicativo", "Designer de jogos eletrônicos"]) {
      expect(seed).toContain(`('${name}', `);
    }
    expect(seed).toMatch(/select n\.name, n\.synonyms, true, n\.is_featured, 'seed', 'seed'/);
    expect(seed.match(/'2025-06-06', 'seed', 'seed'\)/g)).toHaveLength(2694);
    expect(sql).toMatch(/"created_at" [^\n]+\n\s+"updated_at" [^\n]+\n\s+"created_by" "text",\n\s+"updated_by" "text",\n\s+CONSTRAINT "profession_types/);
  });
});
