/**
 * @fileoverview Testes do movimento da seta e do cadeado dos botões de simular
 * @path src/test/seta-dos-botoes.test.tsx
 *
 * A seta (ou o cadeado, quando falta login) anda um pouco para a direita só com o mouse no próprio botão. O card inteiro usa a
 * classe `group` para mostrar as setas da foto; por isso o botão dentro dele usa `group/cta`. Sem rede.
 *
 * Histórico:
 * - 29/12/2026: criação (v194).
 */
import { readFileSync } from "node:fs";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardOfferV, type CardOfferItem } from "@/features/financial-hub/components/shared/renderes/CardOfferV";
import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";

// O carrossel de fotos usa recursos do navegador que o ambiente de teste não tem
vi.mock("embla-carousel-react", () => ({ default: () => [vi.fn(), undefined] }));

/** Lote de teste. */
const ITEM = { offer: { offer_id: "4680825", lot_number: "15", offer_description: "Caminhão de teste", offer_value: 100000, photos: [] }, event: {}, seller: {} } as unknown as CardOfferItem;
/** Card de ofertas, com ou sem exigência de login. */
const offerCard = (requiresLogin: boolean) => <CardOfferV item={ITEM} idx={0} isCartao={false} loading={false} onSimulate={vi.fn()} requiresLogin={requiresLogin} />;

let root: Root;
let box: HTMLElement;
/** Desenha o card e devolve o botão de simular. */
const button = async (element: ReactElement) => {
  await act(async () => root.render(element));
  return [...box.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Simular"));
};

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

describe("movimento da seta e do cadeado", () => {
  it.each([
    ["ofertas, com seta", offerCard(false), "lucide-arrow-right"],
    ["ofertas, com cadeado", offerCard(true), "lucide-lock"],
    ["Minhas simulações", <SimulationCard key="s" title="Lote" createdAt="2026-12-27T12:00:00Z" rows={[]} onSimulateAgain={vi.fn()} />, "lucide-arrow-right"],
  ])("%s: o ícone obedece ao botão, não ao card", async (_name, element, icon) => {
    const simulate = await button(element);
    const classes = [...(simulate?.querySelector("svg")?.classList ?? [])];
    expect(classes).toEqual(expect.arrayContaining([icon, "transition-transform", "duration-300", "group-hover/cta:translate-x-1"]));
    expect(classes).not.toContain("group-hover:translate-x-1");
    expect(simulate?.classList.contains("group/cta")).toBe(true);
    expect(simulate?.classList.contains("group")).toBe(false);
  });

  it.each([
    "src/features/financial-hub/components/shared/renderes/CardOfferV.tsx",
    "src/features/financial-hub/components/shared/renderes/OfferPreviewSheet.tsx",
    "src/features/screening/ScreeningOfferCard.tsx",
    "src/routes/produtos.index.lazy.tsx",
  ])("%s: todo cadeado de login anda como a seta", (path) => {
    const locks = readFileSync(path, "utf8").match(/<Lock [^>]*Exige login[^>]*>/g) ?? [];
    expect(locks.length).toBe(1);
    expect(locks[0]).toMatch(/transition-transform duration-300 group-hover(\/cta)?:translate-x-1/);
  });
});
