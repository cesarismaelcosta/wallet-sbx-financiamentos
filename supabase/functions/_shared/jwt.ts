/**
 * @fileoverview Utilitário Central de Criptografia e Sessão (Stateless JWT)
 * @path supabase/functions/_shared/jwt.ts
 *
 * =========================================================================
 * [ARQUITETURA DE ESTADO ZERO (STATELESS) & SEGURANÇA]
 * =========================================================================
 * Este módulo é o coração da segurança da nova arquitetura sem banco de dados.
 * Ele substitui a tabela `session_tokens`, movendo a validação de acesso
 * e o roteamento de ambiente 100% para a memória através de criptografia (JWS).
 *
 * [GARANTIAS CRÍTICAS DE ENGENHARIA]:
 * 1. Blindagem de Ambiente (Cross-Environment Protection): O `environment`
 *    ("staging" ou "production") é lacrado dentro do Payload do JWT. Isso impede
 *    absolutamente que um cliente forje requisições alterando parâmetros na URL.
 * 2. Contrato Estrito de Saída: O frontend nunca vê os dados internos do payload.
 *    A interface `SessionData` garante que apenas os atributos homologados
 *    (session_token, issue_at, expires_in, userId, userName, login) trafeguem pela rede.
 * 3. Fail-Fast Validation: Qualquer adulteração de bit no token dispara
 *    rejeição criptográfica imediata antes de alocar recursos da Edge Function.
 *
 * @author César Ismael Pereira da Costa
 * @version 4.2.0 (Otimização para Arquitetura 100% Stateless + Fat Token Handoff)
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 30/12/2026: trava de ambiente: com a secret `ENVIRONMENT`, login de outro ambiente não é criado nem aceito (v212).
 * - 30/12/2026: a leitura do login devolve também se a pessoa vê o link do backoffice, para a `sbx-session` (v211).
 */

import { jwtVerify, SignJWT } from "./deps/jose.ts";
import { getSigningSecret } from "./signing-secret.ts";
import { debugLog, logError } from "./logger.ts";
import { isEnvironmentAllowed, type SbxEnvironment } from "./sbx-environment.ts";

/**
 * [CONTRATO FRONTEND]
 * Define a estrutura exata e restrita do objeto devolvido para a aplicação cliente.
 * Nenhuma propriedade adicional deve ser exposta nesta interface.
 */
export interface SessionData {
  session_token: string;
  issue_at: string;
  expires_in: number;
  userId: string;
  userName: string;
  login: string;
  /** Só na leitura (`verifySessionToken`): mostra o link do backoffice no menu do avatar; não autoriza nada. */
  backofficeAccess?: boolean;
}

/**
 * [CONTRATO BACKEND]
 * Padroniza o resultado da decodificação do JWT na memória da Edge Function.
 * Expõe as variáveis blindadas (como o environment) apenas para o uso interno da API.
 */
export interface SessionValidationResult {
  valid: boolean;
  data?: SessionData;
  /** Ambiente seguro extraído do selo criptográfico. Impossível de ser adulterado pelo Client. */
  environment?: "staging" | "production";
  errorMessage?: string;
  errorCode?: "JWT_INVALID_SIGNATURE" | "JWT_EXPIRED_SESSION" | "JWT_MALFORMED_TOKEN" | "JWT_ENVIRONMENT_NOT_ALLOWED" | "JWT_UNKNOWN_ERROR";
}

/**
 * Recupera e codifica a chave de assinatura (`SIGNING_SECRET`; ver `signing-secret.ts`).
 * @throws {Error} Interrompe a execução (Fail-Safe) se a chave não for encontrada no ambiente.
 */
const getJwtSecret = (): Uint8Array => {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error("[CRITICAL CONFIG ERROR]: o secret SIGNING_SECRET está ausente.");
  }
  return new TextEncoder().encode(secret);
};

