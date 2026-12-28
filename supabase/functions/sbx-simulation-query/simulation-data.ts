/**
 * @fileoverview Leitura dos parâmetros da `sbx-simulation-query` (seções, aba, página e id) e formato do detalhe
 * @path supabase/functions/sbx-simulation-query/simulation-data.ts
 *
 * Funções puras, sem banco e sem rede, usadas por `sbx-simulation-query/index.ts` e conferidas em
 * `src/test/consulta-simulacoes.test.ts`.
 *
 * Histórico:
 * - 28/12/2026: comentário da `chooseSection`: o seguro conta por consulta, e não por ida ao parceiro.
 * - 27/12/2026: parâmetros da página (`sections`, `tab`, `page`); saiu o `toSummary`: o resumo agora é só a contagem do banco.
 * - 27/12/2026: resumo com a vigência das tarifas do cartão (`payment_fees_valid_from`), no lugar da dos fatores.
 * - 27/12/2026: criação.
 */

/** UUID de simulação aceito na query string `simulation_id`. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `simulation_id` da query string: em minúsculas quando é um UUID; qualquer outra coisa → null. */
export function parseSimulationId(value: string | null): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

/** Quantidade de um produto em uma aba, como a RPC devolve. `current`: as vigentes. */
export interface ProductTabCount {
  product_id: number | null;
  tab: string;
  total: number;
  current: number;
}

/** Abas da tela, com os mesmos nomes da RPC `get_customer_simulations`. */
const TABS = ["published", "active", "expired", "closed", "all"];

/** `tab` da query string: uma aba conhecida; qualquer outra coisa → null (abre na primeira com simulação). */
export function parseTab(value: string | null): string | null {
  return value && TABS.includes(value) ? value : null;
}

/** `page` da query string: inteiro de 1 a 9999; qualquer outra coisa → 1. */
export function parsePage(value: string | null): number {
  return value && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1;
}

/**
 * `sections` da query string (`8;2,3,4,5;1`) → produtos de cada seção, na ordem. Vazio, longo demais ou fora do
 * formato → null.
 */
export function parseSections(value: string | null): number[][] | null {
  if (!value || value.length > 100 || !/^\d{1,4}([,;]\d{1,4})*$/.test(value)) return null;
  return value.split(";").map((section) => section.split(",").map(Number));
}

/** Primeira seção em que o cliente tem simulação ou consulta de seguro; sem nenhuma, a primeira da lista. */
export function chooseSection(sections: number[][], counts: ProductTabCount[]): number[] {
  const owned = new Set(counts.filter((c) => c.total > 0).map((c) => c.product_id));
  return sections.find((products) => products.some((id) => owned.has(id))) ?? sections[0];
}

/** Objeto com campos quaisquer, como veio do banco. */
type Row = Record<string, unknown>;

/** Objeto simples; outra coisa → vazio. */
const asRow = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {});

/** Linha de `simulation_consults` lida para o detalhe. */
export interface ConsultRow {
  status_id: number | null;
  is_selected: boolean | null;
  requested_value: number | string | null;
  financed_amount: number | string | null;
  installments: number | null;
  installment_value: number | string | null;
  last_installment_value: number | string | null;
  details: unknown;
  installment_schedule: unknown;
}

/** Número do banco (numeric chega como texto); vazio ou inválido → null. */
function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Condições gravadas → formato do painel "Ver detalhes". Fica de fora a condição que a rota esconde
 * (`visivel` = false) e a linha sem os detalhes do banco (ex.: a do envio da proposta).
 */
export function toDetailConsults(rows: ConsultRow[]): Row[] {
  return rows
    .filter((row) => Object.keys(asRow(row.details)).length > 0 && asRow(row.details).visivel !== false)
    .map((row) => ({
      status_id: row.status_id,
      is_selected: row.is_selected === true,
      requested_value: toNumber(row.requested_value),
      financed_amount: toNumber(row.financed_amount),
      installments: row.installments,
      installment_value: toNumber(row.installment_value),
      last_installment_value: toNumber(row.last_installment_value),
      details: row.details,
      installment_schedule: Array.isArray(row.installment_schedule) ? row.installment_schedule : [],
    }));
}
