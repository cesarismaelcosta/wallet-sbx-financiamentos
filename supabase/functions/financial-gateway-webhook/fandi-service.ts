/**
 * @fileoverview Webhook da Fandi (MeResolve) — recebe o retorno da proposta e atualiza a simulação
 * @path supabase/functions/financial-gateway-webhook/fandi-service.ts
 * @description Especialista em processamento de Webhooks da MeResolve (Fandi).
 * Implementa pipeline de segurança severa (HMAC, TTL, Cross-Tenant) e Idempotência nativa.
 *
 * [RACE CONDITION]: a Fandi pode responder antes de a simulação ser salva. O aviso com assinatura certa e sem simulação fica
 * em simulation_events (`pending`), a Fandi recebe sucesso e quem chegar depois aplica: este webhook, que confere de novo, ou
 * o financial-gateway, depois de salvar (`applyFandiPending`). Todo aviso recebido vira um evento, inclusive o falso.
 *
 * [BANCO] Funções de simulation_events: SQL completo no cabeçalho de `_shared/simulation-events.ts`.
 *
 * Histórico:
 * - 31/12/2026: aviso adiantado é guardado e aplicado quando a simulação é salva; todo aviso é registrado em simulation_events;
 *   a assinatura é conferida antes do prazo; aviso que não é de simulação nossa avisa a equipe (Segurança) (v215).
 * - 29/12/2026: sai o e-mail de retorno recusado, criado no v190 (v201). O que é aceito ou recusado não muda.
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: retorno recusado avisa a equipe, no máximo um por hora por motivo (`fandi_callback_refused`); o alerta de
 *   banco leva o parceiro e os dados da visita (v190). O que é aceito ou recusado não muda.
 * - 25/12/2026: lint sem erro: tipo do banco no lugar de `any` (v124). Nada muda no funcionamento.
 * - 25/12/2026: descrição e caminho no cabeçalho; comentário em `tratarWebhookFandi` (v112). Nada muda no funcionamento.
 */

// 1. Cliente REST (para leitura rápida com RLS e Outer Joins)
import { createClient, type SupabaseClient } from "../_shared/deps/supabase.ts";

// 2. Driver SQL Transacional (para escritas ACID)
import { sql } from '../_shared/db.ts';
import type { sql as Database } from '../_shared/db.ts';

// 3. Utilitários internos
import { captureInfrastructure } from "../_shared/infrastructure.ts";
import { generateSignature } from "../_shared/crypto.ts";

/**
 * FUNÇÃO DE LOG PADRONIZADA
 * Centraliza o rastreio do pipeline respeitando a flag DEBUG_MODE.
 */
import { debugLog, logError } from "../_shared/logger.ts";
import type { OriginDetails } from "../_shared/types.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import {
  applyPendingWebhooks, eventErrorText, eventReason, type PendingWebhook, runInBackground, saveSimulationEvents,
  type SimulationEvent, type SimulationEventReason, type WebhookOutcome,
} from "../_shared/simulation-events.ts";
import { captureInfrastructureSync } from "../_shared/infrastructure.ts";
import { alertForeignWebhook, type ForeignWebhook, watchPendingWebhook } from "./foreign-webhook.ts";

/** Simulação devolvida pela Fandi no webhook (PascalCase ou camelCase). */
type FandiWebhookSimulacao = {
  CodigoBacen?: string; codigoBacen?: string;
  QuantidadeParcelas?: number; quantidadeParcelas?: number;
  ValorEntrada?: number; valorEntrada?: number;
  ValorParcela?: number; valorParcela?: number;
  NomeIF?: string; nomeIF?: string;
};
/** Corpo do webhook da Fandi. */
type FandiWebhookBody = {
  Simulacao?: FandiWebhookSimulacao; simulacao?: FandiWebhookSimulacao;
  Veiculo?: { Valor?: number; valor?: number }; veiculo?: { Valor?: number; valor?: number };
  CodigoProposta?: string | number; codigoProposta?: string | number;
  [key: string]: unknown;
};

// Configurações de Segurança e Negócio
const MAX_AGE_MS = 5 * 60 * 1000;   // 5 minutos - Janela de validade do Webhook
const MERESOLVE_PARTNER_ID = 2;     // ID Oficial do Tenant da Fandi no banco
const MAX_BODY_CHARS = 64 * 1024;   // Aviso maior que isto não é da Fandi: não é guardado nem processado

/**
 * Compara dois arrays de bytes em tempo constante (Constant-Time).
 * Essencial para validar assinaturas (HMAC) de forma segura contra ataques de temporização,
 * garantindo que o tempo de execução não varie dependendo do sucesso da comparação.
 */
