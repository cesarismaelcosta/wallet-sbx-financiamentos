-- =============================================================================
-- Screening: funções da busca (Edge Functions screening-daily e screening-run)
--
-- Só o db_edge_worker executa (e o service_role). Ele continua sem nenhuma permissão nas tabelas
-- screening_*: tudo passa por estas funções (security definer, search_path fixo).
--
-- 1) check_screening_runner()          -> true. Confere, no início da execução, que a conexão
--                                         usa o db_edge_worker com as permissões certas.
-- 2) start_screening_run(...)           -> abre uma execução. Antes, marca como "failed" a que está
--                                         "running" há mais de 15 min. Já tem outra rodando: recusa.
-- 3) get_screening_run_config(run_id)   -> buscas ativas da execução, com agentes aceitos, vendedores
--                                         bloqueados e os lotes já conhecidos ainda abertos.
-- 4) save_screening_offer(run_id, search_id, offer) -> grava um lote: decide a situação (pré-selecionado,
--                                         fora dos filtros, habilitado, desligado, encerrado), calcula a
--                                         distância até a capital, junta os alertas e grava o histórico
--                                         em screening_offer_updates quando a situação muda.
-- 5) finish_screening_run(...)          -> fecha a execução (success / failed) com as contagens.
-- 6) get_screening_user_role(email)     -> perfil ativo da pessoa no Screening (viewer, manager, admin)
--                                         ou null. Usado pelo screening-run (botão "Atualizar agora").
--
-- Regras de situação (save_screening_offer), actor "system":
-- - Lote com a palavra de financiamento da busca (has_financing_keyword) -> enabled (ENABLE).
-- - Lote enabled que perdeu a palavra -> disabled (DISABLE).
-- - Lote novo sem a palavra: com motivo de exclusão -> excluded (EXCLUDE); sem -> preselected (PRESELECT).
-- - preselected que passou a ter motivo -> excluded (EXCLUDE); excluded sem motivo -> preselected (REOPEN).
-- - approved e rejected não mudam pelos filtros (decisão manual), só pela palavra (ENABLE).
-- - Lote encerrado (is_closed) ainda preselected ou excluded e não escondido -> hidden_at (HIDE).
-- Motivos de exclusão (o banco decide, pela configuração da busca):
--   manager_not_allowed (agente fora da lista ativa), seller_blocked (vendedor bloqueado ativo),
--   below_min_year (maior entre fabricação e modelo abaixo do mínimo; ano não informado não exclui),
--   subcategory_not_allowed (lista de subcategorias não vazia e subcategoria fora dela).
-- Alertas que o banco calcula (os demais, como termos na descrição, vêm da Edge Function):
--   {type: "private_event"}, {type: "capital_distance", value: km} (acima de max_capital_distance_km),
--   {type: "city_not_found"} (cidade/UF não achada em screening_municipalities).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Apoio: nome da cidade normalizado (minúsculas, sem acento), igual ao da carga
-- -----------------------------------------------------------------------------
create or replace function public.normalize_screening_name(p_name text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select translate(lower(btrim(p_name)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
$$;
revoke execute on function public.normalize_screening_name(text) from public, anon, authenticated;
comment on function public.normalize_screening_name(text) is
  'Screening: nome em minúsculas e sem acento, igual a screening_municipalities.normalized_name. Uso interno.';

-- -----------------------------------------------------------------------------
-- 1) Conferência da conexão
-- -----------------------------------------------------------------------------
create or replace function public.check_screening_runner()
returns boolean
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select true;
$$;

-- -----------------------------------------------------------------------------
-- 2) Abrir execução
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

  -- Libera a execução presa (mais de 15 min rodando)
  update public.screening_runs
     set status = 'failed', finished_at = now(),
         error_message = 'Execução interrompida: passou de 15 minutos rodando.'
   where status = 'running' and started_at < now() - interval '15 minutes';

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

-- -----------------------------------------------------------------------------
-- 3) Configuração da execução
-- -----------------------------------------------------------------------------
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
          from public.screening_blocked_sellers b where b.search_id = s.id and b.is_active), '[]'::jsonb),
        -- Lotes já conhecidos e não encerrados: a Edge Function confere os que sumiram da listagem
        -- e pula a busca da oferta completa dos que já estão completos e atualizados.
        'known_offers', coalesce((
          select jsonb_agg(jsonb_build_object(
            'offer_id', o.offer_id, 'status', o.status, 'data_complete', o.data_complete,
            'fetched_at', o.fetched_at) order by o.offer_id)
          from public.screening_offers o
          where o.search_id = s.id and o.hidden_at is null
            and (o.end_date is null or o.end_date > now() - interval '1 day')), '[]'::jsonb)
      ) order by s.search_key)
      from public.screening_searches s
      where s.is_active
        and (cardinality(v_run.search_ids) = 0 or s.id = any (v_run.search_ids))
    ), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 4) Gravar um lote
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
      data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at
    ) values (
      p_search_id, v_offer_id, nullif(p_offer->>'event_id', '')::bigint, left(p_offer->>'event_description', 500),
      v_is_private, v_manager_id, left(p_offer->>'manager_name', 200),
      v_seller_id, left(p_offer->>'seller_name', 200), v_subcategory_id, left(p_offer->>'subcategory_name', 200),
      v_manufacture_year, v_model_year, nullif(p_offer->>'offer_value', '')::numeric(14, 2),
      left(v_city, 120), v_state, v_distance, nullif(p_offer->>'end_date', '')::timestamptz,
      coalesce(p_offer->'offer_data', '{}'::jsonb), p_offer->>'description', v_alerts,
      v_data_complete, case when v_data_complete then now() end,
      v_status, case when v_status = 'excluded' then v_reasons else '{}' end,
      case when v_status = 'enabled' then now() end, case when v_hide then now() end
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
-- 5) Fechar execução
-- -----------------------------------------------------------------------------
create or replace function public.finish_screening_run(
  p_run_id uuid,
  p_status text,
  p_counts jsonb default '{}'::jsonb,
  p_error_message text default null
)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if p_status is null or p_status not in ('success', 'failed') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;
  if p_counts is not null and jsonb_typeof(p_counts) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_counts');
  end if;
  update public.screening_runs
     set status = p_status, finished_at = now(), counts = coalesce(p_counts, '{}'::jsonb),
         error_message = left(p_error_message, 1000)
   where id = p_run_id and status = 'running';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6) Perfil de quem pede a execução manual
