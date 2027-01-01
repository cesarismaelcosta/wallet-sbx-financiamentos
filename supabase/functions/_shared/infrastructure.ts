/**
 * @fileoverview INFRAESTRUTURA DE DADOS (sbX Core)
 * @path supabase/functions/_shared/infrastructure.ts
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
 *    login do backoffice. Plano gratuito: 1.000 consultas por dia, zeradas às 00:00 UTC; o serviço
 *    refaz a base uma vez por dia. Ordem, para gastar o mínimo do limite [2027-01-01]:
 *    a) memória da própria Edge Function (1 h, até 500 IPs);
 *    b) cache de IPs no banco (`ip_geo_cache`, pela `get_ip_geo_cache`), válido pelas horas do parâmetro
 *       `ip_geo_cache.validity_hours` da `app_settings` (tela Cache de IPs, /backoffice/ip-cache). Espera
 *       de no máximo 1 s; sem resposta, escreve "[sbX Infrastructure] Cache de IPs sem resposta em 1 s." no
 *       log e segue para o serviço;
 *    c) ipgeolocation.io, e a resposta boa vai para o cache (`save_ip_geo_cache`), em segundo plano.
 *    O cache é do site e do backoffice juntos: o IP consultado numa visita vale para o login, e o
 *    contrário. O job `ip_geo_cache_cleanup` (pg_cron, de hora em hora) apaga os vencidos. Proteções
 *    do serviço: espera de no máximo 2 s e pausa de 60 s depois de uma falha. Cada consulta real ao
 *    serviço escreve uma linha no log ("[sbX Infrastructure] Consulta ao ipgeolocation.io"), sem o IP,
 *    para contar quantas saem por dia.
 *    O cache tem uma conexão só dele com o banco (no máximo 1, mesmo `DB_POOLER_URL` do `./db.ts`), aberta só na
 *    primeira consulta: assim não espera na fila das 2 conexões da Edge Function. Cada leitura escreve no log quanto
 *    levou ("Cache de IPs respondeu em N ms."). Quem não tem banco (testes, função sem `DB_POOLER_URL`) segue direto
 *    para o serviço.
 *    De 2026-11-29 a 2026-12-17 ficou desligada (o serviço anterior não permitia uso comercial).
 * 4. Nas Edge Functions o `cf-ipcountry` NÃO chega (diagnóstico de 2026-12-16 no orchestrator de
 *    homologação: só `cf-connecting-ip`, `cf-ray`, `cf-visitor`, `cf-worker`, `cf-ew-via` e
 *    `x-forwarded-*`); país, estado e cidade vêm do item 3. Sem resposta do serviço, gravam "N/A".
 *    No BANCO (PostgREST, ex.: RPC `log_access_event` chamada pelo navegador) o `cf-ipcountry` chega
 *    e o país é gravado na hora; o teste de 2026-09-17 citado abaixo foi feito lá, não nas funções.
 *
 * [BANCO] get_ip_geo_cache e save_ip_geo_cache (cache de IPs, item 3), só para o db_edge_worker:
 *
 * create or replace function public.get_ip_geo_cache(p_ip text)
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_ip inet;
 *   v_hours integer;
 *   v_geo jsonb;
 * begin
 *   -- Texto que não é IP: sem cache, quem chamou consulta o serviço
 *   begin
 *     v_ip := btrim(p_ip)::inet;
 *   exception when others then
 *     return null;
 *   end;
 *
 *   select coalesce(max((s.value #>> '{}')::integer), 24) into v_hours
 *     from public.app_settings s
 *    where s.key = 'ip_geo_cache.validity_hours';
 *
 *   select jsonb_build_object('country', c.country, 'state', c.state, 'city', c.city) into v_geo
 *     from public.ip_geo_cache c
 *    where c.ip = v_ip
 *      and c.resolved_at > now() - make_interval(hours => v_hours);
 *   return v_geo;
 * end;
 * $function$;
 * revoke execute on function public.get_ip_geo_cache(text) from public, anon, authenticated, service_role;
 * grant execute on function public.get_ip_geo_cache(text) to db_edge_worker;
 * comment on function public.get_ip_geo_cache(text) is 'Sistema: país, estado e cidade de um IP no cache de IPs (ip_geo_cache), só se a consulta estiver na validade (app_settings ip_geo_cache.validity_hours). Sem cache ou vencido: null. Só db_edge_worker.';
 *
 * create or replace function public.save_ip_geo_cache(p_ip text, p_country text, p_state text, p_city text)
 *  returns void
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_ip inet;
 * begin
 *   begin
 *     v_ip := btrim(p_ip)::inet;
 *   exception when others then
 *     return;
 *   end;
 *   -- Só resposta boa do serviço: país com duas letras
 *   if coalesce(p_country, '') !~ '^[A-Z]{2}$' then
 *     return;
 *   end if;
 *
 *   insert into public.ip_geo_cache (ip, country, state, city, resolved_at)
 *   values (v_ip, p_country, left(coalesce(nullif(btrim(p_state), ''), 'N/A'), 120), left(coalesce(nullif(btrim(p_city), ''), 'N/A'), 120), now())
 *   on conflict (ip) do update set
 *     country = excluded.country,
 *     state = excluded.state,
 *     city = excluded.city,
 *     resolved_at = excluded.resolved_at;
 * end;
 * $function$;
 * revoke execute on function public.save_ip_geo_cache(text, text, text, text) from public, anon, authenticated, service_role;
 * grant execute on function public.save_ip_geo_cache(text, text, text, text) to db_edge_worker;
 * comment on function public.save_ip_geo_cache(text, text, text, text) is 'Sistema: grava no cache de IPs (ip_geo_cache) a localização que o ipgeolocation.io devolveu, ou atualiza a do mesmo IP. Só com país de duas letras; IP inválido é ignorado. Só db_edge_worker.';
 *
 * Histórico:
 * - 01/01/2027: conexão própria do cache de IPs (no máximo 1), fora da fila das 2 conexões da Edge Function, e linha de log com
 *   o tempo de cada leitura. A espera de 1 s não bastava: a consulta leva 8 ms no banco, mas esperava vaga na fila.
 * - 01/01/2027: espera do cache de IPs de 300 ms para 1 s, que cobre a primeira conexão de cada Edge Function com o banco, e
 *   linha de log quando o cache não responde a tempo.
 * - 01/01/2027: cache de IPs no banco (`ip_geo_cache`), entre a memória e o ipgeolocation.io, e linha de log em cada consulta
 *   real ao serviço (item 3).
 * - 25/12/2026: lint sem erro: expressão dos caracteres de controle com o mesmo resultado (v124). Nada muda no funcionamento.
 * - 25/12/2026: caminho do arquivo no cabeçalho (v111). Nada muda no funcionamento.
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

// Memória das respostas boas por IP (menos consultas ao limite diário)
const GEO_CACHE_TTL_MS = 60 * 60 * 1000;
const GEO_CACHE_MAX = 500;
const geoCache = new Map<string, { value: GeoValue; expiresAt: number }>();

// Espera máxima do cache de IPs no banco (item 3, b): passou disso, segue para o serviço. Cobre a primeira conexão de cada
// Edge Function com o banco, que passa de 300 ms; depois de aberta, a leitura leva poucos milissegundos.
const GEO_DB_TIMEOUT_MS = 1_000;

/** Cache de IPs no banco (`ip_geo_cache`): lê e grava pelas funções do item 3. */
export type GeoCacheStore = {
  read: (ip: string) => Promise<GeoValue | null>;
  save: (ip: string, value: GeoValue) => Promise<void>;
};

