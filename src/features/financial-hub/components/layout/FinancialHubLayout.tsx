/**
 * @fileoverview Componente: FinancialHubLayout (Esqueleto Mestre de Simulação)
 * @module features/financial-hub/components/layout
 * @path src/features/financial-hub/components/layout/FinancialHubLayout.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-TRUST, HYDRATION VEIL & NEUTRAL PURITY
 * =========================================================================
 * @description Esqueleto mestre e contêiner soberano de dados para jornadas financeiras.
 * Centraliza o ciclo de vida da simulação, barreira de hidratação do Orquestrador,
 * telemetria OLAP e fallbacks resilientes de sessão sob arquitetura neutra autocontida.
 * 
 * [MECÂNICA ARQUITETURAL V3 - BLINDAGEM NEUTRA AUTOCONTIDA & SBX DESIGN SYSTEM]:
 * 1. {Bypass de Tokens Globais Contaminados}: Substitui referências a `bg-background`,
 *    `text-foreground` e `text-muted-foreground` por classes utilitárias neutras diretas
 *    (`bg-white`, `text-neutral-900`, `text-neutral-600`, `border-neutral-200`), blindando
 *    o layout contra qualquer vazamento lilás/lavanda proveniente do CSS base intocável.
 * 2. {Hydration Veil (Cortina Zero-Flicker)}: Mantém os skeletons sincronizados e
 *    visíveis enquanto o Orquestrador processa a resposta da API, alternando para o conteúdo
 *    real via transição suave de opacidade e prevenindo Cumulative Layout Shift (CLS).
 * 3. {Zero-Radius Strict Governance}: Aplica cantos retos (`rounded-none`) em todos os
 *    elementos de controle, botões de ação e telas de fallback de erro.
 * 4. {Failsafe Guard (10s Hard Limit)}: Destrava a interface e abre a cortina caso ocorra
 *    latência anômala ou falha de hidratação em nós filhos, impedindo tela branca permanente.
 * 5. {Tratamento de Exceções Determinístico}: Mapeamento centralizado de códigos de erro
 *    (ex: `SESSION_EXPIRED`, `OFFER_NOT_FOUND`) com contagem regressiva e redirecionamento seguro.
 * 6. {Link da jornada sem login}: sem sessão, a página pede o login com o destino assinado
 *    (`callPublicSignin`, `public-gateway`) da URL atual, com os ids da visita. Depois do login
 *    o `sbx-auth` só devolve a jornada se a visita for de quem entrou (senão, home); a oferta é
 *    validada de novo na hidratação do orquestrador. Se a chamada falhar, login simples.
 * 
 * Histórico:
 * - 30/12/2026: login por cookie: sem login, a jornada também vai para o login com volta (v211).
 * - 28/12/2026: `ErrorCountdown` foi para arquivo próprio (`shared/ErrorCountdown.tsx`); o que cada erro mostra vem de
 *   `shared/error-view.ts` (código entre parênteses e nunca o texto técnico do navegador).
 * - 27/12/2026: `ErrorCountdown` exportado e com `detail` opcional (o erro técnico entre parênteses, em letra menor),
 *   para Minhas simulações e o passo inexistente da jornada usarem a mesma tela. Nas jornadas nada muda.
 * - 25/12/2026: destino do login passa por `appPath`: nunca sai do nosso site (v118).
 * - 25/12/2026: volta de comentário antigo que tinha saído (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 * @author Claude
 * @version 9.3.0 (Link da jornada sem login)
 */

