/**
 * @fileoverview De-para dos resultados: da resposta do parceiro para o nosso status
 * @path supabase/functions/_shared/partner-results.ts
 *
 * A tabela `result_partner_types` diz a qual `status_types` cada resposta do parceiro corresponde: a mensagem
 * (Fandi, SBX Pay) ou o código de status de cada banco (FlowCredi). Resposta nova = linha nova na tabela, nunca
 * regra no código.
 *
 * [SITUAÇÃO DA LINHA]
 * - Pendente (`is_confirmed` false): chegou do parceiro e ninguém confirmou. Com status = sugestão do código.
 * - Cadastrado (`is_confirmed` true, com status): é o status que vale.
 * - Ignorado (`is_confirmed` true, sem status): não conta para o status e não gera alerta.
 *
 * [RESPOSTA NOVA]: cria a linha pendente e manda um alerta (`bank_status_unmapped`). No máximo um alerta por hora
 * por parceiro (`claim_rate_limit_alert` pelo `sql`, vale para todas as instâncias): mensagem
 * com parte variável (número, valor, data) vira linha nova a cada vez, e sem limite seria um e-mail por mensagem.
 * As que chegam na mesma hora ficam na aba Pendentes da tela /backoffice/results, onde o admin associa o status e
 * as simulações que esperavam são corrigidas.
 *
 * [NUNCA BLOQUEIA]: quem chama trata a falha e grava sem a resposta (`result_partner_id` vazio, status do código),
 * mesma regra de `financial-institutions.ts` e `category-types.ts`.
 *
 * [APROVAÇÃO NÃO VEM DO TEXTO]: Pré-aprovado e Com ofertas saem do campo de aprovação do parceiro. A tabela não
 * transforma uma recusa em aprovação nem o contrário (`statusFromTable`); a mesma regra está na RPC
 * `apply_result_partner_type`.
 *
 * [DADO PESSOAL]: a mensagem pode trazer CPF, CNPJ ou e-mail. Eles são mascarados antes de gravar e de alertar.
 *
 * [ID DA LINHA]: parceiro (2) + status da criação (2; 99 = sem status) + sequência (4). Não muda depois, mesmo que
 * o status mude; por isso a sequência é contada pelo começo do id. Trava por parceiro
 * (`pg_advisory_xact_lock(1000, parceiro)`), a mesma da RPC de cadastro.
 *
 * Quem usa: financial-gateway (persist-data) e financial-gateway-webhook (flowcredi-service).
 *
 * [BANCO] SQL completo no topo de `src/routes/backoffice.results.lazy.tsx`
 *   result_partner_types (id, partner_id, status_id, description, result_id, is_confirmed, created_at, updated_at,
 *     created_by, updated_by); único por partner_id + description. Aqui só SELECT e INSERT (db_edge_worker).
 *   O alerta usa o cliente de serviço do módulo, criado uma vez.
 *
 * Histórico:
 * - 24/12/2026: criação (resposta nova vira linha pendente, com alerta).
 * - 25/12/2026: limite do alerta com `claim_rate_limit_alert` (um por hora por parceiro), chamada pelo `sql`
 *   (`db_edge_worker`); cliente de serviço (só para o nome do parceiro e o envio do alerta, que o `db_edge_worker`
 *   não lê) criado uma vez; regra de nunca bloquear escrita aqui.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @version 1.1.0 (mesmo padrão dos outros de-paras)
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sql } from "./db.ts";
import { logError } from "./logger.ts";
import { sendSystemAlert } from "./alert.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";
import { STATUS } from "./types.ts";

export type PartnerResult = { id: string; status_id: number | null; is_confirmed: boolean };
type ResultRow = { id: string; status_id: number | string | null; is_confirmed: boolean };

/** Id de linha criada sem status (o status de verdade fica em status_id). */
const NO_STATUS_PREFIX = 99;
/** Aprovação do parceiro: só o código decide, pelo campo de aprovação. */
const APPROVAL: number[] = [STATUS.PRE_APROVADO, STATUS.COM_CONDICOES];

