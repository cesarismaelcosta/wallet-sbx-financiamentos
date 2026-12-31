/**
 * @fileoverview Relatório Notificações (Backoffice › Relatórios)
 * @path src/features/reports/NotificationsReport.tsx
 *
 * Aberto pelo cartão "Notificações" de /backoffice/reports. Mesma apresentação do Funil (./report-ui.tsx).
 *  1. Transacional: e-mails da simulação. Botões: Todos (barra dividida pelos grupos) ou um grupo de produto; com um grupo
 *     escolhido, aparece o segundo nível, com os produtos dele que tiveram e-mail, todos marcados. Cartão não tem segundo nível.
 *  2. Alerta: e-mails de aviso à equipe. Botões: Todos ou um tipo (Acesso, Integração, Operação, Segurança).
 *  3. Screening: e-mails do Screening. Externo = algum destinatário fora dos domínios ativos do cadastro Domínios.
 *  4. Motivos dos alertas: tabela por tipo e motivo, com tipo e período próprios.
 * Conta: um e-mail vale 1, mesmo com vários destinatários. Enviada = está em notifications. Erro = esgotou as tentativas de
 * envio (dead_letter em notification_outbox). O que ainda está na fila não entra.
 * Alerta de antes dos tipos (23/12/2026): tipo e motivo vêm do assunto, na RPC.
 * Período: igual ao do Funil (Dia = o mês; Semana = 30 semanas; Mês = 24 meses).
 * Quem tem perfil viewer vê só o Transacional dos parceiros e produtos liberados.
 *
 * ============================================================================
 * [BANCO] RPC da tela (estrutura em supabase/migrations/20261217210000_baseline.sql)
 * ============================================================================
 * create or replace function public.get_backoffice_report_notifications(
 *   p_month date default null, p_period text default 'day', p_alert_from date default null, p_alert_to date default null
 * ) returns jsonb
 * language plpgsql stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   c_tz constant text := 'America/Sao_Paulo';
 *   v_actor record;
 *   v_partners jsonb;
 *   v_products jsonb;
 *   v_full boolean;
 *   v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
 *   v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
 *   v_result jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     raise exception 'forbidden';
 *   end if;
 *   -- viewer vê só os e-mails de simulação dos parceiros e produtos liberados, sem alerta nem Screening
 *   v_full := v_actor.role in ('admin', 'manager');
 *   if not v_full then
 *     v_partners := v_actor.allowed_partners;
 *     v_products := v_actor.allowed_products;
 *   end if;
 *   if p_period is null or p_period not in ('day', 'week', 'month') then
 *     raise exception 'invalid_period';
 *   end if;
 *   if p_alert_from > p_alert_to then
 *     raise exception 'invalid_range';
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
 *   -- Produtos (product_types) de cada grupo: os do Funil e o Cartão de Crédito (8)
 *   product_groups as (
 *     select t.id as product_id, t.name, x.grp
 *       from (values (2, 'vehicles'), (3, 'vehicles'), (4, 'vehicles'), (5, 'vehicles'),
 *                    (1, 'realestate'), (6, 'realestate'), (7, 'realestate'),
 *                    (8, 'card'), (9, 'insurance'), (10, 'insurance')) x(id, grp)
 *       join public.product_types t on t.id = x.id
 *   ),
 *   -- Uma linha por e-mail, mesmo com vários destinatários: enviado (notifications) ou com as tentativas esgotadas
 *   -- (notification_outbox, dead_letter). O que ainda está na fila não entra
 *   emails as (
 *     select n.context_type, (n.created_at at time zone c_tz)::date as day, false as failed,
 *            n.simulation_id, n.template_slug, n.recipient, n.subject, n.raw_payload
 *       from public.notifications n
 *     union all
 *     select o.context_type, (o.created_at at time zone c_tz)::date, true,
 *            o.simulation_id, o.template_slug, o.recipient, o.subject, o.raw_payload
 *       from public.notification_outbox o
 *      where o.status = 'dead_letter'
 *   ),
 *   -- Transacional: e-mail da simulação. Simulação apagada ou sem produto: vale o produto gravado no e-mail e, sem ele, o grupo
 *   -- vem do modelo do e-mail
 *   transactional as (
 *     select e.day, e.failed, g.product_id,
 *            coalesce(g.grp, case when e.template_slug like 'fandi-%' then 'vehicles' when e.template_slug like 'flowcredi-%' then 'realestate'
 *                                 when e.template_slug = 'simulation-result' then 'card' else 'other' end) as grp
 *       from emails e
 *       left join public.simulations s on s.id = e.simulation_id
 *       left join product_groups g on g.product_id::text = coalesce(s.product_id::text, e.raw_payload ->> 'product_id')
 *      where e.context_type in ('SIMULATION', 'VISIT')
 *        and e.day between (select min(bar_start) from bars) and (select max(bar_end) from bars)
 *        and (v_partners is null or v_partners ? '*' or v_partners ? s.partner_id::text)
 *        and (v_products is null or v_products ? '*' or v_products ? s.product_id::text)
 *   ),
 *   -- Alerta: tipo e motivo gravados no envio (alert_group e alert_key, chaves do catálogo de alertas). E-mail de antes dos tipos:
 *   -- os dois vêm do assunto e, quando ele é genérico, da mensagem, pela mesma regra dos alertas de hoje (gateAlertKey)
 *   alerts as materialized (
 *     select e.day, e.failed,
 *            coalesce(e.raw_payload ->> 'alert_group', case
 *              when e.context_type = 'BACKOFFICE_ACCESS' then 'ACCESS'
 *              when k.reason in ('gate_integration_error', 'offer_search_error', 'email_dead_letter') then 'INTEGRATION'
 *              when k.reason in ('gate_offer_error', 'fandi_model_code') then 'OPERATION'
 *              when k.reason = 'gate_session_expired' then 'SECURITY'
 *              else 'NONE' end) as type,
 *            k.reason
 *       from emails e
 *       cross join lateral (select coalesce(e.raw_payload ->> 'alert_key', case
 *              when e.context_type = 'BACKOFFICE_ACCESS' then 'backoffice_access'   -- pedido, liberação ou recusa de acesso
 *              when e.subject like '%Código do modelo%' then 'fandi_model_code'
 *              when e.subject like 'Erro na Busca%' then 'offer_search_error'
 *              when e.subject like '%Dead Letter%' then 'email_dead_letter'
 *              when e.subject like '%SESSION_EXPIRED%' then 'gate_session_expired'
 *              when e.subject like '%OFFER_NOT_FOUND%' or e.raw_payload ->> 'message' like 'Oferta não encontrada%' then 'gate_offer_error'
 *              when e.subject like 'Erro de Jornada%' or e.subject like 'Alerta de Erro no Gateway%' then 'gate_integration_error'
 *              else 'other' end) as reason) k
 *      where v_full and e.context_type in ('SYSTEM_ERROR', 'BACKOFFICE_ACCESS')
 *   ),
 *   -- Screening: Externo quando algum destinatário não é de um domínio ativo do cadastro Domínios
 *   screening as (
 *     select e.day, e.failed,
 *            case when exists (
 *              select 1 from unnest(string_to_array(e.recipient, ';')) r(email)
 *               where btrim(r.email) <> ''
 *                 and not exists (select 1 from public.allowed_email_domains d
 *                                  where d.is_active and lower(btrim(d.domain)) = lower(split_part(btrim(r.email), '@', 2)))
 *            ) then 'external' else 'internal' end as audience
 *       from emails e
 *      where v_full and e.context_type = 'SCREENING'
 *        and e.day between (select min(bar_start) from bars) and (select max(bar_end) from bars)
 *   )
 *   select jsonb_build_object(
 *     'month', v_month,
 *     -- meses com e-mail, do primeiro ao atual (lista Mês de referência)
 *     'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date from public.notifications),
 *     'current_month', date_trunc('month', now() at time zone c_tz)::date,
 *     -- false = viewer: a tela mostra só o Transacional
 *     'full_access', v_full,
 *     'products', coalesce((select jsonb_agg(jsonb_build_object('id', g.product_id, 'name', g.name, 'group', g.grp) order by g.product_id)
 *                             from product_groups g
 *                            where v_products is null or v_products ? '*' or v_products ? g.product_id::text), '[]'::jsonb),
 *     -- cada barra: quantidade enviada e com erro, por produto, tipo de alerta e destino do Screening
 *     'bars', (select jsonb_agg(jsonb_build_object('start', b.bar_start, 'end', b.bar_end,
 *         'transactional', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
 *             select t.grp as "group", t.product_id, count(*) filter (where not t.failed) as sent, count(*) filter (where t.failed) as failed
 *               from transactional t where t.day between b.bar_start and b.bar_end group by t.grp, t.product_id order by t.grp, t.product_id) x),
 *         'alerts', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
 *             select a.type, count(*) filter (where not a.failed) as sent, count(*) filter (where a.failed) as failed
 *               from alerts a where a.day between b.bar_start and b.bar_end group by a.type order by a.type) x),
 *         'screening', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
 *             select s.audience, count(*) filter (where not s.failed) as sent, count(*) filter (where s.failed) as failed
 *               from screening s where s.day between b.bar_start and b.bar_end group by s.audience order by s.audience) x)
 *       ) order by b.bar_start) from bars b),
 *     -- motivos dos alertas no período do quadro (nulo = desde o primeiro, ou até o último)
 *     'reasons', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
 *         select a.type, a.reason, count(*) filter (where not a.failed) as sent, count(*) filter (where a.failed) as failed
 *           from alerts a
 *          where (p_alert_from is null or a.day >= p_alert_from) and (p_alert_to is null or a.day <= p_alert_to)
 *          group by a.type, a.reason order by a.type, a.reason) x)
 *   ) into v_result;
 *   return v_result;
 * end;
 * $function$;
 *
 * comment on function public.get_backoffice_report_notifications(date, text, date, date) is
 *   'Backoffice: Relatório Notificações (/backoffice/reports) — e-mails enviados e com erro: transacionais por produto, alertas por tipo e motivo e Screening interno e externo, por dia, semana ou mês. Só contagens.';
 *
 * revoke all on function public.get_backoffice_report_notifications(date, text, date, date) from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_report_notifications(date, text, date, date) to authenticated;
 * ============================================================================
 *
 * Histórico:
 * - 30/12/2026: simulação apagada ou sem produto usa o produto gravado no e-mail (v206).
 * - 30/12/2026: criação (v202).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState, type ReactNode } from "react";
import { Building2, Car, ChevronDown, Filter, House, Tractor, Truck, type LucideIcon } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { ptBR } from "react-day-picker/locale";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIsMobile } from "@/hooks/use-mobile";
import { supabase } from "@/integrations/supabase/client";
import { ALERTS, ALERT_GROUPS } from "../../../supabase/functions/_shared/alert-catalog";
import {
  ChartPanel, Choice, FILTER_LABEL, MonthSelect, PERIODS, ReportFrame, TOGGLE, TOGGLE_GROUP, dayMonth, monthLabel, number,
  type ChartSeries, type Period,
} from "./report-ui";

/** Quantidade de e-mails enviados e com erro (tentativas esgotadas). */
type Counts = { sent: number; failed: number };
/** Situação escolhida no filtro. */
type Situation = "total" | "sent" | "failed";
/** Período do quadro Motivos dos alertas: últimos dias, tudo ou as datas do calendário. */
type AlertPeriod = "7" | "15" | "30" | "all" | "custom";
/** Resposta da RPC get_backoffice_report_notifications. `full_access` falso = viewer: só o Transacional. */
type ReportData = {
  month: string; first_month: string; current_month: string; full_access: boolean;
  products: { id: number; name: string; group: string }[];
  bars: {
    start: string; end: string;
    transactional: (Counts & { group: string; product_id: number | null })[];
    alerts: (Counts & { type: string })[];
    screening: (Counts & { audience: string })[];
  }[];
  reasons: (Counts & { type: string; reason: string })[];
};
/** Quantidade já com o grupo e a parte da barra (`part`) a que pertence; em Transacional, a parte é o produto. */
type Item = Counts & { group: string; part: string };
/** Barra de um quadro, com as quantidades do dia, da semana ou do mês. */
type PanelBar = { start: string; end: string; items: Item[] };
/** Grupo de um quadro. `onlyWithData`: só aparece quando há e-mail, e só na legenda, sem botão. */
type Group = { key: string; label: string; onlyWithData?: boolean };
/** Produto no segundo nível de botões. */
type Part = { key: string; label: string; icon?: LucideIcon };