import React, { useState, useEffect } from "react";
import { useSearch, useNavigate, useLocation } from "@tanstack/react-router"; 
import { appPath, HOME_ROUTE, ROOT_ROUTE, SIGNIN_ROUTE } from "@/config/routes";
import { ErrorCountdown } from "@/features/financial-hub/components/shared/ErrorCountdown";
import { errorView, type JourneyError } from "@/features/financial-hub/components/shared/error-view";
import { OrchestratorWrapper } from "@/features/financial-hub/components/shared/OrchestratorWrapper";
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext"; 
import { getTokenForPayload } from "@/services/session";
import { callPublicSignin } from "@/features/financial-hub/core/services/gateway";
import { useHandoffRedeem } from "@/features/financial-hub/core/hooks/useHandoffRedeem";
import { PanelHeader, type HeaderLink } from "./PanelHeader";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { PanelFAQ } from "./PanelFAQ";
import { PanelFooter } from "./PanelFooter";
import { PanelProductOfferSkeleton } from "./PanelProductOfferSkeleton";
import { PanelStepSkeleton } from "./PanelStepSkeleton";
import { PanelFAQSkeleton } from "./PanelFAQSkeleton";
import { PanelFooterSkeleton } from "./PanelFooterSkeleton";
import { FinancialHubContext } from "@/features/financial-hub/core/contexts/FinancialHubContext";
import { HubData } from "@/features/financial-hub/components/shared/types";
import { useOrchestratorHistorySync } from "@/features/financial-hub/core/hooks/useOrchestratorHistorySync";

/** Menu do cabeçalho, igual em todas as jornadas (financiamentos, seguros, empréstimos). */
const HUB_NAV_LINKS: HeaderLink[] = [
  { href: "simulacao", label: "Simulação" },
  { href: "como-funciona", label: "Como funciona" },
  { href: "duvidas", label: "Dúvidas" },
];

// =========================================================================
// [CONTRATOS E INTERFACES TIPADAS]
// =========================================================================
interface FinancialHubLayoutProps {
  children: React.ReactNode;
}

// =========================================================================
// [SKELETON DO CORPO]: mesmo container e grade das jornadas
// (section px-4 -mt-8 > main max-w-6xl > grade pt-12 com colunas p-8 lg:p-10,
// ver financiamentos.veiculos.lazy.tsx e BaseWizardLayout), para o conteúdo
// não "pular" de lugar quando a jornada carrega.
// =========================================================================
function JourneySkeletonBody() {
  return (
    <section className="relative -mt-8 pb-12 px-4 w-full flex justify-center">
      <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] pt-12 items-start">
        <div className="p-8 lg:p-10">
          <PanelProductOfferSkeleton />
        </div>
        <div className="p-8 lg:p-10">
          <PanelStepSkeleton />
        </div>
      </div>
    </section>
  );
}

/**
 * "Sair" clicado nesta página: o bloqueio de login (abaixo) não manda para o login; a página vai
 * para a home pública. Zera sozinho, porque a saída recarrega a página.
 */
let leavingAfterLogout = false;

/** Sai da conta e vai para a home pública (sem passar pelo login). */
function logoutToHome(logout: (opts?: { purgeEnv?: boolean }) => void) {
  leavingAfterLogout = true;
  logout({ purgeEnv: true });
  window.location.replace(HOME_ROUTE);
}

// =========================================================================
// [ANTI-RACE CONDITION]: Skeleton exibido enquanto a guarda de sessão
// (zero-trust + resgate de handoff #xt=) ainda resolve, antes do
// FinancialHubOrchestrator sequer montar. Único lugar no código pra essa
// peça — antes vivia duplicada em cada rota-mãe (financiamentos.lazy,
// seguros.lazy, etc.).
// =========================================================================
export function AuthGateSkeleton() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";
  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-foreground flex flex-col transition-colors duration-300 relative">
      <PanelHeader authPlaceholder showNav={true} showAuth={true} links={HUB_NAV_LINKS} nightMode={nightMode} onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")} />

      <main className="flex-1 w-full flex flex-col pt-16">
        <JourneySkeletonBody />
      </main>

      <PanelFAQSkeleton />
      <PanelFooterSkeleton />
    </div>
  );
}

