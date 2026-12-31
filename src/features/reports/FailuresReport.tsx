/**
 * @fileoverview Relatório Falhas (Backoffice › Relatórios)
 * @path src/features/reports/FailuresReport.tsx
 *
 * Aberto pelo cartão "Falhas" de /backoffice/reports. Mesma apresentação dos outros relatórios (./report-ui.tsx).
 * Um relatório só, com uma seção por área do sistema. Hoje tem a seção Simulações; cada seção tem os próprios filtros.
 *  1. Simulações: quantidade de falhas por dia, semana ou mês, dividida em Erros, Recusadas e Ignoradas. Filtros: Situação, Produto,
 *     Etapa e Origem. As listas mostram só o que existe nos filtros anteriores.
 *  2. Falhas das simulações: a lista, em páginas, com os mesmos filtros. Não sai no PDF; o Excel leva todas as linhas.
 * Conta: um evento de `simulation_events` vale 1. Erro (failed) = a etapa quebrou; Recusada (refused) = barrada por uma regra nossa;
 * Ignorada (ignored) = aviso sem efeito. O que deu certo e o aviso pendente não entram. Negado e sem ofertas são respostas
 * normais, e não falhas.
 * Os códigos gravados estão em supabase/functions/_shared/simulation-events.ts. Código novo lá precisa de nome aqui: sem ele, o
 * teste relatorio-falhas falha e a tela mostra o código.
 * Período: igual ao dos outros (Dia = o mês; Semana = 30 semanas; Mês = 24 meses).
 * Quem tem perfil viewer vê só as falhas dos parceiros e produtos liberados. Sem parceiro ou sem produto, só admin e manager.
 * Nenhum dado do cliente: a RPC não devolve número da simulação, IP nem o conteúdo gravado.
 *
 * ============================================================================
 * [BANCO] RPC da tela (estrutura em supabase/migrations/20261217210000_baseline.sql)
 * ============================================================================
 * create or replace function public.get_backoffice_report_failures(
 *   p_month date default null, p_period text default 'day', p_status text default null, p_product_id integer default null,
 *   p_step text default null, p_origin text default null, p_limit integer default 15, p_offset integer default 0
 * ) returns jsonb
 * language plpgsql stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   c_tz constant text := 'America/Sao_Paulo';
 *   v_actor record;
 *   v_partners jsonb;
 *   v_products jsonb;
 *   v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
 *   v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
 *   v_result jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     raise exception 'forbidden';
 *   end if;
 *   -- viewer vê só as falhas dos parceiros e produtos liberados; a falha sem parceiro ou sem produto fica fora
 *   if v_actor.role not in ('admin', 'manager') then
 *     v_partners := coalesce(v_actor.allowed_partners, '[]'::jsonb);
 *     v_products := coalesce(v_actor.allowed_products, '[]'::jsonb);
 *   end if;
 *   if p_period is null or p_period not in ('day', 'week', 'month') then
 *     raise exception 'invalid_period';
 *   end if;
 *   if p_status not in ('failed', 'refused', 'ignored') then
 *     raise exception 'invalid_status';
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
 *   -- Falhas do período. O parceiro é o da simulação e, sem ela, o da visita
 *   failures as materialized (
 *     select e.id, e.created_at, (e.created_at at time zone c_tz)::date as day, e.product_id,
 *            -- no Car Equity (7), a tela da simulação se chama "Seu crédito"
 *            case when e.step = 'simulation' and e.product_id = 7 then 'credit' else e.step end as step,
 *            e.event, e.origin, e.reason, e.status, e.error_message
 *       from public.simulation_events e
 *       left join public.simulations s on s.id = e.simulation_id
 *       left join public.visit_updates u on u.id = e.visit_update_id
 *      where e.status in ('failed', 'refused', 'ignored')
 *        and e.created_at >= (select min(bar_start) from bars)::timestamp at time zone c_tz
 *        and e.created_at < ((select max(bar_end) from bars) + 1)::timestamp at time zone c_tz
 *        and (v_partners is null or v_partners ? '*' or v_partners ? coalesce(s.partner_id, u.partner_id)::text)
 *        and (v_products is null or v_products ? '*' or v_products ? e.product_id::text)
 *   ),
 *   -- Só a tabela segue os filtros; o gráfico recebe tudo dividido, e a tela filtra sem nova busca
 *   filtered as (
 *     select f.* from failures f
 *      where (p_status is null or f.status = p_status)
 *        and (p_product_id is null or f.product_id = p_product_id)
 *        and (p_step is null or f.step = p_step)
 *        and (p_origin is null or f.origin = p_origin)
 *   )
 *   select jsonb_build_object(
 *     'month', v_month,
 *     -- meses com falha, da primeira ao atual (lista Mês de referência)
 *     'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date
 *                       from public.simulation_events where status in ('failed', 'refused', 'ignored')),
 *     'current_month', date_trunc('month', now() at time zone c_tz)::date,
 *     'products', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.id), '[]'::jsonb)
 *                    from public.product_types t where t.id in (select f.product_id from failures f)),
 *     -- cada barra: quantidade por situação, produto, etapa e origem
 *     'bars', (select jsonb_agg(jsonb_build_object('start', b.bar_start, 'end', b.bar_end,
 *         'simulations', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
 *             select f.status, f.product_id, f.step, f.origin, count(*) as count
 *               from failures f where f.day between b.bar_start and b.bar_end
 *              group by f.status, f.product_id, f.step, f.origin order by f.status, f.product_id, f.step, f.origin) x)
 *       ) order by b.bar_start) from bars b),
 *     'total', (select count(*) from filtered),
 *     -- página da tabela, da mais recente para a mais antiga; no máximo 1.000 linhas por vez (o Excel busca em partes)
 *     'rows', (select coalesce(jsonb_agg(to_jsonb(x) - 'id' order by x.created_at desc, x.id), '[]'::jsonb) from (
 *         select f.id, f.created_at, f.product_id, f.step, f.event, f.origin, f.reason, f.status, f.error_message
 *           from filtered f order by f.created_at desc, f.id
 *          limit least(greatest(coalesce(p_limit, 15), 1), 1000) offset greatest(coalesce(p_offset, 0), 0)) x)
 *   ) into v_result;
 *   return v_result;
 * end;
 * $function$;
 *
 * comment on function public.get_backoffice_report_failures(date, text, text, integer, text, text, integer, integer) is
 *   'Backoffice: Relatório Falhas (/backoffice/reports) — eventos das simulações com erro, recusados e ignorados: quantidades por dia, semana ou mês e a lista em páginas. Sem dados do cliente. Viewer vê só os parceiros e produtos liberados.';
 *
 * revoke execute on function public.get_backoffice_report_failures(date, text, text, integer, text, text, integer, integer) from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_report_failures(date, text, text, integer, text, text, integer, integer) to authenticated;
 *
 * -- Índice do relatório: antes cobria só failed e refused
 * drop index if exists public.idx_simulation_events_failures;
 * create index idx_simulation_events_failures on public.simulation_events using btree (created_at desc)
 *   where status = any (array['failed'::text, 'refused'::text, 'ignored'::text]);
 * ============================================================================
 *
 * Histórico:
 * - 31/12/2026: criação (v217).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { Ban, ChevronLeft, ChevronRight, CircleX, EyeOff, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { supabase } from "@/integrations/supabase/client";
import { ChartPanel, Choice, MonthSelect, PERIODS, ReportFrame, TRIGGER, monthLabel, number, type Period } from "./report-ui";

/** Situação que entra no relatório: com erro, recusada ou ignorada. */
type FailureStatus = "failed" | "refused" | "ignored";
/** Filtros da seção Simulações; vazio = todos. */
type Filters = { status: FailureStatus | ""; product: string; step: string; origin: string };
/** Quantidade de falhas iguais em situação, produto, etapa e origem. */
type FailureCount = { status: FailureStatus; product_id: number | null; step: string | null; origin: string; count: number };
/** Linha da tabela. */
type FailureRow = Omit<FailureCount, "count"> & { created_at: string; event: string; reason: string | null; error_message: string | null };
/** Resposta da RPC get_backoffice_report_failures; `total` e `rows` já seguem os filtros. */
type ReportData = {
  month: string; first_month: string; current_month: string;
  products: { id: number; name: string }[];
  bars: { start: string; end: string; simulations: FailureCount[] }[];
  total: number; rows: FailureRow[];
};
/** O que define uma busca: mês, período, filtros e a parte da lista. */
type Query = { month: string | null; period: Period; filters: Filters; limit: number; offset: number };

