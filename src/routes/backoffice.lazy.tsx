/**
 * @fileoverview Layout Raiz do Backoffice (Orquestração, Navegação e Auth Guard)
 * @path src/routes/backoffice.lazy.tsx
 * @description Layout principal de controle de acesso, estruturação visual e 
 * roteamento aninhado para o painel administrativo do ecossistema sbX.
 * 
 * ============================================================================
 * [DIRETRIZES DE ARQUITETURA E SEGURANÇA]:
 * 1. Auth Guard Integrado: Intercepta o ciclo de vida para validar tokens e 
 *    permissões administrativas estritas antes de renderizar sub-rotas (`Outlet`).
 * 2. Blindagem contra Loops: Previne redirecionamentos cíclicos caso a rota 
 *    ativa seja a página de autenticação (`/backoffice/login`).
 * 3. Scope Isolation: O `AuthProvider` agora está injetado DIRETAMENTE no topo 
 *    desta rota, não poluindo mais o `__root.tsx`.
 * 4. Sandbox (/backoffice/sandbox e /backoffice/sandbox/help): só admin. Passa pelas
 *    mesmas checagens de login do backoffice; quem não é admin volta para /backoffice.
 *    Seção própria "Sandbox" no menu (Abrir e Ajuda, em nova aba) e exibido sem o menu lateral.
 * 5. Lateral: faixa "BACKOFFICE" abaixo do logo (mesmo padrão da faixa "SCREENING" do módulo
 *    /backoffice/screening). Avatar: círculo azul (`fill-gradient`) com 2 letras do nome (primeiro e último),
 *    sem foto — mesmo padrão do site e do Screening.
 * 6. Menu do celular (gaveta): título e descrição escondidos (`sr-only`), lidos só por leitores
 *    de tela; sem eles o Radix avisa no console que a gaveta não tem título.
 * 7. Geolocalização das visitas ao site (antes tela Origem): saiu do menu Segurança e virou o relatório Geolocalização, em
 *    Relatórios (src/features/reports/GeolocationReport.tsx). [01/01/2027]
 * 8. Menu Rate limit (/backoffice/rate-limit), no grupo Segurança (só admin): chamadas barradas
 *    por limite nas Edge Functions. [23/12/2026]
 * 9. Menu Cache de IPs (/backoffice/ip-cache), no grupo Segurança (só admin): IPs guardados no cache
 *    da localização, a validade em horas (só mostrada) e o botão de limpar. [01/01/2027]
 * 10. Menu Parâmetros (/backoffice/settings), no grupo Configuração (só admin): os parâmetros do app que não são de rota
 *    (`app_settings`), um lugar só para mudar. [01/01/2027]
 *    Tela nova no backoffice: incluir a rota na lista da RPC log_access_event; fora dela, a
 *    Auditoria grava "/backoffice/unknown_route".
 * ============================================================================
 *
 * [BANCO] RPCs que a tela chama (assinatura e retorno; SQL completo neste cabeçalho, igual ao
 * do baseline, supabase/migrations/20261217210000_baseline.sql):
 *   get_screening_session() -> jsonb { email, name, role } ou { error }
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_session (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_session()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_email text := auth.jwt() ->> 'email';
 *   v_user public.screening_users%rowtype;
 * begin
 *   if v_email is null then
 *     return jsonb_build_object('error', 'token_ausente_ou_invalido');
 *   end if;
 *   if not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
 *      or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
 *     return jsonb_build_object('error', 'login_google_obrigatorio');
 *   end if;
 *   select * into v_user from public.screening_users where lower(email) = lower(v_email);
 *   if not found then
 *     return jsonb_build_object('error', 'user_does_not_exist');
 *   elsif not v_user.is_active then
 *     return jsonb_build_object('error', 'user_inactive');
 *   elsif not public.has_active_backoffice_user(v_email) then
 *     return jsonb_build_object('error', 'backoffice_user_required');
 *   end if;
 *   return jsonb_build_object('email', lower(v_user.email), 'name', v_user.name, 'role', v_user.role);
 * end;
 * $function$;
 * revoke execute on function public.get_screening_session() from public, anon, service_role;
 * grant execute on function public.get_screening_session() to authenticated;
 * comment on function public.get_screening_session() is 'Screening: sessão do módulo /backoffice/screening. Exige login do backoffice, ativo em screening_users e ativo em backoffice_users.';
 *
 * Histórico:
 * - 01/01/2027: Parâmetros no grupo Configuração do menu, na ordem alfabética (entre Domínios e Produtos).
 * - 01/01/2027: Origem sai do grupo Segurança do menu: virou o relatório Geolocalização, em Relatórios.
 * - 01/01/2027: Cache de IPs no grupo Segurança do menu, na ordem alfabética (entre Auditoria e Origem).
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 30/12/2026: Alertas passa do grupo Configuração para o Segurança, em primeiro; menos espaço entre os grupos (v211).
 * - 30/12/2026: Profissões no grupo Configuração do menu (v209).
 * - 25/12/2026: `as any` trocado por `as never`; comentário nos grupos Segurança e Configuração do menu (v120). Nada muda na tela.
 * - 25/12/2026: comentários nas funções que não tinham e volta dos comentários antigos que tinham saído (v107). Nada muda na tela.
 * - 25/12/2026: assinatura da RPC get_screening_session (atalho do Screening no rodapé) no cabeçalho.
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createLazyFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  BriefcaseBusiness,
  FileBarChart2,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Search,
  ShieldCheck,
  Users,
  Globe,
  Layers,
  TriangleAlert,
  Menu,
  FlaskConical,
  LifeBuoy,
  ChevronDown,
  ScanSearch,
  UserCog,
  MailCheck,
  Gauge,
  MapPinned,
  SlidersHorizontal,
  Landmark,
  ClipboardCheck,
  Tags,
  Package,
  type LucideIcon,
} from "lucide-react";
import { WalletLogo } from "@/components/brand/WalletLogo";
import { Button } from "@/components/ui/button";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { ThemeToggle } from "@/design-system/sbx-design-system-9f1c03/components/ThemeToggle";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { AuthProvider, useAuth } from "@/integrations/auth/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { logLoginHistoryEvent } from "@/lib/login-history";

/**
 * ============================================================================
 * [COMPONENTE GUARDIÃO: Auth Provider Wrapper]
 * ============================================================================
 * Este Wrapper injeta o contexto de Auth EXCLUSIVAMENTE para a árvore do Backoffice.
 * Impede que a Wallet de clientes carregue essa lógica.
 */
