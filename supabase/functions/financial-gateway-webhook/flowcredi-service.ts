/**
 * WEBHOOK FLOWCREDI — mudança de status da proposta nos bancos
 * @path supabase/functions/financial-gateway-webhook/flowcredi-service.ts
 *
 * A FlowCredi (Partner Webhook Dispatcher, evento `bank.status_changed`) faz um POST para
 * `/financial-gateway-webhook/flowcredi` quando o status de uma proposta muda num banco.
 *
 * Assinatura: cada aviso traz X-Flowcredi-Timestamp e X-Flowcredi-Signature
 * (`sha256=` + HMAC-SHA256 de `{timestamp}.{corpo cru}` com o segredo da assinatura, guardado
 * na secret FLOWCREDI_WEBHOOK_SECRET). Fora da janela de MAX_AGE_MS ou assinatura inválida → 401
 * (4xx encerra a entrega na FlowCredi). Secret ausente → 503 (5xx: a FlowCredi tenta de novo).
 *
 * Além da assinatura, o aviso é só uma "campainha". Do corpo usamos apenas o
 * `data.processId`; o status gravado vem SEMPRE de uma consulta nossa à Process Bank API
 * (GET /processes/{processId}/banks) com o token do parceiro (FLOWCREDI_API_KEY), que só
 * devolve processos da Superbid. Um aviso falso não altera nada.
 *  - só processa `processId` que já existe em simulations.external_operation_id (FlowCredi);
 *  - consulta a FlowCredi no ambiente gravado na própria simulação
 *    (`raw_payload.partner_environment`, "staging" | "production"; sem o campo → produção).
 *    [2026-12-21] Antes lia orchestrator_configs, que o db_edge_worker não pode ler (500);
 *  - etapa do status por STAGE_OF_STATUS (_shared/types.ts, espelho de status_types.stage_id);
 *  - status de cada banco pelo de-para em result_partner_types (partner_id 3, description =
 *    código da FlowCredi). Código sem linha não conta para o status e gera alerta interno
 *    (sendSystemAlert, igual à Fandi). O id da linha vencedora vai em result_partner_id;
 *  - o db_edge_worker lê/grava aqui simulations, simulation_updates e result_partner_types
 *    (só leitura); o alerta usa o client com a chave secreta, como no webhook da Fandi;
 *  - evento já processado (mesmo `id`, que não muda nas retentativas) é ignorado;
 *  - teto de MAX_CHECKS_PER_HOUR consultas por processo por hora;
 *  - grava uma linha em simulation_updates a cada aviso, com a resposta INTEIRA de cada banco
 *    (simulation_details.banks) e o aviso inteiro (raw_payload.event), como a FlowCredi mandou
 *    [2026-12-21]; o status da simulação só é regravado quando o quadro dos bancos muda.
 * Respostas: 200 (processado ou ignorado), 401 (assinatura), 405 (método), 503 (segredo
 * ausente) e 500 em falha nossa, para a FlowCredi tentar de novo.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sql } from "../_shared/db.ts";
import { debugLog } from "../_shared/logger.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";
import { captureInfrastructure } from "../_shared/infrastructure.ts";
import { STATUS, STAGE, STAGE_OF_STATUS } from "../_shared/types.ts";
import { generateSignature } from "../_shared/crypto.ts";

const FLOWCREDI_PARTNER_ID = 3;
const MAX_CHECKS_PER_HOUR = 30; // teto de consultas por processo (proteção contra avisos em massa)
const MAX_BODY_BYTES = 64 * 1024;
const SOURCE = "flowcredi_webhook";
const MAX_AGE_MS = 5 * 60 * 1000; // janela de validade do aviso (contra reenvio de aviso antigo)

const HOSTS = { staging: "https://api.staging.flowcredi.com.br", production: "https://api.flowcredi.com.br" } as const;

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

const ok = (body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ ok: true, ...body }), { status: 200, headers: { "Content-Type": "application/json" } });

/**
 * De-para do status de cada banco: tabela result_partner_types (partner_id = 3,
 * description = código da FlowCredi, ex.: "APROVADO" → status_id 1). Nada fixo no código:
 * código novo = nova linha na tabela. [2026-12-21] Antes era uma conversão por pedaço de
 * palavra no código, e o que não reconhecia virava "Em análise".
 */
type StatusMapRow = { id: string; status_id: number };
async function loadStatusMap(): Promise<Map<string, StatusMapRow>> {
  const rows = await sql`
    select id, status_id, description from result_partner_types where partner_id = ${FLOWCREDI_PARTNER_ID}`;
  return new Map(rows.map((r: { id: string; status_id: number; description: string }) =>
    [String(r.description).trim(), { id: r.id, status_id: Number(r.status_id) }]));
}

/**
 * Status da simulação = o mais avançado entre os bancos com de-para (regra provisória, até a
 * FlowCredi mandar a lista de status: item 55 da auditoria). Negado/recusado/cancelado/falha
 * só quando nenhum banco estiver mais adiante.
 */
