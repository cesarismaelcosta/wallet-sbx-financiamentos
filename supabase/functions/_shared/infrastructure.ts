/**
 * @fileoverview INFRAESTRUTURA DE DADOS (sbX Core)
 * ============================================================================
 * Módulo de Telemetria e Captura de Ambiente.
 * ============================================================================
 * Centraliza a extração de metadados, geolocalização e identificação de 
 * dispositivo. Opera como uma "Fonte da Verdade" (Single Source of Truth) para
 * telemetria em todo o ecossistema sbX.
 * 
 * [RESPONSABILIDADES]:
 * 1. Sanitização: Normaliza headers de requisição vindos de CDNs, Proxies e Supabase Edge.
 * 2. Fingerprinting: Gera a assinatura básica para identificar o contexto da requisição.
 * 3. Resiliência: Implementa fallback de IP-API com tratamento estrito de IPs locais/loopback.
 * 4. Geo (decisão 2026-11-29): a ideia era gravar o país do `cf-ipcountry`, com cidade e estado "N/A".
 *    [CORREÇÃO 2026-12-16] Nas Edge Functions o `cf-ipcountry` NÃO chega: diagnóstico no
 *    orchestrator de homologação mostrou só `cf-connecting-ip`, `cf-ray`, `cf-visitor`, `cf-worker`,
 *    `cf-ew-via` e `x-forwarded-*` (navegador e chamada interna). A Cloudflare do Supabase calcula a
 *    localização (aparece nos logs de borda), mas não repassa à função. Resultado: desde 2026-11-29
 *    18:39 as visitas, simulações e consentimentos gravam país "N/A" (antes vinha do ip-api).
 *    No BANCO (PostgREST, ex.: RPC `log_access_event` chamada pelo navegador) o `cf-ipcountry` chega
 *    e o país é gravado certo; o teste de 2026-09-17 citado abaixo foi feito lá, não nas funções.
 *    Opções sem custo avaliadas (nenhuma aplicada): IPinfo Lite (só país, uso comercial permitido,
 *    CC BY-SA 4.0, consulta online ou base no banco) ou, na produção nova, a localização da
 *    Cloudflare da Superbid lida pelo servidor do React e repassada assinada às funções.
 *    A consulta ao ip-api.com ficou COMENTADA (`resolveGeoFallback`, abaixo): o plano gratuito
 *    NÃO PODE SER USADO COMERCIALMENTE (termos do ip-api: só uso não comercial), só funciona por
 *    HTTP (o IP do cliente trafega sem criptografia) e limita 45 consultas/min por IP de saída
 *    (compartilhado no Supabase); além disso travava as telas quando não respondia.
 *    RESSALVA: cidade e estado (auditoria) exigem um serviço de geolocalização PAGO (ex.: ip-api
 *    Pro, ipinfo) ou a base MaxMind GeoLite2 local; a avaliar. Para religar, trocar a URL pela do
 *    serviço contratado e descomentar.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Claude
 */

import type { OriginDetails } from "./types.ts";
import { verifySignedClientIp } from "./client-ip.ts";

// [DESATIVADO 2026-11-29] ip-api.com: o plano gratuito não pode ser usado comercialmente (ver
// cabeçalho, item 4). Mantido comentado para referência, junto com `resolveGeoFallback`.
// // Timeout do fallback de geo (ip-api.com). [2026-11-29] Era 10 s (decisão de 2026-09-15): acima
// // do limite da tela (8 s, `TIMEOUT_FAST`), então quando o ip-api não respondia a tela desistia
// // (ex.: "Tentar novamente" na home sem login). Agora: tenta e, sem resposta, segue sem cidade/estado.
// const GEO_TIMEOUT_MS = 2_000;
//
// // Depois de uma falha (sem resposta, resposta vazia ou recusa), as próximas consultas desta
// // instância não vão ao ip-api por este tempo: seguem sem cidade/estado na hora.
// const GEO_PAUSE_AFTER_FAILURE_MS = 60_000;
// let geoPausedUntil = 0;
//
// // Cache das respostas boas por IP (menos consultas ao limite de 45/min do plano gratuito)
// const GEO_CACHE_TTL_MS = 60 * 60 * 1000;
// const GEO_CACHE_MAX = 500;
// const geoCache = new Map<string, { value: { country: string; state: string; city: string }; expiresAt: number }>();

/**
 * @function parseUserAgent
 * @description Extrai Sistema Operacional e Dispositivo básico do cabeçalho da requisição.
 * @param {string} ua - String do User-Agent enviada pelo navegador/cliente.
 * @returns {{ os: string, device: string }} - Objeto normalizado com SO e Tipo de Dispositivo.
 */
export function parseUserAgent(ua: string) {
  const os = ua.includes("Windows") ? "Windows"
    : ua.includes("Mac") ? "MacOS"
    : ua.includes("Android") ? "Android"
    : ua.includes("iPhone") ? "iOS"
    : "Linux/Other";
  
  const device = ua.includes("Mobi") ? "Mobile" : "Desktop";
  
  return { os, device };
}