function BackofficeGuard() {
  return (
    <AuthProvider>
      <BackofficeLayout />
    </AuthProvider>
  );
}

/**
 * [REGISTRO DA ROTA TANSTACK ROUTER]
 */
export const Route = createLazyFileRoute("/backoffice")({
  component: BackofficeGuard,
});

/**
 * ============================================================================
 * [MAPEAMENTO DE NAVEGAÇÃO DO BACKOFFICE]
 * ============================================================================
 */
const OPERACAO_NAV = [
  { to: "/backoffice", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/backoffice/simulations", label: "Simulações", icon: ListChecks },
  { to: "/backoffice/consults", label: "Consultas", icon: Search },
  { to: "/backoffice/reports", label: "Relatórios", icon: FileBarChart2 },
];

/** Grupo Segurança do menu: só admin, em ordem alfabética. */
const SEGURANCA_NAV = [
  { to: "/backoffice/alerts", label: "Alertas", icon: TriangleAlert },
  { to: "/backoffice/audit", label: "Auditoria", icon: ShieldCheck },
  { to: "/backoffice/ip-cache", label: "Cache de IPs", icon: MapPinned },
  { to: "/backoffice/rate-limit", label: "Rate limit", icon: Gauge },
  { to: "/backoffice/users", label: "Usuários", icon: Users },
];

/** Screening (pré-seleção de lotes): usuários do módulo, só admin do backoffice. */
// Screening: Abrir (link à parte, nova aba) · Alertas (destinatários do e-mail diário) · Usuários
const SCREENING_NAV = [
  { to: "/backoffice/screening-alerts", label: "Alertas", icon: MailCheck },
  { to: "/backoffice/screening-users", label: "Usuários", icon: UserCog },
];

/** Grupo Configuração do menu: só admin. */
const CONFIG_NAV = [
  { to: "/backoffice/financial-institutions", label: "Bancos", icon: Landmark },
  { to: "/backoffice/categories", label: "Categorias", icon: Tags },
  { to: "/backoffice/domains", label: "Domínios", icon: Globe },
  { to: "/backoffice/settings", label: "Parâmetros", icon: SlidersHorizontal },
  { to: "/backoffice/products", label: "Produtos", icon: Package },
  { to: "/backoffice/professions", label: "Profissões", icon: BriefcaseBusiness },
  { to: "/backoffice/results", label: "Resultados", icon: ClipboardCheck },
  { to: "/backoffice/routes", label: "Rotas", icon: Layers },
];

/**
 * ============================================================================
 * [COMPONENTE PRINCIPAL: BackofficeLayout]
 * ============================================================================
 */
function BackofficeLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { authLoading, authorizationLoading, backofficeUser, isBackofficeAllowed, signOut, session } = useAuth();
  
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const lastLoggedPageViewRef = useRef<string | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    document.body.classList.add("backoffice-shell");
    return () => {
      document.body.classList.remove("backoffice-shell");
    };
  }, []);

  useEffect(() => {
    if (pathname.includes("/backoffice/login")) return;
    if (authLoading || authorizationLoading) return;

    if (!backofficeUser || !isBackofficeAllowed) {
      if (session?.access_token && backofficeUser) {
        void logLoginHistoryEvent(
          {
            email: backofficeUser?.email ?? "",
            event: "blocked",
            success: false,
            failureReason: "route_access_denied",
          },
          session.access_token,
        ).catch((err) => console.error("blocked route logging failed:", err));
      }
      navigate({ to: "/backoffice/login" });
    }
  }, [authLoading, authorizationLoading, backofficeUser, isBackofficeAllowed, navigate, session?.access_token, pathname]);

  useEffect(() => {
    if (backofficeUser && isBackofficeAllowed) {
      sessionStorage.setItem("sb_backoffice_initialized", "true");
    }
  }, [backofficeUser, isBackofficeAllowed]);

  // Sandbox: só admin. Usuário de backoffice que não é admin volta para o início.
  const isSandboxPath = pathname.startsWith("/backoffice/sandbox");
  useEffect(() => {
    if (!isSandboxPath || authLoading || authorizationLoading) return;
    if (backofficeUser && isBackofficeAllowed && backofficeUser.role?.toLowerCase() !== "admin") {
      navigate({ to: "/backoffice" });
    }
  }, [isSandboxPath, authLoading, authorizationLoading, backofficeUser, isBackofficeAllowed, navigate]);

  // =========================================================================
  // 🧭 AUDITORIA DE NAVEGAÇÃO: registra um evento "page_view" a cada troca de
  // rota dentro do backoffice (além dos eventos de login/refresh/logout que o
  // AuthContext já cobre). A RPC `log_access_event` já aceitava "page_view"
  // na allowlist — só faltava o frontend chamar com esse tipo de evento.
  // =========================================================================
  useEffect(() => {
    if (pathname.includes("/backoffice/login")) return;
    if (!backofficeUser || !isBackofficeAllowed) return;
    if (!session?.access_token) return;
    if (lastLoggedPageViewRef.current === pathname) return;

    lastLoggedPageViewRef.current = pathname;

    void logLoginHistoryEvent(
      {
        email: backofficeUser?.email ?? "",
        event: "page_view",
        success: true,
      },
      session.access_token,
    ).catch((err) => console.error("page_view logging failed:", err));
  }, [pathname, backofficeUser, isBackofficeAllowed, session?.access_token]);

  const isAdmin = backofficeUser?.role?.toLowerCase() === "admin";

  // Menu em sanfona (mesmo padrão do Screening): abre o grupo da tela atual; Operação por padrão
  const [openGroup, setOpenGroup] = useState<string | null>(() => {
    const path = typeof window !== "undefined" ? window.location.pathname : "";
    if (SEGURANCA_NAV.some((i) => path.startsWith(i.to))) return "seguranca";
    if (SCREENING_NAV.some((i) => path.startsWith(i.to))) return "screening";
    if (CONFIG_NAV.some((i) => path.startsWith(i.to))) return "configuracao";
    return "operacao";
  });

  // Atalho para o Screening no rodapé: só para quem tem acesso (get_screening_session devolve o perfil)
  const [hasScreening, setHasScreening] = useState(false);
  useEffect(() => {
    if (!backofficeUser) return;
    supabase.rpc("get_screening_session").then(({ data }) => {
      setHasScreening(!!(data as { role?: string } | null)?.role);
    });
  }, [backofficeUser]);
  const hasInitialized = typeof window !== "undefined" && sessionStorage.getItem("sb_backoffice_initialized") === "true";

  // Rodinha só na primeira validação (ainda sem usuário). Nas revalidações (ex.: volta à aba),
  // a tela atual continua montada — sem recarregar dados (no Sandbox, as ofertas da Superbid).
  // Revalidação que falhar continua indo para /backoffice/login (efeito acima).
  const isFirstValidation = (authLoading || authorizationLoading) && !backofficeUser;
  if (!isMounted || isFirstValidation || (!hasInitialized && !backofficeUser && !pathname.includes("/backoffice/login"))) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background font-['Plus_Jakarta_Sans']">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-foreground mb-4"></div>
        <p className="text-muted-foreground font-medium text-sm">
          Carregando informações...
        </p>
      </div> 
    );
  }

  if (pathname.includes("/backoffice/login")) {
    return <Outlet />;
  }

  if (!authLoading && !authorizationLoading && (!backofficeUser || !isBackofficeAllowed)) {
    return null; 
  }

  // Sandbox em tela cheia (sem menu lateral), só depois das checagens de login e de admin
  if (isSandboxPath) {
    return isAdmin ? <Outlet /> : null;
  }

  const nameParts = (backofficeUser?.name || backofficeUser?.email || "??").trim().split(/\s+/).filter(Boolean);
  const initials = nameParts.length > 1
    ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`.toUpperCase()
    : (nameParts[0] || "?").slice(0, 2).toUpperCase();

  /**
   * Helper de renderização de links da barra lateral: ícone e nome, com destaque na página atual.
   * O clique também fecha o menu do celular.
   */
  const renderNavItem = (item: { to: string; label: string; icon: LucideIcon }) => {
    const active = pathname === item.to;
    const Icon = item.icon;
    return (
      <Link
        key={item.to}
        to={item.to as never}
        onClick={() => setMobileMenuOpen(false)}
        className={`group flex items-center gap-2.5 rounded-none px-3 py-0.5 text-[13px] transition-colors ${
          active 
            ? "bg-sidebar-accent text-sidebar-foreground font-semibold border-r-2 border-brand-accent" 
            : "text-muted-foreground font-normal hover:bg-sidebar-accent hover:text-sidebar-foreground"
        }`}
      >
        {active ? (
          <GradientIcon icon={Icon} size={14} />
        ) : (
          <Icon className="h-3.5 w-3.5 text-[#a7b5db]" />
        )}
        {item.label}
      </Link>
    );
  };

  /**
   * Template unificado do conteúdo da barra lateral (Sidebar / Drawer Mobile).
   * Só um grupo do menu fica aberto por vez.
   */
  const sidebarContent = (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-16 items-center border-b border-sidebar-border px-5">
        <WalletLogo size="sm" withTagline followTheme />
      </div>
      <div className="border-b border-sidebar-border px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-foreground">
        Backoffice
      </div>

      <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
        <div>
          <button
            type="button"
            onClick={() => setOpenGroup(openGroup === "operacao" ? null : "operacao")}
            aria-expanded={openGroup === "operacao"}
            className="flex w-full cursor-pointer items-center justify-between px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground hover:text-sidebar-foreground"
          >
            Operação
            <ChevronDown className={`h-3 w-3 transition-transform ${openGroup === "operacao" ? "rotate-180" : ""}`} />
          </button>
          {openGroup === "operacao" && OPERACAO_NAV.map(renderNavItem)}
        </div>

        {/* Sandbox (só admin, mesma regra da rota): Abrir e Ajuda em nova aba; a sessão da Superbid
            de teste fica só naquela aba. A Ajuda é também o manual de configuração (abas Segredos e Ambiente novo). */}
        {isAdmin && (
          <div>
            <button
              type="button"
              onClick={() => setOpenGroup(openGroup === "sandbox" ? null : "sandbox")}
              aria-expanded={openGroup === "sandbox"}
              className="flex w-full cursor-pointer items-center justify-between px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground hover:text-sidebar-foreground"
            >
              Sandbox
              <ChevronDown className={`h-3 w-3 transition-transform ${openGroup === "sandbox" ? "rotate-180" : ""}`} />
            </button>
            {openGroup === "sandbox" && (
              <>
                <a
                  href="/backoffice/sandbox"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMobileMenuOpen(false)}
                  className="group flex items-center gap-2.5 rounded-none px-3 py-0.5 text-[13px] transition-colors text-muted-foreground font-normal hover:bg-sidebar-accent hover:text-sidebar-foreground"
                >
                  <FlaskConical className="h-3.5 w-3.5 text-[#a7b5db]" />
                  Abrir
                </a>
                <a
                  href="/backoffice/sandbox/help"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMobileMenuOpen(false)}
                  className="group flex items-center gap-2.5 rounded-none px-3 py-0.5 text-[13px] transition-colors text-muted-foreground font-normal hover:bg-sidebar-accent hover:text-sidebar-foreground"
                >
                  <LifeBuoy className="h-3.5 w-3.5 text-[#a7b5db]" />
                  Ajuda
                </a>
              </>
            )}
          </div>
        )}

        {isAdmin && (
          <div>
            <button
              type="button"
              onClick={() => setOpenGroup(openGroup === "screening" ? null : "screening")}
              aria-expanded={openGroup === "screening"}
              className="flex w-full cursor-pointer items-center justify-between px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground hover:text-sidebar-foreground"
            >
              Screening
              <ChevronDown className={`h-3 w-3 transition-transform ${openGroup === "screening" ? "rotate-180" : ""}`} />
            </button>
            {/* Abrir: o módulo Screening em nova aba (só para quem tem acesso a ele) */}
            {openGroup === "screening" && hasScreening && (
              <a
                href="/backoffice/screening"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMobileMenuOpen(false)}
                className="group flex items-center gap-2.5 rounded-none px-3 py-0.5 text-[13px] transition-colors text-muted-foreground font-normal hover:bg-sidebar-accent hover:text-sidebar-foreground"
              >
                <ScanSearch className="h-3.5 w-3.5 text-[#a7b5db]" />
                Abrir
              </a>
            )}
            {openGroup === "screening" && SCREENING_NAV.map(renderNavItem)}
          </div>
        )}

        {isAdmin && (
          <div>
            <button
              type="button"
              onClick={() => setOpenGroup(openGroup === "seguranca" ? null : "seguranca")}
              aria-expanded={openGroup === "seguranca"}
              className="flex w-full cursor-pointer items-center justify-between px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground hover:text-sidebar-foreground"
            >
              Segurança
              <ChevronDown className={`h-3 w-3 transition-transform ${openGroup === "seguranca" ? "rotate-180" : ""}`} />
            </button>
            {openGroup === "seguranca" && SEGURANCA_NAV.map(renderNavItem)}
          </div>
        )}

        {isAdmin && (
          <div>
            <button
              type="button"
              onClick={() => setOpenGroup(openGroup === "configuracao" ? null : "configuracao")}
              aria-expanded={openGroup === "configuracao"}
              className="flex w-full cursor-pointer items-center justify-between px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground hover:text-sidebar-foreground"
            >
              Configuração
              <ChevronDown className={`h-3 w-3 transition-transform ${openGroup === "configuracao" ? "rotate-180" : ""}`} />
            </button>
            {openGroup === "configuracao" && CONFIG_NAV.map(renderNavItem)}
          </div>
        )}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        {backofficeUser ? (
          <div className="flex items-center gap-3 px-2 py-1.5">
            {/* Avatar: círculo azul com 2 letras (mesmo padrão do site e do Screening) */}
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full fill-gradient font-mono text-xs font-semibold">
              {initials || "?"}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-xs font-medium text-sidebar-foreground">{backofficeUser?.name}</div>
              <div className="truncate text-[11px] text-muted-foreground">{backofficeUser?.email}</div>
            </div>
            <div className="flex items-center gap-0.5 border-l border-sidebar-border pl-2 ml-1 shrink-0">
              <ThemeToggle />
              <button
                onClick={() => signOut()}
                className="rounded-none p-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground cursor-pointer"
                title="Encerrar sessão"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {/* Sidebar Desktop */}
      <aside className="hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        {sidebarContent}
      </aside>

      {/* Sidebar Mobile (Gaveta Radix Sheet) */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="p-0 w-64 rounded-none border-r border-sidebar-border">
          {/* Só para leitores de tela (item 6 do topo) */}
          <SheetTitle className="sr-only">Menu do backoffice</SheetTitle>
          <SheetDescription className="sr-only">Navegação entre as telas do backoffice.</SheetDescription>
          {sidebarContent}
        </SheetContent>
      </Sheet>

      {/* Área Principal de Conteúdo */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Cabeçalho Mobile */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-sidebar-border bg-sidebar px-4 lg:hidden">
          <WalletLogo size="sm" withTagline followTheme />
          <Button
            variant="ghost"
            size="icon"
            className="rounded-none border border-sidebar-border hover:bg-sidebar-accent"
            onClick={() => setMobileMenuOpen(true)}
          >
            <GradientIcon icon={Menu} size={20} />
          </Button>
        </header>

        {/* Viewport dinâmico para sub-rotas */}
        <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}