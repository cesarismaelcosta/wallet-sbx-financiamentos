/**
 * @fileoverview Testes do card de seguro da tela Minhas simulações
 * @path src/test/card-seguro.test.tsx
 *
 * Cobre `products/insurance/auto/simulations/SeguroAutoSimulationCard.tsx`: tags de quem só consultou e de quem foi ao site do
 * parceiro, WhatsApp com e sem contato gravado, "Cotar novamente", mensagem de erro e selo de parceria. As abas ficam em
 * `simulacoes-cliente.test.ts` e o lugar do selo na tela em `minhas-simulacoes-paginas.test.tsx`. Sem rede.
 *
 * Histórico:
 * - 28/12/2026: criado com o card de seguro em faixa azul.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeguroAutoSimulationCard } from "@/features/financial-hub/components/products/insurance/auto/simulations/SeguroAutoSimulationCard";
import type { InsuranceRedirectCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import type { PartnerRedirect } from "@/features/financial-hub/simulations/simulation-rules";

/** Consulta de teste: só consultou, sem WhatsApp. */
const CONSULT: PartnerRedirect = {
  id: "consulta-1", created_at: "2026-12-20T15:30:00Z", product_id: 9, product_name: "Seguro Auto", partner_id: 1,
  partner_name: "Parceiro Teste", page_url: null, redirected: false, whatsapp: null, partnership: null,
};

let root: Root;
let box: HTMLElement;
const again = vi.fn();

/** Desenha o card, com o que muda em cada teste. */
async function draw(redirect: Partial<PartnerRedirect> = {}, props: Partial<InsuranceRedirectCardProps> = {}) {
  await act(async () => {
    root.render(<SeguroAutoSimulationCard redirect={{ ...CONSULT, ...redirect }} onSimulateAgain={again} simulating={false} error={null} {...props} />);
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  again.mockReset();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("card de seguro", () => {
  it("só consultou: produto e data da consulta, sem a tag do parceiro e sem WhatsApp", async () => {
    await draw();
    expect(box.querySelector("h3")?.textContent).toBe("Seguro Auto");
    expect(box.textContent).toMatch(/Consultado em \d{2}\/\d{2}\/\d{2,4}/);
    expect(box.textContent).not.toMatch(/Direcionado|Simulad|Expirad/);
    expect(box.querySelector("a")).toBeNull();
  });

  it("foi ao site do parceiro: as duas tags", async () => {
    await draw({ redirected: true });
    expect(box.textContent).toContain("Direcionado ao parceiro");
    expect(box.textContent).toContain("Consultado em");
  });

  it("com contato gravado na consulta, mostra o WhatsApp numa aba nova", async () => {
    await draw({ whatsapp: "https://example.invalid/contato" });
    const link = box.querySelector("a");
    expect(link?.textContent).toBe("Continuar pelo WhatsApp");
    expect(link?.getAttribute("href")).toMatch(/^https:\/\/example\.invalid\/contato\?text=.*Seguro%20Auto/);
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("o botão é \"Cotar novamente\", e fica travado enquanto abre", async () => {
    await draw();
    const button = box.querySelector("button");
    expect(button?.textContent).toBe("Cotar novamente");
    await act(async () => button?.click());
    expect(again).toHaveBeenCalledTimes(1);
    await draw({}, { simulating: true });
    expect(box.querySelector("button")?.disabled).toBe(true);
    expect(box.querySelector("button")?.textContent).toBe("Aguarde...");
  });

  it("erro ao cotar aparece no card, sem caixa vermelha", async () => {
    await draw({}, { error: "Não foi possível abrir." });
    expect(box.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível abrir.");
    expect(box.querySelector(".bg-red-50")).toBeNull();
  });

  it("selo de parceria só quando a tela manda para o card", async () => {
    await draw({ partnership: { label: "Parceria com:", name: "Parceiro Teste" } });
    expect(box.textContent).not.toContain("Parceria com:");
    await draw({}, { partnership: { label: "Parceria com:", name: "Parceiro Teste" } });
    expect(box.textContent).toContain("Parceria com: Parceiro Teste");
  });
});
