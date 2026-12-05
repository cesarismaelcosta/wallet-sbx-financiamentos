-- =============================================================================
-- Screening: quilometragem máxima por busca
--
-- screening_searches ganha max_mileage_km (logo depois de max_age_years; tabela recriada com as
-- colunas em ordem, padrão). Lote com quilometragem (tirada do título/descrição) acima do máximo sai
-- da lista com o motivo above_max_mileage (tag laranja). Sem km informada não exclui. Configurável em
-- Buscas e filtros (Carros: 200.000 km; Caminhões: sem limite).
-- =============================================================================

begin;

create table public.screening_searches_new (
  id uuid not null default gen_random_uuid(),
  search_key text not null,
  name text not null,
  offer_filter text not null,
  allowed_subcategory_ids integer[] not null default '{}'::integer[],
  max_age_years integer,
  max_mileage_km integer,
  min_offer_value numeric(14,2),
  max_damaged_items integer,
  exclude_bad_engine boolean not null default false,
  alert_terms text[] not null default '{}'::text[],
  exclusion_terms text[] not null default '{}'::text[],
  max_capital_distance_km integer,
  is_active boolean not null default false,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  updated_by text
);

insert into public.screening_searches_new (id, search_key, name, offer_filter, allowed_subcategory_ids,
  max_age_years, min_offer_value, max_damaged_items, exclude_bad_engine, alert_terms, exclusion_terms, max_capital_distance_km, is_active, created_at, updated_at, updated_by)
select id, search_key, name, offer_filter, allowed_subcategory_ids,
  max_age_years, min_offer_value, max_damaged_items, exclude_bad_engine, alert_terms, exclusion_terms, max_capital_distance_km, is_active, created_at, updated_at, updated_by
  from public.screening_searches;

alter table public.screening_managers drop constraint screening_managers_search_id_fkey;
alter table public.screening_blocked_sellers drop constraint screening_blocked_sellers_search_id_fkey;
alter table public.screening_offers drop constraint screening_offers_search_id_fkey;
drop table public.screening_searches;
alter table public.screening_searches_new rename to screening_searches;

alter table public.screening_searches
  add constraint screening_searches_pkey primary key (id),
  add constraint screening_searches_search_key_key unique (search_key),
  add constraint screening_searches_search_key_check check (search_key ~ '^[a-z0-9_]{1,40}$'),
  add constraint screening_searches_name_check check (length(btrim(name)) between 1 and 80),
  add constraint screening_searches_offer_filter_check check (length(btrim(offer_filter)) between 1 and 500),
  add constraint screening_searches_max_age_years_check check (max_age_years is null or max_age_years between 1 and 100),
  add constraint screening_searches_max_mileage_km_check check (max_mileage_km is null or max_mileage_km > 0),
  add constraint screening_searches_min_offer_value_check check (min_offer_value is null or min_offer_value > 0),
  add constraint screening_searches_max_damaged_items_check check (max_damaged_items is null or max_damaged_items >= 0),
  add constraint screening_searches_distance_check check (max_capital_distance_km is null or max_capital_distance_km > 0);

alter table public.screening_managers
  add constraint screening_managers_search_id_fkey foreign key (search_id) references public.screening_searches (id) on delete cascade;
alter table public.screening_blocked_sellers
  add constraint screening_blocked_sellers_search_id_fkey foreign key (search_id) references public.screening_searches (id) on delete cascade;
alter table public.screening_offers
  add constraint screening_offers_search_id_fkey foreign key (search_id) references public.screening_searches (id) on delete restrict;

create trigger trg_updated_at_screening_searches
  before update on public.screening_searches
  for each row execute function public.handle_updated_at();

alter table public.screening_searches enable row level security;
revoke all on public.screening_searches from public, anon, authenticated;
grant all on public.screening_searches to service_role;
create policy "Sem_Acesso_Direto" on public.screening_searches
  as restrictive for all to anon, authenticated using (false) with check (false);

comment on table public.screening_searches is
  'Screening (pré-seleção): buscas de lotes na Superbid e seus filtros. offer_filter = filtro da API de ofertas; palavra de financiamento = a da rota (orchestrator_configs.offer_query_keyword); allowed_subcategory_ids vazio = todas; max_age_years = idade máxima (fabricação); max_mileage_km = quilometragem máxima (pelo texto); min_offer_value = valor mínimo; max_damaged_items = máximo de itens avariados no laudo; exclude_bad_engine = tira motor ruim; alert_terms = termos que só alertam; exclusion_terms = termos que tiram da lista; max_capital_distance_km = alerta acima dessa distância. Busca inativa não roda.';
comment on column public.screening_searches.max_age_years is
  'Idade máxima do veículo em anos, pelo ano de fabricação (ano corrente - ano de fabricação). Vazio = qualquer idade.';
comment on column public.screening_searches.max_mileage_km is 'Quilometragem máxima (tirada do título/descrição); acima dela o lote sai da lista. Sem km informada não exclui. Vazio = sem limite.';
comment on column public.screening_searches.min_offer_value is 'Valor mínimo (lance atual/valor de venda) para ficar na lista. Vazio = sem mínimo.';
comment on column public.screening_searches.max_damaged_items is 'Máximo de itens "avariado/a" no laudo da descrição; acima disso o lote sai da lista. Vazio = sem limite.';
comment on column public.screening_searches.exclude_bad_engine is 'Tira da lista lote com motor desmontado, avariado, fundido, que não funciona ou não liga (laudo).';
comment on column public.screening_searches.exclusion_terms is
  'Termos no título ou na descrição do lote (sem acento/maiúscula) que tiram o lote da lista (Fora dos filtros).';


