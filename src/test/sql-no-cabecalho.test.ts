// @vitest-environment node
/**
 * @fileoverview Testes do SQL das funções do banco no cabeçalho de quem chama (AGENTS.md, "Funções do banco documentadas no código")
 * @path src/test/sql-no-cabecalho.test.ts
 *
 * Lê o baseline (`supabase/migrations`) e os arquivos de `src` e `supabase/functions`:
 * - arquivo que chama uma função do banco tem o corpo completo dela num comentário do próprio arquivo;
 * - função descrita em comentário existe no baseline e tem o mesmo corpo. As explicações do SQL (`--`) podem ser diferentes.
 * Só compara texto do projeto: não prova o que está no banco de um ambiente. Sem rede.
 *
 * Ficam de fora os arquivos que só citam nomes de função, sem chamar: testes, tipos gerados, catálogo das RPCs e guias do
 * Sandbox. Na Ajuda do Sandbox vale só a chamada `.rpc(...)`, porque o texto dela cita funções como exemplo.
 *
 * Histórico:
 * - 31/12/2026: criação. 40 chamadas estavam só com nome e resumo, contra o AGENTS.md (v228).
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Pasta do arquivo que cria o banco. */
const MIGRATIONS = "supabase/migrations";
/** Arquivos que citam nomes de função sem chamar. */
const ONLY_NAMES = ["src/test/", "src/integrations/supabase/types.ts", "src/lib/sandbox-rpc-catalog.ts", "src/lib/sandbox-call-guides.ts"];
/** Ajuda do Sandbox: só conta a chamada `.rpc(...)`. */
const HELP = "src/routes/backoffice.sandbox_.help.lazy.tsx";

/** Início de uma função do banco até o fim do corpo: [1] nome, [3] corpo. */
const FUNCTION_SQL = /create\s+(?:or\s+replace\s+)?function\s+"?public"?\."?(\w+)"?\s*\([^$;]*?(\$\w*\$)([\s\S]*?)\2/gi;
/** Comentário de bloco que começa no início da linha (`image/*` dentro de um texto não conta). */
const BLOCK_COMMENT = /^[ \t]*\{?\/\*[\s\S]*?\*\//gm;
/** Comentário de linha inteira. */
const LINE_COMMENT = /^[ \t]*\/\/.*$/gm;

/** Corpo sem os comentários do SQL (`--`), espaços, aspas de nome e diferença de maiúsculas, para comparar só o código. */
const compact = (text: string) => text.replace(/--[^\n]*/g, "").replace(/["\s]/g, "").toLowerCase();

/** Corpos de cada função do baseline (mais de um quando o nome se repete com outros parâmetros). */
const bodies = new Map<string, string[]>();
for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql"))) {
  for (const match of readFileSync(`${MIGRATIONS}/${file}`, "utf8").matchAll(FUNCTION_SQL)) {
    bodies.set(match[1], [...(bodies.get(match[1]) ?? []), compact(match[3])]);
  }
}

/** Código do projeto: caminho, comentários (sem o ` * ` da margem) e código sem comentários. */
const files = ["src", "supabase/functions"]
  .flatMap((root) => readdirSync(root, { recursive: true, encoding: "utf8" }).map((name) => `${root}/${name.replace(/\\/g, "/")}`))
  .filter((path) => /\.tsx?$/.test(path) && !path.includes("/node_modules/") && !ONLY_NAMES.some((skip) => path.startsWith(skip)))
  .map((path) => {
    const text = readFileSync(path, "utf8");
    return {
      path,
      comments: (text.match(BLOCK_COMMENT) ?? []).join("\n").replace(/^[ \t]*\* ?/gm, ""),
      code: text.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, ""),
    };
  });

/** Funções do banco que o código chama: `.rpc("nome")`, `public.nome(` no SQL ou o nome passado como texto. */
function calledFunctions(path: string, code: string): string[] {
  const pattern = path === HELP ? /\.rpc\(\s*["'`](\w+)["'`]/g : /(?:["'`]|\bpublic\.)(\w+)(?=["'`]|\s*\()/g;
  return [...new Set([...code.matchAll(pattern)].map((match) => match[1]))].filter((name) => bodies.has(name));
}

/** Chamadas sem o corpo completo no comentário do próprio arquivo. */
function missingSql(path: string, comments: string, code: string): string[] {
  const names = calledFunctions(path, code);
  if (names.length === 0) return [];
  const text = compact(comments);
  return names.filter((name) => !bodies.get(name)!.some((body) => text.includes(body))).map((name) => `${path}: ${name}`);
}

describe("SQL das funções do banco no cabeçalho de quem chama", () => {
  it("todo arquivo que chama uma função do banco tem o SQL completo dela", () => {
    const calls = files.reduce((sum, file) => sum + calledFunctions(file.path, file.code).length, 0);
    expect(calls).toBeGreaterThan(100);
    expect(files.flatMap((file) => missingSql(file.path, file.comments, file.code))).toEqual([]);
  });

  it("toda função escrita em comentário existe no baseline, com o mesmo corpo", () => {
    const different = files.flatMap((file) =>
      [...file.comments.matchAll(FUNCTION_SQL)]
        .filter((match) => !bodies.get(match[1])?.includes(compact(match[3])))
        .map((match) => `${file.path}: ${match[1]}`),
    );
    expect(different).toEqual([]);
  });

  it("acusa a chamada que só tem nome e resumo", () => {
    const code = "const [row] = await sql`select public.get_partner_product_names() as result`;";
    const summary = "get_partner_product_names() -> jsonb { partners, products }";
    expect(missingSql("supabase/functions/exemplo.ts", summary, code)).toEqual(["supabase/functions/exemplo.ts: get_partner_product_names"]);
  });
});
