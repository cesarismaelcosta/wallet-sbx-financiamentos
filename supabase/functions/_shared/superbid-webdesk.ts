/**
 * @fileoverview Superbid — login (Keycloak) e produto do Webdesk, em nome de quem está logado
 * @path supabase/functions/_shared/superbid-webdesk.ts
 *
 * Usado pela Edge Function `screening-financing` (botões de financiamento do Screening: Habilitar
 * nos Aprovados; Voltar para aprovado e Retirar nos Habilitados).
 * Nenhum secret: o cliente `platform-client` do realm `sbws` é público (mesmo do Webdesk), com
 * Authorization Code + PKCE. O token é da pessoa (Superbid), vale ~5 min, e nunca é gravado.
 *
 * - Ambiente pelo emissor do token (`iss`): sso.stage.superbid.net = staging; sso.superbid.net = produção.
 * - Login: `exchangeCode` troca o código do login da Superbid pelo token (o navegador não pode:
 *   o Keycloak não libera CORS para o nosso domínio); `refreshToken` renova.
 * - Produto: GET/PUT `cortex-bff…/webdesk/product/{id}` (header `agent: webdesk-inventory`), o mesmo
 *   do "Salvar Alterações" do Webdesk. O PUT aceita só os campos enviados.
 * - Oferta: API pública de ofertas (`offer-query`), para achar produto e confirmar a descrição.
 * Campos do financiamento no produto: `ccf.financiamento = { codigofipe, aceitafinanciamento }`
 * (grupo "Financiamento" das categorias Carros 10000 e Caminhões 10022). Habilitar grava os dois
 * (codigofipe = FIPE encontrada no Screening); desligar grava só aceitafinanciamento = Não.
 * - Sair: `logout` encerra a sessão no Keycloak (POST /logout com o refresh token).
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v111). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

export type SuperbidEnv = "staging" | "production";

export const SUPERBID_URLS: Record<SuperbidEnv, { sso: string; cortex: string; offers: string }> = {
  staging: {
    sso: "https://sso.stage.superbid.net/auth/realms/sbws/protocol/openid-connect",
    cortex: "https://cortex-bff.stage.superbid.net/webdesk",
    offers: "https://offer-query.stage.superbid.net",
  },
  production: {
    sso: "https://sso.superbid.net/auth/realms/sbws/protocol/openid-connect",
    cortex: "https://cortex-bff.superbid.net/webdesk",
    offers: "https://offer-query.superbid.net",
  },
};
export const SUPERBID_CLIENT_ID = "platform-client";
const TIMEOUT_MS = 10000;

/**
 * Erro da Superbid para a tela: código, e — quando veio de uma resposta HTTP da Superbid/Webdesk —
 * o status e o texto da resposta (até 300 caracteres), mostrados como vieram, sem interpretação.
 */
export class SuperbidError extends Error {
  constructor(public code: string, public status = 502, detail = "", public httpStatus: number | null = null, public responseText = "") {
    super(`${code}${detail ? `: ${detail}` : ""}`);
  }
}

/** Erro de uma resposta HTTP da Superbid/Webdesk: 401 = sessão expirada (pede login); outros, como vieram. */
async function httpError(res: Response, where: string): Promise<SuperbidError> {
  const text = (await res.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 300);
  const code = res.status === 401 ? "superbid_session_expired" : "webdesk_error";
  return new SuperbidError(code, res.status === 401 ? 401 : 502, `${where} HTTP ${res.status}`, res.status, text);
}

/** Ambiente pelo emissor do token; token fora do Keycloak da Superbid = null. */
export function envFromToken(token: string): { env: SuperbidEnv; email: string | null; exp: number } | null {
  try {
    const part = token.split(".")[1] || "";
    const c = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    const iss = String(c.iss || "");
    const env: SuperbidEnv | null = iss.startsWith("https://sso.stage.superbid.net/auth/realms/sbws") ? "staging"
      : iss.startsWith("https://sso.superbid.net/auth/realms/sbws") ? "production" : null;
    if (!env) return null;
    return { env, email: c.email ? String(c.email).toLowerCase() : null, exp: Number(c.exp || 0) };
  } catch {
    return null;
  }
}

/** Troca o código do login da Superbid (PKCE) pelo token. */
export async function exchangeCode(env: SuperbidEnv, code: string, verifier: string, redirectUri: string) {
  return await tokenRequest(env, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri });
}

/** Renova o token com o refresh token. */
export async function refreshToken(env: SuperbidEnv, refresh: string) {
  return await tokenRequest(env, { grant_type: "refresh_token", refresh_token: refresh });
}

/**
 * Pede o token ao login da Superbid (Keycloak); serve para o primeiro token e para a renovação.
 * Recusa ou resposta sem token vira o erro `superbid_login_failed` (401). O token não é gravado.
 */