function safeCompare(a: Uint8Array, b: Uint8Array): boolean {
  // Verifica se os tamanhos são iguais; se não forem, a assinatura é obviamente inválida
  if (a.length !== b.length) return false;

  let result = 0;
  
  // Itera sobre todos os bytes, nunca parando prematuramente (evita short-circuit)
  for (let i = 0; i < a.length; i++) {
    // ^ (XOR) retorna 0 se os bits forem iguais e 1 se forem diferentes
    // |= (OR bitwise) acumula qualquer diferença encontrada no 'result'
    result |= a[i] ^ b[i];
  }

  // Se o resultado for 0, significa que não houve diferença em nenhum byte
  return result === 0;
}

// ============================================================================
// DATA ACCESS LAYER (DAL) - Transacional
// ============================================================================

/**
 * Atualiza o estado da simulação via Webhook com Atomicidade Total (ACID).
 * Se qualquer instrução falhar, o banco executa ROLLBACK automático.
 */
async function updateSimulationData(
  sql: typeof Database,
  simulationId: string,
  simulationUpdateId: string,
  statusFinalId: number,
  financialInstId: number | null,
  infra: OriginDetails,
  rawPayload: FandiWebhookBody,
  simulationDetails: Record<string, unknown>
) {
  try {
    return await sql.begin(async (t: typeof Database) => {
      // 1. INSERT UPDATES: Grava o rastro de auditoria vinculando o protocolo único
      const [update] = await t`
        INSERT INTO simulation_updates (
          id,                  -- CORRIGIDO: Forçando a chave primária real
          simulation_id, 
          operation, 
          status_id, 
          stage_id,
          ip_address, 
          country, 
          state, 
          city, 
          user_agent, 
          device_type, 
          operating_system,
          origin_details, 
          simulation_details, 
          raw_payload
        ) VALUES (
          ${simulationUpdateId}, 
          ${simulationId}, 
          'UPDATE', 
          ${statusFinalId}, 
          2, 
          ${infra.ip_address}, 
          ${infra.country}, 
          ${infra.state}, 
          ${infra.city}, 
          ${infra.user_agent},
          ${infra.device_type}, 
          ${infra.operating_system}, 
          ${infra}::jsonb, 
          ${simulationDetails}::jsonb, 
          ${rawPayload}::jsonb
        )
        RETURNING id
      `;

      // 2. UPDATE MESTRE: Atualiza os dados finais da simulação
      await t`
        UPDATE simulations SET
          status_id = ${statusFinalId},
          financial_institution_id = ${financialInstId},
          updated_at = NOW()
        WHERE id = ${simulationId}
      `;

      return update.id;
    });
  } catch (error) {
    logError("FATAL: erro na transação do banco (rollback executado)", error);
    throw error;
  }
}

// ============================================================================
// REGISTRO DOS AVISOS (simulation_events)
// ============================================================================

/** Erro de um aviso recusado: leva a categoria do evento e se a equipe precisa saber (não é de simulação nossa). */
class RefusedNotice extends Error {
  constructor(message: string, readonly reason: SimulationEventReason, readonly foreign: ForeignWebhook["kind"] | null = null) {
    super(message);
  }
}

/** true se a simulação já está salva. */
async function simulationExists(simulationId: string): Promise<boolean> {
  const [row] = await sql`select 1 as found from simulations where id = ${simulationId}::uuid`;
  return !!row;
}

/** Aplica um aviso guardado. Chamada pelo webhook e pelo financial-gateway, sempre com a simulação já salva. */
export async function applyFandiPending(simulationId: string, pending: PendingWebhook): Promise<WebhookOutcome> {
  if (!pending.simulation_update_id) return { status: "failed", reason: "invalid_payload", error_message: "Aviso sem o número do registro." };
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey());
  let simulation: FandiSimulation;
  try {
    simulation = await findFandiSimulation(supabase, simulationId);
  } catch (error: unknown) {
    // Simulação de outro parceiro: recusado, como no aviso que chega na hora certa
    if (error instanceof RefusedNotice) return { status: "refused", reason: error.reason, error_message: eventErrorText(error) };
    throw error;
  }
  if (simulation.simulation_updates?.some((update) => update.id === pending.simulation_update_id)) return { status: "ignored", reason: "duplicate" };
  await processFandiNotice(supabase, simulationId, pending.simulation_update_id, (pending.raw_payload?.event ?? {}) as FandiWebhookBody, pending.origin_details ?? ({} as OriginDetails));
  return { status: "success", simulation_update_id: pending.simulation_update_id };
}

