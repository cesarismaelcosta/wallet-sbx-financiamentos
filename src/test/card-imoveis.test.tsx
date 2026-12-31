/**
 * @fileoverview Testes do card de financiamento imobiliário da tela Minhas simulações
 * @path src/test/card-imoveis.test.tsx
 *
 * Cobre `ImoveisSimulationCard`: aguardando (carrossel de bancos, parcelas, CET e "Ver detalhes"), algum banco aprovou (só os
 * que aprovaram), ninguém aprovou (os que negaram, em cinza), resposta ainda incompleta, aprovação sem banco informado,
 * "Sem ofertas" da simulação e lote encerrado (dentro e fora da validade). O serviço é simulado, sem rede.
 *
 * Histórico:
 * - 28/12/2026: o texto traz o número do lote e o da oferta (v171).
 * - 28/12/2026: WhatsApp só depois do envio, com o produto e o protocolo (v165).
 * - 27/12/2026: lote encerrado mostra os bancos enquanto a simulação está na validade.
 * - 27/12/2026: criação.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImoveisSimulationCard } from "@/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCard";
import type { BankResponse, CustomerBank, CustomerOffer, CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";

vi.mock("@/services/simulation", () => ({ fetchSimulationDetail: vi.fn() }));

/** "Agora" fixo dos testes, dentro da validade da simulação. */
const NOW = new Date("2026-12-27T12:00:00Z");

/** Banco simulado de teste: parcelas que caem (SAC). */
const bank = (name: string, first: number, last: number, cet: number): CustomerBank => ({
  consult_id: name, bank: name, logo: `/${name}.png`, is_selected: name === "Santander", installments: 360, installment_value: first,
  last_installment_value: last, financed_amount: 240000, taxa_mensal: 0.9, taxa_anual: 11, cet, tabela: "SAC", id_produto: name, produto: name,
});
const BANKS = [bank("Santander", 3000, 1200, 12), bank("Bari", 3100, 1250, 13), bank("Oxy", 3200, 1300, 14)];
/** Resposta de banco de teste. */
const answer = (name: string, status_id: number): BankResponse => ({ bank: name, logo: `/${name}.png`, status_id, status_name: "x" });
/** Lote de teste. */
const OFFER: CustomerOffer = {
  offer_id: "1", offer_description: "Apartamento", offer_value: 300000, offer_current_value: null, offer_available: true, offer_checked_at: null, event_end_date: null,
};

/** Simulação de imóvel já enviada aos bancos. */
function simulation(overrides: Partial<CustomerSimulation> = {}): CustomerSimulation {
  return {
    id: "s1", created_at: "2026-12-27T00:51:00Z", product_id: 1, product_name: "Financiamento Imobiliário", partner_id: 1, partner_name: "Parceiro",
    status_id: 3, status_name: "Em análise", financial_institution: null, requested_value: 300000, financed_amount: 240000,
    down_payment_amount: 60000, down_payment_percentage: null, installments: 360, installment_value: 3000, last_installment_value: 1200,
    cet_rate: 0.9, regime: null, indexador: null, amortization_type: "SAC", whatsapp: null, has_detail: true, banks: BANKS, bank_responses: [],
    credit: null, offer: OFFER, rules: { simulation_validity_days: 30 }, ...overrides,
  };
}

let root: Root;
let box: HTMLElement;

/** Desenha o card. */
async function show(item: CustomerSimulation) {
  await act(async () => { root.render(<ImoveisSimulationCard simulation={item} onSimulateAgain={vi.fn()} simulating={false} error={null} now={NOW} customerName="Cliente Teste" />); });
}
/** Texto do card, com espaço comum no lugar do que o Intl usa no R$. */
const text = () => (box.textContent ?? "").replace(/\u00a0/g, " ");
/** Linhas do card: rótulo e valor. */
const rows = () => Object.fromEntries([...box.querySelectorAll("dl > div")].map((e) => [e.children[0].textContent, e.children[1].textContent?.replace(/\u00a0/g, " ")]));
/** Bancos que responderam, com o logo. */
const logos = () => [...box.querySelectorAll("figure")].map((e) => `${e.textContent}${e.querySelector("img")?.className.includes("grayscale") ? " (cinza)" : ""}`);
/** Bancos do carrossel. */
const carousel = () => box.querySelectorAll("[data-option]").length;
/** Mensagem do botão do WhatsApp, com espaço comum; sem botão → `null`. */
const whatsapp = () => {
  const href = box.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]')?.href;
  return href ? (new URL(href).searchParams.get("text") ?? "").replace(/\u00a0/g, " ") : null;
};
/** Botão com o texto. */
const button = (label: string) => [...box.querySelectorAll("button")].find((b) => b.textContent?.includes(label));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("card de imóveis: aguardando", () => {
  it("mostra os bancos, as parcelas, o CET e o Ver detalhes; clicar em outro banco troca os valores", async () => {
    await show(simulation());
    expect(text()).toContain("Enviada para análise · Aguardando");
    expect(carousel()).toBe(3);
    expect(text()).toContain("R$ 3.000,00");
    expect(text()).toContain("R$ 1.200,00");
    expect(text()).toContain("12,00% a.a.");
    expect(button("Ver detalhes")).toBeDefined();
    await act(async () => { box.querySelectorAll<HTMLElement>("[data-option]")[1].click(); });
    expect(text()).toContain("R$ 3.100,00");
    expect(text()).toContain("13,00% a.a.");
    expect(logos()).toEqual([]);
  });

  it("um negou e outro ainda analisa: continua aguardando, com os bancos da simulação", async () => {
    await show(simulation({ status_id: 2, bank_responses: [answer("Bari", 2), answer("Oxy", 3)] }));
    expect(text()).toContain("Enviada para análise · Aguardando");
    expect(carousel()).toBe(3);
    expect(logos()).toEqual([]);
  });
});

