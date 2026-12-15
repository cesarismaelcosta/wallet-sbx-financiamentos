-- =============================================================================
-- Screening — Canal do evento (subMarketplace) como filtro que retira da lista
--
-- Antes: o canal ia no filtro da API (auction.subMarketplaces.subMarketplaceId:[1,4]) e lote de
-- outro canal ou de evento sem canal (ex.: Auto Arremate) nem era lido — nem com a palavra de
-- financiamento (não chegava a Habilitado / Habilitado com erro).
-- Agora: a API traz todos; o motor grava o canal em offer_data.channel {ids, names} e o banco
-- retira (Fora dos filtros, motivo channel_not_allowed) o lote fora dos canais permitidos.
--   screening_searches.allowed_channel_ids  canais aceitos (vazio = qualquer canal)
--   screening_searches.allow_no_channel     evento sem canal passa (padrão: sim)
-- Lote gravado antes do campo (sem offer_data.channel): não retira até ser relido.
-- Trocas de trecho conferidas (abortam se não acharem o texto).
-- =============================================================================

alter table public.screening_searches
  add column if not exists allowed_channel_ids integer[] not null default '{}',
  add column if not exists allow_no_channel boolean not null default true;

-- O canal que estava no filtro da API vira o filtro do Screening (mesmos canais) e sai do filtro
update public.screening_searches s set
  allowed_channel_ids = coalesce((
    select array_agg(v order by v) from (
      select distinct btrim(x)::integer as v
        from unnest(string_to_array((regexp_match(s.offer_filter,
               'auction\.subMarketplaces\.subMarketplaceId:\[?([0-9, ]+)\]?'))[1], ',')) x
       where btrim(x) ~ '^\d+$') t), '{}'),
  offer_filter = btrim(regexp_replace(regexp_replace(s.offer_filter,
                   ';?\s*auction\.subMarketplaces\.subMarketplaceId:\[?[0-9, ]+\]?', '', 'g'), '^;+', ''))
where s.offer_filter ~ 'auction\.subMarketplaces\.subMarketplaceId:';

-- Novo motivo de Fora dos filtros
alter table public.screening_offers drop constraint screening_offers_exclusion_reasons_check;
alter table public.screening_offers add constraint screening_offers_exclusion_reasons_check check (
  exclusion_reasons <@ array['manager_not_allowed', 'seller_blocked', 'above_max_age', 'subcategory_not_allowed', 'term_found',
                             'below_min_value', 'damaged_items', 'bad_engine', 'above_max_mileage', 'below_fipe',
                             'channel_not_allowed']
  and (status <> 'excluded' or cardinality(exclusion_reasons) >= 1)
  and (status in ('excluded', 'enabled', 'enabled_error') or cardinality(exclusion_reasons) = 0));

-- Motivos: ganha p_channel (offer_data.channel do lote). Chamadas antigas (sem ele) não retiram por canal.
drop function if exists public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric, numeric);
create or replace function public.get_screening_exclusion_reasons(
  p_search_id uuid, p_manager_id bigint, p_seller_id text, p_manufacture_year integer, p_model_year integer,
  p_subcategory_id integer, p_text text default null, p_offer_value numeric default null, p_fipe_value numeric default null,
  p_channel jsonb default null)
returns text[]
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_search public.screening_searches%rowtype;
  v_reasons text[] := '{}';
  v_laudo jsonb;
