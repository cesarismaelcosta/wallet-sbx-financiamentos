/**
 * @fileoverview Cartório Criptográfico S2S (Server-to-Server) e Handoff de Estado
 * @path supabase/functions/_shared/s2s.ts
 *
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: ZERO-TRUST SECURE STATE & S2S BYPASS
 * ============================================================================
 * Módulo centralizado de chancela e validação criptográfica (JWS) do ecossistema sbX.
 * Opera isolando o estado da sessão de possíveis manipulações no client-side.
 *
 * [PILARES DE SEGURANÇA E RESPONSABILIDADES]:
 * 1. {Signed Signin Parameters}: Ferramenta utilizada pelo Orquestrador (no erro 401)
 *    para assinar os parâmetros da URL de Signin (`visit_id`, `visit_update_id`, `target_url`).
 *    Blinda a "memória do carrinho" contra ataques de adulteração (Open Redirect e IDOR).
 *    [v1.1.0] Também leva a ação pedida antes do login (`action=CONSULT` com `offer_id` e/ou
 *    `product_id`): depois do login o `sbx-auth` refaz essa ação no orquestrador, que decide a
 *    rota (simulação do lote ou formulário do produto).
 * 2. {Signed S2S Entity}: Ferramenta utilizada pelo `sbx-auth` (BFF) após o login
 *    para chancelar o perfil do usuário recém-autenticado, permitindo que o
 *    Orquestrador confie na PII sem a necessidade de revalidar a sessão no banco.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 * @version 1.1.0 (ação pedida antes do login)
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 */

import { SignJWT, jwtVerify } from "./deps/jose.ts";
import { debugLog } from "./logger.ts";
import { getSigningSecret } from "./signing-secret.ts";

// ============================================================================
// 🔐 FAIL-CLOSED NO BOOT: sem SIGNING_SECRET (ver `signing-secret.ts`)
// não existe cartório criptográfico.
// Um fallback literal tornaria todo o Signed State / S2S forjável por terceiros,
// portanto a função se recusa a inicializar (boot crash explícito e auditável).
// ============================================================================
const RAW_SECRET = getSigningSecret();

if (!RAW_SECRET || RAW_SECRET.trim().length === 0) {
  throw new Error("MISSING_SIGNING_SECRET: defina o secret SIGNING_SECRET para habilitar a assinatura S2S/Signed State.");
}

if (RAW_SECRET.trim().length < 32) {
  // ⚠️ Não bloqueia o boot (evita indisponibilidade), mas registra entropia insuficiente.
  debugLog("⚠️ [S2S Crypto] SIGNING_SECRET com menos de 32 caracteres. Recomenda-se rotacionar para 256 bits.");
}


const S2S_SECRET = new TextEncoder().encode(RAW_SECRET);


/**
 * ============================================================================
 * 1. ASSINATURA DOS PARÂMETROS DO SIGNIN (Handoff / Signed State)
 * ============================================================================
 */

export interface SigninParameters {
  visit_id: string | null;
  visit_update_id: string | null;
  target_url: string;
  origin_url: string;
  /** Ação pedida antes do login: com `CONSULT`, o `sbx-auth` a refaz no orquestrador. */
  action?: "CONSULT" | null;
  /** Lote da ação pedida. */
  offer_id?: string | null;
  /** Produto da ação pedida. */
  product_id?: number | null;
}

/**
 * @description Assina o estado de uma jornada interrompida (expiração).
 * @param {SigninParameters} data - Contexto a ser preservado na URL.
 * @returns {Promise<string>} Token JWT curto lacrando os parâmetros.
 */
export async function signSigninParameters(data: SigninParameters): Promise<string> {
  return await new SignJWT({ data })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m") // TTL curto (tempo hábil para o usuário refazer login)
    .sign(S2S_SECRET);
}