-- -----------------------------------------------------------------------------
-- Mesmo molde de has_screening_access: devolve só o perfil (ou null), sem expor a tabela.
create or replace function public.get_screening_user_role(p_email text)
returns text
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select role from public.screening_users
  where p_email is not null
    and length(btrim(p_email)) between 3 and 200
    and lower(email) = lower(btrim(p_email))
    and is_active = true
  limit 1;
$$;

-- -----------------------------------------------------------------------------
-- Permissões: só db_edge_worker e service_role
-- -----------------------------------------------------------------------------
revoke execute on function public.check_screening_runner() from public, anon, authenticated;
revoke execute on function public.start_screening_run(text, text, uuid[]) from public, anon, authenticated;
revoke execute on function public.get_screening_run_config(uuid) from public, anon, authenticated;
revoke execute on function public.save_screening_offer(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.finish_screening_run(uuid, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.get_screening_user_role(text) from public, anon, authenticated;

grant execute on function public.check_screening_runner() to db_edge_worker, service_role;
grant execute on function public.start_screening_run(text, text, uuid[]) to db_edge_worker, service_role;
grant execute on function public.get_screening_run_config(uuid) to db_edge_worker, service_role;
grant execute on function public.save_screening_offer(uuid, uuid, jsonb) to db_edge_worker, service_role;
grant execute on function public.finish_screening_run(uuid, text, jsonb, text) to db_edge_worker, service_role;
grant execute on function public.get_screening_user_role(text) to db_edge_worker, service_role;

comment on function public.check_screening_runner() is
  'Screening: confere que a conexão da Edge Function (db_edge_worker) pode chamar as funções do Screening.';
comment on function public.start_screening_run(text, text, uuid[]) is
  'Screening: abre uma execução (schedule = "system"; manual = e-mail de quem clicou). search_ids vazio = todas as buscas ativas. Marca como failed a execução presa há mais de 15 min; com outra rodando, devolve run_in_progress.';
comment on function public.get_screening_run_config(uuid) is
  'Screening: buscas ativas da execução, com agentes aceitos, vendedores bloqueados e lotes conhecidos não encerrados.';
comment on function public.save_screening_offer(uuid, uuid, jsonb) is
  'Screening: grava um lote da busca. O banco decide a situação e os motivos de exclusão, calcula a distância até a capital e grava o histórico em screening_offer_updates.';
comment on function public.finish_screening_run(uuid, text, jsonb, text) is
  'Screening: fecha a execução (success/failed) com as contagens e o erro.';

comment on function public.get_screening_user_role(text) is
  'Screening: perfil ativo (viewer, manager, admin) do e-mail em screening_users, ou null. Só o perfil; usado pelo screening-run.';

-- Comentário da tabela citava o nome provisório da função (screening_start_run)
comment on table public.screening_runs is
  'Screening: cada execução da busca. trigger_type: schedule (cron diário) ou manual (botão "Atualizar agora" no menu do módulo); triggered_by = e-mail de quem clicou ou "system"; search_ids vazio = todas as buscas ativas; counts = {found, preselected, excluded, enabled, hidden, errors}. Só uma execução "running" por vez (índice único parcial); a que passa de 15 min rodando é marcada como failed por start_screening_run e libera a próxima. "Atualizar agora" só para admin e manager do Screening. A tela mostra a última.';

commit;
