/**
 * @vitest-environment node
 * @fileoverview Testes da condição marcada no passo de ofertas (step CHOOSE_CONDITION da financial-gateway)
 * @path src/test/condicao-marcada.test.ts
 *
 * Cobre `chosen-condition.ts`: o que a função aceita do navegador e o que grava. O banco é simulado: aqui se confere que os
 * valores vão como parâmetro (nunca no texto do SQL) e o que a função responde; a instrução foi ensaiada no banco à parte.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */
import { describe, expect, it, vi } from "vitest";
import { readChosenCondition, saveChosenCondition } from "../../supabase/functions/financial-gateway/chosen-condition.ts";

/** Tipo do pedido que a função lê. */
type Thin = Parameters<typeof readChosenCondition>[0];
/** Pedido de teste, como o `pickThin` devolve. */
const thin = (extra: object = {}): Thin =>
  ({ visit_id: "v", visit_update_id: "u", simulation_id: "s1", product_id: 6, step: "CHOOSE_CONDITION", simulation_details: { selected: { banco: "Flow", idProduto: "CGI_PRE_SAC", idSeguradora: "flow_seguros" } }, ...extra }) as Thin;

describe("condição marcada: o que vem do navegador", () => {
  it("home e car equity, com banco e produto; a seguradora é opcional", () => {
    expect(readChosenCondition(thin())).toEqual({ banco: "Flow", idProduto: "CGI_PRE_SAC", idSeguradora: "flow_seguros" });
    expect(readChosenCondition(thin({ product_id: 7, simulation_details: { selected: { banco: "Flow", idProduto: "CGA_PRICE" } } }))?.idSeguradora).toBeNull();
  });

  it("recusa sem simulação, outro produto, campo vazio, longo demais ou que não é texto", () => {
    /** Lê um pedido com esta condição marcada. */
    const selected = (value: object) => readChosenCondition(thin({ simulation_details: { selected: value } }));
    expect(readChosenCondition(thin({ simulation_id: null }))).toBeNull();
    expect(readChosenCondition(thin({ product_id: 1 }))).toBeNull();
    expect(readChosenCondition(thin({ simulation_details: undefined }))).toBeNull();
    expect(selected({ banco: "Flow", idProduto: " " })).toBeNull();
    expect(selected({ banco: "Flow", idProduto: "x".repeat(121) })).toBeNull();
    expect(selected({ banco: "Flow", idProduto: { a: 1 } })).toBeNull();
  });
});

describe("condição marcada: gravação", () => {
  /** Banco simulado: guarda o SQL e os parâmetros e devolve as linhas informadas. */
  const database = (rows: object[]) => vi.fn((_strings: TemplateStringsArray, ..._values: (string | null)[]) => Promise.resolve(rows as Record<string, unknown>[]));
  const chosen = { banco: "Flow'; drop table x; --", idProduto: "CGI_PRE_SAC", idSeguradora: null };

  it("valores do cliente vão como parâmetro, e responde que marcou", async () => {
    const sql = database([{ chosen: false }, { chosen: true }]);
    expect(await saveChosenCondition(sql, "s1", chosen)).toBe(true);
    const [strings, ...values] = sql.mock.calls[0];
    expect(strings.join("?")).not.toContain("drop table");
    expect(values).toContain(chosen.banco);
    expect(values).toContain("s1");
  });

  it("condição que não é da simulação: nada muda e responde que não marcou", async () => {
    expect(await saveChosenCondition(database([]), "s1", chosen)).toBe(false);
  });
});
