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
 *
 * [BANCO] RPC get_backoffice_report_publications: SQL no comentário da rota, src/routes/backoffice.reports.lazy.tsx.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { Bar, BarChart, BarStack, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Building2, Car, ChevronLeft, FileSpreadsheet, Filter, Loader2, Truck, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { supabase } from "@/integrations/supabase/client";

type View = "offers" | "events";
type Period = "day" | "week" | "month";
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
const PERIODS: { key: Period; label: string }[] = [{ key: "day", label: "Dia" }, { key: "week", label: "Semana" }, { key: "month", label: "Mês" }];
/** Situação das ofertas no ar: tag de financiamento e "Aceita financiamento" = Sim = OK. */
const SITUATIONS: { key: BarKey; label: string }[] = [{ key: "live", label: "Total" }, { key: "live_ok", label: "OK" }, { key: "live_error", label: "Erro" }];
const SITUATION_HINT: Partial<Record<BarKey, string>> = {
  live: "OK e com erro, do dia em que entrou ao dia em que saiu.",
  live_ok: 'Com a tag e "Aceita financiamento" = Sim, do dia em que entrou ao dia em que saiu.',
  live_error: 'Falta a tag ou "Aceita financiamento" = Sim: o botão não aparece na Superbid.',
};
const ALL_ROWS = "all";
const ROW_OPTIONS = ["10", "20", "30", "40", "50", "100", ALL_ROWS];
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const TRIGGER = "rounded-none border-border text-xs focus:ring-1 focus:ring-foreground";
/** Botões quadrados e juntos; o escolhido fica com o degradê azul do app (--gradient-accent). */
// Gaveta estreita: a fonte e o espaço diminuem; abaixo de 240px, a opção com ícone mostra só o ícone.
const TOGGLE_GROUP = "grid w-full auto-cols-fr grid-flow-col gap-0 border border-border bg-card xl:w-fit";
const TOGGLE = "h-11 min-w-0 gap-1.5 rounded-none border-l border-border px-3 text-xs first:border-l-0 @max-[350px]:px-2 @max-[350px]:text-[11px] @max-[300px]:gap-1 @max-[300px]:px-1 @max-[260px]:text-[10px] xl:h-[34px] xl:px-2.5 data-[state=on]:bg-[image:var(--gradient-accent)] data-[state=on]:text-white data-[state=on]:hover:text-white";
const FILTER_LABEL = "mb-1 block text-xs font-medium text-muted-foreground";
const LINK_ACTION = "inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50";

const monthLabel = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const number = (n: number) => n.toLocaleString("pt-BR");

/** Texto do eixo de cada barra; na semana, só o dia em que começa. */
function barLabel(bar: ReportBar, period: Period): string {
  if (period === "day") return String(Number(bar.start.slice(8, 10)));
  return period === "month" ? monthLabel(bar.start) : dayMonth(bar.start);
}

/** Meses da lista, do atual ao primeiro com publicação. */
function monthOptions(first: string, current: string): string[] {
  const list: string[] = [];
  let [y, m] = current.split("-").map(Number);
  for (let iso = current; iso >= first; iso = `${y}-${String(m).padStart(2, "0")}-01`) {
    list.push(iso);
    if (--m === 0) { m = 12; y--; }
  }
  return list;
}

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

/** Botões de escolha única, todos da mesma largura, com o nome do grupo em cima. */
type Option<T extends string> = { key: T; label: string; icon?: LucideIcon };

function options<T extends string>(list: Option<T>[]) {
  return list.map((o) => (
    <ToggleGroupItem key={o.key} value={o.key} title={o.label} className={TOGGLE}>
      {o.icon && <o.icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />}
      <span className={o.icon ? "@max-[240px]:sr-only" : undefined}>{o.label}</span>
    </ToggleGroupItem>
  ));
}

/** Escolha única. */
function Choice<T extends string>({ label, value, list, onChange }: {
  label: string; value: T; list: Option<T>[]; onChange: (value: T) => void;
}) {
  return (
    <div className="max-xl:@container">
      <span className={FILTER_LABEL}>{label}</span>
      <ToggleGroup type="single" value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label} className={TOGGLE_GROUP}>{options(list)}</ToggleGroup>
    </div>
  );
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

/** Semana e Mês: tira as barras sem número antes da primeira com dado. Dia mostra o mês inteiro. */
function fromFirstData(bars: ReportBar[], period: Period, value: (bar: ReportBar) => number): ReportBar[] {
  return period === "day" ? bars : bars.slice(Math.max(bars.findIndex((b) => value(b) > 0), 0));
}

/** Largura mínima de cada barra (px), para o texto de baixo caber; no celular o gráfico rola para o lado. */
const BAR_WIDTH: Record<Period, number> = { day: 20, week: 30, month: 38 };

function ChartPanel({ title, hint, empty, bars, categories, dataKey, period }: {
  title: string; hint?: string; empty: string; bars: ReportBar[]; categories: typeof CATEGORIES; dataKey: BarKey; period: Period;
}) {
  const data = fromFirstData(bars, period, (b) => b[dataKey]).map((b) => {
    const by = b[`${dataKey}_by`];
    // Parte do topo: a última categoria com valor. O total sai nela, porque parte zerada não mostra rótulo.
    const label = barLabel(b, period);
    return { label, tip: period === "week" ? `${label} a ${dayMonth(b.end)}` : label, total: b[dataKey], by, top: categories.filter((c) => by[c.key] > 0).at(-1)?.key };
  });
  return (
    <section className="min-w-0 border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      {data.some((d) => d.total > 0) ? (
        <>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground">
            {categories.map((c) => <li key={c.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5" style={{ background: c.color }} />{c.label}</li>)}
          </ul>
          <div className="mt-4 overflow-x-auto">
            <div className="h-64" style={{ minWidth: data.length * BAR_WIDTH[period] }}>
              <ResponsiveContainer width="100%" height="100%">
                {/* key: refaz o gráfico ao trocar categorias; sem isso a que volta vai para o topo da pilha, fora de ordem */}
                <BarChart key={categories.map((c) => c.key).join()} data={data} margin={{ top: 18, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }} interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={32} />
                  <Tooltip cursor={{ fill: "hsl(var(--muted))" }} content={({ active, payload }) => {
                    const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
                    if (!active || !d) return null;
                    return (
                      <div className="border border-border bg-card px-3 py-2 text-xs text-foreground">
                        <p className="font-medium">{d.tip}</p>
                        {categories.map((c) => <p key={c.key} className="mt-1 flex items-center gap-1.5"><span className="h-2 w-2" style={{ background: c.color }} />{c.label}: {number(d.by[c.key] ?? 0)}</p>)}
                        {categories.length > 1 && <p className="mt-1 font-semibold">Total: {number(d.total)}</p>}
                      </div>
                    );
                  }} />
                  <BarStack radius={[4, 4, 0, 0]}>
                    {categories.map((c) => (
                      <Bar key={c.key} dataKey={(d: (typeof data)[number]) => d.by[c.key] ?? 0} name={c.label} fill={c.color} maxBarSize={40} isAnimationActive={false}>
                        <LabelList dataKey={(d: (typeof data)[number]) => (d.top === c.key ? number(d.total) : "")} position="top" style={{ fontSize: 10, fontWeight: 600, fill: "hsl(var(--foreground))" }} />
                      </Bar>
                    ))}
                  </BarStack>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      ) : <p className="py-16 text-center text-sm text-muted-foreground">{empty}</p>}
    </section>
  );
}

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
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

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
      <div>
        <span className={FILTER_LABEL}>Mês</span>
        <Select value={month ?? report?.data.month ?? ""} onValueChange={setMonth} disabled={!report}>
          <SelectTrigger aria-label="Mês de referência" className={`h-11 w-full bg-card shadow-none xl:h-9 xl:w-28 ${TRIGGER}`}><SelectValue placeholder="Mês" /></SelectTrigger>
          <SelectContent className="rounded-none">
            {report && monthOptions(report.data.first_month, report.data.current_month).map((m) => <SelectItem key={m} value={m} className="text-xs">{monthLabel(m)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Choice label="Ver" value={view} list={VIEWS} onChange={setView} />
      <MultiChoice label="Categoria" value={categories} list={CATEGORIES} onChange={setCategories} />
      <Choice label="Período" value={period} list={PERIODS} onChange={setPeriod} />
      <Choice label="Situação" value={situation} list={SITUATIONS} onChange={setSituation} />
    </>
  );

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 mb-1 h-8 rounded-none px-2 text-xs"><ChevronLeft className="mr-1 h-3.5 w-3.5" /> Relatórios</Button>
          <h1 className="page-header-title">Publicações</h1>
          <p className="text-sm text-muted-foreground">Ofertas e eventos com financiamento no ar e com simulação.</p>
        </div>
        <button type="button" onClick={handleExport} disabled={exporting || loading || !report} className={LINK_ACTION}>
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
          Excel
        </button>
      </div>

      {/* Computador: filtros numa linha. Celular e telas estreitas: botão Filtros e gaveta, como nas outras telas. */}
      <div className="border-b border-border pb-4">
        <Button variant="outline" onClick={() => setMobileFilterOpen(true)} className="h-11 w-full justify-start gap-2 rounded-none border-border bg-card text-foreground shadow-xs hover:border-primary hover:bg-primary hover:text-primary-foreground xl:hidden">
          <GradientIcon icon={Filter} size={16} /> Filtros
        </Button>
        <div className="relative hidden flex-wrap items-end gap-3 xl:flex">
          {filters}
          {loading && <Loader2 className="absolute right-0 top-0 h-4 w-4 animate-spin text-muted-foreground" aria-label="Carregando" />}
        </div>
      </div>
      <Sheet open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
        <SheetContent side="bottom" className="z-50 max-h-[85vh] overflow-y-auto rounded-none border-t border-border bg-card p-6">
          <SheetHeader className="mb-4 text-left">
            <SheetTitle className="text-lg font-bold text-foreground">Filtros</SheetTitle>
          </SheetHeader>
          <div className="flex w-full flex-col gap-4">{filters}</div>
        </SheetContent>
      </Sheet>

      {report && (
        <div className={`space-y-4 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <ChartPanel
            title={`${noun} no ar · ${suffix}`} hint={SITUATION_HINT[situation]}
            empty="Nenhuma publicação no período." bars={report.data.bars} categories={shown} dataKey={situation} period={report.period}
          />
          <ChartPanel
            title={`${noun} com simulação · ${suffix}`} hint={`Com pelo menos uma simulação, ${report.view === "events" ? "publicados" : "publicadas"} pelo Screening ou não.`}
            empty="Nenhuma simulação no período." bars={report.data.bars} categories={shown} dataKey="simulated" period={report.period}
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
    </div>
  );
}
