/**
 * @fileoverview Testes da mancha cinza atrás das ilustrações dos produtos (`ArtBlob`)
 * @path src/test/mancha-das-ilustracoes.test.tsx
 *
 * Confere que a mancha é decoração (fora do leitor de tela e sem clique), que a forma de cada produto é a mesma da home
 * e que o tom é um só na home, nos quadros e nos steps, com um cinza por tema.
 *
 * Histórico:
 * - 29/12/2026: a página da Conta SBX Pay também tem a mancha (v189).
 * - 29/12/2026: no tema escuro, o desenho claro da home fica escondido até o tema ser conhecido (v186).
 * - 29/12/2026: criado (v182).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ART_BLOB_FILL, ArtBlob, type ArtBlobName } from "@/features/financial-hub/components/shared/ArtBlob";

const ARTS: ArtBlobName[] = ["conta", "cartao", "financiamentoveiculos", "financiamentoimoveis", "carhomeequity", "seguros"];
/** Código de um arquivo de `src`. */
const source = (path: string) => readFileSync(resolve(__dirname, "..", path), "utf8");
const home = source("routes/produtos.index.lazy.tsx");

describe("mancha atrás das ilustrações", () => {
  it.each(ARTS)("%s: a mesma forma e o mesmo tom da home, sem leitor de tela nem clique", (art) => {
    const box = document.createElement("div");
    box.innerHTML = renderToStaticMarkup(<ArtBlob art={art} />);
    const svg = box.querySelector("svg");
    const beforeImage = home.slice(0, home.indexOf(`/assets/home/${art}-dark-960.webp`));
    expect(box.querySelector("path")?.getAttribute("d")).toBe([...beforeImage.matchAll(/d="(M[^"]+)"/g)].at(-1)?.[1]);
    for (const name of ["pointer-events-none", ...ART_BLOB_FILL.split(" ")]) expect(svg?.classList.contains(name)).toBe(true);
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
  });

  it("home: todas as manchas usam o tom único, com um cinza por tema", () => {
    expect(home.match(/viewBox="0 0 200 200"/g)).toHaveLength(14);
    expect(home.match(/w-full h-full \$\{ART_BLOB_FILL\}/g)).toHaveLength(14);
    expect(ART_BLOB_FILL).toMatch(/^fill-neutral-\d+ dark:fill-neutral-\d+$/);
  });

  it("home: no escuro, o desenho claro não aparece sobre a mancha enquanto a página carrega", () => {
    expect(home.match(/mix-blend-multiply/g)).toHaveLength(14);
    expect(home.match(/mix-blend-multiply dark:invisible /g)).toHaveLength(14);
    expect(home.match(/key=\{nightMode \? "dark" : "light"\} \{\.\.\.revealOnLoad\}/g)).toHaveLength(14);
  });

  it("página da Conta: tem a mancha, e no escuro o desenho claro não aparece sobre ela ao carregar", () => {
    const page = source("routes/sbxpay.lazy.tsx");
    expect(page.match(/<ArtBlob art="conta" /g)).toHaveLength(1);
    expect(page.match(/mix-blend-multiply/g)).toHaveLength(1);
    expect(page).toContain("relative mix-blend-multiply dark:invisible ");
    expect(page).toContain('key={nightMode ? "dark" : "light"}');
  });

  it("quadros e steps com ilustração de produto têm a mancha", () => {
    const steps = "features/financial-hub/components/products";
    for (const path of [
      "routes/produtos.simulacoes.lazy.tsx",
      `${steps}/financial/card/steps/Step1Simulation.tsx`,
      `${steps}/financial/veiculos/steps/Step1Simulation.tsx`,
      `${steps}/financial/veiculos/steps/Step2Confirm.tsx`,
      `${steps}/financial/imoveis/steps/Step4Confirm.tsx`,
      `${steps}/credit/home-equity/steps/Step5Confirm.tsx`,
      `${steps}/credit/auto-equity/steps/Step6Confirm.tsx`,
      `${steps}/insurance/auto/steps/Step1PartnersPanel.tsx`,
      "features/financial-hub/components/shared/flowcredi/FlowOffersStep.tsx",
    ]) {
      const code = source(path);
      expect(code.match(/<ArtBlob /g)?.length, path).toBe(code.match(/\/assets\/home\/[^"`]*-dark-/g)?.length);
    }
  });
});
