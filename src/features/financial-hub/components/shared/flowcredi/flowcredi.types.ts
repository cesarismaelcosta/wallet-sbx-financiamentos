/**
 * @fileoverview Tipos e helpers das jornadas da FlowCredi (Financiamento Imobiliário e Home Equity)
 * @path src/features/financial-hub/components/shared/flowcredi/flowcredi.types.ts
 *
 * Cada step chama o `financial-gateway` via `callSimulation` (core/services/gateway.ts)
 * enviando só os inputs do cliente em `simulation_details` e o `step`:
 *  - EXECUTE_SIMULATION: cards multibanco (tela 1, sem aceites)
 *  - EXECUTE_SIMULATION + `selected`: tabela de amortização de um card (somente leitura)
 *  - SUBMIT_LEAD: envio da proposta (tela 2, com aceites)
 * Valor do imóvel, dados pessoais e limites são resolvidos no servidor.
 *
 * Histórico:
 * - 29/12/2026: `percentOf`: percentual do bem mostrado no campo do valor, nas 3 jornadas (v178).
 * - 27/12/2026: Car Equity com o nome do produto (`conditionLabel`).
 * - 27/12/2026: `flowChosen`: condição marcada no passo de ofertas de Home e Car Equity.
 * - 27/12/2026: imóveis com o CET no lugar da taxa de juros (`costOf`, `rateLabel`).
 * - 27/12/2026: regime de juros e índice (IPCA, TR…) vêm da FlowCredi, também em imóveis; antes o "+ IPCA" saía do
 *   nome do produto. Simulação antiga, sem os campos, continua pelo nome.
 */

import type { BFFUserProfile, HubData } from "@/features/financial-hub/components/shared/types";

/** Uma parcela da tabela devolvida pela FlowCredi. */
export interface FlowParcela {
  parcela: number;
  data: string;
  parcelaBase: number;
  amortizacao: number;
  juros: number;
  dfi: number;
  mip: number;
  tac: number;
  saldoDevedor: number;
  parcelaTotal: number;
}

/** Condições do banco, como o gateway grava em `consult.details`. */
export interface FlowCondition {
  banco: string;
  logoUrl?: string | null; // financial_institutions.logo_url (resolvido no gateway)
  idProduto: string;
  produto: string;
  seguradora: { id: string; nomeProduto: string; nomeSeguradora: string };
  tabela: "SAC" | "PRICE";
  taxaJurosAnual: number;
  taxaJurosMensal: number;
  /** CET em % ao ano: juros, seguros e tarifa, sem a correção do índice. Simulação antiga: sem o campo. */
  cet?: number | null;
  primeiraParcela: number;
  ultimaParcela: number;
  amortizacao: number;
  juros: number;
  mip: number;
  dfi: number;
  tac: number;
  rendaMinima: number;
  /** Valores devolvidos pela FlowCredi para esta condição (simulações antigas: sem os campos). */
  valorEntrada?: number;
  valorFinanciado?: number;
  prazo?: number;
  /** Regime (PRE ou POS) e índice (IPCA, TR…) do catálogo da FlowCredi. Simulação antiga: sem os campos. */
  interestRegime?: string | null;
  rateIndexer?: string | null;
  uf: string;
  regiao: string;
  /** false → condição gravada mas não exibida (rules.visible_bank_conditions). Antigas: sem o campo. */
  visivel?: boolean;
}

/** Uma condição da simulação, como o gateway devolve e grava (`simulation_consults`). */
export interface FlowConsult {
  status_id: number;
  is_selected: boolean;
  message: string | null;
  financial_institution_name: string | null;
  requested_value: number | null;
  down_payment_amount: number | null;
  financed_amount: number | null;
  installments: number | null;
  installment_value: number | null; // 1ª parcela
  amortization_type?: string | null; // SAC | PRICE
  last_installment_value?: number | null; // última parcela
  details?: FlowCondition;
  installment_schedule?: FlowParcela[]; // parcelas mês a mês (só nas condições is_selected)
}

