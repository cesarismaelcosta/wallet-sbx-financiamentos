/**
 * @fileoverview Testes do valor atual do lote nos cards da tela Minhas simulações
 * @path src/test/card-valor-atual.test.tsx
 *
 * Cobre a linha "Valor atual: R$ X (em DD/MM/AAAA HH:MM)" do `SimulationCard`, pelos cards de imóveis, veículos e cartão:
 * aparece só quando o valor do lote mudou, abre o painel do lote e não sai sem valor ou sem data. Confere também que a
 * categoria do lote não aparece. O serviço é simulado, sem rede.
 *
 * Histórico:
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
const simulation = (product_id: number, lot: CustomerOffer): CustomerSimulation => ({
  id: "s1", created_at: "2026-12-27T00:51:00Z", product_id, product_name: "Produto", partner_id: 1, partner_name: "Parceiro",
  status_id: 9, status_name: "Com ofertas", financial_institution: null, requested_value: 318000, financed_amount: 254400,
  down_payment_amount: 63600, down_payment_percentage: null, installments: 48, installment_value: 8000, last_installment_value: null,
  cet_rate: 1.89, regime: null, indexador: null, amortization_type: null, whatsapp: null, has_detail: false, banks: [], bank_responses: [],
  credit: null, offer: lot, rules: { simulation_validity_days: 30 },
});

let root: Root;
let box: HTMLElement;
const openDetail = vi.fn();

/** Desenha o card do produto com o lote. */
async function show(Card: (typeof CARDS)[number][2], product: number, lot: CustomerOffer) {
  await act(async () => {
    root.render(<Card simulation={simulation(product, lot)} onSimulateAgain={vi.fn()} simulating={false} error={null} onOpenDetail={openDetail} now={NOW} />);
  });
}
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
