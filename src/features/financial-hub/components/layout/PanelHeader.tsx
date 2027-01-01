/**
 * @fileoverview Componente Mestre: PanelHeader (Navegação Global & OLAP Trigger)
 * @module features/financial-hub/components/layout
 * @path src/features/financial-hub/components/layout/PanelHeader.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: DETERMINISTIC NAVIGATION & NEUTRAL PURITY
 * =========================================================================
 * @description Cabeçalho mestre unificado com fixação de viewport (h-16 / 64px)
 * e barreira determinística de rastreabilidade analítica (OLAP). Atua como
 * autoridade central de navegação, sincronização temporal e autenticação stateless.
 * 
 * [MECÂNICA ARQUITETURAL V3 - BLINDAGEM NEUTRA AUTOCONTIDA & SBX DESIGN SYSTEM]:
 * 1. {Deterministic Navigation (Fim do Phantom Visit)}: Intercepta o acionamento
 *    da Logo com handshake atômico (`action: "VISIT"`), aguardando a emissão do
 *    `visit_update_id` antes de acionar a transição de rota pelo TanStack Router.
 * 2. {Bypass de Tokens Globais Contaminados}: Estilização puramente neutra e
 *    autocontida (`bg-white`, `bg-neutral-100`, `border-neutral-200`, `text-neutral-900`),
 *    blindando o layout contra vazamentos de variáveis legadas com matiz lilás/lavanda.
 * 3. {Avatar Circular Preservado}: Mantém estritamente o formato circular (`rounded-full`)
 *    para o elemento de iniciais do usuário, tanto na barra desktop quanto na folha móvel.
 * 4. {Zero-Radius Strict Governance}: Aplica cantos retos (`rounded-none`) em todos
 *    os demais elementos estruturais (links de navegação, menu Popover e Sheet mobile).
 * 5. {Stateless Fat-JWT Awareness}: Derivação prioritária de identidade em memória
 *    via `FinancialAuthContext`, com fallback seguro para login alfanumérico e initials limpas.
 * 6. {Menu do avatar}: Início, Backoffice (só com `backofficeAccess` no token de sessão:
 *    login da Superbid cadastrado em usuário ativo do backoffice) e Sair. Itens escritos uma
 *    vez (`renderMenuItems`) e usados no Popover (desktop) e no Sheet (celular). O Sandbox
 *    fica dentro do backoffice (/backoffice/sandbox, só admin).
 * 7. {Voltar opcional}: com `backTo`, mostra "Voltar" à direita (antes do sol/lua), com a
 *    mesma linha animada dos links. Navega pelo mesmo handshake VISIT do logo, mantendo
 *    `visit_id`/`visit_update_id`. Só aparece nas páginas que passam `backTo` (ex.: /sbxpay).
 * 8. {Sem login}: sem `sessionToken`, o canto direito mostra o sol/lua e "Entrar" (nosso login)
 *    com "ou abrir conta" (cadastro na Superbid, em outra aba); no celular, só "Entrar". O logo e
 *    o "Voltar" gravam a visita anônima pela `public-gateway` (`callPublicVisit`), porque o
 *    orquestrador exige sessão. O "Entrar" leva ao login com o destino assinado da página atual
 *    (`callPublicSignin`): depois do login o cliente volta para a mesma página e a visita
 *    anônima ganha dono. Se a chamada falhar, vai para o login simples.
 * 9. {Celular (abaixo de 768px)}: como no app da Superbid. No alto, só a logo da Wallet
 *    (centralizada, 64px, mesma altura do topo do desktop): fixa, some ao rolar para baixo e
 *    volta ao rolar para cima. O estado vai para `<html data-mobile-logo="shown|hidden">`, para
 *    barras fixas das páginas acompanharem (ex.: Filtrar/Ordenar nas ofertas).
 *    Embaixo, barra fixa: Início (casa), Voltar (com `backTo`) ou `linksLabel` (com `links`,
 *    abre a lista das seções), Tema (com `onToggleNightMode`) e Entrar ou Conta (iniciais;
 *    abre o menu do avatar). O 2º espaço fica reservado (vazio) com `showNav` ou `backTo`,
 *    para os itens não mudarem de lugar quando os links chegam depois (prévia da home,
 *    skeleton das jornadas). Um estilo global reserva 64px embaixo da página para a barra.
 * 10. {Clique antes da visita}: logo, Início, Voltar e Entrar esperam a visita da página
 *    (`visit_id` na URL) por até 5s antes de agir, com o bloqueio de cliques na tela. Um toque
 *    logo ao abrir a página (ainda na prévia/skeleton) não cria uma segunda visita, solta.
 *    Com a sessão vencida, o login devolve a pessoa ao destino do clique (`_shared/session-guard.ts`).
 *    Na falha, o console mostra só o código do erro, nunca o `fallback_url` (leva o destino assinado).
 * 11. {Parado com lista ou painel aberto}: lista suspensa e painel lateral escondem a barra de rolagem
 *    da página, que fica mais larga. As três barras fixas (topo, logo e barra do celular) usam
 *    `inset-x-0` com a classe `width-before-scroll-bar`, da própria biblioteca das listas
 *    (react-remove-scroll-bar, do Radix), que desconta essa largura. Com `w-full`, elas andam. Toda barra
 *    fixa de tela do cliente segue isto (teste `navegacao-e-formatos`).
 * 
 * Histórico:
 * - 01/01/2027: utm_source passa a ser a rota da página em que o cliente estava (logo do cabeçalho, antes produtos_logo).
 * - 28/12/2026: o item "Minhas simulações" grava a visita antes de abrir, como o logo e o Voltar.
 * - 28/12/2026: logo e Voltar abrem a página pedida quando a gravação da visita falha; só erro de sessão leva ao login.
 * - 27/12/2026: cabeçalho não se desloca mais quando uma lista ou um painel abre (mecânica 11).
 * - 27/12/2026: o item "Minhas simulações" recebe só as quantidades (`fetchSimulationCounts`).
 * - 27/12/2026: o item "Minhas simulações" usa o mesmo resumo da home (`fetchSimulationsSummary`), numa chamada só.
 * - 26/12/2026: item "Minhas simulações" desabilitado quando o cliente não tem nenhuma simulação (fetchSimulationsQuery light).
 * - 26/12/2026: item "Minhas simulações" no menu do avatar (leva a /produtos/simulacoes com a visita da URL).
 * - 25/12/2026: `as any` trocado por `as never`; comentário nas funções que não tinham e retirada da cópia do comentário
 *   de handleHeaderNavigation que estava em cima de waitForPageVisit (v120). Nada muda na tela.
 * - 25/12/2026: volta de comentário antigo que tinha saído (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 * @author Claude
 * @version 9.2.0 (Gemini Pro Architecture Enforcement & Neutral Shading)
 */

