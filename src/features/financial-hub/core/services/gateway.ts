/**
 * @fileoverview Gateway Utility — Transporte Zero-Trust ("Thin Payloads")
 * @path src/features/financial-hub/core/services/gateway.ts
 *
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: ZERO-TRUST TRANSPORT LAYER
 * ============================================================================
 * Transportador unificado para as Edge Functions (orchestrator, financial-gateway,
 * orchestrator-configs).
 *
 * [MUDANÇAS ARQUITETURAIS - ALINHAMENTO DE CONTRATO v3.0.1]:
 * 1. {Thin Payload Sync}: Sincronização exata das THIN_KEYS com o `pickThin`
 *    do backend (`hydrate-data.ts`). Inclusão crítica de `simulation_details`
 *    e `consents` para impedir a morte por inanição do motor de crédito e da
 *    auditoria LGPD.
 * 2. {Retrocompatibilidade de UI (Bridge)}: `toThinPayload` agora intercepta
 *    campos soltos antigos do Front-end (`installments`, `down_payment`) e os
 *    envelopa em `simulation_details`, evitando quebrar os componentes do React.
 * 3. {Timeouts e Resiliência}: Failsafe ativo de 8s/20s. A Borda corta a
 *    requisição para impedir a "tela infinita" no navegador.
 *
 * 4. {Páginas públicas (sem login)}: `callPublicVisit` e `callPublicHome` chamam a Edge
 *    Function `public-gateway` só com a chave pública do projeto (sem sessão). A lista de
 *    ofertas sem login usa `fetchOffersQuery` (`src/services/offer.ts`) com `isPublic`.
 *    `callPublicSignin` devolve o login com o destino assinado da página atual (botão "Entrar"
 *    do header sem sessão). `signinUrlWithoutExpiredNotice` tira o aviso de sessão expirada da
 *    URL do login quando a tela não tinha sessão (cliente sem login).
 *    `utmFromUrl` lê as UTMs da URL (ex.: banner da Superbid) para gravar na visita;
 *    `visitSearch` monta a URL depois da visita gravada: `visit_id`/`visit_update_id` primeiro,
 *    sem as UTMs (já gravadas na visita) e sem `redirect_uri` (só vale no login; se a URL ainda
 *    for a do login na troca de página, ele ia parar na home e seguir no "Entrar").
 *    A visita anônima vem com a assinatura `visit_sig` (feita no servidor). Ela fica guardada só
 *    na aba (`sessionStorage`, `saveVisitSignature`/`visitSignatureFor`), nunca na URL: um link
 *    copiado ou colado em outra aba não leva a assinatura e abre uma visita nova. Ela vai junto
 *    em `callPublicVisit`/`callPublicSignin` e no destino do "Simular" (lista de ofertas). Sem ela,
 *    o servidor não continua a visita anônima nem a entrega no login.
 * 5. {Erro que pede login}: `needsLogin` diz se o erro é de sessão. Rede, tempo esgotado e erro do
 *    servidor não são: a tela mantém o login.
 *
 * Histórico:
 * - 28/12/2026: limite de uso e servidor fora voltam para a mesma página, não mais para o login; resposta que não é nossa
 *   mostra a mensagem de indisponibilidade.
 * - 27/12/2026: `saveChosenCondition`: grava a condição marcada no passo de ofertas de Home e Car Equity.
 * - 27/12/2026: `needsLogin`, usada na abertura de /produtos e da /sbxpay.
 * - 25/12/2026: `signinUrlWithoutExpiredNotice` usa `appPath`: nunca sai do nosso site (v118).
 * - 25/12/2026: comentários de duas funções de volta ao lugar certo (v110). Nada muda na tela.
 *
 * @author Claude
 * @version 3.1.0 (Páginas públicas)
 */

import { authHeaders, fetchOptions, getDefaultSbxEnvironment } from "@/services/session";
import { appPath, buildSigninRedirect } from "@/config/routes";
import { GatewayResult, HubData, InteractionContext, OrchestratorConfigsResult, OrchestratorPayload, OrchestratorPostResponse } from "@/features/financial-hub/components/shared/types";
import { UNAVAILABLE_MESSAGE } from "@/features/financial-hub/components/shared/error-view";
import { publicKeyHeaders } from "@/lib/supabase-public-key";