// =========================================================================
// [REDIRECIONAMENTO]: target_url divergente da rota atual → vai para a rota certa.
// Componente próprio para o useEffect não ficar dentro de função interna.
// =========================================================================
function TargetUrlRedirect({ targetUrl }: { targetUrl?: string }) {
  useEffect(() => {
    if (targetUrl && typeof window !== "undefined") {
      const currentPath = window.location.pathname.replace(/\/$/, "");
      let intendedPath = "";
      try {
        intendedPath = new URL(targetUrl).pathname.replace(/\/$/, "");
      } catch {
        intendedPath = targetUrl.split("?")[0].replace(/\/$/, "");
      }

      if (currentPath !== intendedPath && intendedPath !== "") {
        window.location.replace(`${targetUrl}${window.location.search}`);
      }
    }
  }, [targetUrl]);

  return null;
}

// =========================================================================
// [ORQUESTRADOR INTERNO]: Assume que a sessão já foi confirmada pelo
// FinancialHubLayout (guarda, abaixo). Cuida de OrchestratorWrapper,
// hidratação, erros de runtime e o shell visual (header/faq/footer).
// =========================================================================
function FinancialHubOrchestrator({ children }: FinancialHubLayoutProps) {
  const search = useSearch({ strict: false }) as { visit_id?: string; visit_update_id?: string };
  
  const navigate = useNavigate();
  const { sessionToken, logout, userProfile } = useFinancialAuth();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  const [isOrchestratorHydrating, setIsOrchestratorHydrating] = useState(true);
  const [runtimeError, setRuntimeError] = useState<JourneyError | null>(null);

  // 1. FAILSAFE DE SEGURANÇA (10s Hard Timeout)
  useEffect(() => {
    if (isOrchestratorHydrating) {
      const timeout = setTimeout(() => {
        setIsOrchestratorHydrating(false);
        console.warn(
          "⚠️ [Failsafe] A cortina global foi aberta por timeout de 10s. Verifique integridade de dados nos filhos.",
        );
      }, 10000);
      return () => clearTimeout(timeout);
    }
  }, [isOrchestratorHydrating]);

  // 2. LISTENER DE EVENTOS DE ERRO DE RUNTIME
  useEffect(() => {
    // Listener global: qualquer componente pode disparar o erro (evento "app-error"); a tela troca pelo ErrorCountdown
    const handleError = (e: Event) => {
      setRuntimeError((e as CustomEvent<JourneyError>).detail);
    };

    window.addEventListener("app-error", handleError);
    return () => window.removeEventListener("app-error", handleError);
  }, []);

  // 🛡️ Sincronização do cursor temporal OLAP e mitigação de botões de navegação
  useOrchestratorHistorySync();

  // Conteúdo do hub (função comum, sem hooks: os hooks ficam no componente acima
  // e no TargetUrlRedirect, como manda a regra dos hooks do React).
  const renderHub = (simData: HubData) => {
    // Tratamento de Erros de Runtime disparados por eventos globais
    if (runtimeError) {
      return <ErrorCountdown {...errorView(runtimeError)} fallbackUrl={runtimeError.fallback_url || ROOT_ROUTE} />;
    }

    // Tratamento de Respostas Negativas da API do Orquestrador
    if (simData?.success === false) {
      return <ErrorCountdown {...errorView(simData)} fallbackUrl={simData.fallback_url || ROOT_ROUTE} />;
    }

    const contextPayload = {
      ...simData,
      setIsOrchestratorHydrating,
    };

    // Skeleton enquanto a cortina estiver fechada OU a visita ainda estiver carregando:
    // uma jornada pode pedir para abrir a cortina antes dos dados chegarem, e o corpo
    // ficaria vazio (a barra de rolagem some e o cabeçalho "anda").
    const showSkeleton = isOrchestratorHydrating || simData?.success === "loading";

    return (
      <FinancialHubContext.Provider value={contextPayload}>
        <div className="min-h-screen bg-surface-alt text-neutral-900 relative flex flex-col">
          {/* Header Institucional Padronizado (64px) */}
          <PanelHeader 
            showNav={true}
            links={HUB_NAV_LINKS}
            showAuth={true} 
            sessionToken={sessionToken}
            userData={userProfile} 
            onLogout={() => logoutToHome(logout)}
            onNavigate={(path) => navigate({ to: path as never })}
            nightMode={nightMode}
            onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")}
          />

          {/* Skeletons Estruturais durante Hidratação */}
          {showSkeleton && (
            <>
              <main className="flex-1 w-full flex flex-col pt-16 bg-white dark:bg-neutral-950">
                <JourneySkeletonBody />
              </main>
              <PanelFAQSkeleton />
              <PanelFooterSkeleton />
            </>
          )}

          {/* Conteúdo Renderizado da Jornada */}
          <main
            className={`flex-1 w-full flex flex-col transition-opacity duration-300 pt-16 bg-white dark:bg-neutral-950 ${
              showSkeleton ? "opacity-0 pointer-events-none h-0 overflow-hidden" : "opacity-100"
            }`}
          >
            {children}
          </main>

          {/* Rodapé e FAQ liberados pós-hidratação */}
          {!showSkeleton && (
            <>
              <PanelFAQ items={simData?.page_faqs} />
              <PanelFooter config={simData?.page_configs?.footer} />
            </>
          )}
        </div>
      </FinancialHubContext.Provider>
    );
  };

  return (
    <OrchestratorWrapper visitId={search.visit_id ?? ""} visitUpdateId={search.visit_update_id}>
      {(simData) => (
        <>
          {/* Redirecionamento determinístico caso target_url divirja da rota atual */}
          <TargetUrlRedirect targetUrl={simData?.target_url} />
          {renderHub(simData)}
        </>
      )}
    </OrchestratorWrapper>
  );
}