/**
 * @description Extrai e valida matematicamente a intenção criptografada da URL.
 * @param {string} token - Token JWT resgatado do client.
 * @throws {Error} INVALID_SIGNIN_PARAMETERS caso o token tenha expirado ou sido adulterado.
 */
export async function verifySigninParameters(token: string): Promise<SigninParameters> {
  try {
    // 🛡️ [SBXW-08 FIX - extensão]: mesma correção aplicada em jwt.ts, estendida
    // aqui por consistência: este módulo assina/verifica com a MESMA secret
    // (SIGNING_SECRET, via S2S_SECRET) e não tinha allowlist de algoritmo.
    const { payload } = await jwtVerify(token, S2S_SECRET, { algorithms: ["HS256"] });
    return payload.data as SigninParameters;
  } catch (error) {
    debugLog("🚨 [S2S Crypto] Parâmetros de signin expirados ou adulterados na fronteira.");
    throw new Error("INVALID_SIGNIN_PARAMETERS");
  }
}

/**
 * ============================================================================
 * 2. ASSINATURA DA IDENTIDADE (S2S Entity Pass)
 * ============================================================================
 */

/**
 * @description Contrato mínimo confiável da entidade chancelada entre Edge Functions.
 * Campos extras são preservados, mas o shape essencial é obrigatório na validação.
 */
export interface S2SEntity {
  entity_id: string;
  entity_type: string;
  name?: string;
  document?: string;
  email?: string;
  phone?: string;
  birth_date?: string | null;
  gender?: string | null;
  metadata?: unknown;
  [key: string]: unknown;
}

/**
 * @description Valida o shape essencial de um perfil antes de tratá-lo como PII confiável.
 * @throws {Error} INVALID_S2S_ENTITY quando o payload não respeita o contrato.
 */
function assertS2SEntity(value: unknown): S2SEntity {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("INVALID_S2S_ENTITY");
  }

  const candidate = value as Record<string, unknown>;
  const entityId = candidate["entity_id"];
  const entityType = candidate["entity_type"];

  if (typeof entityId !== "string" || entityId.trim().length === 0) {
    throw new Error("INVALID_S2S_ENTITY");
  }

  if (typeof entityType !== "string" || entityType.trim().length === 0) {
    throw new Error("INVALID_S2S_ENTITY");
  }

  return candidate as S2SEntity;
}

/**
 * @description Assina a entidade (BFFUserProfile) para bypass interno seguro.
 * @param {S2SEntity} entityData - Objeto de perfil obtido da API Superbid pelo sbx-auth.
 * @returns {Promise<string>} Token JWT para tráfego entre Edge Functions.
 */
export async function signS2SEntity(entityData: S2SEntity | Record<string, unknown>): Promise<string> {
  // 🛡️ Falha cedo: nunca chancelamos um perfil fora de contrato.
  const safeEntity = assertS2SEntity(entityData);

  return await new SignJWT({ data: safeEntity })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1m") // TTL micro: Trânsito interno S2S é quase instantâneo
    .sign(S2S_SECRET);
}

/**
 * @description Valida a chancela do backend vizinho e permite o uso da PII mastigada.
 * @param {string} token - O s2s_signed_entity trafegado no POST interno.
 * @throws {Error} INVALID_S2S_ENTITY caso a assinatura ou o shape do perfil falhem.
 */
export async function verifyS2SEntity(token: string): Promise<S2SEntity> {
  try {
    // 🛡️ [SBXW-08 FIX - extensão]: allowlist explícita de algoritmo (ver
    // verifySigninParameters acima e jwt.ts).
    const { payload } = await jwtVerify(token, S2S_SECRET, { algorithms: ["HS256"] });
    // 🛡️ Assinatura válida não basta: o shape do perfil também é validado.
    return assertS2SEntity(payload.data);


  } catch (error) {
    debugLog("🚨 [S2S Crypto] Assinatura da entidade S2S inválida. Bypass recusado.");
    throw new Error("INVALID_S2S_ENTITY");
  }
}
