/**
 * @fileoverview Regras da tela Simulações do cliente (/produtos/simulacoes) e do botão "Minhas simulações" da home
 * @path src/features/financial-hub/simulations/simulation-rules.ts
 *
 * Funções puras (sem tela e sem rede), usadas pela rota, pelos cards e pela home, e conferidas em
 * `src/test/simulacoes-cliente.test.ts`:
 * - grupo de cada produto pelo `product_id` (AGENTS.md §5: roteamento por product_id) e as abas de cada grupo;
 * - nomes do `flow` da URL e os produtos de cada um (também na home, no Sandbox e na Ajuda);
 * - Expirado: passou `rules.simulation_validity_days` dias desde a simulação;
 * - Cartão: simulação feita antes de `rules.payment_fees_valid_from` não mostra parcelas e pede "Simular novamente";
 * - aviso de valor: só quando `offer_current_value` difere do valor simulado;
 * - rótulo do valor simulado do lote, por modalidade (`simulatedValueLabel`), igual no card e no painel do lote;
 * - contas sobre as quantidades que o banco devolve (`SimulationCount`): total da seção, de cada aba e vigentes.
 *
 * Em que aba cada simulação fica e quais são as vigentes quem decide é o banco (RPC `get_customer_simulations`):
 * - Financiamento e Cartão = Publicadas (lote `offer_available` true ou null) · Expiradas (pede nova simulação) ·
 *   Encerradas (false, mesmo que já tenha expirado); Crédito = em andamento, com uma aba por produto na tela (expirado e
 *   não enviado ao banco não aparece); Seguro = as consultas, com uma aba por produto na tela (expirada não aparece);
 * - vigentes: Publicadas dentro da validade, Em andamento, e consultas de seguro dentro da validade.
 * `isExpired` e `isFeeTableOutdated` são as mesmas contas da RPC, para o aviso do card: mudou lá, muda aqui.
 *
 * Histórico:
 * - 28/12/2026: `CustomerSimulation.protocol`, o número da solicitação enviada à FlowCredi (v165).
 * - 28/12/2026: rótulo do valor simulado por modalidade do lote (`simulatedValueLabel`).
 * - 28/12/2026: comentário da `SIMULATION_FLOWS`: os e-mails usam os mesmos nomes. Nada muda no funcionamento.
 * - 28/12/2026: seguro com uma aba por produto, como nos empréstimos (`isTabPerProduct`); `PartnerRedirect` é a consulta de seguro,
 *   com ou sem ida ao site do parceiro, com o WhatsApp e o selo gravados nela.
 * - 28/12/2026: nomes do `flow` da URL (`SIMULATION_FLOWS`, `productsOfFlow`, `flowOfProduct`), no padrão da lista de ofertas.
 * - 28/12/2026: tipo `Partnership`; a validade, a Parcela Padrão, o WhatsApp e o selo vêm do histórico da simulação.
 * - 27/12/2026: empréstimos com uma aba por produto (`tabsOf`), momento do card (`proposalStage`, também em imóveis; saiu `approvedBankIndex`), logo na resposta do banco
 *   e a opção marcada pelo cliente (`chosen`).
 * - 27/12/2026: crédito sem a aba Expirados; valor solicitado e garantia (`CreditInfo`) e a linha da dívida (`creditDebtRow`).
 * - 27/12/2026: a aba de cada simulação e as vigentes passaram para a RPC; saíram `tabOf`, `needsNewSimulation`,
 *   `isCurrentSimulation`, `isCurrentRedirect` e `productsWithTotals`; entraram `SimulationCount`, `totalOf` e `firstTabWithItems`.
 * - 27/12/2026: vigência das tarifas do cartão (`payment_fees_valid_from`, `isFeeTableOutdated`) no lugar da dos fatores.
 * - 27/12/2026: saiu `cardFeePercent`: a tarifa do cartão vem gravada, a tela não calcula mais.
 * - 27/12/2026: `installment_options[].fee_percent` (tarifa gravada pela financial-gateway).
 * - 27/12/2026: cartão: parcela em que a tela abre e tarifa; imóveis: banco que aprovou a proposta.
 * - 27/12/2026: CET ao ano de cada banco (`CustomerBank.cet`).
 * - 27/12/2026: status sem texto próprio usa o nome de `status_types`; taxa com regime e índice, resposta de cada
 *   banco e parcelas do cartão gravadas; resumo (`SimulationSummary`) para a home e o menu.
 * - 26/12/2026: CustomerSimulation.whatsapp (contato do parceiro, integration_details) para o botão WhatsApp do card.
 * - 26/12/2026: expiradas viram aba própria (Expiradas) em cartão e financiamento; tabOf prioriza Encerrada > Expirada > Publicada.
 * - 26/12/2026: CustomerOffer ganhou os campos do card de ofertas (fotos, local, lote, modalidade/evento, vendedor).
 * - 26/12/2026: criação.
 */

