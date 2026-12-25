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
 * ============================================================================
 * [BANCO] RPC da tela (estrutura em supabase/migrations/20261217210000_baseline.sql)
 * ============================================================================
 * create or replace function public.get_backoffice_report_publications(
 *   p_month date default null, p_view text default 'offers', p_category text default 'carros,caminhoes,imoveis', p_period text default 'day'
 * ) returns jsonb
 * language plpgsql stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   c_tz constant text := 'America/Sao_Paulo';
 *   c_no_live constant jsonb := '{"live":0,"live_by":{},"live_ok":0,"live_ok_by":{},"live_error":0,"live_error_by":{}}';
 *   v_actor record;
 *   v_partners jsonb;
 *   v_products jsonb;
 *   v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
 *   v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
 *   v_keys text[] := string_to_array(p_category, ',');
 *   v_categories integer[];
 *   v_result jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     raise exception 'forbidden';
 *   end if;
 *   -- viewer vê só as simulações dos parceiros e produtos liberados, como no Dashboard
 *   if v_actor.role not in ('admin', 'manager') then
 *     v_partners := v_actor.allowed_partners;
 *     v_products := v_actor.allowed_products;
 *   end if;
 *   if p_view is null or p_view not in ('offers', 'events') then
 *     raise exception 'invalid_view';
 *   end if;
 *   if p_period is null or p_period not in ('day', 'week', 'month') then
 *     raise exception 'invalid_period';
 *   end if;
 *   -- Busca do Screening (search_key) → categoria da Superbid (category_types), que é a da simulação
 *   -- p_category aceita uma ou mais, separadas por vírgula
 *   select array_agg(case k when 'carros' then 10 when 'caminhoes' then 11 when 'imoveis' then 13 end)
 *     into v_categories from unnest(v_keys) k;
 *   if v_categories is null or array_position(v_categories, null) is not null then
 *     raise exception 'invalid_category';
 *   end if;
 *
 *   with bars as (
 *     -- dia: o mês; semana: 30 semanas (segunda a domingo) até a última do mês, ou até a atual; mês: 24 meses até o escolhido
 *     select g::date as bar_start,
 *            case p_period when 'day' then g::date when 'week' then g::date + 6
 *                 else (g + interval '1 month')::date - 1 end as bar_end
 *       from generate_series(
 *         case p_period when 'day' then v_month::timestamp when 'week' then v_last_week - interval '29 weeks'
 *              else v_month::timestamp - interval '23 months' end,
 *         case p_period when 'month' then v_month::timestamp when 'week' then v_last_week
 *              else v_month::timestamp + interval '1 month' - interval '1 day' end,
 *         case p_period when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end
 *       ) g
 *   ),
 *   marks as (
 *     select u.screening_offer_id, u.operation, u.created_at,
 *            count(*) filter (where u.operation = 'DISABLE') over (
 *              partition by u.screening_offer_id order by u.created_at, u.id
 *              rows between unbounded preceding and 1 preceding) as segment
 *       from public.screening_offer_updates u
 *      where (u.operation = 'ENABLE' and u.status in ('enabled', 'enabled_error')) or u.operation = 'DISABLE'
 *   ),
 *   segments as (
 *     select screening_offer_id,
 *            min(created_at) filter (where operation = 'ENABLE') as entered_at,
 *            max(created_at) filter (where operation = 'DISABLE') as disabled_at
 *       from marks group by screening_offer_id, segment
 *   ),
 *   live as (
 *     select case p_view when 'offers' then o.offer_id else o.event_id end as code, q.search_key as category,
 *            -- OK = tag de financiamento e "Aceita financiamento" = Sim na última leitura do Screening; faltando um = erro
 *            coalesce((o.offer_data->'financing'->>'keyword')::boolean and (o.offer_data->'financing'->>'accepts')::boolean,
 *                     o.status = 'enabled') as is_ok,
 *            (s.entered_at at time zone c_tz)::date as first_day,
 *            (least(s.disabled_at,
 *                   case when o.closed_at >= s.entered_at then o.closed_at end,
 *                   case when o.end_date >= s.entered_at then o.end_date end,
 *                   now()) at time zone c_tz)::date as last_day
 *       from segments s
 *       join public.screening_offers o on o.id = s.screening_offer_id
 *       join public.screening_searches q on q.id = o.search_id
 *      where s.entered_at is not null and q.search_key = any (v_keys)
 *   ),
 *   -- por barra: total (live), OK (live_ok) e erro (live_error). O código conta uma vez em cada um e,
 *   -- com ofertas em mais de uma categoria, entra numa só, para a soma das partes ser o total
 *   live_codes as (
 *     select b.bar_start, k.kind, l.code, min(l.category) as category
 *       from bars b
 *       join live l on l.first_day <= b.bar_end and l.last_day >= b.bar_start
 *       cross join lateral (values ('live'), (case when l.is_ok then 'live_ok' else 'live_error' end)) k(kind)
 *      where l.code is not null
 *      group by b.bar_start, k.kind, l.code
 *   ),
 *   live_counts as (
 *     select x.bar_start, x.kind, sum(x.n) as total, jsonb_object_agg(x.category, x.n) as by_category
 *       from (select bar_start, kind, category, count(*) as n from live_codes group by bar_start, kind, category) x
 *      group by x.bar_start, x.kind
 *   ),
 *   simulated as (
 *     select case p_view when 'offers' then nullif(so.offer_id, '') else nullif(so.event_id, '') end as code,
 *            case so.category_id when 10 then 'carros' when 11 then 'caminhoes' when 13 then 'imoveis' end as category,
 *            so.offer_description, so.event_description, si.created_at,
 *            (si.created_at at time zone c_tz)::date as day
 *       from public.simulations si
 *       join public.simulation_offers so on so.simulation_id = si.id
 *      where so.category_id = any (v_categories)
 *        and si.created_at >= (select min(bar_start) from bars)::timestamp at time zone c_tz
 *        and si.created_at < ((select max(bar_end) from bars) + 1)::timestamp at time zone c_tz
 *        and (v_partners is null or v_partners ? '*' or v_partners ? si.partner_id::text)
 *        and (v_products is null or v_products ? '*' or v_products ? si.product_id::text)
 *   )
 *   select jsonb_build_object(
 *     'month', v_month,
 *     -- meses com publicação, do primeiro ao atual (lista Mês de referência)
 *     'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date
 *                       from public.screening_offer_updates where operation = 'ENABLE'),
 *     'current_month', date_trunc('month', now() at time zone c_tz)::date,
 *     'bars', (select jsonb_agg(c_no_live || coalesce((select jsonb_object_agg(lc.kind, lc.total) || jsonb_object_agg(lc.kind || '_by', lc.by_category)
 *                                                  from live_counts lc where lc.bar_start = b.bar_start), '{}'::jsonb) || jsonb_build_object(
 *         'start', b.bar_start, 'end', b.bar_end,
 *         'simulated', (select count(distinct m.code) from simulated m where m.day between b.bar_start and b.bar_end),
 *         -- partes da barra, por categoria
 *         'simulated_by', (select coalesce(jsonb_object_agg(c.category, c.n), '{}'::jsonb) from (
 *             select f.category, count(*) as n from (
 *               select m.code, min(m.category) as category from simulated m
 *                where m.code is not null and m.day between b.bar_start and b.bar_end group by m.code
 *             ) f group by f.category) c)
 *       ) order by b.bar_start) from bars b),
 *     'top', coalesce((select jsonb_agg(jsonb_build_object(
 *         'code', t.code, 'offer', t.offer, 'event', t.event, 'simulations', t.simulations
 *       ) order by t.simulations desc, t.code)
 *       from (
 *         select code, count(*) as simulations,
 *                case p_view when 'offers' then (array_agg(offer_description order by created_at desc))[1] end as offer,
 *                (array_agg(event_description order by created_at desc))[1] as event
 *           from simulated where code is not null group by code
 *       ) t), '[]'::jsonb)
 *   ) into v_result;
 *   return v_result;
 * end;
 * $$;
 *
 * comment on function public.get_backoffice_report_publications(date, text, text, text) is
 *   'Relatório Publicações (/backoffice/reports): ofertas ou eventos no ar e com simulação por dia, semana ou mês, e a lista das mais simuladas.';
 *
 * revoke all on function public.get_backoffice_report_publications(date, text, text, text) from public, anon;
 * grant execute on function public.get_backoffice_report_publications(date, text, text, text) to authenticated;
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 * - 25/12/2026: SQL da RPC get_backoffice_report_publications vem para este arquivo; antes estava na rota (v104).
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

/**
 * Busca o relatório na RPC get_backoffice_report_publications (SQL no cabeçalho).
 * `month` nulo = mês atual, decidido pelo banco. As categorias marcadas vão numa lista separada por vírgula.
 * Em erro, lança uma mensagem genérica, que a tela mostra em toast; o detalhe do banco não aparece para o usuário.
 */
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

/**
 * Tela do relatório Publicações, aberta pelo cartão de /backoffice/reports; `onBack` volta para os cartões.
 * Mês, Ver, Categoria e Período buscam de novo no banco. Situação só troca o número do gráfico "no ar", e "Mostrar" só
 * limita as linhas da lista: os dois usam o que já foi carregado.
 * Se um filtro muda antes de a resposta chegar, a resposta antiga é descartada.
 * O Excel traz Total, OK e Erro e a lista inteira, sem depender de Situação nem de "Mostrar".
 */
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
