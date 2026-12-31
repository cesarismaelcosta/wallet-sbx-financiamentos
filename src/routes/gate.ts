/**
 * @fileoverview Ponte de entrada de parceiros (ex.: botão "Simular financiamento" da Superbid)
 * @path src/routes/gate.ts
 *
 * O parceiro posta o formulário em `<app>/gate` e nunca vê o endereço do Supabase.
 * Quem chama o `financial-gateway-gate` é o NAVEGADOR do usuário (fetch, modo AJAX),
 * então o Supabase enxerga o IP real — sem chave compartilhada e sem repasse no servidor.
 *
 * Fluxo (tudo na mesma aba):
 * 1. POST /gate (servidor): lê o formulário e devolve uma página mínima que guarda os
 *    campos no sessionStorage da aba (chave de uso único) e troca para GET /gate.
 *    Resposta sem cache e sem log; o token nunca vai para a URL.
 * 2. GET /gate (navegador): lê e apaga a chave, chama o `financial-gateway-gate`
 *    (mesmo contrato do "Debug (Fetch)" do Sandbox), grava a sessão e abre a jornada.
 *    Em erro, abre `/financialGatewayGate`, que volta para o `return_uri` (ex.: a oferta), exceto
 *    token da Superbid vencido, que vai para o login (ver abaixo).
 *
 * Destino: com `offer_id`/`product_id`, abre a simulação da oferta; com `target_url` (página do
 * app, ex.: `/produtos/ofertas?flow=Veículos`, usado pelos banners), abre essa página logado. Só
 * caminho interno do app é aceito (começa com "/", nunca "//"); o orquestrador confere de novo.
 *
 * Padrões quando o parceiro não manda (v2):
 * - `environment`: o ambiente do app (`getDefaultSbxEnvironment`: `VITE_SBX_ENVIRONMENT` ou produção).
 * - UTMs: sem nenhuma UTM, `utm_source` = domínio de quem chamou (o `Origin`, já conferido, ex.:
 *   www.superbid.net) e `utm_medium` = `gate`. Se o parceiro mandar UTMs, valem as dele.
 *
 * Depois da função: abre só o caminho do destino (`appPath`), sempre no app, nunca em outro domínio.
 * Token da Superbid vencido ou inválido (`SESSION_EXPIRED` com `fallback_url`): vai para o login com
 * o destino assinado e a jornada segue depois de entrar. Os outros erros vão para `/financialGatewayGate`.
 *
 * Sem token (v3, pessoa sem login na Superbid): o parceiro pode usar sempre a mesma chamada.
 * - Com página (`target_url`, ex.: banner): abre a página sem login, com as UTMs; se a página exigir
 *   login, ela mesma pede (com o destino assinado).
 * - Com oferta e/ou produto: chama a função sem token, que responde `UNAUTHORIZED` com o login e a
 *   ação assinada (como no token vencido); depois do login abre a simulação ou o formulário.
 * - Sem campos (a chave da aba já foi usada, ex.: recarregar /gate): `GATE_HANDOFF_MISSING`.
 *
 * Tela de espera (v3.1): o skeleton da página de destino, para a troca /gate -> destino não ser
 * percebida. O POST já conhece os campos e troca para `GET /gate?view=<tipo>` (só o tipo de tela,
 * nada da pessoa): `home` e `ofertas` (`PublicPageSkeletons.tsx`), `jornada` (AuthGateSkeleton, a
 * simulação ou o formulário) e `login` (só o fundo: sem token e com oferta ou produto, o destino é o
 * login). Como o tipo vem na URL, o servidor já desenha o skeleton certo (sem piscar).
 * Arquivo .ts (sem JSX): os skeletons são montados com createElement.
 *
 * O script da página do POST leva o código do pedido (`lib/security-headers.ts`), exigido pela CSP.
 *
 * Histórico:
 * - 30/12/2026: login por cookie: avisa a função, que não devolve o token (v211).
 * - 30/12/2026: código do pedido no script da página do POST (v207).
 * - 25/12/2026: `appPath` passou para src/config/routes.ts e bloqueia endereço que começa com `//` (v118).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 * @version 3.1.0 (skeleton da página de destino)
 */