import { BRL } from "@/features/financial-hub/components/shared/formatters";
import type { OfferCategory } from "@/features/financial-hub/components/shared/renderes/CardOfferV";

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
  /** Cartão: dia em que a tabela de tarifas atual passou a valer. */
  payment_fees_valid_from?: string | null;
  /** Cartão: Parcela Padrão da rota, em que o carrossel de parcelas abre. */
  default_installments?: number | null;
}

/** Quantidade de um produto em uma aba, contada no banco. `current`: as vigentes. */
export interface SimulationCount {
  product_id: number | null;
  tab: SimulationTab;
  total: number;
  current: number;
}

/** Selo de parceria da rota: texto (ex.: "Parceria com:") e nome do parceiro. */
export interface Partnership {
  label: string | null;
  name: string | null;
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
  /** Taxa ao mês (%) da simulação. */
  cet_rate: number | null;
  /** FlowCredi: taxa ao ano (%), regime (PRE/POS), índice (IPCA, TR…), tabela e produto da condição principal. */
  taxa_anual?: number | null;
  regime?: string | null;
  indexador?: string | null;
  tabela?: string | null;
  produto?: string | null;
  id_produto?: string | null;
  amortization_type: string | null;
  /** Contato de WhatsApp do parceiro gravado na simulação (integration_details): número ou URL pronta. */
  whatsapp: string | null;
  /** Protocolo (`processoId`) da solicitação enviada à FlowCredi; nulo sem envio e nos outros parceiros. */
  protocol?: string | null;
  /** Selo "Parceria com:" gravado na simulação (page_configs.offer_panel.partner). Cartão não tem (vem nulo). */
  partnership?: Partnership | null;
  /** Bancos da consulta (carrossel do financiamento): a condição exibida de cada banco na última simulação. */
  banks?: CustomerBank[] | null;
  /** Há condições gravadas para o "Ver detalhes". */
  has_detail?: boolean;
  /** Resposta de cada banco à proposta enviada (FlowCredi). */
  bank_responses?: BankResponse[] | null;
  /** Cartão: parcelas gravadas na simulação (1x, 3x, 6x…). */
  installment_options?: { installments: number; installment_value: number; fee_percent?: number | null }[] | null;
  /** Crédito (home e car equity): valor solicitado e garantia. Nulo nos outros produtos. */
  credit?: CreditInfo | null;
  offer: CustomerOffer | null;
  rules: SimulationRules | null;
}

/** O que o cliente pediu e a garantia que informou no crédito. Campo que não foi gravado vem nulo. */
export interface CreditInfo {
  /** Valor que o cliente digitou. */
  requested_credit: number | null;
  property_type: string | null;
  property_city: string | null;
  property_state: string | null;
  vehicle_year: number | null;
  vehicle_state: string | null;
  /** Já mascarada pelo banco (ABC••23). */
  vehicle_plate: string | null;
  /** Veículo do próprio cliente (true) ou de terceiro (false). */
  vehicle_own: boolean | null;
  /** Valor do imóvel ou do veículo. */
  asset_value: number | null;
  /** Imóvel ou veículo quitado. */
  debt_free: boolean | null;
  debt_amount: number | null;
}

/** Resposta de um banco à proposta enviada, já com o nosso status (`status_types`). */
export interface BankResponse {
  bank: string;
  /** Logo do banco cadastrado; nulo sem associação na tela Bancos. */
  logo?: string | null;
  status_id: number | null;
  status_name: string | null;
}

