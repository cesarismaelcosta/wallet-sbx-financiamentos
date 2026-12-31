/**
 * @fileoverview Aviso da Fandi (MeResolve) já conferido — busca a simulação e grava o retorno da proposta
 * @path supabase/functions/_shared/fandi-notice.ts
 *
 * Um tratamento só para os dois caminhos de um aviso:
 * - na hora: `financial-gateway-webhook/fandi-service.ts`, depois de conferir a assinatura e o prazo;
 * - guardado (chegou antes de a simulação ser salva): `applyFandiPending`, chamada pelo mesmo webhook e pelo
 *   `financial-gateway`, depois de salvar a simulação.
 * Fica em `_shared` porque uma função que importa da pasta de outra não era publicada junto com as demais.
 *
 * Histórico:
 * - 31/12/2026: `findFandiSimulation` lê a simulação pela conexão direta (`db_edge_worker`), e não mais pela Data API com a chave
 *   secreta (v223). O que é aceito ou recusado não muda.
 * - 31/12/2026: criação, com o código que estava em `financial-gateway-webhook/fandi-service.ts` (v216).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createClient, type SupabaseClient } from "./deps/supabase.ts";
import { sql } from "./db.ts";
import type { sql as Database } from "./db.ts";
import { sendSystemAlert } from "./alert.ts";
import { debugLog, logError } from "./logger.ts";
import { eventErrorText, type PendingWebhook, type SimulationEventReason, type WebhookOutcome } from "./simulation-events.ts";
import { getSupabaseSecretKey } from "./supabase-keys.ts";
import type { OriginDetails } from "./types.ts";

/** Simulação devolvida pela Fandi no webhook (PascalCase ou camelCase). */
type FandiWebhookSimulacao = {
  CodigoBacen?: string; codigoBacen?: string;
  QuantidadeParcelas?: number; quantidadeParcelas?: number;
  ValorEntrada?: number; valorEntrada?: number;
  ValorParcela?: number; valorParcela?: number;
  NomeIF?: string; nomeIF?: string;
};
/** Corpo do webhook da Fandi. */
export type FandiWebhookBody = {
  Simulacao?: FandiWebhookSimulacao; simulacao?: FandiWebhookSimulacao;
  Veiculo?: { Valor?: number; valor?: number }; veiculo?: { Valor?: number; valor?: number };
  CodigoProposta?: string | number; codigoProposta?: string | number;
  [key: string]: unknown;
};

/** Parceiro MeResolve (Fandi) na tabela `partners`. */
const MERESOLVE_PARTNER_ID = 2;     // ID Oficial do Tenant da Fandi no banco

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
// AVISO
// ============================================================================

/** Por que o aviso não é nosso: assinatura falsa ou ausente, simulação que não existe ou de outro parceiro. */
export type ForeignKind = "signature" | "simulation" | "other_partner";

/** Erro de um aviso recusado: leva a categoria do evento e se a equipe precisa saber (não é de simulação nossa). */
export class RefusedNotice extends Error {
  constructor(message: string, readonly reason: SimulationEventReason, readonly foreign: ForeignKind | null = null) {
    super(message);
  }
}

/** Aplica um aviso guardado. Chamada pelo webhook e pelo financial-gateway, sempre com a simulação já salva. */
export async function applyFandiPending(simulationId: string, pending: PendingWebhook): Promise<WebhookOutcome> {
  if (!pending.simulation_update_id) return { status: "failed", reason: "invalid_payload", error_message: "Aviso sem o número do registro." };
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey());
  let simulation: FandiSimulation;
  try {
    simulation = await findFandiSimulation(simulationId);
  } catch (error: unknown) {
    // Simulação de outro parceiro: recusado, como no aviso que chega na hora certa
    if (error instanceof RefusedNotice) return { status: "refused", reason: error.reason, error_message: eventErrorText(error) };
    throw error;
  }
  if (simulation.simulation_updates?.some((update) => update.id === pending.simulation_update_id)) return { status: "ignored", reason: "duplicate" };
  await processFandiNotice(supabase, simulationId, pending.simulation_update_id, (pending.raw_payload?.event ?? {}) as FandiWebhookBody, pending.origin_details ?? ({} as OriginDetails));
  return { status: "success", simulation_update_id: pending.simulation_update_id };
}

/** Simulação como a consulta devolve: o parceiro e os registros já gravados. */
export type FandiSimulation = { id: string; partner_id: number; simulation_updates?: { id: string }[] };

/**
 * Busca a simulação do aviso, com o parceiro e os registros já gravados, e confere se ela é da Fandi.
 *
 * Tabelas: `simulations` e `simulation_updates` (só os ids, para quem chama saber se o aviso é repetido).
 *
 * `partner_id` é `bigint`, e a conexão direta entrega `bigint` como texto ("2"): por isso o `Number` antes de comparar.
 * Sem ele, toda simulação da Fandi pareceria de outro parceiro e o aviso seria recusado.
 *
 * @param simulationId - Simulação que veio no endereço do aviso, com a assinatura já conferida por quem chama.
 * @returns A simulação, sempre da Fandi.
 * @throws `SIMULATION_NOT_FOUND` se não existe (quem chama guarda o aviso); `RefusedNotice` se é de outro parceiro; erro
 *         genérico se o banco não respondeu ou o id está fora do formato (o motivo vai só para o log).
 */
export async function findFandiSimulation(simulationId: string): Promise<FandiSimulation> {
  let simulations: FandiSimulation[];
  try {
    simulations = await sql`
      SELECT s.id, s.partner_id,
             COALESCE((SELECT json_agg(json_build_object('id', u.id)) FROM simulation_updates u WHERE u.simulation_id = s.id), '[]') AS simulation_updates
        FROM simulations s
       WHERE s.id = ${simulationId}`;
  } catch (dbError) {
    // 1. Tratamento de Erro Real do Banco
    logError("ERRO-DB: erro ao buscar no banco", dbError);
    throw new Error("Falha interna de banco de dados na validação de integridade.");
  }

  // 2. Validação de Existência (Se o array estiver vazio, a simulação não existe)
  if (simulations.length === 0) {
    debugLog(`Alerta: Simulação ${simulationId} não localizada.`);
    throw new Error("SIMULATION_NOT_FOUND");
  }

  // Pegamos o objeto único, já que garantimos que o array tem algo
  const simulation = { ...simulations[0], partner_id: Number(simulations[0].partner_id) };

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
export async function processFandiNotice(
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