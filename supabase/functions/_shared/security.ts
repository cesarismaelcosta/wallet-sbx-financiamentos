/**
 * @fileoverview Utilitários de Segurança Compartilhados (Zero-Trust & CORS Engine)
 * @path supabase/functions/_shared/security.ts
 *
 * ARQUITETURA DE SEGURANÇA E OPSEC:
 * Centraliza funções críticas de segurança cibernética e controle de acesso HTTP para as Edge Functions.
 * Mitiga vulnerabilidades de Open Redirect (CWE-601) e CORS Spoofing (CWE-942), garantindo
 * conformidade com a especificação W3C CORS para chamadas autenticadas com Cookies HttpOnly (`credentials: "true"`).
 *
 * REGRAS DE COMPATIBILIDADE DE ORIGEM (CORS ALLOWLIST):
 * 1. Padrão de Credenciais (Credentials Spec): Quando `Access-Control-Allow-Credentials: true` é usado,
 *    o navegador REJEITA estritamente o header `Access-Control-Allow-Origin: *`. O servidor DEVE
 *    retornar a string exata da origem que realizou a chamada (ex.: `https://id.lovable.app`).
 * 2. Desenvolvimento local: `localhost` e `127.0.0.1` NÃO são aceitos em homologação nem em produção.
 *    Só o projeto de DEV tem os dois na lista (diferença proposital entre os repositórios).
 * 3. Suporte Nativo ao Ecossistema Lovable: Libera subdomínios de `lovable.app`, `lovableproject.com` e `lovable.dev`.
 * 4. Suporte Nativo à Produção Superbid/sbX: Libera domínios corporativos (`superbid.net`).
 * 5. Domínio de produção da Wallet SBX (`servicosfinanceiros.sbxos.com`): libera `sbxos.com` e seus
 *    subdomínios. Sem ele, o próprio app em produção tinha as chamadas recusadas pelo CORS e a
 *    ponte /gate recusava a origem (GATE_ORIGIN_NOT_ALLOWED).
 *
 * IMPORTANTE: Não existe mais um modo "libera tudo" (wildcard "*"). Toda origem é validada
 * estritamente contra a lista única de domínios (`allowed-domains.ts`, a mesma do React). Domínio novo
 * entra lá (não reintroduza um wildcard).
 *
 * Histórico:
 * - 30/12/2026: `isWalletOrigin`, para a sessão do cookie valer só em chamada do nosso site (v211).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @version 4.3.0 (Lista única de domínios em allowed-domains.ts)
 */

import { debugLog } from "../_shared/logger.ts";
import { isAllowedDomain, isAllowedUrl, isProductionHost } from "./allowed-domains.ts";

/**
 * Produção: `FRONTEND_URL` no domínio da Wallet SBX (`sbxos.com`). Aí o Lovable sai da
 * lista: qualquer site em `*.lovable.app` poderia chamar a API pelo navegador do cliente e servir
 * de destino de redirecionamento. Sem `FRONTEND_URL` ou com outro domínio (homologação): entra.
 */
const isProductionFrontend = (() => {
  try {
    return isProductionHost(new URL(Deno.env.get("FRONTEND_URL") || "").hostname);
  } catch {
    return false;
  }
})();

/** Hostname na lista única (`allowed-domains.ts`), conforme o ambiente. */
const isDomainAllowed = (hostname: string): boolean => isAllowedDomain(hostname, isProductionFrontend);

/** Endereço de volta aceito neste ambiente: domínio da lista e `https`. */
export const isSafeReturnUrl = (url: URL): boolean => isAllowedUrl(url, isProductionFrontend);

/**
 * A chamada saiu do endereço da Wallet (`FRONTEND_URL`): mesma origem exata, não só o mesmo domínio principal. O navegador
 * preenche o `Origin`, e a página não consegue mudar. Sem `FRONTEND_URL` ou sem `Origin`: false.
 */
export const isWalletOrigin = (req: Request): boolean => {
  try {
    return req.headers.get("origin") === new URL(Deno.env.get("FRONTEND_URL") || "").origin;
  } catch {
    return false;
  }
};

/**
 * @function getSafeCorsOrigin
 * @description Prevenção contra falsificação de origem (CORS Spoofing) e adequação ao spec de Cookies HttpOnly.
 *              Garante que requisições AJAX/Fetch de origens conhecidas (Lovable, Superbid, sbX)
 *              tenham sua origem refletida exatamente como enviada pelo browser.
 *
 * @param {string | null} origin - O header 'Origin' (ou Referer) enviado pelo navegador.
 * @returns {string} A origem exata autorizada, ou string vazia se for rejeitada.
 */
export const getSafeCorsOrigin = (origin?: string | null): string => {
  // 1. Requisições sem header Origin (ex: cURL no terminal, Postman, chamadas Server-to-Server)
  if (!origin) return "";

  // 2. Bloqueio de origens "null" (geradas por iframes com sandbox restrito ou data URIs)
  if (origin === "null") return "";

  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname;

    // 3. Validação contra a Allowlist (Lovable e Domínios Corporativos)
    if (isDomainAllowed(hostname)) {
      // Retorna o origin completo com protocolo e porta (ex: "https://my-app.lovable.app")
      // Isso satisfaz o requisito do browser quando Access-Control-Allow-Credentials = true
      return origin;
    }

    debugLog(`🚨 [Security] CORS Spoofing bloqueado na EDGE para a origem: ${origin}`);
    return "";
  } catch (e) {
    // Retorna vazio em caso de URLs malformadas enviadas no header Origin
    return "";
  }
};

/**
 * @function getSafeRedirectUrl
 * @description Prevenção ativa contra Open Redirect (CWE-601).
 *              Garante que redirecionamentos automáticos via HTTP 302 ou chamadas de callback
 *              não sejam sequestrados por agentes maliciosos para domínios externos não autorizados.
 *
 * @param {string | null} url - A URL de retorno fornecida no payload da requisição ou query params.
 * @returns {string} - A URL original (se confiável), ou o path relativo higienizado (se suspeito).
 */
export const getSafeRedirectUrl = (url?: string | null): string => {
  if (!url) return "/";

  try {
    // Se for uma URL absoluta (iniciada por http:// ou https://)
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const parsed = new URL(url);
      
      if (isDomainAllowed(parsed.hostname)) {
        return url;
      }
      
      debugLog(`🚨 [Security] Open Redirect bloqueado na EDGE para o hostname: ${parsed.hostname}`);
      // Sanitiza convertendo para rota relativa interna
      return parsed.pathname + parsed.search; 
    }
  } catch (e) {
    // Ignora TypeError lançado por URLs inválidas
  }
  
  // Se for uma rota relativa válida iniciada por "/" (ex: "/produtos" ou "/accounts/signin")
  if (url.startsWith('/') && !url.startsWith('//')) {
    return url;
  }
  
  // Fallback padrão de segurança
  return "/";
};