/**
 * @fileoverview Testes dos cards de empréstimo (home equity e car equity) da tela Minhas simulações
 * @path src/test/card-emprestimo.test.tsx
 *
 * Cobre `CreditSimulationCard` pelos cards dos dois produtos: valor solicitado, data com hora, linhas da garantia, dado que
 * não foi gravado, as opções simuladas (e a marcada pelo cliente), os três momentos da resposta dos bancos, "Ver detalhes"
 * e "Simular novamente". O serviço é
 * simulado, sem rede; quem deixa de fora o empréstimo expirado e mascara a placa é a RPC, que não é testada aqui.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 28/12/2026: Home Equity também com os valores presos no alto do card, com e sem carrossel (v173).
 * - 28/12/2026: Car Equity com os valores presos no alto do card (v172).
 * - 28/12/2026: opção única sem carrossel (v169).
 * - 28/12/2026: WhatsApp só depois do envio, com o produto e o protocolo (v165).
 * - 27/12/2026: opções em carrossel e logos dos bancos que responderam.
 * - 27/12/2026: criação, com o card vertical.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoEquitySimulationCard } from "@/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCard";
import { HomeEquitySimulationCard } from "@/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCard";
import type { BankResponse, CreditInfo, CustomerBank, CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";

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

/** Opção gravada de teste. */
const option = (id_produto: string, produto: string, tabela: string, taxa_mensal: number, installment_value: number, chosen = false): CustomerBank => ({
  consult_id: id_produto, bank: "Flow", logo: null, is_selected: true, chosen, installments: 120, installment_value, last_installment_value: 2000,
  financed_amount: 612000, taxa_mensal, taxa_anual: null, tabela, id_produto, produto,
});
/** As quatro do Home Equity, na ordem em que o banco devolve. */
const OPTIONS = [
  option("CGI_POS_IPCA_PRICE", "CGI Pós indexado IPCA - Price", "PRICE", 1.19, 3869.95),
  option("CGI_PRE_PRICE", "CGI Pré indexado - Price", "PRICE", 1.49, 4409),
  option("CGI_POS_IPCA_SAC", "CGI Pós indexado IPCA - SAC", "SAC", 1.29, 5198.82),
  option("CGI_PRE_SAC", "CGI Pré indexado - SAC", "SAC", 1.49, 5678.82),
];
/** Resposta de banco de teste. */
const answer = (bank: string, status_id: number): BankResponse => ({ bank, logo: `/${bank}.png`, status_id, status_name: "x" });

/** Simulação de teste, com ofertas e ainda não enviada. O valor financiado é diferente do pedido, de propósito. */
function simulation(overrides: Partial<CustomerSimulation>): CustomerSimulation {
  return {
    id: "s1", created_at: "2026-12-27T00:51:00Z", product_id: 6, product_name: "Home Equity", partner_id: 1, partner_name: "Parceiro",
    status_id: 9, status_name: "Com ofertas", financial_institution: null, requested_value: 1000000, financed_amount: 612000,
    down_payment_amount: null, down_payment_percentage: null, installments: 120, installment_value: 9637.37, last_installment_value: null,
    cet_rate: 1.19, regime: "POS", indexador: "IPCA", amortization_type: null, whatsapp: null, has_detail: true, banks: OPTIONS, bank_responses: [],
    credit: HOUSE, offer: null, rules: { simulation_validity_days: 30 }, ...overrides,
  };
}

let root: Root;
let box: HTMLElement;
const again = vi.fn();

