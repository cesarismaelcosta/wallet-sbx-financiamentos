/**
 * @fileoverview Condição que o cliente marcou no passo de ofertas (Home Equity e Car Equity)
 * @path supabase/functions/financial-gateway/chosen-condition.ts
 *
 * Step `CHOOSE_CONDITION` da financial-gateway: no "Continuar" do passo de ofertas, grava qual das condições simuladas
 * estava marcada, para Minhas simulações abrir nela (`banks[].chosen` da RPC `get_customer_simulations`).
 * Não chama o parceiro, não envia nada e não muda valor, status nem etapa: só a marca `chosen` em
 * `simulation_consults.simulation_details`. A FlowCredi não recebe essa escolha.
 *
 * Segurança: quem chama (`index.ts`) já conferiu a sessão, o dono da visita e que a simulação é dessa visita e desse
 * cliente (`validateSimulationIntegrity`). Aqui a condição pedida só vale se foi gravada nessa simulação.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */

import type { ThinPayload } from "../_shared/types.ts";

/** Condição marcada, com as mesmas chaves que a tela usa para abrir o detalhe (`selectionOf`). */
export interface ChosenCondition {
  banco: string;
  idProduto: string;
  idSeguradora: string | null;
}

/** O que esta gravação usa do cliente do banco (`_shared/db.ts`). */
type Sql = (strings: TemplateStringsArray, ...values: (string | null)[]) => PromiseLike<Record<string, unknown>[]>;

/** Produtos com mais de uma opção por simulação: 6 Home Equity e 7 Car Equity. */
const PRODUCTS = [6, 7];

/** Texto curto do navegador; vazio, longo demais ou de outro tipo → vazio. */
const text = (value: unknown): string => (typeof value === "string" && value.length <= 120 ? value.trim() : "");

/** Condição marcada que veio da tela. Sem simulação, de outro produto ou incompleta → null. */
export function readChosenCondition(thin: ThinPayload): ChosenCondition | null {
  const selected = thin.simulation_details?.selected as Record<string, unknown> | null | undefined;
  const chosen = { banco: text(selected?.banco), idProduto: text(selected?.idProduto), idSeguradora: text(selected?.idSeguradora) || null };
  if (!thin.simulation_id || !PRODUCTS.includes(Number(thin.product_id)) || !chosen.banco || !chosen.idProduto) return null;
  return chosen;
}

/**
 * Marca a condição na última simulação gravada e desmarca as outras, numa instrução só. Condição que não foi gravada
 * nessa simulação não muda nada. Devolve se marcou.
 */
export async function saveChosenCondition(sql: Sql, simulationId: string, chosen: ChosenCondition): Promise<boolean> {
  const rows = await sql`
    WITH options AS (
      SELECT sc.id,
             coalesce(sc.simulation_details->'details'->>'banco' = ${chosen.banco}
               AND sc.simulation_details->'details'->>'idProduto' = ${chosen.idProduto}
               AND (${chosen.idSeguradora}::text IS NULL
                 OR sc.simulation_details->'details'->'seguradora'->>'id' = ${chosen.idSeguradora}::text), false) AS chosen
        FROM simulation_consults sc
       WHERE sc.simulation_id = ${simulationId}
         AND sc.is_selected
         AND sc.simulation_details ? 'details'
         AND sc.created_at = (SELECT max(c2.created_at) FROM simulation_consults c2
                               WHERE c2.simulation_id = ${simulationId} AND c2.simulation_details ? 'details')
    )
    UPDATE simulation_consults sc
       SET simulation_details = sc.simulation_details || jsonb_build_object('chosen', o.chosen)
      FROM options o
     WHERE sc.id = o.id
       AND EXISTS (SELECT 1 FROM options WHERE chosen)
    RETURNING o.chosen`;
  return rows.some((row) => row.chosen === true);
}