/** Contrato único de erro do Gateway consumido por hooks, steps e wrappers. */
export interface GatewayErrorResponse {
  success: boolean;
  code: string;
  message: string;
  status: number;
  fallback_url: string;
  details: unknown;
}

/** Timeouts por natureza da chamada (ms). */
const TIMEOUT_FAST = 8000; // orquestração e configs
const TIMEOUT_SIMULATION = 90000; // motor de crédito / upstream externo

// =========================================================================
// [1] DEFINIÇÃO E ENFORCEMENT DO THIN PAYLOAD
// =========================================================================

/**
 * Chaves permitidas no corpo enviado ao Edge (Zero-Trust).
 * 🚨 ALINHAMENTO CRÍTICO: espelho EXATO do pickThin() em
 * supabase/functions/_shared/hydrate-data.ts (fonte única do contrato).
 *
 * ❌ Removidos de propósito: category_id, event_id, seller_id, entity_id.
 * Esses IDs são contexto de negócio e o Edge os deriva de ctx.trusted*
 * (hidratação server-side). Enviá-los seria ruído descartado pela borda.
 */
const THIN_KEYS = [
  "action",
  "action_description",
  "step",
  "product_id",
  "partner_id",
  "offer_id",
  "visit_id",
  "visit_update_id",
  "origin_visit_update_id",
  "simulation_id",
  "simulation_update_id",
  "origin_url",
  "target_url",
  "simulation_details", // 🚨 OBRIGATÓRIO PARA O MOTOR DE CRÉDITO
  "consents", // 🚨 OBRIGATÓRIO PARA AUDITORIA LGPD
] as const;

/**
 * toThinPayload
 * Achata o payload para intenção + identificadores. Extrai IDs de objetos
 * aninhados legados e garante o formato exigido pelo Edge.
 */
export function toThinPayload(payload: Record<string, unknown> = {}): Record<string, unknown> {
  const thin: Record<string, unknown> = {};

  // Extração direta das chaves autorizadas
  for (const key of THIN_KEYS) {
    const value = payload[key];
    if (value !== undefined && value !== null && value !== "") thin[key] = value;
  }

  // Compatibilidade: colapsa o objeto gordo de oferta em seu ID.
  // (entity/seller/event não são mais enviados — vêm do contexto confiável.)
  const nested: Array<[string, string]> = [["offer", "offer_id"]];
  for (const [obj, idKey] of nested) {
    const id = (payload?.[obj] as Record<string, unknown> | undefined)?.[idKey];
    if (thin[idKey] === undefined && id !== undefined && id !== null && id !== "") {
      thin[idKey] = id;
    }
  }

  // Preserva contexto de tracking (GPS da visita, sem PII)
  if (payload.interaction_context) {
    const { utm_source, utm_medium, utm_campaign, origin_url } = payload.interaction_context as Partial<InteractionContext>;
    thin.interaction_context = { utm_source, utm_medium, utm_campaign, origin_url };
  }

  // 🔥 BRIDGE DE SEGURANÇA (Retrocompatibilidade UI)
  // Se o Front-end legado enviar campos financeiros soltos, nós os envelopamos
  // na estrutura correta (`simulation_details`) que o Back-end (Zero-Trust) exige.
  if (payload.installments || payload.down_payment || payload.term || payload.requested_value) {
    thin.simulation_details = {
      ...((thin.simulation_details as Record<string, unknown>) || {}),
      installments: payload.installments || payload.term || null,
      down_payment_amount: payload.down_payment || null,
      requested_value: payload.requested_value || null,
    };
  }

  return thin;
}

// =========================================================================
// [2] UTILS E HELPERS DE REDE
// =========================================================================

/** Mascara PII/valores sensíveis antes de qualquer log (LGPD / compliance). */
function sanitizePayloadForLogs(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;

  const sensitiveKeys = ["cpf", "name", "email", "phone", "document", "password", "token"];

  if (Array.isArray(data)) return data.map((item) => sanitizePayloadForLogs(item));

  const record = data as Record<string, unknown>;
  const clone: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    clone[key] = sensitiveKeys.some((sk) => key.toLowerCase().includes(sk))
      ? "[MASKED]"
      : sanitizePayloadForLogs(record[key]);
  }
  return clone;
}

