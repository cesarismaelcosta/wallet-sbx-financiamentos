/**
 * @fileoverview 🛡️ Componente Mestre: ProdutosLayOut (Gatekeeper de Acesso e Sessão)
 * @module features/financial-hub/core/layout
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
 *    da lista (cards) e as demais páginas, o skeleton da home (`LayoutSkeleton`).
 * 8. {Assinatura da visita anônima}: a visita sem login da URL vale só se esta aba guardou a
 *    assinatura dela (`visitSignatureFor`); link colado ou outra aba gravam uma visita nova.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { createContext, useState, useEffect, useRef } from "react";
import { createLazyFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";

// ✨ NOTA: Importamos apenas o Hook. O Componente Provider agora mora no __root.tsx
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { PanelHeader } from "@/features/financial-hub/components/layout/PanelHeader";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { BFFUserProfile } from "@/features/financial-hub/components/shared/types";
import { callOrchestrator, callPublicVisit, utmFromUrl, visitSearch, visitSignatureFor } from "@/features/financial-hub/core/services/gateway";
import { getDefaultSbxEnvironment, USE_COOKIE, getTokenForPayload } from "@/services/session";
import { HOME_ROUTE, SIGNIN_ROUTE } from "@/config/routes";
import { useHandoffRedeem } from "@/features/financial-hub/core/hooks/useHandoffRedeem";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { useOrchestratorHistorySync } from "@/features/financial-hub/core/hooks/useOrchestratorHistorySync"; // 👈 NOVO IMPORT
import { CardOfferVSkeleton } from "@/features/financial-hub/components/shared/renderes/CardOfferVSkeleton";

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
 * Destino da visita anônima: a página atual com os parâmetros dela (ex.: `flow` da lista),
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
import type { CaughtError } from "@/features/financial-hub/components/shared/types";

/**
 * 🔐 [CONTRATO DE CONTEXTO]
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

/** Skeleton da lista de ofertas: header e a grade de cards (mesmo layout da página). */
function OffersSkeleton() {
  const { setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 pb-20 transition-colors">
      <PanelHeader showNav={false} showAuth={true} nightMode={nightMode} onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")} />
      <main className="max-w-7xl mx-auto px-4 pt-[80px] pb-8 animate-pulse">
        <div className="pt-2 pb-6">
          <div className="h-4 w-24 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <CardOfferVSkeleton key={i} />
          ))}
        </div>
      </main>
    </div>
  );
}

/**
 * Skeleton enquanto a sessão carrega: o da lista de ofertas nela e o da home nas demais.
 * O caminho vem do router (igual no servidor e no navegador, sem `window`).
 */
function LayoutSkeleton() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isOffersPage = (pathname.replace(/\/+$/, "") || "/") === `${HOME_ROUTE}/ofertas`;
  return isOffersPage ? <OffersSkeleton /> : <HomeSkeleton />;
}

/**
 * 🎨 [PLACEHOLDER ESTRUTURAL]
 */
