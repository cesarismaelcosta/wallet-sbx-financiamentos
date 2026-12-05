-- =============================================================================
-- Screening: valor mínimo e laudo (motor e itens avariados) como filtros da busca
--
-- 1) screening_searches recriada com as colunas em ordem (padrão) e três filtros novos, depois de
--    max_age_years: min_offer_value (valor mínimo do lance/venda), max_damaged_items (máximo de itens
--    "avariado/a" no laudo da descrição) e exclude_bad_engine (motor desmontado, avariado, fundido, que
--    não funciona ou não liga). Carros e Caminhões: R$ 30 mil, 5 itens, motor ruim sai.
-- 2) screening_laudo(texto): { damaged_items, engine, engine_bad } lido do laudo padronizado da Superbid.
-- 3) Motivos novos (tag laranja): below_min_value, damaged_items, bad_engine. O valor é o lance atual:
--    quando passar do mínimo, a busca/recálculo devolve o lote para Pré-selecionados.
-- 4) get_screening_exclusion_reasons ganha p_offer_value; save_screening_offer e o recálculo passam o
--    valor; get_screening_offers devolve laudo, min_offer_value e max_damaged_items para as tags.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) screening_searches com as colunas em ordem
-- -----------------------------------------------------------------------------
create table public.screening_searches_new (
  id uuid not null default gen_random_uuid(),
  search_key text not null,
  name text not null,
  offer_filter text not null,
  financing_keyword text,
  allowed_subcategory_ids integer[] not null default '{}'::integer[],
  max_age_years integer,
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

insert into public.screening_searches_new (id, search_key, name, offer_filter, financing_keyword, allowed_subcategory_ids,
  max_age_years, alert_terms, exclusion_terms, max_capital_distance_km, is_active, created_at, updated_at, updated_by)
select id, search_key, name, offer_filter, financing_keyword, allowed_subcategory_ids,
  max_age_years, alert_terms, exclusion_terms, max_capital_distance_km, is_active, created_at, updated_at, updated_by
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
  'Screening (pré-seleção): buscas de lotes na Superbid e seus filtros. offer_filter = filtro da API de ofertas; financing_keyword = palavra do lote habilitado; allowed_subcategory_ids vazio = todas; max_age_years = idade máxima (fabricação); min_offer_value = valor mínimo; max_damaged_items = máximo de itens avariados no laudo; exclude_bad_engine = tira motor ruim; alert_terms = termos que só alertam; exclusion_terms = termos que tiram da lista; max_capital_distance_km = alerta acima dessa distância. Busca inativa não roda.';
comment on column public.screening_searches.max_age_years is
  'Idade máxima do veículo em anos, pelo ano de fabricação (ano corrente - ano de fabricação). Vazio = qualquer idade.';
comment on column public.screening_searches.min_offer_value is 'Valor mínimo (lance atual/valor de venda) para ficar na lista. Vazio = sem mínimo.';
comment on column public.screening_searches.max_damaged_items is 'Máximo de itens "avariado/a" no laudo da descrição; acima disso o lote sai da lista. Vazio = sem limite.';
comment on column public.screening_searches.exclude_bad_engine is 'Tira da lista lote com motor desmontado, avariado, fundido, que não funciona ou não liga (laudo).';
comment on column public.screening_searches.exclusion_terms is
  'Termos no título ou na descrição do lote (sem acento/maiúscula) que tiram o lote da lista (Fora dos filtros).';

-- -----------------------------------------------------------------------------
-- 2) Laudo da descrição: itens avariados e condição do motor
-- -----------------------------------------------------------------------------
create or replace function public.screening_laudo(p_text text)
returns jsonb
language plpgsql
immutable
set search_path to 'public', 'pg_temp'
as $$
declare
  v_plain text := public.normalize_screening_text(regexp_replace(coalesce(p_text, ''), '<[^>]*>', ' | ', 'g'));
  v_engine text;
  v_bad boolean := false;
begin
  v_engine := btrim((regexp_match(v_plain, 'motor\s*:\s*([^|\n]{1,60})'))[1]);
  if v_engine is not null and v_engine ~ '(desmontad|avariad|fundid|nao funciona|nao liga|travad|inexistente|sem motor)' then
    v_bad := true;
  end if;
  return jsonb_build_object(
    'damaged_items', (select count(*) from regexp_matches(v_plain, 'avariad[oa]s?', 'g')),
    'engine', v_engine,
    'engine_bad', v_bad);