/** Inputs do cliente na simulação (enviados inteiros em `simulation_details`). */
export interface FlowInputs {
  requested_value: number; // valor a financiar (imóveis) ou do crédito (home equity)
  installments: number; // prazo em meses
  monthly_income: number; // renda mensal
  // Home equity: imóvel informado pelo cliente
  property_type?: string;
  property_state?: string;
  property_city?: string;
  property_zip?: string; // CEP do imóvel, só dígitos (8)
  property_value?: number;
  property_paid?: boolean;
  outstanding_balance?: number;
  // Car equity: veículo e perfil informados pelo cliente (POST /processos, produto CGA)
  vehicle_plate?: string;
  vehicle_brand?: string;
  vehicle_model?: string;
  vehicle_year?: string;
  vehicle_model_year?: string;
  vehicle_doors?: string; // não é mais pedido (não existe na API de Processos)
  vehicle_fuel?: string;
  vehicle_value?: number;
  vehicle_state?: string;
  vehicle_owner?: boolean;
  vehicle_paid?: boolean;
  outstanding_bank?: string; // banco do financiamento (veículo não quitado)
  credit_restriction?: boolean; // restrição no SPC/Serasa
  loan_purpose?: string;
  professional_status?: string;
  profession?: string;
  customer_zip?: string;
  customer_address?: string;
}

/** Campos da condição usados para saber o regime e o índice. */
export interface FlowRateFields {
  interestRegime?: string | null;
  rateIndexer?: string | null;
  produto?: string | null;
  idProduto?: string | null;
}

/**
 * Pós-fixado: pelo regime que a FlowCredi informou; sem ele (simulação antiga), pelo nome do produto
 * ("CGI Pós indexado IPCA - ..."). Mesma regra do e-mail (`financial-gateway/flowcredi-rate.ts`).
 */
export const isPosFixado = (c: FlowRateFields): boolean => {
  if (c.interestRegime) return /^P[OÓ]S/i.test(c.interestRegime);
  if (c.rateIndexer) return true;
  return /p[oó]s|ipca/i.test(`${c.produto ?? ""} ${c.idProduto ?? ""}`);
};

/** Nome do índice para o cliente, quando é diferente do código da FlowCredi. */
const INDEX_LABELS: Record<string, string> = { POUPANCA: "poupança", IGPM: "IGP-M" };

/** Final da taxa no pós-fixado: " + IPCA", " + TR"… Pré-fixado ou índice não informado → vazio. */
export const rateIndexSuffix = (c: FlowRateFields): string => {
  if (!isPosFixado(c)) return "";
  const informed = c.rateIndexer?.trim().toUpperCase();
  const index = informed && informed !== "OUTRO" ? informed : /ipca/i.test(`${c.produto ?? ""} ${c.idProduto ?? ""}`) ? "IPCA" : "";
  return index ? ` + ${INDEX_LABELS[index] ?? index}` : "";
};

/** Taxa Balcão (idProduto "Balcao"): taxa base do banco, exibida como "Padrão". */
export const isBalcao = (c: Pick<FlowCondition, "produto" | "idProduto">) => /balc[aã]o/i.test(`${c.idProduto ?? ""} ${c.produto ?? ""}`);

/**
 * Nome da condição para o cliente. Imóveis: produto do banco ("Padrão" no lugar da Taxa Balcão;
 * no banco fica o nome original). Home equity: "Pré-fixado · Price". Car equity: o produto ("Crédito Pessoal"), porque
 * dois deles têm a mesma tabela e o mesmo regime.
 */
export const conditionLabel = (c: FlowCondition, product: FlowProduct) =>
  product === "auto_equity" ? c.produto
    : product === "home_equity"
    ? `${isPosFixado(c) ? "Pós-fixado" : "Pré-fixado"} · ${c.tabela === "SAC" ? "SAC" : "Price"}`
    : isBalcao(c) ? "Padrão" : c.produto;

/**
 * Imóveis: rótulo e valor ao ano que o cliente vê. O CET, quando a FlowCredi informou; sem ele (simulação antiga), a
 * taxa de juros. Nenhum dos dois inclui a correção do índice (TR, IPCA…), que aparece ao lado.
 */
export const costOf = (cet: number | null | undefined, taxaAnual: number): { label: string; value: string } =>
  cet ? { label: "CET", value: `${pct(cet)} a.a.` } : { label: "Taxa de juros", value: `${pct(taxaAnual)} a.a.` };