function HomeSkeleton() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";
  const skeletonSections = [
    { isHero: true, isReverse: false },
    { isHero: false, isReverse: false },
    { isHero: false, isReverse: true },
    { isHero: false, isReverse: false },
  ];

  return (
    <div className="bg-white min-h-screen antialiased font-sans overflow-x-hidden relative flex flex-col">
      <PanelHeader showNav={true} showAuth={true} links={[]} nightMode={nightMode} onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")} />

      <div className="flex-1">
        {skeletonSections.map((section, index) => (
          <section
            key={index}
            className={`relative bg-white border-b border-gray-100 overflow-hidden ${
              section.isHero ? "pt-28 pb-10 md:pt-32 md:pb-12" : "py-10 md:py-12"
            }`}
          >
            <div className="max-w-7xl mx-auto px-6 relative z-10 animate-pulse">
              <div
                className={`flex flex-col ${
                  section.isReverse ? "lg:flex-row-reverse" : "lg:flex-row"
                } items-center justify-between gap-8 lg:gap-12`}
              >
                <div className="w-full lg:w-6/12 space-y-5">
                  <div className="flex flex-row items-center gap-4 -ml-2 sm:block sm:ml-0">
                    <div className="w-24 h-24 sm:hidden flex-shrink-0 bg-slate-100 rounded-full"></div>
                    <div className="space-y-4 flex-1 mt-2 sm:mt-0">
                      <div className="h-6 w-24 bg-slate-100 rounded-full"></div>
                      <div className="space-y-2">
                        <div className="h-8 md:h-10 w-3/4 bg-slate-100 rounded-lg"></div>
                        <div className="h-8 md:h-10 w-1/2 bg-slate-100 rounded-lg"></div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2">
                    <div className="h-4 w-full bg-slate-50 rounded"></div>
                    <div className="h-4 w-5/6 bg-slate-50 rounded"></div>
                    <div className="h-4 w-4/6 bg-slate-50 rounded"></div>
                  </div>

                  {section.isHero ? (
                    <div className="border-t border-gray-100 pt-5 space-y-4">
                      <div className="h-12 w-full bg-slate-50 rounded-lg"></div>
                      <div className="h-12 w-full bg-slate-50 rounded-lg"></div>
                      <div className="pt-2">
                        <div className="h-10 w-full md:w-40 bg-slate-100 rounded-lg"></div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
                        <div className="h-24 bg-slate-50 rounded-xl"></div>
                        <div className="h-24 bg-slate-50 rounded-xl"></div>
                      </div>
                      <div className="flex flex-col md:flex-row gap-4 pt-4">
                        <div className="h-10 w-full md:w-48 bg-slate-100 rounded-lg"></div>
                        <div className="h-10 w-full md:w-48 bg-slate-50 rounded-lg"></div>
                      </div>
                    </>
                  )}
                </div>

                <div className="hidden sm:flex w-full lg:w-5/12 justify-center mt-8 lg:mt-0">
                  <div className="w-full max-w-sm aspect-square bg-slate-50/50 rounded-full flex items-center justify-center">
                    <div className="w-3/4 h-3/4 bg-slate-100 rounded-2xl rotate-3"></div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ))}
      </div>

      <footer className="w-full pt-10 pb-40 md:py-10 mt-auto bg-black border-t border-gray-800">
        <div className="container mx-auto px-6 flex flex-col items-center gap-4 text-center animate-pulse">
          <div className="h-20 w-20 rounded-md bg-gray-800"></div>
          <div className="h-3 w-48 bg-gray-800 rounded mt-2"></div>
          <div className="h-3 w-64 bg-gray-800 rounded"></div>
        </div>
      </footer>
    </div>
  );
}

