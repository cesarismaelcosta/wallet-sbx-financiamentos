/**
 * @fileoverview Screening — oportunidades perdidas
 * @path src/routes/backoffice_.screening.opportunities.lazy.tsx
 *
 * Lotes que a busca achou mas ficaram fora dos filtros diretos (situação "excluded"), no período
 * escolhido, contando também os já encerrados:
 * - por motivo (agente não liberado, vendedor bloqueado, ano, subcategoria);
 * - por agente não liberado (lotes e valor somado); admin pode liberar o agente na busca ali mesmo;
 * - por vendedor bloqueado.
 * CSV de cada tabela. Filtros (Busca, Período) no padrão da tela de ofertas (`ScreeningFilterBar`). "Busca na Superbid" (`SearchPanel.tsx`): painel com a última busca e as ações;
 * a tela não recarrega sozinha.
 *
 * Banco: get_screening_lost_opportunities, get_screening_config, save_screening_manager (ver
 * `src/features/screening/screening-api.ts`).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Download, ListFilter, Loader2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useScreeningAuth } from "@/integrations/auth/ScreeningAuthContext";
import {
  downloadCsv,
  EXCLUSION_LABELS,
  fetchLostOpportunities,
  fetchScreeningConfig,
  formatMoney,
  saveScreeningManager,
  todayStamp,
  type LostOpportunities,
  type ScreeningSearch,
} from "@/features/screening/screening-api";
import { ScreeningSearchButton } from "@/features/screening/SearchPanel";
import { SkeletonLines } from "@/features/screening/ScreeningOfferRow";
import { ScreeningFilterBar, type ScreeningFilter } from "@/features/screening/ScreeningFilters";

export const Route = createLazyFileRoute("/backoffice_/screening/opportunities")({
  component: LostOpportunitiesPage,
});

const ALL_SEARCHES = "all";
const PERIODS = [7, 30, 90];

function LostOpportunitiesPage() {
  const { screeningUser } = useScreeningAuth();
  const isAdmin = screeningUser?.role === "admin";
  const [searches, setSearches] = useState<ScreeningSearch[]>([]);
  const [searchId, setSearchId] = useState(ALL_SEARCHES);
  const [days, setDays] = useState(30);
  const [expired, setExpired] = useState(false);
  const [data, setData] = useState<LostOpportunities | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const selectedSearch = searchId === ALL_SEARCHES ? null : searchId;
  const searchName = useMemo(() => Object.fromEntries(searches.map((s) => [s.id, s.name])), [searches]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchLostOpportunities(selectedSearch, days, expired));
      setLoadedAt(Date.now());
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [selectedSearch, days, expired]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    fetchScreeningConfig().then((c) => setSearches(c.searches)).catch((err: Error) => toast.error(err.message));
  }, []);

  /** Libera o agente na busca (admin). O banco recalcula na hora os lotes dele já gravados. */
  const allowManager = async (search: string, managerId: number, managerName: string | null) => {
    const key = `${search}:${managerId}`;
    setBusyKey(key);
    try {
      await saveScreeningManager(search, managerId, managerName, true);
      toast.success(`Agente ${managerName || managerId} liberado. Os lotes dele já gravados foram recalculados.`);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusyKey(null);
    }
  };

  const byReason = data?.by_reason ?? {};
  const filters: ScreeningFilter[] = [
    {
      key: "search",
      icon: ListFilter,
      label: "Busca",
      value: searchId,
      options: [{ value: ALL_SEARCHES, label: "Todas as buscas" }, ...searches.map((s) => ({ value: s.id, label: s.name }))],
      onChange: setSearchId,
    },
    {
      key: "expired",
      icon: CalendarClock,
      label: "Prazo",
      value: expired ? "expired" : "open",
      options: [{ value: "open", label: "Abertos" }, { value: "expired", label: "Vencidos" }],
      onChange: (value) => setExpired(value === "expired"),
    },
    {
      key: "days",
      icon: CalendarClock,
      label: "Período",
      value: String(days),
      options: PERIODS.map((p) => ({ value: String(p), label: `Últimos ${p} dias` })),
      onChange: (value) => setDays(Number(value)),
    },
  ];
  const headerClass = "border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Oportunidades perdidas</h1>
          <p className="text-sm text-muted-foreground">Lotes que a busca achou e ficaram fora dos filtros.</p>
        </div>
        <ScreeningSearchButton loadedAt={loadedAt} onReload={() => void load()} />
      </div>

      {/* Filtros (padrão da tela de ofertas) */}
      <ScreeningFilterBar filters={filters} />

      {loading && !data ? (
        <div className="space-y-4 rounded-none border border-border bg-card p-6"><SkeletonLines lines={8} /></div>
      ) : (
        <>
          {/* Por motivo */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Object.entries(EXCLUSION_LABELS).map(([key, label]) => (
              <div key={key} className="rounded-none border border-border bg-card p-4 shadow-xs">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
                <div className="mt-1 text-2xl font-bold text-foreground">{byReason[key] ?? 0}</div>
                <div className="text-[11px] text-muted-foreground">lotes</div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">Um lote pode ter mais de um motivo.</p>

          {/* Por agente */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Agentes não liberados</h2>
              <Button
                variant="outline"
                size="sm"
                className="rounded-none text-xs"
                disabled={!data?.by_manager.length}
                onClick={() => downloadCsv(`screening_agentes-nao-liberados_${todayStamp()}.csv`,
                  ["Busca", "Código do agente", "Agente", "Lotes", "Valor somado", "Liberado hoje"],
                  (data?.by_manager ?? []).map((m) => [searchName[m.search_id] ?? "", m.manager_id ?? "", m.manager_name ?? "", m.offers, m.total_value ?? "", m.is_allowed ? "Sim" : "Não"]))}
              >
                <Download className="mr-2 h-4 w-4" /> Exportar CSV
              </Button>
            </div>
            <div className="overflow-x-auto rounded-none border border-border bg-card shadow-xs">
              <table className="w-full text-xs">
                <thead>
                  <tr className={headerClass}>
                    <th className="px-3 py-2.5">Busca</th>
                    <th className="px-3 py-2.5">Agente</th>
                    <th className="px-3 py-2.5">Código</th>
                    <th className="px-3 py-2.5 text-right">Lotes</th>
                    <th className="px-3 py-2.5 text-right">Valor somado</th>
                    <th className="w-40 px-3 py-2.5 text-right">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {!data?.by_manager.length ? (
                    <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">Nenhum lote fora por agente no período.</td></tr>
                  ) : data.by_manager.map((m) => {
                    const key = `${m.search_id}:${m.manager_id}`;
                    return (
                      <tr key={key} className="border-b border-border hover:bg-muted">
                        <td className="px-3 py-2.5 text-muted-foreground">{searchName[m.search_id] ?? "—"}</td>
                        <td className="px-3 py-2.5 font-medium text-foreground">{m.manager_name || "Sem agente"}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{m.manager_id ?? "—"}</td>
                        <td className="px-3 py-2.5 text-right">{m.offers}</td>
                        <td className="px-3 py-2.5 text-right">{formatMoney(m.total_value)}</td>
                        <td className="px-3 py-2.5 text-right">
                          {m.is_allowed ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-success"><CheckCircle2 className="h-3.5 w-3.5" /> Liberado</span>
                          ) : isAdmin && m.manager_id ? (
                            <Button variant="ghost" size="sm" className="h-7 rounded-none px-2 text-xs" disabled={busyKey === key}
                              onClick={() => void allowManager(m.search_id, m.manager_id as number, m.manager_name)}>
                              {busyKey === key ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <UserCheck className="mr-1 h-4 w-4" />} Liberar agente
                            </Button>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Não liberado</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Por vendedor */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Vendedores bloqueados</h2>
              <Button
                variant="outline"
                size="sm"
                className="rounded-none text-xs"
                disabled={!data?.by_seller.length}
                onClick={() => downloadCsv(`screening_vendedores-bloqueados_${todayStamp()}.csv`,
                  ["Busca", "Código do vendedor", "Vendedor", "Lotes", "Valor somado"],
                  (data?.by_seller ?? []).map((s) => [searchName[s.search_id] ?? "", s.seller_id ?? "", s.seller_name ?? "", s.offers, s.total_value ?? ""]))}
              >
                <Download className="mr-2 h-4 w-4" /> Exportar CSV
              </Button>
            </div>
            <div className="overflow-x-auto rounded-none border border-border bg-card shadow-xs">
              <table className="w-full text-xs">
                <thead>
                  <tr className={headerClass}>
                    <th className="px-3 py-2.5">Busca</th>
                    <th className="px-3 py-2.5">Vendedor</th>
                    <th className="px-3 py-2.5">Código</th>
                    <th className="px-3 py-2.5 text-right">Lotes</th>
                    <th className="px-3 py-2.5 text-right">Valor somado</th>
                  </tr>
                </thead>
                <tbody>
                  {!data?.by_seller.length ? (
                    <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">Nenhum lote de vendedor bloqueado no período.</td></tr>
                  ) : data.by_seller.map((s) => (
                    <tr key={`${s.search_id}:${s.seller_id}`} className="border-b border-border hover:bg-muted">
                      <td className="px-3 py-2.5 text-muted-foreground">{searchName[s.search_id] ?? "—"}</td>
                      <td className="px-3 py-2.5 font-medium text-foreground">{s.seller_name || "—"}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{s.seller_id ?? "—"}</td>
                      <td className="px-3 py-2.5 text-right">{s.offers}</td>
                      <td className="px-3 py-2.5 text-right">{formatMoney(s.total_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
