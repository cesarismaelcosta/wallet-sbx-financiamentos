/**
 * @fileoverview O que a tela padrão de erro mostra para cada erro da jornada (título, texto e detalhe)
 * @path src/features/financial-hub/components/shared/error-view.ts
 *
 * Usado pelo `FinancialHubLayout` (erro ao abrir a jornada e evento "app-error" dos passos), junto com o
 * `ErrorCountdown`. Regra (AGENTS.md, seção 8): o cliente lê um texto claro; o código técnico vai entre parênteses.
 * - Erro com código do servidor e texto para o cliente (sessão, oferta, permissão, regra de valor): só o texto.
 * - Demais erros com código (rede, tempo, servidor fora): o texto e o código no detalhe.
 * - Erro do próprio navegador (sem código): nunca o texto dele, que é técnico e em inglês; texto padrão e o nome do erro.
 *
 * Histórico:
 * - 28/12/2026: criação. Antes o texto do erro ia direto para a tela.
 */

/** Texto da indisponibilidade, o mesmo do servidor (`UNAVAILABLE_MESSAGE`, `_shared/customer-error.ts`). */
export const UNAVAILABLE_MESSAGE = "Serviço indisponível no momento. Tente novamente em alguns instantes.";

/** Erro que chega à tela da jornada: do gateway (com `code`) ou um `Error` comum do navegador. */
export interface JourneyError {
  code?: string;
  message?: string;
  name?: string;
  fallback_url?: string;
}

/** Título por código; os demais usam o título padrão do `ErrorCountdown`. */
const TITLES: Record<string, string> = {
  SESSION_EXPIRED: "Sessão Expirada",
  INVALID_RELATIONSHIP: "Acesso Restrito",
  OFFER_NOT_FOUND: "Oferta Indisponível",
  OFFER_NOT_AVAILABLE: "Oferta Indisponível",
};

/** Códigos em que o texto do servidor já explica tudo ao cliente: sem o código entre parênteses. */
const SELF_EXPLAINED = new Set([...Object.keys(TITLES), "UNAUTHORIZED", "PROFILE_UNAVAILABLE", "BUSINESS_ERROR"]);

/** Título, texto e detalhe da tela padrão para o erro. */
export function errorView(error: JourneyError): { title?: string; message: string; detail?: string } {
  if (!error.code) return { message: UNAVAILABLE_MESSAGE, detail: error.name || "UNEXPECTED_ERROR" };
  return {
    title: TITLES[error.code],
    message: error.message || UNAVAILABLE_MESSAGE,
    detail: SELF_EXPLAINED.has(error.code) ? undefined : error.code,
  };
}