begin
  select * into v_search from public.screening_searches where id = p_search_id;
  if p_manager_id is null or not exists (
    select 1 from public.screening_managers
    where search_id = p_search_id and manager_id = p_manager_id and is_active) then
    v_reasons := v_reasons || 'manager_not_allowed'::text;
  end if;
  if p_seller_id is not null and exists (
    select 1 from public.screening_blocked_sellers
    where search_id = p_search_id and seller_id = p_seller_id and is_active) then
    v_reasons := v_reasons || 'seller_blocked'::text;
  end if;
  -- Idade: ano corrente - ano de fabricação; sem ano de fabricação não exclui (vira alerta)
  if v_search.max_age_years is not null and p_manufacture_year is not null
     and extract(year from (now() at time zone 'America/Sao_Paulo'))::integer - p_manufacture_year > v_search.max_age_years then
    v_reasons := v_reasons || 'above_max_age'::text;
  end if;
  if cardinality(v_search.allowed_subcategory_ids) > 0
     and (p_subcategory_id is null or not (p_subcategory_id = any (v_search.allowed_subcategory_ids))) then
    v_reasons := v_reasons || 'subcategory_not_allowed'::text;
  end if;
  -- Canal do evento: sem canal = opção da busca; com canal fora dos permitidos (lista vazia = qualquer) = retira.
  -- Sem a informação (lote gravado antes do campo): não retira.
  if jsonb_typeof(p_channel->'ids') = 'array' then
    if jsonb_array_length(p_channel->'ids') = 0 then
      if not v_search.allow_no_channel then
        v_reasons := v_reasons || 'channel_not_allowed'::text;
      end if;
    elsif cardinality(v_search.allowed_channel_ids) > 0 and not exists (
      select 1 from jsonb_array_elements_text(p_channel->'ids') c
       where c ~ '^\d+$' and c::integer = any (v_search.allowed_channel_ids)) then
      v_reasons := v_reasons || 'channel_not_allowed'::text;
    end if;
  end if;
  -- Termo que tira da lista no título ou na descrição
  if cardinality(v_search.exclusion_terms) > 0
     and jsonb_array_length(public.screening_term_matches(v_search.exclusion_terms, p_text, 'excluded_term')) > 0 then
    v_reasons := v_reasons || 'term_found'::text;
  end if;
  -- Quilometragem acima do máximo (pelo texto; sem km informada não exclui)
  if v_search.max_mileage_km is not null
     and coalesce(public.screening_mileage_from_text(p_text), 0) > v_search.max_mileage_km then
    v_reasons := v_reasons || 'above_max_mileage'::text;
  end if;
  -- Valor (lance atual/venda) abaixo do mínimo
  if v_search.min_offer_value is not null and p_offer_value is not null and p_offer_value < v_search.min_offer_value then
    v_reasons := v_reasons || 'below_min_value'::text;
  end if;
  -- Valor muito abaixo da FIPE (provável sinistro/destruído); sem FIPE não exclui
  if v_search.min_fipe_percent is not null and p_offer_value is not null and coalesce(p_fipe_value, 0) > 0
     and p_offer_value < p_fipe_value * v_search.min_fipe_percent / 100 then
    v_reasons := v_reasons || 'below_fipe'::text;
  end if;
  -- Laudo: itens avariados acima do máximo e motor ruim
  if v_search.max_damaged_items is not null or v_search.exclude_bad_engine then
    v_laudo := public.screening_laudo(p_text);
    if v_search.max_damaged_items is not null and (v_laudo->>'damaged_items')::integer > v_search.max_damaged_items then
      v_reasons := v_reasons || 'damaged_items'::text;
    end if;
    if v_search.exclude_bad_engine and (v_laudo->>'engine_bad')::boolean then
      v_reasons := v_reasons || 'bad_engine'::text;
    end if;
  end if;
  return v_reasons;
end;
$function$;
revoke all on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric, numeric, jsonb) to service_role;

-- Troca de trechos conferida (aborta se não achar)
create or replace function pg_temp.patch_fn(p_sig text, p_pairs text[])
returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_sig::regprocedure), E'\r\n', E'\n');
  i integer;
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    -- Sem o \r: colado no SQL Editor do Windows, o texto do trecho chega com \r\n e não acharia a função (que tem \n)
    if strpos(v_def, replace(p_pairs[i], E'\r', '')) = 0 then
      raise exception '% : trecho % não encontrado', p_sig, (i + 1) / 2;
    end if;
    v_def := replace(v_def, replace(p_pairs[i], E'\r', ''), replace(p_pairs[i + 1], E'\r', ''));
  end loop;
  execute v_def;
end;
$$;

-- Gravação do lote: canal que veio na leitura (ou o já gravado)
select pg_temp.patch_fn('public.save_screening_offer(uuid,uuid,jsonb)', array[
  $q$coalesce(nullif(p_offer->>'offer_value', '')::numeric, v_old.offer_value), v_old.fipe_value);$q$,
  $q$coalesce(nullif(p_offer->>'offer_value', '')::numeric, v_old.offer_value), v_old.fipe_value,
                                                      coalesce(p_offer->'offer_data'->'channel', v_old.offer_data->'channel'));$q$
]);

-- Recalcular a busca (salvar configuração, agente, vendedor)
select pg_temp.patch_fn('public.recalculate_screening_search(uuid,text)', array[
  $q$select id, status, exclusion_reasons, manager_id, seller_id, manufacture_year, model_year, subcategory_id, offer_value, fipe_value,$q$,
  $q$select id, status, exclusion_reasons, manager_id, seller_id, manufacture_year, model_year, subcategory_id, offer_value, fipe_value,
           offer_data->'channel' as channel,$q$,
  $q$v_offer.search_text, v_offer.offer_value, v_offer.fipe_value);$q$,
  $q$v_offer.search_text, v_offer.offer_value, v_offer.fipe_value, v_offer.channel);$q$
]);

-- FIPE gravada pelo "Consultar FIPE" (mantém o motivo de canal no lote)
select pg_temp.patch_fn('public.save_screening_offer_fipe(uuid,jsonb,text)', array[
  $q$      v_offer.offer_value, v_value);$q$,
  $q$      v_offer.offer_value, v_value, v_offer.offer_data->'channel');$q$
]);

-- Configuração: lê e grava os dois campos
select pg_temp.patch_fn('public.get_screening_config()', array[
  $q$'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids),$q$,
  $q$'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids),
        'allowed_channel_ids', to_jsonb(s.allowed_channel_ids), 'allow_no_channel', s.allow_no_channel,$q$
]);