alter table public.screening_offers drop constraint screening_offers_exclusion_reasons_check;
alter table public.screening_offers add constraint screening_offers_exclusion_reasons_check
  check (exclusion_reasons <@ array['manager_not_allowed', 'seller_blocked', 'above_max_age', 'subcategory_not_allowed', 'term_found',
                                    'below_min_value', 'damaged_items', 'bad_engine', 'above_max_mileage']::text[]
         and (status = 'excluded') = (cardinality(exclusion_reasons) >= 1));

create or replace function public.get_screening_exclusion_reasons(
  p_search_id uuid, p_manager_id bigint, p_seller_id text,
  p_manufacture_year integer, p_model_year integer, p_subcategory_id integer, p_text text default null,
  p_offer_value numeric default null)
returns text[]
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $$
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
$$;

create or replace function public.get_screening_config()
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object(
    'ok', true,
    'role', v_actor.role,
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'search_key', s.search_key, 'name', s.name, 'offer_filter', s.offer_filter,
        'financing_keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc where oc.home_key = s.search_key and nullif(btrim(oc.offer_query_keyword), '') is not null), 'max_age_years', s.max_age_years,
        'max_mileage_km', s.max_mileage_km, 'min_offer_value', s.min_offer_value, 'max_damaged_items', s.max_damaged_items, 'exclude_bad_engine', s.exclude_bad_engine,
        'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids), 'alert_terms', to_jsonb(s.alert_terms), 'exclusion_terms', to_jsonb(s.exclusion_terms),
        'max_capital_distance_km', s.max_capital_distance_km, 'is_active', s.is_active,
        'updated_at', s.updated_at, 'updated_by', s.updated_by,
        'managers', coalesce((select jsonb_agg(jsonb_build_object(
            'id', m.id, 'manager_id', m.manager_id, 'manager_name', m.manager_name, 'is_active', m.is_active,
            'updated_at', m.updated_at, 'updated_by', coalesce(m.updated_by, m.created_by))
            order by m.manager_name nulls last, m.manager_id)
          from public.screening_managers m where m.search_id = s.id), '[]'::jsonb),
        'blocked_sellers', coalesce((select jsonb_agg(jsonb_build_object(
            'id', b.id, 'seller_id', b.seller_id, 'seller_name', b.seller_name, 'reason', b.reason,
            'is_active', b.is_active, 'updated_at', b.updated_at, 'updated_by', coalesce(b.updated_by, b.created_by))
            order by b.seller_name nulls last, b.seller_id)
          from public.screening_blocked_sellers b where b.search_id = s.id), '[]'::jsonb)
      ) order by s.name)
      from public.screening_searches s), '[]'::jsonb),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'email', r.email, 'slack_id', r.slack_id,
        'channels', to_jsonb(r.channels), 'search_ids', to_jsonb(r.search_ids), 'is_active', r.is_active)
        order by r.name)
      from public.screening_recipients r), '[]'::jsonb)
  );
end;
$$;

create or replace function public.save_screening_search(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_max_age integer;
  v_distance integer;
  v_subcats integer[];
  v_terms text[];
  v_excl text[];
  v_min_value numeric(14, 2);
  v_max_damaged integer;
  v_max_km integer;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;

  begin
    v_max_age := nullif(p_payload->>'max_age_years', '')::integer;
    v_min_value := nullif(p_payload->>'min_offer_value', '')::numeric(14, 2);
    v_max_damaged := nullif(p_payload->>'max_damaged_items', '')::integer;
    v_max_km := nullif(p_payload->>'max_mileage_km', '')::integer;
    v_distance := nullif(p_payload->>'max_capital_distance_km', '')::integer;
    v_subcats := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
                   coalesce(p_payload->'allowed_subcategory_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_terms := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                 coalesce(p_payload->'alert_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_excl := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                coalesce(p_payload->'exclusion_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  if exists (select 1 from unnest(v_terms || v_excl) t where length(t) > 100) or cardinality(v_terms) > 100 or cardinality(v_excl) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_alert_terms');
  end if;

  begin
    if p_payload ? 'id' then
      update public.screening_searches set
        name = btrim(p_payload->>'name'),
        offer_filter = btrim(p_payload->>'offer_filter'),
        max_age_years = v_max_age,
        min_offer_value = v_min_value,
        max_damaged_items = v_max_damaged,
        max_mileage_km = v_max_km,
        exclude_bad_engine = coalesce((p_payload->>'exclude_bad_engine')::boolean, exclude_bad_engine),
        allowed_subcategory_ids = v_subcats,
        alert_terms = v_terms,
        exclusion_terms = v_excl,
        max_capital_distance_km = v_distance,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_actor.email
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_searches (search_key, name, offer_filter, max_age_years, max_mileage_km, min_offer_value, max_damaged_items, exclude_bad_engine,
        allowed_subcategory_ids, alert_terms, exclusion_terms, max_capital_distance_km, is_active, updated_by)
      values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
        v_max_age, v_max_km, v_min_value, v_max_damaged,
        coalesce((p_payload->>'exclude_bad_engine')::boolean, false), v_subcats, v_terms, v_excl, v_distance,
        coalesce((p_payload->>'is_active')::boolean, false), v_actor.email)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'search_key_in_use');
    when check_violation or not_null_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  -- Recalcula os lotes já gravados da busca (agente, vendedor, idade, subcategoria, termos)
  perform public.recalculate_screening_search(v_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- Carros: 200.000 km; Caminhões sem limite. Recalcula os lotes gravados de Carros.
update public.screening_searches set max_mileage_km = 200000 where search_key = 'carros';
select public.recalculate_screening_search(id, 'system') from public.screening_searches where search_key = 'carros';

commit;
