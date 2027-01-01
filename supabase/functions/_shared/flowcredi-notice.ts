/**
 * @fileoverview Aviso da FlowCredi já conferido — consulta os bancos do processo e grava o que mudou
 * @path supabase/functions/_shared/flowcredi-notice.ts
 *
 * Um tratamento só para os dois caminhos de um aviso:
 * - na hora: `financial-gateway-webhook/flowcredi-service.ts`, depois de conferir a assinatura;
 * - guardado (chegou antes de o processo ser salvo): `applyFlowcrediPending`, chamada pelo mesmo webhook e pelo
 *   `financial-gateway`, depois de salvar a simulação.
 * As regras (fonte do status, banco principal, de-para e alertas) estão explicadas no cabeçalho de
 * `financial-gateway-webhook/flowcredi-service.ts`.
 * Fica em `_shared` porque uma função que importa da pasta de outra não era publicada junto com as demais.
 *
 * [BANCO] `claim_rate_limit_alert`: reserva o envio do alerta. SQL completo abaixo.
 *
 * -------------------------------------------------------------------------
 * [BANCO] claim_rate_limit_alert (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.claim_rate_limit_alert(p_bucket_key text)
 *  RETURNS boolean
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * begin
 *   insert into public.edge_rate_limits (bucket_key, window_start, request_count)
 *   values ('alert:' || p_bucket_key, now(), 1)
 *   on conflict (bucket_key) do update set window_start = now(), request_count = 1
 *     where public.edge_rate_limits.window_start <= now() - interval '1 hour';
 *   return found;
 * end;
 * $function$;
 * revoke execute on function public.claim_rate_limit_alert(text) from public, anon, authenticated;
 * grant execute on function public.claim_rate_limit_alert(text) to service_role, db_edge_worker;
 * comment on function public.claim_rate_limit_alert(text) is 'Jornada: reserva o envio de um alerta repetível (no máximo um por hora por chave), em edge_rate_limits. Devolve true se pode enviar.';
 *
 * Histórico:
 * - 01/01/2027: erro da Process Bank API leva o código HTTP em `status`.
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 31/12/2026: criação, com o código que estava em `financial-gateway-webhook/flowcredi-service.ts` (v216).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createClient } from "./deps/supabase.ts";
import { sql } from "./db.ts";
import { debugLog, logError } from "./logger.ts";
import { sendSystemAlert } from "./alert.ts";
import type { AlertKey } from "./alert-catalog.ts";
import type { AlertDetails } from "./alert-details.ts";
import { normalizeInstitution, resolveInstitutions } from "./financial-institutions.ts";
import { alertNewPartnerResults, alertPartnerResult, findOrCreatePartnerResult } from "./partner-results.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";
import type { PendingWebhook, WebhookOutcome } from "./simulation-events.ts";
import { stripSecrets } from "./strip-secrets.ts";
import { STATUS, STAGE, STAGE_OF_STATUS } from "./types.ts";
import type { OriginDetails } from "./types.ts";

/** FlowCredi na tabela `partners`. */
const FLOWCREDI_PARTNER_ID = 3;
/** Marca dos registros deste webhook em `simulation_updates.raw_payload.source`. */
const SOURCE = "flowcredi_webhook";

/** Endereço da FlowCredi por ambiente. */
const HOSTS = { staging: "https://api.staging.flowcredi.com.br", production: "https://api.flowcredi.com.br" } as const;

/** Banco de um processo, como a Process Bank API devolve. */
type BankInProcess = {
  bankCode?: string;
  bankName?: string;
  status?: string;
  stage?: string;
  statusSummary?: string;
  bankProposalNumber?: string | null;
  rejectionReason?: string | null;
  approvedCreditAmount?: number | null;
  termMonths?: number | null;
  annualNominalRate?: number | null;
  monthlyNominalRate?: number | null;
  updatedAt?: string;
};

