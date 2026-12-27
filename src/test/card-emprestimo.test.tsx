/**
 * @fileoverview Testes dos cards de empréstimo (home equity e car equity) da tela Minhas simulações
 * @path src/test/card-emprestimo.test.tsx
 *
 * Cobre `CreditSimulationCard` pelos cards dos dois produtos: valor solicitado, data com hora, linhas da garantia, dado que
 * não foi gravado, "Sem ofertas", resposta dos bancos, "Ver detalhes" carregando e "Simular novamente". O serviço é
 * simulado, sem rede; quem deixa de fora o empréstimo expirado e mascara a placa é a RPC, que não é testada aqui.
 *
 * Histórico:
 * - 27/12/2026: criação, com o card vertical.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoEquitySimulationCard } from "@/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCard";
import { HomeEquitySimulationCard } from "@/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCard";
import type { CreditInfo, CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";

const service = vi.hoisted(() => ({ fetchDetail: vi.fn() }));
vi.mock("@/services/simulation", () => ({ fetchSimulationDetail: service.fetchDetail }));

/** Garantia vazia: cada teste preenche o que precisa. */
const EMPTY: CreditInfo = {
  requested_credit: null, property_type: null, property_city: null, property_state: null, vehicle_year: null, vehicle_state: null,
  vehicle_plate: null, vehicle_own: null, asset_value: null, debt_free: null, debt_amount: null,
};
/** Imóvel quitado. */
const HOUSE: CreditInfo = { ...EMPTY, requested_credit: 600000, property_type: "Casa", property_city: "São Paulo", property_state: "SP", asset_value: 1000000, debt_free: true, debt_amount: 0 };
/** Veículo próprio com saldo devedor. */
const VEHICLE: CreditInfo = { ...EMPTY, requested_credit: 50000, vehicle_year: 2019, vehicle_state: "SP", vehicle_plate: "ABC••23", vehicle_own: true, asset_value: 100000, debt_free: false, debt_amount: 20000 };

/** Simulação de teste, com ofertas e ainda não enviada. O valor financiado é diferente do pedido, de propósito. */
function simulation(overrides: Partial<CustomerSimulation>): CustomerSimulation {
  return {
    id: "s1", created_at: "2026-12-27T00:51:00Z", product_id: 6, product_name: "Home Equity", partner_id: 1, partner_name: "Parceiro",
    status_id: 9, status_name: "Com ofertas", financial_institution: null, requested_value: 1000000, financed_amount: 612000,
    down_payment_amount: null, down_payment_percentage: null, installments: 120, installment_value: 9637.37, last_installment_value: null,
    cet_rate: 1.19, regime: "POS", indexador: "IPCA", amortization_type: null, whatsapp: null, has_detail: true, bank_responses: [],
    credit: HOUSE, offer: null, rules: { simulation_validity_days: 30 }, ...overrides,
  };
}

let root: Root;
let box: HTMLElement;
const again = vi.fn();

/** Desenha o card do produto da simulação. */
async function show(item: CustomerSimulation) {
  const Card = item.product_id === 7 ? AutoEquitySimulationCard : HomeEquitySimulationCard;
  await act(async () => { root.render(<Card simulation={item} onSimulateAgain={again} simulating={false} error={null} />); });
}
/** Linhas do card: rótulo e valor (espaço comum no lugar do que o Intl usa no R$). */
const rows = () => Object.fromEntries([...box.querySelectorAll("dl > div")].map((e) => [e.children[0].textContent, e.children[1].textContent?.replace(/\u00a0/g, " ")]));
/** Texto do card, com espaço comum. */
const text = () => (box.textContent ?? "").replace(/\u00a0/g, " ");
/** Botão com o texto. */
const button = (label: string) => [...box.querySelectorAll("button")].find((b) => b.textContent?.includes(label));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  service.fetchDetail.mockReset();
  again.mockReset();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("card de empréstimo: home equity", () => {
  it("mostra o valor que o cliente pediu, a data com a hora e os dados do imóvel", async () => {
    await show(simulation({}));
    expect(text()).toContain("Valor solicitadoR$ 600.000,00");
    expect(text()).not.toContain("612.000");
    expect(text()).toMatch(/Simulado em \d{2}\/12\/2026 \d{2}:51/);
    expect(rows()).toEqual({
      Parcela: "R$ 9.637,37", "Taxa de juros": "1,19% a.m. + IPCA", "Imóvel": "Casa · São Paulo/SP", "Valor do imóvel": "R$ 1.000.000,00",
      "Situação": "Quitado", "Prazo desejado": "120 meses",
    });
  });

  it("sem ofertas: sem parcela nem taxa, com o valor solicitado e o botão", async () => {
    await show(simulation({ status_id: 10, status_name: "Sem ofertas", has_detail: false }));
    expect(Object.keys(rows())).toEqual(["Imóvel", "Valor do imóvel", "Situação", "Prazo desejado"]);
    expect(text()).toContain("Valor solicitadoR$ 600.000,00");
    expect(button("Ver detalhes")).toBeUndefined();
    expect(button("Simular novamente")).toBeDefined();
  });

  it("enviada: mostra a resposta de cada banco", async () => {
    await show(simulation({ status_id: 11, bank_responses: [{ bank: "Banco A", status_id: 3, status_name: "Em análise" }] }));
    expect(text()).toContain("Enviada para análise · Aguardando");
    expect(rows()["Banco A"]).toBe("Em análise");
  });
});

describe("card de empréstimo: car equity", () => {
  it("mostra veículo, placa mascarada, proprietário e saldo devedor", async () => {
    await show(simulation({ product_id: 7, product_name: "Car Equity", installment_value: null, cet_rate: null, installments: 24, credit: VEHICLE }));
    expect(rows()).toEqual({
      "Veículo": "2019 · SP", Placa: "ABC••23", "Proprietário": "Próprio", "Valor do veículo": "R$ 100.000,00", "Saldo devedor": "R$ 20.000,00", "Prazo desejado": "24 meses",
    });
  });

  it("veículo de terceiro", async () => {
    await show(simulation({ product_id: 7, credit: { ...VEHICLE, vehicle_own: false } }));
    expect(rows()["Proprietário"]).toBe("Terceiro");
  });

  it("dado que não foi gravado não aparece", async () => {
    await show(simulation({ product_id: 7, requested_value: null, installment_value: null, cet_rate: null, installments: null, credit: EMPTY }));
    expect(rows()).toEqual({});
    expect(text()).toContain("Valor solicitadoR$ 612.000,00"); // sem o pedido gravado, o valor da simulação
  });
});

describe("card de empréstimo: ações", () => {
  it("Ver detalhes mostra Carregando enquanto lê o que foi gravado", async () => {
    service.fetchDetail.mockReturnValue(new Promise(() => {}));
    await show(simulation({}));
    expect(button("Ver detalhes →")).toBeDefined();
    await act(async () => { button("Ver detalhes")?.click(); });
    expect(button("Carregando…")?.querySelector(".animate-spin")).not.toBeNull();
    expect(service.fetchDetail).toHaveBeenCalledWith("s1", expect.anything());
  });

  it("Simular novamente chama a tela", async () => {
    await show(simulation({}));
    await act(async () => { button("Simular novamente")?.click(); });
    expect(again).toHaveBeenCalledTimes(1);
  });
});
