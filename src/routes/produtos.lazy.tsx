/**
 * @fileoverview 🛡️ Componente Mestre: ProdutosLayOut (Gatekeeper de Acesso e Sessão)
 * @module routes/produtos
 * @path src/routes/produtos.lazy.tsx
 *
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-TRUST & SCOPE DELEGATION
 * =========================================================================
 * Este módulo atua como o Inicializador de Sessão Global (OLAP) e Funil de
 * Telemetria para a carteira de pagamentos (sbX Pay).
 *
 * [MECÂNICA ARQUITETURAL V2]:
 * 1. {Provider Delegation}: O `FinancialAuthProvider` foi promovido para a
 *    raiz da aplicação (`__root.tsx`). Este arquivo não envelopa mais o
 *    provedor, ele apenas o consome. Isso garante uma persistência SPA
 *    (Single Page App) fluida, impedindo a perda de estado durante a navegação.
 * 2. {Zero-Trust Auth}: Intercepta renderizações sem token válido e redireciona
 *    para o Sign-in. O perfil básico do usuário é derivado do cache da sessão.
 * 3. {Phantom Visit}: Dispara um POST estéril (VISIT) na aterrissagem. A
 *    responsabilidade de hidratar a PII é do Orquestrador via JWT.
 * 4. {Secure Handoff Enforcement}: Redirecionamentos dependem estritamente da
 *    URL assinada (Handoff Token) retornada pelo backend.
 * 5. {Páginas públicas}: sem sessão, a home (/produtos) e a lista de ofertas (/produtos/ofertas)
 *    abrem normalmente e a visita anônima é gravada pela `public-gateway` (`callPublicVisit`),
 *    com as UTMs da URL. As outras páginas deste layout continuam exigindo login. O login é
 *    pedido no clique de um produto ou do "Simular" (o servidor devolve o destino assinado
 *    para voltar depois).
 * 6. {UTMs da URL}: a visita (com ou sem login) grava as UTMs da URL quando existem
 *    (ex.: banner da Superbid); sem elas, vale o padrão da tela. Depois de gravada, a URL fica
 *    com `visit_id`/`visit_update_id` no início e sem as UTMs (`visitSearch`).
 * 7. {Skeleton por página}: enquanto a sessão carrega, a lista de ofertas mostra o skeleton
 *    da lista (cards) e as demais páginas, o skeleton da home (`LayoutSkeleton`). A home
 *    (/produtos) é exceção: o servidor e o 1º desenho do navegador já montam a própria home em
 *    modo prévia (textos em tom claro, botões como blocos), para o Google ler o conteúdo
 *    (`produtos.index.lazy.tsx`). Troca de login pelo endereço (`#xt=`) continua no skeleton.
 * 8. {Assinatura da visita anônima}: a visita sem login da URL vale só se esta aba guardou a
 *    assinatura dela (`visitSignatureFor`); link colado ou outra aba gravam uma visita nova.
 * 9. {Logado sem visita na URL}: link direto (sem `visit_id`) com login de uma aba antiga. O
 *    orquestrador só cria visita nova com o login (`sbx-auth`) e responde `PROFILE_UNAVAILABLE`.
 *    A tela pede antes o login com o destino assinado da página atual (`callPublicSignin`, o
 *    mesmo do "Entrar"), apaga a sessão e vai para o login: depois dele, a pessoa volta para a
 *    página que abriu. Se a chamada falhar, segue como antes (`fallback_url` do servidor).
 *    Enquanto vai para o login, a visita anônima da página pública não é gravada, e apagar a sessão não
 *    leva ao login uma segunda vez (`isRedirecting`): a segunda ida não tem o destino e perderia a volta.
 * 10. {Efeito rodando duas vezes}: no modo de desenvolvimento (StrictMode do React, usado no
 *    `preview--` do Lovable e no DEV) o efeito de abertura roda duas vezes; a 1ª rodada pede a
 *    visita e é descartada, a 2ª pula o pedido (trava). Para o 400 do item 9 não se perder, o
 *    erro "logado sem visita" da rodada descartada também leva ao login, se a tela ainda existir
 *    (`isComponentMounted`). Os outros erros da rodada descartada continuam ignorados. No site
 *    publicado (produção) o efeito roda uma vez só.
 * 11. {Falha ao gravar a visita, com login}: só apaga a sessão e vai para o login quando o erro é de
 *    sessão (`needsLogin`). Com queda de rede, tempo esgotado ou erro do servidor, o login continua e a
 *    página abre; a visita é pedida de novo na próxima abertura.
 * 12. {Página que exige login, aberta sem sessão}: link direto ou ponte /gate sem token em Minhas simulações. Pede o login
 *    com o destino assinado da página (`callPublicSignin`, como as jornadas em `FinancialHubLayout`), com os parâmetros dela
 *    (`flow` e UTMs): depois de entrar, a pessoa cai no mesmo lugar. Se a chamada falhar, login simples. Quem sai da conta
 *    nesta página vai para o login simples, sem volta.
 *
 * 13. {Login por cookie}: com o site e a API no mesmo domínio, `sessionToken` vem da resposta do servidor
 *    (`FinancialAuthContext`), e estas regras valem iguais. Aba nova já logada e sem visita: o orquestrador abre a visita com
 *    o cadastro da própria pessoa, e a página abre logada; o item 9 fica para quando ele não achar o cadastro.
 *
 * Histórico:
 * - 01/01/2027: utm_source passa a ser a rota da página em que o cliente estava (visita ao abrir a página; antes, produtos_direct).
 * - 30/12/2026: as mesmas regras de sessão nos dois modos de login (item 13, v211).
 * - 28/12/2026: logado sem visita na URL, ou com a sessão vencida, volta mesmo para a página depois do login; antes, uma segunda
 *   ida ao login apagava o destino e a pessoa caía na home (item 9).
 * - 28/12/2026: página que exige login volta para ela depois de entrar (item 12); com a sessão vencida, a visita leva os
 *   parâmetros da página (`flow`), para o login também voltar no mesmo produto.
 * - 27/12/2026: queda de rede ou erro do servidor ao abrir a página não apaga mais o login (item 11).
 * - 25/12/2026: `as any` trocado por `as never`; import de CaughtError junto dos outros; comentário nas funções que não tinham e
 *   `@module` corrigido (v120). Nada muda na tela.
 * - 25/12/2026: volta de comentário antigo que tinha saído (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { createContext, useState, useEffect, useRef } from "react";
import { createLazyFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";

// ✨ NOTA: Importamos apenas o Hook. O Componente Provider agora mora no __root.tsx
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { BFFUserProfile } from "@/features/financial-hub/components/shared/types";
import type { CaughtError } from "@/features/financial-hub/components/shared/types";
import { callOrchestrator, callPublicSignin, callPublicVisit, needsLogin, utmFromUrl, visitSearch, visitSignatureFor } from "@/features/financial-hub/core/services/gateway";
import { getDefaultSbxEnvironment, getTokenForPayload } from "@/services/session";
import { HOME_ROUTE, SIGNIN_ROUTE } from "@/config/routes";
import { useHandoffRedeem } from "@/features/financial-hub/core/hooks/useHandoffRedeem";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { useOrchestratorHistorySync } from "@/features/financial-hub/core/hooks/useOrchestratorHistorySync"; // 👈 NOVO IMPORT
import { HomeSkeleton, OffersSkeleton } from "@/features/financial-hub/components/layout/PublicPageSkeletons";

// ============================================================================
// [REGISTRO DA ROTA TANSTACK ROUTER]
// ============================================================================
// O Guardião redundante (SbXPAYGuard) foi removido.
// A rota agora aponta direto para a função principal de Layout.
export const Route = createLazyFileRoute("/produtos")({
  component: ProdutosLayOut,
});

/** Páginas deste layout que abrem sem login: a home e a lista de ofertas. */
const PUBLIC_PATHS = [HOME_ROUTE, `${HOME_ROUTE}/ofertas`];