/** Corpo de erro que pode vir do Edge (ou montado aqui). */
interface RawGatewayError {
  message?: string;
  error?: string;
  code?: string;
  fallback_url?: string;
  [key: string]: unknown;
}

/**
 * Fábrica centralizada de erros: qualquer falha vira contrato previsível.
 * Sem mensagem do servidor, usa a da indisponibilidade; o status fica em `status` e o corpo em `details`.
 */
function buildGatewayError(errorData: RawGatewayError | null | undefined, status: number, currentPath: string): GatewayErrorResponse {
  const message = errorData?.message || UNAVAILABLE_MESSAGE;
  const code = errorData?.code || "GATEWAY_ERROR";
  // Falha passageira (rede, limite de uso, servidor fora): volta para a mesma página. Mandar para o login quem está
  // logado não resolve e faz perder o caminho. Os demais erros sem endereço do servidor seguem para o login.
  const isTemporary = status === 0 || status === 429 || status >= 500;
  const defaultFallback = isTemporary ? currentPath : buildSigninRedirect(currentPath);

  return {
    success: false,
    code,
    message,
    status,
    fallback_url: errorData?.fallback_url || defaultFallback,
    details: sanitizePayloadForLogs(errorData),
  };
}

/**
 * O erro pede login de novo: sessão vencida ou ausente (`SESSION_EXPIRED`, `UNAUTHORIZED`, 401) ou perfil não
 * identificado (`PROFILE_UNAVAILABLE`). São os casos em que o servidor manda para o login. Falha de rede, tempo
 * esgotado e erro do servidor respondem `false`: a sessão continua valendo e não deve ser apagada.
 */
export function needsLogin(error: { code?: string | number; status?: number } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.status === 401 ||
    ["SESSION_EXPIRED", "UNAUTHORIZED", "PROFILE_UNAVAILABLE"].includes(String(error.code ?? ""))
  );
}

/** Caminho atual usado em headers de contexto e fallback de login. */
function currentContext(originPath?: string) {
  // `originPath`: página de volta informada pela tela (ex.: lista com o lote a simular); padrão, a URL atual
  const currentPath = originPath || window.location.pathname + window.location.search;
  return {
    currentPath,
    loginFallbackUrl: buildSigninRedirect(currentPath),
  };
}

/** Headers padrão: anon key + session-token + contexto de navegação. */
function baseHeaders(currentPath: string, loginFallbackUrl: string): HeadersInit {
  return {
    "Content-Type": "application/json",
    ...publicKeyHeaders(),
    "x-original-url": currentPath,
    "x-auth-fallback-url": loginFallbackUrl,
    ...authHeaders(), // sessionStorage em DEV, Cookie HttpOnly em PROD
  };
}

