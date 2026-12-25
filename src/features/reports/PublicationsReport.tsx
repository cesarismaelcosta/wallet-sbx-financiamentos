/**
 * @fileoverview Relatório Publicações (Backoffice › Relatórios)
 * @path src/features/reports/PublicationsReport.tsx
 *
 * Aberto pelo cartão "Publicações" de /backoffice/reports.
 *  1. No ar: ofertas ou eventos com financiamento habilitado pelo Screening, contados em cada dia, semana ou mês
 *     em que estiveram no ar. Situação: OK = tag de financiamento e "Aceita financiamento" = Sim
 *     (o botão aparece na Superbid); Erro = falta um dos dois; Total = os dois grupos. Vale a última leitura do Screening.
 *  2. Com simulação: ofertas ou eventos com pelo menos uma simulação, publicados pelo Screening ou não.
 *  3. Mais simuladas: lista do mesmo período do gráfico, com a quantidade de linhas à escolha.
 * Dia = o mês de referência; Semana = 30 semanas (segunda a domingo) até a última dele,
 * ou até a atual; Mês = 24 meses até ele. Semana e Mês começam
 * na primeira barra com número.
 * Categoria: uma ou mais, com as três marcadas ao abrir; clique marca ou desmarca, e sempre fica pelo menos uma.
 * Barras empilhadas: um tom de azul por categoria marcada e o total em cima. Evento em mais de uma categoria
 * entra numa só, para a soma das partes ser o total.
 * A RPC devolve as três partes juntas. Só dados de oferta e evento: nenhum dado pessoal.
 * Filtros, moldura e gráfico são os mesmos do Funil: ./report-ui.tsx.
 *
 * [BANCO] RPC get_backoffice_report_publications: SQL no comentário da rota, src/routes/backoffice.reports.lazy.tsx.
 *
 * Histórico:
 * - 25/12/2026: filtros, moldura e gráfico passam a vir de ./report-ui.tsx (v97). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { Building2, Car, Truck } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup } from "@/components/ui/toggle-group";
import { supabase } from "@/integrations/supabase/client";
import {
  ChartPanel, Choice, FILTER_LABEL, MonthSelect, PERIODS, ReportFrame, TOGGLE_GROUP, TRIGGER, fromFirstData, monthLabel, number, options,
  type Option, type Period,
} from "./report-ui";

type View = "offers" | "events";
/** Barra do gráfico; `start` e `end` em AAAA-MM-DD; `_by` = o total dividido por categoria (search_key). */
type ReportBar = {
  start: string; end: string; live: number; simulated: number;
  live_ok: number; live_error: number;
  live_by: Record<string, number>; live_ok_by: Record<string, number>; live_error_by: Record<string, number>;
  simulated_by: Record<string, number>;
};
/** Números que o gráfico mostra; a divisão por categoria é o mesmo nome com `_by`. */
type BarKey = "live" | "live_ok" | "live_error" | "simulated";
type TopRow = { code: string; offer: string | null; event: string | null; simulations: number };
type ReportData = { month: string; first_month: string; current_month: string; bars: ReportBar[]; top: TopRow[] };

const VIEWS: { key: View; label: string }[] = [{ key: "offers", label: "Ofertas" }, { key: "events", label: "Eventos" }];
/** `key` = search_key da busca do Screening; `color` = tom de azul da categoria no gráfico. */
const CATEGORIES = [{ key: "carros", label: "Carros", icon: Car, color: "hsl(var(--chart-1))" }, { key: "caminhoes", label: "Caminhões", icon: Truck, color: "hsl(var(--chart-3))" }, { key: "imoveis", label: "Imóveis", icon: Building2, color: "hsl(var(--chart-4))" }];
/** Situação das ofertas no ar: tag de financiamento e "Aceita financiamento" = Sim = OK. */
const SITUATIONS: { key: BarKey; label: string }[] = [{ key: "live", label: "Total" }, { key: "live_ok", label: "OK" }, { key: "live_error", label: "Erro" }];
const SITUATION_HINT: Partial<Record<BarKey, string>> = {
  live: "OK e com erro, do dia em que entrou ao dia em que saiu.",
  live_ok: 'Com a tag e "Aceita financiamento" = Sim, do dia em que entrou ao dia em que saiu.',
  live_error: 'Falta a tag ou "Aceita financiamento" = Sim: o botão não aparece na Superbid.',
};
const ALL_ROWS = "all";
const ROW_OPTIONS = ["10", "20", "30", "40", "50", "100", ALL_ROWS];

async function fetchReport(month: string | null, view: View, categories: string[], period: Period): Promise<ReportData> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("get_backoffice_report_publications", {
    p_month: month, p_view: view, p_category: categories.join(","), p_period: period,
  });
  if (error || !data) throw new Error("Não foi possível carregar o relatório.");
  return data as ReportData;
}

/** Uma ou mais opções; a última marcada não desmarca. */
function MultiChoice({ label, value, list, onChange }: {
  label: string; value: string[]; list: Option<string>[]; onChange: (value: string[]) => void;
}) {
  return (
    <div className="max-xl:@container">
      <span className={FILTER_LABEL}>{label}</span>
      <ToggleGroup type="multiple" value={value} onValueChange={(v) => v.length > 0 && onChange(v)} aria-label={label} className={TOGGLE_GROUP}>{options(list)}</ToggleGroup>
    </div>
  );
}

/** Número escolhido de cada barra, com a divisão por categoria. */
const chartBars = (bars: ReportBar[], key: BarKey) => bars.map((b) => ({ start: b.start, end: b.end, total: b[key], by: b[`${key}_by`] }));

