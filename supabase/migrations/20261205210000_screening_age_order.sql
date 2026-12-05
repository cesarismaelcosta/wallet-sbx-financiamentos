-- =============================================================================
-- Screening: idade máxima do veículo, visitas e ordem da lista
--
-- 1) Idade máxima (anos) por busca, pelo ano de fabricação, contada do ano corrente (America/Sao_Paulo):
--    screening_searches.max_age_years substitui min_year (ano fixo). Carros = 12, Caminhões = 8.
--    Lote acima da idade: Fora dos filtros, motivo 'above_max_age'. Sem ano de fabricação: entra,
--    com o alerta 'year_missing' (só em busca com idade máxima).
-- 2) screening_offers.visits: visitas do lote na Superbid (campo `visits` da API de ofertas),
--    gravado por save_screening_offer (a Edge Function passa a enviar `visits`).
-- 3) get_screening_offers ganha p_order: value_desc (padrão), value_asc, visits, end_date, offer_id.
--    Troca a função de 5 parâmetros pela de 6.
-- 4) get_screening_config, get_screening_run_config e save_screening_search: max_age_years.
-- 5) Recalcula Carros e Caminhões e o alerta 'year_missing' dos lotes já gravados.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) Colunas
-- -----------------------------------------------------------------------------
alter table public.screening_searches add column max_age_years integer;
alter table public.screening_searches add constraint screening_searches_max_age_years_check
  check (max_age_years is null or max_age_years between 1 and 100);
comment on column public.screening_searches.max_age_years is
  'Idade máxima do veículo em anos, pelo ano de fabricação (ano corrente - ano de fabricação). Vazio = qualquer idade.';

alter table public.screening_offers add column visits integer;
comment on column public.screening_offers.visits is 'Visitas do lote na Superbid na última leitura (campo visits da API de ofertas).';

alter table public.screening_offers drop constraint screening_offers_exclusion_reasons_check;
update public.screening_offers
   set exclusion_reasons = array_remove(exclusion_reasons, 'below_min_year')
 where 'below_min_year' = any (exclusion_reasons);
update public.screening_offers set status = 'preselected'
 where status = 'excluded' and cardinality(exclusion_reasons) = 0;
alter table public.screening_offers add constraint screening_offers_exclusion_reasons_check
  check (exclusion_reasons <@ array['manager_not_allowed', 'seller_blocked', 'above_max_age', 'subcategory_not_allowed']::text[]
         and (status = 'excluded') = (cardinality(exclusion_reasons) >= 1));

-- -----------------------------------------------------------------------------
-- 2) Motivos de exclusão: idade pelo ano de fabricação
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_exclusion_reasons(
  p_search_id uuid, p_manager_id bigint, p_seller_id text,
  p_manufacture_year integer, p_model_year integer, p_subcategory_id integer)
returns text[]
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $$
declare
  v_search public.screening_searches%rowtype;
  v_reasons text[] := '{}';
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
  return v_reasons;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3) Gravação do lote: visitas e alerta de ano não informado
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
  v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_manager_id, v_seller_id,
                                                      v_manufacture_year, v_model_year, v_subcategory_id);

  -- Cidade (sem o " - UF" que a Superbid acrescenta), UF (deduzida pelo nome se vier vazia e o nome
  -- for único no país) e distância até a capital da UF: locate_screening_city
  select l.city, l.state, l.capital_distance_km, l.found
    into v_city, v_state, v_distance, v_city_found
    from public.locate_screening_city(v_city, v_state) l;

  -- Alertas: os da Edge Function (sem os tipos que o banco calcula) + os do banco
  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_alerts
    from jsonb_array_elements(coalesce(p_offer->'alerts', '[]'::jsonb)) a
   where jsonb_typeof(a) = 'object'
     and coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing');
  if v_is_private then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'private_event'));
  end if;
  if not v_city_found then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'city_not_found'));
  elsif v_search.max_capital_distance_km is not null and v_distance > v_search.max_capital_distance_km then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'capital_distance', 'value', v_distance));
  end if;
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
      data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, visits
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
      case when v_is_closed then now() end, nullif(p_offer->>'visits', '')::integer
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
                          where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing'))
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
-- -----------------------------------------------------------------------------
-- 4) Configuração: max_age_years no lugar de min_year
-- -----------------------------------------------------------------------------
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
        'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids), 'alert_terms', to_jsonb(s.alert_terms),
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

