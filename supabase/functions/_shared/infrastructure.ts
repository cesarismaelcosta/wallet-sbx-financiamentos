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
 * 3. Geo [2026-12-17]: `resolveGeoFallback` consulta país, estado e cidade no ipgeolocation.io
 *    (secret `IP_GEOLOCATION_API_KEY`), chamada por `captureInfrastructure` na gravação de visitas,
 *    simulações e consentimentos, e pelo job `resolver-geo-login-history` (`log-access`) para o
 *    login do backoffice. Só a FAIXA do IP sai para o serviço (IPv4 com o último bloco zerado,
 *    IPv6 só os primeiros 48 bits), nunca o IP completo. Proteções: espera de no máximo 2 s, pausa
 *    de 60 s depois de uma falha e memória das respostas por faixa (1 h, até 500), para a tela
 *    nunca ficar presa e gastar menos do limite (plano gratuito: 1.000 consultas/dia).
 *    De 2026-11-29 a 2026-12-17 ficou desligada (o serviço anterior não permitia uso comercial).
 * 4. Nas Edge Functions o `cf-ipcountry` NÃO chega (diagnóstico de 2026-12-16 no orchestrator de
 *    homologação: só `cf-connecting-ip`, `cf-ray`, `cf-visitor`, `cf-worker`, `cf-ew-via` e
 *    `x-forwarded-*`); país, estado e cidade vêm do item 3. Sem resposta do serviço, gravam "N/A".
 *    No BANCO (PostgREST, ex.: RPC `log_access_event` chamada pelo navegador) o `cf-ipcountry` chega
 *    e o país é gravado na hora; o teste de 2026-09-17 citado abaixo foi feito lá, não nas funções.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Claude
 */

import type { OriginDetails } from "./types.ts";
import { verifySignedClientIp } from "./client-ip.ts";

/** Nome do secret com a chave do ipgeolocation.io (item 3 do cabeçalho). */
export const IP_GEOLOCATION_KEY_NAME = "IP_GEOLOCATION_API_KEY";
const IP_GEOLOCATION_URL = "https://api.ipgeolocation.io/v3/ipgeo";

// Espera máxima da consulta: abaixo do limite da tela (8 s, `TIMEOUT_FAST`). Sem resposta, segue
// sem cidade/estado ("N/A").
const GEO_TIMEOUT_MS = 2_000;

// Depois de uma falha (sem resposta, recusa, limite do dia), as próximas consultas desta instância
// não vão ao serviço por este tempo: seguem com "N/A" na hora.
const GEO_PAUSE_AFTER_FAILURE_MS = 60_000;
let geoPausedUntil = 0;

// Memória das respostas boas por faixa de IP (menos consultas ao limite diário)
const GEO_CACHE_TTL_MS = 60 * 60 * 1000;
const GEO_CACHE_MAX = 500;
const geoCache = new Map<string, { value: GeoValue; expiresAt: number }>();

/** País, estado e cidade resolvidos. */
type GeoValue = { country: string; state: string; city: string };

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
 * @description Extração de IP/UA/geo sem a consulta externa — instantâneo. `geoPending`
 * indica que a CDN não mandou a cidade e o IP não é local: `captureInfrastructure`
 * completa com `resolveGeoFallback` (cabeçalho, item 3).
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
   * AGORA: IP local/privado grava "LOCAL"/"Localhost" e nunca vai para a consulta
   * externa, evitando poluir o banco com a localização do datacenter.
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
  // cidade/estado", completado por `resolveGeoFallback` (cabeçalho, item 3).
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

/** Chave do serviço (`IP_GEOLOCATION_API_KEY`); ausente ou vazia vira `null`. */
function getIpGeolocationKey(): string | null {
  const value = Deno.env.get(IP_GEOLOCATION_KEY_NAME);
  return value && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Faixa do IP que vai para o serviço: IPv4 com o último bloco zerado (189.40.12.87 -> 189.40.12.0);
 * IPv6 só com os primeiros 48 bits (3 primeiros grupos). Formato inválido vira `null` (não consulta).
 */
export function anonymizeIp(ip: string): string | null {
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const parts = v4.slice(1, 4).map(Number);
    if (parts.some((n) => n > 255) || Number(v4[4]) > 255) return null;
    return `${parts.join(".")}.0`;
  }
  if (!/^[0-9a-fA-F:]+$/.test(ip) || !ip.includes(":")) return null;
  const [head] = ip.split("::");
  const groups = head ? head.split(":") : [];
  if (groups.some((g) => g.length > 4)) return null;
  while (groups.length < 3) groups.push("0");
  return `${groups.slice(0, 3).map((g) => g.toLowerCase() || "0").join(":")}::`;
}

