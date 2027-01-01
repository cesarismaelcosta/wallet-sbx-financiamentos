/**
 * @fileoverview Testes do selo "Encerrado" no card da lista de ofertas e no painel do lote
 * @path src/test/lote-encerrado-nas-ofertas.test.tsx
 *
 * Leilão ou tomada de preço com a data de fim no passado e sem venda: selo "Encerrado" e o botão de simular continua. Lote
 * que a Superbid não acha ao simular (OFFER_NOT_FOUND): selo, foto em cinza e sem botão. Vendido: só o selo "Vendido", com o
 * botão.
 *
 * Histórico:
 * - 01/01/2027: criado.
 */

import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CardOfferV,
  isOfferClosed,
  type CardOfferItem,
} from "@/features/financial-hub/components/shared/renderes/CardOfferV";

const NOW = new Date("2027-01-01T20:00:00Z").getTime();
const PAST = "2026-12-30T16:30:00Z";
const FUTURE = "2027-01-06T19:00:00Z";

/** Lote de leilão com o fim na data dada. */
const lot = (end: string, extra: Record<string, unknown> = {}): CardOfferItem => ({
  offer: { offer_id: 5141528, offer_description: "RENAULT ORO", offer_value: 62000, ...extra },
  event: { event_end_date: end },
  seller: { trade_name: "Vendedor" },
});

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

describe("Lote encerrado na lista de ofertas", () => {
  it("leilão com o fim no passado é encerrado; no futuro, não; vendido fica com o selo dele", () => {
    expect(isOfferClosed(lot(PAST).offer!, lot(PAST).event!, false, NOW)).toBe(true);
    expect(isOfferClosed(lot(FUTURE).offer!, lot(FUTURE).event!, false, NOW)).toBe(false);
    expect(isOfferClosed(lot(FUTURE).offer!, lot(FUTURE).event!, true, NOW)).toBe(true);
    const sold = lot(PAST, { offer_status_sold: true });
    expect(isOfferClosed(sold.offer!, sold.event!, true, NOW)).toBe(false);
    // Mercado Balcão não tem fim: só encerra se a Superbid recusar
    const balcao = lot(PAST, { is_shopping: true });
    expect(isOfferClosed(balcao.offer!, balcao.event!, false, NOW)).toBe(false);
  });

  it("leilão terminado sem venda: selo Encerrado e o botão de simular continua", async () => {
    await act(async () => {
      root.render(
        <CardOfferV
          item={lot(PAST)}
          idx={0}
          isCartao={false}
          loading={false}
          onSimulate={() => {}}
        />,
      );
    });
    expect(box.textContent).toContain("Encerrado");
    expect(box.textContent).toContain("Simular financiamento");
  });

  it("vendido: só o selo Vendido, e o botão de simular continua", async () => {
    await act(async () => {
      root.render(
        <CardOfferV
          item={lot(FUTURE, { offer_status_sold: true })}
          idx={0}
          isCartao={false}
          loading={false}
          onSimulate={() => {}}
        />,
      );
    });
    expect(box.textContent).toContain("Vendido");
    expect(box.textContent).not.toContain("Encerrado");
    expect(box.textContent).toContain("Simular financiamento");
  });

  it("card com closed: selo Encerrado e sem o botão de simular", async () => {
    await act(async () => {
      root.render(
        <CardOfferV
          item={lot(FUTURE)}
          idx={0}
          isCartao={false}
          loading={false}
          onSimulate={() => {}}
          closed
        />,
      );
    });
    expect(box.textContent).toContain("Encerrado");
    expect(box.textContent).not.toContain("Simular financiamento");
    expect(box.textContent).not.toContain("Não foi possível simular agora");
  });

  it("a página troca o erro pelo selo quando vem OFFER_NOT_AVAILABLE ou OFFER_NOT_FOUND", () => {
    const page = readFileSync("src/routes/produtos.ofertas.lazy.tsx", "utf8");
    expect(page).toContain(
      'error?.code === "OFFER_NOT_AVAILABLE" || error?.code === "OFFER_NOT_FOUND"',
    );
    expect(page).toContain("closed={closedOffers.has(");
  });
});