/**
 * Uma condição da consulta (simulation_consults), para os carrosséis. Financiamento: uma por banco. Crédito (home e car
 * equity): todas as opções da FlowCredi.
 */
export interface CustomerBank {
  consult_id: string;
  bank: string | null;
  logo: string | null;
  is_selected: boolean;
  /** Home e Car Equity: a opção que o cliente marcou no passo de ofertas ao continuar. */
  chosen?: boolean;
  installments: number | null;
  installment_value: number | null;
  last_installment_value: number | null;
  financed_amount: number | null;
  taxa_mensal: number | null;
  taxa_anual: number | null;
  /** CET em % ao ano (FlowCredi), sem a correção do índice; nulo nas simulações antigas. */
  cet?: number | null;
  /** Regime (PRE/POS) e índice (IPCA, TR…) informados pela FlowCredi; nulos nas simulações antigas. */
  regime?: string | null;
  indexador?: string | null;
  /** Tabela de amortização da condição exibida (SAC/PRICE). */
  tabela: string | null;
  /** idProduto/produto da condição (para saber se é pós-fixado/IPCA, como no step). */
  id_produto: string | null;
  produto: string | null;
}

/** Uma consulta de seguro. O seguro não grava simulação: é a visita à página dele, dentro da validade. */
export interface PartnerRedirect {
  id: string;
  created_at: string;
  product_id: number;
  product_name: string | null;
  partner_id: number | null;
  partner_name: string | null;
  page_url: string | null;
  /** A pessoa foi ao site do parceiro. Falso: só consultou. */
  redirected: boolean;
  /** Contato do parceiro gravado na consulta (URL pronta ou número). */
  whatsapp: string | null;
  /** Selo de parceria gravado na consulta. */
  partnership: Partnership | null;
}

/**
 * Rótulo de status do financiamento no card (com "·" separando situação e sub-situação):
 * - "Consulta condições · Não enviada" (9 COM_CONDICOES: simulou, ainda não enviou para análise);
 * - "Enviada para análise · Aguardando" (3 EM_ANALISE / 11 ENVIADO: enviada, nada aprovado nem negado);
 * - "Aprovada" (1 APROVADA / 12 PRE_APROVADO: alguma aprovada);
 * - "Sem oferta aprovada" (2 RECUSADA / 13 NEGADO: alguma negada e nenhuma aprovada).
 * Os demais status (pendente, contrato, paga, cancelada, falha, sem ofertas…) mostram o nome de `status_types`.
 */
export function financingStatusLabel(statusId: number | null, statusName: string | null = null): string | null {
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
      return statusName;
  }
}

/** Status da simulação a partir da aprovação: pré-aprovado, aprovada, em formalização, contrato assinado e paga. */
const APPROVED_STATUS = new Set([12, 1, 14, 5, 6]);

/** Status de resposta negativa: recusada e negado. */
const DENIED_STATUS = new Set([2, 13]);

/** Status de proposta enviada e ainda sem resposta: em análise e enviado. */
const WAITING_STATUS = new Set([3, 11]);

/** Momento do card de empréstimo e de imóveis: o texto da tag e os bancos que aparecem. */
export interface ProposalStage {
  stage: "waiting" | "approved" | "denied";
  /** Já foi enviada aos bancos e aguarda resposta. */
  sent: boolean;
  label: string | null;
  banks: BankResponse[];
}

/**
 * Momento do card de Home Equity, Car Equity e imóveis, pela resposta de cada banco:
 * - algum aprovou (ou pré-aprovou): "Aprovada", só com os bancos que aprovaram;
 * - ninguém aprovou e a proposta foi negada: "Sem ofertas", com os que negaram;
 * - o resto, inclusive um negado com outro ainda analisando: as opções (ou os bancos) da simulação e o status de hoje.
 */
