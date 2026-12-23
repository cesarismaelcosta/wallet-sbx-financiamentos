/**
 * @fileoverview Layout do módulo Screening (acesso, menu e busca manual)
 * @path src/routes/backoffice_.screening.lazy.tsx
 *
 * Módulo separado do backoffice: pré-seleção de lotes da Superbid com perfil de financiamento.
 *
 * [ACESSO] `ScreeningAuthProvider`: mesmo login Google do backoffice; entra quem está ATIVO em
 * `screening_users` e em `backoffice_users` (get_screening_session, versão 2). Sem acesso: vai para /backoffice/screening/login.
 *
 * [MENU] Grupos em sanfona: o primeiro abre aberto, os demais fechados; abrir um fecha os outros.
 * O grupo da tela atual abre ao entrar por link direto.
 *
 * [ATUALIZAR OFERTAS] Primeiro item de Avaliação: abre o painel da busca na Superbid (todas as buscas
 * ativas), `features/screening/SearchPanel.tsx`.
 *
 * [AVATAR] Círculo azul (`fill-gradient`) com 2 letras do nome (primeiro e último), sem foto.
 *
 * [MENU DO CELULAR] A gaveta tem título e descrição escondidos (`sr-only`), lidos só por leitores
 * de tela; sem eles o Radix avisa no console que a gaveta não tem título.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  Building2,
  Car,
  ChevronDown,
  ListChecks,
  LogOut,
  Menu,
  Settings2,
  TrendingDown,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { WalletLogo } from "@/components/brand/WalletLogo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { ThemeToggle } from "@/design-system/sbx-design-system-9f1c03/components/ThemeToggle";
import { ScreeningAuthProvider, useScreeningAuth } from "@/integrations/auth/ScreeningAuthContext";
import { ScreeningSearchNavItem } from "@/features/screening/SearchPanel";
import {
  fetchScreeningConfig,
  nameInitials,
  ROLE_LABELS,
} from "@/features/screening/screening-api";

// =========================================================================
// [1] ROTA
// =========================================================================

/** Provedor do login do Screening só para a árvore /backoffice/screening. */
function ScreeningGuard() {
  return (
    <ScreeningAuthProvider>
      <ScreeningLayout />
    </ScreeningAuthProvider>
  );
}

export const Route = createLazyFileRoute("/backoffice_/screening")({
  component: ScreeningGuard,
});

// =========================================================================
// [2] MENU
// =========================================================================

type NavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean; busca?: string };
type NavGroup = { key: string; label: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    key: "avaliacao",
    label: "Avaliação",
    items: [
      { to: "/backoffice/screening/opportunities", label: "Oportunidades perdidas", icon: TrendingDown },
    ],
  },
  { key: "configuracao", label: "Configuração", items: [{ to: "/backoffice/screening/config", label: "Buscas e filtros", icon: Settings2 }] },
];

/** Grupo da tela atual (ou o primeiro). */
function groupOfPath(pathname: string): string {
  if (pathname === "/backoffice/screening" || pathname === "/backoffice/screening/") return "avaliacao";
  const found = NAV_GROUPS.find((g) => g.items.some((i) => (i.exact ? pathname === i.to : pathname.startsWith(i.to) && i.to !== "/backoffice/screening")));
  return found?.key ?? NAV_GROUPS[0].key;
}

// =========================================================================
// [3] LAYOUT
// =========================================================================

/** Item do menu (link ou o "Atualizar ofertas"). */
const NAV_ITEM_CLASS = "group flex items-center gap-2.5 rounded-none px-3 py-0.5 text-[13px] transition-colors";
const NAV_ITEM_IDLE = "text-muted-foreground font-normal hover:bg-sidebar-accent hover:text-sidebar-foreground";

/** Ícone de cada busca no menu. */
const SEARCH_ICONS: Record<string, LucideIcon> = { carros: Car, caminhoes: Truck, imoveis: Building2 };

