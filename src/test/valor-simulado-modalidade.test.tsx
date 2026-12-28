/**
 * @fileoverview Testes do rótulo do valor do lote, por modalidade, em Minhas simulações e na lista de ofertas
 * @path src/test/valor-simulado-modalidade.test.tsx
 *
 * Em Minhas simulações o valor é o do dia da simulação: o card e o painel do lote mostram o mesmo rótulo, que muda com a
 * modalidade. Na lista de ofertas o valor é o de agora: o card e o painel continuam com os rótulos de antes. Sem rede.
 *
 * Histórico:
 * - 28/12/2026: criação.
 */
import { readFileSync } from "node:fs";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardOfferV, type CardOfferItem } from "@/features/financial-hub/components/shared/renderes/CardOfferV";
import { OfferPreviewSheet } from "@/features/financial-hub/components/shared/renderes/OfferPreviewSheet";
import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { CustomerOffer } from "@/features/financial-hub/simulations/simulation-rules";

/** Fim do evento dos lotes com data. */
const END = "2026-12-30T21:00:00Z";
/** Modalidade, campos do lote que a definem, rótulo em Minhas simulações e rótulo na lista de ofertas. */
const CASES = [
  ["leilão", { is_shopping: false, offer_type_id: 1 }, { event_end_date: END, modality_id: 1 }, "Lance simulado", "Lance atual"],
  ["Mercado Balcão", { is_shopping: true, offer_type_id: 9 }, { event_end_date: END }, "Valor simulado por unidade", "Valor de venda por unidade"],
  ["Compre Já", { is_shopping: true, offer_type_id: 8 }, { event_end_date: END }, "Valor simulado por unidade", "Valor de venda por unidade"],
  ["Mercado Balcão ou Compre Já", { is_shopping: true, offer_type_id: 10 }, { event_end_date: END }, "Valor simulado por unidade", "Valor de venda por unidade"],
  ["tomada de preço", { is_shopping: false, offer_type_id: 1 }, { event_end_date: END, modality_id: 5 }, "Valor de referência simulado", "Valor de referência"],
  ["sem modalidade", {}, {}, "Valor simulado", "Valor de venda"],
] as const;

let root: Root;
let box: HTMLElement;

/** Desenha um componente na página. */
const show = async (element: ReactElement) => act(async () => root.render(element));
/** Textos inteiros que falam do valor, em qualquer lugar da página (o painel abre fora da caixa do teste). */
const labels = () =>
  [...document.body.querySelectorAll("*")]
    .filter((e) => e.children.length === 0)
    .map((e) => (e.textContent ?? "").trim().replace(/:$/, ""))
    .filter((t) => /^(Lance|Valor) /.test(t) && !/R\$/.test(t));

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

describe.each(CASES)("rótulo do valor: %s", (_name, offer, event, simulatedLabel, offerLabel) => {
  const item = { offer: { offer_id: "1", offer_description: "Lote", offer_value: 380000, ...offer }, event, seller: {} } as CardOfferItem;
  const panel = { idx: 0, isCartao: false, loading: false, onSimulate: vi.fn(), onClose: vi.fn() };

  it("Minhas simulações: o card e o painel dizem que o valor é o simulado", async () => {
    const lot = { offer_id: "1", offer_description: "Lote", offer_value: 380000, offer_current_value: 380000, offer_available: true, offer_checked_at: null, event_end_date: null, ...offer, event } as unknown as CustomerOffer;
    await show(<SimulationCard title="Lote" createdAt="2026-12-27T12:00:00Z" rows={[]} offer={lot} />);
    expect(labels()).toEqual([simulatedLabel]);
    await show(<OfferPreviewSheet item={item} simulated {...panel} />);
    expect(labels()).toEqual([simulatedLabel]);
  });

  it("lista de ofertas: o card e o painel continuam com o rótulo do valor de agora", async () => {
    await show(<CardOfferV item={item} idx={0} isCartao={false} loading={false} onSimulate={vi.fn()} />);
    expect(labels()).toEqual([offerLabel]);
    await show(<OfferPreviewSheet item={item} {...panel} />);
    expect(labels()).toEqual([offerLabel]);
  });
});

describe("quem abre o painel", () => {
  /** Uso do painel na tela (do nome do componente até o fechamento da tag). */
  const usage = (route: string) => readFileSync(`src/routes/${route}`, "utf8").match(/<OfferPreviewSheet\s[\s\S]*?\n\s*\/>/)?.[0] ?? "";

  it("só Minhas simulações pede o rótulo do valor simulado", () => {
    expect(usage("produtos.simulacoes.lazy.tsx")).toMatch(/\n\s*simulated\s*\n/);
    expect(usage("produtos.ofertas.lazy.tsx")).toContain("item=");
    expect(usage("produtos.ofertas.lazy.tsx")).not.toMatch(/\bsimulated\b/);
  });
});