end;
$$;
revoke execute on function public.screening_laudo(text) from public, anon;

-- -----------------------------------------------------------------------------
-- 3) Motivos: valor mínimo, itens avariados e motor
-- -----------------------------------------------------------------------------
alter table public.screening_offers drop constraint screening_offers_exclusion_reasons_check;
alter table public.screening_offers add constraint screening_offers_exclusion_reasons_check
  check (exclusion_reasons <@ array['manager_not_allowed', 'seller_blocked', 'above_max_age', 'subcategory_not_allowed', 'term_found',
                                    'below_min_value', 'damaged_items', 'bad_engine']::text[]
         and (status = 'excluded') = (cardinality(exclusion_reasons) >= 1));

drop function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text);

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
revoke execute on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4) Gravação, recálculo, configuração e lista
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_offer(p_run_id uuid, p_search_id uuid, p_offer jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
  v_search public.screening_searches%rowtype;
  v_old public.screening_offers%rowtype;
  v_exists boolean;
  v_offer_id bigint;
  v_manager_id bigint;
  v_seller_id text;
  v_subcategory_id integer;
  v_manufacture_year integer;
  v_model_year integer;
  v_city text;
  v_state text;
  v_is_private boolean;
  v_has_keyword boolean;
  v_is_closed boolean;
  v_data_complete boolean;
  v_reasons text[] := '{}';
  v_alerts jsonb;
  v_distance numeric;
  v_city_found boolean := false;
  v_status text;
  v_operation text;
  v_hide boolean := false;
  v_id uuid;
  v_text text;
  v_terms jsonb;
begin
  -- Execução e busca
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  select * into v_search from public.screening_searches where id = p_search_id;
  if not found or not v_search.is_active
     or (cardinality(v_run.search_ids) > 0 and not (p_search_id = any (v_run.search_ids))) then
    return jsonb_build_object('ok', false, 'error', 'search_not_in_run');
  end if;

  -- Entrada
  if p_offer is null or jsonb_typeof(p_offer) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  begin
    v_offer_id := (p_offer->>'offer_id')::bigint;
    v_manager_id := nullif(p_offer->>'manager_id', '')::bigint;
    v_subcategory_id := nullif(p_offer->>'subcategory_id', '')::integer;
    v_manufacture_year := nullif(p_offer->>'manufacture_year', '')::integer;
    v_model_year := nullif(p_offer->>'model_year', '')::integer;
    v_is_private := coalesce((p_offer->>'is_private_event')::boolean, false);
    v_has_keyword := coalesce((p_offer->>'has_financing_keyword')::boolean, false);
    v_is_closed := coalesce((p_offer->>'is_closed')::boolean, false);
    v_data_complete := coalesce((p_offer->>'data_complete')::boolean, false);
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end;
  if v_offer_id is null or v_offer_id <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  if p_offer ? 'offer_data' and jsonb_typeof(p_offer->'offer_data') <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  if p_offer ? 'alerts' and jsonb_typeof(p_offer->'alerts') <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  v_seller_id := nullif(btrim(p_offer->>'seller_id'), '');
  v_city := nullif(btrim(p_offer->>'city'), '');
  v_state := upper(nullif(btrim(p_offer->>'state'), ''));
  if v_state is not null and v_state !~ '^[A-Z]{2}$' then
    v_state := null;
  end if;

  select * into v_old from public.screening_offers where offer_id = v_offer_id;
  v_exists := found;
  -- O lote é de uma busca só (o primeiro que achou)
  if v_exists and v_old.search_id <> p_search_id then
    return jsonb_build_object('ok', true, 'skipped', 'other_search', 'status', v_old.status);
  end if;
  -- Lote conhecido: campo que não veio (ex.: lote encerrado, fora da listagem) fica com o valor gravado
  if v_exists then
    if not (p_offer ? 'manager_id') then v_manager_id := v_old.manager_id; end if;
    if not (p_offer ? 'seller_id') then v_seller_id := v_old.seller_id; end if;
    if not (p_offer ? 'subcategory_id') then v_subcategory_id := v_old.subcategory_id; end if;
    if not (p_offer ? 'manufacture_year') then v_manufacture_year := v_old.manufacture_year; end if;
    if not (p_offer ? 'model_year') then v_model_year := v_old.model_year; end if;
    if not (p_offer ? 'is_private_event') then v_is_private := v_old.is_private_event; end if;
    v_city := coalesce(v_city, v_old.city);
    v_state := coalesce(v_state, v_old.state);
  end if;

  -- Motivos de exclusão (pela configuração da busca; mesma regra do recálculo)
  -- Sem ano na ficha: tira do título
  if v_manufacture_year is null then
    declare
      v_years integer[] := public.screening_years_from_title(
        coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description'));
    begin
      v_manufacture_year := v_years[1];
      v_model_year := coalesce(v_model_year, v_years[2]);
    end;
  end if;

  -- Texto para os termos: título (offer_data) + descrição; sem eles na entrada, os já gravados
  v_text := coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description', '')
            || ' | ' || coalesce(p_offer->>'description', v_old.description, '');
  v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_manager_id, v_seller_id,
                                                      v_manufacture_year, v_model_year, v_subcategory_id, v_text,
                                                      coalesce(nullif(p_offer->>'offer_value', '')::numeric, v_old.offer_value));

  -- Cidade (sem o " - UF" que a Superbid acrescenta), UF (deduzida pelo nome se vier vazia e o nome
  -- for único no país) e distância até a capital da UF: locate_screening_city
  select l.city, l.state, l.capital_distance_km, l.found
    into v_city, v_state, v_distance, v_city_found
    from public.locate_screening_city(v_city, v_state) l;

  -- Alertas: os da Edge Function (sem os tipos que o banco calcula) + os do banco
  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_alerts
    from jsonb_array_elements(coalesce(p_offer->'alerts', '[]'::jsonb)) a
   where jsonb_typeof(a) = 'object'
     and coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term');
  if v_is_private then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'private_event'));
  end if;
  if not v_city_found then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'city_not_found'));
  elsif v_search.max_capital_distance_km is not null and v_distance > v_search.max_capital_distance_km then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'capital_distance', 'value', v_distance));
  end if;
  -- Termos achados no título/descrição: os que tiram da lista (excluded_term) e os de alerta (term)
  v_terms := public.screening_term_matches(v_search.exclusion_terms, v_text, 'excluded_term')
          || public.screening_term_matches(v_search.alert_terms, v_text, 'term');
  v_alerts := v_alerts || v_terms;
  -- Busca com idade máxima e lote sem ano de fabricação: entra, com alerta
  if v_search.max_age_years is not null and v_manufacture_year is null then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'year_missing'));
  end if;

  -- Situação
  if not v_exists then
    if v_has_keyword then v_status := 'enabled'; v_operation := 'ENABLE';
    elsif cardinality(v_reasons) > 0 then v_status := 'excluded'; v_operation := 'EXCLUDE';
    else v_status := 'preselected'; v_operation := 'PRESELECT';
    end if;
  else
    v_status := v_old.status;
    if v_has_keyword and v_old.status <> 'enabled' then
      v_status := 'enabled'; v_operation := 'ENABLE';
    elsif not v_has_keyword and v_old.status = 'enabled' then
      v_status := 'disabled'; v_operation := 'DISABLE';
    elsif v_old.status = 'preselected' and cardinality(v_reasons) > 0 then
      v_status := 'excluded'; v_operation := 'EXCLUDE';
    elsif v_old.status = 'excluded' and cardinality(v_reasons) = 0 then
      v_status := 'preselected'; v_operation := 'REOPEN';
    end if;
  end if;
  -- Lote encerrado (conferido pelo id): não muda de situação (sem a listagem, a palavra de
  -- financiamento não vem; um Habilitado vira "Habilitado encerrado" pelo closed_at)
  if v_is_closed and v_exists then
    v_status := v_old.status;
    v_operation := null;
  end if;
  -- Encerrado sem avaliação: some da tela (o HIDE vem depois da mudança de situação, se houver)
  if v_is_closed and v_status in ('preselected', 'excluded')
     and (not v_exists or v_old.hidden_at is null) then
    v_hide := true;
  end if;

  if not v_exists then
    insert into public.screening_offers (
      search_id, offer_id, event_id, event_description, is_private_event, manager_id, manager_name,
      seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year,
      offer_value, city, state, capital_distance_km, end_date, offer_data, description, alerts,
      data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, visits, matched_terms, mileage_km
    ) values (
      p_search_id, v_offer_id, nullif(p_offer->>'event_id', '')::bigint, left(p_offer->>'event_description', 500),
      v_is_private, v_manager_id, left(p_offer->>'manager_name', 200),
      v_seller_id, left(p_offer->>'seller_name', 200), v_subcategory_id, left(p_offer->>'subcategory_name', 200),
      v_manufacture_year, v_model_year, nullif(p_offer->>'offer_value', '')::numeric(14, 2),
      left(v_city, 120), v_state, v_distance, nullif(p_offer->>'end_date', '')::timestamptz,
      coalesce(p_offer->'offer_data', '{}'::jsonb), p_offer->>'description', v_alerts,
      v_data_complete, case when v_data_complete then now() end,
      v_status, case when v_status = 'excluded' then v_reasons else '{}' end,
      case when v_status = 'enabled' then now() end, case when v_hide then now() end,
      case when v_is_closed then now() end, nullif(p_offer->>'visits', '')::integer,
      public.screening_matched_terms(v_terms),
      public.screening_mileage_from_text(v_text)
    )
    returning id into v_id;
  else
    v_id := v_old.id;
    update public.screening_offers set
      event_id = coalesce(nullif(p_offer->>'event_id', '')::bigint, event_id),
      event_description = coalesce(left(p_offer->>'event_description', 500), event_description),
      is_private_event = v_is_private,
      manager_id = v_manager_id,
      manager_name = coalesce(left(p_offer->>'manager_name', 200), manager_name),
      seller_id = v_seller_id,
      seller_name = coalesce(left(p_offer->>'seller_name', 200), seller_name),
      subcategory_id = v_subcategory_id,
      subcategory_name = coalesce(left(p_offer->>'subcategory_name', 200), subcategory_name),
      manufacture_year = v_manufacture_year,
      model_year = v_model_year,
      offer_value = coalesce(nullif(p_offer->>'offer_value', '')::numeric(14, 2), offer_value),
      visits = coalesce(nullif(p_offer->>'visits', '')::integer, visits),
      matched_terms = public.screening_matched_terms(v_terms),
      mileage_km = coalesce(public.screening_mileage_from_text(v_text), mileage_km),
      city = coalesce(left(v_city, 120), city),
      state = coalesce(v_state, state),
      capital_distance_km = case when v_city_found then v_distance else capital_distance_km end,
      end_date = coalesce(nullif(p_offer->>'end_date', '')::timestamptz, end_date),
      -- Oferta completa e descrição: só troca quando vierem (a Edge Function pula a busca completa
      -- de lote já completo e atualizado)
      offer_data = case when p_offer ? 'offer_data' then p_offer->'offer_data' else offer_data end,
      description = case when p_offer ? 'description' then p_offer->>'description' else description end,
      -- Sem alertas na entrada: mantém os da Edge Function já gravados e refaz os do banco
      alerts = case when p_offer ? 'alerts' then v_alerts
                    else (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(alerts) a
                          where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term'))
                         || v_alerts end,
      data_complete = data_complete or v_data_complete,
      fetched_at = case when v_data_complete then now() else fetched_at end,
      status = v_status,
      exclusion_reasons = case when v_status = 'excluded' then v_reasons else '{}' end,
      enabled_at = case when v_operation = 'ENABLE' then now() else enabled_at end,
      hidden_at = case when v_hide then now() else hidden_at end,
      closed_at = case when v_is_closed then coalesce(closed_at, now()) else null end,
      last_seen_at = case when v_is_closed then last_seen_at else now() end
    where id = v_id;
  end if;

  -- Histórico
  if v_operation is not null then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, v_operation, case when v_exists then v_old.status end, v_status, 'system',
            jsonb_build_object('run_id', p_run_id)
            || case when v_status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_reasons))
                    else '{}'::jsonb end);
  end if;
  if v_hide then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, 'HIDE', v_status, v_status, 'system', jsonb_build_object('run_id', p_run_id));
  end if;

  return jsonb_build_object('ok', true, 'status', v_status, 'operation', v_operation, 'hidden', v_hide,
                            'is_new', not v_exists,
                            'exclusion_reasons', to_jsonb(case when v_status = 'excluded' then v_reasons else '{}' end));
