-- =============================================================================
-- Screening: lote que muda de tipo na Superbid passa para a busca certa
-- Migration: 20261224220000_screening_offer_changes_search.sql
--
-- 1. save_screening_offer: lote conhecido que vem aberto em outra busca passa para ela (search_id) e, se estava
--    marcado como encerrado, reabre. Antes era ignorado (skipped other_search) e ficava encerrado.
-- 2. Busca Caminhões: entram os tipos 10039 (Vans de Carga) e 10034 (Ônibus Rodoviário).
-- Não cria nem altera tabela. Pode rodar de novo.
-- =============================================================================
begin;

create or replace function public.save_screening_offer(p_run_id uuid, p_search_id uuid, p_offer jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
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
  v_accepts boolean;
  v_fipe_code text;
  v_on boolean;
  v_target text;
  v_missing text[] := '{}';
  v_fin jsonb;
  v_closed_reason text;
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
    v_accepts := coalesce((p_offer->>'accepts_financing')::boolean, false);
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
  -- O lote é de uma busca só. Veio aberto em outra: a Superbid mudou o tipo dele, e ele passa para ela
  if v_exists and v_old.search_id <> p_search_id and v_is_closed then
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
                                                      coalesce(nullif(p_offer->>'offer_value', '')::numeric, v_old.offer_value), v_old.fipe_value,
                                                      coalesce(p_offer->'offer_data'->'channel', v_old.offer_data->'channel'));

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

  -- Financiamento (A/F): ligado = palavra ou "Aceita financiamento" = Sim; completo = palavra + Sim
  -- + Código Fipe (só nas buscas com tabela FIPE). Ligado e incompleto = Habilitado com erro.
  v_fipe_code := nullif(btrim(coalesce(p_offer->>'superbid_fipe_code', '')), '');
  v_closed_reason := left(nullif(btrim(coalesce(p_offer->>'closed_reason', '')), ''), 50);
  v_on := v_has_keyword or v_accepts;
  if not v_has_keyword then v_missing := array_append(v_missing, 'keyword'); end if;
  if not v_accepts then v_missing := array_append(v_missing, 'accepts'); end if;
  if v_search.fipe_vehicle_type is not null and v_fipe_code is null then
    v_missing := array_append(v_missing, 'fipe_code');
  end if;
  v_target := case when cardinality(v_missing) = 0 then 'enabled' else 'enabled_error' end;
  -- Motor antigo (sem accepts_financing): só a palavra, sem "Habilitado com erro"
  if not (p_offer ? 'accepts_financing') then
    v_on := v_has_keyword;
    v_target := 'enabled';
    v_missing := '{}';
  end if;
  -- Lote lido na listagem (com os campos de financiamento): guarda em offer_data.financing
  if p_offer ? 'accepts_financing' then
    v_fin := jsonb_build_object('keyword', v_has_keyword, 'accepts', v_accepts, 'fipe_code', v_fipe_code,
                               'missing', to_jsonb(v_missing), 'read_at', now());
  end if;

  -- Situação
  if not v_exists then
    if v_on then v_status := v_target; v_operation := 'ENABLE';
    elsif cardinality(v_reasons) > 0 then v_status := 'excluded'; v_operation := 'EXCLUDE';
    else v_status := 'preselected'; v_operation := 'PRESELECT';
    end if;
  else
    v_status := v_old.status;
    if v_on and v_old.status is distinct from v_target then
      v_status := v_target; v_operation := 'ENABLE';
    elsif not v_on and v_old.status in ('enabled', 'enabled_error') then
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
      coalesce(p_offer->'offer_data', '{}'::jsonb) || case when v_fin is null then '{}'::jsonb else jsonb_build_object('financing', v_fin) end,
      p_offer->>'description', v_alerts,
      v_data_complete, case when v_data_complete then now() end,
      v_status, case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end,
      case when v_operation = 'ENABLE' then now() end, case when v_hide then now() end,
      case when v_is_closed then now() end, nullif(p_offer->>'visits', '')::integer,
      public.screening_matched_terms(v_terms),
      public.screening_mileage_from_text(v_text)
    )
    returning id into v_id;
  else
    v_id := v_old.id;
    update public.screening_offers set
      search_id = p_search_id,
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
      offer_data = (case when p_offer ? 'offer_data' then p_offer->'offer_data' else offer_data end)
                   || case when coalesce(v_fin, offer_data->'financing') is null then '{}'::jsonb
                        else jsonb_build_object('financing', coalesce(v_fin, offer_data->'financing')) end,
      description = case when p_offer ? 'description' then p_offer->>'description' else description end,
      -- Sem alertas na entrada: mantém os da Edge Function já gravados e refaz os do banco
      alerts = case when p_offer ? 'alerts' then v_alerts
                    else (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(alerts) a
                          where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term'))
                         || v_alerts end,
      data_complete = data_complete or v_data_complete,
      fetched_at = case when v_data_complete then now() else fetched_at end,
      status = v_status,
      exclusion_reasons = case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end,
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
                    else '{}'::jsonb end
            || case when v_status = 'enabled_error' then jsonb_build_object('missing', to_jsonb(v_missing))
                    else '{}'::jsonb end);
  end if;
  if v_hide then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, 'HIDE', v_status, v_status, 'system',
            jsonb_build_object('run_id', p_run_id) || case when v_closed_reason is null then '{}'::jsonb
                    else jsonb_build_object('reason', v_closed_reason) end);
  end if;
  -- Encerrado sem sumir da tela (Habilitado, Aprovado, Retirado...): registro CLOSE com o motivo
  if v_is_closed and v_exists and v_old.closed_at is null and not v_hide and v_closed_reason is not null then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, 'CLOSE', v_status, v_status, 'system', jsonb_build_object('run_id', p_run_id, 'reason', v_closed_reason));
  end if;

  return jsonb_build_object('ok', true, 'status', v_status, 'operation', v_operation, 'hidden', v_hide,
                            'is_new', not v_exists,
                            'exclusion_reasons', to_jsonb(case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end));
end;
$function$;

revoke all on function public.save_screening_offer(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_screening_offer(uuid, uuid, jsonb) to db_edge_worker, service_role;

update public.screening_searches
   set offer_filter = replace(offer_filter, 'product.subCategory.id:[', 'product.subCategory.id:[10039,10034,'),
       allowed_subcategory_ids = allowed_subcategory_ids || array[10039, 10034]
 where search_key = 'caminhoes'
   and offer_filter like '%product.subCategory.id:[%'
   and not (allowed_subcategory_ids && array[10039, 10034]);

commit;