/** Texto como fica na tabela: sem espaço nas pontas, até 500 letras, sem CPF, CNPJ nem e-mail. */
export const partnerResultText = (value: unknown): string =>
  String(value ?? "")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "**.***.***/****-**")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "***.***.***-**")
    .replace(/[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/g, "***@***")
    .trim()
    .slice(0, 500)
    .trim();

const toResult = (row: ResultRow): PartnerResult => ({
  id: row.id, status_id: row.status_id == null ? null : Number(row.status_id), is_confirmed: row.is_confirmed === true,
});

/** Status que vale: o da tabela quando a linha está cadastrada; senão, o do código. Aprovação é sempre do código. */
export function statusFromTable(codeStatusId: number, row: PartnerResult): number {
  if (!row.is_confirmed || row.status_id == null) return codeStatusId;
  if (APPROVAL.includes(codeStatusId) || APPROVAL.includes(row.status_id)) return codeStatusId;
  return row.status_id;
}

/**
 * Acha a resposta do parceiro na tabela ou cria como pendente.
 * @param suggestedStatusId status que o código deu à resposta; vazio quando só a tabela sabe (FlowCredi).
 * @returns a linha e se ela foi criada agora; nulo quando não há texto.
 */
export async function findOrCreatePartnerResult(
  partnerId: number,
  description: unknown,
  suggestedStatusId: number | null,
): Promise<(PartnerResult & { created: boolean }) | null> {
  const text = partnerResultText(description);
  if (!text || !partnerId) return null;

  const [known] = (await sql`
    select id, status_id, is_confirmed from result_partner_types
     where partner_id = ${partnerId} and description = ${text}`) as unknown as ResultRow[];
  if (known) return { ...toResult(known), created: false };

  return await sql.begin(async (t: typeof sql) => {
    // Um id novo por vez em cada parceiro. A trava é um comando à parte para a leitura abaixo já ver o que a
    // transação anterior gravou.
    await t`select pg_advisory_xact_lock(1000, ${partnerId}::integer)`;
    const [other] = (await t`
      select id, status_id, is_confirmed from result_partner_types
       where partner_id = ${partnerId} and description = ${text}`) as unknown as ResultRow[];
    if (other) return { ...toResult(other), created: false };

    const prefix = String(partnerId).padStart(2, "0") + String(suggestedStatusId ?? NO_STATUS_PREFIX).padStart(2, "0");
    const [row] = (await t`
      insert into result_partner_types (id, partner_id, status_id, description, is_confirmed)
      select ${prefix}::text || lpad((coalesce(max(right(id, 4)::integer), 0) + 1)::text, 4, '0'),
             ${partnerId}, ${suggestedStatusId}, ${text}, false
        from result_partner_types where left(id, 4) = ${prefix}::text
      returning id, status_id, is_confirmed`) as unknown as ResultRow[];
    return { ...toResult(row), created: true };
  });
}

/** Cliente de serviço do alerta, criado uma vez (mesmo padrão de `_shared/rate-limit.ts`). */
const alertClient = (() => {
  try {
    return createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), { auth: { persistSession: false } });
  } catch {
    return null;
  }
})();

/** E-mail de resposta nova: no máximo um por hora por parceiro, em todas as instâncias. Falha aqui não muda nada. */
export async function alertNewPartnerResults(
  partnerId: number,
  descriptions: string[],
  context: { simulationId?: string | null; visitId?: string | null } = {},
): Promise<void> {
  if (descriptions.length === 0 || !alertClient) return;
  try {
    const [claim] = await sql`select public.claim_rate_limit_alert(${`bank_status_unmapped:${partnerId}`}) as ok`;
    if (claim?.ok !== true) return;
    const { data: partner } = await alertClient.from("partners").select("name").eq("id", partnerId).maybeSingle();
    await sendSystemAlert(alertClient, {
      alert: "bank_status_unmapped",
      context: "partner-results: RESULTADO_A_ASSOCIAR",
      subject: "Alerta: resposta de parceiro a associar ⚠️",
      message: `O parceiro ${partner?.name ?? partnerId} mandou uma resposta que ainda não está associada a um status nosso: ${descriptions.map(partnerResultText).join("; ")}.

O que fazer: no backoffice, abra Configuração › Resultados, aba "Pendentes", clique em Associar e escolha o status. As simulações que já chegaram são corrigidas na hora. Respostas novas da próxima hora não geram outro e-mail: confira a aba Pendentes.`,
      simulationId: context.simulationId ?? null,
      visitId: context.visitId ?? null,
    });
  } catch (err: unknown) {
    logError("partner-results: alerta", err, { partnerId });
  }
}