/** Opções do filtro Situação. */
const SITUATIONS: { key: Situation; label: string }[] = [{ key: "total", label: "Total" }, { key: "sent", label: "Enviadas" }, { key: "failed", label: "Erro" }];
/** Grupos do Transacional; os produtos de cada um estão na RPC. */
const TRANSACTIONAL: Group[] = [
  { key: "vehicles", label: "Carros e Caminhões" }, { key: "realestate", label: "Imobiliário e Equity" }, { key: "card", label: "Cartão" },
  { key: "insurance", label: "Seguros", onlyWithData: true }, { key: "other", label: "Outros", onlyWithData: true },
];
/** Tipos de alerta, do catálogo de alertas; "Sem tipo" é o alerta que não dá para classificar. */
const ALERT_TYPES: Group[] = [
  ...Object.entries(ALERT_GROUPS).map(([key, group]) => ({ key, label: group.label })),
  { key: "NONE", label: "Sem tipo", onlyWithData: true },
];
/** Destino do e-mail do Screening; quem é interno vem do cadastro Domínios (allowed_email_domains). */
const AUDIENCES: Group[] = [{ key: "internal", label: "Interno" }, { key: "external", label: "Externo" }];
/** Nome dos motivos que não estão no catálogo de alertas: os que saíram dele e o e-mail de acesso ao backoffice. */
const OTHER_REASONS: Record<string, string> = {
  backoffice_access: "Acesso ao backoffice: pedido, liberação ou recusa",
  fandi_callback_refused: "Fandi: retorno recusado",
  fandi_model_code: "Fandi: código do modelo Fipe ou Molicar inválido",
};
/** Ícone de cada produto (product_types.id), os mesmos do Funil. */
const PRODUCT_ICONS: Record<number, LucideIcon> = { 1: Building2, 2: Car, 3: Tractor, 4: Tractor, 5: Truck, 6: House, 7: Car };
/** Cores das partes da barra, na ordem em que aparecem; as mesmas do Funil. */
const COLORS = ["hsl(var(--chart-1))", "hsl(var(--chart-3))", "hsl(var(--chart-4))", "hsl(var(--chart-2))", "hsl(var(--chart-5))"];
/** Opções prontas do período dos motivos, iguais às do Dashboard. */
const ALERT_PERIODS: { key: Exclude<AlertPeriod, "custom">; label: string; short: string }[] = [
  { key: "7", label: "Últimos 7 dias", short: "7 dias" }, { key: "15", label: "Últimos 15 dias", short: "15 dias" },
  { key: "30", label: "Últimos 30 dias", short: "30 dias" }, { key: "all", label: "Todo o período", short: "Tudo" },
];
/** Máximo de dias entre o início e o fim no calendário, como no Dashboard. */
const MAX_RANGE_DAYS = 30;
/** Botão pequeno dos quadros, como no Funil; no celular o nome quebra em duas linhas em vez de ser cortado. */
const SMALL_TOGGLE = "h-auto min-h-9 min-w-0 gap-1 whitespace-normal rounded-none border-l border-border px-2 py-1 text-[11px] font-normal leading-tight first:border-l-0 @max-[230px]:px-1 @max-[230px]:text-[10px] xl:h-6 xl:min-h-0 xl:py-0 data-[state=on]:bg-[image:var(--gradient-accent)] data-[state=on]:text-white data-[state=on]:hover:text-white";
/** Moldura dos botões pequenos. */
const SMALL_GROUP = "flex w-fit max-w-full items-stretch gap-0 border border-border bg-card";

