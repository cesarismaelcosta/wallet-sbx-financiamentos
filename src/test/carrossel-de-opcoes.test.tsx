/**
 * @fileoverview Testes do carrossel de opções das simulações (bancos, parcelas do cartão e condições de empréstimo)
 * @path src/test/carrossel-de-opcoes.test.tsx
 *
 * Cobre `OptionCarousel` pelos três usos: sem setas quando tudo cabe, setas quando não cabe, opção clicada no meio da faixa e
 * a troca dos valores; e `condition-options.ts`: ordem e nomes das opções de Home e Car Equity. O jsdom não mede tela: a
 * largura da faixa e das caixas é informada pelo teste.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InstallmentOffer } from "@/features/financial-hub/components/products/financial/card/InstallmentOffer";
import { BankCarousel } from "@/features/financial-hub/components/shared/simulations/BankCarousel";
import { ConditionOffer } from "@/features/financial-hub/components/shared/simulations/ConditionOffer";
import { optionsFromBanks, optionsFromConditions } from "@/features/financial-hub/components/shared/simulations/condition-options";
import type { FlowCondition } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import type { CustomerBank } from "@/features/financial-hub/simulations/simulation-rules";

/** Condição da FlowCredi de teste. */
const condition = (idProduto: string, produto: string, tabela: string, taxa: number, extra: Partial<FlowCondition> = {}) =>
  ({ banco: "Flow", idProduto, produto, tabela, taxaJurosMensal: taxa, primeiraParcela: 5000 + taxa, ultimaParcela: 2000, prazo: 120, ...extra }) as FlowCondition;
/** As quatro opções do Home Equity, fora de ordem. */
const HOME = [
  condition("CGI_PRE_PRICE", "CGI Pré indexado - Price", "PRICE", 1.49),
  condition("CGI_POS_IPCA_PRICE", "CGI Pós indexado IPCA - Price", "PRICE", 1.19),
  condition("CGI_PRE_SAC", "CGI Pré indexado - SAC", "SAC", 1.49),
  condition("CGI_POS_IPCA_SAC", "CGI Pós indexado IPCA - SAC", "SAC", 1.29),
];
/** As três do Car Equity. */
const CAR = [condition("cheque_especial", "Cheque Especial", "SAC", 8), condition("CGA_PRICE", "CGA (Price)", "PRICE", 1.85), condition("credito_pessoal", "Crédito Pessoal", "SAC", 4.6)];

let root: Root;
let box: HTMLElement;
const scrollTo = vi.fn();
/** Largura da faixa e do conteúdo, que o jsdom não mede. */
let visible = 300;
let content = 300;

/** Botões de opção (sem as setas). */
const options = () => [...box.querySelectorAll<HTMLButtonElement>("[data-option]")];
/** Seta pelo nome. */
const arrow = (name: string) => box.querySelector(`[aria-label="${name}"]`);
/** Texto, com espaço comum no lugar do que o Intl usa no R$. */
const text = () => (box.textContent ?? "").replace(/\u00a0/g, " ");

/** Opções de empréstimo com a escolha guardada, como nas telas. */
function Loan({ list }: { list: ReturnType<typeof optionsFromConditions> }) {
  const [selected, setSelected] = useState(0);
  return <ConditionOffer options={list} selected={selected} onSelect={setSelected} />;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  visible = 300;
  content = 300;
  scrollTo.mockReset();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => visible);
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => content);
  HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof HTMLElement.prototype.scrollTo;
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("opções de empréstimo: nomes e ordem", () => {
  it("home: SAC pós, SAC pré, Price pós e Price pré, com o índice só no pós", () => {
    const list = optionsFromConditions(HOME, "home_equity", 120);
    expect(list.map((o) => `${o.title} ${o.subtitle}`)).toEqual(["SAC Pós-fixado", "SAC Pré-fixado", "Price Pós-fixado", "Price Pré-fixado"]);
    expect(list.map((o) => `${o.rate}${o.rateIndex}`)).toEqual(["1,29% a.m. + IPCA", "1,49% a.m.", "1,19% a.m. + IPCA", "1,49% a.m."]);
  });

  it("car: da menor taxa para a maior, com o nome do produto e a tabela embaixo", () => {
    expect(optionsFromConditions(CAR, "auto_equity", 48).map((o) => `${o.title} / ${o.subtitle}`)).toEqual(["CGA / Price", "Crédito Pessoal / SAC", "Cheque Especial / SAC"]);
  });

  it("condições gravadas dão as mesmas opções da tela da simulação; sem parcela, não entra", () => {
    const banks = HOME.map((c) => ({
      id_produto: c.idProduto, produto: c.produto, tabela: c.tabela, taxa_mensal: c.taxaJurosMensal, installments: 120,
      installment_value: c.primeiraParcela, last_installment_value: c.ultimaParcela,
    })) as CustomerBank[];
    expect(optionsFromBanks(banks, "home_equity")).toEqual(optionsFromConditions(HOME, "home_equity", 120));
    expect(optionsFromBanks([{ ...banks[0], installment_value: null }], "home_equity")).toEqual([]);
    expect(optionsFromBanks(null, "home_equity")).toEqual([]);
  });

  it("prazo que a condição não trouxe é o que o cliente pediu", () => {
    expect(optionsFromConditions([{ ...HOME[0], prazo: undefined }], "home_equity", 90)[0].installments).toBe(90);
  });
});

describe("carrossel de opções", () => {
  it("tudo cabe: sem setas; clicar troca parcelas e taxa sem mexer na faixa", async () => {
    await act(async () => { root.render(<Loan list={optionsFromConditions(HOME, "home_equity", 120)} />); });
    expect(options()).toHaveLength(4);
    expect(arrow("Próximas opções")).toBeNull();
    expect(text()).toContain("R$ 5.001,29");
    await act(async () => { options()[3].click(); });
    expect(options().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "true"]);
    expect(text()).toContain("R$ 5.001,49");
    expect(text()).toContain("Taxa de juros 1,49% a.m.");
    expect(text()).not.toContain("IPCA");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("cartão com 18 prazos: aparece a seta, e o prazo clicado vai para o meio", async () => {
    content = 900;
    const terms = Array.from({ length: 18 }, (_, i) => ({ installments: i + 1, installment_value: 1000 / (i + 1), fee_percent: 1 }));
    await act(async () => { root.render(<InstallmentOffer options={terms} defaultInstallments={12} />); });
    expect(options()).toHaveLength(18);
    expect(arrow("Opções anteriores")).toBeNull();
    expect(arrow("Próximas opções")).not.toBeNull();
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "auto" }));
    await act(async () => { options()[17].click(); });
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "smooth" }));
    expect(text()).toContain("18xR$ 55,56");
  });

  it("imóveis com 12 bancos: aparece a seta, e clicar avisa qual banco", async () => {
    content = 620;
    const select = vi.fn();
    const banks = Array.from({ length: 12 }, (_, i) => ({ consult_id: String(i), bank: `Banco ${i}`, logo: null }));
    await act(async () => { root.render(<BankCarousel banks={banks} selected={0} onSelect={select} />); });
    expect(arrow("Próximas opções")).not.toBeNull();
    await act(async () => { options()[7].click(); });
    expect(select).toHaveBeenCalledWith(7);
  });
});
