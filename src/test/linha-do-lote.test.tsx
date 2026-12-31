/**
 * @fileoverview Testes da linha "Lote # · Oferta" dos cards, que abre o painel lateral do lote
 * @path src/test/linha-do-lote.test.tsx
 *
 * Cobre o `OfferLotLink` no card de ofertas e no de Minhas simulações: com painel, a linha é um botão com a setinha e abre o
 * painel; o título continua abrindo e a foto não abre. Sem painel, a linha é só texto. Sem rede.
 *
 * Histórico:
 * - 29/12/2026: criação (v192).
 */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardOfferV, type CardOfferItem } from "@/features/financial-hub/components/shared/renderes/CardOfferV";
import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { CustomerOffer } from "@/features/financial-hub/simulations/simulation-rules";

// O carrossel de fotos usa recursos do navegador que o ambiente de teste não tem
vi.mock("embla-carousel-react", () => ({ default: () => [vi.fn(), undefined] }));

/** Lote de teste, em Compre Já (a data de encerramento aparece na linha de Minhas simulações). */
const LOT = {
  offer_id: "4680825", lot_number: "15", offer_description: "Caminhão de teste", offer_value: 100000, is_shopping: true, offer_type_id: 8,
  photos: [{ link: "https://example.invalid/1.jpg" }, { link: "https://example.invalid/2.jpg" }],
};
const EVENT = { event_end_date: "2027-01-05T17:00:00Z" };
const open = vi.fn();
const simulate = vi.fn();

/** Card de ofertas, com ou sem painel. */
const offerCard = (withPanel: boolean, lot: object = LOT) => (
  <CardOfferV item={{ offer: lot, event: EVENT, seller: {} } as CardOfferItem} idx={3} isCartao={false} loading={false} onSimulate={simulate} onOpenDetail={withPanel ? open : undefined} />
);
/** Card de Minhas simulações, com ou sem painel. */
const simulationCard = (withPanel: boolean, lot: object = LOT) => (
  <SimulationCard title="Lote" createdAt="2026-12-27T12:00:00Z" rows={[]} offer={{ ...lot, event: EVENT } as unknown as CustomerOffer} onOpenDetail={withPanel ? open : undefined} />
);

let root: Root;
let box: HTMLElement;
/** Desenha o card na página. */
const show = (element: ReactElement) => act(async () => root.render(element));
/** Botão da linha do lote. */
const line = () => [...box.querySelectorAll("button")].find((b) => b.textContent?.includes("Oferta 4680825"));
/** Clica no elemento. */
const click = (element?: Element | null) => act(async () => element?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  open.mockReset();
  simulate.mockReset();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe.each([["ofertas", offerCard], ["Minhas simulações", simulationCard]] as const)("linha do lote no card de %s", (_name, card) => {
  it("abre o painel, com a setinha no fim, sem simular", async () => {
    await show(card(true));
    expect(line()?.textContent).toMatch(/^Lote #15 · Oferta 4680825/);
    expect(line()?.lastElementChild?.tagName.toLowerCase()).toBe("svg");
    await click(line());
    expect(open).toHaveBeenCalledTimes(1);
    expect(simulate).not.toHaveBeenCalled();
  });

  it("o título continua abrindo o painel; a foto não abre", async () => {
    await show(card(true));
    await click(box.querySelector("h3"));
    expect(open).toHaveBeenCalledTimes(1);
    await click(box.querySelector("img"));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("sem painel para abrir, é só texto, sem botão", async () => {
    await show(card(false));
    expect(line()).toBeUndefined();
    expect(box.textContent).toContain("Lote #15 · Oferta 4680825");
  });

  it("sem número de lote, mostra só a oferta", async () => {
    await show(card(true, { ...LOT, lot_number: undefined }));
    expect(line()?.textContent).toMatch(/^(?! ·).*Oferta 4680825/);
    expect(box.textContent).not.toContain("Lote #");
  });
});

it("ofertas: o painel recebe o lote e a posição do card", async () => {
  await show(offerCard(true));
  await click(line());
  expect(open.mock.calls[0][0].offer.offer_id).toBe("4680825");
  expect(open.mock.calls[0][1]).toBe(3);
});

it("Minhas simulações: a data de encerramento fica na linha, antes da setinha", async () => {
  await show(simulationCard(true));
  expect(line()?.firstElementChild?.textContent).toMatch(/Oferta 4680825 · Encerra \d{2}\/\d{2} - \d{2}:\d{2}$/);
});
