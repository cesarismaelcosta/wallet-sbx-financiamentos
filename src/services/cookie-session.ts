/**
 * @fileoverview Serviço: sessão do cliente no login por cookie (Edge Function `wallet-session`)
 * @path src/services/cookie-session.ts
 *
 * Só no login por cookie (`USE_COOKIE`, `session.ts`), em que o JavaScript não lê o login:
 * - `fetchCookieSession`: pergunta ao servidor se há alguém logado neste navegador. Uma falha (rede, servidor fora) é
 *   tentada mais uma vez; falhando de novo, a página abre como quem não entrou. Nada é apagado.
 * - `signOutCookieSession`: "Sair". Apaga o cookie, o que vale para todas as abas do navegador.
 *
 * A saída fica anotada na aba até o servidor confirmar: o "Sair" recarrega a página, e a página nova confirma a saída
 * antes de perguntar quem está logado. Sem isso, ela poderia abrir ainda com o nome da pessoa.
 *
 * Quem usa: `FinancialAuthContext.tsx`.
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-session` passa a se chamar `wallet-session` (v214).
 * - 30/12/2026: criação (v211).
 */

import { publicKeyHeaders } from "@/lib/supabase-public-key";
import { SIGN_OUT_PENDING_KEY } from "@/services/session";

/** O que o cabeçalho mostra de quem está logado: os mesmos três dados do token no modo da aba. */
export interface CookieSessionUser {
  name: string;
  login: string;
  backofficeAccess: boolean;
}

/** Chama a `wallet-session`, com o cookie. `keepalive`: a saída termina mesmo com a página recarregando. */
const callSession = (method: "GET" | "POST") =>
  fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/wallet-session`, {
    method,
    credentials: "include",
    cache: "no-store",
    keepalive: method === "POST",
    signal: AbortSignal.timeout(6000),
    headers: publicKeyHeaders(),
  });

/** Apaga o cookie no servidor. Na falha, a saída continua anotada e é pedida de novo na próxima página desta aba. */
export async function signOutCookieSession(): Promise<void> {
  sessionStorage.setItem(SIGN_OUT_PENDING_KEY, "1");
  try {
    const response = await callSession("POST");
    if (response.ok) sessionStorage.removeItem(SIGN_OUT_PENDING_KEY);
  } catch {
    // Sem rede: fica anotada
  }
}

/** Quem está logado neste navegador, ou null. */
export async function fetchCookieSession(): Promise<CookieSessionUser | null> {
  if (sessionStorage.getItem(SIGN_OUT_PENDING_KEY)) {
    await signOutCookieSession();
    return null;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await callSession("GET");
      if (!response.ok) continue;
      const body = (await response.json()) as {
        authenticated?: boolean;
        user?: { name?: string; login?: string; backoffice_access?: boolean };
      };
      if (!body.authenticated) return null;
      return { name: body.user?.name ?? "", login: body.user?.login ?? "", backofficeAccess: body.user?.backoffice_access === true };
    } catch {
      // Tenta mais uma vez
    }
  }
  return null;
}