// =========================================================================
// [GUARDA DE SESSÃO — EXPORT PÚBLICO]: Zero-Trust Guard & Resgate de
// Handoff (#xt=). Ponto único usado por todas as rotas-mãe (financiamentos,
// seguros, emprestimos) — cada uma delas só faz
// `<FinancialHubLayout><Outlet /></FinancialHubLayout>`.
// =========================================================================
export function FinancialHubLayout({ children }: FinancialHubLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { sessionToken: contextToken, isLoading } = useFinancialAuth();
  const sessionToken = contextToken || getTokenForPayload();

  const { isExchanging, status, reason } = useHandoffRedeem();

  useEffect(() => {
    if (status === "error") {
      console.error(`[AUTH GATEKEEPER - ${location.pathname}] Falha Crítica no Resgate Tático: ${reason}. Redirecionando para login.`);
    }
  }, [status, reason, location.pathname]);

  const [isClientMounted, setIsClientMounted] = useState(false);
  useEffect(() => {
    setIsClientMounted(true);
  }, []);

  useEffect(() => {
    if (!isClientMounted || isLoading || isExchanging) return;
    // "Sair" nesta página: já está indo para a home, sem login
    if (leavingAfterLogout) return;

    if (!sessionToken && location.pathname !== SIGNIN_ROUTE) {
      // Login com o destino assinado da página atual: o servidor confere a visita do link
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
        .then((signinUrl) => {
          const url = new URL(signinUrl, window.location.origin);
          if (reason) url.searchParams.set("handoff_error", reason);
          window.location.replace(appPath(url.toString()));
        })
        .catch(() => {
          // Sem o destino assinado: login simples (depois dele, home)
          navigate({ to: SIGNIN_ROUTE, search: { handoff_error: reason } as never, replace: true });
        });
      return;
    }
  }, [isClientMounted, sessionToken, isLoading, navigate, location.pathname, isExchanging, reason]);

  if (!isClientMounted || isLoading || isExchanging) {
    return <AuthGateSkeleton />;
  }

  if (!sessionToken) return null;

  return (
    <FinancialHubOrchestrator>{children}</FinancialHubOrchestrator>
  );
}