/** Texto limpo e curto vindo do serviço (nunca confiar no tamanho nem no conteúdo). */
function cleanGeoText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  // deno-lint-ignore no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

/**
 * Lê a resposta do ipgeolocation.io (separada da chamada para ser testada sem rede).
 * `null` = sem cidade para essa faixa (só esta consulta fica "N/A"); `"falha"` = recusa, limite ou
 * erro do serviço (pausa as consultas).
 */
export function parseGeoResponse(status: number, body: unknown): GeoValue | null | "falha" {
  if (status === 400 || status === 404 || status === 422 || status === 423) return null;
  if (status < 200 || status >= 300) return "falha";

  const location = (body as { location?: Record<string, unknown> } | null)?.location;
  // Lido sem cortar em 2: um valor inválido (ex.: "Brasil") não pode virar "BR"
  const country = cleanGeoText(location?.country_code2, 10).toUpperCase();
  const state = cleanGeoText(location?.state_prov, 120);
  const city = cleanGeoText(location?.city, 120);

  if (!/^[A-Z]{2}$/.test(country) || !city) return null;
  return { country, state: state || "N/A", city };
}

/**
 * @function resolveGeoFallback
 * @description Consulta país, estado e cidade de um IP no ipgeolocation.io, mandando só a faixa
 * (`anonymizeIp`). Usada por `captureInfrastructure` e pelo job `log-access`. Nunca lança erro:
 * sem chave, sem resposta ou sem cidade, devolve `null` e quem chamou grava "N/A".
 * O serviço só aceita a chave na URL (`apiKey=`): a URL nunca vai para log.
 */
export async function resolveGeoFallback(ip: string): Promise<GeoValue | null> {
  const prefix = anonymizeIp(ip.trim());
  const apiKey = getIpGeolocationKey();
  if (!prefix || !apiKey) return null;

  const now = Date.now();
  const cached = geoCache.get(prefix);
  if (cached && cached.expiresAt > now) return cached.value;
  // Pausa depois de uma falha: segue sem cidade/estado, sem esperar
  if (now < geoPausedUntil) return null;

  const url = new URL(IP_GEOLOCATION_URL);
  url.searchParams.set("apiKey", apiKey);
  url.searchParams.set("ip", prefix);
  url.searchParams.set("fields", "location.country_code2,location.state_prov,location.city");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEO_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    let body: unknown = null;
    if (res.ok) body = await res.json().catch(() => null);
    else await res.body?.cancel();
    const result = parseGeoResponse(res.status, body);
    if (result === "falha") {
      // Só o status; nunca a URL (leva a chave) nem o IP
      console.warn(`[sbX Infrastructure] Consulta de geo recusada (HTTP_${res.status}).`);
      geoPausedUntil = Date.now() + GEO_PAUSE_AFTER_FAILURE_MS;
      return null;
    }
    if (result) {
      if (geoCache.size >= GEO_CACHE_MAX) geoCache.delete(geoCache.keys().next().value as string);
      geoCache.set(prefix, { value: result, expiresAt: now + GEO_CACHE_TTL_MS });
    }
    return result;
  } catch (e) {
    const reason = (e as Error | null)?.name === "AbortError" ? "TIMEOUT" : "NETWORK";
    console.warn(`[sbX Infrastructure] Falha na consulta de geo (${reason}).`);
    geoPausedUntil = Date.now() + GEO_PAUSE_AFTER_FAILURE_MS;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @function captureInfrastructure
 * @description Comportamento e assinatura IDÊNTICOS aos de sempre — os callers
 * (simulation-handler, orchestrator, public-gateway, fandi-service, flowcredi-service) recebem o geo
 * pronto. Quando a CDN não manda a cidade e o IP não é local, consulta `resolveGeoFallback`
 * (cabeçalho, item 3); sem resposta, fica "N/A".
 */
export async function captureInfrastructure(req: Request): Promise<OriginDetails> {
  const trustedClientIp = await verifySignedClientIp(req);
  const { geoPending, ...fast } = captureInfrastructureSync(req, trustedClientIp);

  if (!geoPending) {
    return fast as OriginDetails;
  }

  const resolved = await resolveGeoFallback(fast.ip_address);
  if (!resolved) {
    return fast as OriginDetails;
  }

  return { ...fast, ...resolved } as OriginDetails;
}