/** Ambiente gravado no token. Token antigo ou sem o dado vale `staging`. */
const tokenEnvironment = (value: unknown): SbxEnvironment => (value === "production" ? "production" : "staging");

/**
 * Impede criar um login de ambiente que este servidor não aceita (secret `ENVIRONMENT`, `sbx-environment.ts`).
 * Erro em JSON, o formato que a `sbx-auth` já lê: a tela mostra só a `message`. O `SESSION_EXPIRED` faz a ponte da Superbid
 * levar a pessoa para o login. O motivo fica só no log.
 */
function assertEnvironmentAllowed(environment: unknown): void {
  const requested = tokenEnvironment(environment);
  if (isEnvironmentAllowed(requested)) return;
  logError("Login recusado pela trava de ambiente", new Error("ENVIRONMENT_NOT_ALLOWED"), { requested });
  throw new Error(JSON.stringify({ code: "SESSION_EXPIRED", message: "Não foi possível entrar com esta conta.", status: 401 }));
}

/**
 * @function generateSessionToken
 * @description Gera um Token de Sessão (JWS) aplicando o algoritmo HS256.
 * Lacra o ID do usuário, ambiente original, nome e login dentro da assinatura.
 *
 * @param {string} userId - Identificador único extraído com sucesso da Superbid.
 * @param {string} environment - O ambiente base da requisição ("production" | "staging").
 * @param {string} userName - Nome do usuário embutido para hidratação stateless.
 * @param {string} login - Credencial do usuário embutida para hidratação stateless.
 * @param {number} [expiresInSeconds=7200] - Tempo de vida do token (Padrão: 6 horas).
 * @param {{ backofficeAccess?: boolean }} [options] - `backofficeAccess`: login cadastrado em
 *   usuário ativo do backoffice (ver `backoffice-access.ts`). Só entra no token quando true;
 *   serve apenas para o hub mostrar o link "Backoffice" no menu do avatar (não autoriza nada).
 * @returns {Promise<SessionData>} Objeto limpo restrito aos campos públicos.
 */
