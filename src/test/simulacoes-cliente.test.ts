// @vitest-environment node
/**
 * @fileoverview Testes das regras da tela Simulações do cliente e do botão "Minhas simulações" da home
 * @path src/test/simulacoes-cliente.test.ts
 *
 * Cobre `src/features/financial-hub/simulations/simulation-rules.ts`: grupo e abas de cada produto, validade
 * (Expirado), vigência dos fatores do cartão, aviso de valor alterado, contagem de vigentes por produto e a lista
 * de produtos do carrossel. Datas fixas; não abre tela nem chama a rede.
 *
 * Histórico:
 * - 27/12/2026: parcela padrão e tarifa do cartão; banco que aprovou em imóveis.
 * - 27/12/2026: rótulo de todos os status e painel "Ver detalhes" (`savedDetailOf`); telas do cliente sem acesso ao banco.
 * - 26/12/2026: criado com a tela /produtos/simulacoes.
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { savedDetailOf } from "@/features/financial-hub/components/shared/simulations/saved-detail";
import type { FlowConsult } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import {
  approvedBankIndex,
  cardFeePercent,
  currentCountsByProduct,
  defaultInstallment,
  financingStatusLabel,
  groupOf,
  isExpired,
  isFactorTableOutdated,
  needsNewSimulation,
  offerValueChanged,
  productsWithTotals,
  tabOf,
  type CustomerBank,
  type CustomerOffer,
  type CustomerSimulation,
  type PartnerRedirect,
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

/** Simulação de teste: produto, data e regras da rota. */
function simulation(productId: number, createdAt: string, overrides: Partial<CustomerSimulation> = {}): CustomerSimulation {
  return {
    id: `${productId}-${createdAt}`,
    created_at: createdAt,
    product_id: productId,
    product_name: `Produto ${productId}`,
    partner_id: 1,
    partner_name: "Parceiro",
    status_id: 12,
    status_name: "Pré-aprovado",
    financial_institution: null,
    requested_value: null,
    financed_amount: null,
    down_payment_amount: null,
    down_payment_percentage: null,
    installments: 12,
    installment_value: 1000,
    last_installment_value: null,
    cet_rate: null,
    amortization_type: null,
    whatsapp: null,
    offer: productId === 6 || productId === 7 ? null : offer(),
    rules: { simulation_validity_days: 30, payment_factors_valid_from: productId === 8 ? "2026-11-01" : null },
    ...overrides,
  };
}

/** Ida ao parceiro (seguro) de teste. */
function redirect(createdAt: string): PartnerRedirect {
  return { id: createdAt, created_at: createdAt, product_id: 9, product_name: "Seguro Auto", partner_id: 2, partner_name: "MeResolve", page_url: "/seguros/auto", rules: { simulation_validity_days: 30 } };
}