/** fetch com timeout; aborto vira erro tipado GATEWAY_TIMEOUT. */
async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  currentPath: string,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err: unknown) {
    if ((err as { name?: string } | null)?.name === "AbortError") {
      throw buildGatewayError(
        { code: "GATEWAY_TIMEOUT", message: `Tempo limite excedido (${timeoutMs / 1000}s). Tente novamente.`, fallback_url: currentPath },
        504,
        currentPath,
      );
    }
    throw buildGatewayError({ code: "NETWORK_ERROR", message: "Falha de rede ao contatar o serviço.", fallback_url: currentPath }, 0, currentPath);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lê o corpo de erro (JSON ou não) e lança sempre o contrato unificado.
 * Corpo sem `success: false` não é nosso (ex.: a plataforma derrubou a função e respondeu em inglês): só o código segue.
 */
async function throwFromResponse(response: Response, currentPath: string, code: string): Promise<never> {
  const errorData = await response.json().catch(() => ({
    error: "Resposta não estruturada do servidor",
    code,
  }));
  const isOurs = errorData?.success === false;
  throw buildGatewayError(isOurs ? errorData : { ...errorData, message: undefined }, response.status, currentPath);
}

// =========================================================================
// [3] ENDPOINTS DO GATEWAY
// =========================================================================

/** Opções da chamada ao orquestrador. */
interface CallOrchestratorOptions {
  /** Página de volta se o login for pedido (vai em `x-original-url`); padrão, a URL atual. */
  originPath?: string;
}

/**
 * callOrchestrator
 * GET  -> hidratação (exige visit_id + visit_update_id).
 * POST -> registro de intenção (ThinPayload) e decisão de roteamento.
 */
export async function callOrchestrator(payload: OrchestratorPayload | object, method: "GET", options?: CallOrchestratorOptions): Promise<HubData>;
export async function callOrchestrator(payload: OrchestratorPayload | object, method: "POST", options?: CallOrchestratorOptions): Promise<OrchestratorPostResponse>;
export async function callOrchestrator(
  payload: OrchestratorPayload | object,
  method: "GET" | "POST",
  { originPath }: CallOrchestratorOptions = {},
): Promise<HubData | OrchestratorPostResponse> {
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/orchestrator`;
  const { currentPath, loginFallbackUrl } = currentContext(originPath);

  const options: RequestInit = {
    method,
    ...fetchOptions,
    headers: baseHeaders(currentPath, loginFallbackUrl),
  };

  let finalUrl = url;
  let timeoutToUse = TIMEOUT_FAST; // Padrão: 8s

  if (method === "POST") {
    const thin = toThinPayload(payload as Record<string, unknown>);
    options.body = JSON.stringify(thin);

    // ✨ Decisão cirúrgica baseada na intenção (action)
    const action = String(thin.action || "").toUpperCase();
    if (["CONSULT", "SIMULATE"].includes(action)) {
      timeoutToUse = TIMEOUT_SIMULATION; // 90s para transações pesadas (motor de crédito / upstream externo)
    }
  } else {
    const p = payload as Record<string, unknown>;
    if (!p?.visit_id || !p?.visit_update_id) {
      throw buildGatewayError(
        {
          code: "MISSING_JOURNEY_CURSOR",
          message: "Hidratação requer visit_id e visit_update_id.",
        },
        400,
        currentPath,
      );
    }
    const params = new URLSearchParams({
      visit_id: String(p.visit_id),
      visit_update_id: String(p.visit_update_id),
    });
    finalUrl = `${url}?${params.toString()}`;
  }

  const response = await fetchWithTimeout(finalUrl, options, timeoutToUse, currentPath);
  if (!response.ok) await throwFromResponse(response, currentPath, "PARSING_ERROR");
  return response.json();
}

/**
 * callSimulation
 * POST no 'financial-gateway'. O corpo carrega apenas intenção + IDs;
 * entity/offer/regras são hidratados no Edge (hydrate-data).
 */
export async function callSimulation(
  payload: OrchestratorPayload | object,
  step: "EXECUTE_SIMULATION" | "SUBMIT_LEAD" | "CHOOSE_CONDITION" = "EXECUTE_SIMULATION",
): Promise<GatewayResult> {
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/financial-gateway`;
  const { currentPath, loginFallbackUrl } = currentContext();

  const response = await fetchWithTimeout(
    url,
    {
      method: "POST",
      ...fetchOptions,
      headers: baseHeaders(currentPath, loginFallbackUrl),
      body: JSON.stringify({ ...toThinPayload(payload as Record<string, unknown>), step }),
    },
    TIMEOUT_SIMULATION,
    currentPath,
  );

  if (!response.ok) await throwFromResponse(response, currentPath, "NETWORK_OR_SERVER_DOWN");
  return response.json();
}

/**
 * saveChosenCondition
 * Grava a condição que o cliente marcou no passo de ofertas (Home e Car Equity), para Minhas simulações abrir nela.
 * Não simula nem envia nada ao parceiro. Falhou: a jornada segue e o card abre na primeira opção.
 */
export async function saveChosenCondition(
  ids: Record<"visit_id" | "visit_update_id" | "simulation_id" | "product_id" | "partner_id", string | number | null | undefined>,
  selected: { banco: string; idProduto: string; idSeguradora?: string },
): Promise<void> {
  try {
    await callSimulation({ action: "SIMULATE", ...ids, simulation_details: { selected } }, "CHOOSE_CONDITION");
  } catch {
    // Sem aviso na tela: não impede o cliente de continuar, e o passo seguinte trata a sessão expirada
  }
}

/**
 * callOrchestratorConfigs
 * GET de metadados dinâmicos (wizard, steps, FAQs).
 */
export async function callOrchestratorConfigs(params: Record<string, unknown>): Promise<OrchestratorConfigsResult> {
  const queryParams = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "" && key !== "title") {
      queryParams.append(key, String(value));
    }
  });

  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/orchestrator-configs?${queryParams.toString()}`;
  const { currentPath, loginFallbackUrl } = currentContext();

  const response = await fetchWithTimeout(
    url,
    { method: "GET", ...fetchOptions, headers: baseHeaders(currentPath, loginFallbackUrl) },
    TIMEOUT_FAST,
    currentPath,
  );

  if (!response.ok) await throwFromResponse(response, currentPath, "CONFIG_PARSING_ERROR");

  const result = await response.json();
  return result.data || result;
}
// =========================================================================
// [4] PÁGINAS PÚBLICAS (public-gateway, sem login)
// =========================================================================

/** UTMs da visita: as da URL (ex.: banner da Superbid) têm prioridade sobre o padrão da tela. */
export function utmFromUrl(defaults: { utm_source: string; utm_medium: string; utm_campaign: string }) {
  const params = new URLSearchParams(window.location.search);
  return {
    utm_source: params.get("utm_source") || defaults.utm_source,
    utm_medium: params.get("utm_medium") || defaults.utm_medium,
    utm_campaign: params.get("utm_campaign") || defaults.utm_campaign,
  };
}

/**
 * Parâmetros da URL depois de gravar a visita: `visit_id` e `visit_update_id` primeiro, depois
 * os demais parâmetros da página, sem as UTMs (já gravadas na visita; ficam fora da URL para não
 * serem gravadas de novo nem compartilhadas no link) e sem `redirect_uri` (parâmetro do login de
 * reserva, `buildSigninRedirect`; numa página do hub não serve para nada e seguia no "Entrar").
 */
export function visitSearch(visitUrl: string): Record<string, string> {
  const fromVisit = new URL(visitUrl, window.location.origin).searchParams;
  const search: Record<string, string> = {};
  const visitId = fromVisit.get("visit_id");
  const visitUpdateId = fromVisit.get("visit_update_id");
  if (visitId) search.visit_id = visitId;
  if (visitUpdateId) search.visit_update_id = visitUpdateId;
  // A assinatura da visita anônima nunca vai na URL (fica só na aba)
  new URLSearchParams(window.location.search).forEach((value, key) => {
    if (key.startsWith("utm_") || key === "visit_id" || key === "visit_update_id" || key === "visit_sig" || key === "redirect_uri") return;
    search[key] = value;
  });
  fromVisit.forEach((value, key) => {
    // O destino devolvido pelo servidor é a página atual: o `redirect_uri` também sai daqui
    if (key === "redirect_uri") return;
    if (!(key in search)) search[key] = value;
  });
  return search;
}

/** Cabeçalhos da `public-gateway`: só a chave pública do projeto, sem token de sessão. */
function publicHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json",
    ...publicKeyHeaders(),
  };
}

/** URL da `public-gateway` com a ação e os parâmetros. */
function publicGatewayUrl(action: string, params: Record<string, unknown> = {}): string {
  const query = new URLSearchParams({ action });
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") query.append(key, String(value));
  });
  return `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/public-gateway?${query.toString()}`;
}

/** Resposta da visita anônima (mesmo formato do VISIT do orquestrador). */
export interface PublicVisitResponse {
  action: "REDIRECT";
  url: string;
  visit_id: string;
  visit_update_id: string;
  /** Assinatura da visita anônima (vai na URL como `visit_sig`). */
  visit_sig: string;
}

// =========================================================================
// ASSINATURA DA VISITA ANÔNIMA (guardada só na aba)
// =========================================================================

/** Chave da assinatura no `sessionStorage` da aba. */
const VISIT_SIGNATURE_KEY = "visit_sig";

/** Guarda a assinatura da visita anônima na aba (nunca na URL). */
export function saveVisitSignature(visitId: string, signature: string): void {
  try {
    sessionStorage.setItem(VISIT_SIGNATURE_KEY, JSON.stringify({ visit_id: visitId, visit_sig: signature }));
  } catch {
    // Sem storage (aba privada restrita): a visita não continua e a próxima abertura grava outra
  }
}

/** Assinatura guardada na aba para esta visita, ou `null` (outra aba, link colado, outra visita). */
export function visitSignatureFor(visitId: string | null | undefined): string | null {
  if (!visitId) return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(VISIT_SIGNATURE_KEY) || "null");
    return saved?.visit_id === visitId && typeof saved.visit_sig === "string" ? saved.visit_sig : null;
  } catch {
    return null;
  }
}

/**
 * callPublicVisit
 * Grava a visita anônima (sem login) e devolve a URL de destino com `visit_id` e
 * `visit_update_id`. Um `visit_id` informado só continua a visita se ela for anônima.
 */
export async function callPublicVisit(payload: {
  target_url: string;
  origin_url: string;
  visit_id?: string | null;
  visit_sig?: string | null;
  interaction_context: { utm_source: string; utm_medium: string; utm_campaign: string };
}): Promise<PublicVisitResponse> {
  const { currentPath } = currentContext();
  // Continuar a visita anônima exige a assinatura dela (padrão: a guardada nesta aba)
  const body = { ...payload, visit_sig: payload.visit_sig ?? visitSignatureFor(payload.visit_id) };
  const response = await fetchWithTimeout(
    publicGatewayUrl("visit"),
    { method: "POST", headers: publicHeaders(), body: JSON.stringify(body) },
    TIMEOUT_FAST,
    currentPath,
  );
  if (!response.ok) await throwFromResponse(response, currentPath, "PUBLIC_VISIT_ERROR");
  const result = await response.json();
  // Assinatura da visita: só na aba, fora da URL
  if (result.data?.visit_id && result.data?.visit_sig) saveVisitSignature(result.data.visit_id, result.data.visit_sig);
  return result.data;
}

/**
 * callPublicSignin
 * URL do login com o destino assinado (`handoff_token`) da página atual, para o "Entrar" sem
 * sessão: depois do login o cliente volta para a mesma página e a visita anônima ganha dono.
 */
export async function callPublicSignin(payload: {
  target_url: string;
  visit_id?: string | null;
  visit_update_id?: string | null;
  visit_sig?: string | null;
  /** Link de uma jornada (simulação): a visita com dono também vai no destino do login. */
  journey_link?: boolean;
}): Promise<string> {
  const { currentPath } = currentContext();
  // A visita só vai para o login com a assinatura dela (padrão: a guardada nesta aba)
  const body = { ...payload, visit_sig: payload.visit_sig ?? visitSignatureFor(payload.visit_id) };
  const response = await fetchWithTimeout(
    publicGatewayUrl("signin"),
    { method: "POST", headers: publicHeaders(), body: JSON.stringify(body) },
    TIMEOUT_FAST,
    currentPath,
  );
  if (!response.ok) await throwFromResponse(response, currentPath, "PUBLIC_SIGNIN_ERROR");
  const result = await response.json();
  return result.data.url;
}

/**
 * URL do login sem o aviso de sessão expirada (`reason=session_expired`): usada quando a tela
 * não tinha sessão, porque sem login não há sessão que tenha expirado.
 */
export function signinUrlWithoutExpiredNotice(signinUrl: string): string {
  const url = new URL(signinUrl, window.location.origin);
  url.searchParams.delete("reason");
  return appPath(url.toString());
}

/**
 * callPublicHome
 * Estado dos botões da home sem login (mesmo formato de `orchestrator-configs?mode=home`).
 */
export async function callPublicHome(): Promise<OrchestratorConfigsResult> {
  const { currentPath } = currentContext();
  const response = await fetchWithTimeout(
    publicGatewayUrl("home", { environment: getDefaultSbxEnvironment() }),
    { method: "GET", headers: publicHeaders() },
    TIMEOUT_FAST,
    currentPath,
  );
  if (!response.ok) await throwFromResponse(response, currentPath, "PUBLIC_HOME_ERROR");
  const result = await response.json();
  return result.data || result;
}