/** Nome curto do produto: "Fin. Carros" → "Carros". */
const shortName = (name: string) => name.replace(/^(Fin\.|Seguro)\s+/, "");
/** Quantidade de um item na situação escolhida; Total é a soma de enviadas e com erro. */
const amount = (item: Counts, situation: Situation) => (situation === "total" ? item.sent + item.failed : item[situation]);
/** Soma os itens na situação escolhida. */
const sum = (items: Counts[], situation: Situation) => items.reduce((total, item) => total + amount(item, situation), 0);
/** Quanto `a` representa de `b`, em texto (ex.: "37,5%"). Sem base (`b` = 0), mostra "—". */
const percent = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—");
/** Nome do motivo na tabela e no Excel: o do catálogo de alertas ou o da lista OTHER_REASONS. */
const reasonLabel = (key: string) => (key in ALERTS ? ALERTS[key as keyof typeof ALERTS].name : (OTHER_REASONS[key] ?? "Outro"));
/** Nome de um grupo pela chave. */
const labelOf = (groups: Group[], key: string) => groups.find((g) => g.key === key)?.label ?? "Outros";
/** Soma dias a uma data AAAA-MM-DD, em UTC, para o fuso do navegador não mudar o dia. */
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** Dia escolhido no calendário (hora do navegador) em AAAA-MM-DD. */
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Chave do produto nas barras; sem produto na simulação nem no e-mail, fica em "Sem produto". */
const productKey = (group: string, id: number | null) => `${group}-${id ?? "none"}`;