/** Linhas por página da tabela. */
const PAGE_SIZE = 15;
/** Linhas por busca no Excel: o máximo que a RPC devolve de uma vez. */
const EXPORT_SIZE = 1000;
/** Situações, na ordem dos botões e da barra: nome no filtro, nome na linha da tabela, ícone e cor. */
const STATUSES: { key: FailureStatus; label: string; single: string; icon: LucideIcon; color: string }[] = [
  { key: "failed", label: "Erros", single: "Erro", icon: CircleX, color: "hsl(var(--chart-1))" },
  { key: "refused", label: "Recusadas", single: "Recusada", icon: Ban, color: "hsl(var(--chart-4))" },
  { key: "ignored", label: "Ignoradas", single: "Ignorada", icon: EyeOff, color: "hsl(var(--chart-5))" },
];
/** Nome de cada etapa (tela em que o cliente estava). "credit" vem da RPC: é a tela da simulação no Car Equity. */
const STEPS: Record<string, string> = {
  property: "Seu imóvel", simulation: "Simulação", credit: "Seu crédito", offers: "Ofertas", personal_data: "Seus dados",
  after_submit: "Após o envio", page_open: "Abertura da jornada", offer_page: "Página do lote", event_page: "Página do evento",
  offer_list: "Lista de lotes", my_simulations: "Minhas simulações", sign_in: "Entrada pela sbX",
};
/** Nome de cada ação (o que estava sendo feito). */
const ACTIONS: Record<string, string> = {
  simulation_requested: "Pedido da simulação", partner_session: "Abertura da sessão", simulation_result: "Resposta da simulação",
  simulation_saved: "Gravação da simulação", condition_chosen: "Escolha da oferta", proposal_requested: "Pedido da proposta",
  terms_accepted: "Aceite dos termos", proposal_sent: "Envio da proposta", proposal_saved: "Gravação da proposta",
  webhook_received: "Retorno do parceiro", email_queued: "E-mail do cliente", address_lookup: "Consulta do CEP",
  cities_lookup: "Consulta das cidades", offer_lookup: "Consulta da oferta", event_lookup: "Consulta do evento",
  customer_lookup: "Consulta do cadastro",
};
/** Nome de cada origem (quem fez a ação). */
const ORIGINS: Record<string, string> = {
  wallet: "Wallet", fandi: "Fandi", flowcredi: "FlowCredi", viacep: "ViaCEP", ibge: "IBGE", sbx: "sbX",
};
/** Nome de cada motivo. */
const REASONS: Record<string, string> = {
  partner_error: "Erro do parceiro", timeout: "Demorou demais", save_error: "Erro ao gravar", internal_error: "Erro interno",
  validation_error: "Dado fora da regra", access_denied: "Acesso negado", offer_unavailable: "Lote indisponível",
  missing_signature: "Sem assinatura", invalid_signature: "Assinatura falsa", expired: "Fora do prazo",
  invalid_payload: "Conteúdo inválido", simulation_not_found: "Simulação não encontrada", duplicate: "Repetido",
  no_change: "Sem mudança", unsupported_event: "Tipo não usado",
};
/** Títulos da tabela e do Excel. */
const COLUMNS = ["Data", "Produto", "Etapa", "Ação", "Origem", "Motivo", "Situação", "Erro"];
/** Botão pequeno da Situação, como no Funil e em Notificações. */
const SMALL_TOGGLE = "h-9 min-w-0 flex-auto gap-1 rounded-none border-l border-border px-2 text-[11px] font-normal first:border-l-0 @max-[350px]:px-1 @max-[300px]:text-[10px] sm:flex-none xl:h-6 data-[state=on]:bg-[image:var(--gradient-accent)] data-[state=on]:text-white data-[state=on]:hover:text-white";
/** Moldura dos botões pequenos: largura toda no celular. */
const SMALL_GROUP = "flex w-full max-w-full items-stretch gap-0 border border-border bg-card sm:w-fit";
/** Lista pequena (Produto, Etapa e Origem), da altura dos botões da Situação. */
const SMALL_SELECT = `h-9 w-full min-w-0 gap-2 bg-card px-2 shadow-none sm:w-auto xl:h-[26px] ${TRIGGER} text-[11px]`;