import React, { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { WalletLogo } from "@/components/brand/WalletLogo";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { LogOut, AppWindow, Home, Sun, Moon, ArrowLeft, User, LayoutGrid, ClipboardList } from "lucide-react";
import { callOrchestrator, callPublicSignin, callPublicVisit, needsLogin } from "@/features/financial-hub/core/services/gateway";
import { HOME_ROUTE, SIGNIN_ROUTE, SUPERBID_SIGNUP_URL } from "@/config/routes";
import type { BFFUserProfile } from "@/features/financial-hub/components/shared/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { fetchSimulationCounts } from "@/services/simulation";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** O que cada clique do cabeçalho grava na visita. */
const HEADER_CLICKS = {
  logo: { action: "HEADER_LOGO_CLICK", campaign: "header_home_click" },
  back: { action: "HEADER_BACK_CLICK", campaign: "header_back_click" },
  simulations: { action: "HEADER_SIMULATIONS_CLICK", campaign: "header_simulations_click" },
} as const;

// =========================================================================
// [HELPERS: EXTRATOR DE INICIAIS SEMÂNTICO]
// =========================================================================
/** Duas letras para o avatar: do e-mail, as 2 primeiras; do nome, a inicial do primeiro e do último. Vazio: "??". */
export function getInitials(identifier?: string | null): string {
  if (!identifier) return "??";

  if (identifier.includes("@")) {
    return identifier.split("@")[0].substring(0, 2).toUpperCase();
  }

  const names = identifier.trim().split(/\s+/);
  if (names.length === 0) return "??";
  if (names.length === 1) return names[0].substring(0, 2).toUpperCase();
  
  const firstLetter = names[0].charAt(0);
  const lastLetter = names[names.length - 1].charAt(0);
  return `${firstLetter}${lastLetter}`.toUpperCase();
}

// =========================================================================
// [CONTRATOS E INTERFACES TIPADAS]
// =========================================================================
/** Link do menu: `href` é o id da seção na página (rola até ela), não um endereço. */
export interface HeaderLink {
  href: string;
  label: string;
}

/** Propriedades do cabeçalho. */
interface PanelHeaderProps {
  showNav?: boolean;
  showAuth?: boolean;
  links?: HeaderLink[];
  sessionToken?: string | null;
  userData?: Partial<BFFUserProfile> | null;
  onLogout?: () => void;
  onNavigate?: (path: string) => void;
  /** Estado do modo noturno escopado à página (opt-in). Quando ausente,
   * o header nunca muda de aparência -- comportamento padrão preservado
   * para todas as rotas que não passam essa prop. */
  nightMode?: boolean;
  /** Callback do toggle noturno. Só renderiza o botão Sol/Lua quando fornecido. */
  onToggleNightMode?: () => void;
  /** Skeleton de carregamento (sem sessão ainda): mostra o toggle e um círculo no
   * lugar do avatar, e deixa a logo sem clique, para o usuário não sair da tela
   * de carregamento. O menu aparece como texto, sem clique. Usado pelo
   * AuthGateSkeleton (jornadas e /gate). */
  authPlaceholder?: boolean;
  /** Rota do "Voltar" (opcional). Sem ela, o cabeçalho não mostra "Voltar". */
  backTo?: string;
  /** Nome do item da barra de baixo (celular) que abre a lista de `links`. Padrão: "Menu". */
  linksLabel?: string;
}

// =========================================================================
// [COMPONENTE PRINCIPAL: PANEL HEADER]
// =========================================================================
/** Cabeçalho do site do cliente: logo, links da página, tema e entrada ou menu do avatar; no celular, barra embaixo. */
export function PanelHeader({ 
  showNav = true, 
  showAuth = false, 
  links = [], 
  sessionToken,
  userData,
  onLogout, 
  onNavigate,
  nightMode = false,
  onToggleNightMode,
  authPlaceholder = false,
  backTo,
  linksLabel = "Menu",
}: PanelHeaderProps) {
  
  const navigate = useNavigate();
  const [isNavigating, setIsNavigating] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileLinksOpen, setIsMobileLinksOpen] = useState(false);

  // Celular: a logo do alto some ao rolar para baixo e volta ao rolar para cima (como na
  // Superbid); perto do topo fica sempre visível. Ignora movimentos menores que 6px.
  const [isMobileLogoHidden, setIsMobileLogoHidden] = useState(false);
  useEffect(() => {
    let lastY = window.scrollY;
    /** Decide se a logo some ou volta, pela direção da rolagem. */
    const onScroll = () => {
      const y = window.scrollY;
      if (y <= 64) {
        setIsMobileLogoHidden(false);
        lastY = y;
        return;
      }
      if (Math.abs(y - lastY) < 6) return;
      setIsMobileLogoHidden(y > lastY);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  // Avisa as páginas (CSS) se a logo está visível: `html[data-mobile-logo="hidden"]`
  useEffect(() => {
    document.documentElement.dataset.mobileLogo = isMobileLogoHidden ? "hidden" : "shown";
    return () => {
      delete document.documentElement.dataset.mobileLogo;
    };
  }, [isMobileLogoHidden]);

  // 1. Identidade Omni-Aware a partir do Fat-JWT em memória
  const { userProfile } = useFinancialAuth();
  
  const hubName = userData?.name || userProfile?.name;
  const hubLogin = userData?.login || userProfile?.login;
  
  // Link "Backoffice" no menu do avatar: só para login cadastrado em usuário ativo do backoffice
  const showBackofficeLink = (userData?.backofficeAccess ?? userProfile?.backofficeAccess) === true;

  // "Minhas simulações" fica desabilitado quando o cliente logado não tem nenhuma simulação.
  // null = ainda não conferido (mantém habilitado); false = confirmado sem nenhuma.
  const [hasSimulations, setHasSimulations] = useState<boolean | null>(null);
  useEffect(() => {
    if (!hubLogin) return; // só para quem está logado
    let alive = true;
    fetchSimulationCounts(hubLogin)
      .then((counts) => alive && setHasSimulations(counts.length > 0))
      .catch(() => {
        // Sem o resumo, o item continua habilitado
      });
    return () => {
      alive = false;
    };
  }, [hubLogin]);

  let identityString = "??";
  if (hubName && hubName !== "N/A" && hubName !== "Visitante Logado") {
    identityString = hubName;
  } else if (hubLogin) {
    identityString = hubLogin;
  }

  /** Clique num link do menu: rola até a seção com esse id, sem trocar de página. */
  const handleScroll = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      console.warn(`[PanelHeader] Elemento com id="${id}" não encontrado no DOM.`);
    }
  };
  
  // =========================================================================
  // ⚡ [DETERMINISTIC ROUTING]: Disparo Transacional e Handshake OLAP
  // Usado pelo logo, pelo "Início" do menu do avatar e pelo "Voltar" (`backTo`).
  // =========================================================================

  /**
   * Espera a visita da página (`visit_id` na URL) por até `timeoutMs`. Logo ao abrir, a página
   * ainda está criando a visita; sem esperar, o clique gravaria outra visita, solta.
   * Passado o prazo, segue sem ela (o clique não fica preso).
   */
  const waitForPageVisit = async (timeoutMs = 5000) => {
    const startedAt = Date.now();
    while (!new URLSearchParams(window.location.search).get("visit_id") && Date.now() - startedAt < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  /**
   * "Entrar" sem sessão: pede o login com o destino assinado da página atual (com a visita
   * anônima) e vai para ele. Se a chamada falhar, vai para o login simples. Antes, espera a
   * visita da página (`waitForPageVisit`), com o bloqueio de cliques na tela.
   */
  const handleSigninClick = async () => {
    if (isNavigating) return;
    setIsNavigating(true);
    try {
      await waitForPageVisit();
      await goToSignin();
    } finally {
      setIsNavigating(false);
    }
  };

  /** Pede o login com o destino assinado da página atual e vai para ele; se falhar, vai para o login simples. */
  const goToSignin = async () => {
    const currentParams = new URLSearchParams(window.location.search);
    const targetParams = new URLSearchParams(window.location.search);
    // Destino: a página atual sem as UTMs e sem os ids (os ids e a assinatura `visit_sig` vão à
    // parte, para o servidor validar; `callPublicSignin` lê a assinatura da URL)
    ["visit_id", "visit_update_id", "visit_sig"].forEach((key) => targetParams.delete(key));
    Array.from(targetParams.keys())
      .filter((key) => key.startsWith("utm_"))
      .forEach((key) => targetParams.delete(key));
    const targetUrl = targetParams.toString()
      ? `${window.location.pathname}?${targetParams.toString()}`
      : window.location.pathname;

    try {
      const signinUrl = new URL(
        await callPublicSignin({
          target_url: targetUrl,
          visit_id: currentParams.get("visit_id"),
          visit_update_id: currentParams.get("visit_update_id"),
        }),
        window.location.origin,
      );
      navigate({
        to: signinUrl.pathname as never,
        search: Object.fromEntries(signinUrl.searchParams.entries()) as never,
      });
    } catch {
      navigate({ to: SIGNIN_ROUTE });
    }
  };

  /**
   * Navega pelo cabeçalho registrando a visita (VISIT) antes de trocar de rota, com o
   * `visit_id`/`visit_update_id` da URL atual, para não abrir a página seguinte sem visita.
   * @param targetRoute - Destino (padrão: a home).
   * @param source - Quem disparou: "logo" (logo e "Início"), "back" ("Voltar") ou "simulations" ("Minhas simulações" do menu); define
   *   `action_description` e `utm_campaign` gravados na visita.
   * Sem sessão, a visita é gravada pela `public-gateway` (visita anônima).
   */
  const handleHeaderNavigation = async (targetRoute: string = HOME_ROUTE, source: "logo" | "back" | "simulations" = "logo") => {
    if (isNavigating || authPlaceholder) return;
    setIsNavigating(true);

    try {
      // Página recém-aberta: espera a visita dela, para não gravar uma segunda visita solta
      await waitForPageVisit();
      const currentHref = window.location.href;
      const urlParams = new URLSearchParams(window.location.search);
      const existingVisitId = urlParams.get("visit_id");
      const existingVisitUpdateId = urlParams.get("visit_update_id");

      const visitPayload = {
        action: "VISIT",
        action_description: HEADER_CLICKS[source].action,
        target_url: targetRoute,
        origin_url: currentHref,
        ...(existingVisitId && { visit_id: existingVisitId }),
        ...(existingVisitUpdateId && { visit_update_id: existingVisitUpdateId }),        
        interaction_context: {
          origin_url: currentHref,
          utm_source: window.location.pathname,
          utm_medium: "navigation",
          utm_campaign: HEADER_CLICKS[source].campaign,
        },
      };

      const visitResponse = sessionToken
        ? await callOrchestrator(visitPayload, "POST")
        : await callPublicVisit({
            target_url: targetRoute,
            origin_url: currentHref,
            visit_id: existingVisitId,
            interaction_context: {
              utm_source: visitPayload.interaction_context.utm_source,
              utm_medium: visitPayload.interaction_context.utm_medium,
              utm_campaign: visitPayload.interaction_context.utm_campaign,
            },
          });

      // Tratamento anti-crash para URLs absolutas retornadas pelo Orquestrador
      if (visitResponse?.url) {
        const urlObj = new URL(visitResponse.url, window.location.origin);
        navigate({ 
          to: urlObj.pathname as never,
          search: Object.fromEntries(urlObj.searchParams.entries()) as never
        });
      } else if (visitResponse && "fallback_url" in visitResponse && visitResponse.fallback_url) {
        // Só a resposta do orquestrador tem fallback_url (a visita anônima não tem)
        const urlObj = new URL(visitResponse.fallback_url, window.location.origin);
        navigate({ 
          to: urlObj.pathname as never,
          search: Object.fromEntries(urlObj.searchParams.entries()) as never
        });
      } else {
        navigate({ to: targetRoute as never });
      }
    } catch (caught: unknown) {
      const error = caught as {
        fallback_url?: string;
        response?: { data?: { fallback_url?: string } };
        data?: { fallback_url?: string };
        code?: string;
      } | null;
      // Só o código: o erro traz o `fallback_url` com o destino assinado (`handoff_token`)
      console.error("[PanelHeader] Erro na orquestração ao clicar na Logo:", error?.code || "sem código");
      
      // Só erro de sessão vai para o endereço do servidor (login); nos demais, abre a página pedida no clique
      const fallbackUrl = needsLogin(error)
        ? error?.fallback_url || error?.response?.data?.fallback_url || error?.data?.fallback_url
        : undefined;

      if (fallbackUrl) {
        const urlObj = new URL(fallbackUrl, window.location.origin);
        navigate({ 
          to: urlObj.pathname as never,
          search: Object.fromEntries(urlObj.searchParams.entries()) as never
        });
      } else {
        navigate({ to: targetRoute as never });
      }
    } finally {
      setIsNavigating(false);
    }
  };

  // Menu do avatar: os mesmos itens no desktop (Popover) e no celular (Sheet).
  const menuItemClass =
    "flex w-full items-center gap-2.5 rounded-none px-3 py-2 text-left text-xs font-medium text-neutral-800 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-950 dark:hover:text-neutral-50 transition-colors cursor-pointer";
  const barItemClass =
    "flex flex-1 flex-col items-center justify-center gap-1 bg-transparent border-none p-0 text-[11px] font-medium text-neutral-600 dark:text-neutral-400 cursor-pointer";
  const menuDivider = <div className="h-px bg-neutral-200 dark:bg-neutral-800 my-1 mx-1" />;

  /** Itens do menu do avatar. `close` fecha o Sheet do celular antes da ação. */
  const renderMenuItems = (close?: () => void) => (
    <>
      <button
        type="button"
        onClick={() => {
          close?.();
          handleHeaderNavigation();
        }}
        className={menuItemClass}
      >
        <GradientIcon icon={Home} size={16} /> Início
      </button>

      {menuDivider}
      <button
        type="button"
        disabled={hasSimulations === false}
        title={hasSimulations === false ? "Você ainda não tem simulações" : undefined}
        onClick={() => {
          close?.();
          handleHeaderNavigation(`${HOME_ROUTE}/simulacoes`, "simulations");
        }}
        className={`${menuItemClass} ${hasSimulations === false ? "pointer-events-none opacity-40" : ""}`}
      >
        <GradientIcon icon={ClipboardList} size={16} /> Minhas simulações
      </button>

      {showBackofficeLink && (
        <>
          {menuDivider}
          <a href="/backoffice" target="_blank" rel="noopener noreferrer" onClick={() => close?.()} className={menuItemClass}>
            <GradientIcon icon={AppWindow} size={16} /> Backoffice
          </a>
        </>
      )}

      {menuDivider}
      <button
        type="button"
        onClick={() => {
          close?.();
          onLogout?.();
        }}
        className={menuItemClass}
      >
        <GradientIcon icon={LogOut} size={16} /> Sair
      </button>
    </>
  );

  return (
    <>
      {/* 🔒 [INTERACTION LOCK]: Bloqueia cliques concorrentes durante o handshake */}
      {isNavigating && (
        <div className="fixed inset-0 z-[9999] bg-black/10 backdrop-blur-[1px] cursor-wait" />
      )}

      {/* =====================================================================
          HEADER FIXO INSTITUCIONAL (Altura Estática: 64px / h-16)
         ===================================================================== */}
      <header className="fixed top-0 inset-x-0 width-before-scroll-bar z-50 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 shadow-xs h-16 hidden md:flex items-center transition-colors">
        <div className="max-w-7xl mx-auto w-full px-6 flex items-center justify-between">
          
          {/* Lado Esquerdo: Logo Oficial Superbid */}
          <div className="flex items-center shrink-0 h-full">
            <button 
              onClick={() => handleHeaderNavigation()}
              disabled={isNavigating || authPlaceholder}
              className={`flex items-center outline-none border-none focus:outline-none focus:ring-0 bg-transparent p-0 transition-opacity ${
                authPlaceholder ? "cursor-default opacity-50" : isNavigating ? "cursor-pointer opacity-50" : "cursor-pointer hover:opacity-80"
              }`}
              title={authPlaceholder ? undefined : "Voltar ao Início"}
              aria-disabled={authPlaceholder || undefined}
            >
              <div className="hidden sm:flex items-center [&_img]:h-6 [&_img]:w-auto">
                <WalletLogo size="md" withTagline forceDark={nightMode} />
              </div>
              <div className="flex sm:hidden items-center [&_img]:h-5 [&_img]:w-auto">
                <WalletLogo size="sm" withTagline forceDark={nightMode} />
              </div>
            </button>
          </div>

          {/* Lado Direito: Navegação e Controles de Sessão */}
          <div className="flex items-center gap-6">
            {/* Voltar (opcional): mesma linha animada dos links; mesmo handshake VISIT do logo */}
            {backTo && !authPlaceholder && (
              <button
                type="button"
                onClick={() => handleHeaderNavigation(backTo, "back")}
                disabled={isNavigating}
                className="flex items-center gap-1.5 text-[13px] font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 focus-visible:text-neutral-900 dark:focus-visible:text-neutral-100 focus-visible:outline-none transition-colors group cursor-pointer bg-transparent border-none p-0"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={1.25} />
                <span className="hidden sm:inline relative">
                  Voltar
                  {/* Linha animada que expande no Hover e no Focus (Tab) */}
                  <span className="absolute -bottom-1 left-0 h-px w-0 bg-neutral-900 dark:bg-neutral-100 group-hover:w-full group-focus-visible:w-full transition-all duration-500 ease-out"></span>
                </span>
              </button>
            )}
            {showNav && links.length > 0 && (
              <nav className="hidden md:flex items-center gap-6">
                {links.map((link) => authPlaceholder ? (
                  /* Skeleton: mesmo texto e posição, sem link nem clique */
                  <span
                    key={link.href}
                    aria-disabled="true"
                    className="text-[13px] font-medium text-neutral-600 dark:text-neutral-400 cursor-default select-none opacity-50"
                  >
                    {link.label}
                  </span>
                ) : (
                  <a
                    key={link.href}
                    href={`#${link.href}`}
                    onClick={(e) => handleScroll(e, link.href)}
                    className="text-[13px] font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 focus-visible:text-neutral-900 dark:focus-visible:text-neutral-100 focus-visible:outline-none transition-colors relative group"
                  >
                    {link.label}
                    {/* Linha animada que expande no Hover e no Focus (Tab) */}
                    <span className="absolute -bottom-1 left-0 h-px w-0 bg-neutral-900 dark:bg-neutral-100 group-hover:w-full group-focus-visible:w-full transition-all duration-500 ease-out"></span>
                  </a>
                ))}
              </nav>
            )}

            {showAuth && (
              <div className="flex items-center space-x-3">
                {sessionToken ? (
                  <div className="flex items-center gap-3">

                    {/* =========================================================
                        0. TOGGLE NOTURNO (opt-in -- só renderiza quando a rota
                           fornece onToggleNightMode, ex.: sbxpay.offer). Fica
                           ao lado do avatar, no mesmo padrão do app de referência.
                       ========================================================= */}
                    {onToggleNightMode && (
                      <button
                        type="button"
                        onClick={onToggleNightMode}
                        aria-label={nightMode ? "Desativar modo noturno" : "Ativar modo noturno"}
                        title={nightMode ? "Desativar modo noturno" : "Ativar modo noturno"}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        {nightMode ? <Moon size={17} /> : <Sun size={17} />}
                      </button>
                    )}

                    {/* =========================================================
                        1. DESKTOP: Popover com Avatar Circular
                       ========================================================= */}
                    <div className="hidden md:block">
                      <Popover>
                        <PopoverTrigger asChild>
                          <button 
                            className="flex h-10 w-10 items-center justify-center rounded-full fill-gradient outline-none ring-0 hover:opacity-90 transition-opacity cursor-pointer"
                            title={identityString}
                          >
                            <span className="text-[13px] font-medium tracking-tight font-mono">
                              {getInitials(identityString)}
                            </span>
                          </button>
                        </PopoverTrigger>
                        
                        <PopoverContent className="w-60 p-1.5 shadow-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 rounded-none" align="end" sideOffset={8}>
                          <div className="flex items-center gap-2.5 px-3 py-2">
                            <div className="flex h-9 w-9 items-center justify-center rounded-full fill-gradient font-semibold shrink-0 font-mono text-xs">
                              {getInitials(identityString)}
                            </div>
                            <div className="overflow-hidden">
                              <p className="text-xs font-semibold text-[#2246A7] truncate">{identityString}</p>
                              {hubLogin && (
                                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-normal truncate">{hubLogin}</p>
                              )}
                            </div>
                          </div>

                          <div className="h-px bg-neutral-200 dark:bg-neutral-800 my-1 mx-1" />

                          {renderMenuItems()}
                        </PopoverContent>
                      </Popover>
                    </div>

                  </div>
                ) : authPlaceholder ? (
                  /* Skeleton do canto direito: toggle real + círculo no lugar do avatar */
                  <div className="flex items-center gap-3">
                    {onToggleNightMode && (
                      <button
                        type="button"
                        onClick={onToggleNightMode}
                        aria-label={nightMode ? "Desativar modo noturno" : "Ativar modo noturno"}
                        title={nightMode ? "Desativar modo noturno" : "Ativar modo noturno"}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        {nightMode ? <Moon size={17} /> : <Sun size={17} />}
                      </button>
                    )}
                    <div aria-hidden="true" className="h-10 w-10 rounded-full bg-blue-100 dark:bg-blue-900/40 animate-pulse" />
                  </div>
                ) : (
                  /* Sem login: sol/lua + "Entrar" (nosso login) e "ou abrir conta" (cadastro na Superbid) */
                  <div className="flex items-center gap-3">
                    {onToggleNightMode && (
                      <button
                        type="button"
                        onClick={onToggleNightMode}
                        aria-label={nightMode ? "Desativar modo noturno" : "Ativar modo noturno"}
                        title={nightMode ? "Desativar modo noturno" : "Ativar modo noturno"}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        {nightMode ? <Moon size={17} /> : <Sun size={17} />}
                      </button>
                    )}
                    <div className="flex items-center gap-2">
                      <GradientIcon icon={User} size={20} />
                      <div className="flex flex-col items-start leading-tight">
                        <button
                          type="button"
                          onClick={handleSigninClick}
                          className="relative group text-[13px] font-medium text-neutral-900 dark:text-neutral-100 bg-transparent border-none p-0 cursor-pointer focus-visible:outline-none"
                        >
                          Entrar
                          {/* Linha animada no hover e no foco (Tab), mesmo efeito dos links */}
                          <span className="absolute -bottom-0.5 left-0 h-px w-0 bg-neutral-900 dark:bg-neutral-100 group-hover:w-full group-focus-visible:w-full transition-all duration-500 ease-out"></span>
                        </button>
                        <span className="hidden sm:inline text-[11px] text-neutral-500 dark:text-neutral-400">
                          ou{" "}
                          <a
                            href={SUPERBID_SIGNUP_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-neutral-900 dark:text-neutral-100 hover:underline underline-offset-2"
                          >
                            abrir conta
                          </a>
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

        </div>

        {/* Skeleton: linha de carregamento andando para a direita, logo abaixo do header */}
        {authPlaceholder && (
          <div aria-hidden="true" className="absolute inset-x-0 top-full h-0.5 overflow-hidden">
            <style>{`@keyframes panel-header-progress { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }`}</style>
            <div
              className="h-full w-1/3 bg-neutral-900 dark:bg-white"
              style={{ animation: "panel-header-progress 1.2s ease-in-out infinite" }}
            />
          </div>
        )}
      </header>

      {/* =====================================================================
          CELULAR: LOGO NO ALTO (como na Superbid)
          Fixa nos 64px que as páginas já reservam para o topo do desktop; sobe
          para fora da tela ao rolar para baixo e volta ao rolar para cima.
         ===================================================================== */}
      <div
        className={`md:hidden fixed top-0 inset-x-0 width-before-scroll-bar z-50 h-16 flex items-center justify-center bg-white dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 transition-[transform,background-color] duration-300 ${
          isMobileLogoHidden ? "-translate-y-full" : ""
        }`}
      >
        <button
          type="button"
          onClick={() => handleHeaderNavigation()}
          disabled={isNavigating || authPlaceholder}
          className={`flex items-center bg-transparent border-none p-0 [&_img]:h-5 [&_img]:w-auto ${authPlaceholder ? "cursor-default opacity-50" : "cursor-pointer"}`}
          title={authPlaceholder ? undefined : "Voltar ao Início"}
        >
          <WalletLogo size="sm" withTagline centered forceDark={nightMode} />
        </button>
      </div>

      {/* =====================================================================
          CELULAR: BARRA FIXA EMBAIXO
         ===================================================================== */}
      <style>{`@media (max-width: 767.98px) { body { padding-bottom: calc(4rem + env(safe-area-inset-bottom)); } }`}</style>
      <nav
        aria-label="Navegação"
        className="md:hidden fixed bottom-0 inset-x-0 width-before-scroll-bar z-50 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 pb-[env(safe-area-inset-bottom)] transition-colors"
      >
        {authPlaceholder && (
          <div aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 overflow-hidden">
            <style>{`@keyframes panel-header-progress { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }`}</style>
            <div className="h-full w-1/3 bg-neutral-900 dark:bg-white" style={{ animation: "panel-header-progress 1.2s ease-in-out infinite" }} />
          </div>
        )}
        <div className="flex h-16 items-stretch">
          <button
            type="button"
            onClick={() => handleHeaderNavigation()}
            disabled={isNavigating || authPlaceholder}
            className={`${barItemClass} ${authPlaceholder ? "opacity-50 cursor-default" : ""}`}
          >
            <Home className="h-6 w-6" strokeWidth={1.5} />
            Início
          </button>

          {backTo && !authPlaceholder ? (
            <button type="button" onClick={() => handleHeaderNavigation(backTo, "back")} disabled={isNavigating} className={barItemClass}>
              <ArrowLeft className="h-6 w-6" strokeWidth={1.5} />
              Voltar
            </button>
          ) : showNav && links.length > 0 && !authPlaceholder ? (
            <Sheet open={isMobileLinksOpen} onOpenChange={setIsMobileLinksOpen}>
              <SheetTrigger asChild>
                <button type="button" className={barItemClass}>
                  <LayoutGrid className="h-6 w-6" strokeWidth={1.5} />
                  {linksLabel}
                </button>
              </SheetTrigger>
              <SheetContent side="bottom" className="rounded-none p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 z-50">
                <SheetHeader className="text-left pb-3 border-b border-neutral-200 dark:border-neutral-800">
                  <SheetTitle className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{linksLabel}</SheetTitle>
                </SheetHeader>
                <div className="flex flex-col gap-1 pt-3">
                  {links.map((link) => (
                    <a
                      key={link.href}
                      href={`#${link.href}`}
                      onClick={(e) => {
                        setIsMobileLinksOpen(false);
                        handleScroll(e, link.href);
                      }}
                      className={menuItemClass}
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              </SheetContent>
            </Sheet>
          ) : showNav || backTo ? (
            /* Espaço reservado: os itens não mudam de lugar quando os links chegam */
            <div aria-hidden="true" className="flex-1" />
          ) : null}

          {onToggleNightMode && (
            <button
              type="button"
              onClick={onToggleNightMode}
              aria-label={nightMode ? "Desativar modo noturno" : "Ativar modo noturno"}
              className={barItemClass}
            >
              {nightMode ? <Moon className="h-6 w-6" strokeWidth={1.5} /> : <Sun className="h-6 w-6" strokeWidth={1.5} />}
              Tema
            </button>
          )}

          {showAuth &&
            (sessionToken ? (
              <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
                <SheetTrigger asChild>
                  <button type="button" className={barItemClass} title={identityString}>
                    <span className="flex h-6 w-6 items-center justify-center rounded-full fill-gradient text-[10px] font-medium font-mono">
                      {getInitials(identityString)}
                    </span>
                    Conta
                  </button>
                </SheetTrigger>
                <SheetContent side="bottom" className="rounded-none p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 z-50">
                  <SheetHeader className="text-left pb-4 border-b border-neutral-200 dark:border-neutral-800">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full fill-gradient font-semibold shrink-0 font-mono">
                        {getInitials(identityString)}
                      </div>
                      <div className="overflow-hidden">
                        <SheetTitle className="text-sm font-semibold text-[#2246A7] truncate">{identityString}</SheetTitle>
                        {hubLogin && <p className="text-xs text-neutral-500 dark:text-neutral-400 font-normal truncate">{hubLogin}</p>}
                      </div>
                    </div>
                  </SheetHeader>
                  <div className="flex flex-col gap-1 pt-4">{renderMenuItems(() => setIsMobileMenuOpen(false))}</div>
                </SheetContent>
              </Sheet>
            ) : authPlaceholder ? (
              <div aria-hidden="true" className={barItemClass}>
                <span className="h-6 w-6 rounded-full bg-blue-100 dark:bg-blue-900/40 animate-pulse" />
                Conta
              </div>
            ) : (
              <button type="button" onClick={handleSigninClick} className={barItemClass}>
                <GradientIcon icon={User} size={24} />
                Entrar
              </button>
            ))}
        </div>
      </nav>
    </>
  );
}