end;
$$;

create or replace function public.recalculate_screening_search(p_search_id uuid, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_search public.screening_searches%rowtype;
  v_offer record;
  v_reasons text[];
  v_excluded integer := 0;
  v_reopened integer := 0;
begin
  select * into v_search from public.screening_searches where id = p_search_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;

  -- Termos e alertas de termo de todos os lotes da busca
  update public.screening_offers o set
    alerts = (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(o.alerts) a
               where coalesce(a->>'type', '') not in ('term', 'excluded_term'))
             || x.terms,
    matched_terms = public.screening_matched_terms(x.terms)
  from (
    select i.id,
           public.screening_term_matches(v_search.exclusion_terms,
             coalesce(i.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(i.description, ''), 'excluded_term')
           || public.screening_term_matches(v_search.alert_terms,
             coalesce(i.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(i.description, ''), 'term') as terms
      from public.screening_offers i
     where i.search_id = p_search_id
  ) x
  where o.id = x.id;

  for v_offer in
    select id, status, exclusion_reasons, manager_id, seller_id, manufacture_year, model_year, subcategory_id, offer_value,
           coalesce(offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(description, '') as search_text
      from public.screening_offers
     where search_id = p_search_id and status in ('preselected', 'excluded')
       and hidden_at is null and closed_at is null
     for update
  loop
    v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_offer.manager_id, v_offer.seller_id,
                                                        v_offer.manufacture_year, v_offer.model_year, v_offer.subcategory_id,
                                                        v_offer.search_text, v_offer.offer_value);
    if v_offer.status = 'preselected' and cardinality(v_reasons) > 0 then
      update public.screening_offers set status = 'excluded', exclusion_reasons = v_reasons where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'EXCLUDE', 'preselected', 'excluded', coalesce(p_actor, 'system'),
              jsonb_build_object('reason', 'config_change', 'exclusion_reasons', to_jsonb(v_reasons)));
      v_excluded := v_excluded + 1;
    elsif v_offer.status = 'excluded' and cardinality(v_reasons) = 0 then
      update public.screening_offers set status = 'preselected', exclusion_reasons = '{}' where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'REOPEN', 'excluded', 'preselected', coalesce(p_actor, 'system'),
              jsonb_build_object('reason', 'config_change'));
      v_reopened := v_reopened + 1;
    elsif v_offer.status = 'excluded' and v_reasons is distinct from v_offer.exclusion_reasons then
      update public.screening_offers set exclusion_reasons = v_reasons where id = v_offer.id;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'excluded', v_excluded, 'reopened', v_reopened);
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
        'financing_keyword', s.financing_keyword, 'max_age_years', s.max_age_years,
        'min_offer_value', s.min_offer_value, 'max_damaged_items', s.max_damaged_items, 'exclude_bad_engine', s.exclude_bad_engine,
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
        financing_keyword = nullif(btrim(coalesce(p_payload->>'financing_keyword', '')), ''),
        max_age_years = v_max_age,
        min_offer_value = v_min_value,
        max_damaged_items = v_max_damaged,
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
      insert into public.screening_searches (search_key, name, offer_filter, financing_keyword, max_age_years, min_offer_value, max_damaged_items, exclude_bad_engine,
        allowed_subcategory_ids, alert_terms, exclusion_terms, max_capital_distance_km, is_active, updated_by)
      values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
        nullif(btrim(coalesce(p_payload->>'financing_keyword', '')), ''), v_max_age, v_min_value, v_max_damaged,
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

