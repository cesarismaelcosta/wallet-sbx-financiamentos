/**
 * @fileoverview Opções de Home Equity e Car Equity no carrossel (passo de ofertas e Minhas simulações)
 * @path src/features/financial-hub/components/shared/simulations/condition-options.ts
 *
 * Transforma as condições da FlowCredi, as da simulação na tela (`FlowCondition`) ou as gravadas (`CustomerBank`), nas
 * opções do `ConditionOffer`, com os mesmos nomes e a mesma ordem nos dois lugares. Não calcula nada: parcelas e CET são
 * os que a FlowCredi devolveu (simulação antiga, sem o CET: a taxa de juros ao mês). Conferido em `src/test/card-emprestimo.test.tsx`.
 *
 * `sortForPanel`: a mesma ordem no painel lateral ("Ver detalhes"), nos dois lugares.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 30/12/2026: CET no lugar da taxa de juros (`costLabel`) e parcelas iguais (`fixed`); o "de até" do Car Equity saiu (v204).
 * - 28/12/2026: Car Equity no Price com uma parcela só, a maior (`prefix`) (v172).
 * - 27/12/2026: painel lateral com a mesma ordem das caixas (`sortForPanel`).
 * - 27/12/2026: criação.
 */

import { isBalcao, isPosFixado, pct, rateIndexSuffix, type FlowCondition, type FlowProduct } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { isFixedInstallment } from "../../../../../../supabase/functions/_shared/installment-text";
import type { CustomerBank } from "@/features/financial-hub/simulations/simulation-rules";

/** Uma opção pronta para a tela. */
export interface ConditionOption {
  /** Produto da FlowCredi (`idProduto`): identifica a condição na simulação. */
  id: string;
  /** Primeira linha da caixa: a tabela (home) ou o nome do produto (car). */
  title: string;
  /** Segunda linha: pós ou pré-fixado (home) ou a tabela (car). */
  subtitle: string;
  installments: number;
  first: number;
  last: number | null;
  /** Todas as parcelas iguais: aparece uma só, com "/mês", e sem "Ver detalhes". */
  fixed: boolean;
  /** "CET" ou, na simulação gravada sem ele, "Taxa de juros". */
  costLabel: string;
  /** CET ao ano ("20,15% a.a.") ou taxa ao mês ("1,29% a.m."), e o índice do pós-fixado, como " + IPCA". */
  rate: string | null;
  rateIndex: string;
}

/** Condição com o necessário para nomear, ordenar e mostrar. */
type ConditionFields = Pick<FlowCondition, "idProduto" | "produto" | "interestRegime" | "rateIndexer"> & {
  tabela: string | null;
  taxaJurosMensal: number | null;
  cet?: number | null;
  prazo: number;
  primeiraParcela: number;
  ultimaParcela: number | null;
};

/** O que a ordem da tela usa. */
type SortFields = Pick<ConditionFields, "idProduto" | "produto" | "interestRegime" | "rateIndexer" | "tabela" | "taxaJurosMensal">;

/** SAC ou Price, como o cliente lê. */
const tableName = (tabela: string | null): string => (tabela === "SAC" ? "SAC" : tabela === "PRICE" ? "Price" : "");

/** Uma condição → opção. Car equity: "CGA (Price)" vira "CGA" em cima e "Price" embaixo. */
function toOption(c: ConditionFields, product: FlowProduct, schedule: number[] = []): ConditionOption {
  const isAuto = product === "auto_equity";
  return {
    id: c.idProduto,
    title: isAuto ? c.produto.replace(/\s*\((sac|price)\)\s*$/i, "") : tableName(c.tabela),
    subtitle: isAuto ? tableName(c.tabela) : isPosFixado(c) ? "Pós-fixado" : "Pré-fixado",
    installments: c.prazo,
    first: c.primeiraParcela,
    last: c.ultimaParcela,
    fixed: isFixedInstallment(c.primeiraParcela, c.ultimaParcela, schedule),
    costLabel: c.cet ? "CET" : "Taxa de juros",
    rate: c.cet ? `${pct(c.cet)} a.a.` : c.taxaJurosMensal != null ? `${pct(c.taxaJurosMensal)} a.m.` : null,
    rateIndex: rateIndexSuffix(c),
  };
}

/** Ordem da tela. Home: SAC pós, SAC pré, Price pós e Price pré. Car: da menor taxa para a maior. */
function compare(a: SortFields, b: SortFields, product: FlowProduct): number {
  if (product === "auto_equity") return Number(a.taxaJurosMensal ?? 0) - Number(b.taxaJurosMensal ?? 0);
  return Number(a.tabela !== "SAC") - Number(b.tabela !== "SAC") || Number(isPosFixado(b)) - Number(isPosFixado(a));
}

/**
 * Condições na ordem do painel lateral. Home e Car Equity: a mesma das caixas. Imóveis: Padrão (Balcão) primeiro,
 * depois da menor taxa para a maior.
 */
export function sortForPanel(conditions: FlowCondition[], product: FlowProduct): FlowCondition[] {
  return [...conditions].sort((a, b) =>
    product === "mortgage"
      ? Number(isBalcao(b)) - Number(isBalcao(a)) || a.taxaJurosAnual - b.taxaJurosAnual || a.primeiraParcela - b.primeiraParcela
      : compare(a, b, product),
  );
}

/**
 * Condições da simulação que acabou de voltar (passo de ofertas). `term`: prazo pedido, para condição sem o dela.
 * `scheduleOf`: parcelas mês a mês da condição, para conferir se são todas iguais.
 */
export function optionsFromConditions(
  conditions: FlowCondition[],
  product: FlowProduct,
  term: number,
  scheduleOf: (condition: FlowCondition) => number[] = () => [],
): ConditionOption[] {
  return [...conditions]
    .sort((a, b) => compare(a, b, product))
    .map((c) => toOption({ ...c, prazo: Number(c.prazo ?? term) }, product, scheduleOf(c)));
}

/** Condições gravadas (Minhas simulações), sem a tabela mês a mês: vale a 1ª e a última. Sem parcela ou sem o produto, a condição não entra. */
export function optionsFromBanks(banks: CustomerBank[] | null | undefined, product: FlowProduct): ConditionOption[] {
  return (banks ?? [])
    .filter((b) => b.installment_value != null && b.installments != null && b.id_produto)
    .map((b) => ({
      idProduto: b.id_produto as string,
      produto: b.produto ?? "",
      interestRegime: b.regime,
      rateIndexer: b.indexador,
      tabela: b.tabela,
      taxaJurosMensal: b.taxa_mensal,
      cet: b.cet,
      prazo: Number(b.installments),
      primeiraParcela: Number(b.installment_value),
      ultimaParcela: b.last_installment_value,
    }))
    .sort((a, b) => compare(a, b, product))
    .map((c) => toOption(c, product));
}