create or replace function public.get_screening_run_config(p_run_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;

  return jsonb_build_object(
    'ok', true,
    'run_id', v_run.id,
    'trigger_type', v_run.trigger_type,
    'mode', v_run.mode,
    'started_at', v_run.started_at,
    'progress', v_run.progress,
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'search_key', s.search_key,
        'name', s.name,
        'offer_filter', s.offer_filter,
        'financing_keyword', s.financing_keyword,
        'max_age_years', s.max_age_years,
        'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids),
        'alert_terms', to_jsonb(s.alert_terms),
        'max_capital_distance_km', s.max_capital_distance_km,
        'manager_ids', coalesce((
          select jsonb_agg(m.manager_id order by m.manager_id)
          from public.screening_managers m where m.search_id = s.id and m.is_active), '[]'::jsonb),
        'blocked_seller_ids', coalesce((
          select jsonb_agg(b.seller_id order by b.seller_id)
          from public.screening_blocked_sellers b where b.search_id = s.id and b.is_active), '[]'::jsonb)
      ) order by s.search_key)
      from public.screening_searches s
      where s.is_active
        and (cardinality(v_run.search_ids) = 0 or s.id = any (v_run.search_ids))
    ), '[]'::jsonb)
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
    v_distance := nullif(p_payload->>'max_capital_distance_km', '')::integer;
    v_subcats := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
                   coalesce(p_payload->'allowed_subcategory_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_terms := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                 coalesce(p_payload->'alert_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  if exists (select 1 from unnest(v_terms) t where length(t) > 100) or cardinality(v_terms) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_alert_terms');
  end if;

  begin
    if p_payload ? 'id' then
      update public.screening_searches set
        name = btrim(p_payload->>'name'),
        offer_filter = btrim(p_payload->>'offer_filter'),
        financing_keyword = nullif(btrim(coalesce(p_payload->>'financing_keyword', '')), ''),
        max_age_years = v_max_age,
        allowed_subcategory_ids = v_subcats,
        alert_terms = v_terms,
        max_capital_distance_km = v_distance,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_actor.email
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_searches (search_key, name, offer_filter, financing_keyword, max_age_years,
        allowed_subcategory_ids, alert_terms, max_capital_distance_km, is_active, updated_by)
      values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
        nullif(btrim(coalesce(p_payload->>'financing_keyword', '')), ''), v_max_age, v_subcats, v_terms, v_distance,
        coalesce((p_payload->>'is_active')::boolean, false), v_actor.email)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'search_key_in_use');
    when check_violation or not_null_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  -- Recalcula os lotes já gravados da busca (agente, vendedor, idade, subcategoria)
  perform public.recalculate_screening_search(v_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

alter table public.screening_searches drop constraint screening_searches_min_year_check;
alter table public.screening_searches drop column min_year;

-- -----------------------------------------------------------------------------
-- 5) Lista de lotes com ordem
-- -----------------------------------------------------------------------------
drop function public.get_screening_offers(uuid, text, boolean, integer, integer);

create or replace function public.get_screening_offers(
  p_search_id uuid default null,
  p_status text default 'preselected',
  p_expired boolean default false,
  p_page integer default 1,
  p_page_size integer default 50,
  p_order text default 'value_desc'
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
     and (v_expired or o.hidden_at is null);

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
           'manager_id', x.manager_id,
           'manager_name', x.manager_name,
           'seller_id', x.seller_id,
           'seller_name', x.seller_name,
           'subcategory_name', x.subcategory_name,
           'manufacture_year', x.manufacture_year,
           'model_year', x.model_year,
           'offer_value', x.offer_value,
           'visits', x.visits,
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
       and ((o.closed_at is not null or o.end_date < now()) or o.hidden_at is null)
     group by 1, 2
  ) c;

  return jsonb_build_object('ok', true, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'expired', v_expired, 'order', v_order, 'counts', v_counts, 'offers', v_offers);
end;
$$;

revoke execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text) from public, anon;
grant execute on function public.get_screening_offers(uuid, text, boolean, integer, integer, text) to authenticated, service_role;
comment on function public.get_screening_offers(uuid, text, boolean, integer, integer, text) is
  'Screening: cards por busca e situação, Abertos ou Vencidos, na ordem pedida (value_desc, value_asc, visits, end_date, offer_id), com contagens por situação em open/expired.';

-- -----------------------------------------------------------------------------
-- 6) Configuração inicial e recálculo dos lotes gravados
-- -----------------------------------------------------------------------------
update public.screening_searches set max_age_years = 12 where search_key = 'carros';
update public.screening_searches set max_age_years = 8 where search_key = 'caminhoes';

do $$
declare
  v_search record;
begin
  for v_search in select id from public.screening_searches where max_age_years is not null loop
    perform public.recalculate_screening_search(v_search.id, 'system');
    -- Alerta de ano de fabricação não informado
    update public.screening_offers o
       set alerts = (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(o.alerts) a
                      where coalesce(a->>'type', '') <> 'year_missing')
                    || case when o.manufacture_year is null
                            then jsonb_build_array(jsonb_build_object('type', 'year_missing'))
                            else '[]'::jsonb end
     where o.search_id = v_search.id;
  end loop;
end;
$$;

commit;
