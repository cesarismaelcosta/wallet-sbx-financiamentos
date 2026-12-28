/**
 * @fileoverview Testes do carrossel de fotos dos cards (skeleton e ordem de carregamento)
 * @path src/test/carrossel-de-fotos.test.tsx
 *
 * Cobre `src/components/PhotoCarousel.tsx`: skeleton até a foto carregar, vizinhas só depois da que aparece, foto que
 * falhou, foto já guardada pelo navegador, troca de oferta e card sem foto. Sem rede: o carregamento é simulado.
 *
 * Histórico:
 * - 28/12/2026: criado com o skeleton da foto.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoCarousel } from "@/components/PhotoCarousel";

vi.mock("embla-carousel-react", () => ({ default: () => [vi.fn(), undefined] }));

const PHOTOS = ["a", "b", "c", "d", "e"].map((name) => `https://example.invalid/${name}.jpg`);

let root: Root;
let box: HTMLElement;

/** Desenha o carrossel com as fotos informadas. */
const show = (photos: string[]) => act(async () => {
  root.render(<PhotoCarousel photos={photos} noUpscale prevIcon="<" nextIcon=">" emptyContent="sem foto" errorContent="falhou" />);
});
/** Nomes das fotos que o navegador já está baixando. */
const requested = () => [...box.querySelectorAll("img")].map((img) => img.src.slice(-5, -4));
/** Quantidade de skeletons na tela. */
const skeletons = () => box.querySelectorAll("[data-photo-skeleton]").length;
/** Simula o aviso do navegador para a primeira foto. */
const notify = (event: "load" | "error") => act(async () => { box.querySelector("img")?.dispatchEvent(new Event(event)); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("carrossel de fotos: carregamento", () => {
  it("ao abrir, baixa só a foto que aparece, com o skeleton no lugar", async () => {
    await show(PHOTOS);
    expect(requested()).toEqual(["a"]);
    expect(skeletons()).toBe(1);
  });

  it("a foto carregou: o skeleton dela sai e as duas vizinhas começam a baixar", async () => {
    await show(PHOTOS);
    await notify("load");
    expect(requested()).toEqual(["a", "b", "e"]);
    expect(box.querySelector('[aria-label="1 de 5"] [data-photo-skeleton]')).toBeNull();
    expect(box.querySelector('[aria-label="2 de 5"] [data-photo-skeleton]')).not.toBeNull();
  });

  it("a foto falhou: mostra o aviso, sem skeleton, e as vizinhas baixam", async () => {
    await show(PHOTOS);
    await notify("error");
    const first = box.querySelector('[aria-label="1 de 5"]');
    expect(first?.textContent).toBe("falhou");
    expect(first?.querySelector("[data-photo-skeleton]")).toBeNull();
    expect(requested()).toEqual(["b", "e"]);
  });

  it("foto já guardada pelo navegador: não fica presa no skeleton, mesmo sem o aviso de carregada", async () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(640);
    await show([PHOTOS[0]]);
    expect(skeletons()).toBe(0);
    expect(box.querySelector("img")?.style.maxWidth).toBe("640px");
  });

  it("outra oferta: volta ao skeleton da primeira foto dela", async () => {
    await show(PHOTOS);
    await notify("load");
    await show(["https://example.invalid/x.jpg", "https://example.invalid/y.jpg"]);
    expect(requested()).toEqual(["x"]);
    expect(skeletons()).toBe(1);
  });

  it("sem fotos: mostra o texto, sem skeleton", async () => {
    await show([]);
    expect(box.textContent).toBe("sem foto");
    expect(skeletons()).toBe(0);
  });
});