/** Resposta 200 à FlowCredi: aviso processado ou ignorado. */
export const ok = (body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ ok: true, ...body }), { status: 200, headers: { "Content-Type": "application/json" } });
/** Resposta de erro à FlowCredi. 4xx encerra a entrega; 5xx faz ela tentar de novo. */
export const fail = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });

/** Cliente de serviço do alerta, criado uma vez (mesmo padrão de `_shared/rate-limit.ts`). */
const alertClient = (() => {
  try {
    return createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), { auth: { persistSession: false } });
  } catch {
    return null;
  }
})();

/**
 * Alerta interno (e-mail da Outbox, igual à Fandi). No máximo um por hora por tipo, contado para todas as instâncias
 * (`claim_rate_limit_alert`, chamada pelo `sql`, papel `db_edge_worker`), para um ataque de avisos inválidos não virar uma
 * enxurrada de e-mails. A memória da instância é só o primeiro filtro. Falha no alerta não muda a resposta.
 */
const lastAlertAttempt = new Map<string, number>();
/** Manda o alerta, com o limite descrito acima. `kind`: tipo do alerta, a chave do limite. */
export async function alert(key: AlertKey, kind: string, subject: string, message: string, extra: { simulationId?: string | null; rawPayload?: unknown; details?: () => Promise<AlertDetails> } = {}) {
  if (!alertClient) return;
  const now = Date.now();
  if (now - (lastAlertAttempt.get(kind) ?? 0) < 60 * 60 * 1000) return;
  lastAlertAttempt.set(kind, now);
  try {
    const [claim] = await sql`select public.claim_rate_limit_alert(${`flowcredi-webhook:${kind}`}) as ok`;
    if (claim?.ok !== true) return;
    await sendSystemAlert(alertClient, { alert: key, context: `flowcredi-webhook: ${kind}`, subject, message, simulationId: extra.simulationId ?? null, rawPayload: extra.rawPayload, details: { partnerId: FLOWCREDI_PARTNER_ID, ...(await extra.details?.()) } });
  } catch (err: unknown) {
    logError("flowcredi-webhook: alerta", err, { kind });
  }
}

/**
 * De-para do status de cada banco: tabela result_partner_types (partner_id = 3,
 * description = código da FlowCredi, ex.: "APROVADO" → status_id 1). Nada fixo no código:
 * código novo = nova linha na tabela, que entra pendente e só conta depois de associada na tela
 * Resultados. Os 12 status que a FlowCredi informou em 21/12/2026 estão cadastrados. [2026-12-21] Antes era uma conversão por pedaço de
 * palavra no código, e o que não reconhecia virava "Em análise".
 */
/** Linha confirmada do de-para, com a configuração do alerta da resposta. */
type StatusMapRow = { id: string; status_id: number; alert_enabled: boolean; alert_group: string | null; alert_action: string | null };
/** Lê o de-para da FlowCredi: código do parceiro → status nosso. */
async function loadStatusMap(): Promise<Map<string, StatusMapRow>> {
  const rows = await sql`
    select id, status_id, description, alert_enabled, alert_group, alert_action from result_partner_types
     where partner_id = ${FLOWCREDI_PARTNER_ID} and is_confirmed and status_id is not null`;
  return new Map(rows.map((r: StatusMapRow & { description: string }) => [String(r.description).trim(), {
    id: r.id, status_id: Number(r.status_id), alert_enabled: r.alert_enabled === true, alert_group: r.alert_group ?? null,
    alert_action: r.alert_action ?? null,
  }]));
}

/**
 * Status da simulação = o mais avançado entre os bancos com de-para (regra nossa: a
 * FlowCredi mandou a lista de status em 21/12/2026, mas não define qual banco prevalece).
 * Negado/recusado/cancelado/falha só quando nenhum banco estiver mais adiante. Empate no status: ver `pickWinner`.
 * A RPC `apply_result_partner_type` (topo de src/routes/backoffice.results.lazy.tsx) usa esta mesma ordem, o mesmo
 * desempate e a lista `REFUSED` ao associar um código pendente: mudou aqui, mude lá.
 */
