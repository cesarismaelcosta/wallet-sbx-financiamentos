-- =============================================================================
-- Screening: filtro por agente de vendas e por vendedor na lista de lotes
--
-- get_screening_offers ganha p_manager_id e p_seller_id (clique na tag do motivo "AV" ou "Vendedor"
-- no card filtra a tela); valem também para as contagens das abas e dos termos. Troca a função de 8
-- parâmetros pela de 10.
-- =============================================================================

begin;

drop function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text, bigint);

create or replace function public.get_screening_offers(
  p_search_id uuid default null,
  p_status text default 'preselected',
  p_expired boolean default false,
  p_page integer default 1,
  p_page_size integer default 50,
  p_order text default 'value_desc',
  p_term text default null,
  p_event_id bigint default null,
  p_manager_id bigint default null,
  p_seller_id text default null
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_status text := coalesce(nullif(p_status, ''), 'preselected');
  v_expired boolean := coalesce(p_expired, false);
  v_order text := coalesce(nullif(p_order, ''), 'value_desc');
  v_term text := nullif(btrim(coalesce(p_term, '')), '');
  v_term_counts jsonb;
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 50), 1), 500);
  v_total bigint;
  v_offers jsonb;
  v_counts jsonb;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_status not in ('preselected', 'approved', 'enabled', 'disabled', 'rejected', 'excluded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;
  if v_order not in ('value_desc', 'value_asc', 'visits', 'end_date', 'offer_id') then
    return jsonb_build_object('ok', false, 'error', 'invalid_order');
  end if;

  -- Vencido = encerrado pela busca (closed_at) ou data de fim passada; aberto também precisa estar visível
  select count(*) into v_total
    from public.screening_offers o
   where o.status = v_status and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id)
     and (o.closed_at is not null or o.end_date < now()) = v_expired
     and (v_expired or o.hidden_at is null)
     and (v_term is null or v_term = any (o.matched_terms))
     and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id);

  with ordered as (
    select o.*, s.name as search_name,
           row_number() over (order by
             case when v_order = 'value_desc' then o.offer_value end desc nulls last,
             case when v_order = 'value_asc' then o.offer_value end asc nulls last,
             case when v_order = 'visits' then o.visits end desc nulls last,
             case when v_order = 'end_date' then o.end_date end asc nulls last,
             case when v_order = 'offer_id' then o.offer_id end desc,
             o.offer_id) as rn
      from public.screening_offers o
      join public.screening_searches s on s.id = o.search_id
     where o.status = v_status and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
       and (v_term is null or v_term = any (o.matched_terms))
     and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'offer_id', x.offer_id,
           'search_id', x.search_id,
           'search_name', x.search_name,
           'status', x.status,
           'is_expired', (x.closed_at is not null or x.end_date < now()),
           'offer_data', x.offer_data,
           'alerts', x.alerts,
           'is_private_event', x.is_private_event,
           'event_id', x.event_id,
           'event_description', x.event_description,
           'manager_id', x.manager_id,
           'manager_name', x.manager_name,
           'seller_id', x.seller_id,
           'seller_name', x.seller_name,
           'subcategory_name', x.subcategory_name,
           'manufacture_year', x.manufacture_year,
           'model_year', x.model_year,
           'offer_value', x.offer_value,
           'visits', x.visits,
           'mileage_km', x.mileage_km,
           'matched_terms', to_jsonb(x.matched_terms),
           'city', x.city,
           'state', x.state,
           'capital_distance_km', x.capital_distance_km,
           'end_date', x.end_date,
           'exclusion_reasons', to_jsonb(x.exclusion_reasons),
           'reviewed_by', x.reviewed_by,
           'reviewed_at', x.reviewed_at,
           'review_reason', x.review_reason,
           'enabled_at', x.enabled_at,
           'closed_at', x.closed_at,
           'first_seen_at', x.first_seen_at
         ) order by x.rn), '[]'::jsonb)
    into v_offers
    from ordered x
   where x.rn > (v_page - 1) * v_size and x.rn <= v_page * v_size;

  select jsonb_build_object(
           'open', coalesce(jsonb_object_agg(c.status, c.n) filter (where not c.expired), '{}'::jsonb),
           'expired', coalesce(jsonb_object_agg(c.status, c.n) filter (where c.expired), '{}'::jsonb))
    into v_counts
  from (
    select o.status, (o.closed_at is not null or o.end_date < now()) as expired, count(*) as n
      from public.screening_offers o
     where o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and ((o.closed_at is not null or o.end_date < now()) or o.hidden_at is null)
     group by 1, 2
  ) c;

  -- Lotes por termo (mesma busca, situação e prazo), para o filtro
  select coalesce(jsonb_object_agg(t.term, t.n), '{}'::jsonb) into v_term_counts
  from (
    select mt as term, count(*) as n
      from public.screening_offers o, unnest(o.matched_terms) mt
     where o.status = v_status and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
     group by 1
  ) t;

  return jsonb_build_object('ok', true, 'term_counts', v_term_counts, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'expired', v_expired, 'order', v_order, 'counts', v_counts, 'offers', v_offers);
end;
$$;

revoke execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text, bigint, bigint, text) from public, anon;
grant execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text, bigint, bigint, text) to authenticated, service_role;
comment on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text, bigint, bigint, text) is
  'Screening: cards por busca, situação, prazo, ordem, termo, evento, agente de vendas e vendedor, com contagens por situação e por termo.';

commit;
