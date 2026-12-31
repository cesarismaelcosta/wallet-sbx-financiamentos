/**
 * @fileoverview Testes do botão PDF dos relatórios e do Dashboard
 * @path src/test/pdf-dos-relatorios.test.tsx
 *
 * Cobre `src/features/reports/PdfButton.tsx`: a tela só é preparada durante a impressão, a espera dos gráficos, o desenho de
 * computador fixado, a volta ao normal e o botão nos relatórios. O arquivo PDF é feito pelo navegador e não é testado aqui.
 *
 * Histórico:
 * - 30/12/2026: criado com o botão (v202).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReportFrame } from "@/features/reports/report-ui";

let root: Root;
let box: HTMLElement;
const print = vi.fn();
/** Classe que prepara a tela para a impressão. */
const printing = () => document.documentElement.classList.contains("printing");
/** Folhas de estilo com o tamanho da página. */
const pageStyles = () => [...document.head.querySelectorAll("style")].filter((s) => s.textContent?.includes("@page"));
/** Botão pelo texto. */
const button = (text: string) => [...box.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
/** Abre a moldura dos relatórios. */
const open = (loading = false) => act(async () => {
  root.render(<ReportFrame title="Relatório" description="Texto" onBack={() => {}} onExport={() => {}} exporting={false} ready={!loading} loading={loading} filters={null}>Conteúdo</ReportFrame>);
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  print.mockReset();
  window.print = print;
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  window.dispatchEvent(new Event("afterprint"));
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PDF dos relatórios", () => {
  it("prepara a tela, espera os gráficos, imprime uma vez e volta ao normal", async () => {
    await open();
    button("PDF").click();
    button("PDF").click(); // segundo clique durante a preparação não abre outra impressão
    expect([printing(), pageStyles().length, print.mock.calls.length]).toEqual([true, 1, 0]);
    vi.advanceTimersByTime(600);
    expect(print).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("afterprint"));
    expect([printing(), pageStyles().length]).toEqual([false, 0]);
  });

  it("fixa as regras de largura no desenho de computador e devolve o texto original no fim", async () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = "@media (min-width: 1280px) { .a { color: red; } } @media (max-width: 600px) { .b { color: red; } } @media print { .c { color: red; } }";
    /** Condições de cada regra da folha de teste. */
    const conditions = () => Array.from(style.sheet?.cssRules ?? []).map((rule) => (rule as CSSMediaRule).media.mediaText);
    const original = conditions();
    vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue({ matchMedia: (text: string) => ({ matches: text.includes("min-width") }) } as unknown as WindowProxy);
    await open();
    button("PDF").click();
    expect(conditions()).toEqual(["all", "not all", "print"]);
    window.dispatchEvent(new Event("afterprint"));
    expect(conditions()).toEqual(original);
    style.remove();
    vi.restoreAllMocks();
  });

  it("voltar, Excel e PDF ficam fora do arquivo", async () => {
    await open();
    for (const text of ["Relatórios", "Excel", "PDF"]) expect(button(text).closest("[data-no-print]")).not.toBeNull();
  });

  it("fica desligado enquanto o relatório carrega", async () => {
    await open(true);
    expect([button("PDF").disabled, button("Excel").disabled]).toEqual([true, true]);
  });
});
