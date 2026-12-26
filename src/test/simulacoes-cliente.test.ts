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
 * - 26/12/2026: criado com a tela /produtos/simulacoes.
 */
import { describe, expect, it } from "vitest";
import {
  currentCountsByProduct,
  groupOf,
  isExpired,
  isFactorTableOutdated,
  needsNewSimulation,
  offerValueChanged,
  productsWithTotals,
  tabOf,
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