import { createElement, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { getDefaultSbxEnvironment, sessionModeField, setSbxEnvironmentPreference, setSessionToken } from "@/services/session";
import { AuthGateSkeleton } from "@/features/financial-hub/components/layout/FinancialHubLayout";
import { HomeSkeleton, OffersSkeleton } from "@/features/financial-hub/components/layout/PublicPageSkeletons";
import { appPath, HOME_ROUTE, PARTNER_ORIGIN_DOMAINS } from "@/config/routes";
import { CSP_NONCE_HEADER } from "@/lib/security-headers";

const HANDOFF_KEY = "gate_handoff";
const GATE_FIELDS = [
  "environment",
  "auth_token",
  "offer_id",
  "product_id",
  "target_url",
  "return_uri",
  "utm_source",
  "utm_medium",
  "utm_campaign",
] as const;

type Handoff = Partial<Record<(typeof GATE_FIELDS)[number], string>>;

/** Resposta do financial-gateway-gate no modo AJAX. */
type GateAjaxResponse = {
  success?: boolean;
  redirect_url?: string;
  environment?: "staging" | "production";
  session_token?: string;
  code?: string;
  /** Login com o destino assinado (token da Superbid vencido, inválido ou ausente). */
  fallback_url?: string;
};

/** `utm_medium` padrão das visitas que chegam pela ponte sem UTMs. */
const GATE_UTM_MEDIUM = "gate";

/** Tipos de tela de espera da ponte (`/gate?view=`): o skeleton da página de destino. */
const GATE_VIEWS = ["home", "ofertas", "jornada", "login"] as const;
type GateView = (typeof GATE_VIEWS)[number];

/** Lista de ofertas (página sem login com skeleton próprio, como a home). */
const OFFERS_PATH = `${HOME_ROUTE}/ofertas`;

/**
 * Tela de espera pelo destino dos campos: página (`target_url`) da home ou da lista de ofertas →
 * o skeleton dela; sem token e com oferta ou produto → login; o resto → jornada.
 */
function gateViewFor(data: Handoff): GateView {
  if (data.target_url) {
    const path = data.target_url.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
    if (path === OFFERS_PATH) return "ofertas";
    if (path === HOME_ROUTE || path === "/") return "home";
    return "jornada";
  }
  return data.auth_token ? "jornada" : "login";
}

// =========================================================================
// [1] SERVIDOR: POST /gate -> página mínima que entrega os campos à própria aba
// =========================================================================

/** Página mínima que guarda os campos na aba e troca para GET /gate. `nonce`: código que autoriza o script dela. */
function handoffPage(data: Handoff, view: GateView, nonce: string | null): Response {
  // JSON embutido sem "<" literal (evita fechar o <script>)
  const json = JSON.stringify(data)
    .replace(/</g, "\\u003c");

  const html =
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="robots" content="noindex"><title>Wallet SBX</title></head><body style="margin:0;background:#fff">' +
    `<script${nonce ? ` nonce="${nonce}"` : ""}>try{sessionStorage.setItem(${JSON.stringify(HANDOFF_KEY)},${JSON.stringify(json)});}catch(e){}` +
    `location.replace("/gate?view=${view}");</script></body></html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
      "X-Frame-Options": "DENY", // não pode ser aberta dentro de iframe (clickjacking)
    },
  });
}

/**
 * Só aceita POST vindo do próprio app (o domínio em que a ponte roda) ou de um
 * parceiro de PARTNER_ORIGIN_DOMAINS (src/config/routes.ts). O navegador não deixa
 * um site falsificar o `Origin`; sem ele (ou "null"), o pedido é recusado.
 * Fecha o "login forçado": outro site postar aqui com um token de terceiro.
 */
function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  try {
    const from = new URL(origin);
    if (from.origin === new URL(request.url).origin) return true;
    if (from.protocol !== "https:") return false;
    return PARTNER_ORIGIN_DOMAINS.some((d) => from.hostname === d || from.hostname.endsWith(`.${d}`));
  } catch (_) {
    return false;
  }
}

async function handlePost(request: Request): Promise<Response> {
  if (!isAllowedOrigin(request)) {
    // Recusa sem usar o corpo (o token não é lido) e leva para a tela de erro do app
    return new Response(null, {
      status: 303,
      headers: {
        Location: "/financialGatewayGate?status=error&code=GATE_ORIGIN_NOT_ALLOWED",
        "Cache-Control": "no-store",
      },
    });
  }

  const data: Handoff = {};
  try {
    const form = await request.formData();
    for (const field of GATE_FIELDS) {
      const value = form.get(field);
      if (typeof value === "string" && value) data[field] = value;
    }
    // Destino de página: só caminho interno do app (nunca outro site)
    if (data.target_url && (!data.target_url.startsWith("/") || data.target_url.startsWith("//"))) {
      delete data.target_url;
    }
  } catch (_) {
    // corpo inválido: segue sem dados e a página cai na tela de erro
  }

  // Sem nenhuma UTM: a origem é o domínio de quem chamou (Origin já conferido acima)
  if (!data.utm_source && !data.utm_medium && !data.utm_campaign) {
    try {
      data.utm_source = new URL(request.headers.get("origin") || "").hostname;
      data.utm_medium = GATE_UTM_MEDIUM;
    } catch (_) {
      // sem Origin legível: a visita fica sem UTM
    }
  }
  return handoffPage(data, gateViewFor(data), request.headers.get(CSP_NONCE_HEADER));
}

// =========================================================================
// [2] NAVEGADOR: GET /gate -> chama o gate, grava a sessão e abre a jornada
// =========================================================================

function readHandoff(): Handoff | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    sessionStorage.removeItem(HANDOFF_KEY); // uso único
    return raw ? (JSON.parse(raw) as Handoff) : null;
  } catch (_) {
    return null;
  }
}

function errorUrl(code: string, handoff: Handoff | null): string {
  const params = new URLSearchParams({ status: "error", code });
  if (handoff?.return_uri) params.set("return_uri", handoff.return_uri);
  if (handoff?.offer_id) params.set("offer_id", handoff.offer_id);
  if (handoff?.product_id) params.set("product_id", handoff.product_id);
  return `/financialGatewayGate?${params.toString()}`;
}

/** Página pedida (`target_url`) com as UTMs da chamada: aberta sem login quando não há token. */
function targetWithUtm(handoff: Handoff): string {
  const parsed = new URL(handoff.target_url || "/", window.location.origin);
  for (const key of ["utm_source", "utm_medium", "utm_campaign"] as const) {
    const value = handoff[key];
    if (value) parsed.searchParams.set(key, value);
  }
  return `${parsed.pathname}${parsed.search}`;
}

async function runHandoff(): Promise<void> {
  const handoff = readHandoff();
  if (!handoff) {
    window.location.replace(errorUrl("GATE_HANDOFF_MISSING", handoff));
    return;
  }

  const { auth_token, ...fields } = handoff;
  // Sem token e com página: abre a página sem login (se ela exigir login, ela mesma pede)
  if (!auth_token && fields.target_url) {
    window.location.replace(targetWithUtm(handoff));
    return;
  }
  // Sem ambiente informado pelo parceiro, vale o ambiente do app
  const body = { ...fields, environment: fields.environment || getDefaultSbxEnvironment(), ...sessionModeField() };
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || "";

  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/financial-gateway-gate`, {
      method: "POST",
      credentials: "include", // no mesmo domínio, a sessão vem por cookie
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        // Sem token: a função responde com o login e a ação assinada
        ...(auth_token ? { "x-access-token": auth_token } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as GateAjaxResponse;

    if (res.ok && data.success && data.redirect_url) {
      setSessionToken(data.session_token);
      if (data.environment) setSbxEnvironmentPreference(data.environment);
      window.location.replace(appPath(data.redirect_url));
      return;
    }
    // Token da Superbid vencido, inválido ou ausente: login com o destino assinado (a jornada segue depois)
    if ((data.code === "SESSION_EXPIRED" || data.code === "UNAUTHORIZED") && data.fallback_url) {
      window.location.replace(appPath(data.fallback_url));
      return;
    }
    window.location.replace(errorUrl(data.code || "GENERIC_ERROR", handoff));
  } catch (_) {
    window.location.replace(errorUrl("GENERIC_ERROR", handoff));
  }
}

// O StrictMode do React roda o efeito duas vezes em dev; a chave é de uso único.
let handoffStarted = false;

function GateBridge() {
  const { view } = Route.useSearch();

  useEffect(() => {
    if (handoffStarted) return;
    handoffStarted = true;
    void runHandoff();
  }, []);

  // Skeleton da página de destino: a troca não é percebida
  if (view === "home") return createElement(HomeSkeleton);
  if (view === "ofertas") return createElement(OffersSkeleton);
  if (view === "login") {
    return createElement("div", { className: "min-h-screen bg-white dark:bg-neutral-950" });
  }
  return createElement(AuthGateSkeleton);
}

export const Route = createFileRoute("/gate")({
  // Página interna: fora do Google
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  // Só o tipo de tela de espera; sem ele (ou com outro valor), o skeleton da jornada
  validateSearch: (search: Record<string, unknown>): { view?: GateView } => ({
    view: GATE_VIEWS.includes(search.view as GateView) ? (search.view as GateView) : undefined,
  }),
  server: {
    handlers: {
      POST: ({ request }) => handlePost(request),
    },
  },
  component: GateBridge,
});
