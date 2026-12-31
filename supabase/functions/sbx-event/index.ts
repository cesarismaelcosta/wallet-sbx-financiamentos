/**
 * @fileoverview Edge Function: SBX-EVENT (Event Details BFF - Stateless)
 * @path supabase/functions/sbx-event/index.ts
 *
 * ============================================================================
 * [ARQUITETURA & CLEAN ARCHITECTURE - DOCUMENTAÇÃO DE NEGÓCIO]
 * ============================================================================
 * BFF (Backend for Frontend) especializado em prover os metadados contextuais 
 * de um Evento/Leilão (semáforo, pipeline, contatos, modalidades).
 * 
 * DIRETRIZES DE ENGENHARIA E PRODUTO APLICADAS:
 * 
 * 1. DESACOPLAMENTO E PERFORMANCE:
 *    Esta função atua como um enriquecedor de dados. Ao remover a lógica de 
 *    eventos do `sbx-offer`, reduzimos a latência das listagens e centralizamos 
 *    a responsabilidade de dados "pesados" (pipeline, contatos) aqui.
 * 
 * 2. SEGURANÇA E AMBIENTE (SEALED-ENVIRONMENT):
 *    A função é imune a adulterações de URL via Query String, pois o ambiente 
 *    (`production` | `staging`) é lido estritamente do token JWT assinado.
 * 
 * 2.1. ENTRADA E ERROS:
 *    `event_id` só com números (1 a 12 dígitos); fora disso, 400 sem chamar a Superbid
 *    (o valor entra no filtro da consulta deles). Chamada à Superbid com limite de 8 s
 *    (504 `UPSTREAM_TIMEOUT`). O cliente recebe só o código e uma mensagem fixa;
 *    o detalhe do erro vai para o log (`logError`).
 * 
 * 3. NORMALIZAÇÃO DE CONTRATO (SNAKE_CASE):
 *    Transforma o payload heterogêneo da Superbid em um contrato previsível, 
 *    facilmente consumível pelo front-end, garantindo que campos como 
 *    `semaphore_status` e `internal_parameters` sempre sigam o mesmo formato.
 * 
 * @author César Ismael Pereira da Costa
 * @version 1.0.0 (Stateless & Environment Sealed)
 *
 * Histórico:
 * - 31/12/2026: a falha da sbX é gravada em simulation_events (`_shared/lookup-failures.ts`). A resposta não muda (v216).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 */

import { serve } from "../_shared/deps/http.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { sql } from "../_shared/db.ts";
import { recordLookupFailure } from "../_shared/lookup-failures.ts";

/** Estágio do pipeline do evento na API da Superbid. */
type UpstreamStage = {
  eventId?: number | string | null;
  eventDesc?: string;
  beginDate?: string;
  endDate?: string;
  statusId?: number | null;
  isActive?: boolean;
  isAfterMarket?: boolean;
  initialBidValue?: number | null;
  formattedInitialBidValue?: string | null;
};

/** `event_id` aceito: só números (vai no filtro da consulta da Superbid). */
const EVENT_ID_RE = /^\d{1,12}$/;

/** Tempo máximo de espera pela Superbid. */
const UPSTREAM_TIMEOUT_MS = 8000;

/** Status HTTP e mensagem devolvidos ao cliente por código de erro (o detalhe fica só no log). */
const CLIENT_ERRORS: Record<string, { status: number; message: string }> = {
  MISSING_EVENT_ID: { status: 400, message: "O parâmetro 'event_id' é obrigatório." },
  INVALID_EVENT_ID: { status: 400, message: "O parâmetro 'event_id' é inválido." },
  EVENT_NOT_FOUND: { status: 404, message: "Evento não encontrado." },
  UPSTREAM_TIMEOUT: { status: 504, message: "Erro interno no processamento do evento." },
};
const DEFAULT_CLIENT_ERROR = { status: 500, message: "Erro interno no processamento do evento." };

const EVENT_BASE_URLS = {
  production: "https://event-query.superbid.net",
  staging: "https://event-query.stage.superbid.net"
};

