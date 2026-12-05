/**
 * @fileoverview Layout do módulo Screening (acesso, menu e busca manual)
 * @path src/routes/screening.lazy.tsx
 *
 * Módulo separado do backoffice: pré-seleção de lotes da Superbid com perfil de financiamento.
 *
 * [ACESSO] `ScreeningAuthProvider`: mesmo login Google do backoffice; entra quem está ATIVO em
 * `screening_users` (get_screening_session). Sem acesso: vai para /screening/login.
 *
 * [MENU] Grupos em sanfona: o primeiro abre aberto, os demais fechados; abrir um fecha os outros.
 * O grupo da tela atual abre ao entrar por link direto.
 *
 * [BUSCA NA SUPERBID] Grupo do menu com a última execução e o botão "Atualizar agora" (só admin e
 * manager): chama a Edge Function `screening-run`, que roda em segundo plano. Enquanto houver
 * execução rodando, a situação é consultada a cada 5 s; ao terminar, as telas recebem o evento
 * `screening:run-finished` e recarregam.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ListChecks,
  Loader2,
  LogOut,
  Menu,
  RefreshCw,
  Settings2,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { WalletLogo } from "@/components/brand/WalletLogo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { ThemeToggle } from "@/design-system/sbx-design-system-9f1c03/components/ThemeToggle";
import { ScreeningAuthProvider, useScreeningAuth } from "@/integrations/auth/ScreeningAuthContext";
import {
  fetchScreeningRuns,
  formatDateTime,
  ROLE_LABELS,
  SCREENING_RUN_FINISHED,
  ScreeningError,
  startManualScreeningRun,
  type ScreeningRun,
} from "@/features/screening/screening-api";

// =========================================================================
// [1] ROTA
// =========================================================================

/** Provedor do login do Screening só para a árvore /screening. */
function ScreeningGuard() {
  return (
    <ScreeningAuthProvider>
      <ScreeningLayout />
    </ScreeningAuthProvider>
  );
}

export const Route = createLazyFileRoute("/screening")({
  component: ScreeningGuard,
});

// =========================================================================
// [2] MENU
// =========================================================================

type NavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean };
type NavGroup = { key: string; label: string; items?: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    key: "avaliacao",
    label: "Avaliação",
    items: [
      { to: "/screening", label: "Lotes", icon: ListChecks, exact: true },
      { to: "/screening/opportunities", label: "Oportunidades perdidas", icon: TrendingDown },
    ],
  },
  { key: "configuracao", label: "Configuração", items: [{ to: "/screening/config", label: "Buscas e filtros", icon: Settings2 }] },
  { key: "busca", label: "Busca na Superbid" },
];

/** Grupo da tela atual (ou o primeiro). */
function groupOfPath(pathname: string): string {
  const found = NAV_GROUPS.find((g) => g.items?.some((i) => (i.exact ? pathname === i.to : pathname.startsWith(i.to) && i.to !== "/screening")));
  return found?.key ?? NAV_GROUPS[0].key;
}

// =========================================================================
// [3] LAYOUT
// =========================================================================

function ScreeningLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { loading, screeningUser, signOut } = useScreeningAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(() => groupOfPath(pathname));
  const isLoginPath = pathname.startsWith("/screening/login");

  useEffect(() => {
    document.body.classList.add("backoffice-shell");
    return () => document.body.classList.remove("backoffice-shell");
  }, []);

  // Sem acesso: tela de login
  useEffect(() => {
    if (isLoginPath || loading) return;
    if (!screeningUser) navigate({ to: "/screening/login" });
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

  const canRun = screeningUser.role === "admin" || screeningUser.role === "manager";
  const nameParts = (screeningUser.name || screeningUser.email).trim().split(" ").filter(Boolean);
  const initials = nameParts.length > 1
    ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`.toUpperCase()
    : (nameParts[0]?.[0] || "?").toUpperCase();

  const renderNavItem = (item: NavItem) => {
    const active = item.exact ? pathname === item.to || pathname === `${item.to}/` : pathname.startsWith(item.to);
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
          renderGroup(group, group.items ? group.items.map(renderNavItem) : <RunPanel canRun={canRun} />),
        )}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-3 px-2 py-1.5">
          {screeningUser.avatar ? (
            <img src={screeningUser.avatar} alt={screeningUser.name || "Usuário"} className="h-8 w-8 shrink-0 rounded-full border border-sidebar-border object-cover" />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sidebar-border bg-sidebar-accent text-xs font-medium text-sidebar-foreground">
              {initials}
            </div>
          )}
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
        <SheetContent side="left" className="w-64 rounded-none border-r border-sidebar-border p-0">{sidebarContent}</SheetContent>
      </Sheet>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-sidebar-border bg-sidebar px-4 lg:hidden">
          <WalletLogo size="sm" withTagline followTheme />
          <Button variant="ghost" size="icon" className="rounded-none border border-sidebar-border hover:bg-sidebar-accent" onClick={() => setMobileMenuOpen(true)}>
            <GradientIcon icon={Menu} size={20} />
          </Button>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

// =========================================================================
// [4] BUSCA NA SUPERBID (última execução + "Atualizar agora")
// =========================================================================

const RUN_STATUS: Record<ScreeningRun["status"], string> = { running: "Em andamento", success: "Concluída", failed: "Com falha" };

function RunPanel({ canRun }: { canRun: boolean }) {
  const [run, setRun] = useState<ScreeningRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [last] = await fetchScreeningRuns(1);
      setRun((previous) => {
        // Terminou desde a última consulta: avisa as telas
        if (previous?.status === "running" && last && last.id === previous.id && last.status !== "running") {
          window.dispatchEvent(new Event(SCREENING_RUN_FINISHED));
        }
        return last ?? null;
      });
    } catch (err) {
      console.error("[screening] Falha ao ler execuções:", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Em andamento: consulta a cada 5 s
  useEffect(() => {
    if (run?.status !== "running") return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [run?.status, load]);

  const handleRun = async () => {
    setStarting(true);
    try {
      await startManualScreeningRun(null);
      toast.success("Busca iniciada. A lista atualiza quando terminar.");
      await load();
    } catch (err) {
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível iniciar a busca.");
      await load();
    } finally {
      setStarting(false);
    }
  };

  const counts = run?.counts ?? {};
  const running = run?.status === "running";

  return (
    <div className="space-y-2 px-3 pt-1 text-[11px] text-muted-foreground">
      {loading ? (
        <div className="flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando…</div>
      ) : !run ? (
        <div>Nenhuma execução ainda.</div>
      ) : (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-sidebar-foreground">
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : run.status === "success" ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <AlertCircle className="h-3.5 w-3.5 text-destructive" />}
            {RUN_STATUS[run.status]}
          </div>
          <div>{run.trigger_type === "manual" ? "Manual" : "Agendada"} · {formatDateTime(run.started_at)}</div>
          {!running && (
            <div>
              {counts.found ?? 0} lotes · {counts.preselected ?? 0} novos pré-selecionados · {counts.excluded ?? 0} fora dos filtros · {counts.enabled ?? 0} habilitados
            </div>
          )}
          {run.status === "failed" && run.error_message && <div className="text-destructive">{run.error_message}</div>}
        </div>
      )}
      {canRun && (
        <Button
          size="sm"
          className="cta-gradient h-8 w-full rounded-none border-0 text-xs text-white"
          onClick={handleRun}
          disabled={starting || running}
        >
          <RefreshCw className={`mr-2 h-3.5 w-3.5 ${starting || running ? "animate-spin" : ""}`} />
          {running ? "Buscando…" : "Atualizar agora"}
        </Button>
      )}
    </div>
  );
}
