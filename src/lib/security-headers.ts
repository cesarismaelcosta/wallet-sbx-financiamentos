/**
 * @fileoverview Cabeçalhos de proteção das páginas: quem pode abrir o site em iframe e o que a página pode carregar
 * @path src/lib/security-headers.ts
 *
 * O servidor do site (src/server.ts) manda o cabeçalho `Content-Security-Policy` em toda página HTML, com duas partes:
 * 1. A lista do que a página pode carregar. Fora dela, o navegador BLOQUEIA e escreve o motivo no console.
 * 2. `frame-ancestors`: nenhum outro site abre a Wallet em iframe, nem a Superbid. Fora de produção, só o editor do
 *    Lovable, para a prévia funcionar.
 *
 * Scripts escritos dentro da página só são aceitos com o código do pedido (nonce), sorteado a cada página. O código vai
 * do servidor às rotas no cabeçalho interno `CSP_NONCE_HEADER`, sempre trocado aqui: o que vier do navegador não vale.
 * Usam o código: o TanStack (src/router.tsx, `ssr.nonce`), o script do tema (src/routes/__root.tsx) e a ponte
 * (src/routes/gate.ts).
 *
 * Endereço novo chamado pelo navegador (API, imagem, termos de um parceiro): incluir aqui. Chamada feita por Edge
 * Function não entra.
 *
 * Usado por: src/server.ts, src/router.tsx, src/routes/gate.ts.
 *
 * Histórico:
 * - 01/01/2027: `requestWithNonce` copia o pedido campo a campo, para o `npm run dev` abrir o site. Nada muda na proteção.
 * - 31/12/2026: saem o ViaCEP e o IBGE, consultados agora pela Edge Function `address-query` (v216).
 * - 30/12/2026: a lista passa a bloquear, no mesmo cabeçalho do iframe (v208).
 * - 30/12/2026: criação (v207).
 */

import { isProductionHost } from "../../supabase/functions/_shared/allowed-domains";

/** Cabeçalho interno, do servidor para as rotas, com o código que autoriza os scripts da página. */
export const CSP_NONCE_HEADER = "x-csp-nonce";

/** Editor do Lovable: mostra a prévia do site em iframe. Só fora de produção. */
const LOVABLE_EDITOR = ["https://lovable.dev", "https://*.lovable.dev"];

/** Fotos dos lotes da Superbid. */
const IMAGE_HOSTS = ["https://ms.sbwebservices.net"];

/** Serviços que o navegador chama direto, além do Supabase do ambiente. */
const CONNECT_HOSTS = [
  "https://*.flowcredi.com.br", // texto dos termos (partner-terms.ts; endereço na rota, `terms_url`)
  "https://api.s4bdigital.net", // login da Superbid no Sandbox
  "https://stgapi.s4bdigital.net",
];

/** Código de uso único (128 bits) que autoriza os scripts de uma página. */
export function createNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/**
 * O mesmo pedido, com o código no cabeçalho interno (troca qualquer valor que o navegador tenha mandado).
 * Copiado campo a campo, e não com `new Request(request, ...)`: no `npm run dev` o pedido chega num objeto do servidor local
 * (srvx), que o `Request` do Node não aceita copiar ("Cannot read private member #state"). Endereço, método, cabeçalhos e
 * corpo são os mesmos; só não vem o `request.cf` do Cloudflare, que o site não usa.
 */
export function requestWithNonce(request: Request, nonce: string): Request {
  const headers = new Headers(request.headers);
  headers.set(CSP_NONCE_HEADER, nonce);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return new Request(request.url, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    signal: request.signal,
    // Corpo em fluxo: o Node exige dizer que ele vai só em um sentido
    ...(hasBody && { duplex: "half" }),
  } as RequestInit);
}

/** Quem pode abrir a página em iframe: só o próprio site e, fora de produção, o editor do Lovable. */
export function frameAncestors(hostname: string): string {
  return ["frame-ancestors 'self'", ...(isProductionHost(hostname) ? [] : LOVABLE_EDITOR)].join(" ");
}

/** O que a página pode carregar. `supabaseUrl`: projeto do ambiente (dados, funções e logos). */
export function contentPolicy(nonce: string, supabaseUrl: string): string {
  const supabase = supabaseUrl ? [new URL(supabaseUrl).origin] : [];
  return [
    ["default-src", "'self'"],
    ["script-src", "'self'", `'nonce-${nonce}'`],
    ["style-src", "'self'", "'unsafe-inline'"], // estilos dos componentes vão no próprio elemento
    ["img-src", "'self'", "data:", "blob:", ...supabase, ...IMAGE_HOSTS],
    ["font-src", "'self'", "data:"],
    ["connect-src", "'self'", ...supabase, ...CONNECT_HOSTS],
    ["form-action", "'self'", ...supabase], // Supabase: envio direto do Sandbox
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
  ].map((rule) => rule.join(" ")).join("; ");
}

/**
 * Resposta com o cabeçalho. Só páginas HTML; o resto (arquivos, redirecionamento) passa sem mudança.
 * Página que já proíbe todo iframe (`X-Frame-Options: DENY`, a ponte) continua proibindo: no navegador, o
 * `frame-ancestors` vale no lugar dele.
 */
export function withSecurityHeaders(response: Response, page: { hostname: string; nonce: string; supabaseUrl: string }): Response {
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  const headers = new Headers(response.headers);
  const denied = headers.get("X-Frame-Options") === "DENY";
  const frames = denied ? "frame-ancestors 'none'" : frameAncestors(page.hostname);
  headers.set("Content-Security-Policy", `${contentPolicy(page.nonce, page.supabaseUrl)}; ${frames}`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