export function PublicationsReport({ onBack }: { onBack: () => void }) {
  const [month, setMonth] = useState<string | null>(null); // null = mês atual, até a primeira resposta
  const [view, setView] = useState<View>("offers");
  const [categories, setCategories] = useState(CATEGORIES.map((c) => c.key));
  const [period, setPeriod] = useState<Period>("day");
  const [situation, setSituation] = useState<BarKey>("live_ok");
  const [rowLimit, setRowLimit] = useState("20");
  /** Resposta com os filtros que a geraram: os títulos acompanham os números. */
  const [report, setReport] = useState<{ data: ReportData; view: View; categories: string[]; period: Period } | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchReport(month, view, categories, period)
      .then((data) => { if (active) setReport({ data, view, categories, period }); })
      .catch((caught: Error) => { if (active) { setReport(null); toast.error(caught.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, view, categories, period]);

  const noun = report?.view === "events" ? "Eventos" : "Ofertas";
  const shown = CATEGORIES.filter((c) => report?.categories.includes(c.key));
  const categoryLabel = shown.map((c) => c.label).join(", ");
  const refMonth = report ? monthLabel(report.data.month) : "";
  const range = report?.period === "month" ? `até 24 meses, terminando em ${refMonth}` : report?.period === "week" ? `até 30 semanas, terminando em ${refMonth}` : refMonth;
  const suffix = `${categoryLabel} · ${range}`;
  const top = report?.data.top ?? [];
  const rows = rowLimit === ALL_ROWS ? top : top.slice(0, Number(rowLimit));
  const allLabel = view === "events" ? "Todos os eventos" : "Todas as ofertas";

  async function handleExport() {
    if (!report) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      const bars = fromFirstData(report.data.bars, report.period, (b) => b.live + b.simulated).map((b) => ({
        Início: b.start.split("-").reverse().join("/"), Fim: b.end.split("-").reverse().join("/"),
        [`${noun} no ar`]: b.live, "OK": b.live_ok, "Erro": b.live_error, [`${noun} com simulação`]: b.simulated,
      }));
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(bars), "Por período");
      const headers = report.view === "events" ? ["Código", "Evento", "Simulações"] : ["Código", "Oferta", "Evento", "Simulações"];
      const list = top.map((r) => (report.view === "events" ? [r.code, r.event ?? "—", r.simulations] : [r.code, r.offer ?? "—", r.event ?? "—", r.simulations]));
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([headers, ...list]), "Mais simulados");
      XLSX.writeFile(book, `Publicacoes_${report.view === "events" ? "eventos" : "ofertas"}_${shown.map((c) => c.key).join("-")}_${report.data.month.slice(0, 7)}.xlsx`);
    } catch {
      toast.error("Não foi possível exportar o relatório.");
    } finally {
      setExporting(false);
    }
  }

  const filters = (
    <>
      <MonthSelect value={month} report={report?.data} onChange={setMonth} />
      <Choice label="Ver" value={view} list={VIEWS} onChange={setView} />
      <MultiChoice label="Categoria" value={categories} list={CATEGORIES} onChange={setCategories} />
      <Choice label="Período" value={period} list={PERIODS} onChange={setPeriod} />
      <Choice label="Situação" value={situation} list={SITUATIONS} onChange={setSituation} />
    </>
  );

  return (
    <ReportFrame
      title="Publicações" description="Ofertas e eventos com financiamento no ar e com simulação." onBack={onBack}
      onExport={handleExport} exporting={exporting} ready={Boolean(report)} loading={loading} filters={filters}
    >
      {report && (
        <div className={`space-y-4 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <ChartPanel
            title={`${noun} no ar · ${suffix}`} hint={SITUATION_HINT[situation]}
            empty="Nenhuma publicação no período." bars={chartBars(report.data.bars, situation)} categories={shown} period={report.period}
          />
          <ChartPanel
            title={`${noun} com simulação · ${suffix}`} hint={`Com pelo menos uma simulação, ${report.view === "events" ? "publicados" : "publicadas"} pelo Screening ou não.`}
            empty="Nenhuma simulação no período." bars={chartBars(report.data.bars, "simulated")} categories={shown} period={report.period}
          />
          <section className="min-w-0 border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">{noun} com mais simulação · {suffix}</h2>
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              Mostrar
              <Select value={rowLimit} onValueChange={setRowLimit}>
                <SelectTrigger aria-label="Quantidade de linhas" className={`h-8 w-40 text-foreground ${TRIGGER}`}><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-none">
                  {ROW_OPTIONS.map((n) => <SelectItem key={n} value={n} className="text-xs">{n === ALL_ROWS ? allLabel : `${n} ${view === "events" ? "eventos" : "ofertas"}`}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {top.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma simulação no período.</p> : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-border text-left text-muted-foreground">
                        <th className="py-2 pr-4 font-medium">Código</th>
                        {report.view === "offers" && <th className="py-2 pr-4 font-medium">Oferta</th>}
                        <th className="py-2 pr-4 font-medium">Evento</th>
                        <th className="py-2 text-right font-medium">Simulações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.code} className="border-b border-border text-foreground">
                          <td className="py-1.5 pr-4">{r.code}</td>
                          {report.view === "offers" && <td className="max-w-[420px] truncate py-1.5 pr-4" title={r.offer ?? undefined}>{r.offer || "—"}</td>}
                          <td className="max-w-[320px] truncate py-1.5 pr-4" title={r.event ?? undefined}>{r.event || "—"}</td>
                          <td className="py-1.5 text-right font-semibold">{number(r.simulations)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Mostrando {number(rows.length)} de {number(top.length)} {noun.toLowerCase()} com simulação.</p>
              </>
            )}
          </section>
        </div>
      )}
    </ReportFrame>
  );
}
