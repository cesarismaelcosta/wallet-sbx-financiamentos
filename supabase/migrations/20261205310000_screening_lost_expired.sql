-- =============================================================================
-- Screening: Oportunidades perdidas com Abertos / Vencidos
--
-- get_screening_lost_opportunities ganha p_expired (padrão false = Abertos): mesmo critério da lista
-- de lotes — vencido = encerrado pela busca (closed_at) ou data de fim passada. Troca a função de 2
-- parâmetros pela de 3.
-- =============================================================================

begin;

drop function public.get_screening_lost_opportunities(uuid, integer);

create or replace function public.get_screening_lost_opportunities(
  p_search_id uuid default null,
  p_days integer default 30,
  p_expired boolean default false
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v_expired boolean := coalesce(p_expired, false);
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  return jsonb_build_object(
    'ok', true,
    'since', v_since,
    'expired', v_expired,
    'by_reason', coalesce((
      select jsonb_object_agg(r.reason, r.n) from (
        select unnest(o.exclusion_reasons) as reason, count(*) as n
          from public.screening_offers o
         where o.status = 'excluded' and o.first_seen_at >= v_since
           and (p_search_id is null or o.search_id = p_search_id)
           and (o.closed_at is not null or o.end_date < now()) = v_expired
         group by 1) r), '{}'::jsonb),
    'by_manager', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_id', g.search_id, 'manager_id', g.manager_id, 'manager_name', g.manager_name,
        'offers', g.n, 'total_value', g.total_value,
        'is_allowed', exists (select 1 from public.screening_managers m
                              where m.search_id = g.search_id and m.manager_id = g.manager_id and m.is_active))
        order by g.n desc, g.manager_name)
      from (
        select o.search_id, o.manager_id, max(o.manager_name) as manager_name, count(*) as n,
               sum(o.offer_value) as total_value
          from public.screening_offers o
         where o.status = 'excluded' and 'manager_not_allowed' = any (o.exclusion_reasons)
           and o.first_seen_at >= v_since and (p_search_id is null or o.search_id = p_search_id)
           and (o.closed_at is not null or o.end_date < now()) = v_expired
         group by o.search_id, o.manager_id) g), '[]'::jsonb),
    'by_seller', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_id', g.search_id, 'seller_id', g.seller_id, 'seller_name', g.seller_name,
        'offers', g.n, 'total_value', g.total_value)
        order by g.n desc, g.seller_name)
      from (
        select o.search_id, o.seller_id, max(o.seller_name) as seller_name, count(*) as n,
               sum(o.offer_value) as total_value
          from public.screening_offers o
         where o.status = 'excluded' and 'seller_blocked' = any (o.exclusion_reasons)
           and o.first_seen_at >= v_since and (p_search_id is null or o.search_id = p_search_id)
           and (o.closed_at is not null or o.end_date < now()) = v_expired
         group by o.search_id, o.seller_id) g), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.get_screening_lost_opportunities(uuid, integer, boolean) from public, anon;
grant execute on function public.get_screening_lost_opportunities(uuid, integer, boolean) to authenticated, service_role;
comment on function public.get_screening_lost_opportunities(uuid, integer, boolean) is
  'Screening: lotes Fora dos filtros por motivo, agente não liberado e vendedor bloqueado, no período, Abertos ou Vencidos.';

commit;
