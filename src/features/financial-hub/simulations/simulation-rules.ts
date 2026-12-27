/**
 * @fileoverview Regras da tela Simulações do cliente (/produtos/simulacoes) e do botão "Minhas simulações" da home
 * @path src/features/financial-hub/simulations/simulation-rules.ts
 *
 * Funções puras (sem tela e sem rede), usadas pela rota, pelos cards e pela home, e conferidas em
 * `src/test/simulacoes-cliente.test.ts`:
 * - grupo de cada produto pelo `product_id` (AGENTS.md §5: roteamento por product_id);
 * - abas: Financiamento e Cartão = Publicadas (lote `offer_available` true ou null) · Encerradas (false);
 *   Crédito = Em andamento · Expirados; Seguro = uma lista só;
 * - Expirado: passou `rules.simulation_validity_days` dias desde a simulação;
 * - Cartão: simulação feita antes de `rules.payment_factors_valid_from` não mostra parcelas e pede "Simular novamente";
 * - aviso de valor: só quando `offer_current_value` difere do valor simulado;
 * - vigentes (box azul da home): Publicadas sem expirar, Em andamento, e idas ao parceiro dentro da validade.
 *
 * Histórico:
 * - 26/12/2026: CustomerSimulation.whatsapp (contato do parceiro, integration_details) para o botão WhatsApp do card.
 * - 26/12/2026: expiradas viram aba própria (Expiradas) em cartão e financiamento; tabOf prioriza Encerrada > Expirada > Publicada.
 * - 26/12/2026: CustomerOffer ganhou os campos do card de ofertas (fotos, local, lote, modalidade/evento, vendedor).
 * - 26/12/2026: criação.
 */

import type { FlowConsult } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";

/** Grupos da tela, cada um com as suas abas. */
export type SimulationGroup = "financing" | "card" | "credit" | "insurance";

/** Aba de uma simulação dentro do grupo. */
export type SimulationTab = "published" | "closed" | "active" | "expired" | "all";

/** Lote da simulação, como a `sbx-simulation-query` devolve. Mesmos campos do card de ofertas (CardOfferV). */
export interface CustomerOffer {
  offer_id: string | null;
  offer_description: string | null;
  offer_detailed_description?: string | null;
  offer_value: number | null;
  offer_current_value: number | null;
  offer_available: boolean | null;
  offer_checked_at: string | null;
  event_description?: string | null;
  event_end_date: string | null;
  /** Categoria e subcategoria do lote (offer_details), como no card do screening. */
  category?: string | null;
  subcategory?: string | null;
  offer_type_id?: number | null;
  is_shopping?: boolean | null;
  lot_number?: string | number | null;
  price_formatted?: string | null;
  system_metric?: string | null;
  offer_status_sold?: boolean | null;
  location?: { city?: string | null; state?: string | null } | null;
  photos?: { link?: string; highlight?: boolean }[] | null;
  event?: {
    event_end_date?: string | null;
    modality_id?: number | null;
    modality_desc?: string | null;
  } | null;
  seller?: { trade_name?: string | null } | null;
}

/** Regras da rota que valem para a tela. */
export interface SimulationRules {
  simulation_validity_days?: number | null;
  payment_factors_valid_from?: string | null;
  /** Cartão: fator por nº de parcelas (parcela = valor do lote × fator). Ex.: { "1": 1.03, "18": 0.07 }. */
  payment_factors?: Record<string, number> | null;
}

