/**
 * @fileoverview WEBHOOK FLOWCREDI — mudança de status da proposta nos bancos
 * @path supabase/functions/financial-gateway-webhook/flowcredi-service.ts
 *
 * A FlowCredi (Partner Webhook Dispatcher, evento `bank.status_changed`) faz um POST para
 * `/financial-gateway-webhook/flowcredi` quando o status de uma proposta muda num banco.
 *
 * Assinatura: cada aviso traz X-Flowcredi-Timestamp e X-Flowcredi-Signature
 * (`sha256=` + HMAC-SHA256 de `{timestamp}.{corpo cru}` com o segredo da assinatura, guardado
 * na secret FLOWCREDI_WEBHOOK_SECRET). Só o formato da doc: horário em segundos e prefixo
 * `sha256=` obrigatório [22/12/2026]; a doc não diz se o HMAC vem em hexadecimal ou base64, então
 * os dois valem. Sem prazo de validade do aviso: a doc não define nem diz por quanto tempo a
 * FlowCredi reenvia, e um reenvio com o horário original seria perdido (um aviso repetido não
 * altera nada, ver abaixo) [21/12/2026: antes recusava com mais de 5 minutos]. Assinatura
 * ausente/inválida → 401 (4xx encerra a entrega) e alerta interno.
 *
 * Além da assinatura, o aviso é só uma "campainha". Do corpo usamos `type` e `data.processId`;
 * o status gravado vem SEMPRE de uma consulta nossa à Process Bank API
 * (GET /processes/{processId}/banks) com o token do parceiro (FLOWCREDI_API_KEY), que só
 * devolve processos da Superbid. Um aviso falso não altera nada.
 *  - `type` diferente de `bank.status_changed` (o único que assinamos) → 200, ignorado;
 *  - só processa `processId` que já existe em simulations.external_operation_id (FlowCredi);
 *    processo que não é nosso → 200 e log;
 *  - o processo pode ainda não estar salvo (race condition): o aviso fica em simulation_events (`pending`) e quem chegar
 *    depois aplica, este webhook, que confere de novo, ou o financial-gateway, depois de salvar (`applyFlowcrediPending`).
 *    Passou 1 minuto e o processo não é nosso → alerta de Segurança (foreign-webhook.ts);
 *  - todo aviso vira um evento em simulation_events, com o resultado, inclusive o recusado;
 *  - consulta a FlowCredi no ambiente gravado na própria simulação
 *    (`raw_payload.partner_environment`, "staging" | "production"; sem o campo → produção);
 *  - etapa do status por STAGE_OF_STATUS (_shared/types.ts, espelho de status_types.stage_id);
 *  - status de cada banco pelo de-para em result_partner_types (partner_id 3, description =
 *    código da FlowCredi). Só linha confirmada e com status conta. Código novo é gravado como pendente
 *    (_shared/partner-results.ts), com um alerta por código; ao associar o status na tela
 *    /backoffice/results, a RPC corrige as simulações que esperavam. Código ignorado não conta nem alerta;
 *  - código marcado com "Avisa a equipe" na tela Resultados (`alert_enabled`): um e-mail quando o status de um banco
 *    muda para ele naquela simulação. A FlowCredi manda a lista inteira a cada aviso: banco que não mudou não avisa de novo;
 *  - banco principal da simulação: o status mais avançado; empate (ex.: dois aprovados) → o de
 *    maior prazo e, nele, a menor taxa de juros (provisório: o critério pedido é o CET, que
 *    vem na simulação, mas não no aviso nem no retorno dos bancos: conferido em 28 retornos gravados). O id da linha do de-para vai em result_partner_id;
 *  - banco da simulação (simulations.financial_institution_id) = o desse status principal, pelo de-para
 *    financial_institution_partners (_shared/financial-institutions.ts). Banco sem associação → vazio, com o código em
 *    simulation_details.financial_institution_partner_code e alerta. Só recusas → o banco não muda;
 *  - evento já processado (mesmo `id`, que não muda nas retentativas) é ignorado;
 *  - só grava quando o quadro dos bancos muda (status, etapa, valores, taxas, proposta; a hora
 *    `updatedAt` sozinha não conta): uma linha em simulation_updates com a resposta INTEIRA de
 *    cada banco (simulation_details.banks) e o aviso inteiro, sem segredos (`stripSecrets`,
 *    raw_payload.event), e o status da
 *    simulação. Avisos simultâneos do mesmo processo são feitos um de cada vez (lock por simulação).
 * Respostas: 200 (processado ou ignorado), 400 (aviso com defeito: corpo grande, JSON inválido
 * ou sem processId), 401 (assinatura), 405 (método), 503 (segredo ausente; FLOWCREDI_API_KEY
 * ausente ou recusada pela API de Bancos, 401/403, as duas com alerta) e 500 em outra falha
 * nossa (a FlowCredi tenta de novo). Erros no log com logError (sem dados pessoais).
 *
 * Aqui fica a entrada: assinatura, corpo e aviso adiantado. A consulta aos bancos e a gravação estão em
 * `_shared/flowcredi-notice.ts`, usada também pelo financial-gateway.
 *
 * [BANCO] `claim_rate_limit_alert`: SQL completo no cabeçalho de `_shared/rate-limit.ts`. Funções de simulation_events: SQL
 * completo no cabeçalho de `_shared/simulation-events.ts`.
 *
 * Histórico:
 * - 31/12/2026: a consulta aos bancos e a gravação do aviso passam para `_shared/flowcredi-notice.ts` (v216). Nada muda no
 *   funcionamento.
 * - 31/12/2026: aviso que chega antes de o processo ser salvo é guardado e aplicado depois (antes era perdido); todo aviso é
 *   registrado em simulation_events; processo que não é nosso avisa a equipe depois de 1 minuto (v215).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: os alertas dizem a visita, o cliente (mascarado) e a oferta da simulação; o de assinatura inválida, o IP e o
 *   motivo (v190).
 * - 29/12/2026: o alerta por resposta vai para o grupo escolhido na tela Resultados (`alert_group`) (v180).
 * - 27/12/2026: comentários sobre o CET corrigidos (ele vem na simulação). Nada muda no funcionamento.
 * - 25/12/2026: `resolveInstitutions` sem o cliente (o módulo cria o seu); alertas do webhook (token ausente, token
 *   recusado e assinatura inválida) com o limite de um por hora contado para todas as instâncias (`claim_rate_limit_alert`,
 *   chamada pelo `sql`/`db_edge_worker`) e cliente do alerta (só o envio) criado uma vez.
 * - 25/12/2026: alerta por resposta (`alertPartnerResult`), só para o banco que mudou de status.
 * - 25/12/2026: descrição do arquivo no padrão (`@fileoverview`) (v112). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "../_shared/db.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { originFromRequest } from "../_shared/alert-details.ts";
import { captureInfrastructure, captureInfrastructureSync } from "../_shared/infrastructure.ts";
import { generateSignature } from "../_shared/crypto.ts";
import {
  applyPendingWebhooks, eventErrorText, eventReason, runInBackground, saveSimulationEvents, type WebhookOutcome,
} from "../_shared/simulation-events.ts";
import { alert, applyFlowcrediPending, fail, findByProcess, ok, processNotice } from "../_shared/flowcredi-notice.ts";
import { watchPendingWebhook } from "./foreign-webhook.ts";

/** Tamanho máximo do aviso; maior que isso é recusado sem ser lido. */
const MAX_BODY_BYTES = 64 * 1024;
/** Único tipo de aviso que assinamos na FlowCredi. */
const EVENT_TYPE = "bank.status_changed";

