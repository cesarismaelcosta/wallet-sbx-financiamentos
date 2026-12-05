-- =============================================================================
-- Screening: busca em etapas, andamento na tela e "Habilitado encerrado"
--
-- Motivo: a Edge Function tem limite de tempo por chamada (~150 s no plano atual). A busca de
-- 05/12 lia todas as páginas antes de gravar e foi derrubada no meio, sem gravar nada.
-- Agora cada página (60 lotes) é gravada numa chamada só ao banco, o andamento fica na execução
-- e a Edge Function continua em outra chamada quando o tempo acaba.
--
-- 1) screening_runs.progress (jsonb): busca, fase, página, total de páginas.
--    Aparece na tela ("Carros · página 3 de 17").
-- 2) screening_offers.closed_at: quando o lote encerrou (conferido pelo id). Habilitado com
--    closed_at = "Habilitado encerrado" (aba própria na tela).
-- 3) start_screening_run: execução presa = 5 min sem avançar (antes: 15 min desde o início).
-- 4) get_screening_run_config: sem known_offers (os sumidos vêm de get_screening_missing_offers);
--    devolve started_at e progress.
-- 5) save_screening_offer: lote encerrado não muda de situação (antes um Habilitado conferido
--    pelo id virava Desligado, porque a palavra de financiamento só vem na listagem); grava closed_at.
-- 6) Novas (só db_edge_worker): save_screening_offers (página de lotes), save_screening_progress,
--    get_screening_missing_offers (lotes da busca não vistos nesta execução).
-- 7) Telas: get_screening_offers aceita a situação "enabled_closed" e "enabled" passa a ser só os
--    abertos; get_screening_runs devolve progress.
-- 8) Busca Carros: só as subcategorias de carros (menos Coleções 10001, Sucata 10011 e
--    Sinistrados 11103) e só eventos Corporativo (1) e PME (4), filtrado na própria API.
--    Só troca se o filtro ainda for o inicial.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) e 2) Colunas
-- -----------------------------------------------------------------------------
alter table public.screening_runs add column progress jsonb not null default '{}'::jsonb;
alter table public.screening_runs add constraint screening_runs_progress_check check (jsonb_typeof(progress) = 'object');
comment on column public.screening_runs.progress is
  'Screening: andamento da execução {search_index, searches_total, search_name, phase (keyword|list|closed), page, pages_total, keyword_ids[], chain}. Atualizado a cada página.';

alter table public.screening_offers add column closed_at timestamptz;
comment on column public.screening_offers.closed_at is
  'Screening: quando o lote encerrou na Superbid (conferido pelo id). Habilitado com closed_at = Habilitado encerrado.';
create index idx_screening_offers_search_last_seen
  on public.screening_offers using btree (search_id, last_seen_at)
  where hidden_at is null and closed_at is null;

