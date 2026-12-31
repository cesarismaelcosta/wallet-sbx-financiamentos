/**
 * @fileoverview Cookie da sessão do cliente: nome, gravação, leitura e saída, num lugar só
 * @path supabase/functions/_shared/session-cookie.ts
 *
 * Usado só quando o site e a API estão no mesmo domínio principal (`USE_COOKIE`, `src/services/session.ts`). O valor é o
 * token de sessão assinado (`jwt.ts`), que vale 2 horas.
 *
 * - `HttpOnly`: o JavaScript da página não lê o cookie.
 * - `Secure`: só vai por https.
 * - `SameSite=Lax`: outro domínio não manda o cookie. Um subdomínio nosso manda; por isso a sessão do cookie só vale em
 *   chamada do endereço da Wallet (`isWalletOrigin`, `security.ts`).
 * - Sem `Domain`: só volta para o endereço da API que o gravou.
 *
 * Quem usa: `_shared/auth.ts` (lê), `sbx-auth` e `sbx-auth-exchange` (gravam) e `wallet-session` (lê e apaga).
 * A `financial-gateway-gate` grava com os mesmos atributos.
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-session` passa a se chamar `wallet-session` (v214).
 * - 30/12/2026: criação (v211).
 */

/** Nome do cookie de sessão. */
const COOKIE_NAME = "session_token";
const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";

/** Valor do `Set-Cookie` que grava a sessão. */
export const sessionCookie = (token: string): string => `${COOKIE_NAME}=${token}; ${ATTRIBUTES}`;

/** Valor do `Set-Cookie` que apaga a sessão ("Sair"). */
export const expiredSessionCookie = (): string => `${COOKIE_NAME}=; ${ATTRIBUTES}; Max-Age=0`;

/**
 * Token que veio no cookie, ou vazio.
 * 🛡️ [SBXW-32 FIX]: compara o nome exato depois de separar por ";". Procurar só o fim do nome aceitaria um cookie como
 * "evil_session_token=X" e permitiria fixar uma sessão.
 */
export function readSessionCookie(req: Request): string {
  const pair = (req.headers.get("cookie") || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return pair ? pair.slice(COOKIE_NAME.length + 1) : "";
}