const PRIORITY: number[] = [
  STATUS.PAGA, STATUS.CONTRATO_ASSINADO, STATUS.EM_FORMALIZACAO, STATUS.APROVADA, STATUS.PRE_APROVADO,
  STATUS.COM_PENDENCIA, STATUS.EM_ANALISE, STATUS.ENVIADO,
  STATUS.RECUSADA, STATUS.NEGADO, STATUS.CANCELADA, STATUS.FALHA,
];

/**
 * Resumo dos bancos usado só para comparar avisos (detectar mudança) e para o de-para.
 * [2026-12-21] O que se GRAVA é a resposta inteira de cada banco (ver `fullBanks`); antes
 * gravávamos só este resumo e o resto da resposta da Process Bank API era descartado.
 */
const snapshot = (banks: BankInProcess[]) =>
  banks
    .map((b) => ({
      bankCode: b.bankCode ?? null, bankName: b.bankName ?? null, status: b.status ?? null, stage: b.stage ?? null,
      statusSummary: b.statusSummary ?? null, bankProposalNumber: b.bankProposalNumber ?? null,
      rejectionReason: b.rejectionReason ?? null, approvedCreditAmount: b.approvedCreditAmount ?? null,
      termMonths: b.termMonths ?? null, annualNominalRate: b.annualNominalRate ?? null,
      monthlyNominalRate: b.monthlyNominalRate ?? null,
      // updatedAt fica de fora: só a hora mudar não é mudança de status (item 56)
    }))
    .sort((a, b) => String(a.bankCode).localeCompare(String(b.bankCode)));

/**
 * Banco principal (item 62): o de status mais avançado (PRIORITY). Mais de um no mesmo status →
 * o de maior prazo e, nele, a menor taxa de juros (annualNominalRate). Provisório: o critério
 * pedido é o CET, que não vem no retorno dos bancos (só na simulação). Sem taxa/prazo informados → vai para o fim.
 */
export function pickWinner<T extends { status_id: number; termMonths: number | null; rate: number | null }>(mapped: T[]): T | null {
  for (const p of PRIORITY) {
    const same = mapped.filter((m) => m.status_id === p);
    if (same.length === 0) continue;
    return [...same].sort((a, b) =>
      (b.termMonths ?? -1) - (a.termMonths ?? -1) ||
      (a.rate ?? Number.POSITIVE_INFINITY) - (b.rate ?? Number.POSITIVE_INFINITY))[0];
  }
  return mapped[0] ?? null;
}

/** Status de quem não seguiu adiante: se só há bancos assim, o banco da simulação não muda. */
const REFUSED: number[] = [STATUS.RECUSADA, STATUS.NEGADO, STATUS.CANCELADA, STATUS.FALHA];

/** Banco como a FlowCredi mandou: o código e, sem ele, o nome. */
const bankKey = (b: { bankCode?: string | null; bankName?: string | null }) =>
  String(b.bankCode ?? "").trim() || String(b.bankName ?? "").trim();

/** O que basta de um banco para comparar o status dele entre dois avisos. */
type BankStatus = { bankCode?: string | null; bankName?: string | null; status?: string | null };
/** Bancos com status diferente do último aviso gravado da simulação (banco que não estava nele também conta). */
export function changedBanks<T extends BankStatus>(last: BankStatus[] | null, current: T[]): T[] {
  const before = new Map((last ?? []).map((b) => [bankKey(b), String(b.status ?? "").trim()]));
  return current.filter((b) => before.get(bankKey(b)) !== String(b.status ?? "").trim());
}

/** Simulação do processo avisado, com o ambiente da FlowCredi usado no envio. */
export type FlowSimulation = { id: string; status_id: number | null; result_partner_id: string | null; env: string | null };

