/**
 * ============================================================================
 * @fileoverview Wallet SBX Financiamentos — Relatório Geolocalização (de onde vêm as visitas)
 * @module Backoffice/Reports
 * @route /backoffice/reports (cartão Geolocalização)
 * @path src/features/reports/GeolocationReport.tsx
 *
 * @description
 * Mostra de onde vêm as visitas ao site (tabela `visits`, anônimas e logadas), por País,
 * UF e Município. Os acessos ao backoffice ficam de fora (estão em `login_history`).
 *
 * Regras:
 * 1. Filtro único: mês de referência, do mês atual até o da primeira visita.
 * 2. Três gráficos diários (ChartsGeolocation), um embaixo do outro: uma barra por dia, empilhada por
 *    localização, com o total em cima. Pareto 70/30: têm cor própria as localizações que somam 70% das
 *    visitas do período; o resto é "Outros". Período: mês de referência inteiro; se o mês ainda
 *    não terminou, os últimos 31 dias, contando hoje.
 * 3. Três tabelas mensais: todas as linhas, sem Pareto, com os 6 meses até o mês de referência, em ordem
 *    decrescente pelas visitas do mês de referência (empate: soma dos 6 meses e nome).
 * 4. Visita sem localização (N/A, vazia ou IP local) aparece como "Não identificado" e conta
 *    como qualquer outra localização. Só não entra nas escolhas de país e UF.
 * 5. Escolha de país (UF) e de UF (Município): o padrão é a localização identificada com mais
 *    visitas no gráfico ou na tabela anterior. Trocar o país volta a UF para o padrão.
 *    Os gráficos e as tabelas têm escolhas separadas.
 * 6. País em sigla, como a localização por IP grava (igual à tela Auditoria).
 * 7. Filtro Origem, como no Funil: Todas, Superbid (a UTM, mantida no login, ou o endereço de onde a visita veio) ou
 *    Nossa página (todo o resto). Vale para os gráficos e as tabelas.
 *
 * =========================================================================
 * ⚙️ DEPENDÊNCIA DE INFRAESTRUTURA (POSTGRESQL RPCs)
 * =========================================================================
 * Para que esta tela funcione, a seguinte Stored Procedure DEVE existir:
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 1: Totais de visitas por localização
 * -------------------------------------------------------------------------
 * RPC:       get_backoffice_report_geolocation(p_reference_month date, p_origin text)
 * Versão:    1 (23/12/2026)
 * Migration: 20261217210000_baseline.sql (incorporou a 20261223120000)
 *
 * O que faz, na ordem:
 *   a) confere quem chama (current_backoffice_actor): qualquer perfil do backoffice, como os outros relatórios; fora
 *      do backoffice, null;
 *   b) ajusta o mês pedido para ficar entre a primeira visita e o mês atual;
 *   c) define o período dos gráficos (regra 2), no horário de São Paulo;
 *   d) troca "N/A", vazio e IP local por null (a tela escreve "Não identificado");
 *   e) conta por país + UF + município: `day_counts` (visitas por dia, no período
 *      dos gráficos) e `month_counts` (6 meses, do mais antigo para o mês de referência).
 * Devolve só totais, sem IP nem outro dado pessoal: não precisa de log_pii_view.
 *
 * CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date" DEFAULT NULL::"date", "p_origin" "text" DEFAULT 'all'::"text") RETURNS "jsonb"
 *     LANGUAGE "plpgsql" STABLE SECURITY DEFINER
 *     SET "search_path" TO 'public', 'pg_temp'
 *     AS $$
 * DECLARE
 *   v_actor RECORD;
 *   v_today DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
 *   v_current_month DATE := date_trunc('month', v_today)::date;
 *   v_first_month DATE;
 *   v_month DATE;
 *   v_table_start DATE;
 *   v_chart_start DATE;
 *   v_chart_end DATE;
 *   v_rows JSONB;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   -- Regra dos relatórios: qualquer perfil do backoffice. Só totais por país, UF e município, sem IP nem dado pessoal, e as
 *   -- visitas não têm parceiro nem produto: o viewer vê o mesmo que o admin.
 *   IF v_actor.role IS NULL THEN
 *     RETURN NULL;
 *   END IF;
 *   -- Origem, como no Funil: all (todas), superbid ou direct (nossa página)
 *   IF p_origin IS NULL OR p_origin NOT IN ('all', 'superbid', 'direct') THEN
 *     RAISE EXCEPTION 'invalid_origin';
 *   END IF;
 *
 *   SELECT date_trunc('month', min(v.created_at) AT TIME ZONE 'America/Sao_Paulo')::date INTO v_first_month FROM visits v;
 *   v_first_month := COALESCE(v_first_month, v_current_month);
 *
 *   -- Mês pedido, sempre entre a primeira visita e o mês atual.
 *   v_month := date_trunc('month', COALESCE(p_reference_month, v_current_month))::date;
 *   v_month := GREATEST(LEAST(v_month, v_current_month), v_first_month);
 *   v_table_start := (v_month - INTERVAL '5 months')::date;
 *
 *   -- Gráficos: mês inteiro; mês em andamento = últimos 31 dias, contando hoje.
 *   IF v_month = v_current_month THEN
 *     v_chart_start := v_today - 30;
 *     v_chart_end := v_today;
 *   ELSE
 *     v_chart_start := v_month;
 *     v_chart_end := (v_month + INTERVAL '1 month' - INTERVAL '1 day')::date;
 *   END IF;
 *
 *   WITH located AS (
 *     -- "N/A", vazio e IP local = sem localização (null; o relatório mostra "Não identificado").
 *     SELECT
 *       CASE WHEN v.country IN ('', 'N/A', 'LOCAL') THEN NULL ELSE v.country END AS country,
 *       CASE WHEN v.state IN ('', 'N/A', 'Ambiente Local') THEN NULL ELSE v.state END AS state,
 *       CASE WHEN v.city IN ('', 'N/A', 'Localhost') THEN NULL ELSE v.city END AS city,
 *       (v.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS visit_day
 *     FROM visits v
 *     WHERE v.created_at >= (LEAST(v_table_start, v_chart_start)::timestamp AT TIME ZONE 'America/Sao_Paulo')
 *       AND v.created_at < ((v_month + INTERVAL '1 month')::timestamp AT TIME ZONE 'America/Sao_Paulo')
 *       -- superbid: a UTM (mantida no login) ou o endereço de onde a visita veio; direct: todo o resto (mesma regra do Funil)
 *       AND (p_origin = 'all' OR (p_origin = 'superbid') = (
 *             COALESCE(v.utm_source, '') ~* 'superbid' OR COALESCE(v.origin_url, '') ~* '^https?://([^/?#]+\.)?superbid\.net([/:?#]|$)'))
 *   ), daily AS (
 *     SELECT l.country, l.state, l.city, l.visit_day,
 *       date_trunc('month', l.visit_day)::date AS visit_month, count(*) AS visit_count
 *     FROM located l
 *     GROUP BY l.country, l.state, l.city, l.visit_day
 *   ), grouped AS (
 *     SELECT d.country, d.state, d.city,
 *       -- Gráficos: {"AAAA-MM-DD": visitas}, só os dias com visita.
 *       COALESCE(jsonb_object_agg(d.visit_day, d.visit_count)
 *         FILTER (WHERE d.visit_day BETWEEN v_chart_start AND v_chart_end), '{}'::jsonb) AS day_counts,
 *       -- Tabelas: lista de 6 meses, do mais antigo para o mês de referência.
 *       jsonb_build_array(
 *         COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = v_table_start), 0),
 *         COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '1 month')::date), 0),
 *         COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '2 months')::date), 0),
 *         COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '3 months')::date), 0),
 *         COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '4 months')::date), 0),
 *         COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = v_month), 0)
 *       ) AS month_counts
 *     FROM daily d
 *     GROUP BY d.country, d.state, d.city
 *   )
 *   SELECT jsonb_agg(jsonb_build_object(
 *     'country', g.country, 'state', g.state, 'city', g.city,
 *     'day_counts', g.day_counts, 'month_counts', g.month_counts
 *   )) INTO v_rows FROM grouped g;
 *
 *   RETURN jsonb_build_object(
 *     'first_month', v_first_month,
 *     'current_month', v_current_month,
 *     'reference_month', v_month,
 *     'chart_start', v_chart_start,
 *     'chart_end', v_chart_end,
 *     'rows', COALESCE(v_rows, '[]'::jsonb)
 *   );
 * END;
 * $$;
 * REVOKE ALL ON FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date", "p_origin" "text") FROM PUBLIC, anon, service_role;
 * GRANT EXECUTE ON FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date", "p_origin" "text") TO authenticated;
 * COMMENT ON FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date", "p_origin" "text") IS 'Backoffice: Relatórios › Geolocalização — visitas ao site por país, UF e município no mês de referência, com gráficos diários e tabelas de 6 meses, filtradas pela origem (todas, Superbid ou nossa página, como no Funil). Qualquer perfil do backoffice, como os outros relatórios; só totais.';
 *
 * Versões da RPC:
 * - 3 (01/01/2027): nome get_backoffice_report_geolocation (antes get_backoffice_visit_origins), no padrão dos relatórios,
 *   com o filtro de origem do Funil (p_origin: all, superbid ou direct; outro valor: invalid_origin).
 * - 2 (01/01/2027): qualquer perfil do backoffice, como os outros relatórios (antes, só admin).
 * - 1 (23/12/2026): criação.
 *
 * Ao mudar a RPC: SQL no baseline e aqui, e versão atualizada.
 *
 * Histórico da tela:
 * - 01/01/2027: nome Geolocalização (antes Origem): arquivo, componentes, textos e RPC. Filtro Origem (Todas, Superbid ou Nossa
 *   página), como no Funil; "origem" das visitas passa a ser "localização" nos textos.
 * - 01/01/2027: sai do menu Segurança (era a tela /backoffice/origin) e vira o relatório Origem, no padrão dos outros
 *   relatórios (ReportFrame): volta para Relatórios, filtro do mês no alto, Excel (abas País, UF e Município, com as
 *   tabelas dos 6 meses como estão na tela) e PDF. Qualquer perfil do backoffice vê.
 * - 25/12/2026: comentários nas funções que não tinham (v107). Nada muda na tela.
 * - 23/12/2026: criada. Títulos de bloco, legenda e filtro do celular no padrão do Dashboard.
 * ============================================================================
 */