async function tokenRequest(env: SuperbidEnv, params: Record<string, string>) {
  const res = await fetch(`${SUPERBID_URLS[env].sso}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: SUPERBID_CLIENT_ID, ...params }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !json.access_token) throw new SuperbidError("superbid_login_failed", 401, String(json.error || res.status));
  return {
    access_token: String(json.access_token),
    refresh_token: json.refresh_token ? String(json.refresh_token) : null,
    expires_in: Number(json.expires_in || 0),
  };
}

/** Oferta pública (produto e descrição). */
export async function fetchOffer(env: SuperbidEnv, offerId: number) {
  const q = new URLSearchParams({
    portalId: "[2,15]", locale: "pt_BR", timeZoneId: "America/Sao_Paulo", filter: `id:[${offerId}]`,
    pageNumber: "1", pageSize: "1", requestOrigin: "marketplace",
  });
  const res = await fetch(`${SUPERBID_URLS[env].offers}/offers/?${q}`, {
    headers: { Accept: "application/json", Origin: "https://www.superbid.net", Referer: "https://www.superbid.net/" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw await httpError(res, "offer-query");
  const json = (await res.json()) as { offers?: Record<string, unknown>[] };
  const offer = json.offers?.[0];
  if (!offer) throw new SuperbidError("offer_not_found", 404);
  const product = (offer.product ?? {}) as Record<string, unknown>;
  return {
    productId: Number(product.productId || 0),
    description: JSON.stringify(offer.offerDescription ?? "") + JSON.stringify(product.detailedDescription ?? ""),
  };
}

/** Cabeçalhos das chamadas ao Webdesk: o token da pessoa e o `agent` que o próprio Webdesk envia. */
function webdeskHeaders(token: string) {
  return { Authorization: `Bearer ${token}`, Accept: "*/*", "Content-Type": "application/json", agent: "webdesk-inventory" };
}

/** Produto no Webdesk (403 = a pessoa não tem acesso ao Webdesk). */
export async function getProduct(env: SuperbidEnv, token: string, productId: number): Promise<Record<string, unknown>> {
  const res = await fetch(`${SUPERBID_URLS[env].cortex}/product/${productId}`, { headers: webdeskHeaders(token), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw await httpError(res, "GET product");
  return (await res.json()) as Record<string, unknown>;
}

/** Tira a palavra da descrição: o parágrafo `<p>palavra</p>` inteiro e, se sobrar, a palavra solta. */
export function removeKeyword(desc: string, keyword: string): string {
  const k = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return desc
    .replace(new RegExp(`<p>\\s*${k}\\s*</p>`, "gi"), "")
    .replace(new RegExp(k, "gi"), "")
    .trim();
}

/**
 * Liga (on) ou desliga o financiamento no produto do Webdesk:
 * - on:  palavra da rota na descrição (`<p>palavra</p>`, se faltar), "Aceita financiamento" = Sim e
 *        o Código Fipe gravado no Screening (campo codigofipe), quando houver;
 * - off: tira a palavra da descrição e "Aceita financiamento" = Não (Código Fipe fica como está).
 * Mantém o resto do produto.
 */
export async function setFinancing(env: SuperbidEnv, token: string, p: Record<string, unknown>, keyword: string, on: boolean, fipeCode: string | null = null) {
  const desc = String(p.detailedDesc ?? "");
  const hasKeyword = desc.toLowerCase().includes(keyword.toLowerCase());
  const ccf = (p.ccf && typeof p.ccf === "object" && !Array.isArray(p.ccf)) ? p.ccf as Record<string, unknown> : {};
  const body = {
    productId: p.productId,
    statusId: p.statusId,
    statusReasonId: p.statusReasonId !== undefined && p.statusReasonId !== null ? String(p.statusReasonId) : undefined,
    shortDesc: p.shortDesc,
    detailedDesc: on ? (hasKeyword ? desc : `${desc}<p>${keyword}</p>`) : removeKeyword(desc, keyword),
    productTypeId: p.productTypeId,
    categoryId: p.categoryId,
    subCategoryId: p.subCategoryId,
    sellerId: p.sellerId,
    eventManagerId: p.eventManagerId,
    portalId: p.portalId,
    locationId: p.locationId,
    cityId: p.cityId,
    productYourRef: p.productYourRef,
    externalId: p.externalId,
    photoIllustrative: p.photoIllustrative,
    inConditions: p.inConditions,
    ccf: {
      ...ccf,
      financiamento: {
        ...((ccf.financiamento as Record<string, unknown>) ?? {}),
        aceitafinanciamento: on ? "Sim" : "Não",
        ...(on && fipeCode ? { codigofipe: fipeCode } : {}),
      },
    },
  };
  const res = await fetch(`${SUPERBID_URLS[env].cortex}/product/${p.productId}`, {
    method: "PUT", headers: webdeskHeaders(token), body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw await httpError(res, "PUT product");
  return { keywordChanged: on ? !hasKeyword : hasKeyword };
}

/** Encerra a sessão da pessoa no Keycloak da Superbid (sai do Webdesk também). Não lança. */
export async function logout(env: SuperbidEnv, refresh: string): Promise<boolean> {
  try {
    const res = await fetch(`${SUPERBID_URLS[env].sso}/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: SUPERBID_CLIENT_ID, refresh_token: refresh }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.warn(`[superbid] logout recusado: HTTP ${res.status}`);
    return res.ok;
  } catch (err) {
    console.warn(`[superbid] logout falhou: ${(err as Error).message}`);
    return false;
  }
}
