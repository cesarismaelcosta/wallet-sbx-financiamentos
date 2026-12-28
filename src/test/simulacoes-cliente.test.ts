// @vitest-environment node
/**
 * @fileoverview Testes das regras da tela Simulações do cliente e do botão "Minhas simulações" da home
 * @path src/test/simulacoes-cliente.test.ts
 *
 * Cobre `src/features/financial-hub/simulations/simulation-rules.ts`: grupo de cada produto, validade (Expirado),
 * vigência das tarifas do cartão, aviso de valor alterado e as contas sobre as quantidades que o banco devolve (seção,
 * aba e vigentes da home). A aba de cada simulação é decidida na RPC. Datas fixas; não abre tela nem chama a rede.
 *
 * Histórico:
 * - 28/12/2026: seguros com uma aba por produto, pedidos um por vez.
 * - 28/12/2026: nomes do `flow` da URL e o nome usado pelo botão da home em cada produto.
 * - 27/12/2026: abas de empréstimo por produto e detalhe aberto na opção marcada; os testes do banco que aprovou em imóveis
 *   passaram para `card-imoveis.test.tsx`.
 * - 27/12/2026: crédito só com a aba Em andamento.
 * - 27/12/2026: as abas passaram para a RPC; testes de `totalOf`, `firstTabWithItems` e `currentCountsByProduct`.
 * - 27/12/2026: a tarifa do cartão passou para `cartao-e-limites.test.ts` (quem calcula é a financial-gateway).
 * - 27/12/2026: parcela padrão e tarifa do cartão; banco que aprovou em imóveis.
 * - 27/12/2026: ordem das opções do painel "Ver detalhes" igual à das caixas do card.
 * - 27/12/2026: rótulo de todos os status e painel "Ver detalhes" (`savedDetailOf`); telas do cliente sem acesso ao banco.
 * - 26/12/2026: criado com a tela /produtos/simulacoes.
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { savedDetailOf } from "@/features/financial-hub/components/shared/simulations/saved-detail";
import { optionsFromConditions } from "@/features/financial-hub/components/shared/simulations/condition-options";
import type { FlowCondition, FlowConsult } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import {
  currentCountsByProduct,
  defaultInstallment,
  firstTabWithItems,
  flowOfProduct,
  financingStatusLabel,
  groupOf,
  isExpired,
  isFeeTableOutdated,
  isTabPerProduct,
  offerValueChanged,
  productsOfFlow,
  requestGroupsOf,
  tabsOf,
  TABS_BY_GROUP,
  totalOf,
  type CustomerOffer,
  type SimulationCount,
} from "@/features/financial-hub/simulations/simulation-rules";

/** "Agora" fixo dos testes. */
const NOW = new Date("2026-12-26T12:00:00Z");

/** Lote de teste (aberto, sem valor novo). */
function offer(overrides: Partial<CustomerOffer> = {}): CustomerOffer {
  return {
    offer_id: "555",
    offer_description: "Lote de teste",
    offer_value: 100000,
    offer_current_value: null,
    offer_available: true,
    offer_checked_at: null,
    event_description: null,
    event_end_date: null,
    photos: null,
    ...overrides,
  };
}

/** Quantidades de teste, como a RPC devolve: Veículos em dois produtos, crédito em andamento, seguro e um sem produto. */
const COUNTS: SimulationCount[] = [
  { product_id: 2, tab: "published", total: 3, current: 2 },
  { product_id: 2, tab: "closed", total: 5, current: 0 },
  { product_id: 5, tab: "published", total: 1, current: 1 },
  { product_id: 6, tab: "active", total: 4, current: 4 },
  { product_id: 9, tab: "all", total: 2, current: 1 },
  { product_id: null, tab: "published", total: 7, current: 7 },
];

describe("simulações do cliente: flow da URL", () => {
  it("cada produto tem um nome, e o nome abre no próprio produto", () => {
    expect([8, 2, 5, 1, 6, 7, 9].map(flowOfProduct)).toEqual(["Cartão", "Veículos", "Veículos", "Imóveis", "Home Equity", "Car Equity", "Seguros"]);
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) expect(productsOfFlow(flowOfProduct(id))).toContain(id);
  });
  it("sem nome, nome desconhecido ou número: nenhum produto", () => {
    for (const flow of [undefined, "", "Barcos", 8, "constructor"]) expect(productsOfFlow(flow)).toEqual([]);
  });
});