/** Primeiro e último dia do quadro Motivos dos alertas, no horário de São Paulo; nulos = todo o período. */
function alertRange(period: AlertPeriod, range: DateRange | undefined): { from: string | null; to: string | null } {
  if (period === "all") return { from: null, to: null };
  if (period === "custom") {
    const from = range?.from ? isoDay(range.from) : null;
    return { from, to: range?.to ? isoDay(range.to) : from };
  }
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return { from: addDays(today, 1 - Number(period)), to: today };
}

/**
 * Busca o relatório na RPC get_backoffice_report_notifications (SQL no cabeçalho), que devolve só contagens.
 * `month` nulo = mês atual, decidido pelo banco. `from` e `to` valem só para os motivos dos alertas.
 * Em erro, lança uma mensagem genérica, que a tela mostra em toast; o detalhe do banco não aparece para o usuário.
 */
async function fetchReport(month: string | null, period: Period, from: string | null, to: string | null): Promise<ReportData> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("get_backoffice_report_notifications", { p_month: month, p_period: period, p_alert_from: from, p_alert_to: to });
  if (error || !data) throw new Error("Não foi possível carregar o relatório.");
  return data as ReportData;
}

/** Opções marcadas. Guarda só as desmarcadas: a que aparece em outro período entra marcada; se só sobrar desmarcada, valem todas. */
function useMarked(all: string[]) {
  const [hidden, setHidden] = useState<string[]>([]);
  const visible = all.filter((key) => !hidden.includes(key));
  /** Recebe as que ficaram marcadas; a última não desmarca. */
  const select = (keys: string[]) => {
    if (keys.length > 0) setHidden([...hidden.filter((key) => !all.includes(key)), ...all.filter((key) => !keys.includes(key))]);
  };
  return { marked: visible.length > 0 ? visible : all, select };
}

