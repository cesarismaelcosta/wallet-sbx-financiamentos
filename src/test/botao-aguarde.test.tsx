/**
 * @fileoverview Teste do conteúdo de botão que não muda de tamanho enquanto carrega (`BusyContent`)
 * @path src/test/botao-aguarde.test.tsx
 *
 * O jsdom não mede tela: o teste confere que o texto original continua no lugar (invisível, ocupando a largura) e que
 * o aviso entra na mesma célula, e que os botões da home usam o componente.
 *
 * Histórico:
 * - 28/12/2026: o botão Simulações grava a visita e também mostra "Aguarde...".
 * - 27/12/2026: o botão Simulações trava como os de produto.
 * - 27/12/2026: criação.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BusyContent } from "@/features/financial-hub/components/shared/BusyContent";

describe("botão com Aguarde...", () => {
  it("carregando: o texto original fica invisível no lugar, com o aviso por cima", () => {
    const html = renderToStaticMarkup(<BusyContent busy="Aguarde...">Carros financiados</BusyContent>);
    const box = document.createElement("div");
    box.innerHTML = html;
    const [original, notice] = Array.from(box.querySelectorAll("span > span"));
    expect(original.textContent).toBe("Carros financiados");
    expect(original.classList.contains("invisible")).toBe(true);
    expect(original.getAttribute("aria-hidden")).toBe("true");
    expect(notice.textContent).toBe("Aguarde...");
    for (const part of [original, notice]) expect(part.className).toContain("col-start-1 row-start-1");
  });

  it("sem carregar: só o texto original, visível", () => {
    const html = renderToStaticMarkup(<BusyContent busy={null}>Carros financiados</BusyContent>);
    expect(html).toContain("Carros financiados");
    expect(html).not.toContain("invisible");
    expect(html).not.toContain("aria-hidden");
  });

  it("home: todo Aguarde... dos botões passa pelo componente", () => {
    const home = readFileSync(resolve(__dirname, "../routes/produtos.index.lazy.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(home.match(/Aguarde\.\.\./g)).toHaveLength(4); // produtos, Simulações, conta e "Como funciona a conta"
    expect(home.match(/<BusyContent/g)).toHaveLength(4);
  });

  it("home: o botão Simulações trava junto com os de produto", () => {
    const home = readFileSync(resolve(__dirname, "../routes/produtos.index.lazy.tsx"), "utf8");
    expect(home).toMatch(/const isLocked = loading \|\| isVerifying;/);
    expect(home).toMatch(/disabled=\{isLocked\}\s+onClick=\{openSimulations\}/);
    expect(home).toMatch(/disabled=\{isLocked\}\s+onClick=\{\(\) => handleProductClick\(configKey\)\}/);
  });
});
