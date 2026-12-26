/**
 * @fileoverview Edge Function: sbx-auth (Proxy de Login, Emissão JWT Stateless & Hidratação de Perfil /me)
 * @path supabase/functions/sbx-auth/index.ts
 *
 * Histórico:
 * - 26/12/2026: TEMPORÁRIO (só DEV): Superbid em manutenção, login sem validação com entity_id fixo
 *   lido de visit_entities, para testar a tela Simulações. Bloco isolado, remover antes do zip de homologação.
 * - 25/12/2026: lint sem erro: explicação nos dois `catch` que ignoram o erro (v124). Nada muda no funcionamento.
 *
 * @version 3.7.0 (refaz a ação pedida antes do login)
 *
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: BFF ZERO-TRUST & S2S DELEGATION
 * ============================================================================
 * Esta função atua como um orquestrador de autenticação (Backend For Frontend).
 *
 * [EVOLUÇÃO v3.2.0 - SIGNED STATE & OMISSÃO SEGURA]:
 * 1. {Zero-Trust}: Lê o `handoff_token` criptografado (se existir) para garantir a integridade da jornada.
 *    Descarta qualquer tentativa do client de forçar rotas.
 * 2. {S2S Bypass}: Emite o `s2s_signed_entity` e bate no Orquestrador via POST.
 * 3. {Thin Payload}: Omissão estrita (não apenas envio de 'null') de `visit_id` 
 *    e `visit_update_id` para logins limpos, evitando bloqueios no Gatekeeper 
 *    e garantindo integridade das chaves estrangeiras no PostgreSQL.
 *
 * [v3.3.0 - VISITA ANÔNIMA (home e ofertas sem login, `public-gateway`)]:
 * 4. {Dono da visita do destino}: o handoff pode trazer uma visita aberta sem login. Antes de
 *    usá-la, a função confere o dono em `visit_entities`:
 *    - visita do próprio cliente → mantém (como antes);
 *    - visita sem dono → o orquestrador grava o cliente nela (VISIT com `visit_id` e
 *      `s2s_signed_entity`); o índice único `visit_entities_visit_id_key` garante um único dono;
 *    - visita de outra pessoa ou inexistente → descarta e abre uma visita nova (login limpo).
 * 5. {Assinatura da visita anônima (v3.4.0)}: a visita sem dono só recebe o cliente se o destino
 *    assinado trouxer o `visit_sig` certo (`_shared/visit-signature.ts`), que só tem quem abriu a
 *    visita. Sem a assinatura certa, abre uma visita nova. O `visit_sig` sai do destino antes de
 *    seguir (a visita passa a ter dono e a URL volta a ter só os ids).
 * 6. {UTMs do destino (v3.5.0)}: quando o destino assinado traz UTMs (ex.: login pedido pela ponte
 *    /gate com o token da Superbid vencido), a visita aberta no login é gravada com elas em vez de
 *    `sbx-auth-login`, e as UTMs saem do destino (ficam só na visita).
 * 7. {Visita de outro cliente (v3.6.0)}: descartada, e o destino vira a home.
 * 8. {Ação pedida antes do login (v3.7.0)}: se o destino assinado traz `action=CONSULT` (clique em
 *    "Simular" ou num produto sem login, ponte /gate com o token da Superbid vencido), a função
 *    refaz o CONSULT no orquestrador com o lote e/ou o produto (e a visita, quando vale) e devolve
 *    a URL que ele decidir. Se o CONSULT falhar, o login vale e o destino é a tela de erro da
 *    jornada (`JOURNEY_ERROR_ROUTE`) com o código, voltando depois para a página de origem.
 *
 * -------------------------------------------------------------------------
 * [BANCO] visit_entities — índice único (um dono por visita) — migração 20261128220000
 * -------------------------------------------------------------------------
 * CREATE UNIQUE INDEX IF NOT EXISTS visit_entities_visit_id_key
 *   ON public.visit_entities (visit_id);
 * Leitura aqui pelo `db_edge_worker` (`_shared/db.ts`): select em visits e visit_entities.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { generateSessionToken } from "../_shared/jwt.ts";
import { hasBackofficeAccess } from "../_shared/backoffice-access.ts";
import { getEdgeClientIp, signedClientIpHeaders } from "../_shared/client-ip.ts";
import { HOME_ROUTE, JOURNEY_ERROR_ROUTE, SIGNIN_ROUTE } from "../_shared/app-routes.ts";
import { withSecurity } from "../_shared/server.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { sql } from "../_shared/db.ts";
import { verifyVisitSignature } from "../_shared/visit-signature.ts";
import type { BFFUserProfile, UpstreamDocument, UpstreamPhone } from "../_shared/types.ts";

// ✨ IMPORT DO CARTÓRIO (Zero-Trust Navigation)
import { verifySigninParameters, signS2SEntity } from "../_shared/s2s.ts";
import { getSupabasePublishableKey } from "../_shared/supabase-keys.ts";

const ENV_URLS = {
  production: "https://api.s4bdigital.net",
  staging: "https://stgapi.s4bdigital.net",
};

const IDP_URLS = {
  production: "https://accounts.superbid.net",
  staging: "https://accounts.stage.superbid.net",
};

const SUPERBID_ERROR_MAP: Record<
  string,
  {
    expected_status: number;
    code: string;
    message: string;
    action: "show_inline_error" | "show_banner_error" | "redirect";
    redirect_path?: string;
  }
> = {
  invalid_grant: { expected_status: 400, code: "CREDENTIALS_INVALID", message: "Usuário ou senha inválidos", action: "show_inline_error" },
  invalid_request: { expected_status: 400, code: "CREDENTIALS_INVALID", message: "Usuário ou senha inválidos", action: "show_inline_error" },
  inactive_user: { expected_status: 400, code: "ACCOUNT_BLOCKED", message: "Este usuário encontra-se bloqueado no sistema. Por favor, entre em contato com nossa central de relacionamento", action: "show_banner_error" },
  email_not_validated: { expected_status: 400, code: "EMAIL_PENDING", message: "Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada e clique no link para ativar sua conta.", action: "show_banner_error" },
  password_expired: { expected_status: 400, code: "PASSWORD_EXPIRED", message: "Sua senha expirou devido às políticas de segurança e precisa ser atualizada. Verifique seu e-mail.", action: "show_banner_error" },
  weak_password: { expected_status: 400, code: "WEAK_PASSWORD", message: "Sua senha atual não está de acordo com nossos padrões de segurança.", action: "redirect", redirect_path: "/forgot-password" },
  user_not_face_checked: { expected_status: 400, code: "FACECHECK_REQUIRED", message: "Identificamos que você ainda não realizou a biometria facial em seu cadastro. Vamos guiar você por essa jornada. ", action: "redirect", redirect_path: "/signin" },
  documents_disapproved: { expected_status: 400, code: "DOCS_UNDER_REVIEW", message: "Ainda estamos validando a sua documentação, aguarde mais algumas horas.", action: "show_banner_error" },
  documents_waiting_validation: { expected_status: 400, code: "DOCS_UNDER_REVIEW", message: "Ainda estamos validando a sua documentação, aguarde mais algumas horas.", action: "show_banner_error" },
  device_not_trusted: { expected_status: 403, code: "DEVICE_NOT_TRUSTED", message: "Dispositivo não autorizado. É necessário autorizá-lo através de biometria facial. Vamos te guiar por essa jornada.", action: "redirect", redirect_path: "/signin" },
  new_device_requires_facecheck: { expected_status: 403, code: "DEVICE_NOT_TRUSTED", message: "Novo dispositivo detectado. É necessário autorizá-lo através de biometria facial. Vamos te guiar por essa jornada.", action: "redirect", redirect_path: "/signin" },
  "400": { expected_status: 400, code: "BAD_REQUEST", message: "Ocorreu um erro ao processar sua requisição. Verifique os dados e tente novamente.", action: "show_banner_error" },
  "406": { expected_status: 406, code: "INVALID_QUERY", message: "Parâmetros de requisição inválidos ou bloqueados por segurança.", action: "show_banner_error" },
  "429": { expected_status: 429, code: "RATE_LIMIT", message: "Identificamos muitas tentativas de login, aguarde alguns minutos.", action: "show_banner_error" },
};

serve(
  withSecurity("sbx-auth", async (req: Request) => {
    // [F7/F22/F40]: mesma ordem de headers de borda do infrastructure.ts (cf-connecting-ip primeiro)
    const clientIp = getEdgeClientIp(req);
    const userAgent = req.headers.get("user-agent") || ""; 

    try {
      const body = await req.json();
      
      const { username, password, environment = "staging", handoff_token } = body;

      const sbxBaseUrl = ENV_URLS[environment as keyof typeof ENV_URLS];
      const idpBaseUrl = IDP_URLS[environment as keyof typeof IDP_URLS];

      if (!username || !password) {
        throw new Error(JSON.stringify({ code: "BAD_REQUEST", message: "Login e senha são obrigatórios.", action: "show_banner_error", status: 400 }));
      }

      if (!environment || (environment !== "production" && environment !== "staging")) {
        throw new Error(JSON.stringify({ code: "BAD_REQUEST", message: "Ambiente inválido ou não especificado.", action: "show_banner_error", status: 400 }));
      }

      debugLog(`[sbx-auth] Iniciando autenticação upstream para o usuário no ambiente: ${environment}`);

      // =======================================================================
      // FASE 1: DESCRIPTOGRAFIA DA INTENÇÃO (ZERO-TRUST)
      // =======================================================================
      let safeVisitId: string | null = null;
      let safeVisitUpdateId: string | null = null;
      let safeTargetUrl = HOME_ROUTE; 
      let safeOriginUrl = SIGNIN_ROUTE;
      // [v3.7.0] Ação pedida antes do login (só CONSULT), refeita no orquestrador
      let intentAction: "CONSULT" | null = null;
      let intentOfferId: string | null = null;
      let intentProductId: number | null = null;

      if (handoff_token) {
        try {
          const intent = await verifySigninParameters(handoff_token);
          safeVisitId = intent.visit_id || null;
          safeVisitUpdateId = intent.visit_update_id || null;
          safeTargetUrl = intent.target_url || HOME_ROUTE;
          safeOriginUrl = intent.origin_url || SIGNIN_ROUTE;
          if (intent.action === "CONSULT") {
            intentAction = "CONSULT";
            intentOfferId = intent.offer_id ? String(intent.offer_id) : null;
            intentProductId = Number(intent.product_id) || null;
          }
          debugLog(`[sbx-auth] Handoff Token validado. Restaurando jornada: ${safeVisitId}`);
        } catch (e) {
          debugLog(`[sbx-auth] Handoff Token invalido. Ancorando na Home.`);
        }
      }

      // ╔════════════════════════════════════════════════════════════════════╗
      // ║ TEMPORÁRIO (26/12/2026, só DEV) — Superbid em manutenção              ║
      // ║ Enquanto a Superbid (produção e stage) está fora, o login não valida  ║
      // ║ credenciais nem chama a Superbid: usa um entity_id fixo e monta o      ║
      // ║ cadastro a partir da última visita dele no banco (visit_entities).    ║
      // ║ Serve só para testar a tela Simulações com dados reais.               ║
      // ║ NUNCA vai no zip para homologação: remover este if, o `else {` e o `}` ║
      // ║ que o fecha, e voltar `userId`/`userProfile` abaixo para `const`.      ║
      // ╚════════════════════════════════════════════════════════════════════╝
      const SUPERBID_EM_MANUTENCAO = true;
      let userId: string;
      let userProfile: BFFUserProfile;

      if (SUPERBID_EM_MANUTENCAO) {
        const ENTITY_FIXO = "1847919"; // cadastro com simulações para a tela
        const [row] = await sql`
          SELECT entity_details
            FROM public.visit_entities
           WHERE entity_id = ${ENTITY_FIXO}
           ORDER BY created_at DESC
           LIMIT 1`;
        if (!row?.entity_details) {
          throw new Error(JSON.stringify({ code: "PROVIDER_ERROR", message: "Superbid em manutenção e sem cadastro no banco para o teste.", action: "show_banner_error", status: 503 }));
        }
        userId = ENTITY_FIXO;
        userProfile = row.entity_details as BFFUserProfile;
        debugLog(`[sbx-auth] TEMPORÁRIO: Superbid em manutenção, login sem validação com entity fixo ${ENTITY_FIXO}.`);
      } else {
      // =======================================================================
      // FASE 2: INTEGRAÇÃO UPSTREAM (Handshake OAuth2 Oficial)
      // =======================================================================
      const details = new URLSearchParams();
      details.append("username", String(username).trim());
      
      // ✨ O SEGREDO DO SUCESSO: Força o corte em 20 caracteres igual ao portal oficial
      details.append("password", String(password).slice(0, 20)); 
      
      details.append("grant_type", "password");
      details.append("client_id", "dzqC3VodSoXukD45BQKg3NQU6-faststore");
      details.append("portalid", "2");

      const sbxLoginResponse = await fetch(`${sbxBaseUrl}/account/oauth/token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Forwarded-For": clientIp,
        },
        body: details.toString(),
      });

      const rawResponse = await sbxLoginResponse.text();

      if (!sbxLoginResponse.ok) {
        debugLog("[sbx-auth] ERRO REAL DA SBX:", { status: sbxLoginResponse.status, body: rawResponse });

        let mapKey = String(sbxLoginResponse.status);
        try {
          const jsonError = JSON.parse(rawResponse);
          if (jsonError.error) {
            mapKey = jsonError.error;
          }
        } catch (e) {
          // Resposta que não é JSON: fica o código HTTP em `mapKey`.
        }

        const mappedError = SUPERBID_ERROR_MAP[mapKey];

        if (mappedError) {
          const absoluteRedirectPath = mappedError.redirect_path
            ? `${idpBaseUrl}${mappedError.redirect_path}`
            : undefined;

          throw new Error(JSON.stringify({
            code: mappedError.code,
            message: mappedError.message,
            action: mappedError.action,
            redirect_path: absoluteRedirectPath,
            status: mappedError.code === "CREDENTIALS_INVALID" ? 401 : mappedError.expected_status,
          }));
        }

        throw new Error(JSON.stringify({
          code: "PROVIDER_ERROR",
          message: `Falha no provedor (Erro/Status: ${mapKey})`,
          action: "show_banner_error",
          status: sbxLoginResponse.status,
        }));
      }

      // =======================================================================
      // FASE 3: HIDRATAÇÃO DO PERFIL (/me) - Fetch Nativo Estável
      // =======================================================================
      const sbxData = JSON.parse(rawResponse);
      userId = String(sbxData.userId || "");
      const sbxAccessToken = sbxData.access_token;

      if (!userId || !sbxAccessToken) {
        throw new Error(JSON.stringify({ code: "USER_IDENTIFICATION_FAILED", message: "Não foi possível extrair a identidade ou o token upstream.", action: "show_banner_error", status: 400 }));
      }

      const userRes = await fetch(`${sbxBaseUrl}/account/v2/user/me`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${sbxAccessToken}`,
          "Content-Type": "application/json",
        },
      });

      if (!userRes.ok) {
        throw new Error(JSON.stringify({ code: "PROFILE_FETCH_FAILED", message: `Falha ao carregar perfil na Superbid (${userRes.status})`, action: "show_banner_error", status: userRes.status }));
      }

      const userData = await userRes.json();
      const account = userData.userAccounts?.[0];

      // =======================================================================
      // FASE 4: MAPEAMENTO E NORMALIZAÇÃO DO PERFIL
      // =======================================================================
      const isJuridica = account?.type === "J";
      const targetDocTypeName = isJuridica ? "cnpj" : "cpf";
      const rawDocument = account?.documents?.find((doc: UpstreamDocument) => doc.typeName === targetDocTypeName)?.number || "";
      const cleanDocument = rawDocument.replace(/\D/g, "");
      const rawBirthDate = isJuridica ? account?.companyRepresentative?.dateOfBirth : account?.birthDate;
      const formattedBirthDate = rawBirthDate ? String(rawBirthDate).split("T")[0] : "";

      userProfile = {
        entity_id: userId,
        entity_type: account?.type || "F",
        name: account?.basicInfo?.fullName || "N/A",
        document: cleanDocument,
        document_rg: account?.documents?.find((doc: UpstreamDocument) => doc.typeName === "rg")?.number || "",
        email: account?.basicInfo?.email?.address || "",
        phone: account?.phones?.find((p: UpstreamPhone) => p.type === 3)?.fullPhoneNumber || "",
        birth_date: formattedBirthDate,
        gender: isJuridica ? account?.companyRepresentative?.gender || "M" : account?.gender === "M" ? "M" : "F",
        login: account?.credentials?.login || "",
        mothers_name: isJuridica ? account?.companyRepresentative?.mothersName || "" : account?.mothersName || "",
        address: account?.addresses?.[0] ? {
          street: account.addresses[0].addressLine1 || "",
          number: account.addresses[0].number || "",
          complement: account.addresses[0].addressLine2 || "",
          neighborhood: account.addresses[0].district || "",
          city: account.addresses[0].city || "",
          state: account.addresses[0].state || "",
          zip_code: account.addresses[0].zipCode || "",
          country: account.addresses[0].countryIsoKey || "BR",
        } : null,
        metadata: { processedAt: new Date().toISOString(), originIp: "proxy-stateless" },
      };
      } // fim do else do TEMPORÁRIO (remover junto com o bloco acima)

      // =======================================================================
      // FASE 5: EMISSÃO DO JWT INTERNO STATELESS
      // =======================================================================
      // ✨ FAT JWT: Repassa nome e login obrigatórios para a assinatura do token.
      // O tempo de expiração é omitido e assumirá o default definido no jwt.ts.
      // backofficeAccess: login cadastrado em usuário ativo do backoffice (só mostra o link no avatar).
      const tokenData = await generateSessionToken(
        environment,
        userId,
        userProfile.name, 
        userProfile.login,
        undefined,
        { backofficeAccess: await hasBackofficeAccess(userProfile.login) },
      );

      // =======================================================================
      // FASE 6: DELEGAÇÃO S2S / HANDOFF (Proteção contra criação de lixo)
      // =======================================================================
      debugLog("[sbx-auth] Assinando Entidade e verificando contexto de jornada...");

      const s2sToken = await signS2SEntity(userProfile);

      // [v3.4.0] Assinatura da visita anônima: lida do destino assinado e retirada dele
      const [targetPath, targetQuery = ""] = safeTargetUrl.split("?");
      const targetParams = new URLSearchParams(targetQuery);
      const handoffVisitSignature = targetParams.get("visit_sig");
      targetParams.delete("visit_sig");

      // [v3.5.0] UTMs do destino: gravadas na visita do login e retiradas da URL de volta
      const handoffUtm = {
        utm_source: targetParams.get("utm_source"),
        utm_medium: targetParams.get("utm_medium"),
        utm_campaign: targetParams.get("utm_campaign"),
      };
      ["utm_source", "utm_medium", "utm_campaign"].forEach((key) => targetParams.delete(key));
      safeTargetUrl = targetParams.toString() ? `${targetPath}?${targetParams.toString()}` : targetPath;

      // [v3.3.0] Dono da visita do destino (ver cabeçalho, itens 4 e 5).
      let bindAnonymousVisit = false;
      const handoffVisitId = safeVisitId;
      if (handoffVisitId) {
        /** Descarta a visita do destino; `toHome`: a jornada era de outro cliente, vai para a home. */
        const discardVisit = (toHome = false) => {
          safeVisitId = null;
          safeVisitUpdateId = null;
          safeTargetUrl = toHome ? HOME_ROUTE : safeTargetUrl.split("?")[0] || HOME_ROUTE;
        };
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(handoffVisitId);
        if (!isUuid) {
          discardVisit();
        } else {
          try {
            const [visit] = await sql`
              SELECT v.id, e.entity_id
                FROM public.visits v
                LEFT JOIN public.visit_entities e ON e.visit_id = v.id
               WHERE v.id = ${handoffVisitId}
               LIMIT 1`;
            if (!visit) discardVisit();
            else if (visit.entity_id === null || visit.entity_id === undefined) {
              // Visita sem dono: só vira do cliente com a assinatura de quem abriu a visita
              if (await verifyVisitSignature(handoffVisitId, handoffVisitSignature)) bindAnonymousVisit = true;
              else discardVisit();
            }
            // Visita de outro cliente (ex.: link da jornada de outra pessoa): home
            else if (String(visit.entity_id) !== userId) discardVisit(true);
          } catch (err) {
            logError("sbx-auth: dono da visita do handoff (abre visita nova)", err);
            discardVisit();
          }
        }
      }

      let finalRedirectUrl = safeTargetUrl;

      // ✨ REGRA DE OURO: Se o Handoff trouxe um visit_id válido do próprio cliente, a jornada já existe.
      // Visita anônima segue pelo orquestrador (abaixo) para receber o dono.
      const isValidVisit = Boolean(safeVisitId) && !bindAnonymousVisit;
      // [v3.7.0] Ação pedida antes do login: sempre pelo orquestrador, que decide a rota
      const isConsult = intentAction === "CONSULT" && Boolean(intentOfferId || intentProductId);

      if (isConsult) {
        debugLog("[sbx-auth] Ação pedida antes do login. Refazendo o CONSULT no orquestrador...");
        const consultPayload: Record<string, unknown> = {
          action: "CONSULT",
          // Visita do próprio cliente ou anônima com a assinatura certa (o orquestrador grava o dono)
          ...(safeVisitId ? { visit_id: safeVisitId } : {}),
          ...(intentOfferId ? { offer_id: intentOfferId } : {}),
          ...(intentProductId ? { product_id: intentProductId } : {}),
          origin_url: safeOriginUrl,
          environment: environment,
          s2s_signed_entity: s2sToken,
          interaction_context: {
            utm_source: handoffUtm.utm_source || "sbx-auth-login",
            ...(handoffUtm.utm_medium ? { utm_medium: handoffUtm.utm_medium } : {}),
            ...(handoffUtm.utm_campaign ? { utm_campaign: handoffUtm.utm_campaign } : {}),
            origin_url: safeOriginUrl,
          },
        };

        const consultResponse = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/orchestrator`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: getSupabasePublishableKey(),
            "x-session-token": tokenData.session_token,
            "x-original-url": safeOriginUrl,
            // IP do usuário assinado — o orchestrator só confia nele com assinatura válida
            ...(await signedClientIpHeaders(clientIp)),
            "user-agent": userAgent
          },
          body: JSON.stringify(consultPayload)
        });
        const consultData = await consultResponse.json().catch(() => ({}));
        const consultResult = consultData?.data || consultData;

        if (consultResponse.ok && consultResult?.url) {
          safeVisitId = consultResult.visit_id;
          safeVisitUpdateId = consultResult.visit_update_id;
          finalRedirectUrl = consultResult.url;
        } else {
          // O login vale; a ação falhou (ex.: lote indisponível): tela de erro da jornada
          logError("sbx-auth: CONSULT da ação pedida antes do login", consultData);
          let returnPath: string = HOME_ROUTE;
          try {
            const parsedTarget = new URL(safeTargetUrl, "https://app.local");
            returnPath = parsedTarget.pathname + parsedTarget.search;
          } catch (_e) {
            // destino ilegível: volta para a home
          }
          const errorParams = new URLSearchParams({
            status: "error",
            code: String(consultData?.code || "GENERIC_ERROR"),
            return_uri: returnPath,
          });
          if (intentOfferId) errorParams.set("offer_id", intentOfferId);
          if (intentProductId) errorParams.set("product_id", String(intentProductId));
          safeVisitId = null;
          safeVisitUpdateId = null;
          finalRedirectUrl = `${JOURNEY_ERROR_ROUTE}?${errorParams.toString()}`;
        }
      } else if (!isValidVisit) {
        // Acesso limpo / Login direto (Sem oferta prévia): Criamos a raiz no Orquestrador
        debugLog(bindAnonymousVisit
          ? "[sbx-auth] Visita anônima do handoff. Gravando o cliente nela..."
          : "[sbx-auth] Login limpo detectado. Orquestrando nova visita raiz...");
        
        const orchestratorPayload: Record<string, unknown> = {
          action: "VISIT",
          // Visita anônima do handoff: o orquestrador grava o cliente nela (sem isso, visita nova)
          ...(bindAnonymousVisit && safeVisitId ? { visit_id: safeVisitId } : {}),
          origin_url: safeOriginUrl,
          target_url: safeTargetUrl,
          environment: environment,
          s2s_signed_entity: s2sToken,
          interaction_context: {
            utm_source: handoffUtm.utm_source || "sbx-auth-login",
            ...(handoffUtm.utm_medium ? { utm_medium: handoffUtm.utm_medium } : {}),
            ...(handoffUtm.utm_campaign ? { utm_campaign: handoffUtm.utm_campaign } : {}),
            origin_url: safeOriginUrl,
          }
        };

        const orchestratorResponse = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/orchestrator`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: getSupabasePublishableKey(),
            "x-session-token": tokenData.session_token, 
            "x-original-url": safeOriginUrl,
            // IP do usuário assinado — o orchestrator só confia nele com assinatura válida
            ...(await signedClientIpHeaders(clientIp)),
            "user-agent": userAgent
          },
          body: JSON.stringify(orchestratorPayload)
        });

        const orchestratorData = await orchestratorResponse.json();
        if (!orchestratorResponse.ok) {
          throw new Error(JSON.stringify({ code: "ORCHESTRATOR_FAIL", message: `Falha na orquestração - ${orchestratorData.message}`, action: "show_banner_error", status: orchestratorResponse.status }));
        }

        const orchPayload = orchestratorData.data || orchestratorData;
        safeVisitId = orchPayload.visit_id;
        safeVisitUpdateId = orchPayload.visit_update_id;
        finalRedirectUrl = orchPayload.url;
      } else {
        // Se tem Handoff válido, apenas preservamos a URL de destino e injetamos as âncoras
        debugLog("[sbx-auth] Handoff preservado. Ignorando criação de nova visita no login.");
        
        // Trata o target url preservando query strings existentes de forma limpa
        const [path, query = ""] = safeTargetUrl.split("?");
        const searchParams = new URLSearchParams(query);
        
        if (safeVisitId) searchParams.set("visit_id", safeVisitId);
        if (safeVisitUpdateId) searchParams.set("visit_update_id", safeVisitUpdateId);
        
        const queryString = searchParams.toString();
        finalRedirectUrl = queryString ? `${path}?${queryString}` : path;
      }

      // =======================================================================
      // FASE 7: TRANSPORTE SEGURO DO CONTRATO
      // =======================================================================
      const isProd = environment === "production";
      const cookieHeader = `session_token=${tokenData.session_token}; Path=/; HttpOnly; SameSite=Lax${isProd ? "; Secure" : ""}`;

      return {
        status: 200,
        data: {
          success: true,
          session_token: tokenData.session_token,
          issue_at: tokenData.issue_at,
          expires_in: tokenData.expires_in,
          userId: userId,
          userName: tokenData.userName, 
          login: tokenData.login,       
          environment: environment,
          user_profile: userProfile,
          initial_visit: {
            visit_id: safeVisitId,
            visit_update_id: safeVisitUpdateId,
            final_redirect_url: finalRedirectUrl 
          }
        },
        headers: {
          "Set-Cookie": cookieHeader,
        },
      };
    } catch (caught: unknown) {
      const err = caught as Error;
      debugLog(`[sbx-auth] Falha de Execução: ${err.message}`);

      let finalStatus = 400;
      let finalCode = "AUTH_FAILED";
      let finalMessage = err.message || "Erro crítico ao processar autenticação.";
      let finalAction = "show_banner_error";
      let finalRedirectPath = undefined;

      try {
        const parsedErr = JSON.parse(err.message);
        finalStatus = parsedErr.status || 400;
        finalCode = parsedErr.code || finalCode;
        finalMessage = parsedErr.message || finalMessage;
        finalAction = parsedErr.action || finalAction;
        finalRedirectPath = parsedErr.redirect_path || finalRedirectPath;
      } catch (e) {
        // Mensagem que não é JSON: ficam os valores padrão acima.
      }

      return {
        status: finalStatus,
        data: {
          success: false,
          code: finalCode,
          message: finalMessage,
          action: finalAction,
          redirect_path: finalRedirectPath,
        },
      };
    }
  }),
);