export function proposalStage(simulation: Pick<CustomerSimulation, "status_id" | "status_name" | "bank_responses">): ProposalStage {
  const status = simulation.status_id ?? -1;
  const answers = (simulation.bank_responses ?? []).filter((r) => r.bank && r.status_id != null);
  /** Bancos que responderam com um destes status. */
  const withStatus = (wanted: Set<number>) => answers.filter((r) => wanted.has(r.status_id as number));
  const approved = withStatus(APPROVED_STATUS);
  const inAnalysis = WAITING_STATUS.has(status) || DENIED_STATUS.has(status);
  if (APPROVED_STATUS.has(status) || (inAnalysis && approved.length > 0)) {
    const label = APPROVED_STATUS.has(status) ? financingStatusLabel(status, simulation.status_name) : financingStatusLabel(1);
    return { stage: "approved", sent: true, label, banks: approved };
  }
  if (DENIED_STATUS.has(status) && withStatus(WAITING_STATUS).length === 0) {
    return { stage: "denied", sent: true, label: "Sem ofertas", banks: withStatus(DENIED_STATUS) };
  }
  return { stage: "waiting", sent: inAnalysis, label: financingStatusLabel(inAnalysis ? 3 : simulation.status_id, simulation.status_name), banks: [] };
}

/** Cartão: parcela em que a tela abre. A Parcela Padrão da rota, se foi simulada; senão, o maior prazo. */
export function defaultInstallment(options: number[], configured: number | null | undefined): number {
  const wanted = Number(configured);
  return options.includes(wanted) ? wanted : Math.max(0, ...options);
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
  ],
  insurance: [{ key: "all", label: "Seguros" }],
};

/** Nome da aba de cada empréstimo e seguro. Produto novo desses grupos ganha a aba dele aqui. */
const PRODUCT_TAB_LABELS: Record<number, string> = {
  6: "Home Equity",
  7: "Car Equity",
  9: "Seguro Auto",
  10: "Seguro Residencial",
};

/** Empréstimos e seguros: uma aba por produto e cards verticais, até três por linha. Os demais: abas por situação. */
export const isTabPerProduct = (productId: number): boolean => ["credit", "insurance"].includes(groupOf(productId));

/** Uma aba da tela, com a quantidade. `product`: só nas abas que são de um produto (empréstimos e seguros). */
export interface ScreenTab {
  id: string;
  key: SimulationTab;
  label: string;
  product: number | null;
  total: number;
}

/**
 * Abas da seção, na ordem da tela. Financiamento e cartão: por situação. Empréstimos e seguros: uma por produto que o cliente
 * tem, porque os cards de cada um têm alturas diferentes.
 */
export function tabsOf(counts: SimulationCount[], products: number[]): ScreenTab[] {
  const tabs = TABS_BY_GROUP[groupOf(products[0])];
  if (!isTabPerProduct(products[0])) {
    return tabs.map((t) => ({ id: t.key, key: t.key, label: t.label, product: null, total: totalOf(counts, products, t.key) }));
  }
  return products
    .map((id) => ({ id: String(id), key: tabs[0].key, label: PRODUCT_TAB_LABELS[id] ?? tabs[0].label, product: id, total: totalOf(counts, [id], tabs[0].key) }))
    .filter((t) => t.total > 0);
}

/**
 * Seção da tela → como pedir à função: empréstimo e seguro vão um produto por vez (`6;7`), o da URL primeiro, e vale o primeiro que o
 * cliente tem; nas demais, a seção inteira.
 */
export function requestGroupsOf(products: number[], first: number | null = null): number[][] {
  if (!isTabPerProduct(products[0])) return [products];
  return [...products].sort((a, b) => Number(b === first) - Number(a === first)).map((id) => [id]);
}

/**
 * Nomes do `?flow=` de Minhas simulações, com os produtos de cada um. Cartão, Veículos e Imóveis são os mesmos da lista de
 * ofertas. É a lista mostrada no Sandbox e na Ajuda. Os botões dos e-mails usam os mesmos nomes (`EmailFlow`, em
 * financial-gateway/email-offer-button.ts): mudou aqui, muda lá.
 */