/** Compara em tempo constante (o tempo não varia conforme o ponto da diferença). */
function safeCompare(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let result = 0;
  for (let i = 0; i < x.length; i++) result |= x[i] ^ y[i];
  return result === 0;
}

/** A mesma assinatura em base64, para aceitar os dois formatos. */
const hexToBase64 = (hex: string) =>
  btoa(String.fromCharCode(...(hex.match(/../g) ?? []).map((h) => parseInt(h, 16))));

/** Valida X-Flowcredi-Timestamp + X-Flowcredi-Signature sobre o corpo cru. */
async function signatureCheck(req: Request, raw: string, secret: string): Promise<"ok" | "missing" | "invalid"> {
  const timestamp = (req.headers.get("x-flowcredi-timestamp") ?? "").trim();
  const header = (req.headers.get("x-flowcredi-signature") ?? "").trim();
  if (!timestamp || !header) return "missing";
  // Formato da doc: horário unix em segundos (10 dígitos) e assinatura com o prefixo "sha256="
  if (!/^\d{10}$/.test(timestamp) || !header.startsWith("sha256=")) return "invalid";
  const signature = header.slice("sha256=".length);
  const hex = await generateSignature(`${timestamp}.${raw}`, secret);
  // A documentação não diz se o HMAC vem em hexadecimal ou base64: aceita os dois
  const valid = safeCompare(hex, signature.toLowerCase()) || safeCompare(hexToBase64(hex), signature);
  return valid ? "ok" : "invalid";
}

/** Resposta à FlowCredi e como o aviso terminou. `outcome` null: já registrado (aviso guardado como pendente). */
type HandledNotice = { response: Response; outcome: WebhookOutcome | null; simulationId?: string };

/**
 * Entrada do aviso da FlowCredi: trata (`handleNotice`) e registra em simulation_events como terminou. O registro nunca muda a
 * resposta, e o erro nosso segue como 500, para a FlowCredi tentar de novo.
 */
export async function tratarWebhookFlowcredi(req: Request): Promise<Response> {
  if (req.method !== "POST") return fail(405, "Método não permitido");
  const { geoPending: _geoPending, ...infra } = captureInfrastructureSync(req);
  const raw = await req.text();
  const register = (outcome: WebhookOutcome, simulationId?: string) => runInBackground("flowcredi-webhook: evento", () =>
    saveSimulationEvents(sql, [{
      origin: "flowcredi", event: "webhook_received", step: "after_submit", simulation_id: simulationId, infra, ...outcome,
      raw_payload: { event: parseEvent(raw) ?? raw.slice(0, 2000) },
    }]));
  try {
    const { response, outcome, simulationId } = await handleNotice(req, raw);
    if (outcome) register(outcome, simulationId);
    return response;
  } catch (err: unknown) {
    register({ status: "failed", reason: eventReason(err), error_message: eventErrorText(err) });
    throw err;
  }
}