// `undefined`: ainda não carregado; `null`: sem banco nesta função (segue direto para o serviço).
let geoCacheStore: GeoCacheStore | null | undefined;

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

/** Texto limpo e curto vindo do serviço (nunca confiar no tamanho nem no conteúdo). */
function cleanGeoText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  // Tira os caracteres de controle: tudo que não está entre \x20-\x7e e \x80-\uffff
  return value.replace(/[^\x20-\x7e\x80-\uffff]/g, "").trim().slice(0, max);
}

/**
 * Lê a resposta do ipgeolocation.io (separada da chamada para ser testada sem rede).
 * Sem estado ou cidade, grava o país e "N/A" no que faltar. `null` = sem país para esse IP (só
 * esta consulta fica "N/A"); `"falha"` = recusa, limite ou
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

  if (!/^[A-Z]{2}$/.test(country)) return null;
  return { country, state: state || "N/A", city: city || "N/A" };
}

/** Guarda a resposta na memória da função (item 3, a). */
function rememberGeo(ip: string, value: GeoValue, now: number) {
  if (geoCache.size >= GEO_CACHE_MAX) geoCache.delete(geoCache.keys().next().value as string);
  geoCache.set(ip, { value, expiresAt: now + GEO_CACHE_TTL_MS });
}

/**
 * Cache de IPs do banco, com conexão própria (no máximo 1), aberta aqui na primeira vez: sem banco (sem `DB_POOLER_URL`,
 * testes), fica `null` e as consultas seguem direto para o serviço.
 */
