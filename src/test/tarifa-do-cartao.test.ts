// @vitest-environment node
/**
 * @fileoverview Testes do cadastro da tarifa do cartão
 * @path src/test/tarifa-do-cartao.test.ts
 *
 * Cobre `src/lib/card-fees.ts` (a rota do cartão só salva com a tarifa de todos os prazos) e confere que a tarifa do seed é
 * a mesma da tabela da página /sbxpay.
 *
 * Histórico:
 * - 27/12/2026: criado com a tarifa cadastrada na rota.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cardFeesError, isCardRoute } from "@/lib/card-fees";

/** Lê um arquivo do repositório. */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("cadastro da tarifa do cartão", () => {
  it("cadastro completo salva; zero é tarifa válida", () => {
    expect(cardFeesError({ payment_fees: { "1": 0, "6": 15, "12": 19.5 } })).toBeNull();
  });

  it("aponta os prazos sem tarifa válida, prazo errado e cadastro vazio", () => {
    expect(cardFeesError({ payment_fees: { "1": 3, "6": null, "12": 19 } })).toContain("Falta em: 6x.");
    expect(cardFeesError({ payment_fees: { "1": NaN, "6": -1, "12": 19 } })).toContain("Falta em: 1x, 6x.");
    expect(cardFeesError({ payment_fees: { "12x": 19, "0": 3, "1.5": 3 } })).toContain("Corrija:");
    for (const rules of [null, undefined, {}, { payment_fees: {} }]) expect(cardFeesError(rules)).toContain("Cadastre");
  });

  it("só a rota do cartão pede tarifa", () => {
    expect(["/parcelamento/cartao", "https://site.com/parcelamento/cartao"].every(isCardRoute)).toBe(true);
    expect(["/financiamentos/veiculos", "", null, undefined].some(isCardRoute)).toBe(false);
  });

  it("a tarifa do seed é a da página /sbxpay, em todos os prazos simulados", () => {
    const bands = [...read("src/routes/sbxpay.lazy.tsx").matchAll(/installments: "(?:\d+x a )?(\d+)x", fee: "([\d,.]+)%"/g)]
      .map((m) => ({ upTo: Number(m[1]), fee: Number(m[2].replace(",", ".")) }));
    expect(bands).toHaveLength(6);
    const seed = read("supabase/seed.sql");
    const fees = JSON.parse(seed.match(/"payment_fees": (\{[^}]+\})/)![1]) as Record<string, number>;
    expect(Object.keys(fees)).toEqual(["1", "3", "6", "12", "15", "18"]);
    expect(fees).toEqual(Object.fromEntries(Object.keys(fees).map((term) => [term, bands.find((b) => Number(term) <= b.upTo)!.fee])));
    expect(seed).not.toContain('"payment_factors"');
  });
});