describe("simulações do cliente: grupos e abas", () => {
  it("separa financiamento, cartão, crédito e seguro pelo produto", () => {
    expect([1, 2, 5].map(groupOf)).toEqual(["financing", "financing", "financing"]);
    expect(groupOf(8)).toBe("card");
    expect([6, 7].map(groupOf)).toEqual(["credit", "credit"]);
    expect([9, 10].map(groupOf)).toEqual(["insurance", "insurance"]);
  });

  it("lote aberto ou ainda não conferido vai para Publicadas; fora de negócio, para Encerradas", () => {
    expect(tabOf(simulation(2, "2026-12-20T00:00:00Z"), NOW)).toBe("published");
    expect(tabOf(simulation(2, "2026-12-20T00:00:00Z", { offer: offer({ offer_available: null }) }), NOW)).toBe("published");
    expect(tabOf(simulation(2, "2026-12-20T00:00:00Z", { offer: offer({ offer_available: false }) }), NOW)).toBe("closed");
  });

  it("lote vendido antes da validade vai direto para Encerradas", () => {
    expect(tabOf(simulation(1, "2026-12-25T00:00:00Z", { offer: offer({ offer_available: false }) }), NOW)).toBe("closed");
  });

  it("crédito fica Em andamento até a validade e Expirado depois", () => {
    expect(tabOf(simulation(6, "2026-12-01T00:00:00Z"), NOW)).toBe("active");
    expect(tabOf(simulation(7, "2026-11-20T00:00:00Z"), NOW)).toBe("expired");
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

  it("cartão simulado antes da vigência dos fatores pede nova simulação; depois, não", () => {
    expect(isFactorTableOutdated("2026-10-31T23:00:00Z", "2026-11-01")).toBe(true);
    expect(isFactorTableOutdated("2026-11-02T10:00:00Z", "2026-11-01")).toBe(false);
    expect(needsNewSimulation(simulation(8, "2026-10-15T00:00:00Z"), NOW)).toBe(true);
  });

  it("financiamento publicado e expirado pede nova simulação", () => {
    expect(needsNewSimulation(simulation(2, "2026-11-01T00:00:00Z"), NOW)).toBe(true);
    expect(needsNewSimulation(simulation(2, "2026-12-20T00:00:00Z"), NOW)).toBe(false);
  });
});

describe("simulações do cliente: aviso de valor alterado", () => {
  it("só avisa quando o valor atual é diferente do simulado", () => {
    expect(offerValueChanged(offer({ offer_current_value: 120000 }))).toBe(true);
    expect(offerValueChanged(offer({ offer_current_value: 100000 }))).toBe(false);
    expect(offerValueChanged(offer({ offer_current_value: null }))).toBe(false);
  });
});

describe("simulações do cliente: box azul da home e carrossel", () => {
  it("conta só as vigentes: publicadas sem expirar, crédito em andamento e idas ao parceiro na validade", () => {
    const counts = currentCountsByProduct(
      [
        simulation(2, "2026-12-20T00:00:00Z"),
        simulation(2, "2026-11-01T00:00:00Z"), // expirada
        simulation(2, "2026-12-21T00:00:00Z", { offer: offer({ offer_available: false }) }), // encerrada
        simulation(6, "2026-12-10T00:00:00Z"),
        simulation(6, "2026-10-10T00:00:00Z"), // expirada
      ],
      [redirect("2026-12-24T00:00:00Z"), redirect("2026-10-01T00:00:00Z")],
      NOW,
    );
    expect(counts).toEqual({ 2: 1, 6: 1, 9: 1 });
  });

  it("o carrossel mostra só os produtos que o cliente tem, com o total de cada um", () => {
    const products = productsWithTotals([simulation(8, "2026-12-20T00:00:00Z"), simulation(1, "2026-12-20T00:00:00Z"), simulation(8, "2026-12-21T00:00:00Z")], [redirect("2026-12-24T00:00:00Z")]);
    expect(products.map((p) => [p.productId, p.total])).toEqual([[1, 1], [8, 2], [9, 1]]);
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

  it("tarifa é quanto o total pago passa do valor; sem valor, nula; nunca negativa por centavos", () => {
    expect(cardFeePercent(12 * 2544.19, 25655.7)).toBeCloseTo(19, 2);
    expect(cardFeePercent(26425.37, 25655.7)).toBeCloseTo(3, 2);
    expect(cardFeePercent(3 * 3.33, 10)).toBe(0);
    expect([0, null, undefined].map((v) => cardFeePercent(100, v))).toEqual([null, null, null]);
  });
});

describe("simulações do cliente: banco que aprovou", () => {
  const banks = ["Inter", "Caixa", "Itaú"].map((bank) => ({ bank }) as CustomerBank);
  const respostas = (caixa: number, itau: number) => [
    { bank: "Caixa", status_id: caixa, status_name: null },
    { bank: " ITAU ", status_id: itau, status_name: null },
  ];

  it("aprovada ou adiante: o banco com o mesmo status, sem diferença de acento ou maiúscula", () => {
    expect(approvedBankIndex({ status_id: 1, banks, bank_responses: respostas(1, 2) })).toBe(1);
    expect(approvedBankIndex({ status_id: 1, banks, bank_responses: respostas(2, 1) })).toBe(2);
    expect(approvedBankIndex({ status_id: 5, banks, bank_responses: respostas(5, 3) })).toBe(1);
  });

  it("sem aprovação, sem resposta ou com banco que não foi simulado: -1", () => {
    expect(approvedBankIndex({ status_id: 3, banks, bank_responses: respostas(3, 3) })).toBe(-1);
    expect(approvedBankIndex({ status_id: 1, banks, bank_responses: null })).toBe(-1);
    expect(approvedBankIndex({ status_id: 1, banks: null, bank_responses: respostas(1, 2) })).toBe(-1);
    expect(approvedBankIndex({ status_id: 1, banks, bank_responses: [{ bank: "Bradesco", status_id: 1, status_name: null }] })).toBe(-1);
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
    const { main, options, schedules } = savedDetailOf(list, "Caixa");
    expect(main?.details?.idProduto).toBe("Balcao");
    expect(options.map((o) => o.idProduto)).toEqual(["Balcao", "Prime"]);
    expect(Object.keys(schedules)).toEqual(["Balcao|"]);
  });

  it("crédito: mostra todas as condições; sem nada gravado, não abre", () => {
    expect(savedDetailOf(list, null).options).toHaveLength(3);
    expect(savedDetailOf([], null).main).toBeNull();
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
