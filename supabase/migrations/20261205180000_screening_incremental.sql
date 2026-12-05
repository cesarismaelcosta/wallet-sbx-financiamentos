-- =============================================================================
-- Screening: busca diária só do que mudou (incremental) e busca completa semanal
--
-- Para não reler todo dia os ~900 lotes de cada busca:
-- - Diária (incremental): lotes novos (a Edge Function lista por id decrescente e para na primeira
--   página sem lote novo), lotes com a palavra de financiamento (habilitados; os que saíram da
--   lista viram Desligado) e encerrados pela data de fim gravada, sem chamar a Superbid.
-- - Completa (domingo no cron, ou "Busca completa" no menu, só admin): relê todos os lotes,
--   atualizando preço, agente, prazo, e confere pelo id os que sumiram.
-- - Mudança de configuração (agente, vendedor bloqueado, ano, subcategorias) recalcula na hora os
--   lotes já gravados (Pré-selecionado ⇄ Fora dos filtros), sem chamar a Superbid.
--
-- 1) screening_runs.mode: incremental | full.
-- 2) start_screening_run(trigger, por, buscas, mode): troca a de 3 parâmetros.
-- 3) get_screening_exclusion_reasons: regra única dos motivos de exclusão (uso interno; usada pela
--    gravação do lote e pelo recálculo).
-- 4) save_screening_offer devolve is_new; save_screening_offers conta "new" (a Edge Function para
--    a listagem incremental na primeira página sem lote novo).
-- 5) get_screening_run_config devolve mode.
-- 6) Novas (só db_edge_worker): disable_screening_missing_keyword (Habilitado que saiu da lista da
--    palavra de financiamento vira Desligado) e close_screening_expired_offers (data de fim vencida:
--    closed_at; Pré-selecionado e Fora dos filtros somem da tela).
-- 7) recalculate_screening_search (uso interno) e save_screening_search / save_screening_manager /
--    save_screening_blocked_seller passam a chamá-la depois de salvar.
-- 8) get_screening_runs devolve mode.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) Modo da execução
-- -----------------------------------------------------------------------------
alter table public.screening_runs add column mode text not null default 'full';
alter table public.screening_runs add constraint screening_runs_mode_check check (mode = any (array['incremental'::text, 'full'::text]));
comment on column public.screening_runs.mode is
  'Screening: incremental (diária: lotes novos, habilitados e vencidos) ou full (completa: relê todos os lotes).';

-- -----------------------------------------------------------------------------
-- 2) Abrir execução com o modo (troca a de 3 parâmetros)
-- -----------------------------------------------------------------------------
drop function public.start_screening_run(text, text, uuid[]);
create or replace function public.start_screening_run(
  p_trigger_type text,
  p_triggered_by text,
  p_search_ids uuid[] default '{}',
  p_mode text default 'full'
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
  if p_mode is null or p_mode not in ('incremental', 'full') then
    return jsonb_build_object('ok', false, 'error', 'invalid_mode');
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
    insert into public.screening_runs (trigger_type, triggered_by, search_ids, mode)
    values (p_trigger_type, p_triggered_by, v_search_ids, p_mode)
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

revoke execute on function public.start_screening_run(text, text, uuid[], text) from public, anon, authenticated;
grant execute on function public.start_screening_run(text, text, uuid[], text) to db_edge_worker, service_role;
comment on function public.start_screening_run(text, text, uuid[], text) is
  'Screening: abre uma execução (schedule = "system"; manual = e-mail de quem clicou), modo incremental ou full. search_ids vazio = todas as buscas ativas. Solta a execução parada há 5 min; com outra rodando, devolve run_in_progress.';

-- -----------------------------------------------------------------------------
-- 3) Motivos de exclusão (regra única)
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_exclusion_reasons(
  p_search_id uuid,
  p_manager_id bigint,
  p_seller_id text,
  p_manufacture_year integer,
  p_model_year integer,
  p_subcategory_id integer
)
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
  -- Ano: maior entre fabricação e modelo; ano não informado não exclui
  if v_search.min_year is not null
     and coalesce(greatest(p_manufacture_year, p_model_year), v_search.min_year) < v_search.min_year then
    v_reasons := v_reasons || 'below_min_year'::text;
  end if;
  if cardinality(v_search.allowed_subcategory_ids) > 0
     and (p_subcategory_id is null or not (p_subcategory_id = any (v_search.allowed_subcategory_ids))) then
    v_reasons := v_reasons || 'subcategory_not_allowed'::text;
  end if;
  return v_reasons;