// ============================================================================
// BUSINESS LOGIC LAYER (WEBHOOK HANDLER)
// ============================================================================

/**
 * Entrada do aviso da Fandi: trata (`handleFandiNotice`) e registra em simulation_events como terminou. Aviso recusado
 * responde erro, como sempre, e o que não é de simulação nossa avisa a equipe. O registro nunca muda a resposta.
 */
export async function tratarWebhookFandi(req: Request, params: string[]) {
  const [simulationId, simulationUpdateId] = params;
  const { geoPending: _geoPending, ...infra } = captureInfrastructureSync(req);
  // Corpo grande demais nem é lido: a assinatura está no endereço, e quem manda isso não é a Fandi
  const raw = Number(req.headers.get("content-length") ?? 0) > MAX_BODY_CHARS ? "" : await req.text();
  const register = (outcome: WebhookOutcome) => {
    const event: SimulationEvent = {
      origin: "fandi", event: "webhook_received", simulation_id: simulationId, simulation_update_id: simulationUpdateId, infra,
      ...outcome, raw_payload: { event: parseBody(raw) ?? raw.slice(0, 2000) },
    };
    runInBackground("fandi-webhook: evento", () => saveSimulationEvents(sql, [event]));
  };
  try {
    const { outcome, response } = await handleFandiNotice(req, params, raw);
    if (outcome) register(outcome);
    return response;
  } catch (error: unknown) {
    const refused = error instanceof RefusedNotice ? error : null;
    register({ status: refused ? "refused" : "failed", reason: refused?.reason ?? eventReason(error), error_message: eventErrorText(error) });
    if (refused?.foreign) {
      const kind = refused.foreign;
      runInBackground("fandi-webhook: alerta", () => alertForeignWebhook({ partner: "fandi", kind, simulationId, infra }));
    }
    throw error;
  }
}