import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { CalendarDays, ChevronDown, Filter, Loader2, Table, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Choice, ReportFrame } from "@/features/reports/report-ui";
import type { LocationSeries } from "@/features/financial-hub/components/shared/renderes/ChartsGeolocation";

// Gráficos fora do pacote inicial, como no Dashboard.
const ChartsGeolocationModule = lazy(
  () => import("@/features/financial-hub/components/shared/renderes/ChartsGeolocation"),
);

// ============================================================================
// TIPOS
// ============================================================================

/** Linha da RPC: uma combinação de país, UF e município (null = sem localização). */
type LocationRow = {
  country: string | null;
  state: string | null;
  city: string | null;
  /** Visitas por dia (AAAA-MM-DD), só os dias com visita. */
  day_counts: Record<string, number>;
  month_counts: number[];
};

type GeolocationData = {
  first_month: string;
  current_month: string;
  reference_month: string;
  chart_start: string;
  chart_end: string;
  rows: LocationRow[];
};

type LocationLevel = "country" | "state" | "city";
type LocationGroup = {
  key: string | null;
  name: string;
  dayCounts: Record<string, number>;
  chartCount: number;
  monthCounts: number[];
};

const UNIDENTIFIED_LABEL = "Não identificado";

/** Origem das visitas: as mesmas opções e a mesma regra do Funil (FunnelReport.tsx). */
type Origin = "all" | "superbid" | "direct";
const ORIGINS: { key: Origin; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "superbid", label: "Superbid" },
  { key: "direct", label: "Nossa página" },
];
const TABLE_MONTHS = 6;

