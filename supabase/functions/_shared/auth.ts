/**
 * @fileoverview Utilitário de Autenticação Compartilhado (Stateless Gatekeeper)
 * @path supabase/functions/_shared/auth.ts
 *
 * ============================================================================
 * [ARQUITETURA DE SEGURANÇA E CONTEXTO]
 * ============================================================================
 * Gatekeeper responsável por extrair e validar a sessão de forma 100% em memória:
 * 1. Extração Híbrida: Lê o token enviado via Header (`x-session-token` ou `Authorization`), 
 *    ou via Cookie HttpOnly (`session_token`), garantindo compatibilidade total com 
 *    o ambiente de desenvolvimento (Lovable) e Produção. O `Authorization: Bearer` com a chave
 *    pública do projeto (enviada em toda chamada) não é sessão e é ignorado (`isProjectPublicKey`):
 *    sem sessão, a resposta é `UNAUTHORIZED` (sem login), não `SESSION_EXPIRED`.
 * 2. Validação Criptográfica Stateless: Verifica a assinatura do JWT localmente 
 *    via `jwt.ts`, eliminando completamente consultas à tabela SSOT (`session_tokens`).
 * 3. Selo de Ambiente Protegido: Retorna o `environment` blindado dentro do token, 
 *    impedindo adulterações por query params.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @version 4.2.0 (Chave pública não é sessão, reconhecida pelo conteúdo)
 */

import { verifySessionToken } from "./jwt.ts";
import { debugLog } from "./logger.ts";

/**
 * A chave do `Authorization` é a chave pública do projeto, e não uma sessão: chave `sb_publishable_`
 * ou JWT do Supabase com `role` "anon" (lido sem validar a assinatura, só para descartar; a sessão
 * continua validada por `verifySessionToken`).
 */
function isProjectPublicKey(token: string): boolean {
  if (token === Deno.env.get("SUPABASE_ANON_KEY") || token.startsWith("sb_publishable_")) return true;
  try {
    const payloadPart = token.split(".")[1];
    if (!payloadPart) return false;
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)));
    return payload?.role === "anon";
  } catch {
    return false;
  }
}

export interface AuthContext {
  session_token: string;
  user_id: string;
  environment: "staging" | "production";
}

export async function validateRequest(req: Request): Promise<AuthContext> {
  // -----------------------------------------------------------------------
  // FASE 1: EXTRAÇÃO HÍBRIDA DO TOKEN DE SESSÃO
  // Ordem de prioridade mantida do seu original:
  // 1. Header x-session-token (DEV/Lovable)
  // 2. Header Authorization Bearer
  // 3. Cookie HttpOnly session_token (PROD)
  // -----------------------------------------------------------------------
  let jwtToken = req.headers.get("x-session-token");

  if (!jwtToken) {
    const authHeader = req.headers.get("authorization");
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      const bearerToken = authHeader.split(" ")[1];
      // A chave pública do projeto vai em toda chamada e não é sessão: ignorada
      if (bearerToken && !isProjectPublicKey(bearerToken)) {
        jwtToken = bearerToken;
      }
    }
  }

  if (!jwtToken) {
    const cookieHeader = req.headers.get("cookie") || "";
    // 🛡️ [SBXW-32 FIX]: Extração ancorada por nome exato do cookie. A regex
    // anterior (/session_token=([^;]+)/) casava com QUALQUER cookie cujo nome
    // terminasse em "session_token" (ex.: "evil_session_token=X"), permitindo
    // fixação de sessão se esse cookie aparecesse antes do legítimo. Agora
    // comparamos o nome exato após separar por ";".
    const sessionCookie = cookieHeader
      .split(";")
      .map((pair) => pair.trim())
      .find((pair) => pair.startsWith("session_token="));
    if (sessionCookie) {
      jwtToken = sessionCookie.slice("session_token=".length);
    }
  }

  if (!jwtToken) {
    debugLog("[Auth] Bloqueio: Nenhum token de sessão fornecido na requisição.");
    throw new Error("UNAUTHORIZED: Token de sessão não encontrado (Header x-session-token ou Cookie session_token ausentes).");
  }

  // -----------------------------------------------------------------------
  // FASE 2: VALIDAÇÃO CRIPTOGRÁFICA STATELESS (100% em Memória)
  // Substitui a ida ao Supabase por decodificação local segura via jose.
  // -----------------------------------------------------------------------
  const result = await verifySessionToken(jwtToken);

  if (!result.valid || !result.data) {
    debugLog(`[Auth] Bloqueio JWT: ${result.errorMessage} (${result.errorCode})`);
    throw new Error(`SESSION_EXPIRED: Assinatura do token de sessão é inválida ou expirou.`);
  }

  const safeEnv = result.environment === "production" ? "production" : "staging";

  return {
    session_token: result.data.session_token,
    user_id: result.data.userId,
    environment: safeEnv,
  };
}