-- -----------------------------------------------------------------------------
-- 3) a 5) Funções da busca alteradas
-- -----------------------------------------------------------------------------
create or replace function public.start_screening_run(
  p_trigger_type text,
  p_triggered_by text,
  p_search_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_search_ids uuid[] := coalesce(p_search_ids, '{}');
  v_run_id uuid;
  v_running record;
begin
  if p_trigger_type is null or p_trigger_type not in ('schedule', 'manual') then
    return jsonb_build_object('ok', false, 'error', 'invalid_trigger_type');
  end if;
  if p_trigger_type = 'schedule' and p_triggered_by is distinct from 'system' then
    return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
  end if;
  if p_trigger_type = 'manual'
     and (p_triggered_by is null or p_triggered_by !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_triggered_by) > 200) then
    return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
  end if;
  if cardinality(v_search_ids) > 20 then
    return jsonb_build_object('ok', false, 'error', 'invalid_search_ids');
  end if;
  -- Busca pedida tem que existir e estar ativa
  if cardinality(v_search_ids) > 0 and exists (
    select 1 from unnest(v_search_ids) as s(id)
    where not exists (select 1 from public.screening_searches ss where ss.id = s.id and ss.is_active)
  ) then
    return jsonb_build_object('ok', false, 'error', 'search_not_active');
  end if;
  if cardinality(v_search_ids) = 0 and not exists (select 1 from public.screening_searches where is_active) then
    return jsonb_build_object('ok', false, 'error', 'no_active_search');
  end if;

  -- Libera a execução presa: 5 min sem avançar (cada página gravada atualiza updated_at)
  update public.screening_runs
     set status = 'failed', finished_at = now(),
         error_message = 'Execução interrompida: ficou 5 minutos sem avançar.'
   where status = 'running' and updated_at < now() - interval '5 minutes';

  begin
    insert into public.screening_runs (trigger_type, triggered_by, search_ids)
    values (p_trigger_type, p_triggered_by, v_search_ids)
    returning id into v_run_id;
  exception when unique_violation then
    select id, started_at, triggered_by into v_running
      from public.screening_runs where status = 'running' limit 1;
    return jsonb_build_object('ok', false, 'error', 'run_in_progress',
                              'running_since', v_running.started_at,
                              'running_triggered_by', v_running.triggered_by);
  end;

  return jsonb_build_object('ok', true, 'run_id', v_run_id);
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
    'started_at', v_run.started_at,
    'progress', v_run.progress,
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'search_key', s.search_key,
        'name', s.name,
        'offer_filter', s.offer_filter,
        'financing_keyword', s.financing_keyword,
        'min_year', s.min_year,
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

  -- Motivos de exclusão (pela configuração da busca)
  if v_manager_id is null or not exists (
    select 1 from public.screening_managers
    where search_id = p_search_id and manager_id = v_manager_id and is_active) then
    v_reasons := v_reasons || 'manager_not_allowed'::text;
  end if;
  if v_seller_id is not null and exists (
    select 1 from public.screening_blocked_sellers
    where search_id = p_search_id and seller_id = v_seller_id and is_active) then
    v_reasons := v_reasons || 'seller_blocked'::text;
  end if;
  if v_search.min_year is not null
     and coalesce(greatest(v_manufacture_year, v_model_year), v_search.min_year) < v_search.min_year then
    v_reasons := v_reasons || 'below_min_year'::text;
  end if;
  if cardinality(v_search.allowed_subcategory_ids) > 0
     and (v_subcategory_id is null or not (v_subcategory_id = any (v_search.allowed_subcategory_ids))) then
    v_reasons := v_reasons || 'subcategory_not_allowed'::text;
  end if;

  -- Distância até a capital da UF (linha reta, km)
  if v_city is not null and v_state is not null then
    select round((6371 * 2 * asin(sqrt(
             power(sin(radians(c.latitude - m.latitude) / 2), 2)
             + cos(radians(m.latitude)) * cos(radians(c.latitude))
               * power(sin(radians(c.longitude - m.longitude) / 2), 2))))::numeric, 1)
      into v_distance
      from public.screening_municipalities m
      join public.screening_municipalities c on c.state = m.state and c.is_capital
     where m.state = v_state and m.normalized_name = public.normalize_screening_name(v_city)
     limit 1;
    v_city_found := found;
  end if;

  -- Alertas: os da Edge Function (sem os tipos que o banco calcula) + os do banco
  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_alerts
    from jsonb_array_elements(coalesce(p_offer->'alerts', '[]'::jsonb)) a
   where jsonb_typeof(a) = 'object'
     and coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found');
  if v_is_private then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'private_event'));
  end if;
  if not v_city_found then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'city_not_found'));
  elsif v_search.max_capital_distance_km is not null and v_distance > v_search.max_capital_distance_km then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'capital_distance', 'value', v_distance));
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
      data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at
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
      case when v_is_closed then now() end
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
                          where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found'))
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
                            'exclusion_reasons', to_jsonb(case when v_status = 'excluded' then v_reasons else '{}' end));
end;
$$;

