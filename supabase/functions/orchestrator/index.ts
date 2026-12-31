/**
 * @fileoverview ORQUESTRADOR CENTRAL (Gateway de Roteamento Bilateral & Fast Path)
 * @path supabase/functions/orchestrator/index.ts
 * @version 3.1.4 (OFFER_NOT_AVAILABLE com a mensagem de oferta indisponível)
 *
 * ============================================================================
 * PRINCÍPIOS DE ARQUITETURA E ROTEAMENTO
 * ============================================================================
 *
 * 1. {Autoridade de Estado e Identidade}: 
 *    O Orquestrador é a única Fonte da Verdade. Nenhum ID é "adivinhado" ou 
 *    deduzido no banco. O Orquestrador avalia o payload, resolve os IDs 
 *    (visit_id e visit_update_id) e decide a regra de negócio (isNewVisit / 
 *    isNewUpdate) antes de acionar a camada de persistência.
 *
 * 2. {Autocura Sem I/O (Sessão Fantasma)}: 
 *    Usa o cache de hidratação (`ctx.visitExists`) para identificar visitantes 
 *    tentando acessar a jornada com um ID antigo (já apagado do banco). Em ações
 *    de topo de funil, a jornada é reiniciada silenciosamente. Em conversão, bloqueia.
 * 
 * 3. {A Ação Dita a Regra}: 
 *    Ações de navegação (VISIT, CONSULT, CONTACT) geram NOVOS logs temporais (INSERT).
 *    Ações de conversão (SIMULATE, REDIRECT) EVOLUEM o log existente (UPDATE).
 *
 * 4. {Handoff Token / S2S Bypass}: 
 *    Uso de tokens JWT criptografados para preservação de contexto em redirects 
 *    de login (SESSION_EXPIRED) e chancelas para contornar bloqueios de PII 
 *    em comunicações Server-to-Server seguras.
 *
 * 5. {Aba nova já logada}:
 *    Só no login por cookie: VISIT ou CONSULT sem visita da pessoa (aba nova, ou visita aberta antes de entrar) abre uma
 *    visita nova com o cadastro da última visita dela (`_shared/own-entity.ts`). Sem cadastro, segue o erro de sempre (login).
 *
 * Histórico:
 * - 31/12/2026: `own-entity.ts` agora fica em `_shared/` (v221). Nada muda no funcionamento.
 * - 31/12/2026: a falha da sbX ao devolver a oferta é gravada em simulation_events (`_shared/lookup-failures.ts`). A resposta não
 *   muda (v216).
 * - 30/12/2026: aba nova já logada no login por cookie (item 5, v211).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 28/12/2026: erro técnico responde como indisponibilidade, com o original só no log; erro já tratado mantém o código;
 *   mensagens ao cliente com acento.
 * - 25/12/2026: volta de comentário antigo que tinha saído, com a regra atual (v112). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { serve } from "../_shared/deps/http.ts";
import { createClient } from "../_shared/deps/supabase.ts";
import { captureInfrastructure } from "../_shared/infrastructure.ts";
import { HOME_ROUTES } from "../_shared/app-routes.ts";
import { sql } from "../_shared/db.ts";
import { recordLookupFailure } from "../_shared/lookup-failures.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { validateOfferAccess } from "../_shared/gateKeeper.ts";
import { hydrateVisitContext, pickThin, type HydratedContext, type HydrationMode } from "../_shared/hydrate-data.ts";
import { isPrivateEventBlocked, resolveOrchestratorConfigs } from "../_shared/orchestrator-configs.ts";
import { persistVisitData, syncHydratedOffer } from "./persist-data.ts";
import { findOwnEntity } from "../_shared/own-entity.ts";
import { UNAVAILABLE_MESSAGE } from "../_shared/customer-error.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { getSafeRedirectUrl } from "../_shared/security.ts";

// ✨ [INJEÇÃO ZERO-TRUST]: Ferramentas do Cartório Criptográfico S2S
import { verifyS2SEntity, type S2SEntity } from "../_shared/s2s.ts";

import type { OrchestratorPayload, ThinPayload } from "../_shared/types.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

/**
 * ============================================================================
 * HELPERS LOCAIS
 * ============================================================================
 */

const ACTIONS = ["VISIT", "CONSULT", "REDIRECT", "SIMULATE", "CONTACT"] as const;
type Action = (typeof ACTIONS)[number];

const NAVIGATION_ACTIONS: Action[] = ["VISIT", "CONTACT"];

