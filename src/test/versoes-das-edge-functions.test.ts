// @vitest-environment node
/**
 * @fileoverview Testes das bibliotecas externas das Edge Functions: versão exata, num lugar só
 * @path src/test/versoes-das-edge-functions.test.ts
 *
 * Toda biblioteca externa fica em `supabase/functions/_shared/deps/`, um arquivo por biblioteca, com a versão exata. Sem isso,
 * a função pega a versão mais nova a cada publicação, sem teste. Só lê os arquivos do projeto. Sem rede.
 *
 * Histórico:
 * - 29/12/2026: criação (v195).
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = "supabase/functions";
const DEPS = `${ROOT}/_shared/deps/`;
/** Endereço de biblioteca externa entre aspas: `https:`, `http:`, `jsr:` ou `npm:`, em `import`, `export` ou `import()`. */
const EXTERNAL = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']((?:https?|jsr|npm):[^"']+)["']/g;
/** Versão exata: `@` (ou `@v`) seguido de três números, sem `^`, `~` nem versão pela metade. */
const EXACT = /@v?\d+\.\d+\.\d+(?=\/|$)/;

/** Todos os arquivos das Edge Functions com a extensão pedida, com barra normal no caminho. */
const files = (extension: string) =>
  readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .map((file) => `${ROOT}/${file.replaceAll("\\", "/")}`)
    .filter((file) => file.endsWith(extension));
/** Endereços externos importados pelo arquivo. */
const externals = (file: string) => [...readFileSync(file, "utf8").matchAll(EXTERNAL)].map((m) => m[1]);

describe("bibliotecas externas das Edge Functions", () => {
  it("o padrão reconhece os jeitos de importar e a versão exata", () => {
    const code = 'import a from "npm:a@1";\nexport { b } from \'jsr:@x/b@1.2.3\';\nimport "https://c/c.ts";\nawait import("npm:d");\nimport e from "./e.ts";';
    expect([...code.matchAll(EXTERNAL)].map((m) => m[1])).toEqual(["npm:a@1", "jsr:@x/b@1.2.3", "https://c/c.ts", "npm:d"]);
    for (const ok of ["npm:a@1.2.3", "https://deno.land/x/jose@v4.15.5/index.ts", "jsr:@std/encoding@1.0.11/base64"]) expect(ok).toMatch(EXACT);
    for (const bad of ["npm:a", "npm:a@1", "https://esm.sh/@supabase/supabase-js@2", "jsr:@std/encoding@^1.0.11", "jsr:@std/encoding/base64"]) expect(bad).not.toMatch(EXACT);
  });

  it("nenhuma função importa biblioteca externa fora de _shared/deps", () => {
    const code = files(".ts").filter((file) => !file.startsWith(DEPS));
    expect(code.length).toBeGreaterThan(60);
    expect(code.flatMap((file) => externals(file).map((url) => `${file}: ${url}`))).toEqual([]);
  });

  it("nenhum deno.json traz biblioteca", () => {
    for (const file of files("deno.json")) expect(JSON.parse(readFileSync(file, "utf8")).imports ?? {}, file).toEqual({});
  });

  it("em _shared/deps, cada arquivo tem uma biblioteca só, com a versão exata", () => {
    const deps = files(".ts").filter((file) => file.startsWith(DEPS));
    expect(deps.map((file) => file.slice(DEPS.length)).sort()).toEqual(["encoding.ts", "http.ts", "jose.ts", "nodemailer.ts", "postgres.ts", "supabase.ts"]);
    for (const file of deps) {
      const urls = new Set(externals(file));
      expect(urls.size, file).toBe(1);
      for (const url of urls) expect(url, file).toMatch(EXACT);
    }
  });
});