const PRIORITY: number[] = [
  STATUS.PAGA, STATUS.CONTRATO_ASSINADO, STATUS.EM_FORMALIZACAO, STATUS.APROVADA, STATUS.PRE_APROVADO,
  STATUS.PENDENTE_DOCUMENTOS, STATUS.EM_ANALISE, STATUS.ENVIADO,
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
      monthlyNominalRate: b.monthlyNominalRate ?? null, updatedAt: b.updatedAt ?? null,
    }))
    .sort((a, b) => String(a.bankCode).localeCompare(String(b.bankCode)));

/** Compara em tempo constante (o tempo não varia conforme o ponto da diferença). */
function safeCompare(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let result = 0;
  for (let i = 0; i < x.length; i++) result |= x[i] ^ y[i];
  return result === 0;
}

const hexToBase64 = (hex: string) =>
  btoa(String.fromCharCode(...(hex.match(/../g) ?? []).map((h) => parseInt(h, 16))));

/** Valida X-Flowcredi-Timestamp + X-Flowcredi-Signature sobre o corpo cru. */
async function signatureCheck(req: Request, raw: string, secret: string): Promise<"ok" | "missing" | "expired" | "invalid"> {
  const timestamp = (req.headers.get("x-flowcredi-timestamp") ?? "").trim();
  const signature = (req.headers.get("x-flowcredi-signature") ?? "").trim().replace(/^sha256=/i, "");
  if (!/^\d{9,11}$/.test(timestamp) || !signature) return "missing";
  if (Math.abs(Date.now() - Number(timestamp) * 1000) > MAX_AGE_MS) return "expired";
  const hex = await generateSignature(`${timestamp}.${raw}`, secret);
  // A documentação não diz o formato: aceita hexadecimal ou base64
  const valid = safeCompare(hex, signature.toLowerCase()) || safeCompare(hexToBase64(hex), signature);
  return valid ? "ok" : "invalid";
}