/** Aviso como objeto; null se não for um JSON de objeto. */
function parseEvent(raw: string): Record<string, unknown> | null {
  try {
    const event = JSON.parse(raw);
    return event && typeof event === "object" && !Array.isArray(event) ? event : null;
  } catch {
    return null;
  }
}

/** Confere o aviso (assinatura, corpo e processo) e passa adiante o que é nosso. */
async function handleNotice(req: Request, raw: string): Promise<HandledNotice> {
  /** Resposta de erro com o motivo do evento. */
  const refuse = (status: number, error: string, reason: WebhookOutcome["reason"]): HandledNotice => ({
    response: fail(status, error), outcome: { status: status >= 500 ? "failed" : "refused", reason, error_message: error },
  });

  // 1) Assinatura sobre o corpo cru (antes de interpretar o JSON)
  if (raw.length > MAX_BODY_BYTES) return refuse(400, "Aviso grande demais", "invalid_payload");
  const secret = Deno.env.get("FLOWCREDI_WEBHOOK_SECRET") ?? "";
  if (!secret) {
    logError("flowcredi-webhook", "FLOWCREDI_WEBHOOK_SECRET ausente; aviso recusado.");
    return { response: fail(503, "Indisponível"), outcome: { status: "failed", reason: "internal_error", error_message: "FLOWCREDI_WEBHOOK_SECRET ausente." } };
  }
  const check = await signatureCheck(req, raw, secret);
  if (check !== "ok") {
    debugLog(`⛔ [FlowCredi Webhook] Assinatura recusada: ${check}`);
    await alert("webhook_signature_invalid", "ASSINATURA_INVALIDA", "Alerta FlowCredi: aviso com assinatura inválida ⚠️",
      `Aviso no webhook da FlowCredi recusado (assinatura ${check === "missing" ? "ausente" : "inválida"}). Se for a FlowCredi, confira o segredo em FLOWCREDI_WEBHOOK_SECRET.`,
      // Sem visita: o aviso pode ser falso, e nada do corpo dele é confiável
      // Buscado só quando o e-mail vai sair: um ataque de avisos falsos não gasta consulta de cidade
      { details: async () => ({ origin: await originFromRequest(req), rows: [["Motivo", check === "missing" ? "Assinatura ausente" : "Assinatura não confere"]] }) });
    return refuse(401, "Assinatura inválida", check === "missing" ? "missing_signature" : "invalid_signature");
  }
  debugLog("✅ [FlowCredi Webhook] Assinatura válida.");

  // 2) Corpo: tipo do aviso e processId
  let event: Record<string, unknown> = {};
  try {
    event = JSON.parse(raw);
  } catch (_) {
    return refuse(400, "JSON inválido", "invalid_payload");
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) return refuse(400, "Aviso inválido", "invalid_payload");
  if (String(event.type ?? "") !== EVENT_TYPE) {
    debugLog(`🔕 [FlowCredi Webhook] Tipo de aviso ignorado: ${String(event.type ?? "").slice(0, 60)}`);
    return { response: ok({ ignored: "type" }), outcome: { status: "ignored", reason: "unsupported_event" } };
  }
  const data = (event?.data ?? {}) as Record<string, unknown>;
  // A doc não define formato (o exemplo é "proc-1"): só não pode faltar
  const processId = typeof data.processId === "string" || typeof data.processId === "number" ? String(data.processId).trim() : "";
  if (!processId || processId.length > 200) return refuse(400, "Aviso sem processId", "invalid_payload");

  // 3) Só processos nossos (criados pela Wallet com a FlowCredi)
  const sim = await findByProcess(processId);
  const infra = await captureInfrastructure(req);
  if (!sim) {
    debugLog("🔕 [FlowCredi Webhook] Processo que não é nosso; recebido e ignorado.", { processId });
    // Pode ser só um aviso adiantado: guarda e confere de novo. Sem ter onde guardar, responde erro para ela tentar de novo
    const saved = await saveSimulationEvents(sql, [{
      origin: "flowcredi", event: "webhook_received", step: "after_submit", status: "pending", reason: "simulation_not_found", infra,
      raw_payload: { external_operation_id: processId, event },
    }]);
    if (!saved) throw new Error("Aviso adiantado não foi guardado.");
    watchPendingWebhook({
      notice: { partner: "flowcredi", kind: "simulation", operationId: processId, infra },
      exists: async () => !!(await findByProcess(processId)),
      apply: async () => {
        const found = await findByProcess(processId);
        return found ? await applyPendingWebhooks(sql, found.id, processId, (pending) => applyFlowcrediPending(found.id, pending)) : 0;
      },
    });
    return { response: ok({ ignored: "unknown" }), outcome: null };
  }
  const { response, outcome } = await processNotice(sim, event, processId, infra);
  return { response, outcome, simulationId: sim.id };
}