const normalizeRoute = (raw?: string | null) => {
  if (!raw) return "";
  try {
    return new URL(raw, "http://local").pathname.replace(/\/+$/, "") || "/";
  } catch {
    return (raw.split("?")[0] || "").replace(/\/+$/, "") || "/";
  }
};

/**
 * Valida a consistência de navegação inicial.
 * Apenas instâncias Server-to-Server (S2S) podem passar parâmetros complexos 
 * sem uma visita âncora estabelecida.
 */
function validateThinPayload(payload: ThinPayload, isS2S: boolean = false): { action: Action } {
  const errors: string[] = [];
  const action = String(payload.action || "").toUpperCase() as Action;

  if (!ACTIONS.includes(action)) {
    errors.push(`action invalida ou ausente. Esperado um de: ${ACTIONS.join(", ")}.`);
  }

  if (!payload.interaction_context?.utm_source) errors.push("interaction_context.utm_source ausente.");
  if (!payload.interaction_context?.origin_url) errors.push("interaction_context.origin_url ausente.");
  if (!payload.origin_url) errors.push("origin_url ausente na raiz do payload. Obrigatorio para roteamento.");

  if (NAVIGATION_ACTIONS.includes(action) && !payload.target_url) {
    errors.push(`target_url ausente. Obrigatoria para acoes do tipo ${action}.`);
  }

  // ✨ Bypass S2S: Servidores confiáveis podem iniciar consultas com oferta do zero
  if (payload.offer_id && !payload.visit_id && !NAVIGATION_ACTIONS.includes(action) && !isS2S) {
    errors.push("visit_id ausente para uma acao com contexto de oferta.");
  }

  if (errors.length > 0) throw new Error(`[sbX Validation Error]: ${errors.join(" | ")}`);
  return { action };
}

/** Erro com código e rota de retorno para a UI. */
type UiError = Error & { errorCode?: string; fallback_url?: string };

function toUiError(err: unknown, fallbacks: { origin: string; auth: string }, method: string): UiError {
  let message = "Ocorreu um erro ao processar sua requisição.";
  let code = "UNKNOWN_ERROR";
  
  // O padrão é ejetar pro "/" no GET (evita loop) e manter na origem no POST
  let fallback_url = method === "GET" ? "/" : fallbacks.origin;

  // Já tratado antes (ex.: a validação da oferta no POST): mantém o código e a mensagem
  if ((err as UiError | null | undefined)?.errorCode) return err as UiError;

  const raw = String((err as Error | null | undefined)?.message || "");

  // OFFER_NOT_AVAILABLE (lote vendido ou fora da API, `gateKeeper`/hidratação): mesma mensagem
  if (raw.includes("OFFER_NOT_FOUND") || raw.includes("OFFER_NOT_AVAILABLE")) {
    message = "Esta oferta não está mais disponível ou não foi encontrada.";
    code = raw.includes("OFFER_NOT_AVAILABLE") ? "OFFER_NOT_AVAILABLE" : "OFFER_NOT_FOUND";
    // Usa o fallback padrão definido acima (GET = "/", POST = origin)
    
  } else if (raw.includes("INVALID_RELATIONSHIP")) {
    message = "Você não tem permissão para acessar esta oferta ou visita.";
    code = "INVALID_RELATIONSHIP";
    // Usa o fallback padrão definido acima (GET = "/", POST = origin)
    
  } else if (raw.includes("SESSION_EXPIRED")) {
    message = "Sua sessão expirou. Por favor, faça login novamente.";
    code = "SESSION_EXPIRED";
    // SOBRESCREVE a regra de ouro: Sempre joga pro Login, independente se for GET ou POST
    fallback_url = fallbacks.auth; 
    
  } else if (raw.includes("PROFILE_UNAVAILABLE")) {
    message = "Perfil não identificado ou sessão anônima em rota protegida.";
    code = "PROFILE_UNAVAILABLE";
    // SOBRESCREVE a regra de ouro: Sempre joga pro Login
    fallback_url = fallbacks.auth;
    
  } else if (raw.includes("UPSTREAM_CONNECTION_ERROR")) {
    message = "Estamos com instabilidade no serviço de ofertas. Tente novamente em instantes.";
    code = "UPSTREAM_CONNECTION_ERROR";
    // Usa o fallback padrão
    
  } else if (raw.includes("FORBIDDEN") || raw.includes("INVALID_PAYLOAD")) {
    message = "Inconsistência nos dados de segurança (Bloqueio).";
    code = "FORBIDDEN";
    // Usa o fallback padrão (ejetando pra raiz no GET por segurança)
    
  } else if (raw.includes("Visita nao encontrada")) {
    message = "Visita não encontrada ou expirada.";
    code = "VISIT_NOT_FOUND";

  } else {
    // Erro técnico (banco, configuração): o texto original fica só no log
    message = UNAVAILABLE_MESSAGE;
    logError("orchestrator", err);
  }

  const uiError: UiError = new Error(message);
  uiError.errorCode = code;
  uiError.fallback_url = fallback_url;
  return uiError;
}