export async function tratarWebhookFlowcredi(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Método não permitido" }), { status: 405 });

  // 1) Assinatura sobre o corpo cru (antes de interpretar o JSON)
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return ok({ ignored: "body" });
  const secret = Deno.env.get("FLOWCREDI_WEBHOOK_SECRET") ?? "";
  if (!secret) {
    console.error("[FlowCredi Webhook] FLOWCREDI_WEBHOOK_SECRET ausente; aviso recusado.");
    return new Response(JSON.stringify({ error: "Indisponível" }), { status: 503 });
  }
  const check = await signatureCheck(req, raw, secret);
  if (check !== "ok") {
    debugLog(`⛔ [FlowCredi Webhook] Assinatura recusada: ${check}`);
    return new Response(JSON.stringify({ error: "Assinatura inválida" }), { status: 401 });
  }
  debugLog("✅ [FlowCredi Webhook] Assinatura válida.");

  // 2) Corpo: só o processId interessa
  let event: Record<string, unknown> = {};
  try {
    event = JSON.parse(raw);
  } catch (_) {
    return ok({ ignored: "json" });
  }
  const data = (event?.data ?? {}) as Record<string, unknown>;
  const processId = String(data.processId ?? "").trim();
  if (!/^[\w-]{8,100}$/.test(processId)) return ok({ ignored: "processId" });

  // 3) Só processos nossos (criados pela Wallet com a FlowCredi)
  // `env`: ambiente da FlowCredi usado no envio (gravado por financial-gateway/persist-data.ts)
  const [sim] = await sql`
    select id, status_id, result_partner_id, raw_payload->>'partner_environment' as env from simulations
    where external_operation_id = ${processId} and partner_id = ${FLOWCREDI_PARTNER_ID}
    order by updated_at desc limit 1`;
  if (!sim) {
    debugLog("🔕 [FlowCredi Webhook] processId desconhecido; ignorado.");
    return ok({ ignored: "unknown" });
  }

  // 4) Retentativa do mesmo evento ou excesso de avisos → ignora
  const eventId = String(event.id ?? "").slice(0, 100);
  const [seen] = await sql`
    select
      count(*) filter (where raw_payload->'event'->>'id' = ${eventId}) as same_event,
      count(*) filter (where created_at > now() - interval '1 hour') as last_hour
    from simulation_updates
    where simulation_id = ${sim.id} and raw_payload->>'source' = ${SOURCE}`;
  if (eventId && Number(seen?.same_event) > 0) return ok({ ignored: "duplicate" });
  if (Number(seen?.last_hour) >= MAX_CHECKS_PER_HOUR) {
    debugLog("⚠️ [FlowCredi Webhook] Teto de consultas por hora atingido para o processo.");
    return ok({ ignored: "throttled" });
  }

  // 5) Fonte da verdade: Process Bank API, no mesmo ambiente para onde a proposta foi.
  // [2026-12-21] O ambiente vem da própria simulação (raw_payload.partner_environment), não mais
  // de orchestrator_configs: o usuário de banco das funções (db_edge_worker) não lê essa tabela
  // e a consulta dava 500. Simulação anterior a 21/12 (sem o campo) → produção, o mesmo padrão
  // de `flowEnv` no envio.
  const env = sim.env === "staging" ? "staging" : "production";
  const token = Deno.env.get("FLOWCREDI_API_KEY") ?? "";
  if (!token) throw new Error("FLOWCREDI_NOT_CONFIGURED: FLOWCREDI_API_KEY ausente.");

  const res = await fetch(`${HOSTS[env]}/process-bank/v1/processes/${encodeURIComponent(processId)}/banks`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 403 || res.status === 404) {
    debugLog(`🔕 [FlowCredi Webhook] Process Bank API ${res.status}; ignorado.`);
    return ok({ ignored: `bank-api-${res.status}` });
  }
  if (!res.ok) throw new Error(`FLOWCREDI_BANK_API_ERROR: HTTP ${res.status}`); // 500 → a FlowCredi reenvia
  const body = await res.json().catch(() => ({}));
  // Resposta inteira de cada banco, como a FlowCredi mandou (é o que se grava; item 52)
  const fullBanks = (Array.isArray(body?.banks) ? body.banks : [])
    .filter((b: unknown) => b && typeof b === "object")
    .sort((a: BankInProcess, b: BankInProcess) => String(a.bankCode).localeCompare(String(b.bankCode)));
  const banks = snapshot(fullBanks);

  // 6) De-para (result_partner_types). Banco com código sem linha na tabela não conta para o
  // status; se nenhum banco tiver de-para, a simulação fica com o status que já tinha.
  const statusMap = await loadStatusMap();
  const mapped = banks
    .map((b) => statusMap.get(String(b.status ?? "").trim()))
    .filter((m): m is StatusMapRow => !!m);
  const unknownCodes = Array.from(new Set(
    banks.map((b) => String(b.status ?? "").trim()).filter((c) => !statusMap.has(c)),
  ));
  const winner = PRIORITY.map((p) => mapped.find((m) => m.status_id === p)).find(Boolean)
    ?? mapped[0] ?? null;
  const statusId = winner ? winner.status_id : Number(sim.status_id);
  const resultPartnerId = winner ? winner.id : sim.result_partner_id ?? null;

  // 7) Grava só se o quadro mudou desde o último aviso
  const [last] = await sql`
    select simulation_details->'banks' as banks from simulation_updates
    where simulation_id = ${sim.id} and raw_payload->>'source' = ${SOURCE}
    order by created_at desc limit 1`;
  const lastBanks = Array.isArray(last?.banks) ? snapshot(last.banks) : null;
  const changed = !lastBanks || JSON.stringify(lastBanks) !== JSON.stringify(banks) || Number(sim.status_id) !== statusId;

  // Código sem de-para: alerta interno (só quando o quadro mudou, para não repetir a cada aviso)
  if (unknownCodes.length > 0 && changed) {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey());
    await sendSystemAlert(supabase, {
      context: "flowcredi-webhook: STATUS_SEM_DEPARA",
      subject: "Alerta FlowCredi: status de banco sem de-para ⚠️",
      message: `Código(s) de status da FlowCredi sem linha em result_partner_types (partner_id 3): ${unknownCodes.join(", ")}. Cadastre o de-para para a simulação acompanhar esse banco.`,
      simulationId: sim.id,
      rawPayload: { processId, codigos: unknownCodes },
    });
  }

  const infra = await captureInfrastructure(req);
  // Etapa do status (espelho de status_types.stage_id em STAGE_OF_STATUS; sem etapa própria →
  // Proposta). [2026-12-21] Antes lia status_types, que o db_edge_worker não pode ler (500).
  const stageId = STAGE_OF_STATUS[statusId] ?? STAGE.PROPOSTA;
  const details = { processId, env, banks: fullBanks };
  const rawPayload = {
    source: SOURCE,
    changed,
    // Aviso inteiro (envelope + data), como a FlowCredi mandou (item 50). `id` fica no topo:
    // é por ele que um reenvio do mesmo aviso é reconhecido.
    event: { ...event, id: eventId || null },
  };

  await sql.begin(async (t: typeof sql) => {
    await t`
      insert into simulation_updates (
        simulation_id, operation, status_id, stage_id, result_partner_id,
        ip_address, country, state, city, user_agent, device_type, operating_system,
        origin_details, simulation_details, raw_payload
      ) values (
        ${sim.id}, 'UPDATE', ${statusId}, ${stageId}, ${resultPartnerId},
        ${infra.ip_address}, ${infra.country}, ${infra.state}, ${infra.city}, ${infra.user_agent},
        ${infra.device_type}, ${infra.operating_system},
        ${infra}::jsonb, ${details}::jsonb, ${rawPayload}::jsonb
      )`;
    if (changed) {
      await t`update simulations set status_id = ${statusId}, stage_id = ${stageId}, result_partner_id = ${resultPartnerId}, updated_at = now() where id = ${sim.id}`;
    }
  });

  debugLog(`📬 [FlowCredi Webhook] ${changed ? "Status atualizado" : "Sem mudança"} (${banks.length} banco(s), status ${statusId}).`);
  return ok({ updated: changed });
}
