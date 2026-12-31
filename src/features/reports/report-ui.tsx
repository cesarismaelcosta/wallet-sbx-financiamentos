/**
 * @fileoverview Partes comuns dos relatórios do Backoffice (moldura, filtros e gráfico de barras)
 * @path src/features/reports/report-ui.tsx
 *
 * Usado por FailuresReport.tsx, FunnelReport.tsx, NotificationsReport.tsx e PublicationsReport.tsx: mudou aqui, muda nos quatro.
 *
 * Histórico:
 * - 31/12/2026: usado também por FailuresReport.tsx (v217). Só o comentário muda.
 * - 30/12/2026: botão PDF ao lado do Excel (PdfButton.tsx) e uso também por NotificationsReport.tsx (v202).
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 * - 25/12/2026: criação (v97): moldura, filtros e gráfico de barras tirados de PublicationsReport.tsx, para servir
 *   também ao Funil.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useState, type ReactNode } from "react";
import { Bar, BarChart, BarStack, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronLeft, FileSpreadsheet, Filter, Loader2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { PdfButton } from "./PdfButton";

export type Period = "day" | "week" | "month";
/** Barra do gráfico; `start` e `end` em AAAA-MM-DD; `by` = o total dividido pelas partes. */
export type ChartBar = { start: string; end: string; total: number; by: Record<string, number> };
export type ChartSeries = { key: string; label: string; color: string };

export const PERIODS: { key: Period; label: string }[] = [{ key: "day", label: "Dia" }, { key: "week", label: "Semana" }, { key: "month", label: "Mês" }];
export const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export const TRIGGER = "rounded-none border-border text-xs focus:ring-1 focus:ring-foreground";
/** Botões quadrados e juntos; o escolhido fica com o degradê azul do app (--gradient-accent). */
// Gaveta estreita: a fonte e o espaço diminuem; abaixo de 240px, a opção com ícone mostra só o ícone.
export const TOGGLE_GROUP = "grid w-full auto-cols-fr grid-flow-col gap-0 border border-border bg-card xl:w-fit";
export const TOGGLE = "h-11 min-w-0 gap-1.5 rounded-none border-l border-border px-3 text-xs first:border-l-0 @max-[350px]:px-2 @max-[350px]:text-[11px] @max-[300px]:gap-1 @max-[300px]:px-1 @max-[260px]:text-[10px] xl:h-[34px] xl:px-2.5 data-[state=on]:bg-[image:var(--gradient-accent)] data-[state=on]:text-white data-[state=on]:hover:text-white";
export const FILTER_LABEL = "mb-1 block text-xs font-medium text-muted-foreground";
export const LINK_ACTION = "inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50";

/**
 * Mês e ano curtos de uma data AAAA-MM-DD: "2026-12-01" → "dez/26". Corta o texto em vez de usar Date, para o fuso
 * horário não mudar o dia.
 */
export const monthLabel = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
/** Dia e mês de uma data AAAA-MM-DD: "2026-12-25" → "25/12". Também corta o texto, pelo mesmo motivo. */
export const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** Número com o ponto de milhar do Brasil: 1234 → "1.234". */
export const number = (n: number) => n.toLocaleString("pt-BR");

/** Texto do eixo de cada barra; na semana, só o dia em que começa. */
export function barLabel(bar: { start: string }, period: Period): string {
  if (period === "day") return String(Number(bar.start.slice(8, 10)));
  return period === "month" ? monthLabel(bar.start) : dayMonth(bar.start);
}

/** Meses da lista, do atual ao primeiro com dado. */
export function monthOptions(first: string, current: string): string[] {
  const list: string[] = [];
  let [y, m] = current.split("-").map(Number);
  for (let iso = current; iso >= first; iso = `${y}-${String(m).padStart(2, "0")}-01`) {
    list.push(iso);
    if (--m === 0) { m = 12; y--; }
  }
  return list;
}

/** Botões de escolha única, todos da mesma largura, com o nome do grupo em cima. */
export type Option<T extends string> = { key: T; label: string; icon?: LucideIcon };

