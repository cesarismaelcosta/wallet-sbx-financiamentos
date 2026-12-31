/**
 * @fileoverview Testes da condição escolhida na simulação da FlowCredi.
 * @path src/test/flowcredi-balcao.test.ts
 *
 * Imóveis: uma condição por banco, a Taxa Balcão (sem Balcão, a menor taxa), sempre a primeira da lista.
 * Home Equity: todas as condições ficam selecionadas.
 * Serviços externos simulados; não grava no banco nem chama a FlowCredi.
 *
 * Histórico:
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: a condição escolhida vem primeiro na lista; simula o `logError` e o cliente do Supabase (v119).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));

/** Condição devolvida pela FlowCredi (mesmo banco e prazo): só mudam o produto e a taxa ao ano. */
const item = (id: string, produto: string, rate: number) => ({
  tipoCredito: "Financiamento", idProduto: id, produto, banco: "Banco Teste",
  seguradora: { id: "seguro", nomeProduto: "Seguro", nomeSeguradora: "Seguradora" },
  primeiraParcela: 2000, ultimaParcela: 1000, amortizacao: 1000, juros: 1000,
  dfi: 0, mip: 0, tac: 0, rendaMinima: 6000, valorFinanciado: 100000,
  valorSubsidio: 0, valorEntrada: 50000, taxaJurosMensal: 1,
  taxaJurosAnual: rate, prazo: 120, tabela: "SAC", uf: "SP", regiao: "Sudeste",
});

/** Roda `simulateConditions` com a FlowCredi respondendo `items`. `showAll`: Home Equity, que mantém todas as condições. */
async function run(items: ReturnType<typeof item>[], showAll = false) {
  vi.stubGlobal("Deno", { env: { get: () => "test-only-token" } });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify(body.retornarParcelas
      ? items.filter((row) => row.idProduto === body.idProduto)
      : items), { status: 200 });
  }));
  const servicePath = "../../supabase/functions/financial-gateway/flowcredi-service.ts";
  const { simulateConditions } = await import(/* @vite-ignore */ servicePath);
  return simulateConditions({ valorImovel: 150000, valorFinanciado: 100000,
    prazo: 120, dataNascimento: "1990-01-01", tipoCredito: showAll ? "CGI" : "Financiamento" }, { showAll });
}

/** Produto da condição e se ela foi a escolhida, na ordem da lista. */
const escolha = (row: { is_selected: boolean; details: { idProduto: string } }) => [row.details.idProduto, row.is_selected];

afterEach(() => vi.unstubAllGlobals());

describe("seleção FlowCredi", () => {
  it("prioriza Taxa Balcão mesmo com taxa maior", async () => {
    const result = await run([item("relacionamento", "Relacionamento", 8), item("balcao", "Taxa Balcão", 12)]);
    expect(result.consults.map(escolha)).toEqual([["balcao", true], ["relacionamento", false]]);
  });
  it("seleciona menor taxa quando não há Balcão", async () => {
    const result = await run([item("alta", "Padrão", 12), item("baixa", "Relacionamento", 8)]);
    expect(result.consults.map(escolha)).toEqual([["baixa", true], ["alta", false]]);
  });
  it("mantém todas as condições selecionadas no Home Equity", async () => {
    const result = await run([item("padrao", "Padrão", 8), item("balcao", "Taxa Balcão", 12)], true);
    expect(result.consults.map((row: { is_selected: boolean }) => row.is_selected)).toEqual([true, true]);
    expect(result.count).toBe(2);
  });
});