/** A URL atual é uma página deste layout aberta sem login. */
function isPublicPath(): boolean {
  return PUBLIC_PATHS.includes(window.location.pathname.replace(/\/+$/, "") || "/");
}

/**
 * Destino da visita: a página atual com os parâmetros dela (ex.: `flow` da lista),
 * sem as UTMs e sem os ids de visita (gravados na própria visita).
 */
function publicTargetPath(): string {
  const query = new URLSearchParams(window.location.search);
  ["visit_id", "visit_update_id", "visit_sig"].forEach((key) => query.delete(key));
  Array.from(query.keys())
    .filter((key) => key.startsWith("utm_"))
    .forEach((key) => query.delete(key));
  const path = window.location.pathname.replace(/\/+$/, "") || HOME_ROUTE;
  return query.toString() ? `${path}?${query.toString()}` : path;
}

/**
 * 🔐 [CONTRATO DE CONTEXTO]
 * Perfil da pessoa, saída da conta e "ainda verificando a sessão", para a home (produtos.index.lazy.tsx).
 */
export const UserDataContext = createContext<{
  userData: Partial<BFFUserProfile> | null;
  performLogout: () => void;
  isVerifying: boolean;
}>({
  userData: null,
  performLogout: () => {},
  isVerifying: true,
});

