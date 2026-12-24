-- =============================================================================
-- Relatório Publicações: RPC da tela /backoffice/reports
-- Migration: 20261224200000_report_publications.sql
--
-- Só leitura: não cria nem altera tabela.
-- No ar = oferta com financiamento habilitado pelo Screening (enabled ou enabled_error), contada do dia em que
-- entrou ao dia em que saiu. Entrada = primeiro ENABLE de screening_offer_updates. Saída = o que vier primeiro
-- entre DISABLE, closed_at, end_date e agora. Desligada e religada = dois períodos.
-- Com simulação = toda oferta simulada na categoria, publicada pelo Screening ou não.
-- Datas no horário de Brasília. Oferta ou evento conta uma vez por barra.
-- =============================================================================
begin;

create or replace function public.get_backoffice_report_publications(
  p_month date default null, p_view text default 'offers', p_category text default 'carros', p_period text default 'day'
) returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  c_tz constant text := 'America/Sao_Paulo';
  v_actor record;
  v_partners jsonb;
  v_products jsonb;
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
  v_category integer;
  v_result jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    raise exception 'forbidden';
  end if;
  -- viewer vê só as simulações dos parceiros e produtos liberados, como no Dashboard
  if v_actor.role not in ('admin', 'manager') then
    v_partners := v_actor.allowed_partners;
    v_products := v_actor.allowed_products;
  end if;
  if p_view is null or p_view not in ('offers', 'events') then
    raise exception 'invalid_view';
  end if;
  if p_period is null or p_period not in ('day', 'week', 'month') then
    raise exception 'invalid_period';
  end if;
  -- Busca do Screening (search_key) → categoria da Superbid (category_types), que é a da simulação
  v_category := case p_category when 'carros' then 10 when 'caminhoes' then 11 when 'imoveis' then 13 end;
  if v_category is null then
    raise exception 'invalid_category';
  end if;

  with bars as (
    -- dia: o mês; semana: as semanas (segunda a domingo) que tocam o mês; mês: 12 meses até o escolhido
    select g::date as bar_start,
           case p_period when 'day' then g::date when 'week' then g::date + 6
                else (g + interval '1 month')::date - 1 end as bar_end
      from generate_series(
        case p_period when 'day' then v_month::timestamp when 'week' then date_trunc('week', v_month::timestamp)
             else v_month::timestamp - interval '11 months' end,
        case p_period when 'month' then v_month::timestamp else v_month::timestamp + interval '1 month' - interval '1 day' end,
        case p_period when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end
      ) g
  ),
  marks as (
    select u.screening_offer_id, u.operation, u.created_at,
           count(*) filter (where u.operation = 'DISABLE') over (
             partition by u.screening_offer_id order by u.created_at, u.id
             rows between unbounded preceding and 1 preceding) as segment
      from public.screening_offer_updates u
     where (u.operation = 'ENABLE' and u.status in ('enabled', 'enabled_error')) or u.operation = 'DISABLE'
  ),
  segments as (
    select screening_offer_id,
           min(created_at) filter (where operation = 'ENABLE') as entered_at,
           max(created_at) filter (where operation = 'DISABLE') as disabled_at
      from marks group by screening_offer_id, segment
  ),
  live as (
    select case p_view when 'offers' then o.offer_id else o.event_id end as code,
           (s.entered_at at time zone c_tz)::date as first_day,
           (least(s.disabled_at,
                  case when o.closed_at >= s.entered_at then o.closed_at end,
                  case when o.end_date >= s.entered_at then o.end_date end,
                  now()) at time zone c_tz)::date as last_day
      from segments s
      join public.screening_offers o on o.id = s.screening_offer_id
      join public.screening_searches q on q.id = o.search_id
     where s.entered_at is not null and q.search_key = p_category
  ),
  simulated as (
    select case p_view when 'offers' then nullif(so.offer_id, '') else nullif(so.event_id, '') end as code,
           so.offer_description, so.event_description, si.created_at,
           (si.created_at at time zone c_tz)::date as day
      from public.simulations si
      join public.simulation_offers so on so.simulation_id = si.id
     where so.category_id = v_category
       and si.created_at >= (select min(bar_start) from bars)::timestamp at time zone c_tz
       and si.created_at < ((select max(bar_end) from bars) + 1)::timestamp at time zone c_tz
       and (v_partners is null or v_partners ? '*' or v_partners ? si.partner_id::text)
       and (v_products is null or v_products ? '*' or v_products ? si.product_id::text)
  )
  select jsonb_build_object(
    'month', v_month,
    -- meses com publicação, do primeiro ao atual (lista Mês de referência)
    'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date
                      from public.screening_offer_updates where operation = 'ENABLE'),
    'current_month', date_trunc('month', now() at time zone c_tz)::date,
    'bars', (select jsonb_agg(jsonb_build_object(
        'start', b.bar_start, 'end', b.bar_end,
        'live', (select count(distinct l.code) from live l where l.first_day <= b.bar_end and l.last_day >= b.bar_start),
        'simulated', (select count(distinct m.code) from simulated m where m.day between b.bar_start and b.bar_end)
      ) order by b.bar_start) from bars b),
    'top', coalesce((select jsonb_agg(jsonb_build_object(
        'code', t.code, 'offer', t.offer, 'event', t.event, 'simulations', t.simulations
      ) order by t.simulations desc, t.code)
      from (
        select code, count(*) as simulations,
               case p_view when 'offers' then (array_agg(offer_description order by created_at desc))[1] end as offer,
               (array_agg(event_description order by created_at desc))[1] as event
          from simulated where code is not null group by code
      ) t), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

comment on function public.get_backoffice_report_publications(date, text, text, text) is
  'Relatório Publicações (/backoffice/reports): ofertas ou eventos no ar e com simulação por dia, semana ou mês, e a lista das mais simuladas.';

revoke all on function public.get_backoffice_report_publications(date, text, text, text) from public, anon;
grant execute on function public.get_backoffice_report_publications(date, text, text, text) to authenticated;

commit;