/** Desenha o card do produto da simulação. */
async function show(item: CustomerSimulation) {
  const Card = item.product_id === 7 ? AutoEquitySimulationCard : HomeEquitySimulationCard;
  await act(async () => { root.render(<Card simulation={item} onSimulateAgain={again} simulating={false} error={null} customerName="Cliente Teste" />); });
}
/** Linhas do card: rótulo e valor (espaço comum no lugar do que o Intl usa no R$). */
const rows = () => Object.fromEntries([...box.querySelectorAll("dl > div")].map((e) => [e.children[0].textContent, e.children[1].textContent?.replace(/\u00a0/g, " ")]));
/** Texto do card, com espaço comum. */
const text = () => (box.textContent ?? "").replace(/\u00a0/g, " ");
/** Opção marcada no carrossel. */
const marked = () => box.querySelector('[data-option][aria-pressed="true"]')?.getAttribute("aria-label");
/** Mensagem do botão do WhatsApp, com espaço comum; sem botão → `null`. */
const whatsapp = () => {
  const href = box.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]')?.href;
  return href ? (new URL(href).searchParams.get("text") ?? "").replace(/\u00a0/g, " ") : null;
};
/** Bancos que aparecem com o logo. */
const logos = () => [...box.querySelectorAll("figure")].map((e) => `${e.textContent}${e.querySelector("img")?.className.includes("grayscale") ? " (cinza)" : ""}`);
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
      "Imóvel": "Casa · São Paulo/SP", "Valor do imóvel": "R$ 1.000.000,00",
      "Situação": "Quitado",
    });
  });

  it("sem ofertas: sem parcela nem taxa, com o valor solicitado e o botão", async () => {
    await show(simulation({ status_id: 10, status_name: "Sem ofertas", has_detail: false, banks: [] }));
    expect(Object.keys(rows())).toEqual(["Imóvel", "Valor do imóvel", "Situação", "Prazo desejado"]);
    expect(text()).toContain("Valor solicitadoR$ 600.000,00");
    expect(button("Ver detalhes")).toBeUndefined();
    expect(button("Simular novamente")).toBeDefined();
  });

  it("sem resposta: as quatro opções, aberto na primeira; clicar troca parcelas e taxa", async () => {
    await show(simulation({ status_id: 11 }));
    expect(text()).toContain("Enviada para análise · Aguardando");
    expect([...box.querySelectorAll("[data-option]")].map((b) => b.getAttribute("aria-label"))).toEqual(["SAC Pós-fixado", "SAC Pré-fixado", "Price Pós-fixado", "Price Pré-fixado"]);
    expect(marked()).toBe("SAC Pós-fixado");
    expect(text()).toContain("120x1ª parcelaR$ 5.198,82aúltima parcelaR$ 2.000,00");
    expect(text()).toContain("Taxa de juros 1,29% a.m. + IPCA");
    await act(async () => { button("PricePré-fixado")?.click(); });
    expect(text()).toContain("R$ 4.409,00");
    expect(text()).not.toContain("IPCA");
  });

  it("abre na opção que o cliente marcou no passo de ofertas", async () => {
    await show(simulation({ banks: OPTIONS.map((o) => ({ ...o, chosen: o.id_produto === "CGI_PRE_SAC" })) }));
    expect(marked()).toBe("SAC Pré-fixado");
  });

  it("algum banco aprovou: só os aprovados, com o prazo e sem opções nem Ver detalhes", async () => {
    await show(simulation({ status_id: 1, bank_responses: [answer("Santander", 1), answer("Daycoval", 12), answer("Oxy", 2), answer("Kavak", 3)] }));
    expect(text()).toContain("Aprovada");
    expect(logos()).toEqual(["Santander", "Daycoval"]);
    expect(rows()["Prazo desejado"]).toBe("120 meses");
    expect(box.querySelectorAll("[data-option]")).toHaveLength(0);
    expect(button("Ver detalhes")).toBeUndefined();
  });

  it("ninguém aprovou: Sem ofertas, com os que negaram em cinza", async () => {
    await show(simulation({ status_id: 2, bank_responses: [answer("Bari", 2), answer("Oxy", 13)] }));
    expect(text()).toContain("Sem ofertas");
    expect(logos()).toEqual(["Bari (cinza)", "Oxy (cinza)"]);
    expect(button("Ver detalhes")).toBeUndefined();
    expect(button("Simular novamente")).toBeDefined();
  });

  it("um negou e outro ainda analisa: continua aguardando, com as opções e sem os bancos", async () => {
    await show(simulation({ status_id: 2, bank_responses: [answer("Bari", 2), answer("Oxy", 3)] }));
    expect(text()).toContain("Enviada para análise · Aguardando");
    expect(logos()).toEqual([]);
    expect(marked()).toBe("SAC Pós-fixado");
  });

  it("um aprovou e o status da simulação ainda é de análise: já mostra a aprovação", async () => {
    await show(simulation({ status_id: 3, bank_responses: [answer("Santander", 12), answer("Oxy", 3)] }));
    expect(text()).toContain("Aprovada");
    expect(logos()).toEqual(["Santander"]);
  });
});