/**
 * Monta os botões de filtro, usados na escolha única (Choice) e na múltipla (MultiChoice, em PublicationsReport.tsx).
 * Em gaveta com até 240px, a opção com ícone mostra só o ícone; o nome continua para leitor de tela e ao passar o mouse.
 */
export function options<T extends string>(list: Option<T>[]) {
  return list.map((o) => (
    <ToggleGroupItem key={o.key} value={o.key} title={o.label} className={TOGGLE}>
      {o.icon && <o.icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />}
      <span className={o.icon ? "@max-[240px]:sr-only" : undefined}>{o.label}</span>
    </ToggleGroupItem>
  ));
}

/** Escolha única. */
export function Choice<T extends string>({ label, value, list, onChange }: {
  label: string; value: T; list: Option<T>[]; onChange: (value: T) => void;
}) {
  return (
    <div className="max-xl:@container">
      <span className={FILTER_LABEL}>{label}</span>
      <ToggleGroup type="single" value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label} className={TOGGLE_GROUP}>{options(list)}</ToggleGroup>
    </div>
  );
}

/** Mês de referência; `value` nulo = mês atual, até a primeira resposta. */
export function MonthSelect({ value, report, onChange }: {
  value: string | null; report?: { month: string; first_month: string; current_month: string }; onChange: (month: string) => void;
}) {
  return (
    <div>
      <span className={FILTER_LABEL}>Mês</span>
      <Select value={value ?? report?.month ?? ""} onValueChange={onChange} disabled={!report}>
        <SelectTrigger aria-label="Mês de referência" className={`h-11 w-full bg-card shadow-none xl:h-9 xl:w-28 ${TRIGGER}`}><SelectValue placeholder="Mês" /></SelectTrigger>
        <SelectContent className="rounded-none">
          {report && monthOptions(report.first_month, report.current_month).map((m) => <SelectItem key={m} value={m} className="text-xs">{monthLabel(m)}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Semana e Mês: tira as barras sem número antes da primeira com dado. Dia mostra o mês inteiro. */
export function fromFirstData<T>(bars: T[], period: Period, value: (bar: T) => number): T[] {
  return period === "day" ? bars : bars.slice(Math.max(bars.findIndex((b) => value(b) > 0), 0));
}

/** Largura mínima de cada barra (px), para o texto de baixo caber; no celular o gráfico rola para o lado. */
export const BAR_WIDTH: Record<Period, number> = { day: 20, week: 30, month: 38 };

/** Gráfico de barras empilhadas: uma parte por categoria (ou grupo) e o total em cima. */
export function ChartPanel({ title, hint, controls, empty, bars, categories, period }: {
  title: string; hint?: string; controls?: ReactNode; empty: string; bars: ChartBar[]; categories: ChartSeries[]; period: Period;
}) {
  const data = fromFirstData(bars, period, (b) => b.total).map((b) => {
    const by = b.by;
    // Parte do topo: a última categoria com valor. O total sai nela, porque parte zerada não mostra rótulo.
    const label = barLabel(b, period);
    return { label, tip: period === "week" ? `${label} a ${dayMonth(b.end)}` : label, total: b.total, by, top: categories.filter((c) => by[c.key] > 0).at(-1)?.key };
  });
  return (
    <section className="min-w-0 border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      {controls}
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

/** Moldura do relatório: título, Excel, PDF e filtros. Computador: filtros numa linha. Celular e telas estreitas: botão Filtros e gaveta. */
export function ReportFrame({ title, description, onBack, onExport, exporting, ready, loading, filters, children }: {
  title: string; description: string; onBack: () => void; onExport: () => void;
  exporting: boolean; ready: boolean; loading: boolean; filters: ReactNode; children: ReactNode;
}) {
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" onClick={onBack} data-no-print className="-ml-2 mb-1 h-8 rounded-none px-2 text-xs"><ChevronLeft className="mr-1 h-3.5 w-3.5" /> Relatórios</Button>
          <h1 className="page-header-title">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <div data-no-print className="flex items-center gap-4">
          <button type="button" onClick={onExport} disabled={exporting || loading || !ready} className={LINK_ACTION}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            Excel
          </button>
          <PdfButton disabled={loading || !ready} />
        </div>
      </div>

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

      {children}
    </div>
  );
}