/**
 * @function captureInfrastructure
 * @description Captura telemetria e geolocalização do lead com sistema de Fallback.
 * @description Opera como um motor de "Context Awareness", essencial para segurança 
 * de sessão e prevenção de Session Hijacking.
 * 
 * @param {Request} req - Objeto de requisição HTTP original.
 * @returns {Promise<OriginDetails>} - Snapshot completo da infraestrutura do cliente.
 */
/**
 * @function captureInfrastructureSync
 * @description Mesma extração de IP/UA/geo de sempre, mas SEM o fallback
 * externo (ip-api.com) — instantâneo, seguro para rodar antes de uma escrita
 * que não deve ficar presa esperando um serviço de terceiro. `geoPending`
 * indica se ainda falta rodar `resolveGeoFallback` (a CDN não mandou geo e o
 * IP não é local) para completar country/state/city depois.
 */
export function captureInfrastructureSync(
  req: Request,
  trustedClientIp: string | null = null,
): OriginDetails & { geoPending: boolean } {
  const ua = req.headers.get("user-agent") || "";

  /**
   * IP:
   * 🛡️ [SBXW-17 FIX]: `cf-connecting-ip` vem primeiro porque é definido pela
   * borda Cloudflare e não pode ser falsificado pelo cliente. A ordem antiga
   * priorizava `x-client-ip` (header comum, sem autenticação alguma) — em uma
   * requisição direta de um cliente externo, qualquer um podia forjar esse
   * header. [2026-10-01]: o `x-client-ip` SEM assinatura saiu de vez da lista
   * (era forjável). O IP real do usuário em chamadas internas (gate/sbx-auth →
   * orchestrator) chega só pelo IP ASSINADO (`trustedClientIp`, ver
   * `client-ip.ts`). Mesma regra do limite de requisições em `server.ts`.
   */
  // [F7/F22/F40]: em chamada interna assinada (gate/sbx-auth → orchestrator),
  // o IP real do usuário vem verificado em `trustedClientIp` e tem prioridade —
  // os headers de borda aqui seriam do servidor da própria function.
  const rawIp = trustedClientIp ||
                req.headers.get("cf-connecting-ip") ||
                req.headers.get("x-forwarded-for")?.split(",")[0] ||
                req.headers.get("x-real-ip") ||
                "0.0.0.0";

  // Declaração e higienização da variável ip que estava faltando
  const ip = rawIp.trim();

  const { os, device } = parseUserAgent(ua);

  // Inicialização de Geo com metadados da CDN/Edge
  const geo = {
    country: req.headers.get("x-vercel-ip-country") || req.headers.get("cf-ipcountry"),
    state: req.headers.get("x-vercel-ip-country-region") || req.headers.get("cf-region"),
    city: req.headers.get("x-vercel-ip-city") || req.headers.get("cf-ipcity"),
  };

  // Identificação de IP local, loopback ou redes privadas de desenvolvimento
  const isLocalIp = ip === "0.0.0.0" || ip === "127.0.0.1" || ip.startsWith("192.168.") || ip.startsWith("10.");

  /**
   * =========================================================================
   * [CORREÇÃO CRÍTICA DE GEO-LOCALIZAÇÃO]
   * =========================================================================
   * ANTES: Se o IP fosse local, o código passava string vazia ("") para a API externa.
   * RESULTADO: A API externa rastreava o servidor de execução (Supabase Edge na AWS SP)
   * e cravava "São Paulo" indevidamente para qualquer teste em localhost.
   *
   * AGORA: Se for IP local/privado, nunca chamamos a API externa (`ip-api`),
   * evitando poluir o banco com a localização do datacenter e mantendo o
   * fallback limpo como "N/A" (ou dados fornecidos diretamente pela CDN, se houver).
   */
  // ⚠️ [CORREÇÃO 2026-12-16]: o teste abaixo vale para o PostgREST, NÃO para as Edge Functions,
  // que não recebem `cf-ipcountry` (cabeçalho, item 4). Aqui `geo.country` fica vazio e grava "N/A".
  // 🛡️ [FIX - 2026-09-17]: Confirmado via teste real (chamada direta ao
  // PostgREST inspecionando `request.headers`) que a própria Cloudflare da
  // Supabase já entrega `cf-ipcountry` em TODA requisição, de graça — mas
  // nunca entrega `cf-ipcity`/`cf-region` (isso exigiria um plano Cloudflare
  // que não controlamos, já que é a CDN da Supabase, não a nossa). Antes,
  // country só era aproveitado se cidade TAMBÉM viesse da CDN — na prática
  // isso nunca acontecia, e toda linha dependia do fallback externo até pro
  // país, que já estava disponível instantaneamente. Agora aproveitamos o
  // país assim que ele vier, e `geoPending` passa a significar só "falta
  // cidade/estado" — hoje sem consulta externa (cabeçalho, item 4): cidade e estado ficam "N/A".
  const hasCountry = !!(geo.country && geo.country !== "XX");
  const hasCity = !!geo.city;
  const geoPending = !isLocalIp && !hasCity;

  // Montagem do payload de telemetria (geo pode vir incompleto se geoPending)
  return {
    ip_address: ip,
    country: isLocalIp ? "LOCAL" : (hasCountry ? geo.country! : "N/A"),
    state: isLocalIp ? "Ambiente Local" : (geo.state || "N/A"),
    city: isLocalIp ? "Localhost" : (geo.city || "N/A"),
    user_agent: ua,
    device_type: device,
    operating_system: os,
    metadata: {
      timestamp: new Date().toISOString(),
      tls_version: req.headers.get("x-tls-version") || null,
    },
    geoPending,
  } as OriginDetails & { geoPending: boolean };
}

