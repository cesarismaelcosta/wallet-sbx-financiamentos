/**
 * @fileoverview Webhook da Fandi (MeResolve) — recebe o retorno da proposta e atualiza a simulação
 * @path supabase/functions/financial-gateway-webhook/fandi-service.ts
 * @description Especialista em processamento de Webhooks da MeResolve (Fandi).
 * Implementa pipeline de segurança severa (HMAC, TTL, Cross-Tenant) e Idempotência nativa.
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: retorno recusado avisa a equipe, no máximo um por hora por motivo (`fandi_callback_refused`); o alerta de
 *   banco leva o parceiro e os dados da visita (v190). O que é aceito ou recusado não muda.
 * - 25/12/2026: lint sem erro: tipo do banco no lugar de `any` (v124). Nada muda no funcionamento.
 * - 25/12/2026: descrição e caminho no cabeçalho; comentário em `tratarWebhookFandi` (v112). Nada muda no funcionamento.
 */

// 1. Cliente REST (para leitura rápida com RLS e Outer Joins)
import { createClient } from "../_shared/deps/supabase.ts";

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
import { originFromRequest, validId } from "../_shared/alert-details.ts";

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
// BUSINESS LOGIC LAYER (WEBHOOK HANDLER)
// ============================================================================

/** Motivos de recusa que avisam a equipe: começo da mensagem do erro e o texto do e-mail. */
const REFUSALS = [
  { error: "Parâmetros de segurança ausentes", kind: "ENDERECO_INCOMPLETO", reason: "Endereço de retorno incompleto" },
  { error: "Janela de validade", kind: "PRAZO_VENCIDO", reason: "Endereço de retorno vencido (vale 5 minutos)" },
  { error: "Assinatura digital inválida", kind: "ASSINATURA_INVALIDA", reason: "Assinatura não confere" },
  { error: "SIMULATION_NOT_FOUND", kind: "SIMULACAO_NAO_ENCONTRADA", reason: "Simulação não encontrada" },
  { error: "Acesso negado", kind: "OUTRO_PARCEIRO", reason: "Simulação de outro parceiro" },
  { error: "O corpo da requisição", kind: "CORPO_INVALIDO", reason: "Retorno em formato inválido" },
] as const;

/**
 * Avisa que um retorno da Fandi foi recusado: no máximo um por hora por motivo, contado para todas as instâncias
 * (`claim_rate_limit_alert`). A simulação da URL vai só como texto: sem a assinatura conferida, pode não ser real.
 * Não lança.
 */
async function alertRefusal(req: Request, params: string[], error: unknown): Promise<void> {
  const refusal = REFUSALS.find((r) => String((error as Error)?.message ?? "").startsWith(r.error));
  if (!refusal) return;
  try {
    const [claim] = await sql`select public.claim_rate_limit_alert(${`fandi-webhook:${refusal.kind}`}) as ok`;
    if (claim?.ok !== true) return;
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey());
    await sendSystemAlert(supabase, {
      alert: "fandi_callback_refused",
      context: `fandi-webhook: ${refusal.kind}`,
      subject: "Alerta Fandi: retorno recusado ⚠️",
      message: `Um retorno da Fandi foi recusado: ${refusal.reason.toLowerCase()}. O resultado que ele trazia não foi gravado.`,
      details: {
        partnerId: MERESOLVE_PARTNER_ID,
        origin: await originFromRequest(req),
        rows: [["Motivo", refusal.reason], ["Simulação informada (não conferida)", validId(params[0])]],
      },
    });
  } catch (err: unknown) {
    logError("fandi-webhook: alerta de recusa", err);
  }
}

/** Trata um aviso da Fandi (`processarWebhookFandi`) e avisa a equipe quando ele é recusado. O erro segue como antes. */
export async function tratarWebhookFandi(req: Request, params: string[]) {
  try {
    return await processarWebhookFandi(req, params);
  } catch (error: unknown) {
    await alertRefusal(req, params, error);
    throw error;
  }
}

/**
 * Trata um aviso da Fandi. `params` vem da URL: simulação, id do registro a gravar, horário e assinatura.
 * Só segue com assinatura válida, de até 5 minutos, e simulação da Fandi. Aviso repetido: responde sucesso e não
 * grava de novo.
 * Com código do banco no retorno, a simulação fica Aprovada; sem ele, Recusada. Banco fora do nosso cadastro não impede
 * a gravação: grava sem o banco e avisa a equipe.
 */
async function processarWebhookFandi(req: Request, params: string[]) {
  // --------------------------------------------------------------------------
  // FASE 1: VALIDAÇÃO DE SEGURANÇA CROSS-ORIGIN E CRIPTOGRÁFICA
  // Evita gasto de processamento e conexões de banco com payloads falsos.
  // --------------------------------------------------------------------------

  const [simulationId, simulationUpdateId, timestampStr, receivedSignature] = params;

  if (!simulationId || !simulationUpdateId || !timestampStr || !receivedSignature) {
    debugLog("Falha estrutural: URL não contém todos os parâmetros de segurança.");
    throw new Error("Parâmetros de segurança ausentes ou mal formatados na URL.");
  }

  const timestamp = parseInt(timestampStr, 10);
  if (isNaN(timestamp) || (Date.now() - timestamp > MAX_AGE_MS)) {
    debugLog(`Violação temporal: Webhook muito antigo. Timestamp: ${timestampStr}`);
    throw new Error("Janela de validade do Webhook expirada.");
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
      throw new Error("Assinatura digital inválida.");
  }

  // Compara bytes em tempo constante para evitar ataque de timing
  const isValid = safeCompare(expectedBytes, receivedBytes);

  if (!isValid) {
      debugLog("Violação de Integridade: HMAC incompatível.");
      throw new Error("Assinatura digital inválida.");
  }

  // ========================================================================
  // FASE 2: VALIDAÇÃO DE ESTADO NO BANCO DE DADOS (OUTER JOIN)
  // ========================================================================

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    getSupabaseSecretKey()
  );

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
  const simulation = simulations[0];

  // 3. Barreira Cross-Tenant
  if (simulation.partner_id !== MERESOLVE_PARTNER_ID) {
    console.error(`[ALERTA CRÍTICO] Simulação ${simulationId} não pertence à MeResolve! ID: ${simulation.partner_id}`);
    throw new Error("Acesso negado. Conflito de propriedade (Cross-Tenant).");
  }

  // 4. Barreira de Idempotência (Em memória)
  const isDuplicate = simulation.simulation_updates?.some(
    (simulationUpdate: { id: string }) => simulationUpdate.id === simulationUpdateId 
  );

  if (isDuplicate) {
    debugLog(`Evento duplicado capturado. Abortando com sucesso silencioso. simulationUpdateId: ${simulationUpdateId}`);
    return { success: true, message: "Evento já registrado", simulation_update_id: simulationUpdateId };
  }

  // --------------------------------------------------------------------------
  // FASE 3: PARSE DO PAYLOAD E LÓGICA DE NEGÓCIO
  // --------------------------------------------------------------------------

  const infra = await captureInfrastructure(req);
  let body: FandiWebhookBody;

  try {
    body = await req.json();
  } catch (e) {
    debugLog("Violação de formato: Payload JSON inválido.");
    throw new Error("O corpo da requisição não é um JSON válido.");
  }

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