end;
$$;
revoke execute on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer) from public, anon, authenticated;
comment on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer) is
  'Screening: motivos de exclusão do lote pela configuração da busca (uso interno: save_screening_offer e recalculate_screening_search).';

-- -----------------------------------------------------------------------------
-- 4) e 5) Gravação do lote e configuração da execução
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
                            'is_new', not v_exists,
                            'exclusion_reasons', to_jsonb(case when v_status = 'excluded' then v_reasons else '{}' end));
end;
$$;

create or replace function public.save_screening_offers(p_run_id uuid, p_search_id uuid, p_offers jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_item jsonb;
  v_result jsonb;
  v_counts jsonb := jsonb_build_object('saved', 0, 'new', 0, 'preselected', 0, 'excluded', 0, 'enabled', 0,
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
    if coalesce((v_result->>'is_new')::boolean, false) then
      v_counts := jsonb_set(v_counts, '{new}', to_jsonb((v_counts->>'new')::int + 1));
    end if;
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

-- -----------------------------------------------------------------------------
-- 6) Habilitados que saíram da lista e lotes vencidos (só db_edge_worker)
-- -----------------------------------------------------------------------------
-- p_offer_ids = todos os lotes da listagem com a palavra de financiamento (completa) desta busca.
-- Habilitado aberto que não está nela vira Desligado.
create or replace function public.disable_screening_missing_keyword(p_run_id uuid, p_search_id uuid, p_offer_ids bigint[])
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
  v_offer record;
  v_count integer := 0;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  for v_offer in
    select id from public.screening_offers
     where search_id = p_search_id and status = 'enabled' and closed_at is null
       and not (offer_id = any (coalesce(p_offer_ids, '{}')))
     for update
  loop
    update public.screening_offers set status = 'disabled' where id = v_offer.id;
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_offer.id, 'DISABLE', 'enabled', 'disabled', 'system',
            jsonb_build_object('run_id', p_run_id, 'reason', 'financing_keyword_removed'));
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('ok', true, 'disabled', v_count);
end;
$$;

-- Lotes da busca com a data de fim vencida: closed_at; Pré-selecionado e Fora dos filtros ainda
-- visíveis somem da tela (HIDE). Habilitado vencido = "Habilitado encerrado".
create or replace function public.close_screening_expired_offers(p_run_id uuid, p_search_id uuid)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
  v_offer record;
  v_closed integer := 0;
  v_hidden integer := 0;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  for v_offer in
    select id, status, hidden_at from public.screening_offers
     where search_id = p_search_id and closed_at is null and end_date < now()
     for update
  loop
    if v_offer.status in ('preselected', 'excluded') and v_offer.hidden_at is null then
      update public.screening_offers set closed_at = now(), hidden_at = now() where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'HIDE', v_offer.status, v_offer.status, 'system',
              jsonb_build_object('run_id', p_run_id, 'reason', 'end_date_passed'));
      v_hidden := v_hidden + 1;
    else
      update public.screening_offers set closed_at = now() where id = v_offer.id;
    end if;
    v_closed := v_closed + 1;
  end loop;
  return jsonb_build_object('ok', true, 'closed', v_closed, 'hidden', v_hidden);
end;
$$;

revoke execute on function public.disable_screening_missing_keyword(uuid, uuid, bigint[]) from public, anon, authenticated;
revoke execute on function public.close_screening_expired_offers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.disable_screening_missing_keyword(uuid, uuid, bigint[]) to db_edge_worker, service_role;
grant execute on function public.close_screening_expired_offers(uuid, uuid) to db_edge_worker, service_role;
comment on function public.disable_screening_missing_keyword(uuid, uuid, bigint[]) is
  'Screening: Habilitado aberto que saiu da listagem da palavra de financiamento vira Desligado.';
comment on function public.close_screening_expired_offers(uuid, uuid) is
  'Screening: lotes com data de fim vencida ganham closed_at; Pré-selecionado e Fora dos filtros somem da tela.';

-- -----------------------------------------------------------------------------
-- 7) Recálculo quando a configuração da busca muda (uso interno)
-- -----------------------------------------------------------------------------
-- Só lotes abertos e visíveis em Pré-selecionado ou Fora dos filtros (Aprovado, Negado, Habilitado
-- e Desligado não mudam pelos filtros). Grava o histórico com quem mudou a configuração.
create or replace function public.recalculate_screening_search(p_search_id uuid, p_actor text)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_offer record;
  v_reasons text[];
  v_excluded integer := 0;
  v_reopened integer := 0;
