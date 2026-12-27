// @vitest-environment node
/**
 * @fileoverview Testes do destino da navegação (nunca sai do site), das barras fixas das telas e dos formatos de valor, documento e data
 * @path src/test/navegacao-e-formatos.test.ts
 *
 * Cobre `src/config/routes.ts` (`appPath`, `buildSigninRedirect`) e
 * `src/features/financial-hub/components/shared/formatters.ts` (`BRL`, `formatPercent`, `formatDocument`,
 * `formatDate`). O endereço do site é simulado; não abre tela. Lê também os arquivos das telas do cliente e
 * confere as classes das barras fixas, que não podem andar quando uma lista abre. Barra fixa nova: incluir na lista do teste.
 *
 * Histórico:
 * - 27/12/2026: barras fixas das telas do cliente.
 * - 25/12/2026: criado (estratégia de testes, camadas de segurança e de formatos).
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appPath, buildSigninRedirect, SIGNIN_ROUTE } from "@/config/routes";
import { BRL, formatDate, formatDocument, formatPercent } from "@/features/financial-hub/components/shared/formatters";

/** Troca o espaço especial que o Intl põe depois do "R$" por espaço comum, para comparar. */
const plain = (s: string) => s.replace(/\u00a0/g, " ");

describe("appPath: a navegação fica sempre no nosso site", () => {
  beforeEach(() => vi.stubGlobal("window", { location: { origin: "https://servicosfinanceiros.sbxos.com" } }));
  afterEach(() => vi.unstubAllGlobals());

  it("mantém caminho, parâmetros e âncora de um endereço nosso", () => {
    expect(appPath("/produtos?visit_id=1#topo")).toBe("/produtos?visit_id=1#topo");
    expect(appPath("https://servicosfinanceiros.sbxos.com/accounts/signin?x=1")).toBe("/accounts/signin?x=1");
  });

  it.each([
    ["https://golpe.com/pagar", "/pagar"],
    ["//golpe.com/pagar", "/pagar"],
    ["/\\golpe.com", "/"],
    ["https://servicosfinanceiros.sbxos.com//golpe.com/x", "/golpe.com/x"],
    ["javascript:alert(1)", "/alert(1)"],
    ["data:text/html,<script>alert(1)</script>", "/text/html,<script>alert(1)</script>"],
  ])("endereço de fora %s vira caminho interno %s", (url, esperado) => {
    const destino = appPath(url);
    expect(destino).toBe(esperado);
    expect(destino.startsWith("//")).toBe(false);
    expect(new URL(destino, "https://servicosfinanceiros.sbxos.com").host).toBe("servicosfinanceiros.sbxos.com");
  });
});

describe("buildSigninRedirect", () => {
  it("leva ao login com a página de volta codificada", () => {
    expect(buildSigninRedirect("/produtos/ofertas?categoria=1&uf=SP")).toBe(
      `${SIGNIN_ROUTE}?redirect_uri=%2Fprodutos%2Fofertas%3Fcategoria%3D1%26uf%3DSP`,
    );
  });
});

describe("BRL e formatPercent", () => {
  it("formata em reais com duas casas", () => {
    expect(plain(BRL(1234.5))).toBe("R$ 1.234,50");
    expect(plain(BRL("100000"))).toBe("R$ 100.000,00");
    expect(plain(BRL(0))).toBe("R$ 0,00");
  });

  it("sem valor ou valor inválido mostra travessão", () => {
    expect(BRL(null)).toBe("—");
    expect(BRL(undefined)).toBe("—");
    expect(BRL("")).toBe("—");
    expect(BRL("abc")).toBe("—");
  });

  it("percentual recebe o número já em % (1,99 = 1,99%)", () => {
    expect(plain(formatPercent(1.99))).toBe("1,99%");
    expect(plain(formatPercent("12"))).toBe("12,00%");
    expect(formatPercent(null)).toBe("—");
  });
});

describe("formatDocument", () => {
  it("mascara CPF e CNPJ, com ou sem pontuação na entrada", () => {
    expect(formatDocument("12345678901")).toBe("CPF: 123.456.789-01");
    expect(formatDocument("123.456.789-01")).toBe("CPF: 123.456.789-01");
    expect(formatDocument("12345678000199")).toBe("CNPJ: 12.345.678/0001-99");
  });

  it("documento de outro tamanho aparece como veio; vazio vira travessão", () => {
    expect(formatDocument("123")).toBe("Doc: 123");
    expect(formatDocument(null)).toBe("—");
  });
});

describe("formatDate", () => {
  it("data DD/MM/AAAA e hora HH:MM", () => {
    const r = formatDate("2026-12-25T15:00:00Z");
    expect(r.d).toBe("25/12/2026");
    expect(r.h).toMatch(/^\d{2}:\d{2}$/);
  });

  it("data vazia ou inválida vira travessão", () => {
    expect(formatDate(null)).toEqual({ d: "—", h: "" });
    expect(formatDate("não é data")).toEqual({ d: "—", h: "" });
  });
});

/** Arquivos .tsx de uma pasta e das pastas dentro dela. */
const tsxFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    return entry.isDirectory() ? tsxFiles(path) : entry.name.endsWith(".tsx") ? [path] : [];
  });

describe("telas do cliente: barras fixas paradas com lista ou painel aberto", () => {
  const src = resolve(__dirname, "..");
  const screens = [
    ...tsxFiles(resolve(src, "features/financial-hub")),
    ...tsxFiles(resolve(src, "routes")).filter((path) => !basename(path).startsWith("backoffice")),
  ];
  // Barra: presa no alto ou embaixo, de ponta a ponta. Fundo de tela inteira (`inset-0`) não entra
  const bars = screens.flatMap((path) =>
    [...readFileSync(path, "utf8").matchAll(/className=(?:"|\{`)([^"`]*)/g)]
      .map((m) => ({ file: basename(path), classes: m[1].split(/\s+/) }))
      .filter(({ classes }) => classes.includes("fixed") && (classes.includes("w-full") || classes.includes("inset-x-0"))),
  );

  it("encontra as barras do cabeçalho e a da lista de lotes", () => {
    expect(bars.map((bar) => bar.file).sort()).toEqual(["PanelHeader.tsx", "PanelHeader.tsx", "PanelHeader.tsx", "produtos.ofertas.lazy.tsx"]);
  });

  it("toda barra desconta a barra de rolagem e nenhuma usa a largura inteira", () => {
    for (const { file, classes } of bars) {
      expect(classes, file).toContain("inset-x-0");
      expect(classes, file).toContain("width-before-scroll-bar");
      expect(classes, file).not.toContain("w-full");
    }
  });
});
