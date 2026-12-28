/**
 * @fileoverview Testes do lote nos cards da tela Minhas simulações: valor atual e lote encerrado
 * @path src/test/card-valor-atual.test.tsx
 *
 * Cobre a linha "Valor atual: R$ X (em DD/MM/AAAA HH:MM)" do `SimulationCard`, pelos cards de imóveis, veículos e cartão:
 * aparece só quando o valor do lote mudou, abre o painel do lote e não sai sem valor ou sem data. Confere também que a
 * categoria do lote não aparece. Lote encerrado: os valores e o WhatsApp do parceiro aparecem enquanto a simulação não
 * expirou, sem "Simular novamente". Botões lado a lado só em imóveis. O serviço é simulado, sem rede.
 *
 * Histórico:
 * - 28/12/2026: em imóveis, o WhatsApp só depois do envio da solicitação (v165).
 * - 27/12/2026: cartão e WhatsApp no lote encerrado; botões lado a lado.
 * - 27/12/2026: lote encerrado, dentro e fora da validade.
 * - 27/12/2026: criação.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardSimulationCard } from "@/features/financial-hub/components/products/financial/card/simulations/CardSimulationCard";
import { ImoveisSimulationCard } from "@/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCard";
import { VeiculosSimulationCard } from "@/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCard";
import { formatDate } from "@/features/financial-hub/components/shared/formatters";
import type { CustomerOffer, CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";

vi.mock("@/services/simulation", () => ({ fetchSimulationDetail: vi.fn() }));

/** "Agora" fixo dos testes, dentro da validade da simulação. */
const NOW = new Date("2026-12-27T12:00:00Z");
/** Momento da consulta do lote na Superbid. */
const CHECKED_AT = "2026-12-27T11:14:00Z";
/** Os três cards com lote. */
const CARDS = [["imóveis", 1, ImoveisSimulationCard], ["veículos", 5, VeiculosSimulationCard], ["cartão", 8, CardSimulationCard]] as const;

/** Lote de teste: simulado a 318 mil e, agora, a 305 mil. */
const offer = (overrides: Partial<CustomerOffer> = {}): CustomerOffer => ({
  offer_id: "1", offer_description: "Lote", offer_value: 318000, offer_current_value: 305000, offer_available: true, offer_checked_at: CHECKED_AT,
  event_end_date: null, category: "Partes e Peças", subcategory: "MRO", location: { city: "Limeira", state: "SP" }, ...overrides,
});

/** Simulação de teste. */
const simulation = (product_id: number, lot: CustomerOffer, overrides: Partial<CustomerSimulation> = {}): CustomerSimulation => ({
  id: "s1", created_at: "2026-12-27T00:51:00Z", product_id, product_name: "Produto", partner_id: 1, partner_name: "Parceiro",
  status_id: 9, status_name: "Com ofertas", financial_institution: null, requested_value: 318000, financed_amount: 254400,
  down_payment_amount: 63600, down_payment_percentage: null, installments: 48, installment_value: 8000, last_installment_value: null,
  cet_rate: 1.89, regime: null, indexador: null, amortization_type: null, whatsapp: null, has_detail: false, banks: [], bank_responses: [],
  credit: null, offer: lot, rules: { simulation_validity_days: 30 }, ...overrides,
});

let root: Root;
let box: HTMLElement;
const openDetail = vi.fn();