begin
  for v_offer in
    select id, status, exclusion_reasons, manager_id, seller_id, manufacture_year, model_year, subcategory_id
      from public.screening_offers
     where search_id = p_search_id and status in ('preselected', 'excluded')
       and hidden_at is null and closed_at is null
     for update
  loop
    v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_offer.manager_id, v_offer.seller_id,
                                                        v_offer.manufacture_year, v_offer.model_year, v_offer.subcategory_id);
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
revoke execute on function public.recalculate_screening_search(uuid, text) from public, anon, authenticated;
comment on function public.recalculate_screening_search(uuid, text) is
  'Screening: recalcula Pré-selecionado ⇄ Fora dos filtros dos lotes abertos da busca depois de mudar a configuração (uso interno das funções de cadastro).';

-- -----------------------------------------------------------------------------
-- 7) e 8) Funções das telas alteradas
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_search(p_payload jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_min_year integer;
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
    v_min_year := nullif(p_payload->>'min_year', '')::integer;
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
        min_year = v_min_year,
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
      insert into public.screening_searches (search_key, name, offer_filter, financing_keyword, min_year,
        allowed_subcategory_ids, alert_terms, max_capital_distance_km, is_active, updated_by)
      values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
        nullif(btrim(coalesce(p_payload->>'financing_keyword', '')), ''), v_min_year, v_subcats, v_terms, v_distance,
        coalesce((p_payload->>'is_active')::boolean, false), v_actor.email)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'search_key_in_use');
    when check_violation or not_null_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  -- Recalcula os lotes já gravados da busca (agente, vendedor, ano, subcategoria)
  perform public.recalculate_screening_search(v_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.save_screening_manager(
  p_search_id uuid,
  p_manager_id bigint,
  p_manager_name text default null,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_manager_id is null or p_manager_id <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_manager_id');
  end if;
  if not exists (select 1 from public.screening_searches where id = p_search_id) then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;
  insert into public.screening_managers (search_id, manager_id, manager_name, is_active, created_by, updated_by)
  values (p_search_id, p_manager_id, nullif(left(btrim(coalesce(p_manager_name, '')), 200), ''),
          coalesce(p_is_active, true), v_actor.email, v_actor.email)
  on conflict (search_id, manager_id) do update set
    manager_name = coalesce(excluded.manager_name, screening_managers.manager_name),
    is_active = excluded.is_active,
    updated_by = v_actor.email
  returning id into v_id;
  -- Recalcula os lotes já gravados da busca (agente, vendedor, ano, subcategoria)
  perform public.recalculate_screening_search(p_search_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.save_screening_blocked_seller(
  p_search_id uuid,
  p_seller_id text,
  p_seller_name text default null,
  p_reason text default null,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_seller text := nullif(btrim(coalesce(p_seller_id, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_seller is null or length(v_seller) > 50 then
    return jsonb_build_object('ok', false, 'error', 'invalid_seller_id');
  end if;
  if not exists (select 1 from public.screening_searches where id = p_search_id) then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'reason_too_long');
  end if;
  -- Já cadastrado: atualiza (desbloquear ou religar mantém o motivo gravado se não vier outro)
  update public.screening_blocked_sellers set
    seller_name = coalesce(nullif(left(btrim(coalesce(p_seller_name, '')), 200), ''), seller_name),
    reason = coalesce(v_reason, reason),
    is_active = coalesce(p_is_active, true),
    updated_by = v_actor.email
  where search_id = p_search_id and seller_id = v_seller
  returning id into v_id;
  if v_id is not null then
    -- Recalcula os lotes já gravados da busca (agente, vendedor, ano, subcategoria)
  perform public.recalculate_screening_search(p_search_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  -- Bloqueio novo exige motivo
  if v_reason is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;
  insert into public.screening_blocked_sellers (search_id, seller_id, seller_name, reason, is_active, created_by, updated_by)
  values (p_search_id, v_seller, nullif(left(btrim(coalesce(p_seller_name, '')), 200), ''), v_reason,
          coalesce(p_is_active, true), v_actor.email, v_actor.email)
  returning id into v_id;
  -- Recalcula os lotes já gravados da busca (agente, vendedor, ano, subcategoria)
  perform public.recalculate_screening_search(p_search_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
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
      'id', r.id, 'trigger_type', r.trigger_type, 'mode', r.mode, 'triggered_by', r.triggered_by,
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

commit;
