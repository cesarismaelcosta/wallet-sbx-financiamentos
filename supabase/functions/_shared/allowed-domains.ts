/**
 * @fileoverview Domínios aceitos pelo app: ÚNICA lista, lida pelo React e pelas Edge Functions
 * @path supabase/functions/_shared/allowed-domains.ts
 *
 * Fica em `_shared` porque a publicação das funções só leva `supabase/functions`; o React importa daqui
 * (como o `alert-catalog.ts`). Só nomes de domínio: nada de segredo, e nada de `Deno` neste arquivo.
 *
 * Quem usa:
 * - `_shared/security.ts`: quem pode chamar as funções (CORS) e para onde elas redirecionam;
 * - `screening-financing`: volta do login da Superbid no Screening;
 * - `src/routes/financialGatewayGate.tsx`: para onde a página de erro do gate volta;
 * - `src/config/routes.ts` (ponte `/gate`) e `financial-gateway-gate`: parceiros.
 *
 * Mudou um domínio: publicar o site e as funções.
 *
 * `localhost` e `127.0.0.1`: só o repositório de DEV tem os dois em `DEV_DOMAIN_SUFFIXES` (diferença
 * proposital; não copiar a lista de um para o outro). Homologação e produção não aceitam.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

/** Domínios da empresa: valem em todos os ambientes. */
export const CORPORATE_DOMAIN_SUFFIXES = [
  "superbid.net",
  // Wallet SBX em produção (servicosfinanceiros.sbxos.com)
  "sbxos.com",
];

/** Lovable (previews e site publicado): só fora de produção. */
export const DEV_DOMAIN_SUFFIXES = ["lovable.app", "lovableproject.com", "lovable.dev", "localhost", "127.0.0.1"];

/** Parceiros que podem postar na ponte `/gate`. O domínio do próprio app entra sozinho. */
export const PARTNER_DOMAINS = ["superbid.net"];

/** Domínio da Wallet SBX em produção. */
const PRODUCTION_DOMAIN = "sbxos.com";

/** O hostname é um dos domínios ou subdomínio de um deles. */
export const matchesDomain = (hostname: string, domains: string[]): boolean =>
  domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));

/** O endereço é o da produção: o Lovable sai da lista. */
export const isProductionHost = (hostname: string): boolean => matchesDomain(hostname, [PRODUCTION_DOMAIN]);

/** Domínio aceito no ambiente. */
export const isAllowedDomain = (hostname: string, production: boolean): boolean =>
  matchesDomain(hostname, production ? CORPORATE_DOMAIN_SUFFIXES : [...DEV_DOMAIN_SUFFIXES, ...CORPORATE_DOMAIN_SUFFIXES]);

/** Endereço de volta aceito: domínio da lista, em `https` (`http` só no computador do desenvolvedor, em DEV). */
export const isAllowedUrl = (url: URL, production: boolean): boolean => {
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  return (url.protocol === "https:" || (url.protocol === "http:" && local)) && isAllowedDomain(url.hostname, production);
};