/** Taxa para o cliente. Imóveis: ao ano, o CET quando há. Home e car equity: ao mês. No pós-fixado, com o índice (+ IPCA, + TR…). */
export const rateLabel = (c: FlowCondition, product: FlowProduct) =>
  product !== "mortgage"
    ? `${pct(c.taxaJurosMensal)} a.m.${rateIndexSuffix(c)}`
    : `${c.cet ? "CET " : ""}${costOf(c.cet, c.taxaJurosAnual).value}${rateIndexSuffix(c)}`;

/** Produto FlowCredi da jornada (gravado em `data.flowProduct` pelo step de simulação). */
export type FlowProduct = "mortgage" | "home_equity" | "auto_equity";

/**
 * Dados do wizard nas jornadas FlowCredi (Imóveis, Home Equity, Car Equity).
 * O wizard nasce com a entidade do cadastro no topo (nome, e-mail, nascimento, endereço).
 */
export interface FlowWizardData extends HubData {
  flowProduct?: FlowProduct;
  flowInputs?: Partial<FlowInputs>; // inputs do cliente (Car Equity preenche passo a passo)
  flowSimulatedWith?: FlowInputs; // inputs da última simulação
  flowResults?: FlowConsult[]; // condições por banco da última simulação
  flowChosen?: string; // Home e Car Equity: condição marcada no passo de ofertas (idProduto)
  flowLeadSent?: boolean;
  acceptedConsentIds?: string[];
  // Cliente (entidade do cadastro no topo do wizard)
  name?: string;
  document?: string;
  phone?: string;
  email?: string;
  birth_date?: string;
  address?: BFFUserProfile["address"];
}
/** Produto da FlowCredi na jornada; sem a marca, imóveis. */
export const flowProductOf = (data: FlowWizardData | null | undefined): FlowProduct =>
  data?.flowProduct === "home_equity" || data?.flowProduct === "auto_equity" ? data.flowProduct : "mortgage";

/** Valor do imóvel: da oferta (imóveis) ou informado pelo cliente (home equity). */
/** Valor do bem: imóvel (imóveis/home equity) ou veículo (car equity). */
export const propertyValueOf = (data: FlowWizardData | null | undefined): number =>
  Number(
    data?.flowInputs?.property_value ?? data?.flowSimulatedWith?.property_value ??
    data?.flowInputs?.vehicle_value ?? data?.flowSimulatedWith?.vehicle_value ?? data?.offer?.offer_value ?? 0,
  );

/** O cliente não mudou valor, prazo nem renda desde a última simulação. */
export const sameInputs = (a?: FlowInputs | null, b?: FlowInputs | null) =>
  !!a &&
  !!b &&
  a.requested_value === b.requested_value &&
  a.installments === b.installments &&
  a.monthly_income === b.monthly_income;

/**
 * Entrada devolvida pela FlowCredi, quando é a mesma em todas as condições exibidas
 * (com subsídio diferente por banco, cada card tem a sua: o texto geral não mostra entrada).
 */
export const commonDownPayment = (conditions: FlowCondition[]): number | null => {
  const values = [...new Set(conditions.map((c) => c.valorEntrada).filter((v): v is number => typeof v === "number" && Number.isFinite(v)))];
  return values.length === 1 && conditions.every((c) => typeof c.valorEntrada === "number") ? values[0] : null;
};

/** O que identifica a condição escolhida no pedido ao gateway. */
export const selectionOf = (c: FlowCondition) => ({
  banco: c.banco,
  idProduto: c.idProduto,
  idSeguradora: c.seguradora?.id,
});

/** Percentual em português ("1,29%"); sem valor, "—". */
export const pct = (n: number | null | undefined, digits = 2) =>
  n === null || n === undefined || isNaN(Number(n))
    ? "—"
    : `${Number(n).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;

/** Prazo em meses como "10 anos e 2 meses". */
export const termLabel = (months: number) => {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const y = years > 0 ? `${years} ${years === 1 ? "ano" : "anos"}` : "";
  const m = rest > 0 ? `${rest} ${rest === 1 ? "mês" : "meses"}` : "";
  return [y, m].filter(Boolean).join(" e ");
};

/** Quanto `part` representa de `total`, em % inteiro (0 sem total). Só para mostrar na tela: não entra em conta nem no envio. */
export const percentOf = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 100) : 0);