describe("simulações do cliente: grupos e abas", () => {
  it("separa financiamento, cartão, crédito e seguro pelo produto", () => {
    expect([1, 2, 5].map(groupOf)).toEqual(["financing", "financing", "financing"]);
    expect(groupOf(8)).toBe("card");
    expect([6, 7].map(groupOf)).toEqual(["credit", "credit"]);
    expect([9, 10].map(groupOf)).toEqual(["insurance", "insurance"]);
  });

  it("soma a seção inteira ou uma aba, com todos os produtos dela", () => {
    expect(totalOf(COUNTS, [2, 3, 4, 5])).toBe(9);
    expect(totalOf(COUNTS, [2, 3, 4, 5], "published")).toBe(4);
    expect(totalOf(COUNTS, [2, 3, 4, 5], "expired")).toBe(0);
    expect(totalOf(COUNTS, [1])).toBe(0);
  });

  it("a seção abre na primeira aba com simulação; vazia, na primeira do grupo", () => {
    expect(firstTabWithItems(COUNTS, [2, 3, 4, 5])).toBe("published");
    expect(firstTabWithItems(COUNTS, [6, 7])).toBe("active");
    expect(TABS_BY_GROUP.credit.map((t) => t.key)).toEqual(["active"]);
    expect(firstTabWithItems(COUNTS, [9, 10])).toBe("all");
    expect(firstTabWithItems([], [6, 7])).toBe("active");
  });

  it("empréstimos: uma aba por produto que o cliente tem; os outros, por situação", () => {
    const both: SimulationCount[] = [...COUNTS, { product_id: 7, tab: "active", total: 2, current: 2 }];
    expect(tabsOf(both, [6, 7]).map((t) => [t.label, t.product, t.total])).toEqual([["Home Equity", 6, 4], ["Car Equity", 7, 2]]);
    expect(tabsOf(COUNTS, [6, 7]).map((t) => t.label)).toEqual(["Home Equity"]);
    expect(tabsOf(COUNTS, [2, 3, 4, 5]).map((t) => [t.label, t.product, t.total])).toEqual([["Publicadas", null, 4], ["Expiradas", null, 0], ["Encerradas", null, 5]]);
  });

  it("seguros: uma aba por produto que o cliente tem, pedidos um por vez", () => {
    const both: SimulationCount[] = [...COUNTS, { product_id: 10, tab: "all", total: 1, current: 1 }];
    expect(tabsOf(both, [9, 10]).map((t) => [t.label, t.product, t.total])).toEqual([["Seguro Auto", 9, 2], ["Seguro Residencial", 10, 1]]);
    expect(tabsOf(COUNTS, [9, 10]).map((t) => t.label)).toEqual(["Seguro Auto"]);
    expect(requestGroupsOf([9, 10], 10)).toEqual([[10], [9]]);
    expect([1, 5, 8, 6, 7, 9, 10].map(isTabPerProduct)).toEqual([false, false, false, true, true, true, true]);
  });

  it("empréstimos: pede um produto por vez, o da URL primeiro; os outros, a seção inteira", () => {
    expect(requestGroupsOf([6, 7])).toEqual([[6], [7]]);
    expect(requestGroupsOf([6, 7], 7)).toEqual([[7], [6]]);
    expect(requestGroupsOf([6, 7], 8)).toEqual([[6], [7]]);
    expect(requestGroupsOf([2, 3, 4, 5], 5)).toEqual([[2, 3, 4, 5]]);
  });
});

describe("simulações do cliente: validade e vigência", () => {
  it("expira só depois dos dias da validade da rota", () => {
    expect(isExpired("2026-11-26T12:00:00Z", 30, NOW)).toBe(false);
    expect(isExpired("2026-11-26T11:59:00Z", 30, NOW)).toBe(true);
  });

  it("sem validade na rota, não expira", () => {
    expect(isExpired("2020-01-01T00:00:00Z", null, NOW)).toBe(false);
  });

  it("cartão simulado antes da vigência das tarifas pede nova simulação; depois, não", () => {
    expect(isFeeTableOutdated("2026-10-31T23:00:00Z", "2026-11-01")).toBe(true);
    expect(isFeeTableOutdated("2026-11-02T10:00:00Z", "2026-11-01")).toBe(false);
  });
});

describe("simulações do cliente: aviso de valor alterado", () => {
  it("só avisa quando o valor atual é diferente do simulado", () => {
    expect(offerValueChanged(offer({ offer_current_value: 120000 }))).toBe(true);
    expect(offerValueChanged(offer({ offer_current_value: 100000 }))).toBe(false);
    expect(offerValueChanged(offer({ offer_current_value: null }))).toBe(false);
  });
});

describe("simulações do cliente: botão da home", () => {
  it("soma só as vigentes de cada produto; sem vigente ou sem produto, fica fora", () => {
    expect(currentCountsByProduct(COUNTS)).toEqual({ 2: 2, 5: 1, 6: 4, 9: 1 });
    expect(currentCountsByProduct([])).toEqual({});
  });
});

describe("simulações do cliente: status no card", () => {
  it("todos os status do cadastro têm rótulo", () => {
    expect(financingStatusLabel(9, "Com ofertas")).toBe("Consulta condições · Não enviada");
    expect(financingStatusLabel(12, "Pré-aprovado")).toBe("Aprovada");
    expect(financingStatusLabel(13, "Negado")).toBe("Sem oferta aprovada");
    for (const [id, name] of [[0, "Pendente envio"], [4, "Com pendência"], [5, "Contrato assinado"], [6, "Paga"], [7, "Cancelada"], [8, "Falha"], [10, "Sem ofertas"], [14, "Em formalização"]] as const) {
      expect(financingStatusLabel(id, name)).toBe(name);
    }
    expect(financingStatusLabel(null, null)).toBeNull();
  });
});