// ============================================================================
// [SKELETONS DO LAYOUT]
// ============================================================================

/**
 * Skeleton enquanto a sessão carrega: o da lista de ofertas nela e o da home nas demais
 * (`PublicPageSkeletons.tsx`, também usados pela ponte /gate). O caminho vem do router (igual no
 * servidor e no navegador, sem `window`).
 */
function LayoutSkeleton() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isOffersPage = (pathname.replace(/\/+$/, "") || "/") === `${HOME_ROUTE}/ofertas`;
  return isOffersPage ? <OffersSkeleton /> : <HomeSkeleton />;
}

// ============================================================================
// [LAYOUT PRINCIPAL E GATEKEEPER]
// ============================================================================
/** Layout de /produtos: confere a sessão, grava a visita e mostra a página (`Outlet`), o skeleton ou o login. */
export function ProdutosLayOut() {
  // 🛡️ [HISTORY SYNC GATEKEEPER]
  // Protege a aterrissagem na vitrine contra o resgate de cursores obsoletos
  // decorrentes do botão "Back" do navegador. (Cross-Layout Compatibility)
  useOrchestratorHistorySync();

  const authContext = useFinancialAuth();
  const { sessionToken: contextToken, userProfile: contextProfile, isLoading, logout } = authContext;

  const sessionToken = contextToken || getTokenForPayload();

  const navigate = useNavigate();
  const logoutRef = useRef(logout);
  const isRedirecting = useRef(false);

  // 🔒 [IDEMPOTENCY LOCK]
  const hasRunPhantomVisit = useRef(false);
  // Esta tela já teve sessão: sem ela agora, a pessoa saiu da conta (item 12 do topo)
  const hadSession = useRef(false);

  // A tela existe (vale para todas as rodadas do efeito abaixo, ao contrário do `isMounted` de
  // cada rodada). Ver item 10 do topo.
  const isComponentMounted = useRef(false);
  useEffect(() => {
    isComponentMounted.current = true;
    return () => {
      isComponentMounted.current = false;
    };
  }, []);

  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  const [userData, setUserData] = useState<Partial<BFFUserProfile> | null>(contextProfile || null);
  const [isVerifying, setIsVerifying] = useState<boolean>(!contextProfile);
  const [isClientMounted, setIsClientMounted] = useState(false);

  useEffect(() => {
    setIsClientMounted(true);
  }, []);

  const { isExchanging, status, reason } = useHandoffRedeem();
  // Caminho pelo router (igual no servidor e no navegador, sem `window`)
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // A URL atual é a home (/produtos). As páginas que abrem sem login estão em PUBLIC_PATHS
  const isHomePath = (pathname.replace(/\/+$/, "") || "/") === HOME_ROUTE;

  useEffect(() => {
    if (status === "error") {
      console.error(
        `[AUTH GATEKEEPER] Falha Crítica no Resgate Tático: ${reason}. O Zero-Trust Guard abortará a rota.`,
      );
    }
  }, [status, reason]);

  /** Limpa o perfil da tela e apaga a sessão. */
  const performLogout = () => {
    setUserData(null);
    logoutRef.current();
  };

  useEffect(() => {
    let isMounted = true;

    if (isLoading || isExchanging) return;
    if (sessionToken) hadSession.current = true;

    // 🌐 [STEP 0]: PÁGINA PÚBLICA (sem sessão): grava a visita anônima e abre a página.
    if (!sessionToken && isPublicPath()) {
      if (isMounted) {
        setUserData(null);
        setIsVerifying(false);
      }
      const searchParams = new URLSearchParams(window.location.search);
      // Visita anônima só vale se esta aba guardou a assinatura dela; senão, grava uma visita nova
      const hasVisit = Boolean(
        searchParams.get("visit_update_id") && visitSignatureFor(searchParams.get("visit_id")),
      );
      // Indo para o login (item 9 do topo): não grava visita anônima nem volta para a página
      if (!hasVisit && !hasRunPhantomVisit.current && !isRedirecting.current) {
        hasRunPhantomVisit.current = true;
        const currentHref = window.location.href;
        callPublicVisit({
          target_url: publicTargetPath(),
          origin_url: currentHref,
          visit_id: searchParams.get("visit_id"),
          interaction_context: utmFromUrl({
            utm_source: window.location.pathname,
            utm_medium: "organic",
            utm_campaign: "hub_layout_visit_init",
          }),
        })
          .then((visit) => {
            // Visita gravada: ids no início da URL e UTMs fora (já estão na visita)
            const visitUrl = new URL(visit.url, window.location.origin);
            // Só acrescenta os ids da visita: a página fica onde está (ex.: `?secao=` da home)
            navigate({ to: visitUrl.pathname as never, search: visitSearch(visit.url) as never, replace: true, resetScroll: false });
          })
          .catch((caught: unknown) => {
            // Sem visita a home continua funcionando; nova tentativa na próxima abertura
            hasRunPhantomVisit.current = false;
            console.error("[Página pública] Falha ao gravar a visita anônima:", (caught as CaughtError)?.code);
          });
      }
      return;
    }

    // ⛔ [STEP 1]: ZERO-TRUST GUARD & REDIRECIONAMENTO PROATIVO
    // (sem sessão, as páginas do layout que não são públicas continuam exigindo login)
    if (!sessionToken) {
      if (isMounted) setIsVerifying(false);

      // Link direto sem login: login com o destino assinado desta página (item 12 do topo)
      if (!hadSession.current) {
        if (isRedirecting.current) return;
        isRedirecting.current = true;
        const params = new URLSearchParams(window.location.search);
        const visitId = params.get("visit_id");
        const visitUpdateId = params.get("visit_update_id");
        ["visit_id", "visit_update_id", "visit_sig"].forEach((key) => params.delete(key));
        const query = params.toString();
        callPublicSignin({
          target_url: query ? `${window.location.pathname}?${query}` : window.location.pathname,
          visit_id: visitId,
          visit_update_id: visitUpdateId,
          journey_link: true,
        })
          .then((signin) => {
            const signinUrl = new URL(signin, window.location.origin);
            navigate({
              to: signinUrl.pathname as never,
              search: Object.fromEntries(signinUrl.searchParams.entries()) as never,
              replace: true,
            });
          })
          .catch((caught: unknown) => {
            console.error("[Layout] Falha ao pedir o login com volta:", (caught as CaughtError)?.code || "sem código");
            navigate({ to: SIGNIN_ROUTE, replace: true });
          });
        return;
      }

      // Já indo para o login com a volta (itens 9 e 11 do topo): apagar a sessão roda o efeito de novo, e uma segunda ida perderia a volta
      if (isRedirecting.current) return;

      // 🛡️ Segurança: Queda limpa. Redirecionamentos parametrizados (Open Redirect)
      // só são válidos mediante assinatura prévia do Orquestrador (Handoff Token).
      navigate({
        to: SIGNIN_ROUTE,
        replace: true,
      });
      return;
    }

    if (isMounted) setIsVerifying(true);

    /** Com sessão: grava a visita se a URL não trouxer uma e libera a página; na falha, leva ao login. */
    async function initializeHubSession() {
      try {
        // 🔒 ZERO PII: nenhum fallback de perfil vindo do sessionStorage.
        // O perfil só existe em memória (contexto) ou é reidratado pelo backend via JWT.
        let userProfile = contextProfile as Partial<BFFUserProfile> | null;

        const searchParams = new URLSearchParams(window.location.search);
        const vId = searchParams.get("visit_id");
        const vUpId = searchParams.get("visit_update_id");

        // =====================================================================
        // 👻 [STEP 2]: GERAÇÃO DE PAGEVIEW (PHANTOM VISIT POST)
        // =====================================================================
        const hasValidVisit = Boolean(vId && vUpId);

        if (!hasValidVisit) {
          if (hasRunPhantomVisit.current) {
            console.log("⏭️ [Home] Phantom Visit já executado nesta montagem. Ignorando via Idempotency Lock.");
          } else {
            hasRunPhantomVisit.current = true;
            console.log("👻 [Home] Iniciando Phantom Visit Estéril...");
            const currentHref = window.location.href;

            const visitPayload = {
              action: "VISIT",
              environment: getDefaultSbxEnvironment(),
              // Com os parâmetros da página (ex.: `flow`): com a sessão vencida, o login volta para ela
              target_url: publicTargetPath(),
              origin_url: currentHref,
              ...(vId ? { visit_id: vId } : {}),
              interaction_context: {
                origin_url: currentHref,
                ...utmFromUrl({
                  utm_source: window.location.pathname,
                  utm_medium: "organic",
                  utm_campaign: "hub_layout_visit_init",
                }),
              },
            };

            try {
              const postData = await callOrchestrator(visitPayload, "POST");

              if (postData?.url) {
                // ✨ A MÁGICA (GRAVAÇÃO): Salva o estado gordo na RAM antes de navegar
                if (postData.state) {
                  setFastPathState(postData.state);
                }

                // 🛡️ Sucesso: Aplica a nova âncora temporal (ids no início da URL, UTMs fora)
                const responseUrlObj = new URL(postData.url, window.location.origin);

                navigate({
                  to: responseUrlObj.pathname as never,
                  search: visitSearch(postData.url) as never,
                  replace: true,
                  // Só acrescenta os ids da visita: a página fica onde está (ex.: `?secao=` da home)
                  resetScroll: false,
                });
                // 👇 DESTRAVAR OS BOTÕES 👇
                if (isMounted) setIsVerifying(false);
                return;
              } else if (postData?.fallback_url) {
                // 🛡️ Handoff Token: O Backend exigiu reautenticação
                // 🛡️ Previne Open Redirect: extrai só pathname+search, igual ao resto do app.
                const fallbackUrlObj = new URL(postData.fallback_url, window.location.origin);
                navigate({
                  to: fallbackUrlObj.pathname as never,
                  search: Object.fromEntries(fallbackUrlObj.searchParams.entries()) as never,
                  replace: true,
                });
                // 👇 DESTRAVAR OS BOTÕES 👇
                if (isMounted) setIsVerifying(false);                
                return;
              }
            } catch (postErr) {
              hasRunPhantomVisit.current = false;
              throw postErr;
            }
          }
        }

        // =====================================================================
        // 🚑 [STEP 3]: FAILSAFE RESILIENTE & MONTAGEM DA UI
        // =====================================================================
        if (!userProfile && sessionToken) {
          console.warn("⚠️ [Home] Perfil Ausente no Contexto Local. Backend fará o handoff via JWT.");
          userProfile = {
            entity_id: "anonymous",
            entity_type: "F",
            name: "Visitante Logado",
            document: "",
            email: "",
            phone: "",
            birth_date: "",
            gender: "",
            login: "",
            mothers_name: "",
            address: null,
          };
        } else if (!userProfile && !sessionToken) {
          throw { code: "SESSION_EXPIRED", fallback_url: SIGNIN_ROUTE };
        }

        if (isMounted) {
          setUserData(userProfile);
          setIsVerifying(false);
        }
      } catch (caught: unknown) {
        const err = caught as CaughtError;
        if (isRedirecting.current) return;

        // Logado sem visita na URL (item 9 do topo).
        const urlParams = new URLSearchParams(window.location.search);
        const hadVisitInUrl = Boolean(urlParams.get("visit_id") && urlParams.get("visit_update_id"));
        const isLoggedWithoutVisit = err?.code === "PROFILE_UNAVAILABLE" && !hadVisitInUrl;

        // Rodada descartada (o efeito rodou de novo antes da resposta; item 10 do topo): só o caso
        // "logado sem visita" segue, e só se a tela ainda existe. Os outros erros dela são ignorados.
        if (!isMounted && !(isLoggedWithoutVisit && isComponentMounted.current)) return;

        // Falha que não é de sessão (item 11 do topo): mantém o login e abre a página
        if (!needsLogin(err)) {
          console.error("[Layout] Falha ao gravar a visita; o login continua:", err?.code || "sem código");
          setUserData(contextProfile);
          setIsVerifying(false);
          return;
        }
        isRedirecting.current = true;

        // Login com volta para esta página. O destino assinado é pedido antes de apagar a
        // sessão (a `public-gateway` não usa sessão).
        if (isLoggedWithoutVisit) {
          try {
            const signinUrl = new URL(
              await callPublicSignin({ target_url: window.location.pathname + window.location.search }),
              window.location.origin,
            );
            performLogout();
            navigate({
              to: signinUrl.pathname as never,
              search: Object.fromEntries(signinUrl.searchParams.entries()) as never,
              replace: true,
            });
            return;
          } catch (signinErr: unknown) {
            // Sem o destino assinado, segue o caminho de sempre (abaixo). Só o código do erro.
            console.error("[Layout] Falha ao pedir o login com volta:", (signinErr as CaughtError)?.code || "sem código");
          }
        }

        performLogout();

        // 🛡️ Previne Open Redirect: Apenas rotas assinadas pelo Orquestrador são válidas.
        const fallbackUrl = err?.fallback_url || err?.response?.data?.fallback_url || err?.data?.fallback_url;

        if (fallbackUrl) {
          // 🛡️ Extrai só pathname+search, igual ao resto do app (useOrchestrator/useSafeCall/PanelHeader).
          const fallbackUrlObj = new URL(fallbackUrl, window.location.origin);
          navigate({
            to: fallbackUrlObj.pathname as never,
            search: Object.fromEntries(fallbackUrlObj.searchParams.entries()) as never,
            replace: true,
          });
        } else {
          navigate({ to: SIGNIN_ROUTE, replace: true });
        }
      }
    }

    initializeHubSession();

    return () => {
      isMounted = false;
    };
  }, [isLoading, isExchanging, sessionToken, contextProfile, navigate, reason]);

  // Home: antes de montar (servidor e 1º desenho do navegador) e enquanto a sessão carrega, a
  // própria home em modo prévia. A troca de login (#xt=) só é vista depois de montar (no
  // servidor não há hash), por isso fica no skeleton só a partir daí.
  if (isHomePath && (!isClientMounted || (!isExchanging && isLoading && !sessionToken))) {
    return (
      <div className="produtos-shell min-h-screen bg-white">
        <UserDataContext.Provider value={{ userData: null, performLogout, isVerifying: true }}>
          <Outlet />
        </UserDataContext.Provider>
      </div>
    );
  }

  if (!isClientMounted || isExchanging) {
    return <LayoutSkeleton />;
  }

  // 🔒 ZERO PII: a presença de sessão é decidida apenas pelo token (storage na aba / marcador no login por cookie).
  const hasLocalSession = Boolean(sessionToken);

  if (isLoading && !hasLocalSession) {
    return <LayoutSkeleton />;
  }

  // Sem sessão, só as páginas públicas abrem (as outras já foram mandadas ao login)
  if (!sessionToken && !isPublicPath()) return null;

  return (
    <div className="produtos-shell min-h-screen bg-white">
      <UserDataContext.Provider value={{ userData, performLogout, isVerifying }}>
        <Outlet />
      </UserDataContext.Provider>
    </div>
  );
}