describe("card de empréstimo: car equity", () => {
  it("mostra veículo, placa mascarada, proprietário e saldo devedor", async () => {
    await show(simulation({ product_id: 7, product_name: "Car Equity", status_id: 11, banks: [], has_detail: false, installment_value: null, cet_rate: null, installments: 24, credit: VEHICLE }));
    expect(rows()).toEqual({
      "Veículo": "2019 · SP", Placa: "ABC••23", "Proprietário": "Próprio", "Valor do veículo": "R$ 100.000,00", "Saldo devedor": "R$ 20.000,00", "Prazo desejado": "24 meses",
    });
    expect(text()).toContain("Aguardando a resposta dos bancos");
  });

  it("com opções gravadas: o nome do produto em cima e a tabela embaixo, da menor taxa para a maior", async () => {
    const banks = [option("cheque_especial", "Cheque Especial", "SAC", 8, 4058.33), option("CGA_PRICE", "CGA (Price)", "PRICE", 1.85, 1303.46), option("credito_pessoal", "Crédito Pessoal", "SAC", 4.6, 2698.33)];
    await show(simulation({ product_id: 7, status_id: 11, credit: VEHICLE, banks }));
    expect([...box.querySelectorAll("[data-option]")].map((b) => b.getAttribute("aria-label"))).toEqual(["CGA Price", "Crédito Pessoal SAC", "Cheque Especial SAC"]);
    expect(text()).not.toContain("Aguardando a resposta dos bancos");
  });

  it("com uma opção só: sem carrossel, com as parcelas, a taxa e Ver detalhes", async () => {
    await show(simulation({ product_id: 7, credit: VEHICLE, banks: [option("CGA_PRICE", "CGA (Price)", "PRICE", 1.85, 1303.46)] }));
    expect(box.querySelectorAll("[data-option]")).toHaveLength(0);
    expect(text()).toContain("R$ 1.303,46");
    expect(text()).toContain("1,85% a.m.");
    expect(text()).toContain("Ver detalhes");
  });

  it("veículo de terceiro", async () => {
    await show(simulation({ product_id: 7, credit: { ...VEHICLE, vehicle_own: false } }));
    expect(rows()["Proprietário"]).toBe("Terceiro");
  });

  it("dado que não foi gravado não aparece", async () => {
    await show(simulation({ product_id: 7, banks: [], requested_value: null, installment_value: null, cet_rate: null, installments: null, credit: EMPTY }));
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

describe("card de empréstimo: WhatsApp", () => {
  it.each([[6, HOUSE], [7, VEHICLE]] as const)("produto %i: com ou sem o botão, os valores ficam no alto do meio, sem centralizar na altura", async (product_id, credit) => {
    for (const extra of [{ status_id: 11, whatsapp: "https://wa.me/550000000000", protocol: "p-1" }, { status_id: 9 }]) {
      await show(simulation({ product_id, credit, ...extra }));
      const middle = box.querySelector("dl")?.nextElementSibling;
      expect(middle?.className).toContain("flex-1");
      expect(middle?.className).not.toContain("justify-center");
    }
  });

  it.each([[6, HOUSE], [7, VEHICLE]] as const)("produto %i: sem o carrossel, a altura dele fica toda em cima dos valores", async (product_id, credit) => {
    const one = option("CGA_PRICE", "CGA (Price)", "PRICE", 1.85, 1303.46);
    const offer = () => box.querySelector("dl")?.nextElementSibling?.firstElementChild;
    await show(simulation({ product_id, credit, banks: [one] }));
    expect(offer()?.className).toContain("pt-[60px]");
    await show(simulation({ product_id, credit, banks: [one, option("x", "Outra", "SAC", 2, 1400)] }));
    expect(offer()?.className).not.toContain("pt-[60px]");
  });

  const contact = "https://wa.me/550000000000";

  it.each([[6, "Home Equity", "600.000,00", HOUSE], [7, "Car Equity", "50.000,00", VEHICLE]] as const)("produto %i: enviada, leva o produto, o protocolo, o valor pedido e o nome", async (product_id, name, value, credit) => {
    await show(simulation({ product_id, status_id: 11, whatsapp: contact, protocol: "p-1", credit }));
    expect(whatsapp()).toBe(`Olá! Enviei uma solicitação de ${name} pela Superbid. Protocolo: p-1. Crédito de R$ ${value} em 120 meses. Gostaria de acompanhar o andamento. Pode me ajudar? (Cliente Teste)`);
  });

  it("só simulou, não enviou ou ficou sem protocolo: sem WhatsApp, mesmo com o contato gravado", async () => {
    for (const status_id of [null, 0, 8, 9, 10]) {
      await show(simulation({ status_id, whatsapp: contact, protocol: "p-1" }));
      expect(whatsapp()).toBeNull();
    }
    await show(simulation({ status_id: 11, whatsapp: contact, protocol: null }));
    expect(whatsapp()).toBeNull();
    expect(button("Simular novamente")).toBeDefined();
  });

  it("depois da resposta dos bancos continua; sem contato na rota, não aparece", async () => {
    for (const status_id of [1, 2, 3, 12]) {
      await show(simulation({ status_id, whatsapp: contact, protocol: "p-1" }));
      expect(whatsapp()).toContain("Protocolo: p-1.");
    }
    await show(simulation({ status_id: 11, whatsapp: null, protocol: "p-1" }));
    expect(whatsapp()).toBeNull();
  });
});