-- -----------------------------------------------------------------------------
-- 6) Novas funções da busca (só db_edge_worker)
-- -----------------------------------------------------------------------------
-- Grava uma página de lotes (lista de objetos no formato de save_screening_offer). Devolve as
-- contagens por operação; lote com erro conta em "errors" e não interrompe os demais.
create or replace function public.save_screening_offers(p_run_id uuid, p_search_id uuid, p_offers jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_item jsonb;
  v_result jsonb;
  v_counts jsonb := jsonb_build_object('saved', 0, 'preselected', 0, 'excluded', 0, 'enabled', 0,
                                       'disabled', 0, 'reopened', 0, 'hidden', 0, 'errors', 0);
  v_key text;
begin
  if p_offers is null or jsonb_typeof(p_offers) <> 'array' or jsonb_array_length(p_offers) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_offers');
  end if;
  for v_item in select value from jsonb_array_elements(p_offers) loop
    v_result := public.save_screening_offer(p_run_id, p_search_id, v_item);
    if coalesce((v_result->>'ok')::boolean, false) is false then
      if v_result->>'error' in ('run_not_running', 'search_not_in_run') then
        return jsonb_build_object('ok', false, 'error', v_result->>'error');
      end if;
      v_counts := jsonb_set(v_counts, '{errors}', to_jsonb((v_counts->>'errors')::int + 1));
      continue;
    end if;
    v_counts := jsonb_set(v_counts, '{saved}', to_jsonb((v_counts->>'saved')::int + 1));
    v_key := case v_result->>'operation'
               when 'PRESELECT' then 'preselected' when 'EXCLUDE' then 'excluded' when 'ENABLE' then 'enabled'
               when 'DISABLE' then 'disabled' when 'REOPEN' then 'reopened' end;
    if v_key is not null then
      v_counts := jsonb_set(v_counts, array[v_key], to_jsonb((v_counts->>v_key)::int + 1));
    end if;
    if coalesce((v_result->>'hidden')::boolean, false) then
      v_counts := jsonb_set(v_counts, '{hidden}', to_jsonb((v_counts->>'hidden')::int + 1));
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'counts', v_counts);
end;
$$;

