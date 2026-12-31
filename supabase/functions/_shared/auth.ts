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
 * 4. Cookie só do nosso site: a sessão do cookie vale apenas em chamada vinda do endereço da Wallet (`isWalletOrigin`).
 *    O navegador manda o cookie também quando a chamada parte de outro subdomínio da empresa; nesse caso ele é ignorado.
 *
 * Histórico:
 * - 30/12/2026: cookie só vale em chamada do endereço da Wallet; o contexto diz de onde veio a sessão e o login (v211).
 * - 25/12/2026: volta de comentário antigo que tinha saído, com a regra atual (v111). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @version 4.2.0 (Chave pública não é sessão, reconhecida pelo conteúdo)
 */

import { verifySessionToken } from "./jwt.ts";
import { debugLog } from "./logger.ts";
import { isWalletOrigin } from "./security.ts";
import { readSessionCookie } from "./session-cookie.ts";

/**
 * A chave do `Authorization` é a chave pública do projeto (`sb_publishable_`), e não uma sessão.
 * Só a chave nova é reconhecida: a antiga (anon, JWT) foi descontinuada pelo Supabase e o front
 * não a envia mais (`src/lib/supabase-public-key.ts`). A sessão é validada por `verifySessionToken`.
 */
function isProjectPublicKey(token: string): boolean {
  return token.startsWith("sb_publishable_");
}

export interface AuthContext {
  session_token: string;
  user_id: string;
  /** Login de usuário da Superbid, de dentro do token assinado. */
  login: string;
  environment: "staging" | "production";
  /** De onde veio a sessão: cabeçalho (login na aba) ou cookie (site e API no mesmo domínio). */
  source: "header" | "cookie";
}

/**
 * Valida a sessão do usuário pelo token enviado na requisição, só pela assinatura (não consulta o banco).
 *
 * @param req - Objeto de requisição HTTP original.
 * @returns Token de sessão, usuário e ambiente, lidos de dentro do token.
 * @throws {Error} UNAUTHORIZED (sem token) ou SESSION_EXPIRED (token inválido ou vencido), no começo da mensagem.
 */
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

  // Nome exato do cookie: ver `readSessionCookie`. Chamada de outro endereço: o cookie é ignorado (item 4 do topo)
  const source: AuthContext["source"] = jwtToken ? "header" : "cookie";
  if (!jwtToken && isWalletOrigin(req)) jwtToken = readSessionCookie(req);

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
    login: result.data.login,
    environment: safeEnv,
    source,
  };
}