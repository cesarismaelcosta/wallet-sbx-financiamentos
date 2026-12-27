/**
 * @fileoverview Formato das respostas da `sbx-simulation-query`: resumo (modo light) e detalhe (modo detail)
 * @path supabase/functions/sbx-simulation-query/simulation-data.ts
 *
 * Funções puras, sem banco e sem rede, usadas por `sbx-simulation-query/index.ts` e conferidas em
 * `src/test/consulta-simulacoes.test.ts`.
 *
 * Histórico:
 * - 27/12/2026: resumo com a vigência das tarifas do cartão (`payment_fees_valid_from`), no lugar da dos fatores.
 * - 27/12/2026: criação.
 */

/** UUID de simulação aceito na query string `simulation_id`. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `simulation_id` da query string: em minúsculas quando é um UUID; qualquer outra coisa → null. */
export function parseSimulationId(value: string | null): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

/** Item (simulação ou ida ao parceiro) como a RPC devolve. */
type Row = Record<string, unknown>;

/** Objeto simples; outra coisa → vazio. */
const asRow = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {});

/**
 * Resumo para a home e o menu: só o necessário para contar as vigentes (produto, data, se o lote está aberto e as
 * datas de validade da rota). Valores, bancos, fotos e contatos não saem.
 */
export function toSummary(item: Row): Row {
  const rules = asRow(item.rules);
  return {
    id: item.id,
    created_at: item.created_at,
    product_id: item.product_id,
    ...(item.offer ? { offer: { offer_available: asRow(item.offer).offer_available ?? null } } : {}),
    rules: {
      simulation_validity_days: rules.simulation_validity_days ?? null,
      payment_fees_valid_from: rules.payment_fees_valid_from ?? null,
    },
  };
}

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