/** Conteúdo dos botões pequenos: ícone (some em quadro com até 290px, como no Funil) e nome. */
const smallItems = (list: Part[]) => list.map((o) => (
  <ToggleGroupItem key={o.key} value={o.key} title={o.label} className={SMALL_TOGGLE}>
    {o.icon && <o.icon className="h-3 w-3 shrink-0 @max-[290px]:hidden" strokeWidth={1.5} />}
    <span>{o.label}</span>
  </ToggleGroupItem>
));

/**
 * Quadro com o gráfico de um tipo de e-mail: a linha Total · Enviadas · Erro, os botões (Todos ou um grupo) e as barras.
 * Em Todos, a barra é dividida pelos grupos. Com um grupo escolhido, `partsOf` pode dividir a barra (produtos do grupo) e
 * traz o segundo nível de botões, para marcar e desmarcar; sem partes, a barra fica numa cor só.
 */
function NotificationPanel({ title, range, groups, bars, situation, period, partsOf }: {
  title: string; range: string; groups: Group[]; bars: PanelBar[]; situation: Situation; period: Period; partsOf?: (group: string) => Part[];
}) {
  const [chosen, setChosen] = useState("all");
  const buttons = groups.filter((g) => !g.onlyWithData);
  const group = buttons.find((g) => g.key === chosen);
  const items = bars.flatMap((b) => b.items);
  const parts = group ? (partsOf?.(group.key) ?? []) : [];
  const { marked, select } = useMarked(parts.map((p) => p.key));
  /** Grupos com a cor de cada um; o que só aparece com dado fica fora quando não há e-mail dele. */
  const groupSeries: ChartSeries[] = groups
    .map((g, i) => ({ key: g.key, label: g.label, color: COLORS[i % COLORS.length], hide: g.onlyWithData && !items.some((item) => item.group === g.key) }))
    .filter((g) => !g.hide);
  /** Partes da barra: os produtos marcados do grupo; sem produtos, o próprio grupo; em Todos, os grupos. */
  const series: ChartSeries[] = parts.length > 0
    ? parts.map((p, i) => ({ key: p.key, label: p.label, color: COLORS[i % COLORS.length] })).filter((s) => marked.includes(s.key))
    : groupSeries.filter((s) => !group || s.key === group.key);
  /** Itens de uma parte da barra. */
  const itemsOf = (list: Item[], key: string) => list.filter((item) => (parts.length > 0 ? item.part : item.group) === key);
  const shown = series.flatMap((s) => itemsOf(items, s.key));
  const chart = bars.map((b) => {
    const by = Object.fromEntries(series.map((s) => [s.key, sum(itemsOf(b.items, s.key), situation)]));
    return { start: b.start, end: b.end, by, total: Object.values(by).reduce((total, n) => total + n, 0) };
  });
  return (
    <ChartPanel
      title={`${title}${group ? ` · ${group.label}` : ""} · ${range}`}
      controls={(
        <>
          <p className="text-xs text-muted-foreground">
            {SITUATIONS.map((s, i) => <span key={s.key}>{i > 0 && " · "}{s.label}: <b className="font-semibold text-foreground">{number(sum(shown, s.key))}</b></span>)}
          </p>
          <div className="mt-2 @container">
            <ToggleGroup type="single" value={group?.key ?? "all"} onValueChange={(v) => v && setChosen(v)} aria-label={title} className={SMALL_GROUP}>
              {smallItems([{ key: "all", label: "Todos" }, ...buttons])}
            </ToggleGroup>
          </div>
          {parts.length > 1 && (
            <div className="mt-2 @container">
              <ToggleGroup type="multiple" value={marked} onValueChange={select} aria-label={`Produtos de ${group?.label ?? title}`} className={SMALL_GROUP}>
                {smallItems(parts)}
              </ToggleGroup>
            </div>
          )}
        </>
      )}
      empty={`Nenhuma notificação ${situation === "failed" ? "com erro " : ""}no período.`} bars={chart} categories={series} period={period}
    />
  );
}

