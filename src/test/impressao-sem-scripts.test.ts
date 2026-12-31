/**
 * @fileoverview Testes da impressão: leva os estilos da página e deixa os scripts de fora
 * @path src/test/impressao-sem-scripts.test.ts
 *
 * Histórico:
 * - 30/12/2026: criação (v208).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { printHead } from "@/lib/print-head";

describe("cabeçalho copiado para a impressão", () => {
  afterEach(() => { document.head.innerHTML = ""; });

  it("leva estilos e fontes, sem nenhum script, e não mexe na página aberta", () => {
    document.head.innerHTML = '<link rel="stylesheet" href="/a.css"><style>p{margin:0}</style><script>1</script><script src="/b.js"></script>';
    expect(printHead()).toBe('<link rel="stylesheet" href="/a.css"><style>p{margin:0}</style>');
    expect(document.head.querySelectorAll("script")).toHaveLength(2);
  });

  it("nenhuma tela copia o cabeçalho da página por conta própria", () => {
    const loose = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !/^test[\\/]/.test(file))
      .filter((file) => readFileSync(join("src", file), "utf8").includes("document.head.innerHTML"));
    expect(loose).toEqual([]);
  });
});
