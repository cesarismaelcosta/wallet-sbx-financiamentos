/**
 * @fileoverview Serviço de Autenticação e Hidratação de Sessão (auth.ts)
 * @module Features/FinancialHub/Auth
 * @path src/services/auth.ts
 *
 * ============================================================================
 * [ARQUITETURA & CLEAN ARCHITECTURE: O PADRÃO COFRE DE AUTENTICAÇÃO]
 * ============================================================================
 * Este módulo atua como o cliente HTTP de borda para a Edge Function `sbx-auth`.
 *
 * [MUDANÇAS v3.0.0 - SIGNED STATE HANDOFF]:
 * A extração insegura de `visit_id` da URL foi removida. O Frontend agora apenas
 * repassa o `handoff_token` criptografado para o Backend. É o Backend quem
 * abre o cofre, lê a intenção segura, e devolve a `final_redirect_url` blindada.
 *
 * Histórico:
 * - 30/12/2026: login por cookie: avisa o servidor, que não devolve o token (v211).
 * - 25/12/2026: volta de comentário antigo que tinha saído; caminho do arquivo no cabeçalho (v110). Nada muda na tela.
 */

import { sessionModeField, setSessionToken, USE_COOKIE } from "@/services/session";
import { publicKeyHeaders } from "@/lib/supabase-public-key";

/**
 * Autentica o usuário contra o ecossistema Superbid através do proxy de borda.
 * Nunca lança erro: falha de login ou de rede volta com `success: false`, código, mensagem e o que a tela deve fazer.
 *
 * @param {string} user - Identificador de acesso (E-mail ou Documento/CPF-CNPJ).
 * @param {string} pass - Senha de credenciamento do usuário.
 * @param {"staging" | "production"} environment - Alvo de infraestrutura upstream.
 * @param {string} handoffToken - Token assinado com a intenção de antes do login; vai para o Backend como veio.
 * @returns {Promise<{
 *   success: boolean,
 *   session_token?: string | null,
 *   userId?: string,
 *   user_profile?: any,
 *   initial_visit?: any, // com a final_redirect_url
 *   code?: string,
 *   message?: string,
 *   action?: "show_inline_error" | "show_banner_error" | "redirect",
 *   redirect_path?: string
 * }>} Contrato normalizado de resposta contendo o resultado da transação de sessão.
 */
export const autenticateWalletsbX = async (
  user: string,
  pass: string,
  environment: "staging" | "production" = "staging",
  handoffToken?: string | null, // ✨ INJEÇÃO: Passaporte Criptografado
) => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;

  try {
    // -----------------------------------------------------------------------
    // [NETWORK LAYER]: Handshake com a Edge Function de Autenticação (sbx-auth)
    // -----------------------------------------------------------------------
    const response = await fetch(`${supabaseUrl}/functions/v1/sbx-auth`, {
      method: "POST",
      credentials: USE_COOKIE ? "include" : "omit",
      headers: {
        "Content-Type": "application/json",
        ...publicKeyHeaders(),
      },
      body: JSON.stringify({
        username: user,
        password: pass,
        environment: environment,
        handoff_token: handoffToken || undefined, // ✨ Manda o cofre lacrado
        ...sessionModeField(),
      }),
    });

    // ---------------------------------------------------------------------------
    // [PIPELINE DE VALIDAÇÃO]: Análise de Integridade e Contrato de Resposta
    // ---------------------------------------------------------------------------
    if (response.ok) {
      const data = await response.json();
      const payload = data.data || data;

      if (payload.session_token || USE_COOKIE) {
        try {
          setSessionToken(payload.session_token);
        } catch (err) {
          console.warn("[auth.ts] Falha não bloqueante ao processar metadados temporais da sessão:", err);
        }

        return {
          success: true,
          session_token: payload.session_token || null,
          userId: payload.userId,
          user_profile: payload.user_profile,
          initial_visit: payload.initial_visit, // ✨ Contém final_redirect_url devolvida pelo Orquestrador!
        };
      } else {
        console.error(
          "[auth.ts] Proxy validado com sucesso (200), mas o token de sessão está ausente na resposta:",
          data,
        );
        return {
          success: false,
          code: "SESSION_TOKEN_MISSING",
          message: "Token de sessão ausente na resposta do servidor.",
          action: "show_banner_error",
        };
      }
    } else {
      const errorData = await response.json().catch(() => ({}));
      const errorPayload = errorData.data || errorData;

      return {
        success: false,
        code: errorPayload.code || "AUTH_FAILED",
        message: errorPayload.message || "Ocorreu um erro ao processar a autenticação.",
        action: errorPayload.action || "show_banner_error",
        redirect_path: errorPayload.redirect_path,
      };
    }
  } catch (error) {
    console.error("[auth.ts] Erro crítico de rede na comunicação com o Proxy de Autenticação:", error);
    return {
      success: false,
      code: "NETWORK_ERROR",
      message: "Erro de rede ao contatar o servidor interno de autenticação. Verifique sua conexão.",
      action: "show_banner_error",
    };
  }
};