// [DESATIVADO 2026-11-29] Consulta de cidade/estado no ip-api.com. NÃO usar o plano gratuito:
// é só para uso não comercial (termos do ip-api), só HTTP e 45 consultas/min por IP de saída.
// Para religar com um serviço PAGO: trocar a URL, descomentar e voltar a chamar em
// `captureInfrastructure` e no `log-access`.
// /**
//  * @function resolveGeoFallback
//  * @description Isola só a chamada externa (ip-api.com) que antes rodava
//  * embutida em `captureInfrastructure`. Pensada para ser disparada via
//  * `EdgeRuntime.waitUntil()` DEPOIS de já ter respondido o cliente — quem
//  * precisa do geo antes de prosseguir (ex: `captureInfrastructure` abaixo)
//  * continua podendo dar `await` normalmente.
//  */
// export async function resolveGeoFallback(
//   ip: string,
// ): Promise<{ country: string; state: string; city: string } | null> {
//   const now = Date.now();
//   const cached = geoCache.get(ip);
//   if (cached && cached.expiresAt > now) return cached.value;
//   // Pausa depois de uma falha: segue sem cidade/estado, sem esperar
//   if (now < geoPausedUntil) return null;
//
//   // 🛡️ [TIMEOUT]: telemetria não pode travar o fluxo crítico esperando um
//   // serviço externo gratuito (ip-api.com) que não tem SLA. Mesmo padrão de
//   // AbortController já usado no fetch upstream da Superbid (hydrate-data.ts).
//   const controller = new AbortController();
//   const timer = setTimeout(() => controller.abort(), GEO_TIMEOUT_MS);
//
//   try {
//     const res = await fetch(`http://ip-api.com/json/${ip}?fields=status,countryCode,regionName,city`, {
//       signal: controller.signal,
//     });
//     // Recusa do serviço (ex.: 429, limite do plano): pausa as consultas
//     if (!res.ok) {
//       geoPausedUntil = Date.now() + GEO_PAUSE_AFTER_FAILURE_MS;
//       return null;
//     }
//     const fallback = await res.json();
//
//     // Validação estrita: Só aceita o payload se a API retornar status de sucesso legítimo
//     if (fallback?.status === "success" && fallback?.countryCode) {
//       const value = {
//         country: fallback.countryCode,
//         state: fallback.regionName || "N/A",
//         city: fallback.city || "N/A",
//       };
//       if (geoCache.size >= GEO_CACHE_MAX) geoCache.delete(geoCache.keys().next().value as string);
//       geoCache.set(ip, { value, expiresAt: now + GEO_CACHE_TTL_MS });
//       return value;
//     }
//     // IP sem localização (status "fail" só deste IP): segue sem pausar as outras consultas
//     return null;
//   } catch (e) {
//     const reason = (e as Error | null)?.name === "AbortError" ? "TIMEOUT" : "NETWORK";
//     // Sem resposta ou resposta vazia: pausa as consultas
//     console.warn(`[sbX Infrastructure] Falha no fallback de Geo (${reason}):`, (e as Error | null)?.message);
//     geoPausedUntil = Date.now() + GEO_PAUSE_AFTER_FAILURE_MS;
//     return null;
//   } finally {
//     clearTimeout(timer);
//   }
// }

/**
 * @function captureInfrastructure
 * @description Comportamento e assinatura IDÊNTICOS aos de sempre — mantido
 * para não mudar nada nos callers que já dependem de ter o geo pronto ANTES
 * de prosseguir (simulation-handler, orchestrator, fandi-service). Por baixo,
 * agora é só `captureInfrastructureSync` (a consulta de cidade/estado está desativada, item 4).
 */
export async function captureInfrastructure(req: Request): Promise<OriginDetails> {
  const trustedClientIp = await verifySignedClientIp(req);
  // [2026-11-29] Sem consulta externa: país, cidade e estado "N/A" nas Edge Functions (o `cf-ipcountry`
  // não chega aqui; ver cabeçalho, item 4, correção de 2026-12-16)
  const { geoPending: _geoPending, ...fast } = captureInfrastructureSync(req, trustedClientIp);
  return fast as OriginDetails;
}