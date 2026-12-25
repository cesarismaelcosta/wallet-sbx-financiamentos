// @vitest-environment node
/**
 * @fileoverview Testes do destino da navegação (nunca sai do site) e dos formatos de valor, documento e data
 * @path src/test/navegacao-e-formatos.test.ts
 *
 * Cobre `src/config/routes.ts` (`appPath`, `buildSigninRedirect`) e
 * `src/features/financial-hub/components/shared/formatters.ts` (`BRL`, `formatPercent`, `formatDocument`,
 * `formatDate`). O endereço do site é simulado; não abre tela.
 *
 * Histórico:
 * - 25/12/2026: criado (estratégia de testes, camadas de segurança e de formatos).
 */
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