/** Visita, oferta e produto pedidos numa chamada. */
type AskedOffer = { visitId?: string | null; visitUpdateId?: string | null; offerId?: string | null; productId?: number | string | null };

/** A jornada parou porque a sbX não devolveu a oferta: registra a falha. Outros erros não são de consulta. */
function recordOfferFailure(req: Request, error: Error | undefined, userId: string | null | undefined, asked: AskedOffer): void {
  if (!error?.message?.includes("UPSTREAM_CONNECTION_ERROR")) return;
  const { offerId, ...visit } = asked;
  recordLookupFailure(sql, req, { origin: "sbx", event: "offer_lookup", step: "page_open", error, userId, ...visit, raw: { offer_id: offerId ?? null } });
}

/** Runtime do Supabase Edge (waitUntil para tarefas em segundo plano). */
type EdgeRuntimeLike = { waitUntil?: (p: Promise<unknown>) => void };

// ✨ FIX: Prevenção de Injeção em Logs - Chaves criptográficas NUNCA podem ser 
// persistidas no banco na coluna raw_payload.
const SECRET_KEYS = new Set([
  "auth_token",
  "session_token",
  "access_token",
  "refresh_token",
  "password",
  "s2s_signed_entity",
  "handoff_token",
]);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * @function sanitizePayload
 * @description Purifica recursivamente o payload de entrada transformando
 * quaisquer valores undefined em null, prevenindo falhas críticas de tipo
 * no driver postgres.js do ambiente Deno.
 * Também tira os segredos (SECRET_KEYS: tokens e senha) e as chaves que mexem no protótipo (FORBIDDEN_KEYS).
 */
const sanitizePayload = <T,>(obj: T): T => {
  if (obj === null || obj === undefined) return null as T;
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(sanitizePayload) as T;

  const source = obj as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (SECRET_KEYS.has(key.toLowerCase())) continue;
    // Chaves que mexem no protótipo do objeto (JSON.parse aceita "__proto__" como chave comum,
    // mas a atribuição abaixo trocaria a base do objeto): descartadas.
    if (FORBIDDEN_KEYS.has(key)) continue;
    const val = source[key];
    sanitized[key] = val === undefined ? null : sanitizePayload(val);
  }
  return sanitized as T;
};

/**
 * ============================================================================
 * HANDLER PRINCIPAL (E/S BILATERAL)
 * ============================================================================
 */
