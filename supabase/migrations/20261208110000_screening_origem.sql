-- =============================================================================
-- Screening — filtro "Origem" da lista: 3 opções (AV, Canal, Vendedor) = lotes retirados por
-- AV não liberado, canal não aceito ou vendedor bloqueado (exclusion_reasons). Substitui a lista de
-- AVs/canais/vendedores da 20261208100000. get_screening_offers ganha p_origin
-- ('manager_not_allowed' | 'channel_not_allowed' | 'seller_blocked'); origin_counts vira
-- {manager_not_allowed: n, channel_not_allowed: n, seller_blocked: n}.
-- =============================================================================
drop function if exists public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text, text);
create or replace function public.get_screening_offers(p_search_id uuid DEFAULT NULL::uuid, p_status text DEFAULT 'preselected'::text, p_expired boolean DEFAULT false, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_order text DEFAULT 'value_desc'::text, p_terms text[] DEFAULT NULL::text[], p_event_id bigint DEFAULT NULL::bigint, p_manager_id bigint DEFAULT NULL::bigint, p_seller_id text DEFAULT NULL::text, p_channel text DEFAULT NULL::text, p_origin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_status text := coalesce(nullif(p_status, ''), 'preselected');
  v_expired boolean := coalesce(p_expired, false);
  v_order text := coalesce(nullif(p_order, ''), 'value_desc');
  v_terms text[] := case when cardinality(p_terms) > 0 then p_terms end;
  v_term_counts jsonb;
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 50), 1), 500);
  v_total bigint;
  v_offers jsonb;
  v_counts jsonb;
  v_channel text := nullif(btrim(coalesce(p_channel, '')), '');
  v_origin jsonb;
  v_origin_reason text := nullif(btrim(coalesce(p_origin, '')), '');
  v_channel_id jsonb;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_status not in ('preselected', 'approved', 'enabled', 'enabled_error', 'disabled', 'rejected', 'excluded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;
  -- Origem: motivo que retirou o lote (AV não liberado, canal não aceito, vendedor bloqueado)
  if v_origin_reason is not null and v_origin_reason not in ('manager_not_allowed', 'channel_not_allowed', 'seller_blocked') then
    return jsonb_build_object('ok', false, 'error', 'invalid_origin');
  end if;
  -- Canal: código numérico ou 'none' (evento sem canal)
  if v_channel is not null and v_channel !~ '^(none|\d{1,6})$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_channel');
  end if;
  -- Código numérico como jsonb (só aqui o texto vira número; 'none' não passa por cast)
  if v_channel ~ '^\d{1,6}$' then
    v_channel_id := to_jsonb(v_channel::integer);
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
     and (v_terms is null or o.matched_terms && v_terms)
     and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason]);

  with ordered as (
    select o.*, s.name as search_name, s.min_offer_value as search_min_value, s.max_damaged_items as search_max_damaged, s.min_fipe_percent as search_min_fipe_percent, s.fipe_vehicle_type as search_fipe_vehicle_type,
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
       and (v_terms is null or o.matched_terms && v_terms)
     and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason])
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
           'fipe', jsonb_build_object('code', x.fipe_code, 'model', x.fipe_model, 'value', x.fipe_value,
             'reference', x.fipe_reference, 'status', x.fipe_status, 'candidates', x.fipe_candidates,
             'checked_at', x.fipe_checked_at, 'min_percent', x.search_min_fipe_percent, 'vehicle_type', x.search_fipe_vehicle_type),
           'laudo', public.screening_laudo(x.description),
           'min_offer_value', x.search_min_value,
           'max_damaged_items', x.search_max_damaged,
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
           'first_seen_at', x.first_seen_at,
           'seller_enabled_count', case when x.status in ('preselected', 'approved', 'enabled', 'enabled_error') and x.seller_id is not null then (
             select count(*) from public.screening_offers e
              where e.seller_id = x.seller_id and e.id <> x.id
                and (e.enabled_at is not null or e.status in ('enabled', 'enabled_error'))) end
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
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason])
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
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason])
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
     group by 1
  ) t;

  -- Origem: quantos lotes cada regra de origem retirou (AV não liberado, canal não aceito, vendedor
  -- bloqueado), na mesma busca, situação e prazo; não aplica o próprio filtro de origem.
  select jsonb_build_object(
           'manager_not_allowed', count(*) filter (where o.exclusion_reasons @> array['manager_not_allowed']),
           'channel_not_allowed', count(*) filter (where o.exclusion_reasons @> array['channel_not_allowed']),
           'seller_blocked', count(*) filter (where o.exclusion_reasons @> array['seller_blocked']))
    into v_origin
    from public.screening_offers o
   where o.status = v_status and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id)
     and (p_event_id is null or o.event_id = p_event_id)
     and (o.closed_at is not null or o.end_date < now()) = v_expired
     and (v_expired or o.hidden_at is null);

  return jsonb_build_object('ok', true, 'term_counts', v_term_counts, 'origin_counts', v_origin, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'expired', v_expired, 'order', v_order, 'counts', v_counts, 'offers', v_offers);
end;
$function$;
revoke all on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text, text, text) from public, anon;
grant execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text, text, text) to authenticated, service_role;