/** Desenha o card do produto com o lote. */
async function show(Card: (typeof CARDS)[number][2], product: number, lot: CustomerOffer, overrides: Partial<CustomerSimulation> = {}) {
  await act(async () => {
    root.render(<Card simulation={simulation(product, lot, overrides)} onSimulateAgain={vi.fn()} simulating={false} error={null} onOpenDetail={openDetail} now={NOW} />);
  });
}
/** Imóveis já enviado à FlowCredi: só assim há WhatsApp. Nos outros produtos não muda nada. */
const sentTo = (product: number): Partial<CustomerSimulation> => (product === 1 ? { status_id: 11, status_name: "Enviado", protocol: "p-1" } : {});
/** Botão com o valor atual. */
const line = () => [...box.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Valor atual"));
/** Texto da linha, com espaço comum no lugar do que o Intl usa no R$. */
const lineText = () => line()?.textContent?.replace(/\u00a0/g, " ");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openDetail.mockReset();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe.each(CARDS)("valor atual do lote no card de %s", (_name, product, Card) => {
  it("valor diferente do simulado: mostra o atual e quando foi consultado, e abre o painel do lote", async () => {
    await show(Card, product, offer());
    const when = formatDate(CHECKED_AT);
    expect(lineText()).toBe(`Valor atual: R$ 305.000,00 (em ${when.d} ${when.h})`);
    await act(async () => line()?.click());
    expect(openDetail).toHaveBeenCalledTimes(1);
  });

  it("valor igual ou ainda não consultado: sem a linha, com o espaço dela reservado", async () => {
    await show(Card, product, offer({ offer_current_value: 318000 }));
    expect(line()).toBeUndefined();
    expect(box.querySelector(".min-h-\\[1lh\\]")?.textContent).toBe(""); // o espaço da linha continua lá
    await show(Card, product, offer({ offer_current_value: null, offer_checked_at: null }));
    expect(line()).toBeUndefined();
  });

  it("sem a data da consulta, mostra só o valor", async () => {
    await show(Card, product, offer({ offer_checked_at: null }));
    expect(lineText()).toBe("Valor atual: R$ 305.000,00");
  });

  it("não mostra a categoria do lote; a cidade continua", async () => {
    await show(Card, product, offer());
    expect(box.textContent).not.toContain("Partes e Peças");
    expect(box.textContent).toContain("Limeira - SP");
  });
});

describe("lote encerrado", () => {
  const CLOSED = offer({ offer_available: false });
  /** Simulada antes da validade de 30 dias. */
  const OLD = { created_at: "2026-11-20T12:00:00Z" };
  const body = () => (box.textContent ?? "").replace(/\u00a0/g, " ");

  it.each(CARDS.slice(0, 2))("%s: na validade mostra a parcela e o valor financiado, com o selo, o WhatsApp e sem simular de novo", async (_name, product, Card) => {
    await show(Card, product, CLOSED, { whatsapp: "5500000000000", ...sentTo(product) });
    expect(body()).toContain("Encerrada");
    expect(body()).toContain("R$ 8.000,00");
    expect(body()).toContain("R$ 254.400,00");
    expect(body()).not.toContain("Simular novamente");
    expect(body()).toContain("Continuar pelo WhatsApp");
    await show(Card, product, CLOSED);
    expect(body()).toContain("R$ 8.000,00");
    expect(body()).not.toContain("WhatsApp");
  });

  it.each(CARDS.slice(0, 2))("%s: fora da validade não mostra o WhatsApp nem a coluna da direita, mesmo com contato", async (_name, product, Card) => {
    await show(Card, product, CLOSED, { ...OLD, whatsapp: "5500000000000", ...sentTo(product) });
    expect(body()).toContain("Encerrada");
    expect(body()).not.toContain("WhatsApp");
    expect(box.querySelector("article")?.children).toHaveLength(2);
  });

  it.each(CARDS.slice(0, 2))("%s: fora da validade, ou sem ofertas, não mostra os valores", async (_name, product, Card) => {
    for (const overrides of [OLD, { status_id: 10 }]) {
      await show(Card, product, CLOSED, overrides);
      expect(body()).toContain("Encerrada");
      expect(body()).not.toContain("R$ 8.000,00");
      expect(body()).not.toContain("Simular novamente");
    }
  });

  it.each(CARDS.slice(0, 2))("%s: lote aberto e simulação expirada continua só com o botão", async (_name, product, Card) => {
    await show(Card, product, offer(), OLD);
    expect(body()).toContain("Expirada");
    expect(body()).not.toContain("R$ 8.000,00");
    expect(body()).toContain("Simular novamente");
  });

  it("veículos: negada, sem parcela gravada, não mostra valores", async () => {
    await show(VeiculosSimulationCard, 5, CLOSED, { status_id: 13, installments: null, installment_value: null });
    expect(body()).not.toContain("Valor financiado");
  });

  describe("cartão", () => {
    const OPTIONS = { installment_options: [{ installments: 12, installment_value: 2900, fee_percent: 19 }] };
    const FEES = (payment_fees_valid_from: string) => ({ ...OPTIONS, rules: { payment_fees_valid_from } }) as Partial<CustomerSimulation>;

    it("com as mesmas tarifas mostra as parcelas, sem simular de novo; o WhatsApp só com contato", async () => {
      await show(CardSimulationCard, 8, CLOSED, FEES("2026-12-01"));
      expect(body()).toContain("Encerrada");
      expect(body()).toContain("R$ 2.900,00");
      expect(body()).not.toContain("Simular novamente");
      expect(body()).not.toContain("WhatsApp");
      await show(CardSimulationCard, 8, CLOSED, { ...FEES("2026-12-01"), whatsapp: "5500000000000" });
      expect(body()).toContain("Continuar pelo WhatsApp");
    });

    it("com tarifas novas mostra só o lote", async () => {
      await show(CardSimulationCard, 8, CLOSED, { ...FEES("2027-01-01"), whatsapp: "5500000000000" });
      expect(body()).toContain("Encerrada");
      expect(body()).not.toContain("R$ 2.900,00");
      expect(body()).not.toContain("WhatsApp");
      expect(box.querySelector("article")?.children).toHaveLength(2);
    });
  });
});

describe("botões lado a lado", () => {
  const CONTACT = { whatsapp: "5500000000000" };
  const SENT = { ...CONTACT, ...sentTo(1) };
  /** Linha dos botões e os textos que somem no card horizontal. */
  const actions = () => {
    const row = box.querySelector('a[href*="wa.me"]')?.parentElement;
    return { inRow: !!row?.className.includes("lg:flex-row"), hidden: [...(row?.querySelectorAll('[class="lg:hidden"]') ?? [])].map((e) => e.textContent) };
  };

  it("imóveis com os dois botões: em linha no horizontal, com \"Simular\" e \"WhatsApp\"", async () => {
    await show(ImoveisSimulationCard, 1, offer(), SENT);
    expect(actions()).toEqual({ inRow: true, hidden: [" novamente", "Continuar pelo "] });
  });

  it("imóveis encerrada, só com o WhatsApp: texto inteiro", async () => {
    await show(ImoveisSimulationCard, 1, offer({ offer_available: false }), SENT);
    expect(box.textContent).toContain("Continuar pelo WhatsApp");
    expect(actions()).toEqual({ inRow: false, hidden: [] });
  });

  it("veículos: continuam um embaixo do outro", async () => {
    await show(VeiculosSimulationCard, 5, offer(), CONTACT);
    expect(actions()).toEqual({ inRow: false, hidden: [] });
  });
});