/** Uma simulação do cliente. */
export interface CustomerSimulation {
  id: string;
  created_at: string;
  product_id: number;
  product_name: string | null;
  partner_id: number | null;
  partner_name: string | null;
  status_id: number | null;
  status_name: string | null;
  financial_institution: { id: number; name: string; logo_url: string | null } | null;
  requested_value: number | null;
  financed_amount: number | null;
  down_payment_amount: number | null;
  down_payment_percentage: number | null;
  installments: number | null;
  installment_value: number | null;
  last_installment_value: number | null;
  cet_rate: number | null;
  amortization_type: string | null;
  /** Contato de WhatsApp do parceiro (integration_details do produto): número ou URL pronta. */
  whatsapp: string | null;
  /** Selo "Parceria com:" do config (page_configs.offer_panel.partner). Cartão não tem (vem nulo). */
  partnership?: { label: string | null; name: string | null } | null;
  /** Bancos da consulta (carrossel do financiamento): um por banco distinto (o mais recente). */
  banks?: CustomerBank[] | null;
  /** Condições da consulta FlowCredi (uma por banco+produto, deduplicadas): alimenta os blocos e o painel. */
  consults?: FlowConsult[] | null;
  offer: CustomerOffer | null;
  rules: SimulationRules | null;
}

/** Um banco retornado na consulta (simulation_consults), para o carrossel do financiamento. */
export interface CustomerBank {
  consult_id: string;
  bank: string | null;
  logo: string | null;
  is_selected: boolean;
  installments: number | null;
  installment_value: number | null;
  last_installment_value: number | null;
  financed_amount: number | null;
  taxa_mensal: number | null;
  taxa_anual: number | null;
  /** Tabela de amortização da condição exibida (SAC/PRICE). */
  tabela: string | null;
  /** idProduto/produto da condição (para saber se é pós-fixado/IPCA, como no step). */
  id_produto: string | null;
  produto: string | null;
}

/** Uma ida ao site do parceiro (seguro). */
export interface PartnerRedirect {
  id: string;
  created_at: string;
  product_id: number;
  product_name: string | null;
  partner_id: number | null;
  partner_name: string | null;
  page_url: string | null;
  rules: SimulationRules | null;
}

/**
 * Rótulo de status do financiamento no card (com "·" separando situação e sub-situação):
 * - "Consulta condições · Não enviada" (9 COM_CONDICOES: simulou, ainda não enviou para análise);
 * - "Enviada para análise · Aguardando" (3 EM_ANALISE / 11 ENVIADO: enviada, nada aprovado nem negado);
 * - "Aprovada" (1 APROVADA / 12 PRE_APROVADO: alguma aprovada);
 * - "Sem oferta aprovada" (2 RECUSADA / 13 NEGADO: alguma negada e nenhuma aprovada).
 */
export function financingStatusLabel(statusId: number | null): string | null {
  switch (statusId) {
    case 9:
      return "Consulta condições · Não enviada";
    case 3:
    case 11:
      return "Enviada para análise · Aguardando";
    case 1:
    case 12:
      return "Aprovada";
    case 2:
    case 13:
      return "Sem oferta aprovada";
    default:
      return null;
  }
}

/** Grupo de cada produto (product_types.id). */
const GROUP_BY_PRODUCT: Record<number, SimulationGroup> = {
  1: "financing", // Fin. Imobiliário
  2: "financing", // Fin. Carros
  3: "financing", // Fin. Máquinas Agrícolas
  4: "financing", // Fin. Máquinas Amarelas
  5: "financing", // Fin. Caminhões
  6: "credit", // Home Equity
  7: "credit", // Car Equity
  8: "card", // Cartão de Crédito
  9: "insurance", // Seguro Auto
  10: "insurance", // Seguro Residencial
};

/** Abas de cada grupo, na ordem da tela, com o nome mostrado. */
export const TABS_BY_GROUP: Record<SimulationGroup, { key: SimulationTab; label: string }[]> = {
  financing: [
    { key: "published", label: "Publicadas" },
    { key: "expired", label: "Expiradas" },
    { key: "closed", label: "Encerradas" },
  ],
  card: [
    { key: "published", label: "Publicadas" },
    { key: "expired", label: "Expiradas" },
    { key: "closed", label: "Encerradas" },
  ],
  credit: [
    { key: "active", label: "Em andamento" },
    { key: "expired", label: "Expirados" },
  ],
  insurance: [{ key: "all", label: "Idas ao parceiro" }],
};

/** Grupo do produto; produto sem grupo cai em financiamento (lote). */
export function groupOf(productId: number): SimulationGroup {
  return GROUP_BY_PRODUCT[productId] ?? "financing";
}

