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
 * [RESPOSTA NOVA]: cria a linha pendente e manda um alerta (`bank_status_unmapped`), uma vez por resposta. Na
 * tela /backoffice/results, aba Pendentes, o admin associa o status e as simulações que esperavam são corrigidas.
 * Sem limite por hora, de propósito: só quem cria a linha avisa (como em bancos), e com limite a segunda resposta
 * nova da mesma hora nunca geraria alerta.
 *
 * [RESPOSTA COM ALERTA]: linha com `alert_enabled` avisa a equipe por e-mail (`partner_result_alert`) quando a resposta
 * chega; `alert_group` é o grupo que recebe e `alert_action`, o que a equipe deve fazer. Quem liga é o admin, na tela Resultados: o texto da resposta nunca
 * decide no código. Vale para qualquer parceiro. Sem limite de envio, por decisão do Cesar: mensagem, um e-mail a cada
 * vez que chega; código de banco, só quando o status daquele banco muda na simulação (o parceiro reenvia a lista
 * inteira a cada aviso).
 *
 * [NUNCA BLOQUEIA]: quem chama trata a falha e grava sem a resposta (`result_partner_id` vazio, status do código),
 * mesma regra de `financial-institutions.ts`.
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
 *   result_partner_types (id, partner_id, status_id, description, is_confirmed, alert_enabled,
 *     alert_group, alert_action, created_at, updated_at, created_by, updated_by); único por partner_id + description. Aqui só SELECT e INSERT (db_edge_worker).
 *   O alerta usa o cliente de serviço do módulo, criado uma vez.
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: os dois alertas levam cliente (mascarado), visita, simulação, oferta e condições (v190).
 * - 24/12/2026: criação (resposta nova vira linha pendente, com alerta).
 * - 25/12/2026: cliente de serviço (só para o nome do parceiro e o envio do alerta, que o `db_edge_worker` não lê)
 *   criado uma vez; regra de nunca bloquear escrita aqui.
 * - 25/12/2026: alerta ligado por resposta na tela Resultados (`alertPartnerResult`), no lugar dos dois alertas da
 *   Fandi que estavam no código.
 * - 25/12/2026: comentário na função `toResult` (v111). Nada muda no funcionamento.
 * - 29/12/2026: o alerta da resposta vai para o grupo escolhido na tela Resultados (`alert_group`) (v180).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @version 1.3.0 (grupo do alerta por resposta)
 */

import { createClient } from "./deps/supabase.ts";
import { sql } from "./db.ts";
import { logError } from "./logger.ts";
import { sendSystemAlert } from "./alert.ts";
import { PARTNER_RESULT_ALERT_GROUPS } from "./alert-catalog.ts";
import type { AlertDetails } from "./alert-details.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";
import { STATUS } from "./types.ts";

export type PartnerResult = {
  id: string; status_id: number | null; is_confirmed: boolean; alert_enabled: boolean; alert_group: string | null;
  alert_action: string | null;
};
type ResultRow = {
  id: string; status_id: number | string | null; is_confirmed: boolean; alert_enabled: boolean; alert_group: string | null;
  alert_action: string | null;
};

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

/**
 * Linha do banco no formato usado no código. O status vira número (o banco pode devolver texto) e continua vazio
 * quando a linha não tem status.
 */