/** Período dos motivos, no padrão do Dashboard: opções prontas e calendário, com no máximo 30 dias entre o início e o fim. */
function AlertPeriodSelect({ value, range, onChange }: {
  value: AlertPeriod; range: DateRange | undefined; onChange: (period: AlertPeriod, range?: DateRange) => void;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  /** Guarda as datas do calendário; passou do máximo, o fim volta para o último dia permitido. */
  const pick = (next: DateRange | undefined) => {
    if (!next?.from) return;
    const last = new Date(next.from);
    last.setDate(last.getDate() + MAX_RANGE_DAYS);
    onChange("custom", { from: next.from, to: next.to && next.to > last ? last : next.to });
  };
  return (
    <div className="w-full xl:w-auto">
      <span className={FILTER_LABEL}>Período</span>
      <Popover open={open} onOpenChange={setOpen} modal={isMobile}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="h-11 w-full justify-between gap-2 rounded-none border-border bg-card text-xs text-foreground shadow-xs hover:border-primary hover:bg-primary hover:text-primary-foreground xl:h-9 xl:w-[175px]">
            <span className="flex items-center gap-2 truncate">
              <Filter className="h-3.5 w-3.5 shrink-0 opacity-50" />
              Período: {ALERT_PERIODS.find((p) => p.key === value)?.short ?? "Personalizado"}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-40" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="z-50 w-[var(--radix-popover-trigger-width)] rounded-none border-border bg-card p-0 shadow-xs xl:w-auto">
          <Command className="bg-card">
            <CommandList className="max-h-56 touch-pan-y overflow-y-auto overscroll-contain text-xs" onWheelCapture={(e) => e.stopPropagation()}>
              <CommandGroup>
                {ALERT_PERIODS.map((p) => (
                  <CommandItem key={p.key} onSelect={() => { onChange(p.key); setOpen(false); }} className="cursor-pointer rounded-none text-foreground hover:bg-accent">{p.label}</CommandItem>
                ))}
              </CommandGroup>
              <div className="flex justify-center border-t border-border p-2">
                <Calendar mode="range" locale={ptBR} selected={range} onSelect={pick} numberOfMonths={1} />
              </div>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Soma os alertas por tipo ou por motivo, do maior para o menor; o que não tem alerta na situação fica fora. */
function ranking(rows: ReportData["reasons"], field: "type" | "reason", situation: Situation) {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row[field], (totals.get(row[field]) ?? 0) + amount(row, situation));
  return [...totals].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1]);
}

/**
 * Quadro Motivos dos alertas: quantidade por motivo e o percentual sobre o total dos tipos marcados. Com um tipo só, lista os
 * motivos dele; com mais de um, cada tipo tem a sua linha e, recuados, os motivos. Tem período próprio: Mês e Período do
 * alto da tela não valem aqui; Situação vale.
 */