describe("simulações do cliente: parcelas do cartão", () => {
  it("abre na Parcela Padrão da rota; sem ela ou fora dos prazos simulados, no maior prazo", () => {
    const prazos = [1, 3, 6, 12, 15, 18];
    expect(defaultInstallment(prazos, 12)).toBe(12);
    expect([undefined, null, 0, 48].map((v) => defaultInstallment(prazos, v))).toEqual([18, 18, 18, 18]);
    expect(defaultInstallment([], 12)).toBe(0);
  });
});

describe("simulações do cliente: Ver detalhes", () => {
  /** Condição gravada de teste. */
  const consult = (banco: string, idProduto: string, taxa: number, extra: Partial<FlowConsult> = {}) =>
    ({ status_id: 9, is_selected: false, details: { banco, idProduto, produto: idProduto, taxaJurosAnual: taxa, primeiraParcela: 1 }, ...extra }) as FlowConsult;
  const list = [
    consult("Caixa", "Prime", 9),
    consult("Caixa", "Balcao", 12, { is_selected: true, installment_schedule: [{ parcela: 1 }] as FlowConsult["installment_schedule"] }),
    consult("Itaú", "Balcao", 11, { is_selected: true }),
  ];

  it("imóveis: abre na condição exibida do banco escolhido, com as outras do mesmo banco", () => {
    const { main, options, schedules } = savedDetailOf(list, "Caixa", "mortgage");
    expect(main?.details?.idProduto).toBe("Balcao");
    expect(options.map((o) => o.idProduto)).toEqual(["Balcao", "Prime"]);
    expect(Object.keys(schedules)).toEqual(["Balcao|"]);
  });

  it("crédito: mostra todas as condições; sem nada gravado, não abre", () => {
    expect(savedDetailOf(list, null, "mortgage").options).toHaveLength(3);
    expect(savedDetailOf([], null, "mortgage").main).toBeNull();
    // Home e Car Equity: abre na opção marcada no card; sem ela entre as gravadas, na exibida
    expect(savedDetailOf(list, null, "home_equity", "Prime").main?.details?.idProduto).toBe("Prime");
    expect(savedDetailOf(list, null, "home_equity", "Outro").main?.details?.banco).toBe("Caixa");
  });

  it("home e car equity: as opções do painel na mesma ordem das caixas do card", () => {
    /** Condição de equity com tabela, regime e taxa ao mês. */
    const equity = (idProduto: string, tabela: "SAC" | "PRICE", interestRegime: string, taxaJurosMensal: number) =>
      ({ status_id: 9, is_selected: true, details: { banco: "", idProduto, produto: idProduto, tabela, interestRegime, taxaJurosMensal, taxaJurosAnual: taxaJurosMensal * 12, primeiraParcela: 1, prazo: 180 } }) as FlowConsult;
    const gravadas = [
      equity("pos-price", "PRICE", "POS", 1.29),
      equity("pre-price", "PRICE", "PRE", 1.59),
      equity("pre-sac", "SAC", "PRE", 1.49),
      equity("pos-sac", "SAC", "POS", 1.39),
    ];
    for (const [product, order] of [
      ["home_equity", ["pos-sac", "pre-sac", "pos-price", "pre-price"]],
      ["auto_equity", ["pos-price", "pos-sac", "pre-sac", "pre-price"]],
    ] as const) {
      const panel = savedDetailOf(gravadas, null, product).options.map((o) => o.idProduto);
      const boxes = optionsFromConditions(gravadas.map((c) => c.details as FlowCondition), product, 180).map((o) => o.id);
      expect(panel).toEqual(order);
      expect(panel).toEqual(boxes);
    }
  });
});

describe("telas do cliente: sem acesso direto ao banco", () => {
  it("nenhum arquivo da área do cliente chama RPC, tabela ou storage (só Edge Functions)", () => {
    /** Arquivos de código de uma pasta, com as subpastas. */
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(resolve(dir, e.name)) : /\.tsx?$/.test(e.name) ? [resolve(dir, e.name)] : []));
    const src = resolve(__dirname, "..");
    const customer = [
      ...files(resolve(src, "features/financial-hub")).filter((f) => !f.endsWith("PanelFlowcredi.tsx")), // só o backoffice usa
      ...files(resolve(src, "services")),
      ...files(resolve(src, "routes")).filter((f) => /[\\/](produtos|emprestimos|financiamentos|parcelamento|seguros|sbxpay|accounts)[^\\/]*$/.test(f)),
    ];
    expect(customer.length).toBeGreaterThan(50);
    const direct = customer.filter((f) => /supabase\s*\.\s*(rpc|from|storage)\b/.test(readFileSync(f, "utf8")));
    expect(direct).toEqual([]);
  }, 30_000); // lê mais de 50 arquivos do disco
});
