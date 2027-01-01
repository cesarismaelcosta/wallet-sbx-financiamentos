/**
 * @fileoverview EDGE GATEWAY DE ENTRADA (Autenticação Exclusiva SBX & Roteamento Stateless)
 * @path supabase/functions/financial-gateway-gate/index.ts
 * @version 6.4.0
 *
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: ZERO-TRUST & STATELESS HANDOFF
 * ============================================================================
 * Atua como a porta de entrada (Front Door) unificada para o ecossistema.
 * Respeita estritamente a premissa de que a borda recebe obrigatoriamente o
 * token bruto da Superbid (`sbx_access_token`) enviado por sistemas externos ou pelo Sandbox.
 *
 * [EVOLUÇÃO v6.1.0 - OTIMIZAÇÃO EDGE & CORREÇÃO eTLD+1]:
 * 1. {Single Parse}: Eliminação de parse redundante do body para economizar CPU/RAM.
 * 2. {Apex Domain Resolution}: Novo algoritmo de `eTLD+1` para suportar TLDs duplos
 *    brasileiros (ex: .com.br, .net.br), garantindo o correto isolamento de SameSite cookies.
 *
 * [FLUXO OPERACIONAL DA BORDA]:
 * 1. Entrada Exclusiva SBX: O `auth_token` recebido é tratado sempre como o token bruto/opaco.
 * 2. Validação Upstream: Valida o token no `/account/v2/user/me` da Superbid.
 * 3. Hidratação PII: Monta o perfil do usuário e assina (S2S Bypass).
 * 4. Roteamento Rápido: Repassa o ID da oferta para o Orquestrador (que fará a busca condicional).
 * 5. Emissão Stateless: Handoff seguro via fragmento da URL (Zero-Trust).
 *
 * [v6.2.0 - JORNADA PELA PONTE /gate]:
 * 6. {Destino sempre no app}: o domínio da página de destino vem de onde a chamada partiu quando
 *    é o próprio app (ponte /gate ou Sandbox), depois de `FRONTEND_URL`, da URL devolvida pelo
 *    orquestrador ou do `target_url` (`resolveAppOrigin`). Nunca do `return_uri`: ele é a página
 *    do parceiro (ex.: oferta na Superbid) e serve só para voltar em caso de erro.
 * 7. {Ambiente}: sem `environment`, vale `production` (a ponte /gate já manda o ambiente do app).
 * 8. {Token da Superbid vencido ou inválido}: continua respondendo 401 `SESSION_EXPIRED`, agora com
 *    `fallback_url` = login com o destino assinado (`handoff_token`, `buildSigninFallback`). Depois
 *    do login a jornada segue: página (`target_url`) → a própria página; oferta e/ou produto → o
 *    destino assinado leva a ação (`action=CONSULT`) e o `sbx-auth` a refaz no orquestrador, que
 *    decide a rota, como no caminho feliz (v6.3.0; antes ia para a lista de ofertas, rota fixa).
 *    As UTMs recebidas vão junto no destino e o login grava a visita com elas. Os demais erros
 *    continuam indo para a tela `/financialGatewayGate`.
 * 9. {Sem token (v6.4.0)}: pessoa sem login na Superbid. Responde 401 `UNAUTHORIZED` com o mesmo
 *    `fallback_url` (login com a ação assinada), sem alerta de sistema (é o caminho normal de quem
 *    não está logado). A ponte /gate já abre direto, sem chamar a função, a página (`target_url`)
 *    pedida sem token.
 *
 * [ALERTAS]: todo erro do gate (inclusive SESSION_EXPIRED) dispara o alerta de sistema, menos a
 * chamada sem token (`UNAUTHORIZED`, v6.4.0), que é o caminho normal de quem não está logado. O alerta é
 * aqui, no servidor (`sendSystemAlert`, `_shared/alert.ts`), antes de responder. A tela
 * `/financialGatewayGate` não envia mais alerta: sem sessão ainda criada, a chamada dela
 * ao `notification-system-message` voltava 401 e o alerta se perdia.
 * Desde 23/12/2026 vai para o grupo do código (`gateAlertKey`): Segurança, Operação ou Integração.
 *
 * Histórico:
 * - 01/01/2027: comentário dos códigos de oferta (não achado = OFFER_NOT_FOUND; vendido agora simula). Nada muda.
 * - 31/12/2026: `recentAccounts` lê o banco pela conexão direta e não recebe mais o cliente (v223).
 * - 31/12/2026: a falha da sbX é gravada em simulation_events (`_shared/lookup-failures.ts`). A resposta não muda (v216).
 * - 30/12/2026: a ponte /gate avisa quando o login é por cookie (`session_mode: "cookie"`), e o token não vai no corpo (v211).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: oferta inexistente ou indisponível sai como `OFFER_NOT_FOUND`, pelo código que o orquestrador devolve. Antes
 *   virava `GENERIC_ERROR`: o alerta ia para o grupo errado e a tela pedia para tentar de novo (v191).
 * - 29/12/2026: o alerta diz quem foi (quando a Superbid confirmou), a oferta, o domínio que chamou, a cidade e as contas
 *   que usaram o IP em 24 h (v190). A resposta ao cliente não muda.
 * - 25/12/2026: lint sem erro: `const` no que nunca muda (v124). Nada muda no funcionamento.
 * - 25/12/2026: volta de comentário antigo que tinha saído, com a regra atual (v112). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { sql } from "../_shared/db.ts";
import { recordLookupFailure } from "../_shared/lookup-failures.ts";
import { serve } from "../_shared/deps/http.ts";
import { generateSessionToken, generateExchangeToken, hashUserAgent } from "../_shared/jwt.ts";
import { hasBackofficeAccess } from "../_shared/backoffice-access.ts";
import { getEdgeClientIp, signedClientIpHeaders } from "../_shared/client-ip.ts";
import { withSecurity } from "../_shared/server.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import { gateAlertKey } from "../_shared/alert-catalog.ts";
import { type AlertPerson, cleanUrl, originFromRequest, recentAccounts } from "../_shared/alert-details.ts";
import { createClient } from "../_shared/deps/supabase.ts";
import { getSafeRedirectUrl, getSafeCorsOrigin } from "../_shared/security.ts";
import { matchesDomain, PARTNER_DOMAINS } from "../_shared/allowed-domains.ts";
import type { BFFUserProfile, UpstreamDocument, UpstreamPhone } from "../_shared/types.ts";
import { HOME_ROUTE, SIGNIN_ROUTE } from "../_shared/app-routes.ts";

/** Corpo aceito pelo gate (form ou JSON). */
type GatePayload = {
  environment?: string;
  auth_token?: string;
  offer_id?: string;
  product_id?: string | number;
  return_uri?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  target_url?: string;
  entity_id?: string | null;
  [key: string]: unknown;
};
import { signS2SEntity, signSigninParameters } from "../_shared/s2s.ts";
import { getSupabasePublishableKey, getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

const ENV_URLS = {
  production: {
    api: "https://api.s4bdigital.net",
  },
  staging: {
    api: "https://stgapi.s4bdigital.net",
  },
};

/**
 * RESOLUÇÃO DA ORIGEM DO APP DE DESTINO: só o domínio de uma URL completa; caminho relativo ou URL inválida = vazio.
 * Nunca passar aqui o Origin/Referer da chamada: no form POST cross-domain eles apontam para o REMETENTE (Superbid),
 * e o destino sairia no domínio errado. A origem da chamada só é aceita em `resolveAppOrigin`, quando é o próprio app.
 */
const originFromUrl = (candidate?: string): string => {
  if (!candidate || !/^https?:\/\//i.test(candidate)) return "";
  try {
    return new URL(candidate).origin;
  } catch (_) {
    return "";
  }
};

/** O domínio é de um parceiro que chama a ponte (ex.: www.superbid.net): o destino nunca é montado nele. */
const isPartnerOrigin = (origin: string): boolean => {
  try {
    return matchesDomain(new URL(origin).hostname, PARTNER_DOMAINS);
  } catch (_) {
    return false;
  }
};

/**
 * Domínio do app onde a jornada abre. Ordem: origem da chamada quando é o próprio app (ponte /gate
 * ou Sandbox), `FRONTEND_URL`, URL devolvida pelo orquestrador, `target_url`. Nunca o `return_uri`
 * (página do parceiro). Só origens da lista de domínios aceitos (`getSafeCorsOrigin`).
 */
const resolveAppOrigin = (req: Request, candidates: (string | undefined)[] = []): string => {
  const requestOrigin = getSafeCorsOrigin(req.headers.get("origin")) || "";
  const ordered = [
    requestOrigin && !isPartnerOrigin(requestOrigin) ? requestOrigin : "",
    originFromUrl(Deno.env.get("FRONTEND_URL") || ""),
    ...candidates.map((candidate) => originFromUrl(candidate)),
  ];
  for (const origin of ordered) {
    const safeOrigin = origin ? getSafeCorsOrigin(origin) : "";
    if (safeOrigin && !isPartnerOrigin(safeOrigin)) return safeOrigin;
  }
  return "";
};

/**
 * Login com o destino assinado (`handoff_token`, 15 min) para o token da Superbid vencido ou
 * inválido: depois do login a jornada segue. Com página (`target_url`), ela; com oferta e/ou
 * produto, a ação (`CONSULT`), que o `sbx-auth` refaz no orquestrador (ele decide a rota). As UTMs
 * recebidas vão junto.
 */
const buildSigninFallback = async (payload: GatePayload): Promise<string> => {
  let targetPath = HOME_ROUTE;
  const safeTarget = payload.target_url ? getSafeRedirectUrl(String(payload.target_url)) : "";
  const hasTargetPage = safeTarget.startsWith("/") && !safeTarget.startsWith("//");
  if (hasTargetPage) targetPath = safeTarget;
  // Sem página: a ação do clique (lote e/ou produto), como o caminho feliz manda ao orquestrador
  const offerId = !hasTargetPage && payload.offer_id ? String(payload.offer_id).slice(0, 32) : null;
  const productId = !hasTargetPage ? Number(payload.product_id) || null : null;

  const [path, query = ""] = targetPath.split("?");
  const params = new URLSearchParams(query);
  for (const key of ["utm_source", "utm_medium", "utm_campaign"] as const) {
    const value = payload[key];
    if (typeof value === "string" && value) params.set(key, value.slice(0, 100));
  }
  const targetUrl = params.toString() ? `${path}?${params.toString()}` : path;

  const handoffToken = await signSigninParameters({
    visit_id: null,
    visit_update_id: null,
    target_url: targetUrl,
    origin_url: targetUrl,
    action: offerId || productId ? "CONSULT" : null,
    offer_id: offerId,
    product_id: productId,
  });
  return `${SIGNIN_ROUTE}?handoff_token=${handoffToken}`;
};

// ✨ [FIX 3]: Resolve o domínio principal considerando extensões duplas (.com.br, .net.br)
const getApexDomain = (hostname: string): string => {
  const parts = hostname.split(".");
  if (parts.length <= 2) return hostname;
  const secondToLast = parts[parts.length - 2];
  if (["com", "net", "org", "co", "gov", "edu", "mil", "jus"].includes(secondToLast)) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
};

serve(
  withSecurity("financial-gateway-gate", async (req: Request) => {
    const originPath = req.headers.get("origin") || req.headers.get("referer") || "/";

    debugLog("[GATEWAY-INSPECT] Requisição recebida (Exclusive SBX Gateway)", {
      method: req.method,
      url: req.url,
      contentType: req.headers.get("content-type"),
    });

    // =====================================================================
    // [STEP 1] NEGOCIAÇÃO DE CONTEÚDO E SINGLE PARSE
    // =====================================================================
    const contentType = req.headers.get("content-type") || "";
    const accept = req.headers.get("accept") || "";
    const isAjax = contentType.includes("application/json") || accept.includes("application/json");

    // [ORIGEM]: só aceita pedido vindo de um domínio de _shared/allowed-domains.ts,
    // a mesma lista do CORS. Checado ANTES de ler o corpo (o token não é lido). Sem isso, um site
    // qualquer postava um formulário direto aqui (POST de formulário não passa por CORS) e fazia o
    // navegador da vítima entrar com o token de outra pessoa (login CSRF). Mesmo código de erro da
    // ponte /gate (src/routes/gate.ts). A lista será fechada nas URLs exatas quando forem definidas.
    const requestOrigin = req.headers.get("origin");
    if (!getSafeCorsOrigin(requestOrigin)) {
      return await respondWithError(
        isAjax,
        403,
        "GATE_ORIGIN_NOT_ALLOWED",
        `Origem não permitida: ${requestOrigin || "(sem Origin)"}`,
        getSafeRedirectUrl("/"),
        req,
        {},
      );
    }

    let payload: GatePayload = {};
    let userId = "";
    /** Quem a Superbid confirmou, só para o alerta (sai mascarado). */
    let caller: AlertPerson | null = null;

    try {
      if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
        const formData = await req.formData();
        payload = Object.fromEntries(formData.entries()) as GatePayload;
      } else {
        // ✨ [FIX 1]: Parse do JSON acontece uma vez só
        payload = await req.json();
      }
      
      if (payload) {
        debugLog("[GATEWAY-INSPECT] Payload parseado e sanitizado", {
          keys: Object.keys(payload).filter(k => k !== "auth_token") // Não loga o token bruto
        });
      }
    } catch (e) {
      return await respondWithError(
        isAjax,
        400,
        "BAD_REQUEST",
        "Payload inválido ou vazio.",
        getSafeRedirectUrl(payload?.return_uri || originPath),
        req,
        payload || {},
      );
    }

    const {
      environment,
      auth_token,
      offer_id,
      product_id,
      return_uri,
      utm_source,
      utm_medium,
      utm_campaign,
      target_url,
    } = payload;

    // =====================================================================
    // [STEP 2] RESOLUÇÃO DE CREDENCIAL SBX (Header Custom > Payload)
    // =====================================================================
    let inputToken = req.headers.get("x-access-token") || "";

    if (!inputToken && payload?.auth_token) {
      inputToken = String(payload.auth_token).trim();
    }

    // 🔒 [SECURITY PATCH]: Purga o token do payload IMEDIATAMENTE
    if (payload?.auth_token) {
      delete payload.auth_token;
    }

    if (!inputToken) {
      // [v6.4.0] Sem token: login com a ação assinada (como no token vencido)
      let signinFallback = "";
      try {
        signinFallback = await buildSigninFallback(payload);
      } catch (signErr) {
        debugLog("[Edge Gateway] Falha ao assinar o destino do login sem token. Segue para a tela de erro.", signErr);
      }
      if (signinFallback) {
        return await respondWithError(
          isAjax,
          401,
          "UNAUTHORIZED",
          "Credencial de acesso SBX ausente: login na Wallet.",
          getSafeRedirectUrl(return_uri),
          req,
          payload,
          signinFallback,
        );
      }
      return await respondWithError(
        isAjax,
        400,
        "BAD_REQUEST",
        "Credencial de acesso SBX ausente (Headers e Payload vazios).",
        getSafeRedirectUrl(return_uri),
        req,
        payload,
      );
    }

    try {
      // Sem ambiente informado vale produção (a ponte /gate manda o ambiente do app)
      const activeEnvironment = environment || "production";
      const urls = ENV_URLS[activeEnvironment as keyof typeof ENV_URLS] || ENV_URLS.production;

      // =====================================================================
      // [STEP 3] PROCESSAMENTO EXCLUSIVO DO TOKEN BRUTO DA SUPERBID
      // =====================================================================
      let sbx_access_token = "";
      let finalJwt = "";

      let sanitizedInputToken = String(inputToken).trim();

      if (sanitizedInputToken.startsWith("{") && sanitizedInputToken.endsWith("}")) {
        try {
          const parsedTokenJson = JSON.parse(sanitizedInputToken);
          if (parsedTokenJson.access_token) {
            sanitizedInputToken = parsedTokenJson.access_token;
            debugLog("[GATEWAY-AUTH] JSON do OAuth detectado. access_token extraído com sucesso.");
          }
        } catch (e) {
          debugLog("[GATEWAY-AUTH] Falha ao parsear JSON, mantendo string original.", { error: String(e) });
        }
      }

      sbx_access_token = sanitizedInputToken;
      debugLog("[GATEWAY-AUTH] Validando token bruto da Superbid no endpoint /me...");

      /** Registra que a sbX falhou ao devolver o cadastro. */
      const recordFailure = (error: unknown) => recordLookupFailure(sql, req, { origin: "sbx", event: "customer_lookup", step: "sign_in", error, raw: { environment: activeEnvironment } });
      const userCheckRes = await fetch(`${urls.api}/account/v2/user/me`, {
        method: "GET",
        headers: { Authorization: `Bearer ${sbx_access_token}` },
      }).catch((err: unknown) => {
        recordFailure(err);
        throw err;
      });

      // [F18]: a Superbid responde 403 (não só 401) para token inválido/expirado
      // no /me -- ambos significam sessão de origem inválida, não falha técnica.
      if (userCheckRes.status === 401 || userCheckRes.status === 403) {
        throw new Error("SESSION_EXPIRED: O token bruto da Superbid fornecido é inválido ou expirou na origem.");
      }
      if (!userCheckRes.ok) {
        recordFailure({ status: userCheckRes.status });
        throw new Error(`UPSTREAM_USER_ERROR (${userCheckRes.status}): Falha ao autenticar usuário na Superbid.`);
      }

      const upstreamUserData = await userCheckRes.json();
      const account = upstreamUserData.userAccounts?.[0];
      userId = String(account?.id || "");
      
      // Extraindo as variáveis do Fat Token Handoff direto do upstream
      const userName = account?.basicInfo?.fullName || "";
      const login = account?.credentials?.login || "";
      if (userId) caller = { userId, login, email: account?.basicInfo?.email?.address || "" };

      if (!userId) {
        throw new Error("USER_NOT_FOUND: Não foi possível identificar o ID do usuário através do login Superbid.");
      }

      // Assinatura com environment, userId, userName, login (+ backofficeAccess: só mostra o link no avatar)
      const newTokenData = await generateSessionToken(activeEnvironment, userId, userName, login, undefined, {
        backofficeAccess: await hasBackofficeAccess(login),
      });
      
      finalJwt = newTokenData.session_token;
      debugLog("[GATEWAY-AUTH] JWT interno emitido com sucesso para o orquestrador.");

      // =====================================================================
      // [STEP 4] HIDRATAÇÃO DE PERFIL (BFF Mapping - Suporte PF / PJ)
      // =====================================================================
      let userProfile: BFFUserProfile = {
        entity_id: userId,
        entity_type: "F",
        name: "Usuário Verificado",
        document: "",
        document_rg: "",
        email: "",
        phone: "",
        birth_date: "",
        gender: "M",
        login: "",
        mothers_name: "",
        address: null,
        metadata: { processedAt: new Date().toISOString(), originIp: "proxy-stateless" },
      };

      try {
        if (upstreamUserData) {
          const userData = upstreamUserData;
          const account = userData.userAccounts?.[0];
          const mainAddress = account?.addresses?.[0];
          const isJuridica = account?.type === "J";
          const targetDocTypeName = isJuridica ? "cnpj" : "cpf";
          const rawDocument = account?.documents?.find((doc: UpstreamDocument) => doc.typeName === targetDocTypeName)?.number || "";
          const cleanDocument = rawDocument.replace(/\D/g, "");

          const rawBirthDate = isJuridica ? account?.companyRepresentative?.dateOfBirth : account?.birthDate;
          const formattedBirthDate = rawBirthDate ? String(rawBirthDate).split("T")[0] : "";

          userProfile = {
            entity_id: userId,
            entity_type: account?.type || "F",
            name: account?.basicInfo?.fullName || "",
            document: cleanDocument,
            document_rg: account?.documents?.find((doc: UpstreamDocument) => doc.typeName === "rg")?.number || "",
            email: account?.basicInfo?.email?.address || "",
            phone: account?.phones?.find((p: UpstreamPhone) => p.type === 3)?.fullPhoneNumber || "",
            birth_date: formattedBirthDate,
            gender: isJuridica ? account?.companyRepresentative?.gender || "M" : account?.gender === "M" ? "M" : "F",
            login: account?.credentials?.login || "",
            mothers_name: isJuridica ? account?.companyRepresentative?.mothersName || "" : account?.mothersName || "",
            address: mainAddress
              ? {
                  street: mainAddress.addressLine1 || "",
                  number: mainAddress.number || "",
                  complement: mainAddress.addressLine2 || "",
                  neighborhood: mainAddress.district || "",
                  city: mainAddress.city || "",
                  state: mainAddress.state || "",
                  zip_code: mainAddress.zipCode || "",
                  country: mainAddress.countryIsoKey || "BR",
                }
              : null,
            metadata: { processedAt: new Date().toISOString(), originIp: "proxy" },
          };
        }
      } catch (e) {
        debugLog("[GATEWAY-WARN] Falha ao hidratar perfil completo upstream, utilizando perfil base.", {
          error: String(e),
        });
      }

      // =====================================================================
      // [STEP 5] ORQUESTRAÇÃO DE ROTAS (Target Discovery & Direct Navigation)
      // =====================================================================
      const isDirectVisit = !!target_url;

      const s2sToken = await signS2SEntity(userProfile);

      const rehydratedPayload = {
        action: isDirectVisit ? "VISIT" : "CONSULT",
        target_url: target_url || "",
        timestamp: new Date().toISOString(),
        origin_url: return_uri,
        environment: activeEnvironment,
        s2s_signed_entity: s2sToken,
        offer_id: offer_id || null,
        product_id: product_id ? Number(product_id) : null,
        interaction_context: { utm_source, utm_medium, utm_campaign, origin_url: return_uri },
      };

      debugLog("Iniciando Orquestração de Rota (Exclusive SBX Gateway)...");
      const loginFallbackUrl = `/accounts/signin?redirect_uri=${encodeURIComponent(return_uri as string)}`;

      // [F7/F22/F40]: mesma ordem de headers de borda do infrastructure.ts (cf-connecting-ip primeiro)
      const clientIp = getEdgeClientIp(req);
      const clientUa = req.headers.get("user-agent") || "";

      const orchestratorResponse = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/orchestrator`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: getSupabasePublishableKey(),
          "x-session-token": finalJwt,
          "x-original-url": return_uri as string,
          "x-auth-fallback-url": loginFallbackUrl,
          "user-agent": clientUa,
          // IP do usuário assinado — o orchestrator só confia nele com assinatura válida
          ...(await signedClientIpHeaders(clientIp)),
        },
        body: JSON.stringify(rehydratedPayload),
      });

      const orchestratorData = await orchestratorResponse.json();
      if (!orchestratorResponse.ok) {
        // O código vai junto: a mensagem é o texto para o cliente e não diz qual foi o erro
        throw Object.assign(new Error(`ORCHESTRATOR_FAIL: ${orchestratorData.message}`), {
          orchestratorCode: String(orchestratorData.code ?? ""),
        });
      }

      // 🛡️ [SEGURANÇA]: Reforço (defesa em profundidade) — sanitiza de novo aqui,
      // mesmo já saneado na origem pelo orchestrator, para não depender de um
      // único ponto de proteção.
      let targetUrl = getSafeRedirectUrl(orchestratorData.url);

      // [v6.2.0]: destino sempre no app — nunca no domínio do return_uri (página do parceiro)
      const frontendOrigin = resolveAppOrigin(req, [orchestratorData.url, target_url]);

      if (targetUrl && targetUrl.startsWith("/") && frontendOrigin) {
        targetUrl = `${frontendOrigin}${targetUrl}`;
      }

      // =====================================================================
      // [STEP 6] SMART DELIVERY (Handoff Stateless via Fragmento)
      // =====================================================================
      const apiHost = new URL(Deno.env.get("SUPABASE_URL") || "").hostname;
      const frontendHost = frontendOrigin ? new URL(frontendOrigin).hostname : "";
      
      // ✨ [FIX 3]: Usa o getApexDomain para resolver eTLD+1 seguro
      const isSameSite = frontendHost && apiHost ? getApexDomain(frontendHost) === getApexDomain(apiHost) : false;
      // O site avisa que usa o cookie: o `SUPABASE_URL` da função pode ser o endereço do projeto, e não o domínio próprio
      const safeTokenToReturn = isSameSite || payload.session_mode === "cookie" ? "" : finalJwt;

      const responseHeaders = new Headers();
      responseHeaders.set(
        "Access-Control-Allow-Origin",
        getSafeCorsOrigin(req.headers.get("origin") || req.headers.get("referer")),
      );

      if (isAjax) {
        responseHeaders.set("Content-Type", "application/json");
        responseHeaders.set("Set-Cookie", `session_token=${finalJwt}; Path=/; HttpOnly; Secure; SameSite=Lax`);

        return new Response(
          JSON.stringify({
            success: true,
            redirect_url: targetUrl,
            environment: activeEnvironment,
            ...(safeTokenToReturn ? { session_token: safeTokenToReturn } : {}),
          }),
          { status: 200, headers: responseHeaders },
        );
      }

      if (!frontendOrigin) {
        throw new Error("BAD_REQUEST: Origem do aplicativo de destino não pôde ser resolvida para o handoff.");
      }

      const exchangeToken = await generateExchangeToken({
        environment: activeEnvironment as "staging" | "production",
        userId,
        userName: userProfile.name,
        login: userProfile.login,
        aud: frontendOrigin,
        uah: hashUserAgent(clientUa),
      });

      const handoffUrl =
        `${targetUrl}` +
        (targetUrl.includes("?") ? "&" : "?") +
        `#xt=${encodeURIComponent(exchangeToken)}`;

      responseHeaders.set("Location", handoffUrl);
      responseHeaders.set("Cache-Control", "no-store, no-cache, must-revalidate");
      return new Response(null, { status: 302, headers: responseHeaders });

    } catch (caught: unknown) {
      const err = caught as Error & { orchestratorCode?: string };
      debugLog("🚨 [Edge Gateway] Erro interceptado:", err.message);

      const safeReturnUri = getSafeRedirectUrl(return_uri || originPath);
      let errorCode = "GENERIC_ERROR";
      let statusCode = 400;
      const msg = (err.message || "").toUpperCase();

      if (msg.includes("UPSTREAM_USER_ERROR")) {
        errorCode = "SBX_LOADER_FAIL_USER";
        statusCode = 422;
      } else if (msg.includes("SESSION_UPSTREAM_EXPIRED") || msg.includes("SESSION_EXPIRED")) {
        errorCode = "SESSION_EXPIRED";
        statusCode = 401;
      } else if ([msg, err.orchestratorCode].some((text) => text?.includes("OFFER_NOT_FOUND") || text?.includes("OFFER_NOT_AVAILABLE"))) {
        // OFFER_NOT_FOUND: lote não achado na Superbid (hydrate-data.ts); OFFER_NOT_AVAILABLE: código antigo, tratado igual
        errorCode = "OFFER_NOT_FOUND";
        statusCode = 404;
      } else if (msg.includes("UPSTREAM_OFFER_ERROR")) {
        errorCode = "SBX_LOADER_FAIL_OFFER";
        statusCode = 422;
      } else if (msg.includes("BAD_REQUEST")) {
        errorCode = "SBX_LOADER_FAIL_BAD_REQUEST";
      } else if (msg.includes("VALIDATION")) {
        errorCode = "ORCHESTRATOR_FAIL_VALIDATION";
        statusCode = 422;
      } else if (msg.includes("TARGET_URL") || msg.includes("OBRIGATÓRIA")) {
        errorCode = "ORCHESTRATOR_FAIL_INVALID_TARGET_URL";
        statusCode = 422;
      } else if (msg.includes("CONFIGURAÇÃO") || msg.includes("DESTINO")) {
        errorCode = "ORCHESTRATOR_FAIL_CONFIG";
        statusCode = 422;
      } else if (msg.includes("VISITA")) {
        errorCode = "ORCHESTRATOR_FAIL_VISIT_INVALID";
        statusCode = 422;
      } else if (msg.includes("OFFER")) {
        errorCode = "ORCHESTRATOR_FAIL_OFFER";
        statusCode = 422;
      }

      payload.entity_id = userId || null;

      // [v6.2.0]: token da Superbid vencido ou inválido → login com o destino assinado
      if (errorCode === "SESSION_EXPIRED") {
        let signinFallback = "";
        try {
          signinFallback = await buildSigninFallback(payload);
        } catch (signErr) {
          debugLog("[Edge Gateway] Falha ao assinar o destino do login. Segue para a tela de erro.", signErr);
        }
        if (signinFallback) {
          return await respondWithError(isAjax, statusCode, errorCode, err.message, safeReturnUri, req, payload, signinFallback, caller);
        }
      }

      return await respondWithError(isAjax, statusCode, errorCode, err.message, safeReturnUri, req, payload, "", caller);
    }
  }),
);

/**
 * Alerta de sistema de um erro do gate (todos os códigos). Só campos não sensíveis do
 * payload (lista permitida): nunca auth_token. `caller`: quem a Superbid confirmou; no login
 * inválido ela não diz quem é, e o alerta mostra as contas que usaram o IP em 24 h. Não lança: falha no alerta não muda a resposta.
 */
async function alertGateError(
  statusCode: number,
  code: string,
  message: string,
  req: Request,
  originalPayload: Record<string, unknown>,
  caller: AlertPerson | null,
): Promise<void> {
  const details: Record<string, unknown> = {};
  for (const key of [
    "environment", "offer_id", "product_id", "entity_id", "return_uri",
    "utm_source", "utm_medium", "utm_campaign", "target_url",
  ]) {
    const value = originalPayload?.[key];
    if (value === undefined || value === null || value === "") continue;
    // Endereço sem os parâmetros que podem ter segredo
    details[key] = key === "return_uri" || key === "target_url" ? cleanUrl(value) : value;
  }
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), {
      auth: { persistSession: false },
    });
    const ip = getEdgeClientIp(req);
    const [origin, ipAccounts] = await Promise.all([originFromRequest(req, ip), recentAccounts(ip, caller?.userId)]);
    await sendSystemAlert(supabase, {
      alert: gateAlertKey(code),
      context: "financial-gateway-gate",
      subject: `Erro de Jornada no Gate: ${code}`,
      message: message || `Erro de jornada no gate (código ${code}).`,
      details: {
        who: caller,
        doing: "Entrando na Wallet pela Superbid",
        page: String(originalPayload?.return_uri ?? ""),
        productId: originalPayload?.product_id,
        offer: { id: originalPayload?.offer_id },
        origin,
        ipAccounts,
        rows: [["Domínio que chamou", req.headers.get("origin")], ["Código do erro", code]],
      },
      rawPayload: {
        error_code: code,
        http_status: statusCode,
        client_ip: ip,
        user_agent: (req.headers.get("user-agent") || "").slice(0, 500),
        ...details,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (caught: unknown) {
    debugLog("[financial-gateway-gate] Falha ao disparar alerta:", (caught as Error)?.message);
  }
}

/**
 * Resposta de erro do gate (JSON no modo AJAX, redirecionamento no formulário).
 * Com `signinFallback` (token da Superbid vencido), devolve o login com o destino assinado em vez
 * da tela de erro: no AJAX, em `fallback_url`; no formulário, redirecionando para ele no app.
 */
async function respondWithError(
  isAjax: boolean,
  statusCode: number,
  code: string,
  message: string,
  safeReturnUri: string,
  req: Request,
  originalPayload: Record<string, unknown> = {},
  signinFallback = "",
  caller: AlertPerson | null = null,
): Promise<Response> {
  // Sem token (UNAUTHORIZED) é o caminho normal de quem não está logado: sem alerta
  if (code !== "UNAUTHORIZED") await alertGateError(statusCode, code, message, req, originalPayload, caller);
  const headers = new Headers();
  headers.set(
    "Access-Control-Allow-Origin",
    getSafeCorsOrigin(req.headers.get("origin") || req.headers.get("referer")),
  );

  if (isAjax) {
    headers.set("Content-Type", "application/json");
    // [F20]: devolve só campos não sensíveis do payload original (lista
    // permitida) -- nunca entity_id, auth_token ou outros dados do chamador.
    const extraData: Record<string, unknown> = {};
    for (const key of ["offer_id", "product_id", "return_uri"]) {
      const value = originalPayload?.[key];
      if (value !== undefined && value !== null && value !== "") {
        extraData[key] = value;
      }
    }
    return new Response(
      JSON.stringify({
        success: false,
        code,
        message,
        ...extraData,
        ...(signinFallback ? { fallback_url: signinFallback } : {}),
      }),
      { status: statusCode, headers },
    );
  }

  // Formulário com token vencido: vai para o login do app com o destino assinado
  if (signinFallback) {
    const appOrigin = resolveAppOrigin(req);
    if (appOrigin) {
      headers.set("Location", `${appOrigin}${signinFallback}`);
      headers.set("Cache-Control", "no-store");
      return new Response(null, { status: 302, headers });
    }
  }

  // 🛡️ [SBXW-29 FIX]: `FRONTEND_URL` (configuração de servidor) vem primeiro
  // e nunca mais caímos para `Origin`/`Referer` do próprio requisitante — esse
  // header não tem autenticação alguma e permitia a um atacante forjar a
  // origem confiável usada para montar a URL de retorno, sobrevivendo até à
  // correção do curinga de CORS (SBXW-15), porque essa resolução de origem
  // não depende da allowlist de CORS. `safeReturnUri` continua como segunda
  // opção porque já passou por `getSafeRedirectUrl` (allowlist), não é um
  // header bruto do cliente.
  const frontendOrigin =
    Deno.env.get("FRONTEND_URL") ||
    originFromUrl(safeReturnUri) ||
    "";

  if (!frontendOrigin) {
    return new Response(
      JSON.stringify({ success: false, code: "CONFIG_ERROR", message: "Origem do front-end não identificada." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  // [F17/F20]: a URL de erro leva só o necessário para a tela. A mensagem
  // técnica e o payload original (entity_id, utm_*, etc.) NÃO vão na query
  // string (histórico do navegador, logs de CDN, Referer) -- ficam nos logs
  // da function. A tela traduz `code` em mensagem amigável.
  logError(`financial-gateway-gate: erro de jornada ${code}`, { message });

  const urlParams = new URLSearchParams({
    status: "error",
    code: code,
    return_uri: safeReturnUri,
  });

  for (const key of ["offer_id", "product_id"]) {
    const value = originalPayload?.[key];
    if (value !== undefined && value !== null && value !== "") {
      urlParams.set(key, String(value));
    }
  }

  const errorUrl = `${frontendOrigin}/financialGatewayGate?${urlParams.toString()}`;
  headers.set("Location", errorUrl);
  return new Response(null, { status: 302, headers });
}