// ============================================================================
// [LAYOUT PRINCIPAL E GATEKEEPER]
// ============================================================================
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

  useEffect(() => {
    if (status === "error") {
      console.error(
        `[AUTH GATEKEEPER] Falha Crítica no Resgate Tático: ${reason}. O Zero-Trust Guard abortará a rota.`,
      );
    }
  }, [status, reason]);

  const performLogout = () => {
    setUserData(null);
    logoutRef.current();
  };

  useEffect(() => {
    let isMounted = true;

    if (isLoading || isExchanging) return;

    // 🌐 [STEP 0]: PÁGINA PÚBLICA (sem sessão): grava a visita anônima e abre a página.
    if (!USE_COOKIE && !sessionToken && isPublicPath()) {
      if (isMounted) {
        setUserData(null);
        setIsVerifying(false);
      }
      const searchParams = new URLSearchParams(window.location.search);
      // Visita anônima só vale se esta aba guardou a assinatura dela; senão, grava uma visita nova
      const hasVisit = Boolean(
        searchParams.get("visit_update_id") && visitSignatureFor(searchParams.get("visit_id")),
      );
      if (!hasVisit && !hasRunPhantomVisit.current) {
        hasRunPhantomVisit.current = true;
        const currentHref = window.location.href;
        callPublicVisit({
          target_url: publicTargetPath(),
          origin_url: currentHref,
          visit_id: searchParams.get("visit_id"),
          interaction_context: utmFromUrl({
            utm_source: "produtos_direct",
            utm_medium: "organic",
            utm_campaign: "hub_layout_visit_init",
          }),
        })
          .then((visit) => {
            // Visita gravada: ids no início da URL e UTMs fora (já estão na visita)
            const visitUrl = new URL(visit.url, window.location.origin);
            navigate({ to: visitUrl.pathname as any, search: visitSearch(visit.url) as any, replace: true });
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
    if (!USE_COOKIE && !sessionToken) {
      if (isMounted) setIsVerifying(false);

      // 🛡️ Segurança: Queda limpa. Redirecionamentos parametrizados (Open Redirect)
      // só são válidos mediante assinatura prévia do Orquestrador (Handoff Token).
      navigate({
        to: SIGNIN_ROUTE,
        replace: true,
      });
      return;
    }

    if (isMounted) setIsVerifying(true);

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
              target_url: window.location.pathname,
              origin_url: currentHref,
              ...(vId ? { visit_id: vId } : {}),
              interaction_context: {
                origin_url: currentHref,
                ...utmFromUrl({
                  utm_source: "produtos_direct",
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
                  to: responseUrlObj.pathname as any,
                  search: visitSearch(postData.url) as any,
                  replace: true,
                });
                // 👇 DESTRAVAR OS BOTÕES 👇
                if (isMounted) setIsVerifying(false);
                return;
              } else if (postData?.fallback_url) {
                // 🛡️ Handoff Token: O Backend exigiu reautenticação
                // 🛡️ Previne Open Redirect: extrai só pathname+search, igual ao resto do app.
                const fallbackUrlObj = new URL(postData.fallback_url, window.location.origin);
                navigate({
                  to: fallbackUrlObj.pathname as any,
                  search: Object.fromEntries(fallbackUrlObj.searchParams.entries()) as any,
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
        isRedirecting.current = true;

        if (isMounted) {
          performLogout();

          // 🛡️ Previne Open Redirect: Apenas rotas assinadas pelo Orquestrador são válidas.
          const fallbackUrl = err?.fallback_url || err?.response?.data?.fallback_url || err?.data?.fallback_url;

          if (fallbackUrl) {
            // 🛡️ Extrai só pathname+search, igual ao resto do app (useOrchestrator/useSafeCall/PanelHeader).
            const fallbackUrlObj = new URL(fallbackUrl, window.location.origin);
            navigate({
              to: fallbackUrlObj.pathname as any,
              search: Object.fromEntries(fallbackUrlObj.searchParams.entries()) as any,
              replace: true,
            });
          } else {
            navigate({ to: SIGNIN_ROUTE, replace: true });
          }
        }
      }
    }

    initializeHubSession();

    return () => {
      isMounted = false;
    };
  }, [isLoading, isExchanging, sessionToken, contextProfile, navigate, reason]);

  if (!isClientMounted || isExchanging) {
    return <LayoutSkeleton />;
  }

  // 🔒 ZERO PII: a presença de sessão é decidida apenas pelo token (storage em DEV / cookie em PROD).
  const hasLocalSession = Boolean(sessionToken);

  if (isLoading && !hasLocalSession) {
    return <LayoutSkeleton />;
  }

  // Sem sessão, só as páginas públicas abrem (as outras já foram mandadas ao login)
  if (!USE_COOKIE && !sessionToken && !isPublicPath()) return null;

  return (
    <div className="produtos-shell min-h-screen bg-white">
      <UserDataContext.Provider value={{ userData, performLogout, isVerifying }}>
        <Outlet />
      </UserDataContext.Provider>
    </div>
  );
}