describe("card de imóveis: depois da resposta", () => {
  it("algum banco aprovou: só os aprovados, com o valor e o prazo pedidos e sem as parcelas da simulação", async () => {
    await show(simulation({ status_id: 1, bank_responses: [answer("Santander", 1), answer("Daycoval", 12), answer("Oxy", 2), answer("Bari", 3)] }));
    expect(text()).toContain("Aprovada");
    expect(logos()).toEqual(["Santander", "Daycoval"]);
    expect(rows()).toEqual({ "Valor financiado": "R$ 240.000,00", "Prazo desejado": "360 meses" });
    expect(carousel()).toBe(0);
    expect(text()).not.toContain("3.000,00");
    expect(text()).not.toContain("a.a.");
    expect(button("Ver detalhes")).toBeUndefined();
    expect(button("Simular novamente")).toBeDefined();
  });

  it("um aprovou e o status da simulação ainda é de análise: já mostra a aprovação", async () => {
    await show(simulation({ status_id: 3, bank_responses: [answer("Santander", 12), answer("Oxy", 3)] }));
    expect(text()).toContain("Aprovada");
    expect(logos()).toEqual(["Santander"]);
  });

  it("ninguém aprovou: Sem ofertas, com os que negaram em cinza e sem o motivo", async () => {
    await show(simulation({ status_id: 2, bank_responses: [answer("Bari", 2), answer("Oxy", 13)] }));
    expect(text()).toContain("Sem ofertas");
    expect(logos()).toEqual(["Bari (cinza)", "Oxy (cinza)"]);
    expect(rows()["Valor financiado"]).toBe("R$ 240.000,00");
    expect(carousel()).toBe(0);
    expect(button("Ver detalhes")).toBeUndefined();
  });

  it("aprovada sem banco informado: só o valor e o prazo, sem espaço vazio de logos", async () => {
    await show(simulation({ status_id: 1, bank_responses: null }));
    expect(text()).toContain("Aprovada");
    expect(Object.keys(rows())).toEqual(["Valor financiado", "Prazo desejado"]);
    expect(logos()).toEqual([]);
  });
});

describe("card de imóveis: sem valores", () => {
  it("simulação sem ofertas e lote encerrado fora da validade não mostram bancos nem parcelas", async () => {
    await show(simulation({ status_id: 10, status_name: "Sem ofertas" }));
    expect(carousel()).toBe(0);
    await show(simulation({ created_at: "2026-11-20T12:00:00Z", status_id: 1, bank_responses: [answer("Santander", 1)], offer: { ...OFFER, offer_available: false } }));
    expect(logos()).toEqual([]);
    expect(button("Simular novamente")).toBeUndefined();
  });

  it("lote encerrado na validade: mostra os bancos ou a resposta deles, sem botão", async () => {
    const offer = { ...OFFER, offer_available: false };
    await show(simulation({ offer }));
    expect(text()).toContain("Encerrada");
    expect(carousel()).toBe(3);
    expect(button("Simular novamente")).toBeUndefined();
    await show(simulation({ status_id: 1, bank_responses: [answer("Santander", 1)], offer }));
    expect(logos()).toEqual(["Santander"]);
    expect(button("Simular novamente")).toBeUndefined();
    await show(simulation({ status_id: 2, bank_responses: [answer("Bari", 2)], offer }));
    expect(logos()).toEqual(["Bari (cinza)"]);
  });
});

describe("card de imóveis: WhatsApp", () => {
  const sent = { status_id: 11, whatsapp: "https://wa.me/550000000000", protocol: "p-1" };

  it("enviada: produto, protocolo, valor financiado, lote com o valor de hoje e evento", async () => {
    await show(simulation({ ...sent, offer: { ...OFFER, lot_number: 45, offer_current_value: 310000, event_description: "Leilão Teste" } }));
    expect(whatsapp()).toBe('Olá! Enviei uma solicitação de Financiamento Imobiliário pela Superbid. Protocolo: p-1. Valor financiado de R$ 240.000,00 do lote "Apartamento" (Lote 45 · Oferta 1/ Valor Atual R$ 310.000,00) do evento "Leilão Teste". Gostaria de acompanhar o andamento. Pode me ajudar? (Cliente Teste)');
  });

  it("valor financiado diferente por banco não aparece", async () => {
    await show(simulation({ ...sent, banks: [BANKS[0], { ...BANKS[1], financed_amount: 230000 }] }));
    expect(whatsapp()).toContain('Protocolo: p-1. Financiamento do lote "Apartamento"');
    expect(whatsapp()).not.toContain("240.000");
  });

  it("só simulou ou ficou sem protocolo: sem WhatsApp", async () => {
    for (const overrides of [{ status_id: 9 }, { status_id: 10 }, { status_id: 0 }, { protocol: null }]) {
      await show(simulation({ ...sent, ...overrides }));
      expect(whatsapp()).toBeNull();
    }
  });
});