function ReasonsPanel({ reasons, situation, title, periodSelect }: {
  reasons: ReportData["reasons"]; situation: Situation; title: string; periodSelect: ReactNode;
}) {
  const types = ALERT_TYPES.filter((t) => !t.onlyWithData || reasons.some((r) => r.type === t.key));
  const { marked, select } = useMarked(types.map((t) => t.key));
  const rows = reasons.filter((r) => marked.includes(r.type));
  const total = sum(rows, situation);
  const byType = marked.length > 1;
  /** Linha da tabela: nome, quantidade e percentual sobre o total. */
  const line = (key: string, label: string, value: number, style: string, indent = "") => (
    <tr key={key} className={`text-foreground ${style}`}>
      <td className={`py-1.5 pr-4 ${indent}`}>{label}</td>
      <td className="py-1.5 text-right">{number(value)}</td>
      <td className="py-1.5 pl-4 pr-2 text-right">{percent(value, total)}</td>
    </tr>
  );
  /** Uma linha por motivo. */
  const reasonLines = (list: ReportData["reasons"], prefix: string, indent?: string) =>
    ranking(list, "reason", situation).map(([key, value]) => line(`${prefix}${key}`, reasonLabel(key), value, "border-b border-border", indent));
  return (
    <section className="min-w-0 border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">Percentual sobre o total dos tipos marcados.</p>
      <div className="mt-3 flex flex-col gap-3 xl:flex-row xl:items-end">
        <div className="w-full max-xl:@container xl:w-auto">
          <span className={FILTER_LABEL}>Tipo de alerta</span>
          <ToggleGroup type="multiple" value={marked} onValueChange={select} aria-label="Tipo de alerta" className={TOGGLE_GROUP}>
            {types.map((t) => <ToggleGroupItem key={t.key} value={t.key} className={TOGGLE}>{t.label}</ToggleGroupItem>)}
          </ToggleGroup>
        </div>
        {periodSelect}
      </div>
      {total === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">Nenhum alerta {situation === "failed" ? "com erro " : ""}no período.</p> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-4 text-left font-medium">{byType ? "Tipo e motivo" : "Motivo"}</th>
                <th className="py-2 text-right font-medium">Quantidade</th>
                <th className="whitespace-nowrap py-2 pl-4 pr-2 text-right font-medium">% do total</th>
              </tr>
            </thead>
            <tbody>
              {byType
                ? ranking(rows, "type", situation).flatMap(([type, value]) => [
                    line(type, labelOf(ALERT_TYPES, type), value, "border-b border-border bg-muted font-semibold", "pl-2"),
                    ...reasonLines(rows.filter((r) => r.type === type), `${type}-`, "pl-6"),
                  ])
                : reasonLines(rows, "")}
            </tbody>
            <tfoot>{line("total", "Total", total, "font-semibold")}</tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Tela do relatório Notificações, aberta pelo cartão de /backoffice/reports; `onBack` volta para os cartões.
 * Mês, Período e o período dos motivos buscam de novo no banco; Situação e os botões dos quadros só mudam o que aparece.
 * Se um filtro muda antes de a resposta chegar, a resposta antiga é descartada.
 */
export function NotificationsReport({ onBack }: { onBack: () => void }) {
  const [month, setMonth] = useState<string | null>(null); // null = mês atual, até a primeira resposta
  const [period, setPeriod] = useState<Period>("day");
  const [situation, setSituation] = useState<Situation>("total");
  const [alertPeriod, setAlertPeriod] = useState<AlertPeriod>("30");
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  /** Resposta com os filtros que a geraram: os títulos acompanham os números. */
  const [report, setReport] = useState<{ data: ReportData; period: Period; from: string | null; to: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const { from, to } = alertRange(alertPeriod, customRange);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchReport(month, period, from, to)
      .then((data) => { if (active) setReport({ data, period, from, to }); })
      .catch((caught: Error) => { if (active) { setReport(null); toast.error(caught.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, period, from, to]);

  const data = report?.data;
  const refMonth = data ? monthLabel(data.month) : "";
  const range = report?.period === "month" ? `até 24 meses, terminando em ${refMonth}` : report?.period === "week" ? `até 30 semanas, terminando em ${refMonth}` : refMonth;
  const reasonsRange = !report?.from ? "todo o período" : report.from === report.to ? dayMonth(report.from) : `${dayMonth(report.from)} a ${dayMonth(report.to ?? report.from)}`;
  /** Barras de um quadro, a partir da lista de cada barra da RPC. */
  const panelBars = (items: (bar: ReportData["bars"][number]) => Item[]): PanelBar[] => (data?.bars ?? []).map((b) => ({ start: b.start, end: b.end, items: items(b) }));
  const transactional = panelBars((b) => b.transactional.map((t) => ({ ...t, part: productKey(t.group, t.product_id) })));
  const alerts = panelBars((b) => b.alerts.map((a) => ({ ...a, group: a.type, part: a.type })));
  const screening = panelBars((b) => b.screening.map((s) => ({ ...s, group: s.audience, part: s.audience })));
  /** Produtos do grupo com e-mail no período e, se houver, "Sem produto". Cartão não tem segundo nível. */
  const productsOf = (group: string): Part[] => {
    if (group === "card") return [];
    const used = new Set(transactional.flatMap((b) => b.items.map((item) => item.part)));
    const products: Part[] = (data?.products ?? []).filter((p) => p.group === group)
      .map((p) => ({ key: productKey(group, p.id), label: shortName(p.name), icon: PRODUCT_ICONS[p.id] }));
    return [...products, { key: productKey(group, null), label: "Sem produto" }].filter((p) => used.has(p.key));
  };
  // Viewer: só os grupos dos produtos liberados
  const productGroups = TRANSACTIONAL.filter((g) => g.onlyWithData || data?.products.some((p) => p.group === g.key));

  /**
   * Monta e baixa o Excel com os dados já carregados. Segue Mês, Período e o período dos motivos; Situação e os botões não
   * mudam o arquivo, que traz tudo, com Total, Enviadas e Erro em colunas.
   */
  async function handleExport() {
    if (!report || !data) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      /** Acrescenta uma aba ao arquivo. */
      const add = (name: string, rows: (string | number)[][]) => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
      /** Primeiro e último dia da barra, no formato do Brasil. */
      const dates = (bar: { start: string; end: string }) => [bar.start, bar.end].map((d) => d.split("-").reverse().join("/"));
      /** Total, enviadas e com erro. */
      const values = (item: Counts) => [item.sent + item.failed, item.sent, item.failed];
      const columns = ["Total", "Enviadas", "Erro"];
      add("Transacional", [
        ["Início", "Fim", "Grupo", "Produto", ...columns],
        ...data.bars.flatMap((b) => b.transactional.map((t) => [
          ...dates(b), labelOf(TRANSACTIONAL, t.group), data.products.find((p) => p.id === t.product_id)?.name ?? "Sem produto", ...values(t),
        ])),
      ]);
      if (data.full_access) {
        add("Alerta", [["Início", "Fim", "Tipo", ...columns], ...data.bars.flatMap((b) => b.alerts.map((a) => [...dates(b), labelOf(ALERT_TYPES, a.type), ...values(a)]))]);
        add("Screening", [["Início", "Fim", "Destino", ...columns], ...data.bars.flatMap((b) => b.screening.map((s) => [...dates(b), labelOf(AUDIENCES, s.audience), ...values(s)]))]);
        const total = sum(data.reasons, "total");
        add("Motivos dos alertas", [
          ["Período", "Tipo", "Motivo", ...columns, "% do total"],
          ...data.reasons.map((r) => [reasonsRange, labelOf(ALERT_TYPES, r.type), reasonLabel(r.reason), ...values(r), percent(r.sent + r.failed, total)]),
        ]);
      }
      XLSX.writeFile(book, `Notificacoes_${data.month.slice(0, 7)}.xlsx`);
    } catch {
      toast.error("Não foi possível exportar o relatório.");
    } finally {
      setExporting(false);
    }
  }

  const filters = (
    <>
      <MonthSelect value={month} report={data} onChange={setMonth} />
      <Choice label="Período" value={period} list={PERIODS} onChange={setPeriod} />
      <Choice label="Situação" value={situation} list={SITUATIONS} onChange={setSituation} />
    </>
  );

  return (
    <ReportFrame
      title="Notificações" description="E-mails enviados e com erro, por tipo." onBack={onBack}
      onExport={handleExport} exporting={exporting} ready={Boolean(report)} loading={loading} filters={filters}
    >
      {report && data && (
        <div className={`space-y-4 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <NotificationPanel title="Transacional" range={range} groups={productGroups} bars={transactional} situation={situation} period={report.period} partsOf={productsOf} />
          {data.full_access && (
            <>
              <NotificationPanel title="Alerta" range={range} groups={ALERT_TYPES} bars={alerts} situation={situation} period={report.period} />
              <NotificationPanel title="Screening" range={range} groups={AUDIENCES} bars={screening} situation={situation} period={report.period} />
              <ReasonsPanel
                reasons={data.reasons} situation={situation} title={`Motivos dos alertas · ${reasonsRange}`}
                periodSelect={<AlertPeriodSelect value={alertPeriod} range={customRange} onChange={(next, nextRange) => { setAlertPeriod(next); setCustomRange(nextRange); }} />}
              />
            </>
          )}
        </div>
      )}
    </ReportFrame>
  );
}