async function loadGeoCacheStore(): Promise<GeoCacheStore | null> {
  if (geoCacheStore !== undefined) return geoCacheStore;
  try {
    // Conexão só do cache de IPs, com no máximo 1: não espera na fila das 2 conexões da Edge Function (`./db.ts`), que a
    // visita e a simulação ocupam em paralelo. Mesmo usuário (db_edge_worker) e mesmo endereço.
    const { default: postgres } = await import("./deps/postgres.ts");
    const dbUrl = Deno.env.get("DB_POOLER_URL");
    if (!dbUrl) throw new Error("sem DB_POOLER_URL");
    const sql = postgres(dbUrl, {
      prepare: false, // obrigatório no Supavisor (modo transação), igual ao db.ts
      ssl: "require",
      max: 1, // uma conexão só para o cache
      idle_timeout: 10, // fecha depois de 10 s parada, igual ao db.ts
      connect_timeout: 2, // desiste de abrir depois de 2 s
    });
    geoCacheStore = {
      read: async (ip) => {
        const [row] = (await sql`select public.get_ip_geo_cache(${ip}) as geo`) as unknown as { geo: GeoValue | null }[];
        return row?.geo ?? null;
      },
      save: async (ip, value) => {
        await sql`select public.save_ip_geo_cache(${ip}, ${value.country}, ${value.state}, ${value.city})`;
      },
    };
  } catch {
    geoCacheStore = null;
  }
  return geoCacheStore;
}

/** Troca o cache de IPs do banco: só para os testes. `undefined` volta a carregar a conexão de verdade. */
export function setGeoCacheStore(store: GeoCacheStore | null | undefined) {
  geoCacheStore = store;
}

/** Resposta da `get_ip_geo_cache`: país de duas letras, estado e cidade; qualquer outra coisa vira `null`. */
function parseStoredGeo(value: unknown): GeoValue | null {
  const geo = value as Partial<GeoValue> | null;
  if (!geo || typeof geo.country !== "string" || !/^[A-Z]{2}$/.test(geo.country)) return null;
  return { country: geo.country, state: cleanGeoText(geo.state, 120) || "N/A", city: cleanGeoText(geo.city, 120) || "N/A" };
}

/** Lê o IP no cache do banco, com espera de no máximo `GEO_DB_TIMEOUT_MS`. Falha ou demora (com linha no log): `null`, e segue para o serviço. */
async function readGeoCache(ip: string): Promise<GeoValue | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const store = await loadGeoCacheStore();
    if (!store) return null;
    // Quanto a leitura levou de verdade, mesmo se passar da espera: mostra se 1 s basta. Sem o IP.
    const started = Date.now();
    const reading = store.read(ip);
    reading
      .then(() => console.log(`[sbX Infrastructure] Cache de IPs respondeu em ${Date.now() - started} ms.`))
      .catch(() => {});
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        // Sem o IP: só para contar quantas vezes o cache foi ignorado por demora
        console.warn("[sbX Infrastructure] Cache de IPs sem resposta em 1 s.");
        resolve(null);
      }, GEO_DB_TIMEOUT_MS);
    });
    return parseStoredGeo(await Promise.race([reading, timeout]));
  } catch {
    console.warn("[sbX Infrastructure] Cache de IPs indisponível na leitura.");
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Grava a resposta boa no cache do banco, em segundo plano: nunca atrasa nem muda a gravação de quem chamou. */
function saveGeoCache(ip: string, value: GeoValue) {
  loadGeoCacheStore()
    .then((store) => store?.save(ip, value))
    .catch(() => console.warn("[sbX Infrastructure] Cache de IPs indisponível na gravação."));
}

/**
 * @function resolveGeoFallback
 * @description País, estado e cidade de um IP: da memória da função, do cache de IPs no banco ou, por último,
 * do ipgeolocation.io (cabeçalho, item 3). Usada por `captureInfrastructure` e pelo job `log-access`. Nunca lança erro:
 * sem chave, sem resposta ou sem país, devolve `null` e quem chamou grava "N/A".
 * O serviço só aceita a chave na URL (`apiKey=`): a URL nunca vai para log.
 */
export async function resolveGeoFallback(ip: string): Promise<GeoValue | null> {
  const queryIp = ip.trim();
  const apiKey = getIpGeolocationKey();
  if (!queryIp || !apiKey) return null;

  const now = Date.now();
  const cached = geoCache.get(queryIp);
  if (cached && cached.expiresAt > now) return cached.value;

  // Cache de IPs no banco (item 3, b): vale para o site e o backoffice juntos
  const stored = await readGeoCache(queryIp);
  if (stored) {
    rememberGeo(queryIp, stored, now);
    return stored;
  }

  // Pausa depois de uma falha: segue sem cidade/estado, sem esperar
  if (now < geoPausedUntil) return null;

  const url = new URL(IP_GEOLOCATION_URL);
  url.searchParams.set("apiKey", apiKey);
  url.searchParams.set("ip", queryIp);
  url.searchParams.set("fields", "location.country_code2,location.state_prov,location.city");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEO_TIMEOUT_MS);
  // Uma linha por consulta real ao serviço, para contar o gasto do dia. Sem o IP e sem a URL (leva a chave).
  console.log("[sbX Infrastructure] Consulta ao ipgeolocation.io.");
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
      rememberGeo(queryIp, result, now);
      saveGeoCache(queryIp, result);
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