// ============================================================================
// HELPERS
// ============================================================================

/** Datas da RPC vêm como AAAA-MM-DD; a hora fixa evita a troca de dia pelo fuso. */
const parseDay = (day: string) => new Date(`${day}T00:00:00`);

/** Dia no formato dd/mm/aa, a partir do AAAA-MM-DD da RPC. Usado no período mostrado nos gráficos. */
const formatDay = (day: string) =>
  parseDay(day).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });

/** Ex.: 12/2026. */
const formatMonth = (month: string) =>
  parseDay(month).toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" });

/** Soma meses a um primeiro dia de mês (AAAA-MM-01). */
function addMonths(month: string, amount: number) {
  const date = parseDay(month);
  date.setMonth(date.getMonth() + amount);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}

/** Meses do filtro: do atual até o da primeira visita. */
function listMonths(data: GeolocationData) {
  const months: string[] = [];
  for (let month = data.current_month; month >= data.first_month; month = addMonths(month, -1))
    months.push(month);
  return months;
}

/** Soma as linhas pelo nível pedido (país, UF ou município). */
function groupRows(rows: LocationRow[], level: LocationLevel): LocationGroup[] {
  const groups = new Map<string | null, LocationGroup>();
  for (const row of rows) {
    const key = row[level];
    const group = groups.get(key) ?? {
      key,
      name: key ?? UNIDENTIFIED_LABEL,
      dayCounts: {},
      chartCount: 0,
      monthCounts: Array<number>(TABLE_MONTHS).fill(0),
    };
    for (const [day, count] of Object.entries(row.day_counts)) {
      group.dayCounts[day] = (group.dayCounts[day] ?? 0) + count;
      group.chartCount += count;
    }
    group.monthCounts = group.monthCounts.map(
      (count, index) => count + (row.month_counts[index] ?? 0),
    );
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Total de visitas da localização nos 6 meses da tabela. Em rankForTable, tira quem não teve visita e desempata a ordem. */
const sumMonths = (group: LocationGroup) => group.monthCounts.reduce((sum, count) => sum + count, 0);

/** Localizações do período dos gráficos, em ordem decrescente. */
const rankForChart = (groups: LocationGroup[]) =>
  groups
    .filter((group) => group.chartCount > 0)
    .sort((a, b) => b.chartCount - a.chartCount || a.name.localeCompare(b.name, "pt-BR"));

/** Localizações dos 6 meses, em ordem decrescente pelo mês de referência (última coluna). */
const rankForTable = (groups: LocationGroup[]) =>
  groups
    .filter((group) => sumMonths(group) > 0)
    .sort(
      (a, b) =>
        b.monthCounts[TABLE_MONTHS - 1] - a.monthCounts[TABLE_MONTHS - 1] ||
        sumMonths(b) - sumMonths(a) ||
        a.name.localeCompare(b.name, "pt-BR"),
    );

/**
 * Monta País, UF e Município em cascata. A escolha que não existe no período (ou ainda não
 * foi feita) vira o padrão: a primeira localização identificada da lista anterior.
 */
function buildCascade(
  rows: LocationRow[],
  rank: (groups: LocationGroup[]) => LocationGroup[],
  chosenCountry: string | null,
  chosenState: string | null,
) {
  const identified = (groups: LocationGroup[]) =>
    groups.flatMap((group) => (group.key === null ? [] : [group.key]));
  const pick = (options: string[], chosen: string | null) =>
    chosen !== null && options.includes(chosen) ? chosen : (options[0] ?? null);

  const countries = rank(groupRows(rows, "country"));
  const countryOptions = identified(countries);
  const country = pick(countryOptions, chosenCountry);

  const countryRows = country === null ? [] : rows.filter((row) => row.country === country);
  const states = rank(groupRows(countryRows, "state"));
  const stateOptions = identified(states);
  const state = pick(stateOptions, chosenState);

  const cities =
    state === null
      ? []
      : rank(
          groupRows(
            countryRows.filter((row) => row.state === state),
            "city",
          ),
        );
  return { countries, countryOptions, country, states, stateOptions, state, cities };
}

/** Dias do período dos gráficos (AAAA-MM-DD). */
function listDays(start: string, end: string) {
  const days: string[] = [];
  const date = parseDay(start);
  for (const last = parseDay(end); date <= last; date.setDate(date.getDate() + 1)) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    days.push(`${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`);
  }
  return days;
}

/** Uma série por localização, com zero nos dias sem visita. */
const toChartSeries = (groups: LocationGroup[], days: string[]): LocationSeries[] =>
  groups.map((group) => ({
    name: group.name,
    total: group.chartCount,
    dayCounts: days.map((day) => group.dayCounts[day] ?? 0),
  }));

// ============================================================================
// COMPONENTES
// ============================================================================

/** Filtro de uma escolha, no mesmo formato dos filtros do Dashboard. */
function LocationFilter({
  label,
  value,
  options,
  onChange,
  formatOption = (option) => option,
  className = "w-[175px]",
}: {
  label: string;
  value: string | null;
  options: string[];
  onChange: (value: string) => void;
  formatOption?: (option: string) => string;
  className?: string;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  return (
    <Popover modal={isMobile} open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={options.length === 0}
          className={`h-10 rounded-none gap-2 bg-card border-border transition-colors text-foreground justify-between shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary ${className}`}
        >
          <span className="flex items-center gap-2 truncate">
            <Filter className="h-3.5 w-3.5 opacity-50 shrink-0" />
            <span className="truncate">
              {label}: {value === null ? "—" : formatOption(value)}
            </span>
          </span>
          <ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-56 p-0 rounded-none border-border shadow-xs z-50 bg-card"
        align="start"
      >
        <Command className="bg-transparent">
          <CommandList
            className="max-h-56 overflow-y-auto overscroll-contain touch-pan-y text-xs"
            style={{ WebkitOverflowScrolling: "touch" }}
            onWheelCapture={(e) => e.stopPropagation()}
          >
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option}
                  onSelect={() => {
                    onChange(option);
                    setOpen(false);
                  }}
                  className={`text-foreground cursor-pointer rounded-none hover:bg-accent ${option === value ? "bg-muted font-medium" : ""}`}
                >
                  {formatOption(option)}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Título de um bloco da tela, no mesmo formato do Dashboard. */
function SectionHeader({
  icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="border-b border-border pb-2">
      <div className="flex items-center gap-2">
        <GradientIcon icon={icon} size={20} />
        <h2 className="text-xl font-bold tracking-tight text-foreground">{title}</h2>
      </div>
      <p className="text-sm text-muted-foreground mt-1">{description}</p>
    </div>
  );
}

/** Tabela de um nível (País, UF ou Município): todas as linhas, um mês por coluna. */
function LocationTable({
  title,
  columnLabel,
  months,
  groups,
  loading,
  filter,
}: {
  title: string;
  columnLabel: string;
  months: string[];
  groups: LocationGroup[];
  loading: boolean;
  filter?: ReactNode;
}) {
  return (
    <div className="rounded-none border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-card-foreground">
            {title}
          </h3>
          <p className="text-xs text-muted-foreground font-medium mt-1">
            Visitas por mês, últimos 6 meses
          </p>
        </div>
        {filter}
      </div>
      <div className="overflow-x-auto w-full pb-2">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
              <th className="px-3 py-2.5">{columnLabel}</th>
              {months.map((month) => (
                <th key={month} className="px-3 py-2.5 w-[110px] text-right">
                  {formatMonth(month)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={TABLE_MONTHS + 1} className="p-10 text-center text-muted-foreground">
                  <div className="flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-brand-accent" /> Carregando
                    informações...
                  </div>
                </td>
              </tr>
            ) : groups.length === 0 ? (
              <tr>
                <td colSpan={TABLE_MONTHS + 1} className="p-10 text-center text-muted-foreground">
                  Nenhum registro encontrado.
                </td>
              </tr>
            ) : (
              groups.map((group) => (
                <tr
                  key={group.key ?? ""}
                  className="border-b border-border hover:bg-muted transition-colors"
                >
                  <td className="px-3 py-2.5 font-medium text-foreground">{group.name}</td>
                  {group.monthCounts.map((count, index) => (
                    <td
                      key={months[index] ?? index}
                      className={`px-3 py-2.5 text-right tabular-nums ${index === TABLE_MONTHS - 1 ? "font-bold text-foreground" : "text-muted-foreground"}`}
                    >
                      {count.toLocaleString("pt-BR")}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Espaço dos gráficos enquanto o módulo carrega. */
function ChartsSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      {[0, 1, 2].map((index) => (
        <div key={index} className="rounded-none border border-border bg-accent/50 h-[356px]" />
      ))}
    </div>
  );
}

// ============================================================================
// TELA
// ============================================================================
/**
 * Relatório Geolocalização: gráficos e tabela das visitas por País, UF e Município, pela origem escolhida.
 * Faz uma busca por mês de referência e origem (RPC get_backoffice_report_geolocation). Trocar País ou UF só refaz a conta com os dados
 * já carregados; gráficos e tabela têm escolhas separadas, e trocar o País limpa a UF.
 */
export function GeolocationReport({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<GeolocationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** null = mês atual (quem sabe qual é o mês atual é o banco). */
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  /** Origem das visitas, como no Funil. */
  const [origin, setOrigin] = useState<Origin>("all");
  const [exporting, setExporting] = useState(false);
  const [chartCountry, setChartCountry] = useState<string | null>(null);
  const [chartState, setChartState] = useState<string | null>(null);
  const [tableCountry, setTableCountry] = useState<string | null>(null);
  const [tableState, setTableState] = useState<string | null>(null);

  useEffect(() => {
    let active = true; // ignora a resposta de um mês que já foi trocado

    async function load() {
      setLoading(true);
      setError(null);
      // RPC ainda fora do types.ts gerado: chamada pelo nome, como na tela do Sandbox.
      const rpc = supabase.rpc.bind(supabase) as unknown as (
        fn: string,
        args: object,
      ) => Promise<{ data: unknown; error: { message?: string } | null }>;
      const { data: rpcData, error: rpcError } = await rpc("get_backoffice_report_geolocation", {
        p_reference_month: selectedMonth,
        p_origin: origin,
      });
      if (!active) return;
      if (rpcError || !rpcData) {
        setData(null);
        setError("Não foi possível carregar a geolocalização das visitas.");
      } else {
        setData(rpcData as GeolocationData);
      }
      setLoading(false);
    }

    void load();
    return () => {
      active = false;
    };
  }, [selectedMonth, origin]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const chart = useMemo(
    () => buildCascade(rows, rankForChart, chartCountry, chartState),
    [rows, chartCountry, chartState],
  );
  const table = useMemo(
    () => buildCascade(rows, rankForTable, tableCountry, tableState),
    [rows, tableCountry, tableState],
  );

  const tableMonths = data
    ? Array.from({ length: TABLE_MONTHS }, (_, index) =>
        addMonths(data.reference_month, index - TABLE_MONTHS + 1),
      )
    : [];
  const chartDays = data ? listDays(data.chart_start, data.chart_end) : [];
  const periodLabel = data ? `${formatDay(data.chart_start)} - ${formatDay(data.chart_end)}` : "";

  const chooseChartCountry = (country: string) => {
    setChartCountry(country);
    setChartState(null);
  };
  const chooseTableCountry = (country: string) => {
    setTableCountry(country);
    setTableState(null);
  };

  const renderMonthFilter = (className: string) => (
    <LocationFilter
      label="Mês de referência"
      value={selectedMonth ?? data?.reference_month ?? null}
      options={data ? listMonths(data) : []}
      onChange={setSelectedMonth}
      formatOption={formatMonth}
      className={className}
    />
  );

  /** Monta e baixa o Excel com os dados já carregados, como nos outros relatórios: as três tabelas dos 6 meses. */
  async function handleExport() {
    if (!data) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      const header = tableMonths.map(formatMonth);
      /** Acrescenta uma aba: localização, um número por mês e o total. */
      const add = (name: string, label: string, groups: LocationGroup[]) =>
        XLSX.utils.book_append_sheet(
          book,
          XLSX.utils.aoa_to_sheet([
            [label, ...header, "Total"],
            ...groups.map((g) => [g.name, ...g.monthCounts, sumMonths(g)]),
          ]),
          name,
        );
      add("País", "País", table.countries);
      add("UF", `UF (${table.country ?? "—"})`, table.states);
      add("Município", `Município (${table.state ?? "—"})`, table.cities);
      XLSX.writeFile(book, `Geolocalizacao_${origin === "all" ? "todas" : origin}_${data.reference_month.slice(0, 7)}.xlsx`);
    } catch {
      toast.error("Não foi possível exportar o relatório.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <ReportFrame
      title="Geolocalização"
      description="De onde vêm as visitas ao site, por país, UF e município."
      onBack={onBack}
      onExport={handleExport}
      exporting={exporting}
      ready={Boolean(data)}
      loading={loading}
      filters={
        <>
          {renderMonthFilter("w-full xl:w-[240px]")}
          <Choice label="Origem" value={origin} list={ORIGINS} onChange={setOrigin} />
        </>
      }
    >
      <div className="space-y-10">
        {error && (
          <div className="rounded-none border border-foreground bg-foreground/5 p-3 text-sm text-foreground font-medium">
            {error}
          </div>
        )}

        {/* BLOCO 1: GRÁFICOS DIÁRIOS */}
        <div className="space-y-6">
          <SectionHeader
            icon={CalendarDays}
            title="1. Visitas por dia"
            description="Localizações que somam 70% das visitas do período; o resto fica em Outros."
          />
          <Suspense fallback={<ChartsSkeleton />}>
            <ChartsGeolocationModule
              loading={loading}
              periodLabel={periodLabel}
              days={chartDays.map((day) => `${day.slice(8)}/${day.slice(5, 7)}`)}
              charts={[
                { title: "País", series: toChartSeries(chart.countries, chartDays) },
                {
                  title: "UF",
                  series: toChartSeries(chart.states, chartDays),
                  filter: (
                    <LocationFilter
                      label="País"
                      value={chart.country}
                      options={chart.countryOptions}
                      onChange={chooseChartCountry}
                    />
                  ),
                },
                {
                  title: "Município",
                  series: toChartSeries(chart.cities, chartDays),
                  filter: (
                    <LocationFilter
                      label="UF"
                      value={chart.state}
                      options={chart.stateOptions}
                      onChange={setChartState}
                    />
                  ),
                },
              ]}
            />
          </Suspense>
        </div>

        {/* BLOCO 2: TABELAS MENSAIS */}
        <div className="space-y-6 pt-6">
          <SectionHeader
            icon={Table}
            title="2. Visitas por mês"
            description="Todas as localizações, nos 6 meses até o mês de referência."
          />
          <LocationTable
            title="País"
            columnLabel="País"
            months={tableMonths}
            groups={table.countries}
            loading={loading}
          />
          <LocationTable
            title="UF"
            columnLabel="UF"
            months={tableMonths}
            groups={table.states}
            loading={loading}
            filter={
              <LocationFilter
                label="País"
                value={table.country}
                options={table.countryOptions}
                onChange={chooseTableCountry}
              />
            }
          />
          <LocationTable
            title="Município"
            columnLabel="Município"
            months={tableMonths}
            groups={table.cities}
            loading={loading}
            filter={
              <LocationFilter
                label="UF"
                value={table.state}
                options={table.stateOptions}
                onChange={setTableState}
              />
            }
          />
        </div>
      </div>
    </ReportFrame>
  );
}