serve(withSecurity('sbx-event', async (req: Request, ctx?: RequestContext) => {

  debugLog(`[sbx-event] 🚀 Iniciando requisição.`);

  // =========================================================================
  // FASE 1: GATEKEEPER DE BORDA
  // [v2.0.0]: sessão já validada centralmente pelo wrapper (registry.ts:
  // authMode.type === 'session', enforcement: 'wrapper') — `ctx.auth` chega
  // pronto aqui. SESSION_EXPIRED/UNAUTHORIZED (com handoff token) são
  // tratados em `_shared/session-guard.ts`; o handler nem chega a rodar se
  // a sessão for inválida.
  // =========================================================================
  const auth = ctx?.auth;

  // =========================================================================
  // FASE 2: LÓGICA DE NEGÓCIO E PROXY UPSTREAM
  // =========================================================================
  try {
    const reqUrl = new URL(req.url);
    const eventId = reqUrl.searchParams.get("event_id");

    if (!eventId) {
      throw Object.assign(new Error("O parâmetro 'event_id' é obrigatório."), { errorCode: "MISSING_EVENT_ID" });
    }

    if (!EVENT_ID_RE.test(eventId)) {
      throw Object.assign(new Error("event_id fora do formato numérico."), { errorCode: "INVALID_EVENT_ID" });
    }

    const env = auth?.environment || "staging";
    const eventBaseUrl = EVENT_BASE_URLS[env] || EVENT_BASE_URLS.staging;

    // Proxy para o Upstream da Superbid
    const upstreamUrl = `${eventBaseUrl}/events/v2/?portalId=[2,15]&locale=pt_BR&timeZoneId=America/Sao_Paulo&filter=id:${eventId}&pageSize=1`;
    
    debugLog(`[sbx-event] Buscando evento ID: ${eventId} [${env}]`);

    let response: Response;
    try {
      response = await fetch(upstreamUrl, {
        method: "GET",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/json",
          "Origin": "https://www.superbid.net",
          "Referer": "https://www.superbid.net/"
        },
      });
    } catch (fetchErr: unknown) {
      const name = (fetchErr as Error | null)?.name;
      const errorCode = name === "TimeoutError" || name === "AbortError" ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR";
      throw Object.assign(new Error(`Falha ao chamar a Superbid: ${(fetchErr as Error | null)?.message || name}`), { errorCode, cause: fetchErr });
    }

    if (!response.ok) {
      throw Object.assign(new Error(`Falha Upstream API: Status ${response.status}`), { errorCode: "UPSTREAM_ERROR", status: response.status });
    }
    
    const data = await response.json();
    const rawEvento = data.events?.[0];

    if (!rawEvento) {
      throw Object.assign(new Error(`Evento não encontrado (ID: ${eventId}).`), { errorCode: "EVENT_NOT_FOUND" });
    }
    
    debugLog(`[sbx-event] ✨ Evento ${eventId} recuperado com sucesso.`);

    // =========================================================================
    // FASE 3: NORMALIZAÇÃO DE DADOS (Snake Case & Defensividade)
    // =========================================================================
    return {
      status: 200,
      data: {
        success: true,
        event: {
          event_id: String(rawEvento.id || ""),
          event_description: rawEvento.fullDescription || rawEvento.desc || "",
          // Início do evento só do pipeline; sem pipeline fica vazio (firstOfferCloseDate é data de ENCERRAMENTO do 1º lote, não de início)
          event_start_date: rawEvento.eventPipeline?.stages?.[0]?.beginDate || "",
          event_end_date: rawEvento.endDate || "",
          modality_id: rawEvento.modalityId ?? null,
          modality_desc: rawEvento.modalityDesc || "",
          status_id: rawEvento.statusId ?? null,
          event_short_description: rawEvento.desc || "",
          event_full_description: rawEvento.fullDescription || "",
          event_image_url: rawEvento.imageURL || "",

          // Semáforo dinâmico (null se ausente, garantindo integridade no Front)
          semaphore_status: rawEvento.semaphoreStatus ? {
            coming_soon: rawEvento.semaphoreStatus.comingSoon ?? false,
            allotment: rawEvento.semaphoreStatus.allotment ?? false,
            in_progress: rawEvento.semaphoreStatus.inProgress ?? false,
            finished: rawEvento.semaphoreStatus.finished ?? false,
            live: rawEvento.semaphoreStatus.live ?? false
          } : null,

          // Pipeline e estágios (mapeados para evitar poluição de case no Front)
          pipeline: rawEvento.eventPipeline ? {
            id: rawEvento.eventPipeline.id ?? null,
            description: rawEvento.eventPipeline.description || "",
            current_stage: rawEvento.eventPipeline.currentStage ?? null,
            stages: rawEvento.eventPipeline.stages?.map((stage: UpstreamStage) => ({
              event_id: stage.eventId ?? null,
              event_desc: stage.eventDesc || "",
              begin_date: stage.beginDate || "",
              end_date: stage.endDate || "",
              status_id: stage.statusId ?? null,
              is_active: stage.isActive ?? false,
              is_after_market: stage.isAfterMarket ?? false,
              initial_bid_value: stage.initialBidValue ?? null,
              formatted_initial_bid_value: stage.formattedInitialBidValue || null
            })) || []
          } : null,

          // Contatos e parâmetros (Normalizados)
          internal_parameters: {
            should_display_contact: rawEvento.internalParameters?.shouldDisplayContact ?? false,
            contact_phone_number: rawEvento.internalParameters?.contactPhoneNumber || null,
            contact_whatsapp_number: rawEvento.internalParameters?.contactWhatsappNumber || null,
            contact_email_address: rawEvento.internalParameters?.contactEmailAddress || null,
            lot_auction_type_id: rawEvento.internalParameters?.lotAuctionTypeId ?? null,
            has_question_room: rawEvento.internalParameters?.hasQuestionRoom ?? false,
            is_shopping: rawEvento.internalParameters?.isShopping ?? false,
            has_advisor_intermediation: rawEvento.internalParameters?.hasAdvisorIntermediation ?? false,
          }
        }
      }
    };

  } catch (caught: unknown) {
    const err = caught as Error & { errorCode?: string };
    const code = err.errorCode || "UNKNOWN_ERROR";
    // Detalhe só no log (sem dados pessoais); o cliente recebe código + mensagem fixa.
    logError("sbx-event", err, { code });
    if (code === "UPSTREAM_TIMEOUT" || code === "UPSTREAM_ERROR") {
      recordLookupFailure(sql, req, {
        origin: "sbx", event: "event_lookup", step: "event_page", error: err, userId: auth?.user_id, raw: { event_id: new URL(req.url).searchParams.get("event_id") },
      });
    }
    const clientError = CLIENT_ERRORS[code] || DEFAULT_CLIENT_ERROR;

    return {
      status: clientError.status,
      data: {
        success: false,
        code,
        message: clientError.message
      }
    };
  }
}));