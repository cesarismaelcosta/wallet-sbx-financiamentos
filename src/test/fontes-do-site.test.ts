// @vitest-environment node
/**
 * @fileoverview Testes das fontes do site, guardadas em `src/assets/fonts/`
 * @path src/test/fontes-do-site.test.ts
 *
 * Cobre `src/assets/fonts/fonts.css`, `src/lib/fonts.ts` e as listas `--font-*` do `src/index.css`: arquivo que falta, fonte
 * sem licença, texto invisível durante a carga e chamada ao Google Fonts só apareceriam na tela do cliente.
 *
 * Histórico:
 * - 29/12/2026: criação (v177).
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAIN_FONT_LINKS } from "@/lib/fonts";

const DIR = "src/assets/fonts/";
const css = readFileSync(`${DIR}fonts.css`, "utf8");
/** Blocos `@font-face` do arquivo. */
const faces = css.match(/@font-face \{[^}]+\}/g) ?? [];
/** Os que têm arquivo (os outros são as fontes provisórias, do sistema). */
const files = faces.filter((face) => face.includes("url("));

describe("fontes do site", () => {
  it("cada fonte declarada tem o arquivo woff2 e a licença na pasta", () => {
    expect(files).toHaveLength(10);
    for (const face of files) {
      const file = /url\("\.\/([^"]+)"\)/.exec(face)?.[1] ?? "";
      expect(readFileSync(DIR + file).subarray(0, 4).toString("latin1"), file).toBe("wOF2");
      const family = (/font-family: "([^"]+)"/.exec(face)?.[1] ?? "").toLowerCase().replace(/ /g, "-");
      expect(existsSync(`${DIR}${family}-OFL.txt`), family).toBe(true);
    }
  });

  it("o texto aparece enquanto a fonte carrega", () => {
    expect(files.every((face) => face.includes("font-display: swap"))).toBe(true);
  });

  it("cada fonte provisória da lista do site existe, vem do sistema e tem a largura ajustada", () => {
    const lists = readFileSync("src/index.css", "utf8");
    for (const name of ["Inter", "JetBrains Mono", "Instrument Serif"]) {
      expect(lists).toContain(`"${name}", "${name} Fallback"`);
      const fallback = faces.filter((face) => face.includes(`"${name} Fallback"`));
      expect(fallback.length).toBeGreaterThan(0);
      expect(fallback.every((face) => face.includes("local(") && face.includes("size-adjust"))).toBe(true);
    }
  });

  it("nada é pedido ao Google Fonts, e só duas fontes têm prioridade em toda página", () => {
    for (const file of ["src/routes/__root.tsx", "src/index.css", `${DIR}fonts.css`]) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
    expect(MAIN_FONT_LINKS.map((link) => [link.rel, link.as, link.crossOrigin])).toEqual([["preload", "font", "anonymous"], ["preload", "font", "anonymous"]]);
    expect(MAIN_FONT_LINKS.map((link) => /(inter|jetbrains-mono)-latin/.exec(link.href)?.[1])).toEqual(["inter", "jetbrains-mono"]);
  });
});