function ScreeningLayout() {
  const location = useLocation();
  const { pathname } = location;
  const currentBusca = String((location.search as Record<string, unknown>)?.busca ?? "");
  // Buscas (Carros, Caminhões, Imóveis) viram itens do menu Avaliação
  const [searchItems, setSearchItems] = useState<NavItem[]>([]);
  const navigate = useNavigate();
  const { loading, screeningUser, signOut } = useScreeningAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(() => groupOfPath(pathname));
  const isLoginPath = pathname.startsWith("/backoffice/screening/login");

  // Menu por busca: carrega e recarrega quando uma busca é salva (ativar/inativar em Buscas e filtros)
  useEffect(() => {
    if (!screeningUser) return;
    const loadSearches = () =>
      fetchScreeningConfig()
        .then((config) => setSearchItems(config.searches.filter((s) => s.is_active).map((s) => ({
          to: "/backoffice/screening", label: s.name, icon: SEARCH_ICONS[s.search_key] ?? ListChecks, exact: true, busca: s.search_key,
        }))))
        .catch(() => setSearchItems([]));
    void loadSearches();
    window.addEventListener("screening:searches-changed", loadSearches);
    return () => window.removeEventListener("screening:searches-changed", loadSearches);
  }, [screeningUser]);

  useEffect(() => {
    document.body.classList.add("backoffice-shell");
    return () => document.body.classList.remove("backoffice-shell");
  }, []);

  // Sem acesso: tela de login
  useEffect(() => {
    if (isLoginPath || loading) return;
    if (!screeningUser) navigate({ to: "/backoffice/screening/login" });
  }, [isLoginPath, loading, screeningUser, navigate]);

  if (isLoginPath) return <Outlet />;

  if (loading || !screeningUser) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background font-['Plus_Jakarta_Sans']">
        <div className="mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-foreground" />
        <p className="text-sm font-medium text-muted-foreground">Carregando informações...</p>
      </div>
    );
  }

  const initials = nameInitials(screeningUser.name, screeningUser.email);

  const renderNavItem = (item: NavItem) => {
    const onPath = item.exact ? pathname === item.to || pathname === `${item.to}/` : pathname.startsWith(item.to);
    const active = item.busca ? onPath && currentBusca === item.busca : onPath;
    const Icon = item.icon;
    return (
      <Link
        key={item.to + (item.busca ?? "")}
        to={item.to as never}
        search={(item.busca ? { busca: item.busca } : undefined) as never}
        onClick={() => setMobileMenuOpen(false)}
        className={`${NAV_ITEM_CLASS} ${active ? "bg-sidebar-accent text-sidebar-foreground font-semibold border-r-2 border-brand-accent" : NAV_ITEM_IDLE}`}
      >
        {active ? <GradientIcon icon={Icon} size={14} /> : <Icon className="h-3.5 w-3.5 text-[#a7b5db]" />}
        {item.label}
      </Link>
    );
  };

  const renderGroup = (group: NavGroup, content: ReactNode) => {
    const open = openGroup === group.key;
    return (
      <div key={group.key}>
        <button
          type="button"
          onClick={() => setOpenGroup(open ? null : group.key)}
          aria-expanded={open}
          className="flex w-full items-center justify-between px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground hover:text-sidebar-foreground cursor-pointer"
        >
          {group.label}
          <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && <div className="pb-1">{content}</div>}
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-16 items-center border-b border-sidebar-border px-5">
        <WalletLogo size="sm" withTagline followTheme />
      </div>
      <div className="border-b border-sidebar-border px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-foreground">
        Screening
      </div>

      <nav className="flex-1 space-y-2 overflow-y-auto p-3">
        {NAV_GROUPS.map((group) =>
          renderGroup(
            group,
            group.key === "avaliacao" ? (
              <>
                <ScreeningSearchNavItem className={`${NAV_ITEM_CLASS} ${NAV_ITEM_IDLE}`} onOpen={() => setMobileMenuOpen(false)} />
                {[...searchItems, ...group.items].map(renderNavItem)}
              </>
            ) : (
              group.items.map(renderNavItem)
            ),
          ),
        )}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-3 px-2 py-1.5">
          {/* Avatar: círculo azul com 2 letras (mesmo padrão do site e do backoffice) */}
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full fill-gradient font-mono text-xs font-semibold">
            {initials}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-xs font-medium text-sidebar-foreground">{screeningUser.name || screeningUser.email}</div>
            <div className="truncate text-[11px] text-muted-foreground">{ROLE_LABELS[screeningUser.role]}</div>
          </div>
          <div className="ml-1 flex shrink-0 items-center gap-0.5 border-l border-sidebar-border pl-2">
            <ThemeToggle />
            <button
              onClick={() => void signOut()}
              className="cursor-pointer rounded-none p-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
              title="Encerrar sessão"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <aside className="hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">{sidebarContent}</aside>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="w-64 rounded-none border-r border-sidebar-border p-0">
          {/* Só para leitores de tela ([MENU DO CELULAR] no topo) */}
          <SheetTitle className="sr-only">Menu do Screening</SheetTitle>
          <SheetDescription className="sr-only">Navegação entre as telas do Screening.</SheetDescription>
          {sidebarContent}
        </SheetContent>
      </Sheet>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-sidebar-border bg-sidebar px-4 lg:hidden">
          <WalletLogo size="sm" withTagline followTheme />
          <Button variant="ghost" size="icon" className="rounded-none border border-sidebar-border hover:bg-sidebar-accent" onClick={() => setMobileMenuOpen(true)}>
            <GradientIcon icon={Menu} size={20} />
          </Button>
        </header>
        {/* Espaço da barra de rolagem sempre reservado: a largura não muda quando a lista fica vazia */}
        <main className="min-h-0 flex-1 overflow-y-auto p-4 [scrollbar-gutter:stable] sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