const toResult = (row: ResultRow): PartnerResult => ({
  id: row.id, status_id: row.status_id == null ? null : Number(row.status_id), is_confirmed: row.is_confirmed === true,
  alert_enabled: row.alert_enabled === true, alert_group: row.alert_group ?? null, alert_action: row.alert_action ?? null,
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
    select id, status_id, is_confirmed, alert_enabled, alert_group, alert_action from result_partner_types
     where partner_id = ${partnerId} and description = ${text}`) as unknown as ResultRow[];
  if (known) return { ...toResult(known), created: false };

  return await sql.begin(async (t: typeof sql) => {
    // Um id novo por vez em cada parceiro. A trava é um comando à parte para a leitura abaixo já ver o que a
    // transação anterior gravou.
    await t`select pg_advisory_xact_lock(1000, ${partnerId}::integer)`;
    const [other] = (await t`
      select id, status_id, is_confirmed, alert_enabled, alert_group, alert_action from result_partner_types
       where partner_id = ${partnerId} and description = ${text}`) as unknown as ResultRow[];
    if (other) return { ...toResult(other), created: false };

    const prefix = String(partnerId).padStart(2, "0") + String(suggestedStatusId ?? NO_STATUS_PREFIX).padStart(2, "0");
    const [row] = (await t`
      insert into result_partner_types (id, partner_id, status_id, description, is_confirmed)
      select ${prefix}::text || lpad((coalesce(max(right(id, 4)::integer), 0) + 1)::text, 4, '0'),
             ${partnerId}, ${suggestedStatusId}, ${text}, false
        from result_partner_types where left(id, 4) = ${prefix}::text
      returning id, status_id, is_confirmed, alert_enabled, alert_group, alert_action`) as unknown as ResultRow[];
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

/** Nome do parceiro para o e-mail; sem ele, o número. */
async function partnerName(client: NonNullable<typeof alertClient>, partnerId: number): Promise<string> {
  const { data } = await client.from("partners").select("name").eq("id", partnerId).maybeSingle();
  return data?.name ?? String(partnerId);
}

/** E-mail de resposta nova (uma vez por resposta: só quem cria a linha avisa). Falha aqui não muda nada. */
export async function alertNewPartnerResults(
  partnerId: number,
  descriptions: string[],
  context: { simulationId?: string | null; visitId?: string | null; journey?: AlertDetails } = {},
): Promise<void> {
  if (descriptions.length === 0 || !alertClient) return;
  try {
    const partner = await partnerName(alertClient, partnerId);
    await sendSystemAlert(alertClient, {
      alert: "bank_status_unmapped",
      context: "partner-results: RESULTADO_A_ASSOCIAR",
      subject: "Alerta: resposta de parceiro a associar ⚠️",
      message: `O parceiro ${partner} mandou uma resposta que ainda não está associada a um status nosso: ${descriptions.map(partnerResultText).join("; ")}.

O que fazer: no backoffice, abra Configuração › Resultados, aba "Pendentes", clique em Associar e escolha o status. As simulações que já chegaram são corrigidas na hora.`,
      simulationId: context.simulationId ?? null,
      visitId: context.visitId ?? null,
      details: { ...context.journey, partnerId, showConditions: true },
    });
  } catch (err: unknown) {
    logError("partner-results: alerta", err, { partnerId });
  }
}

/** Tamanho da mensagem do parceiro no assunto do e-mail. */
const SUBJECT_TEXT_MAX = 100;

/**
 * E-mail da resposta que o admin marcou com "Avisa a equipe" (`alert_enabled`). Sem a marca, não faz nada.
 * Vai para o grupo da linha (`alert_group`); sem grupo conhecido, para o do catálogo (Operação).
 * Falha aqui não muda nada.
 * @param context.details dados que ajudam a equipe a resolver (oferta, vendedor, banco), sem dado do cliente. Vazios não vão.
 * @param context.journey oferta e condições do que está sendo processado; o que faltar é buscado pela visita ou simulação.
 */
export async function alertPartnerResult(
  partnerId: number,
  description: unknown,
  result: Pick<PartnerResult, "alert_enabled" | "alert_group" | "alert_action">,
  context: {
    simulationId?: string | null; visitId?: string | null; visitUpdateId?: string | null;
    details?: Record<string, unknown>;
    journey?: AlertDetails;
  } = {},
): Promise<void> {
  if (!result.alert_enabled || !alertClient) return;
  try {
    const text = partnerResultText(description);
    const oneLine = text.replace(/\s+/g, " ");
    const short = oneLine.length > SUBJECT_TEXT_MAX ? `${oneLine.slice(0, SUBJECT_TEXT_MAX).trim()}…` : oneLine;
    const partner = await partnerName(alertClient, partnerId);
    await sendSystemAlert(alertClient, {
      alert: "partner_result_alert",
      group: PARTNER_RESULT_ALERT_GROUPS.find((g) => g === result.alert_group),
      context: "partner-results: RESPOSTA_COM_ALERTA",
      subject: `Alerta ${partner}: ${short} ⚠️`,
      message: result.alert_action ? `${text}\n\nO que fazer: ${result.alert_action}` : text,
      visitId: context.visitId ?? null,
      visitUpdateId: context.visitUpdateId ?? null,
      simulationId: context.simulationId ?? null,
      details: {
        ...context.journey, partnerId, showConditions: true,
        rows: [
          ...(context.journey?.rows ?? []),
          ["Etapa", context.details?.etapa],
          ["Resposta HTTP", context.details?.http_status],
          ["Bancos", context.details?.bancos],
        ],
      },
      rawPayload: {
        parceiro: partner,
        resposta: text,
        ...Object.fromEntries(Object.entries(context.details ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== "")),
      },
    });
  } catch (err: unknown) {
    logError("partner-results: alerta da resposta", err, { partnerId });
  }
}