-- Guarda o andamento e as contagens parciais (também renova updated_at: a execução não é tida
-- como presa enquanto avança).
create or replace function public.save_screening_progress(p_run_id uuid, p_progress jsonb, p_counts jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if p_progress is null or jsonb_typeof(p_progress) <> 'object'
     or p_counts is null or jsonb_typeof(p_counts) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_progress');
  end if;
  update public.screening_runs set progress = p_progress, counts = p_counts
   where id = p_run_id and status = 'running';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Lotes da busca ainda abertos para o Screening (não escondidos nem encerrados) que esta execução
-- não viu na listagem: a Edge Function confere pelo id se encerraram.
create or replace function public.get_screening_missing_offers(p_run_id uuid, p_search_id uuid, p_limit integer default 100)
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
  return jsonb_build_object('ok', true, 'offer_ids', coalesce((
    select jsonb_agg(o.offer_id order by o.last_seen_at)
      from (select offer_id, last_seen_at from public.screening_offers
             where search_id = p_search_id and hidden_at is null and closed_at is null
               and last_seen_at < v_run.started_at
             order by last_seen_at
             limit least(greatest(coalesce(p_limit, 100), 1), 500)) o), '[]'::jsonb));
end;
$$;

revoke execute on function public.save_screening_offers(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.save_screening_progress(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.get_screening_missing_offers(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.save_screening_offers(uuid, uuid, jsonb) to db_edge_worker, service_role;
grant execute on function public.save_screening_progress(uuid, jsonb, jsonb) to db_edge_worker, service_role;
grant execute on function public.get_screening_missing_offers(uuid, uuid, integer) to db_edge_worker, service_role;
comment on function public.save_screening_offers(uuid, uuid, jsonb) is
  'Screening: grava uma página de lotes (até 200) com save_screening_offer e devolve as contagens.';
comment on function public.save_screening_progress(uuid, jsonb, jsonb) is
  'Screening: andamento e contagens parciais da execução (renova updated_at).';
comment on function public.get_screening_missing_offers(uuid, uuid, integer) is
  'Screening: lotes abertos da busca não vistos nesta execução (para conferir se encerraram).';

-- -----------------------------------------------------------------------------
-- 7) Funções das telas alteradas
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_offers(
  p_search_id uuid default null,
  p_status text default 'preselected',
  p_page integer default 1,
  p_page_size integer default 30
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_status text := coalesce(nullif(p_status, ''), 'preselected');
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 30), 1), 500);
  v_total bigint;
  v_offers jsonb;
  v_counts jsonb;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_status not in ('preselected', 'approved', 'enabled', 'enabled_closed', 'disabled', 'rejected', 'excluded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;

  select count(*) into v_total
    from public.screening_offers o
   where o.status = case when v_status = 'enabled_closed' then 'enabled' else v_status end
     and (v_status not in ('enabled', 'enabled_closed') or (o.closed_at is null) = (v_status = 'enabled'))
     and o.hidden_at is null and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id);

  select coalesce(jsonb_agg(x.card order by x.end_date nulls last, x.offer_id), '[]'::jsonb) into v_offers
  from (
    select o.end_date, o.offer_id,
      jsonb_build_object(
        'id', o.id,
        'offer_id', o.offer_id,
        'search_id', o.search_id,
        'search_name', s.name,
        'status', o.status,
        'offer_data', o.offer_data,
        'alerts', o.alerts,
        'is_private_event', o.is_private_event,
        'event_id', o.event_id,
        'manager_id', o.manager_id,
        'manager_name', o.manager_name,
        'seller_id', o.seller_id,
        'seller_name', o.seller_name,
        'subcategory_name', o.subcategory_name,
        'manufacture_year', o.manufacture_year,
        'model_year', o.model_year,
        'offer_value', o.offer_value,
        'city', o.city,
        'state', o.state,
        'capital_distance_km', o.capital_distance_km,
        'end_date', o.end_date,
        'exclusion_reasons', to_jsonb(o.exclusion_reasons),
        'reviewed_by', o.reviewed_by,
        'reviewed_at', o.reviewed_at,
        'review_reason', o.review_reason,
        'enabled_at', o.enabled_at,
        'closed_at', o.closed_at,
        'first_seen_at', o.first_seen_at
      ) as card
    from public.screening_offers o
    join public.screening_searches s on s.id = o.search_id
    where o.status = case when v_status = 'enabled_closed' then 'enabled' else v_status end
      and (v_status not in ('enabled', 'enabled_closed') or (o.closed_at is null) = (v_status = 'enabled'))
      and o.hidden_at is null and o.data_complete
      and (p_search_id is null or o.search_id = p_search_id)
    order by o.end_date nulls last, o.offer_id
    limit v_size offset (v_page - 1) * v_size
  ) x;

  select coalesce(jsonb_object_agg(c.status, c.n), '{}'::jsonb) into v_counts
  from (
    select case when o.status = 'enabled' and o.closed_at is not null then 'enabled_closed' else o.status end as status,
           count(*) as n
      from public.screening_offers o
     where o.hidden_at is null and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
     group by 1
  ) c;

  return jsonb_build_object('ok', true, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'counts', v_counts, 'offers', v_offers);
end;
$$;

create or replace function public.get_screening_runs(p_limit integer default 10)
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
  return jsonb_build_object('ok', true, 'runs', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'trigger_type', r.trigger_type, 'triggered_by', r.triggered_by,
      'status', r.status, 'started_at', r.started_at, 'finished_at', r.finished_at,
      'counts', r.counts, 'progress', r.progress, 'error_message', r.error_message, 'updated_at', r.updated_at,
      'search_names', coalesce((select jsonb_agg(s.name order by s.name) from public.screening_searches s
                                where s.id = any (r.search_ids)), '[]'::jsonb)
    ) order by r.started_at desc)
    from (select * from public.screening_runs order by started_at desc
          limit least(greatest(coalesce(p_limit, 10), 1), 50)) r
  ), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 8) Busca Carros: subcategorias de carros (menos Coleções, Sucata e Sinistrados) e só eventos
--    Corporativo (1) e PME (4). Só troca o filtro inicial.
-- -----------------------------------------------------------------------------
update public.screening_searches set
  offer_filter = 'product.subCategory.id:[10002,10003,10004,10005,10006,10007,10009,10010,11516];auction.subMarketplaces.subMarketplaceId:[1,4]',
  allowed_subcategory_ids = '{10002,10003,10004,10005,10006,10007,10009,10010,11516}'
where search_key = 'carros' and offer_filter = 'product.subCategory.category.description:carros';

commit;
