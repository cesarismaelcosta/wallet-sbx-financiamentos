/**
 * @fileoverview Testes do carrossel de bancos da lista de Simulações do backoffice
 * @path src/test/bancos-na-lista.test.tsx
 *
 * Cobre `BankStack.tsx`: setas e posição com um, dois, três ou mais bancos, a volta ao primeiro, o clique na seta sem abrir os
 * detalhes da linha, o arrasto com o mouse ou o dedo, banco sem logo e a linha sem a lista de bancos.
 *
 * Histórico:
 * - 30/12/2026: criação (v213).
 */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BankStack, bankPlace, banksOfRow, type SimulationBank } from "@/components/backoffice/BankStack";

const NAMES = ["Inter", "Caixa", "Itaú", "Santander", "Bradesco"];
/** Os primeiros bancos da lista, cada um com a sua parcela. */
const banks = (total: number): SimulationBank[] =>
  NAMES.slice(0, total).map((name, i) => ({ id: i + 1, name, logo_url: `https://exemplo.test/${i + 1}.png`, installments: 336, installment_value: 900 + i }));

let root: Root;
let box: HTMLElement;
const openDetails = vi.fn();

/** Linha da lista: o clique abre os detalhes, e a parcela é a do banco na frente. */
function Row({ list }: { list: SimulationBank[] }) {
  const [index, setIndex] = useState(0);
  return (
    <div onClick={openDetails}>
      <BankStack banks={list} index={index} onChange={setIndex} />
      <output>{list[index]?.installment_value}</output>
    </div>
  );
}

const show = (list: SimulationBank[]) => act(() => root.render(<Row list={list} />));
const arrow = (label: string) => box.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const click = (label: string) => act(() => arrow(label)!.click());
/** Nome do banco na frente e a posição escrita embaixo. */
const front = () => [box.querySelector<HTMLImageElement>('[aria-hidden="false"] img')?.alt, box.querySelector("[aria-live]")?.textContent];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  openDetails.mockClear();
  // O jsdom não tem ponteiro de verdade para capturar
  HTMLElement.prototype.setPointerCapture = vi.fn();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

describe("bancos na lista de simulações", () => {
  it("sem banco não mostra nada; com um, só a logo, sem setas nem posição", () => {
    show([]);
    expect(box.querySelectorAll("img, button")).toHaveLength(0);
    show(banks(1));
    expect(box.querySelector("img")?.alt).toBe("Inter");
    expect(box.querySelectorAll("button, [aria-live]")).toHaveLength(0);
  });

  it("com dois, uma seta só, que alterna entre eles", () => {
    show(banks(2));
    expect(arrow("Banco anterior")).toBeNull();
    expect(front()).toEqual(["Inter", "1/2"]);
    click("Próximo banco");
    expect(front()).toEqual(["Caixa", "2/2"]);
    click("Próximo banco");
    expect(front()).toEqual(["Inter", "1/2"]);
  });

  it.each([3, 5])("com %i, dá a volta nos dois sentidos", (total) => {
    show(banks(total));
    click("Banco anterior");
    expect(front()).toEqual([NAMES[total - 1], `${total}/${total}`]);
    for (let i = 0; i < total; i++) {
      click("Próximo banco");
      expect(front()).toEqual([NAMES[i], `${i + 1}/${total}`]);
    }
  });

  it("a parcela acompanha o banco da frente, e a seta não abre os detalhes", () => {
    show(banks(3));
    click("Próximo banco");
    expect(box.querySelector("output")?.textContent).toBe("901");
    expect(openDetails).not.toHaveBeenCalled();
    act(() => box.querySelector<HTMLElement>('[aria-hidden="false"]')!.click());
    expect(openDetails).toHaveBeenCalledTimes(1);
  });

  it("arrastar troca o banco sem abrir os detalhes; movimento curto não troca", () => {
    show(banks(5));
    /** Aperta na logo da frente, anda `distance` px e solta; o navegador manda o clique no fim. */
    const drag = (distance: number, end = "pointerup") => {
      const target = box.querySelector<HTMLElement>('[aria-hidden="false"]')!;
      const send = (type: string, clientX: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, button: 0 })));
      send("pointerdown", 100);
      send("pointermove", 100 + distance);
      send(end, 100 + distance);
      send("click", 100 + distance);
    };
    drag(-20);
    expect(front()).toEqual(["Caixa", "2/5"]);
    drag(20);
    drag(20);
    expect(front()).toEqual(["Bradesco", "5/5"]);
    drag(8);
    drag(-20, "pointercancel");
    expect(front()).toEqual(["Bradesco", "5/5"]);
    expect(openDetails).not.toHaveBeenCalled();
    drag(2);
    expect(openDetails).toHaveBeenCalledTimes(1);
    click("Próximo banco");
    expect(front()).toEqual(["Inter", "1/5"]);
  });

  it("um vizinho de cada lado e o resto fora da vista", () => {
    expect([0, 1, 2, 3, 4].map((position) => bankPlace(position, 0, 5))).toEqual([0, 1, null, null, -1]);
    expect([0, 1].map((position) => bankPlace(position, 1, 2))).toEqual([1, 0]);
  });

  it("banco sem logo mostra o ícone, com o nome", () => {
    show([{ ...banks(1)[0], logo_url: null }]);
    expect(box.querySelector("img")).toBeNull();
    expect(box.querySelector('[title="Inter"] svg')).not.toBeNull();
  });

  it("linha sem a lista de bancos usa o principal da simulação", () => {
    const main = { id: 77, name: "Inter", logo_url: null };
    const row = { installments: 336, installment_value: 924.08 };
    expect(banksOfRow({ ...row, financial_institutions: main })).toEqual([{ ...main, ...row }]);
    expect(banksOfRow({ ...row, banks: null, financial_institutions: null })).toEqual([]);
    expect(banksOfRow({ ...row, banks: banks(2), financial_institutions: main })).toHaveLength(2);
  });
});
