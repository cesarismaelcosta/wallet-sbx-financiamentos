/**
 * @fileoverview Componente: RelatoriosPage (Página de Relatórios do Backoffice)
 * @route /backoffice/reports
 *
 * Cada cartão abre o relatório na própria tela: Funil (src/features/reports/FunnelReport.tsx) e
 * Publicações (src/features/reports/PublicationsReport.tsx).
 * Só entra cartão de relatório que existe.
 *
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-RADIUS & NEUTRAL PURITY
 * =========================================================================
 * [ATUALIZAÇÃO DE DESIGN SYSTEM]:
 * 1. Zero-Radius: Remoção absoluta de cantos arredondados nos cards, badges,
 *    ícones e botões. Adoção total do `rounded-none`.
 * 2. Neutral Purity: Extinção de referências a cores de marca ou vars globais
 *    (`primary`, `accent`, `muted-foreground`). Transição para a paleta
 *    estrita de `neutral-900` a `neutral-50`.
 * 3. Interactions: Hover states repensados para contrastes institucionais
 *    (ex: ícone inverte de fundo cinza para fundo preto).
 * =========================================================================
 *
 * ============================================================================
 * [BANCO] RPC de Publicações; a do Funil está no cabeçalho de FunnelReport.tsx (estrutura em supabase/migrations/20261217210000_baseline.sql)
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
 * - 25/12/2026: cartão Funil, antes de Publicações (v97); RPC do Funil documentada em
 *   src/features/reports/FunnelReport.tsx; comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no lugar das migrations apagadas (v95).
 */

import { useState } from "react";
import { createLazyFileRoute } from "@tanstack/react-router";
import { ArrowRight, Filter, Tags, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FunnelReport } from "@/features/reports/FunnelReport";
import { PublicationsReport } from "@/features/reports/PublicationsReport";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";

export const Route = createLazyFileRoute("/backoffice/reports")({
  component: RelatoriosPage,
});

type Report = "funnel" | "publications";
const REPORTS: { key: Report; icon: LucideIcon; title: string; text: string }[] = [
  { key: "funnel", icon: Filter, title: "Funil", text: "Da visita ao resultado, por grupo de produto." },
  { key: "publications", icon: Tags, title: "Publicações", text: "Ofertas e eventos com financiamento no ar e com simulação." },
];

function RelatoriosPage() {
  const [open, setOpen] = useState<Report | null>(null);
  if (open === "funnel") return <FunnelReport onBack={() => setOpen(null)} />;
  if (open === "publications") return <PublicationsReport onBack={() => setOpen(null)} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-header-title">Relatórios</h1>
        <p className="text-sm text-muted-foreground">
          Exporte os principais indicadores da sua operação de serviços e produtos financeiros.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((report) => (
          <div key={report.key} className="group rounded-none border border-border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-muted-foreground hover:shadow-sm">
            <GradientIcon icon={report.icon} size={24} />
            <h3 className="mt-4 text-sm font-medium text-foreground">{report.title}</h3>
            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{report.text}</p>
            <div className="mt-5 flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setOpen(report.key)}
                className="group/view rounded-none border-border text-foreground font-medium shadow-xs text-xs h-8 hover:bg-primary hover:text-primary-foreground hover:border-primary"
              >
                Visualizar
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover/view:translate-x-1" strokeWidth={1.25} />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
