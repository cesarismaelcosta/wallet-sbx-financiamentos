/**
 * @fileoverview Texto e código de erro que podem ir para o cliente
 * @path supabase/functions/_shared/customer-error.ts
 *
 * Separa o erro escrito para o cliente (regra de valor, oferta, sessão) do erro técnico (banco, HTTP, parceiro,
 * configuração). O técnico vira a mensagem de indisponibilidade; o original fica só no log interno.
 * Usado por: financial-gateway (`index.ts`, `simulation-handler.ts`), orchestrator e orchestrator-configs.
 *
 * Histórico:
 * - 28/12/2026: criação. Antes o texto de qualquer erro ia na resposta, inclusive o prefixo `BUSINESS_ERROR:`, o nome
 *   do parceiro e mensagens do banco.
 */

/** Mensagem da indisponibilidade, a mesma do limite de uso (`_shared/server.ts`) e das telas (`error-view.ts`). */
export const UNAVAILABLE_MESSAGE = "Serviço indisponível no momento. Tente novamente em alguns instantes.";

/** Prefixo dos erros de regra de negócio (ex.: `simulation-bounds.ts`): o texto depois dele é para o cliente. */
const BUSINESS_PREFIX = "BUSINESS_ERROR:";

/** Marcas de um erro escrito para o cliente. */
type CustomerFacingError = Error & {
  /** Código já definido por quem tratou o erro (a mensagem também já é para o cliente). */
  errorCode?: string;
  /** Validação da FlowCredi (`businessError`, `flowcredi-service.ts`). */
  flowBusiness?: boolean;
  /** Falha do parceiro com a mensagem já trocada (`sendLead`, `flowcredi-service.ts`). */
  customerMessage?: boolean;
};

/** Código e mensagem para a resposta. `technical`: o erro não era para o cliente (quem chama grava no log). */
export function customerError(caught: unknown): { code: string; message: string; technical: boolean } {
  const err = caught as CustomerFacingError | null | undefined;
  const message = String(err?.message ?? "");
  if (message && err?.errorCode) return { code: err.errorCode, message, technical: false };
  if (message && (err?.flowBusiness || err?.customerMessage)) return { code: "BUSINESS_ERROR", message, technical: false };
  if (message.startsWith(BUSINESS_PREFIX)) {
    return { code: "BUSINESS_ERROR", message: message.slice(BUSINESS_PREFIX.length).trim(), technical: false };
  }
  return { code: "SERVICE_UNAVAILABLE", message: UNAVAILABLE_MESSAGE, technical: true };
}