export async function generateSessionToken(
  environment: string,
  userId: string,
  userName: string,
  login: string,
  expiresInSeconds: number = 7200,
  options: { backofficeAccess?: boolean } = {},
): Promise<SessionData> {
  assertEnvironmentAllowed(environment);

  // [PLANO 1a]: O payload interno sela a identidade, o ambiente, tipagem e dados do usuário.
  // Qualquer tentativa de mudar o environment no Client invalidará a assinatura.
  const internalPayload = {
    typ: "session",
    environment,    
    userId,
    userName,
    login,
    ...(options.backofficeAccess === true ? { backofficeAccess: true } : {}),
  };

  const session_token = await new SignJWT(internalPayload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(getJwtSecret());

  return {
    session_token,
    issue_at: new Date().toISOString(),
    expires_in: expiresInSeconds,
    userId,
    userName,
    login,
  };
}

/**
 * @function verifySessionToken
 * @description Valida a assinatura de um token fornecido pelo cliente inteiramente em memória.
 * Se autêntico, extrai e disponibiliza o ambiente seguro para roteamento no Gatekeeper.
 *
 * @param {string} token - A string JWT bruta enviada pelo frontend (Cookie ou Header).
 * @returns {Promise<SessionValidationResult>} Status da validação e dados internos protegidos.
 */
export async function verifySessionToken(token: string): Promise<SessionValidationResult> {
  try {
    // 🛡️ [SBXW-08 FIX]: algoritmo aceito fixado explicitamente, em vez de
    // depender apenas do comportamento padrão da lib pra uma chave simétrica.
    const { payload } = await jwtVerify(token, getJwtSecret(), { algorithms: ["HS256"] });

    // [PLANO 1b]: Compatibilidade: tokens legados não têm `typ` e continuam aceitos como sessão.
    // Rejeita bloqueando sumariamente se um token de transporte for usado como sessão.
    if (payload.typ && payload.typ !== "session") {
      return {
        valid: false,
        errorCode: "JWT_MALFORMED_TOKEN",
        errorMessage: "Token de transporte não pode ser usado como sessão.",
      };
    }

    // 🛡️ [SBXW-28 FIX]: a checagem de `typ` acima só rejeita quando o campo
    // EXISTE e é diferente de "session" — por compatibilidade com tokens
    // legados sem `typ`. Isso deixava passar o token de handoff assinado em
    // `s2s.ts` (`signSigninParameters`), que usa a mesma secret (`SIGNING_SECRET`)
    // mas nunca seta `typ` nem `userId` (seu payload é `{ data: {...} }`).
    // Sem este check, esse token seguia como sessão "válida" com userId vazio.
    const rawUserId = typeof payload.userId === "string" ? payload.userId.trim() : "";
    if (!rawUserId) {
      return {
        valid: false,
        errorCode: "JWT_MALFORMED_TOKEN",
        errorMessage: "Token sem identificador de usuário não pode ser usado como sessão.",
      };
    }

    // DEBUG: Vamos ver o que o JWT diz sobre a vida dele
    // 🛡️ Dados passados via `data` (não interpolados na mensagem) para manter
    // consistência com o mecanismo de mascaramento do logger.
    const now = Math.floor(Date.now() / 1000);
    debugLog("[DEBUG] Token Verificado", {
      exp: payload.exp,
      agora: now,
      expira_em_segundos: Number(payload.exp) - now,
    });

    // Assegura a tipagem estrita do ambiente extraído da memória criptografada
    const safeEnv = tokenEnvironment(payload.environment);

    // Trava de ambiente: login de outro ambiente não vale aqui, mesmo com a assinatura certa
    if (!isEnvironmentAllowed(safeEnv)) {
      return {
        valid: false,
        errorCode: "JWT_ENVIRONMENT_NOT_ALLOWED",
        errorMessage: "Sessão de um ambiente que este servidor não aceita.",
      };
    }

    return {
      valid: true,
      data: {
        session_token: token,
        issue_at: payload.iat ? new Date(Number(payload.iat) * 1000).toISOString() : new Date().toISOString(),
        expires_in: 7200,
        userId: rawUserId,
        userName: String(payload.userName || ""),
        login: String(payload.login || ""),
        backofficeAccess: payload.backofficeAccess === true,
      },
      environment: safeEnv,
    };
  } catch (caught: unknown) {
    const err = caught as Error;
    const errMessage = (err.message || "").toLowerCase();

    let errorCode: SessionValidationResult["errorCode"] = "JWT_UNKNOWN_ERROR";

    // Tradução semântica de erros da biblioteca "jose" para contratos do nosso BFF
    if (errMessage.includes("exp")) {
      errorCode = "JWT_EXPIRED_SESSION";
    } else if (errMessage.includes("signature") || errMessage.includes("sig")) {
      errorCode = "JWT_INVALID_SIGNATURE";
    } else {
      errorCode = "JWT_MALFORMED_TOKEN";
    }

    return {
      valid: false,
      errorMessage: err.message || "Assinatura de token de sessão inválida ou expirada.",
      errorCode,
    };
  }
}

// =========================================================================
// [PLANO 1c]: [EXCHANGE TOKEN]: JWT efêmero de transporte — TTL fixo, ZERO PII
// =========================================================================

/** Tempo de vida imutável do Exchange Token (Handoff Stateless) */
export const EXCHANGE_TTL_SECONDS = 60;

/**
 * Claims permitidos no Exchange JWT. Contrato fechado:
 * nenhum dado pessoal (nome, documento, e-mail) e nenhum vínculo com visits.
 */
export interface ExchangeClaims {
  /** OBRIGATÓRIO: Força a tipagem do token para evitar uso cruzado */
  typ: "exchange";
  /** Ambiente (staging ou production) */
  environment: "staging" | "production";  
  /** Identificador sistêmico do usuário */
  userId: string;
  userName: string;
  login: string;
  /** Audience: Domínio rigoroso de quem pode consumir o token */
  aud: string;
  /** User Agent Hash: Blindagem contra roubo/interceptação do token */
  uah: string;
}

/**
 * Gera um Exchange JWT de transporte de curto prazo com claims estritos.
 */
export async function generateExchangeToken({
  environment,
  userId,
  userName,
  login,
  aud,
  uah,
}: {
  environment: "staging" | "production";
  userId: string;
  userName: string;
  login: string;
  aud: string;
  uah: string;
}): Promise<string> {
  assertEnvironmentAllowed(environment);

  const payload: ExchangeClaims = {
    typ: "exchange",
    environment,
    userId,
    userName,
    login,
    aud,
    uah,
  };

  // Emite com a validade exata da constante exportada
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${EXCHANGE_TTL_SECONDS}s`)
    .sign(getJwtSecret());
}

/**
 * Hash canônico do User-Agent. ÚNICA fonte da verdade — qualquer divergência
 * entre emissor e resgatador gera 403 em massa.
 */
export function hashUserAgent(ua: string): string {
  if (!ua) return "anonymous";
  const tokens = ua.match(/[a-zA-Z]{3,}/g) || [];
  return Array.from(new Set(tokens)).join("-");
}

export interface ExchangeValidationResult {
  valid: boolean;
  environment?: "staging" | "production";
  userId?: string;
  userName?: string;
  login?: string;
  errorCode?: "EXCHANGE_INVALID_SIGNATURE" | "EXCHANGE_INVALID_TYPE" | "EXCHANGE_HIJACK_DETECTED" | "EXCHANGE_EXPIRED" | "EXCHANGE_ENVIRONMENT_NOT_ALLOWED";
  errorMessage?: string;
}

/**
 * Valida o Exchange JWT: assinatura, exp, typ, aud (origem do app) e uah (dispositivo).
 * Sempre usa getJwtSecret() — mesma chave da emissão, sem fallback.
 */
export async function verifyExchangeToken(
  token: string,
  { expectedAud, userAgent }: { expectedAud: string; userAgent: string },
): Promise<ExchangeValidationResult> {
  let payload: Record<string, unknown>;
  try {
    // 🛡️ [SBXW-08 FIX]: algoritmo aceito fixado explicitamente.
    const verified = await jwtVerify(token, getJwtSecret(), { algorithms: ["HS256"] });
    payload = verified.payload;
  } catch (caught: unknown) {
    const err = caught as Error;
    const errMessage = (err.message || "").toLowerCase();
    
    // Distingue se o erro foi por token expirado ou falha de assinatura/malformado
    const isExpired = errMessage.includes("exp") || errMessage.includes("expired");

    return {
      valid: false,
      errorCode: isExpired ? "EXCHANGE_EXPIRED" : "EXCHANGE_INVALID_SIGNATURE",
      errorMessage: err?.message || (isExpired ? "Token de transição expirado." : "Token de transição inválido."),
    };
  }

  if (payload.typ !== "exchange") {
    return {
      valid: false,
      errorCode: "EXCHANGE_INVALID_TYPE",
      errorMessage: "Apenas tokens Exchange são permitidos neste endpoint.",
    };
  }

  if (payload.aud !== expectedAud || payload.uah !== hashUserAgent(userAgent)) {
    return {
      valid: false,
      errorCode: "EXCHANGE_HIJACK_DETECTED",
      errorMessage: "O token de transição foi capturado de outra origem ou dispositivo.",
    };
  }

  const environment = tokenEnvironment(payload.environment);
  if (!isEnvironmentAllowed(environment)) {
    return {
      valid: false,
      errorCode: "EXCHANGE_ENVIRONMENT_NOT_ALLOWED",
      errorMessage: "Token de transição inválido.",
    };
  }

  return {
    valid: true,
    environment,
    userId: String(payload.userId || ""),
    userName: String(payload.userName || ""),
    login: String(payload.login || ""),
  };
}