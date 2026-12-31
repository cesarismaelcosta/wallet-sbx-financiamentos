/**
 * @fileoverview Edge Function: WALLET-SESSION — diz ao site se há alguém logado neste navegador e faz o "Sair"
 * @path supabase/functions/wallet-session/index.ts
 *
 * Só é chamada quando o site e a API estão no mesmo domínio principal (`USE_COOKIE`, `src/services/session.ts`). Aí o
 * login fica num cookie que o JavaScript não lê, e o site precisa perguntar ao servidor. Fora disso (login na aba), não é
 * chamada.
 *
 * - GET: sem login, ou com login falso ou vencido → `{ success, authenticated: false }`. Com login →
 *   `{ success, authenticated: true, user: { name, login, backoffice_access } }`, os mesmos três dados que o site lê do
 *   token no modo da aba. Nunca devolve o token, o código do usuário, o ambiente, documento ou contato.
 * - POST: apaga o cookie deste navegador. Não recebe corpo.
 *
 * Segurança:
 * - O endereço é público, como o das outras funções: qualquer um pode chamar, e sem o cookie a resposta é "não". Não
 *   recebe parâmetro, então ninguém pergunta por outra pessoa.
 * - Só o cookie vale aqui, e só em chamada do endereço da Wallet (`isWalletOrigin`): outro site ou subdomínio recebe
 *   "não" no GET e 403 no POST.
 * - Assinatura e validade conferidas por `verifySessionToken`. Não consulta o banco e não registra dado do login em log.
 * - `no-store`: a resposta não fica guardada em cache. Limite de 30 chamadas por minuto por IP (`registry.ts`).
 *
 * Quem chama: `src/services/cookie-session.ts`.
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-session` passa a se chamar `wallet-session` (v214).
 * - 30/12/2026: criação (v211).
 */

import { serve } from "../_shared/deps/http.ts";
import { withSecurity } from "../_shared/server.ts";
import { verifySessionToken } from "../_shared/jwt.ts";
import { isWalletOrigin } from "../_shared/security.ts";
import { expiredSessionCookie, readSessionCookie } from "../_shared/session-cookie.ts";

const NO_STORE = { "Cache-Control": "no-store" };

serve(
  withSecurity("wallet-session", async (req: Request) => {
    const fromWallet = isWalletOrigin(req);

    if (req.method === "POST") {
      if (!fromWallet) return { status: 403, data: { success: false, code: "FORBIDDEN" }, headers: NO_STORE };
      return { status: 200, data: { success: true }, headers: { ...NO_STORE, "Set-Cookie": expiredSessionCookie() } };
    }

    const token = fromWallet ? readSessionCookie(req) : "";
    const session = token ? await verifySessionToken(token) : null;
    if (!session?.valid || !session.data) {
      return { status: 200, data: { success: true, authenticated: false }, headers: NO_STORE };
    }
    const { userName, login, backofficeAccess } = session.data;
    return {
      status: 200,
      data: { success: true, authenticated: true, user: { name: userName, login, backoffice_access: backofficeAccess === true } },
      headers: NO_STORE,
    };
  }),
);