/** Passou a validade da rota (`simulation_validity_days`) desde a data da simulação. Sem validade = não expira. */
export function isExpired(
  createdAt: string,
  validityDays: number | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!validityDays || validityDays <= 0) return false;
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return false;
  return now.getTime() - created > validityDays * 24 * 60 * 60 * 1000;
}

/** Cartão: a simulação foi feita antes da vigência dos fatores atuais (`payment_factors_valid_from`, AAAA-MM-DD). */
export function isFactorTableOutdated(
  createdAt: string,
  validFrom: string | null | undefined,
): boolean {
  if (!validFrom) return false;
  const start = new Date(`${validFrom}T00:00:00-03:00`).getTime();
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(created)) return false;
  return created < start;
}

/** Aba da simulação dentro do grupo do produto. */
export function tabOf(simulation: CustomerSimulation, now: Date = new Date()): SimulationTab {
  const group = groupOf(simulation.product_id);
  if (group === "credit") {
    return isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now)
      ? "expired"
      : "active";
  }
  if (group === "insurance") return "all";
  // Encerrada (lote fora de negócio) tem prioridade; depois expirada (pede nova simulação); senão publicada.
  if (simulation.offer?.offer_available === false) return "closed";
  if (needsNewSimulation(simulation, now)) return "expired";
  return "published";
}

/** A simulação pede "Simular novamente": expirou (financiamento) ou os fatores mudaram (cartão). */
export function needsNewSimulation(
  simulation: CustomerSimulation,
  now: Date = new Date(),
): boolean {
  const group = groupOf(simulation.product_id);
  if (group === "card")
    return isFactorTableOutdated(
      simulation.created_at,
      simulation.rules?.payment_factors_valid_from,
    );
  if (group === "financing")
    return isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now);
  return false;
}

/** O valor do lote mudou desde a simulação (aviso do card). */
export function offerValueChanged(offer: CustomerOffer | null | undefined): boolean {
  if (!offer || offer.offer_current_value == null || offer.offer_value == null) return false;
  return Number(offer.offer_current_value) !== Number(offer.offer_value);
}

/** A simulação conta como vigente no box azul da home. */
export function isCurrentSimulation(
  simulation: CustomerSimulation,
  now: Date = new Date(),
): boolean {
  const tab = tabOf(simulation, now);
  if (tab === "active") return true;
  if (tab === "published")
    return !isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now);
  return false;
}

/** A ida ao parceiro (seguro) ainda está dentro da validade. */
export function isCurrentRedirect(redirect: PartnerRedirect, now: Date = new Date()): boolean {
  return !isExpired(redirect.created_at, redirect.rules?.simulation_validity_days, now);
}

/** Quantidade de simulações vigentes por produto (botão "Minhas simulações" da home). */
export function currentCountsByProduct(
  simulations: CustomerSimulation[],
  redirects: PartnerRedirect[],
  now: Date = new Date(),
): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const simulation of simulations) {
    if (isCurrentSimulation(simulation, now))
      counts[simulation.product_id] = (counts[simulation.product_id] ?? 0) + 1;
  }
  for (const redirect of redirects) {
    if (isCurrentRedirect(redirect, now))
      counts[redirect.product_id] = (counts[redirect.product_id] ?? 0) + 1;
  }
  return counts;
}

/** Produtos que o cliente tem (simulação ou ida ao parceiro), com o total de cada um, na ordem do primeiro uso. */
export function productsWithTotals(
  simulations: CustomerSimulation[],
  redirects: PartnerRedirect[],
): { productId: number; name: string; total: number }[] {
  const map = new Map<number, { productId: number; name: string; total: number }>();
  for (const item of [...simulations, ...redirects]) {
    const entry = map.get(item.product_id) ?? {
      productId: item.product_id,
      name: item.product_name ?? `Produto ${item.product_id}`,
      total: 0,
    };
    entry.total += 1;
    map.set(item.product_id, entry);
  }
  return [...map.values()].sort((a, b) => a.productId - b.productId);
}