drop function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text);

create or replace function public.get_screening_offers(
  p_search_id uuid default null,
  p_status text default 'preselected',
  p_expired boolean default false,
  p_page integer default 1,
  p_page_size integer default 50,
  p_order text default 'value_desc',
  p_terms text[] default null,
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
  v_terms text[] := case when cardinality(p_terms) > 0 then p_terms end;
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
     and (v_terms is null or o.matched_terms && v_terms)
     and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id);

  with ordered as (
    select o.*, s.name as search_name, s.min_offer_value as search_min_value, s.max_damaged_items as search_max_damaged,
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

revoke execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text) from public, anon;
grant execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text) to authenticated, service_role;
comment on function public.get_screening_offers(uuid, text, boolean, integer, integer, text, text[], bigint, bigint, text) is
  'Screening: cards por busca, situação, prazo, ordem, termos, evento, agente de vendas e vendedor, com laudo e limites da busca para as tags.';

-- -----------------------------------------------------------------------------
-- 5) Configuração inicial e recálculo
-- -----------------------------------------------------------------------------
update public.screening_searches
   set min_offer_value = 30000, max_damaged_items = 5, exclude_bad_engine = true
 where search_key in ('carros', 'caminhoes');

do $$
declare
  v_search record;
begin
  for v_search in select id from public.screening_searches loop
    perform public.recalculate_screening_search(v_search.id, 'system');
  end loop;
end;
$$;

commit;