export const SIMULATION_FLOWS: { flow: string; products: number[] }[] = [
  { flow: "Cartão", products: [8] },
  { flow: "Veículos", products: [2, 3, 4, 5] },
  { flow: "Imóveis", products: [1] },
  { flow: "Empréstimos", products: [6, 7] },
  { flow: "Home Equity", products: [6] },
  { flow: "Car Equity", products: [7] },
  { flow: "Seguros", products: [9, 10] },
];

/** Nomes da lista de ofertas que aqui não têm box próprio: abrem em Veículos. */
const OFFER_ONLY_FLOWS: { flow: string; products: number[] }[] = [
  { flow: "Carros", products: [2] },
  { flow: "Caminhões", products: [5] },
];

/** Produtos do `flow` da URL. Sem `flow` ou com nome desconhecido: nenhum (a tela abre no primeiro que o cliente tem). */
export function productsOfFlow(flow: unknown): number[] {
  return [...SIMULATION_FLOWS, ...OFFER_ONLY_FLOWS].find((item) => item.flow === flow)?.products ?? [];
}

/** `flow` que abre a tela no produto. Empréstimo vai pelo nome do produto, para abrir na aba dele. */
export function flowOfProduct(productId: number): string | undefined {
  return SIMULATION_FLOWS.filter((item) => item.products.includes(productId)).sort((a, b) => a.products.length - b.products.length)[0]?.flow;
}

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

/** Cartão: a simulação foi feita antes da vigência das tarifas atuais (`payment_fees_valid_from`, AAAA-MM-DD). */
export function isFeeTableOutdated(
  createdAt: string,
  validFrom: string | null | undefined,
): boolean {
  if (!validFrom) return false;
  const start = new Date(`${validFrom}T00:00:00-03:00`).getTime();
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(created)) return false;
  return created < start;
}

/** O valor do lote mudou desde a simulação (aviso do card). */
export function offerValueChanged(offer: CustomerOffer | null | undefined): boolean {
  if (!offer || offer.offer_current_value == null || offer.offer_value == null) return false;
  return Number(offer.offer_current_value) !== Number(offer.offer_value);
}

/** Rótulo do valor do lote no momento da simulação, pela modalidade (`getOfferCategory`). A lista de ofertas tem os rótulos dela. */
export function simulatedValueLabel(category: OfferCategory): string {
  switch (category) {
    case "leilao_tradicional":
      return "Lance simulado";
    case "tomada_de_preco":
      return "Valor de referência simulado";
    case "mercado_balcao":
    case "compre_ja":
    case "compre_ja_balcao":
      return "Valor simulado por unidade";
    default:
      return "Valor simulado";
  }
}

/** Crédito: a linha da dívida do bem. Quitado = "Situação: Quitado"; com dívida = "Saldo devedor"; sem o dado, sem valor. */
export function creditDebtRow(credit: CreditInfo | null | undefined): { label: string; value: string | null } {
  if (credit?.debt_free == null) return { label: "Situação", value: null };
  if (credit.debt_free) return { label: "Situação", value: "Quitado" };
  return { label: "Saldo devedor", value: credit.debt_amount != null ? BRL(credit.debt_amount) : null };
}

/** Quantidade dos produtos informados, em uma aba ou em todas. */
export function totalOf(counts: SimulationCount[], products: number[], tab?: SimulationTab): number {
  return counts
    .filter((c) => c.product_id !== null && products.includes(c.product_id) && (!tab || c.tab === tab))
    .reduce((sum, c) => sum + c.total, 0);
}

/** Aba em que a seção abre: a primeira com simulação; com tudo vazio, a primeira do grupo. */
export function firstTabWithItems(counts: SimulationCount[], products: number[]): SimulationTab {
  const tabs = TABS_BY_GROUP[groupOf(products[0])];
  return (tabs.find((t) => totalOf(counts, products, t.key) > 0) ?? tabs[0]).key;
}

/** Quantidade de simulações vigentes por produto (botão "Minhas simulações" da home). */
export function currentCountsByProduct(counts: SimulationCount[]): Record<number, number> {
  const current: Record<number, number> = {};
  for (const c of counts) {
    if (c.product_id !== null && c.current > 0) current[c.product_id] = (current[c.product_id] ?? 0) + c.current;
  }
  return current;
}