/** Corpo do aviso como objeto; null se não for um JSON de objeto ou se passar do tamanho. */
function parseBody(raw: string): FandiWebhookBody | null {
  if (raw.length > MAX_BODY_CHARS) return null;
  try {
    const body = JSON.parse(raw);
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

/** Resposta à Fandi e como o aviso terminou. `outcome` null: já registrado (aviso guardado como pendente). */
type HandledNotice = { response: Record<string, unknown>; outcome: WebhookOutcome | null };

/**
 * Trata um aviso da Fandi. `params` vem da URL: simulação, id do registro a gravar, horário e assinatura.
 * Só segue com assinatura válida, de até 5 minutos, e simulação da Fandi. Aviso repetido: responde sucesso e não
 * grava de novo. Assinatura certa e simulação que ainda não existe: guarda o aviso (`pending`) e responde sucesso.
 * Com código do banco no retorno, a simulação fica Aprovada; sem ele, Recusada. Banco fora do nosso cadastro não impede
 * a gravação: grava sem o banco e avisa a equipe.
 */
async function handleFandiNotice(req: Request, params: string[], raw: string): Promise<HandledNotice> {
  // --------------------------------------------------------------------------
  // FASE 1: VALIDAÇÃO DE SEGURANÇA CROSS-ORIGIN E CRIPTOGRÁFICA
  // Evita gasto de processamento e conexões de banco com payloads falsos.
  // --------------------------------------------------------------------------

  const [simulationId, simulationUpdateId, timestampStr, receivedSignature] = params;

  if (!simulationId || !simulationUpdateId || !timestampStr || !receivedSignature) {
    debugLog("Falha estrutural: URL não contém todos os parâmetros de segurança.");
    throw new RefusedNotice("Parâmetros de segurança ausentes ou mal formatados na URL.", "missing_signature", "signature");
  }

  const MASTER_SECRET = Deno.env.get('WEBHOOK_MASTER_SECRET');
  if (!MASTER_SECRET) {
    throw new Error("Falha crítica: WEBHOOK_MASTER_SECRET não configurado.");
  }

  // Remontamos a string do lacre na mesma ordem da origem
  const expectedPayload = `${simulationId}.${simulationUpdateId}.${timestampStr}`;
  const expectedSignature = await generateSignature(expectedPayload, MASTER_SECRET);

  // Verificação de assinatura
  const encoder = new TextEncoder();
  const expectedBytes = encoder.encode(expectedSignature);
  const receivedBytes = encoder.encode(receivedSignature);

  // Se os tamanhos forem diferentes, a assinatura está errada de cara.
  // A comparação de tamanho não é um problema de timing.
  if (expectedBytes.length !== receivedBytes.length) {
      debugLog("Violação de Integridade: HMAC tamanho incompatível.");
      throw new RefusedNotice("Assinatura digital inválida.", "invalid_signature", "signature");
  }

  // Compara bytes em tempo constante para evitar ataque de timing
  const isValid = safeCompare(expectedBytes, receivedBytes);

  if (!isValid) {
      debugLog("Violação de Integridade: HMAC incompatível.");
      throw new RefusedNotice("Assinatura digital inválida.", "invalid_signature", "signature");
  }

  // Prazo, só depois da assinatura: um aviso vencido aqui é sempre da Fandi, que respondeu tarde
  const timestamp = parseInt(timestampStr, 10);
  if (isNaN(timestamp) || (Date.now() - timestamp > MAX_AGE_MS)) {
    debugLog(`Violação temporal: Webhook muito antigo. Timestamp: ${timestampStr}`);
    throw new RefusedNotice("Janela de validade do Webhook expirada.", "expired");
  }

  // ========================================================================
  // FASE 2: VALIDAÇÃO DE ESTADO NO BANCO DE DADOS (OUTER JOIN)
  // ========================================================================

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    getSupabaseSecretKey()
  );

  const body = parseBody(raw);
  if (!body) {
    debugLog("Violação de formato: Payload JSON inválido.");
    throw new RefusedNotice("O corpo da requisição não é um JSON válido.", "invalid_payload");
  }

  let simulation: FandiSimulation;
  try {
    simulation = await findFandiSimulation(supabase, simulationId);
  } catch (error: unknown) {
    if ((error as Error).message !== "SIMULATION_NOT_FOUND") throw error;
    // Race condition: a assinatura é nossa e a simulação ainda não está salva. Guarda, confere de novo e responde sucesso
    const infra = await captureInfrastructure(req);
    const saved = await saveSimulationEvents(sql, [{
      origin: "fandi", event: "webhook_received", status: "pending", reason: "simulation_not_found",
      simulation_id: simulationId, simulation_update_id: simulationUpdateId, infra, raw_payload: { event: body },
    }]);
    if (!saved) throw error; // sem ter onde guardar, responde erro: a Fandi pode tentar de novo
    watchPendingWebhook({
      notice: { partner: "fandi", kind: "simulation", simulationId, infra },
      exists: () => simulationExists(simulationId),
      apply: () => applyPendingWebhooks(sql, simulationId, null, (pending) => applyFandiPending(simulationId, pending)),
    });
    return { outcome: null, response: { success: true, message: "Aviso recebido", simulation_update_id: simulationUpdateId } };
  }

  // 4. Barreira de Idempotência (Em memória)
  const isDuplicate = simulation.simulation_updates?.some(
    (simulationUpdate: { id: string }) => simulationUpdate.id === simulationUpdateId 
  );

  if (isDuplicate) {
    debugLog(`Evento duplicado capturado. Abortando com sucesso silencioso. simulationUpdateId: ${simulationUpdateId}`);
    return {
      outcome: { status: "ignored", reason: "duplicate" },
      response: { success: true, message: "Evento já registrado", simulation_update_id: simulationUpdateId },
    };
  }

  const infra = await captureInfrastructure(req);
  const response = await processFandiNotice(supabase, simulationId, simulationUpdateId, body, infra);
  return { outcome: { status: "success", simulation_update_id: simulationUpdateId }, response };
}

/** Simulação como a consulta devolve: o parceiro e os registros já gravados. */
type FandiSimulation = { id: string; partner_id: number; simulation_updates?: { id: string }[] };

/** Busca a simulação do aviso. Não existe: `SIMULATION_NOT_FOUND`. É de outro parceiro: recusa. */
async function findFandiSimulation(supabase: SupabaseClient, simulationId: string): Promise<FandiSimulation> {
  // Removido o .maybeSingle(). Agora tratamos como array, impossível dar PGRST116.
  const { data: simulations, error: dbError } = await supabase
    .from('simulations')
    .select(`
      id,
      partner_id,
      simulation_updates ( id )
    `)
    .eq('id', simulationId);

  // 1. Tratamento de Erro Real do Banco
  if (dbError) {
    logError("ERRO-DB: erro ao buscar no banco", dbError);
    throw new Error("Falha interna de banco de dados na validação de integridade.");
  }

  // 2. Validação de Existência (Se o array estiver vazio, a simulação não existe)
  if (!simulations || simulations.length === 0) {
    debugLog(`Alerta: Simulação ${simulationId} não localizada.`);
    throw new Error("SIMULATION_NOT_FOUND");
  }

  // Pegamos o objeto único, já que garantimos que o array tem algo
  const simulation = simulations[0] as FandiSimulation;

  // 3. Barreira Cross-Tenant
  if (simulation.partner_id !== MERESOLVE_PARTNER_ID) {
    console.error(`[ALERTA CRÍTICO] Simulação ${simulationId} não pertence à MeResolve! ID: ${simulation.partner_id}`);
    throw new RefusedNotice("Acesso negado. Conflito de propriedade (Cross-Tenant).", "access_denied", "other_partner");
  }

  return simulation;
}

/**
 * Lê a proposta do aviso e grava: status, banco, valores e o registro em simulation_updates. Aqui a assinatura e a simulação
 * já foram conferidas.
 */
async function processFandiNotice(
  supabase: SupabaseClient,
  simulationId: string,
  simulationUpdateId: string,
  body: FandiWebhookBody,
  infra: OriginDetails,
): Promise<Record<string, unknown>> {

  // --------------------------------------------------------------------------
  // FASE 3: PARSE DO PAYLOAD E LÓGICA DE NEGÓCIO
  // --------------------------------------------------------------------------

  debugLog("Segurança validada. Iniciando processamento de negócio.", simulationId);

  const s = body.Simulacao || body.simulacao; 
  const v = body.Veiculo || body.veiculo;     
  
  const bacenOriginal = s?.CodigoBacen || s?.codigoBacen;
  const codigoProposta = body.CodigoProposta || body.codigoProposta;

  const statusFinalId = bacenOriginal ? 1 : 2;
  // CodigoBacen: só vale se for de um banco nosso (financial_institutions). Fora da tabela, a chave estrangeira
  // recusaria a gravação inteira: grava sem o banco, guarda o código em simulation_details e avisa. Não entra no
  // de-para, que é dos códigos internos da Fandi (outra numeração).
  const bacenId = /^\d{1,9}$/.test(String(bacenOriginal ?? "").trim()) ? Number(bacenOriginal) : null;
  const [knownBank] = bacenId ? await sql`select id from financial_institutions where id = ${bacenId}` : [];
  const financialInstId: number | null = knownBank ? Number(knownBank.id) : null;
  if (bacenOriginal && !knownBank) {
    try {
      await sendSystemAlert(supabase, {
        alert: "financial_institution_unmapped",
        context: "fandi-webhook: BANCO_NAO_CADASTRADO",
        subject: "Alerta Fandi: banco do retorno não cadastrado ⚠️",
        message: `O retorno da Fandi veio com o CodigoBacen ${String(bacenOriginal).slice(0, 20)}, que não está cadastrado. A simulação foi gravada sem o banco.

O que fazer: no backoffice, abra Configuração › Bancos, clique em Novo banco e cadastre com esse código COMPE. Os próximos retornos já gravam o banco.`,
        simulationId,
        details: { partnerId: MERESOLVE_PARTNER_ID, rows: [["Banco (CodigoBacen)", String(bacenOriginal).slice(0, 20)]] },
      });
    } catch (err: unknown) {
      logError("fandi-webhook: alerta", err);
    }
  }

  const simulationDetails = {
    installments: s?.QuantidadeParcelas || s?.quantidadeParcelas,
    down_payment: s?.ValorEntrada || s?.valorEntrada,
    requested_value: v?.Valor || v?.valor,
    installment_value: s?.ValorParcela || s?.valorParcela,
    financial_institution_name: s?.NomeIF || s?.nomeIF,
    bacen_code: bacenOriginal ?? null,
    status_fandi: statusFinalId,
    updated_at: new Date().toISOString()
  };

  debugLog(`Avaliação concluída. Bacen: ${bacenOriginal} -> Status: ${statusFinalId}`);

  // --------------------------------------------------------------------------
  // FASE 4: AUDITORIA E CONSOLIDAÇÃO DE DADOS (TRANSAÇÃO SQL)
  // --------------------------------------------------------------------------

  try {
    // Chama a função atômica usando o driver 'sql' puro
    await updateSimulationData(
      sql,
      simulationId,
      simulationUpdateId,
      statusFinalId,
      financialInstId,
      infra,
      body,
      simulationDetails
    );

    debugLog(`Processamento 100% concluído para simulationUpdateId: ${simulationUpdateId}`);

    return { 
      success: true, 
      fandi_id: codigoProposta, 
      status_applied: statusFinalId,
      update_id: simulationUpdateId
    };
  } catch (error) {
    debugLog("Falha ao consolidar dados no banco de dados.", error);
    throw new Error("Falha ao consolidar transação financeira no banco de dados.");
  }
}