/** Busca a simulação pelo número do processo; null quando ele não é nosso (ou ainda não foi salvo). */
export async function findByProcess(processId: string): Promise<FlowSimulation | null> {
  // `env`: ambiente da FlowCredi usado no envio (gravado por financial-gateway/persist-data.ts)
  const [sim] = await sql`
    select id, status_id, result_partner_id, raw_payload->>'partner_environment' as env from simulations
    where external_operation_id = ${processId} and partner_id = ${FLOWCREDI_PARTNER_ID}
    order by updated_at desc limit 1`;
  return (sim as FlowSimulation | undefined) ?? null;
}

/** Aplica um aviso guardado. Chamada por este webhook e pelo financial-gateway, com a simulação já salva. */
export async function applyFlowcrediPending(_simulationId: string, pending: PendingWebhook): Promise<WebhookOutcome> {
  const processId = pending.raw_payload?.external_operation_id ?? "";
  const sim = processId ? await findByProcess(processId) : null;
  if (!sim) return { status: "failed", reason: "simulation_not_found", error_message: "O processo do aviso não está na simulação salva." };
  return (await processNotice(sim, pending.raw_payload?.event ?? {}, processId, pending.origin_details ?? ({} as OriginDetails))).outcome;
}

/** Processa o aviso de um processo nosso: consulta os bancos na FlowCredi e grava o que mudou. */
export async function processNotice(
  sim: FlowSimulation, event: Record<string, unknown>, processId: string, infra: OriginDetails,
): Promise<{ response: Response; outcome: WebhookOutcome }> {

  // 4) Retentativa do mesmo evento → ignora
  const eventId = String(event.id ?? "").slice(0, 100);
  if (eventId) {
    const [seen] = await sql`
      select 1 from simulation_updates
      where simulation_id = ${sim.id} and raw_payload->>'source' = ${SOURCE} and raw_payload->'event'->>'id' = ${eventId}
      limit 1`;
    if (seen) return { response: ok({ ignored: "duplicate" }), outcome: { status: "ignored", reason: "duplicate" } };
  }

  // 5) Fonte da verdade: Process Bank API, no mesmo ambiente para onde a proposta foi.
  // [2026-12-21] O ambiente vem da própria simulação (raw_payload.partner_environment), não mais
  // de orchestrator_configs: o usuário de banco das funções (db_edge_worker) não lê essa tabela
  // e a consulta dava 500. Sem o campo → produção, o mesmo padrão de `flowEnv` no envio: desde 21/12
  // todo envio grava o ambiente usado, e as simulações anteriores (todas no staging) recebem
  // "staging" por SQL. A configuração atual não serve de reserva: pode ter mudado depois do envio.
  const env = sim.env === "staging" ? "staging" : "production";
  const token = Deno.env.get("FLOWCREDI_API_KEY") ?? "";
  if (!token) {
    // Mesmo tratamento do token recusado: a FlowCredi tenta de novo e o alerta avisa quem corrige
    logError("flowcredi-webhook", "FLOWCREDI_API_KEY ausente; aviso não processado.", { simulationId: sim.id, env });
    await alert("webhook_token_missing", "TOKEN_AUSENTE", "Alerta FlowCredi: token ausente no webhook ⚠️",
      "A secret FLOWCREDI_API_KEY não está cadastrada. Os status dos bancos não estão sendo atualizados até ela ser criada.",
      { simulationId: sim.id });
    return { response: fail(503, "Indisponível"), outcome: { status: "failed", reason: "internal_error", error_message: "FLOWCREDI_API_KEY ausente." } };
  }

  const res = await fetch(`${HOSTS[env]}/process-bank/v1/processes/${encodeURIComponent(processId)}/banks`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 401 || res.status === 403) {
    // Nosso token recusado: "deu erro" (a FlowCredi tenta de novo) e alerta para trocar o token
    logError("flowcredi-webhook", `Process Bank API recusou o token (HTTP ${res.status}).`, { simulationId: sim.id, env });
    await alert("webhook_token_refused", "TOKEN_RECUSADO", "Alerta FlowCredi: token recusado na API de Bancos ⚠️",
      `A Process Bank API (${env}) respondeu HTTP ${res.status} com o token FLOWCREDI_API_KEY. Os status dos bancos não estão sendo atualizados até o token ser trocado.`,
      { simulationId: sim.id });
    return { response: fail(503, "Indisponível"), outcome: { status: "failed", reason: "partner_error", error_message: `Process Bank API recusou o token (HTTP ${res.status}).` } };
  }
  if (res.status === 404) {
    debugLog("🔕 [FlowCredi Webhook] Process Bank API 404 (processo não encontrado); ignorado.");
    return { response: ok({ ignored: "bank-api-404" }), outcome: { status: "failed", reason: "partner_error", error_message: "Process Bank API respondeu 404: processo não encontrado." } };
  }
  if (!res.ok) throw Object.assign(new Error(`FLOWCREDI_BANK_API_ERROR: HTTP ${res.status}`), { status: res.status }); // 500 → a FlowCredi reenvia
  const body = await res.json().catch(() => ({}));
  // Resposta inteira de cada banco, como a FlowCredi mandou (é o que se grava; item 52)
  const fullBanks = (Array.isArray(body?.banks) ? body.banks : [])
    .filter((b: unknown) => b && typeof b === "object")
    .sort((a: BankInProcess, b: BankInProcess) => String(a.bankCode).localeCompare(String(b.bankCode)));
  const banks = snapshot(fullBanks);

  // 6) De-para (result_partner_types). Banco com código sem status confirmado não conta para o
  // status; se nenhum banco tiver de-para, a simulação fica com o status que já tinha.
  const statusMap = await loadStatusMap();
  const mapped = banks
    .map((b) => {
      const m = statusMap.get(String(b.status ?? "").trim());
      return m ? { ...m, termMonths: b.termMonths ?? null, rate: b.annualNominalRate ?? null, bank: bankKey(b) } : null;
    })
    .filter((m): m is StatusMapRow & { termMonths: number | null; rate: number | null; bank: string } => !!m);
  const unknownCodes = Array.from(new Set(
    banks.map((b) => String(b.status ?? "").trim()).filter((c) => c && !statusMap.has(c)),
  ));
  // Código novo → linha pendente na tela Resultados. Falha aqui não impede a gravação do aviso
  const newCodes: string[] = [];
  for (const code of unknownCodes) {
    try {
      if ((await findOrCreatePartnerResult(FLOWCREDI_PARTNER_ID, code, null))?.created) newCodes.push(code);
    } catch (err: unknown) {
      logError("flowcredi-webhook: código novo", err, { simulationId: sim.id });
    }
  }
  const winner = pickWinner(mapped);
  const statusId = winner ? winner.status_id : Number(sim.status_id);
  const resultPartnerId = winner ? winner.id : sim.result_partner_id ?? null;

  // Banco da simulação = o do status mais avançado (o mesmo `winner`). De-para em financial_institution_partners:
  // banco novo vira linha "a associar" (com alerta) e a simulação fica sem banco até a associação na tela Bancos.
  // Só recusas, ou nenhum status conhecido → o banco que estava na simulação não muda.
  const institutions = await resolveInstitutions(
    FLOWCREDI_PARTNER_ID,
    banks.map((b) => ({ description: bankKey(b), partnerName: b.bankName })),
    { simulationId: sim.id },
  );
  const bankCode = winner && winner.bank && !REFUSED.includes(winner.status_id) ? winner.bank : null;
  const institutionId = bankCode ? institutions.get(normalizeInstitution(bankCode))?.id ?? null : null;

  // Etapa do status (espelho de status_types.stage_id em STAGE_OF_STATUS; sem etapa própria → Proposta)
  const stageId = STAGE_OF_STATUS[statusId] ?? STAGE.PROPOSTA;
  const details = { processId, env, banks: fullBanks };
  const rawPayload = {
    source: SOURCE,
    // Aviso inteiro (envelope + data), como a FlowCredi mandou (item 50), sem segredos (AGENTS.md).
    // `id` fica no topo: é por ele que um reenvio do mesmo aviso é reconhecido.
    event: stripSecrets({ ...event, id: eventId || null }),
  };

  // 7) Grava só se o quadro mudou. Lock por simulação: dois avisos ao mesmo tempo não gravam em dobro.
  // `movedBanks`: bancos que mudaram de status, para o alerta das respostas marcadas na tela Resultados.
  let movedBanks: typeof banks = [];
  let updateId: string | null = null; // registro criado em simulation_updates, para o evento
  const changed: boolean = await sql.begin(async (t: typeof sql) => {
    await t`select pg_advisory_xact_lock(hashtext(${"flowcredi-webhook:" + sim.id}))`;
    const [last] = await t`
      select simulation_details->'banks' as banks from simulation_updates
      where simulation_id = ${sim.id} and raw_payload->>'source' = ${SOURCE}
      order by created_at desc limit 1`;
    const lastBanks = Array.isArray(last?.banks) ? snapshot(last.banks) : null;
    const [cur] = await t`select status_id from simulations where id = ${sim.id}`;
    const isChanged = !lastBanks || JSON.stringify(lastBanks) !== JSON.stringify(banks) || Number(cur?.status_id) !== statusId;
    if (!isChanged) return false;
    movedBanks = changedBanks(lastBanks, banks);
    const [update] = await t`
      insert into simulation_updates (
        simulation_id, operation, status_id, stage_id, result_partner_id,
        ip_address, country, state, city, user_agent, device_type, operating_system,
        origin_details, simulation_details, raw_payload
      ) values (
        ${sim.id}, 'UPDATE', ${statusId}, ${stageId}, ${resultPartnerId},
        ${infra.ip_address}, ${infra.country}, ${infra.state}, ${infra.city}, ${infra.user_agent},
        ${infra.device_type}, ${infra.operating_system},
        ${infra}::jsonb, ${details}::jsonb, ${rawPayload}::jsonb
      ) returning id`;
    updateId = update?.id ?? null;
    await t`update simulations set status_id = ${statusId}, stage_id = ${stageId}, result_partner_id = ${resultPartnerId}, updated_at = now() where id = ${sim.id}`;
    if (bankCode) {
      await t`
        update simulations set
          financial_institution_id = ${institutionId},
          simulation_details = coalesce(simulation_details, '{}'::jsonb)
            || jsonb_build_object('financial_institution_partner_code', ${bankCode}::text)
        where id = ${sim.id}`;
    }
    return true;
  });

  // Código novo: um alerta por código (só quem criou a linha avisa). Depois de gravar, para o e-mail não atrasar o aviso
  await alertNewPartnerResults(FLOWCREDI_PARTNER_ID, newCodes, { simulationId: sim.id });
  // Resposta marcada com "Avisa a equipe": um e-mail por código, com os bancos que mudaram para ele
  if (changed) {
    for (const [code, row] of statusMap) {
      if (!row.alert_enabled) continue;
      const moved = movedBanks.filter((b) => String(b.status ?? "").trim() === code);
      if (moved.length === 0) continue;
      await alertPartnerResult(FLOWCREDI_PARTNER_ID, code, row, {
        simulationId: sim.id,
        details: { etapa: "webhook", processo: processId, bancos: moved.map((b) => b.bankName || b.bankCode).join(", ") },
      });
    }
  }

  debugLog(`📬 [FlowCredi Webhook] ${changed ? "Status atualizado" : "Sem mudança"} (${banks.length} banco(s), status ${statusId}).`);
  return {
    response: ok({ updated: changed }),
    outcome: changed ? { status: "success", simulation_update_id: updateId } : { status: "ignored", reason: "no_change" },
  };
}