/** Nome de um código; código sem nome aparece como veio, e vazio vira "—". */
const nameOf = (names: Record<string, string>, code: string | null) => (code ? (names[code] ?? code) : "—");
/** Data e hora de São Paulo, no formato do Brasil. */
const dateTime = (iso: string, year?: "2-digit" | "numeric") => new Date(iso).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year, hour: "2-digit", minute: "2-digit",
}).replace(",", "");

/**
 * Busca o relatório na RPC get_backoffice_report_failures (SQL no cabeçalho). `month` nulo = mês atual, decidido pelo banco.
 * Em erro, lança uma mensagem genérica, que a tela mostra em toast; o detalhe do banco não aparece para o usuário.
 */
async function fetchReport({ month, period, filters, limit, offset }: Query): Promise<ReportData> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("get_backoffice_report_failures", {
    p_month: month, p_period: period, p_status: filters.status || null, p_product_id: filters.product ? Number(filters.product) : null,
    p_step: filters.step || null, p_origin: filters.origin || null, p_limit: limit, p_offset: offset,
  });
  if (error || !data) throw new Error("Não foi possível carregar o relatório.");
  return data as ReportData;
}

/** Opções de uma lista, sem repetir, em ordem alfabética; o que está vazio não vira opção. */
function optionsOf(items: FailureCount[], code: (item: FailureCount) => string | null, name: (code: string) => string) {
  const codes = [...new Set(items.map(code))].filter((c): c is string => Boolean(c));
  return codes.map((key) => ({ key, label: name(key) })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

/** Código do produto como texto, para as listas; sem produto = nulo. */
const productOf = (item: { product_id: number | null }) => (item.product_id === null ? null : String(item.product_id));
/** Soma as quantidades de uma lista. */
const sum = (items: FailureCount[]) => items.reduce((total, item) => total + item.count, 0);

/** Lista pequena de um filtro. A primeira opção ("Todos os produtos", por exemplo) tira o filtro. */
function FilterSelect({ label, all, value, list, onChange, className = "" }: {
  label: string; all: string; value: string; list: { key: string; label: string }[]; onChange: (value: string) => void; className?: string;
}) {
  return (
    <Select value={value || "all"} onValueChange={(v) => onChange(v === "all" ? "" : v)}>
      <SelectTrigger aria-label={label} className={`${SMALL_SELECT} ${className}`}><SelectValue /></SelectTrigger>
      <SelectContent className="rounded-none">
        <SelectItem value="all" className="text-xs">{all}</SelectItem>
        {list.map((o) => <SelectItem key={o.key} value={o.key} className="text-xs">{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * Tabela das falhas, em páginas, da mais recente para a mais antiga. Fica fora do PDF (`data-no-print`); o Excel leva todas as
 * linhas, com os mesmos filtros.
 */
function FailuresTable({ title, data, rowOf, page, loading, onPage }: {
  title: string; data: ReportData; rowOf: (row: FailureRow) => string[]; page: number; loading: boolean; onPage: (page: number) => void;
}) {
  const first = page * PAGE_SIZE;
  const button = "h-8 rounded-none border-border text-xs text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground";
  return (
    <section data-no-print aria-busy={loading} className="min-w-0 border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">Do mais recente para o mais antigo.</p>
      {data.total === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">Nenhuma falha no período.</p> : (
        <div className={loading ? "opacity-50" : ""}>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  {COLUMNS.map((c) => <th key={c} className="whitespace-nowrap py-2 pr-4 font-medium">{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, i) => (
                  <tr key={`${row.created_at}-${first + i}`} className="border-b border-border align-top text-foreground">
                    {rowOf(row).map((text, c) => (
                      <td key={COLUMNS[c]} className={`py-1.5 pr-4 ${c === COLUMNS.length - 1 ? "min-w-[220px] break-words" : "whitespace-nowrap"}`}>{text}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>{data.rows.length > 0 ? `${number(first + 1)} a ${number(first + data.rows.length)} de ${number(data.total)}` : "Nenhum resultado"}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0 || loading} className={button}>
                <ChevronLeft className="mr-1 h-3.5 w-3.5" />Anterior
              </Button>
              <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={first + PAGE_SIZE >= data.total || loading} className={button}>
                Próxima<ChevronRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Tela do relatório Falhas, aberta pelo cartão de /backoffice/reports; `onBack` volta para os cartões.
 * Mês e Período valem para o relatório inteiro; Situação, Produto, Etapa e Origem, só para a seção Simulações.
 * O gráfico já tem as quantidades divididas e muda na hora com os filtros; a tabela busca a página no banco.
 * Se um filtro muda antes de a resposta chegar, a resposta antiga é descartada.
 */
export function FailuresReport({ onBack }: { onBack: () => void }) {
  const [month, setMonth] = useState<string | null>(null); // null = mês atual, até a primeira resposta
  const [period, setPeriod] = useState<Period>("day");
  const [chosen, setChosen] = useState<Filters>({ status: "", product: "", step: "", origin: "" });
  const [page, setPage] = useState(0);
  /** Resposta com o mês e o período que a geraram: os títulos acompanham os números. */
  const [report, setReport] = useState<{ data: ReportData; month: string | null; period: Period } | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const data = report?.data;
  const products = Object.fromEntries((data?.products ?? []).map((p) => [String(p.id), p.name]));
  const items = data?.bars.flatMap((b) => b.simulations) ?? [];

  // Cada lista mostra só o que existe com os filtros antes dela; a opção que some volta para "Todas"
  const inStatus = items.filter((i) => !chosen.status || i.status === chosen.status);
  const productList = optionsOf(inStatus, productOf, (code) => nameOf(products, code));
  const product = productList.some((o) => o.key === chosen.product) ? chosen.product : "";
  const inProduct = inStatus.filter((i) => !product || productOf(i) === product);
  const stepList = optionsOf(inProduct, (i) => i.step, (code) => nameOf(STEPS, code));
  const step = stepList.some((o) => o.key === chosen.step) ? chosen.step : "";
  const originList = optionsOf(inProduct.filter((i) => !step || i.step === step), (i) => i.origin, (code) => nameOf(ORIGINS, code));
  const origin = originList.some((o) => o.key === chosen.origin) ? chosen.origin : "";
  const { status } = chosen;

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchReport({ month, period, filters: { status, product, step, origin }, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((next) => { if (active) setReport({ data: next, month, period }); })
      .catch((caught: Error) => { if (active) { setReport(null); toast.error(caught.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, period, status, product, step, origin, page]);

  /** Muda os filtros da seção e volta para a primeira página. */
  const filter = (next: Partial<Filters>) => { setChosen({ status, product, step, origin, ...next }); setPage(0); };

  const refMonth = data ? monthLabel(data.month) : "";
  const range = report?.period === "month" ? `até 24 meses, terminando em ${refMonth}` : report?.period === "week" ? `até 30 semanas, terminando em ${refMonth}` : refMonth;
  /** O item entra com Produto, Etapa e Origem escolhidos? A Situação fica de fora: a linha de cima mostra todas. */
  const matches = (i: FailureCount) => (!product || productOf(i) === product) && (!step || i.step === step) && (!origin || i.origin === origin);
  const shown = items.filter(matches);
  const series = STATUSES.filter((s) => !status || s.key === status);
  const chart = (data?.bars ?? []).map((b) => {
    const by = Object.fromEntries(series.map((s) => [s.key, sum(b.simulations.filter((i) => i.status === s.key && matches(i)))]));
    return { start: b.start, end: b.end, by, total: Object.values(by).reduce((total, n) => total + n, 0) };
  });
  /** Colunas de uma linha, com a data já pronta. */
  const cells = (row: FailureRow, date: string, names: Record<string, string>) => [
    date, nameOf(names, productOf(row)), nameOf(STEPS, row.step), nameOf(ACTIONS, row.event), nameOf(ORIGINS, row.origin),
    nameOf(REASONS, row.reason), STATUSES.find((s) => s.key === row.status)?.single ?? row.status, row.error_message ?? "—",
  ];

  /** Busca todas as linhas da tabela, em partes, com os filtros da tela, e baixa o Excel. */
  async function handleExport() {
    if (!report || !data) return;
    setExporting(true);
    try {
      const rows: string[][] = [];
      for (let offset = 0, total = 1; offset < total; offset += EXPORT_SIZE) {
        const part = await fetchReport({ month, period, filters: { status, product, step, origin }, limit: EXPORT_SIZE, offset });
        const names = Object.fromEntries(part.products.map((p) => [String(p.id), p.name]));
        total = part.total;
        rows.push(...part.rows.map((row) => cells(row, dateTime(row.created_at, "numeric"), names)));
      }
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([COLUMNS, ...rows]), "Simulações");
      XLSX.writeFile(book, `Falhas_${data.month.slice(0, 7)}.xlsx`);
    } catch {
      toast.error("Não foi possível exportar o relatório.");
    } finally {
      setExporting(false);
    }
  }

  const filters = (
    <>
      <MonthSelect value={month} report={data} onChange={(next) => { setMonth(next); setPage(0); }} />
      <Choice label="Período" value={period} list={PERIODS} onChange={(next) => { setPeriod(next); setPage(0); }} />
    </>
  );

  return (
    <ReportFrame
      title="Falhas" description="O que deu errado e por quê, por área do sistema." onBack={onBack}
      onExport={handleExport} exporting={exporting} ready={Boolean(report)} loading={loading} filters={filters}
    >
      {report && data && (
        <div className="space-y-4">
          <div className={report.month !== month || report.period !== period ? "opacity-50" : ""}>
            <ChartPanel
              title={`Simulações · ${range}`} empty="Nenhuma falha no período." bars={chart} period={report.period}
              categories={series.map((s) => ({ key: s.key, label: s.label, color: s.color }))}
              controls={(
                <>
                  <p className="text-xs text-muted-foreground">
                    Total: <b className="font-semibold text-foreground">{number(sum(shown))}</b>
                    {STATUSES.map((s) => <span key={s.key}> · {s.label}: <b className="font-semibold text-foreground">{number(sum(shown.filter((i) => i.status === s.key)))}</b></span>)}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 @container">
                    <ToggleGroup type="single" value={status || "all"} onValueChange={(v) => v && filter({ status: v === "all" ? "" : (v as FailureStatus) })} aria-label="Situação" className={SMALL_GROUP}>
                      <ToggleGroupItem value="all" className={SMALL_TOGGLE}>Todas</ToggleGroupItem>
                      {STATUSES.map((s) => (
                        <ToggleGroupItem key={s.key} value={s.key} title={s.label} className={SMALL_TOGGLE}>
                          <s.icon className="h-3 w-3 shrink-0 @max-[290px]:hidden" strokeWidth={1.5} />{s.label}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                      <FilterSelect label="Produto" all="Todos os produtos" value={product} list={productList} onChange={(v) => filter({ product: v })} className="col-span-2" />
                      <FilterSelect label="Etapa" all="Todas as etapas" value={step} list={stepList} onChange={(v) => filter({ step: v })} />
                      <FilterSelect label="Origem" all="Todas as origens" value={origin} list={originList} onChange={(v) => filter({ origin: v })} />
                    </div>
                  </div>
                </>
              )}
            />
          </div>
          <FailuresTable
            title={`Falhas das simulações · ${range}`} data={data} page={page} loading={loading} onPage={setPage}
            rowOf={(row) => cells(row, dateTime(row.created_at, report.period === "day" ? undefined : "2-digit"), products)}
          />
        </div>
      )}
    </ReportFrame>
  );
}