serve(
  withSecurity("orchestrator", async (req: Request, secCtx?: RequestContext) => {
    const globalFallbackUrl = getSafeRedirectUrl(req.headers.get("x-original-url") || "/");

    try {
      const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), {
        auth: { persistSession: false },
      });

      const originPath = getSafeRedirectUrl(req.headers.get("x-original-url") || "/");
      const authPath = getSafeRedirectUrl(req.headers.get("x-auth-fallback-url") || "/");
      const fallbacks = { origin: originPath, auth: authPath };

      // [v2.0.0]: sessão já validada centralmente pelo wrapper (registry.ts:
      // authMode.type === 'session', enforcement: 'wrapper') via
      // `_shared/session-guard.ts` — `secCtx.auth` chega pronto aqui.
      // SESSION_EXPIRED/UNAUTHORIZED (com handoff token) são tratados lá; o
      // handler nem chega a rodar se a sessão for inválida. A checagem
      // manual (`validateRequest` + montagem de handoff token na mão) que
      // existia aqui foi removida — incluindo a extração de visit_id/
      // visit_update_id da query da própria API no caminho GET, que hoje é
      // feita de forma genérica em `session-guard.ts` (extensão v2.0.1,
      // adicionada especificamente pra cobrir esse caso do orchestrator).
      //
      // [NOTA]: o parâmetro do wrapper foi nomeado `secCtx` (não `ctx`) de
      // propósito — este arquivo já usa `ctx` como nome local pro contexto
      // hidratado da visita (`hydrateVisitContext`, mais abaixo).
      const auth = secCtx?.auth;

      // Formatos antigos do contexto de auth (userId / sub / payload.sub)
      const legacyAuth = auth as (typeof auth & { userId?: string; sub?: string; payload?: { sub?: string } }) | undefined;
      const sessionUserId = auth?.user_id || legacyAuth?.userId || legacyAuth?.sub || legacyAuth?.payload?.sub || null;

      // =====================================================================
      // PIPELINE DE LEITURA (GET): Hidratação do Front-End
      // =====================================================================
      if (req.method === "GET") {
        try {
          const url = new URL(req.url);
          const visitId = url.searchParams.get("visit_id");
          const visitUpdateId = url.searchParams.get("visit_update_id");
          const simulationId = url.searchParams.get("simulation_id");

          if (!visitId) throw new Error("O parametro 'visit_id' e obrigatorio.");
          if (!visitUpdateId) throw new Error("O parametro 'visit_update_id' e obrigatorio.");

          const currentRoute = normalizeRoute(originPath);
          const isHomeRoute = currentRoute === "" || HOME_ROUTES.includes(currentRoute);

          // 1. Hidratação única (traz entidade, oferta, product_id e dados da visita)
          const ctx = await hydrateVisitContext({
            sql,
            visitId,
            visitUpdateId,
            userId: sessionUserId,
            environment: auth!.environment as "staging" | "production",
            mode: isHomeRoute ? "light" : "full",
          });

          if (!ctx.visitExists) throw new Error("Visita nao encontrada ou expirada no banco de dados.");

          // ✨ [ZERO-TRUST OLAP SYNC]: Delega a sincronização de mutações no Upstream (Superbid)
          // para a camada de persistência de forma assíncrona para não onerar o TTI do Front-End.
          if (!isHomeRoute && ctx.trustedOffer && visitId && visitUpdateId) {
            const syncPromise = syncHydratedOffer(
              sql, 
              visitId, 
              visitUpdateId, 
              ctx.trustedOffer,
              ctx.trustedEvent,
              ctx.trustedManager,
              ctx.trustedSeller
            );
            
            // Delega a atualização da oferta para o Runtime do Deno (Fire and Forget seguro): a tela não espera
            const rt = (globalThis as typeof globalThis & { EdgeRuntime?: EdgeRuntimeLike }).EdgeRuntime;
            if (rt && typeof rt.waitUntil === "function") {
              rt.waitUntil(syncPromise);
            } else {
              await syncPromise;
            }
          }

          if (!isHomeRoute && ctx.trustedOffer) {
            debugLog("[GET] Validando integridade da jornada Upstream (Oferta)...");
            validateOfferAccess({
              trustedEntity: ctx.trustedEntity,
              trustedOffer: ctx.trustedOffer,
              sessionUserId: sessionUserId,
            });
          }

          // 2. Resolução de configs usando o product_id retornado na hidratação
          const config = await resolveOrchestratorConfigs({
            supabase,
            eventId: ctx.trustedEvent?.event_id ?? null,
            sellerId: ctx.trustedSeller?.seller_id ?? null,
            productId: ctx.productId ?? undefined,
            subcategoryId: ctx.trustedOffer?.subcategory_id ?? null,
            categoryId: ctx.trustedOffer?.category_id ?? null,
            entityType: ctx.trustedEntity?.entity_type,
          });

          if (!config.orchestrator_config_id && !isHomeRoute) {
            throw new Error(
              "[resolveOrchestratorConfig]: Configuracoes nao localizadas para o perfil e contexto informados.",
            );
          }

          // Lote de evento privado em rota que não aceita (rules.allow_private_events = false)
          if (!isHomeRoute && isPrivateEventBlocked(config.rules, ctx.trustedEvent?.is_private_event)) {
            throw new Error("OFFER_NOT_AVAILABLE");
          }

          const offerValue = ctx.trustedOffer?.offer_value ? parseFloat(String(ctx.trustedOffer.offer_value)) : null;
          const minDown = config.rules?.min_down_payment_percentage ?? null;

          // 3. Montagem rápida do payload, aproveitando inteiramente o contexto cacheado
          const hydratedPayload = {
            visit_id: visitId,
            visit_update_id: visitUpdateId,
            simulation_id: simulationId || null,
            product_id: ctx.productId ?? null,
            partner_id: config.partner_id ?? null,
            origin_url: ctx.originUrl || "",
            target_url: ctx.targetUrl || "",
            interaction_context: {
              utm_source: ctx.utmSource || "",
              utm_medium: ctx.utmMedium || "",
              utm_campaign: ctx.utmCampaign || "",
              origin_url: ctx.originUrl || "",
            },
            entity: ctx.trustedEntity
              ? {
                  ...ctx.trustedEntity.entity_details,
                  entity_id: ctx.trustedEntity.entity_id,
                  entity_type: ctx.trustedEntity.entity_type,
                  name: ctx.trustedEntity.name,
                  document: ctx.trustedEntity.document,
                  phone: ctx.trustedEntity.phone,
                  email: ctx.trustedEntity.email,
                  birth_date: ctx.trustedEntity.birth_date,
                  gender: ctx.trustedEntity.gender,
                }
              : {},
            manager: isHomeRoute ? {} : ctx.trustedManager || {},
            seller: isHomeRoute ? {} : ctx.trustedSeller || {},
            event: isHomeRoute ? {} : ctx.trustedEvent || {},
            offer: isHomeRoute ? {} : ctx.trustedOffer || {},
            rules: config.rules ?? null,
            consent_configs: config.consent_configs ?? null,
            page_configs: config.page_configs ?? null,
            page_faqs: config.page_faqs ?? null,
            is_integrated: config.is_integrated ?? null,
            integration_method: config.integration_method ?? null,
            integration_details: config.integration_details ?? null,
            hydration_source: ctx.source ?? null,
            config_matched_by: config.matched_by ?? null,
            orchestrator_config_id: config.orchestrator_config_id ?? null,
            simulation_details: isHomeRoute
              ? null
              : {
                  requested_value: offerValue,
                  installments: null,
                  down_payment_percentage: minDown,
                  down_payment_amount: offerValue && minDown ? offerValue * (minDown / 100) : null,
                },
          };

          debugLog("Payload construído: ", hydratedPayload);
          return { status: 200, data: hydratedPayload };
        } catch (caught: unknown) {
          const error = caught as UiError;
          const query = new URL(req.url).searchParams;
          recordOfferFailure(req, error, sessionUserId, { visitId: query.get("visit_id"), visitUpdateId: query.get("visit_update_id") });
          const uiError = toUiError(error, fallbacks, req.method);
          debugLog(`[Orquestrador GET Error]: ${error?.message} -> ${uiError.errorCode}`);

          return {
            status: 400,
            data: {
              success: false,
              code: error.errorCode || uiError.errorCode,
              message: uiError.message,
              fallback_url: error.fallback_url || uiError.fallback_url || "/",
            },
          };
        }
      }

      // =====================================================================
      // PIPELINE DE ESCRITA (POST): Orquestracao do Clique
      // =====================================================================
      if (req.method === "POST") {
        const asked: AskedOffer = {}; // o que foi pedido, para o registro da falha
        try {
          debugLog("[POST STEP 1] Iniciando parsing do body...");
          // [v2.0.0]: corpo já lido uma vez pelo wrapper (necessário pra montar o
          // handoff token em caso de sessão expirada) e repassado em
          // `secCtx.rawBody` — não podemos ler `req.text()` de novo aqui
          // (stream já consumido).
          const rawPayload = JSON.parse(secCtx?.rawBody || "{}");
          
          // 🔒 ZERO-TRUST: 1º allowlist (descarta chaves fora do contrato),
          // 2º normalização (undefined -> null) e remoção de segredos.
          const thin = sanitizePayload(pickThin(rawPayload)) as ThinPayload;

          thin.interaction_context = thin.interaction_context || {};

          // ✨ INJEÇÃO: Passa a flag indicando se é uma requisição S2S confiável
          const isS2S = Boolean(rawPayload.s2s_signed_entity);
          const { action } = validateThinPayload(thin, isS2S);

          thin.action = action;

          const infraPromise = captureInfrastructure(req); // roda em paralelo com hydrateVisitContext e o resto do pipeline abaixo

          let targetVisitId = thin.visit_id || null;
          const targetOfferId = thin.offer_id || null;
          Object.assign(asked, { visitId: thin.visit_id, visitUpdateId: thin.visit_update_id, offerId: thin.offer_id, productId: thin.product_id });

          // ✨ [S2S TRUST]: Validação de Entidade Assinada pelo sbx-auth
          let validatedS2SEntity: S2SEntity | null = null;
          if (rawPayload.s2s_signed_entity) {
            try {
              validatedS2SEntity = await verifyS2SEntity(rawPayload.s2s_signed_entity);
              debugLog("[Orquestrador POST] Assinatura S2S validada. Bypass de PII habilitado.");
            } catch (e) {
              debugLog("[Orquestrador POST] Assinatura S2S invalida. Descartando entidade externa.");
            }
          }

          // A LOGICA ORIGINAL RESTAURADA: Se tem Entidade S2S assinada, o ID do auth é ignorado. 
          // Caso contrário, DEVE repassar o sessionUserId que foi pego lá no começo do script!
          const userIdForHydrate = validatedS2SEntity ? null : sessionUserId;

          debugLog("[POST STEP 2] Chamando hydrateVisitContext...");
          const hydration = {
            sql,
            offerId: targetOfferId,
            environment: auth!.environment as "staging" | "production",
            mode: (NAVIGATION_ACTIONS.includes(action) && !targetOfferId ? "light" : "full") as HydrationMode,
          };
          let ctx: HydratedContext;
          try {
            ctx = await hydrateVisitContext({
              ...hydration,
              ...(targetVisitId && { visitId: targetVisitId }),
              ...(thin.visit_update_id && { visitUpdateId: thin.visit_update_id }),
              userId: userIdForHydrate, // Aqui estava o erro! Restaurado o seu ID.
              trustedS2SEntity: validatedS2SEntity,
            });
          } catch (err) {
            // Aba nova já logada (item 5 do topo): só login por cookie, só em VISIT e CONSULT e só sem visita da pessoa
            const canStartOver =
              auth?.source === "cookie" &&
              (action === "VISIT" || action === "CONSULT") &&
              (err as Error | null | undefined)?.message === "PROFILE_UNAVAILABLE";
            const ownEntity = canStartOver ? await findOwnEntity(sql, auth) : null;
            if (!ownEntity) throw err;
            // Visita nova, com dono: a de antes de entrar não é da pessoa e fica como está
            targetVisitId = null;
            validatedS2SEntity = ownEntity;
            ctx = await hydrateVisitContext({ ...hydration, userId: null, trustedS2SEntity: ownEntity });
          }
          debugLog("[POST STEP 2] Hydration concluída com sucesso.");

          if (ctx.trustedOffer) {
            try {
              debugLog(`[POST STEP 3] Validando ownership da oferta...`);
              validateOfferAccess({
                trustedEntity: ctx.trustedEntity,
                trustedOffer: ctx.trustedOffer,
                sessionUserId: sessionUserId,
              });
              debugLog("[POST STEP 3] Ownership validado.");
            } catch (err: unknown) {
              debugLog("[Gatekeeper POST] Falha na validacao:", (err as Error | null | undefined)?.message);
              throw toUiError(err, fallbacks, req.method);
            }
          }

          const payload: OrchestratorPayload = {
            ...thin,
            action,
            visit_id: targetVisitId,
            entity: ctx.trustedEntity
              ? {
                  ...ctx.trustedEntity.entity_details,
                  entity_id: ctx.trustedEntity.entity_id,
                  entity_type: ctx.trustedEntity.entity_type,
                  name: ctx.trustedEntity.name,
                  document: ctx.trustedEntity.document,
                  phone: ctx.trustedEntity.phone,
                  email: ctx.trustedEntity.email,
                  birth_date: ctx.trustedEntity.birth_date,
                  gender: ctx.trustedEntity.gender,
                }
              : {},
            manager: ctx.trustedManager || {},
            seller: ctx.trustedSeller || {},
            event: ctx.trustedEvent || {},
            offer: ctx.trustedOffer || {},
            product_id: thin.product_id ?? null,
            raw_client_payload: thin,
            hydration_source: ctx.source ?? null,
          } as unknown as OrchestratorPayload; // thin do cliente + snapshots hidratados (interaction_context vem do thin)

          const categoryId = ctx.trustedOffer?.category_id ?? null;
          const subcategoryId = ctx.trustedOffer?.subcategory_id ?? null;

          let orchestratorConfigId: number | null = null;

          // Valida e SANEIA a URL de destino (Fast Path usa target_url simples, conversão usa Orquestrador)
          if (NAVIGATION_ACTIONS.includes(action)) {
            if (!payload.target_url) {
              throw new Error(`Para acoes de '${action}', a target_url e obrigatoria no payload.`);
            }
            // 🛡️ [SEGURANÇA]: Bloqueia Open Redirect (CWE-601) — um target_url absoluto
            // fora da allowlist corporativa (_shared/allowed-domains.ts) é reduzido a
            // path relativo aqui, na origem, antes de virar finalUrl/orchestratorData.url.
            payload.target_url = getSafeRedirectUrl(payload.target_url);
          } else {
            // SIMULATE, CONSULT e REDIRECT necessitam resolver configurações complexas
            debugLog("[POST STEP 4] Resolvendo orchestrator configs...");
            const resolved = await resolveOrchestratorConfigs({
              supabase,
              eventId: ctx.trustedEvent?.event_id ?? null,
              sellerId: ctx.trustedSeller?.seller_id ?? null,
              productId: payload.product_id ?? undefined,
              subcategoryId: subcategoryId ?? null,
              categoryId: categoryId ?? null,
              entityType: ctx.trustedEntity?.entity_type,
            });

            if (!resolved.page_url) {
              throw new Error("Nenhuma configuracao de destino ativa encontrada para esta acao.");
            }

            // Lote de evento privado em rota que não aceita (rules.allow_private_events = false)
            if (isPrivateEventBlocked(resolved.rules, ctx.trustedEvent?.is_private_event)) {
              throw new Error("OFFER_NOT_AVAILABLE");
            }

            // Injeta configurações de compliance e roteamento profundo do parceiro
            payload.target_url = resolved.page_url;
            payload.is_integrated = resolved.is_integrated;
            payload.integration_method = resolved.integration_method;
            payload.integration_details = resolved.integration_details;
            if (resolved.partner_id !== null) payload.partner_id = resolved.partner_id;

            payload.rules = resolved.rules;
            payload.consent_configs = resolved.consent_configs;
            payload.page_configs = resolved.page_configs;
            payload.page_faqs = resolved.page_faqs;
            payload.config_matched_by = resolved.matched_by ?? null;

            orchestratorConfigId = resolved.orchestrator_config_id ?? null;
            payload.orchestrator_config_id = orchestratorConfigId;
            debugLog("[POST STEP 4] Configs resolvidas ID para conversão:", orchestratorConfigId);
          }

          // =====================================================================
          // [POST STEP 5] RESOLUÇÃO ESTRITA DE IDs E AÇÃO (CONTRATO)
          // =====================================================================
          const targetAction = payload.action;
          let finalVisitId = payload.visit_id || null;
          let isNewVisit = false;

          // 🛡️ AUTOCURA: Proteção contra Sessão Fantasma
          // Se o Front enviar um ID de visita que não existe mais no banco (Sessão Expirada):
          if (finalVisitId && ctx.visitExists === false) {
            if (targetAction === 'VISIT' || targetAction === 'CONSULT') {
              debugLog(`[Orquestrador] Sessão ${finalVisitId} fantasma/expirada. Reiniciando jornada.`);
              finalVisitId = null; // Força a recriação limpa da sessão
            } else {
              // Tentativa de conversão (SIMULATE/REDIRECT) requer histórico vivo. 
              // Se a sessão expirou, bloqueia e roteia pro login ou reinício.
              throw new Error("SESSION_EXPIRED"); 
            }
          }

          if (!finalVisitId) {
            finalVisitId = crypto.randomUUID();
            isNewVisit = true;
          }
          
          let finalUpdateId: string;
          let isNewUpdate: boolean;

          // A Ação é a única autoridade que decide entre Criar Log (INSERT) e Evoluir (UPDATE)
          switch (targetAction) {
            case 'VISIT':
            case 'CONSULT':
            case 'CONTACT':
              // Ações de navegação (Topo de funil): Geram sempre um novo marco temporal
              finalUpdateId = crypto.randomUUID();
              isNewUpdate = true;
              break;

            case 'SIMULATE':
            case 'REDIRECT':
              // Ações de conversão (Fundo de funil): Evoluem OBRIGATORIAMENTE o estado atual
              if (!payload.visit_update_id) {
                // Trava de Segurança estourada antes de abrir transação no banco.
                throw new Error(`[FATAL] Ação '${targetAction}' exige um 'visit_update_id' explícito no payload.`);
              }
              finalUpdateId = payload.visit_update_id;
              isNewUpdate = false; 
              break;

            default:
              throw new Error(`[FATAL] Ação não suportada pelo Orquestrador: ${targetAction}`);
          }

          // Atualiza o payload com a Fonte da Verdade definitiva
          payload.visit_id = finalVisitId;
          payload.visit_update_id = finalUpdateId;
          const simulationId = payload.simulation_id || null;
          
          // ✨ A SUA REGRA DE OURO: Só manda persistir a entidade se a requisição
          // explícita de handoff S2S estiver presente neste exato ciclo.
          const hasSignedEntity = Boolean(validatedS2SEntity);

          // Montagem Final da URL de Destino (Injeção via Query String)
          const targetUrlStr = payload?.target_url || "/";
          const [cleanPath, queryStr] = targetUrlStr.split("?");
          const queryParams = new URLSearchParams(queryStr || "");
          
          queryParams.set("visit_id", finalVisitId);
          queryParams.set("visit_update_id", finalUpdateId);
          if (simulationId) queryParams.set("simulation_id", simulationId);
          
          const finalUrl = `${cleanPath}?${queryParams.toString()}`;

          // =====================================================================
          // [POST STEP 6] PERSISTÊNCIA (Fast Path ou Síncrona)
          // =====================================================================
          debugLog("[POST STEP 6] Chamando Camada de Persistência...");
          
          // 🚀 [PERFORMANCE]: `infra` só é resolvida aqui dentro — se a persistência for
          // backgrounded (navegação), a chamada de geo-localização nunca chega a ser
          // esperada pelo usuário; se for síncrona, ela já rodou em paralelo com toda a
          // hidratação/resolução de config acima, então o `await` abaixo tende a ser imediato.
          const buildPersistPromise = async () => {
            const infra = await infraPromise;
            return persistVisitData(
              sql, targetAction, finalVisitId, finalUpdateId, isNewVisit, isNewUpdate,
              hasSignedEntity, payload, infra,
              payload.origin_url, payload.target_url, orchestratorConfigId
            );
          };

          // [v3.1.3]: gravação do dono da visita (s2s do login) é síncrona — o login só responde
          // depois do dono gravado, para a próxima chamada da tela já achar a visita como do cliente.
          const isNavigationAction = NAVIGATION_ACTIONS.includes(targetAction) && !isNewVisit && !hasSignedEntity;
          // Delega a transação para o Runtime do Deno (Fire and Forget seguro), só na navegação; o resto espera gravar
          const rt = (globalThis as typeof globalThis & { EdgeRuntime?: EdgeRuntimeLike }).EdgeRuntime;

          if (isNavigationAction && rt && typeof rt.waitUntil === "function") {
            rt.waitUntil(
              buildPersistPromise().catch((err: unknown) => console.error("[Background Persist Error]:", (err as Error | null | undefined)?.message || err))
            );
          } else {
            await buildPersistPromise();
          }

          debugLog("[POST FINAL] Retornando objeto de roteamento pro front-end...");
          return {
            status: 200,
            data: {
              action: "REDIRECT",
              url: finalUrl,
              visit_id: finalVisitId,
              visit_update_id: finalUpdateId,
              simulation_id: simulationId,
              partner_id: payload.partner_id ?? null,
              state: payload, // Cache do front-end é atualizado com as âncoras definitivas
            },
          };

        } catch (caught: unknown) {
          const error = caught as UiError;
          debugLog(`[Orquestrador POST Error REAL]: ${error?.message}`, error);

          // ✨ Aplica o formatador de erros visuais (toUiError) 
          // para padronizar as respostas de falha no POST, igual já fazemos no GET.
          recordOfferFailure(req, error, sessionUserId, asked);
          const uiError = toUiError(error, fallbacks, req.method);

          return {
            status: 400,
            data: {
              success: false,
              code: uiError.errorCode,
              message: uiError.message,
              // Mantém o fallback que o erro possa ter injetado, ou usa o do toUiError
              fallback_url: error.fallback_url || uiError.fallback_url || originPath,
            },
          };
        }
      }

      return { status: 405, data: { error: "Metodo HTTP nao permitido." } };
    } catch (caught: unknown) {
      const fatalError = caught as Error | null | undefined;
      debugLog(`[CRASH FATAL INTERCEPTADO]: ${fatalError?.message}`);

      return {
        status: 500,
        data: {
          success: false,
          code: "INTERNAL_SERVER_ERROR",
          message: "Ocorreu um erro interno inesperado. Tente novamente.",
          fallback_url: globalFallbackUrl,
        },
      };
    }
  }),
);