select pg_temp.patch_fn('public.save_screening_search(jsonb)', array[
  $q$  v_subcats integer[];$q$,
  $q$  v_subcats integer[];
  v_channels integer[];$q$,
  $q$    v_terms := coalesce($q$,
  $q$    v_channels := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
                     coalesce(p_payload->'allowed_channel_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_terms := coalesce($q$,
  $q$        allowed_subcategory_ids = v_subcats,$q$,
  $q$        allowed_subcategory_ids = v_subcats,
        allowed_channel_ids = case when p_payload ? 'allowed_channel_ids' then v_channels else allowed_channel_ids end,
        allow_no_channel = coalesce((p_payload->>'allow_no_channel')::boolean, allow_no_channel),$q$,
  $q$fipe_vehicle_type, min_fipe_percent, max_damaged_items, exclude_bad_engine, allowed_subcategory_ids, alert_terms, exclusion_terms,
        max_capital_distance_km, is_active, updated_by)$q$,
  $q$fipe_vehicle_type, min_fipe_percent, max_damaged_items, exclude_bad_engine, allowed_subcategory_ids, alert_terms, exclusion_terms,
        max_capital_distance_km, is_active, updated_by, allowed_channel_ids, allow_no_channel)$q$,
  $q$              coalesce((p_payload->>'is_active')::boolean, false), v_actor.email)$q$,
  $q$              coalesce((p_payload->>'is_active')::boolean, false), v_actor.email,
              v_channels, coalesce((p_payload->>'allow_no_channel')::boolean, true))$q$
]);

-- =============================================================================
-- Lista de lotes: filtro por canal (p_channel: código ou 'none') e contagens de Origem
-- (origin_counts: AV, canal e vendedor) para o seletor "Origem" da tela.
-- =============================================================================
drop function if exists public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text);
create or replace function public.get_screening_offers(p_search_id uuid DEFAULT NULL::uuid, p_status text DEFAULT 'preselected'::text, p_expired boolean DEFAULT false, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_order text DEFAULT 'value_desc'::text, p_terms text[] DEFAULT NULL::text[], p_event_id bigint DEFAULT NULL::bigint, p_manager_id bigint DEFAULT NULL::bigint, p_seller_id text DEFAULT NULL::text, p_channel text DEFAULT NULL::text)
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
  v_channel_id jsonb;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_status not in ('preselected', 'approved', 'enabled', 'enabled_error', 'disabled', 'rejected', 'excluded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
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
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id);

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
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
     group by 1
  ) t;

  -- Origem (AV, canal e vendedor) dos lotes da mesma busca, situação e prazo, para o filtro "Origem".
  -- Não aplica os próprios filtros de origem (a lista mostra todas as opções); até 40 de cada, mais lotes primeiro.
  with base as (
    select o.manager_id, o.manager_name, o.seller_id, o.seller_name, o.offer_data->'channel' as channel
      from public.screening_offers o
     where o.status = v_status and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (p_event_id is null or o.event_id = p_event_id)
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
  )
  select jsonb_build_object(
    'managers', coalesce((select jsonb_agg(jsonb_build_object('id', m.manager_id, 'name', m.name, 'n', m.n) order by m.n desc, m.name)
       from (select manager_id, coalesce(max(manager_name), manager_id::text) as name, count(*) as n
               from base where manager_id is not null group by manager_id order by count(*) desc limit 40) m), '[]'::jsonb),
    'channels', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'n', c.n) order by c.n desc, c.name)
       from (select x.id, max(x.name) as name, count(*) as n
               from base b
               cross join lateral (
                 select e.value #>> '{}' as id,
                        coalesce(nullif(b.channel->'names'->>(e.ord::integer - 1), ''), e.value #>> '{}') as name
                   from jsonb_array_elements(case when jsonb_typeof(b.channel->'ids') = 'array' then b.channel->'ids' else '[]'::jsonb end)
                        with ordinality e(value, ord)
                 union all
                 select 'none', 'sem canal' where b.channel->'ids' = '[]'::jsonb
               ) x
              group by x.id order by count(*) desc limit 40) c), '[]'::jsonb),
    'sellers', coalesce((select jsonb_agg(jsonb_build_object('id', s.seller_id, 'name', s.name, 'n', s.n) order by s.n desc, s.name)
       from (select seller_id, coalesce(max(seller_name), seller_id) as name, count(*) as n
               from base where seller_id is not null group by seller_id order by count(*) desc limit 40) s), '[]'::jsonb))
    into v_origin;

  return jsonb_build_object('ok', true, 'term_counts', v_term_counts, 'origin_counts', v_origin, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'expired', v_expired, 'order', v_order, 'counts', v_counts, 'offers', v_offers);
end;
$function$;
revoke all on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text, text) from public, anon;
grant execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text, text) to authenticated, service_role;
