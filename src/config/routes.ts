/**
 * @fileoverview Rotas centralizadas do Frontend
 * @path src/config/routes.ts
 *
 * Espelha supabase/functions/_shared/app-routes.ts (mesmos valores, lado
 * frontend). O frontend tinha cópias soltas dos mesmos literais ("/produtos",
 * "/accounts/signin", "/") espalhadas em vários arquivos -- o mesmo problema
 * que motivou o `_shared/app-routes.ts` no backend (o rename sbxpay -> produtos
 * deixou uma cópia esquecida em pelo menos uma Edge Function).
 *
 * Histórico:
 * - 25/12/2026: `appPath` veio de src/routes/gate.ts, para uso geral, e bloqueia endereço que começa com `//` (v118).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

/** Raiz do site -- redireciona pra HOME_ROUTE (ver src/routes/index.tsx). */
export const ROOT_ROUTE = "/";

/** Rota padrão de destino após login/handoff quando não há jornada específica sendo restaurada. */
export const HOME_ROUTE = "/produtos";

/** Rota de login, usada como fallback quando a sessão está ausente, expirada ou inválida. */
export const SIGNIN_ROUTE = "/accounts/signin";

/**
 * Monta a URL de login com `redirect_uri` codificado -- padrão repetido em
 * vários lugares (gateway.ts, financialGatewayGate.tsx, produtos.offer.lazy.tsx).
 */
export function buildSigninRedirect(currentPath: string): string {
  return `${SIGNIN_ROUTE}?redirect_uri=${encodeURIComponent(currentPath)}`;
}

/**
 * Só o caminho (com a query) de um endereço: a navegação fica sempre no app. Junta as barras do começo em uma só,
 * porque `//site.com` seria lido pelo navegador como outro domínio.
 */
export function appPath(url: string): string {
  const parsed = new URL(url, window.location.origin);
  return `/${parsed.pathname.replace(/^\/+/, "")}${parsed.search}${parsed.hash}`;
}

/**
 * Domínios de parceiros que podem postar na ponte `/gate` (inclui subdomínios,
 * ex.: www.superbid.net). O próprio app não entra aqui: a ponte aceita o domínio
 * em que está rodando (dev, homol, produção) automaticamente. Lista única do app e das funções.
 */
export { PARTNER_DOMAINS as PARTNER_ORIGIN_DOMAINS } from "../../supabase/functions/_shared/allowed-domains";

/**
 * Login e cadastro da conta na Superbid (páginas da própria Superbid, abertas em outra aba):
 * botão "Consultar a conta" / "Consultar ou abrir conta" da home e "abrir conta" do cabeçalho
 * sem login. Endereços copiados da tela de login da Superbid (link "Criar conta").
 */
export const SUPERBID_SIGNIN_URL =
  "https://accounts.superbid.net/signin?response_type=token&client_id=dzqC3VodSoXukD45BQKg3NQU6-faststore&redirect_uri=https://www.superbid.net/&authorization_uri=https://www.superbid.net/authorization/&language=pt-BR&portal_id=2&hostName=Superbid%20BR";
export const SUPERBID_SIGNUP_URL =
  "https://accounts.superbid.net/signup?response_type=token&client_id=dzqC3VodSoXukD45BQKg3NQU6-faststore&redirect_uri=https://www.superbid.net/&authorization_uri=https://www.superbid.net/authorization/&language=pt-BR&portal_id=2";
