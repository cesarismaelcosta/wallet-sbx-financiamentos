/**
 * @fileoverview Screening — busca de lotes da Superbid para pré-seleção de financiamento (motor)
 * @path supabase/functions/_shared/screening-run.ts
 *
 * Usado por `screening-daily` (cron, HMAC) e `screening-run` (botão "Atualizar agora").
 *
 * [FLUXO]
 * 1. `startScreeningRun`: abre a execução no banco (`start_screening_run`). Uma por vez; a presa há
 *    mais de 15 min é marcada como "failed" pelo próprio banco.
 * 2. `executeScreeningRun` (em segundo plano, `EdgeRuntime.waitUntil`):
 *    - lê as buscas ativas da execução (`get_screening_run_config`);
 *    - por busca, lista os lotes abertos na API de ofertas da Superbid (produção), página a página,
 *      com `filter=<offer_filter>;statusId:1` (inclui evento privado; `searchType=opened` os exclui)
 *      e confere cada um com `isOpenOffer`;
 *    - 2ª listagem com a palavra de financiamento da busca: os lotes que voltam nela estão
 *      habilitados (`has_financing_keyword`). Se essa listagem falhar, a busca é pulada (sem ela o
 *      banco desligaria lotes habilitados por engano);
 *    - grava cada lote com `save_screening_offer` (o banco decide situação, motivos de exclusão,
 *      distância até a capital e histórico). A Edge Function só manda os dados do lote e os
 *      alertas de termos na descrição;
 *    - lote conhecido que sumiu da listagem: consulta pelo id; se encerrou, grava `is_closed`;
 *    - fecha a execução (`finish_screening_run`) com as contagens.
 * 3. Tempo: a execução para em `TIME_BUDGET_MS` e fecha como "failed" (tempo limite). O que
 *    faltou entra na próxima (gravar o mesmo lote de novo não duplica nada).
 *
 * [DADOS]
 * - offer_data = card do lote no formato da vitrine (`buildOfferCard` de `offer-query.ts`).
 * - A listagem já traz a oferta completa (inclusive a descrição em offerDescription): o lote vem
 *   com `data_complete = true`.
 * - Nada de dado pessoal no log: só ids de lote e contagens.
 *
 * [AMBIENTE] A busca usa sempre a API de produção da Superbid (os lotes reais), em todos os
 * ambientes do hub.
 *
 * Funções do banco (todas `security definer`, `search_path` fixo; só db_edge_worker e service_role
 * executam; o db_edge_worker não tem permissão nas tabelas screening_*). `normalize_screening_name`
 * é interna (chamada por `save_screening_offer`). Tabelas: migração 20261205120000.
 *
 * -------------------------------------------------------------------------
 * [BANCO] start_screening_run — migração 20261205150000
 * -------------------------------------------------------------------------
 * create or replace function public.start_screening_run(
 *   p_trigger_type text,
 *   p_triggered_by text,
 *   p_search_ids uuid[] default '{}'
 * )
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_search_ids uuid[] := coalesce(p_search_ids, '{}');
 *   v_run_id uuid;
 *   v_running record;
 * begin
 *   if p_trigger_type is null or p_trigger_type not in ('schedule', 'manual') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_trigger_type');
 *   end if;
 *   if p_trigger_type = 'schedule' and p_triggered_by is distinct from 'system' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
 *   end if;
 *   if p_trigger_type = 'manual'
 *      and (p_triggered_by is null or p_triggered_by !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_triggered_by) > 200) then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
 *   end if;
 *   if cardinality(v_search_ids) > 20 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_search_ids');
 *   end if;
 *   -- Busca pedida tem que existir e estar ativa
 *   if cardinality(v_search_ids) > 0 and exists (
 *     select 1 from unnest(v_search_ids) as s(id)
 *     where not exists (select 1 from public.screening_searches ss where ss.id = s.id and ss.is_active)
 *   ) then
 *     return jsonb_build_object('ok', false, 'error', 'search_not_active');
 *   end if;
 *   if cardinality(v_search_ids) = 0 and not exists (select 1 from public.screening_searches where is_active) then
 *     return jsonb_build_object('ok', false, 'error', 'no_active_search');
 *   end if;
 *
 *   -- Libera a execução presa (mais de 15 min rodando)
 *   update public.screening_runs
 *      set status = 'failed', finished_at = now(),
 *          error_message = 'Execução interrompida: passou de 15 minutos rodando.'
 *    where status = 'running' and started_at < now() - interval '15 minutes';
 *
 *   begin
 *     insert into public.screening_runs (trigger_type, triggered_by, search_ids)
 *     values (p_trigger_type, p_triggered_by, v_search_ids)
 *     returning id into v_run_id;
 *   exception when unique_violation then
 *     select id, started_at, triggered_by into v_running
 *       from public.screening_runs where status = 'running' limit 1;
 *     return jsonb_build_object('ok', false, 'error', 'run_in_progress',
 *                               'running_since', v_running.started_at,
 *                               'running_triggered_by', v_running.triggered_by);
 *   end;
 *
 *   return jsonb_build_object('ok', true, 'run_id', v_run_id);
 * end;
 * $$;
 * revoke execute on function public.start_screening_run(text, text, uuid[]) from public, anon, authenticated;
 * grant execute on function public.start_screening_run(text, text, uuid[]) to db_edge_worker, service_role;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_run_config — migração 20261205150000
 * -------------------------------------------------------------------------
 * create or replace function public.get_screening_run_config(p_run_id uuid)
 * returns jsonb
 * language plpgsql
 * stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_run public.screening_runs%rowtype;
 * begin
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *
 *   return jsonb_build_object(
 *     'ok', true,
 *     'run_id', v_run.id,
 *     'trigger_type', v_run.trigger_type,
 *     'searches', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', s.id,
 *         'search_key', s.search_key,
 *         'name', s.name,
 *         'offer_filter', s.offer_filter,
 *         'financing_keyword', s.financing_keyword,
 *         'min_year', s.min_year,
 *         'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids),
 *         'alert_terms', to_jsonb(s.alert_terms),
 *         'max_capital_distance_km', s.max_capital_distance_km,
 *         'manager_ids', coalesce((
 *           select jsonb_agg(m.manager_id order by m.manager_id)
 *           from public.screening_managers m where m.search_id = s.id and m.is_active), '[]'::jsonb),
 *         'blocked_seller_ids', coalesce((
 *           select jsonb_agg(b.seller_id order by b.seller_id)
 *           from public.screening_blocked_sellers b where b.search_id = s.id and b.is_active), '[]'::jsonb),
 *         -- Lotes já conhecidos e não encerrados: a Edge Function confere os que sumiram da listagem
 *         -- e pula a busca da oferta completa dos que já estão completos e atualizados.
 *         'known_offers', coalesce((
 *           select jsonb_agg(jsonb_build_object(
 *             'offer_id', o.offer_id, 'status', o.status, 'data_complete', o.data_complete,
 *             'fetched_at', o.fetched_at) order by o.offer_id)
 *           from public.screening_offers o
 *           where o.search_id = s.id and o.hidden_at is null
 *             and (o.end_date is null or o.end_date > now() - interval '1 day')), '[]'::jsonb)
 *       ) order by s.search_key)
 *       from public.screening_searches s
 *       where s.is_active
 *         and (cardinality(v_run.search_ids) = 0 or s.id = any (v_run.search_ids))
 *     ), '[]'::jsonb)
 *   );
 * end;
 * $$;
 * revoke execute on function public.get_screening_run_config(uuid) from public, anon, authenticated;
 * grant execute on function public.get_screening_run_config(uuid) to db_edge_worker, service_role;
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_offer — migração 20261205150000
 * -------------------------------------------------------------------------
 * create or replace function public.save_screening_offer(p_run_id uuid, p_search_id uuid, p_offer jsonb)
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_run public.screening_runs%rowtype;
 *   v_search public.screening_searches%rowtype;
 *   v_old public.screening_offers%rowtype;
 *   v_exists boolean;
 *   v_offer_id bigint;
 *   v_manager_id bigint;
 *   v_seller_id text;
 *   v_subcategory_id integer;
 *   v_manufacture_year integer;
 *   v_model_year integer;
 *   v_city text;
 *   v_state text;
 *   v_is_private boolean;
 *   v_has_keyword boolean;
 *   v_is_closed boolean;
 *   v_data_complete boolean;
 *   v_reasons text[] := '{}';
 *   v_alerts jsonb;
 *   v_distance numeric;
 *   v_city_found boolean := false;
 *   v_status text;
 *   v_operation text;
 *   v_hide boolean := false;
 *   v_id uuid;
 * begin
 *   -- Execução e busca
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   select * into v_search from public.screening_searches where id = p_search_id;
 *   if not found or not v_search.is_active
 *      or (cardinality(v_run.search_ids) > 0 and not (p_search_id = any (v_run.search_ids))) then
 *     return jsonb_build_object('ok', false, 'error', 'search_not_in_run');
 *   end if;
 *
 *   -- Entrada
 *   if p_offer is null or jsonb_typeof(p_offer) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   begin
 *     v_offer_id := (p_offer->>'offer_id')::bigint;
 *     v_manager_id := nullif(p_offer->>'manager_id', '')::bigint;
 *     v_subcategory_id := nullif(p_offer->>'subcategory_id', '')::integer;
 *     v_manufacture_year := nullif(p_offer->>'manufacture_year', '')::integer;
 *     v_model_year := nullif(p_offer->>'model_year', '')::integer;
 *     v_is_private := coalesce((p_offer->>'is_private_event')::boolean, false);
 *     v_has_keyword := coalesce((p_offer->>'has_financing_keyword')::boolean, false);
 *     v_is_closed := coalesce((p_offer->>'is_closed')::boolean, false);
 *     v_data_complete := coalesce((p_offer->>'data_complete')::boolean, false);
 *   exception when others then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end;
 *   if v_offer_id is null or v_offer_id <= 0 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   if p_offer ? 'offer_data' and jsonb_typeof(p_offer->'offer_data') <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   if p_offer ? 'alerts' and jsonb_typeof(p_offer->'alerts') <> 'array' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   v_seller_id := nullif(btrim(p_offer->>'seller_id'), '');
 *   v_city := nullif(btrim(p_offer->>'city'), '');
 *   v_state := upper(nullif(btrim(p_offer->>'state'), ''));
 *   if v_state is not null and v_state !~ '^[A-Z]{2}$' then
 *     v_state := null;
 *   end if;
 *
 *   select * into v_old from public.screening_offers where offer_id = v_offer_id;
 *   v_exists := found;
 *   -- O lote é de uma busca só (o primeiro que achou)
 *   if v_exists and v_old.search_id <> p_search_id then
 *     return jsonb_build_object('ok', true, 'skipped', 'other_search', 'status', v_old.status);
 *   end if;
 *   -- Lote conhecido: campo que não veio (ex.: lote encerrado, fora da listagem) fica com o valor gravado
 *   if v_exists then
 *     if not (p_offer ? 'manager_id') then v_manager_id := v_old.manager_id; end if;
 *     if not (p_offer ? 'seller_id') then v_seller_id := v_old.seller_id; end if;
 *     if not (p_offer ? 'subcategory_id') then v_subcategory_id := v_old.subcategory_id; end if;
 *     if not (p_offer ? 'manufacture_year') then v_manufacture_year := v_old.manufacture_year; end if;
 *     if not (p_offer ? 'model_year') then v_model_year := v_old.model_year; end if;
 *     if not (p_offer ? 'is_private_event') then v_is_private := v_old.is_private_event; end if;
 *     v_city := coalesce(v_city, v_old.city);
 *     v_state := coalesce(v_state, v_old.state);
 *   end if;
 *
 *   -- Motivos de exclusão (pela configuração da busca)
 *   if v_manager_id is null or not exists (
 *     select 1 from public.screening_managers
 *     where search_id = p_search_id and manager_id = v_manager_id and is_active) then
 *     v_reasons := v_reasons || 'manager_not_allowed'::text;
 *   end if;
 *   if v_seller_id is not null and exists (
 *     select 1 from public.screening_blocked_sellers
 *     where search_id = p_search_id and seller_id = v_seller_id and is_active) then
 *     v_reasons := v_reasons || 'seller_blocked'::text;
 *   end if;
 *   if v_search.min_year is not null
 *      and coalesce(greatest(v_manufacture_year, v_model_year), v_search.min_year) < v_search.min_year then
 *     v_reasons := v_reasons || 'below_min_year'::text;
 *   end if;
 *   if cardinality(v_search.allowed_subcategory_ids) > 0
 *      and (v_subcategory_id is null or not (v_subcategory_id = any (v_search.allowed_subcategory_ids))) then
 *     v_reasons := v_reasons || 'subcategory_not_allowed'::text;
 *   end if;
 *
 *   -- Distância até a capital da UF (linha reta, km)
 *   if v_city is not null and v_state is not null then
 *     select round((6371 * 2 * asin(sqrt(
 *              power(sin(radians(c.latitude - m.latitude) / 2), 2)
 *              + cos(radians(m.latitude)) * cos(radians(c.latitude))
 *                * power(sin(radians(c.longitude - m.longitude) / 2), 2))))::numeric, 1)
 *       into v_distance
 *       from public.screening_municipalities m
 *       join public.screening_municipalities c on c.state = m.state and c.is_capital
 *      where m.state = v_state and m.normalized_name = public.normalize_screening_name(v_city)
 *      limit 1;
 *     v_city_found := found;
 *   end if;
 *
 *   -- Alertas: os da Edge Function (sem os tipos que o banco calcula) + os do banco
 *   select coalesce(jsonb_agg(a), '[]'::jsonb) into v_alerts
 *     from jsonb_array_elements(coalesce(p_offer->'alerts', '[]'::jsonb)) a
 *    where jsonb_typeof(a) = 'object'
 *      and coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found');
 *   if v_is_private then
 *     v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'private_event'));
 *   end if;
 *   if not v_city_found then
 *     v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'city_not_found'));
 *   elsif v_search.max_capital_distance_km is not null and v_distance > v_search.max_capital_distance_km then
 *     v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'capital_distance', 'value', v_distance));
 *   end if;
 *
 *   -- Situação
 *   if not v_exists then
 *     if v_has_keyword then v_status := 'enabled'; v_operation := 'ENABLE';
 *     elsif cardinality(v_reasons) > 0 then v_status := 'excluded'; v_operation := 'EXCLUDE';
 *     else v_status := 'preselected'; v_operation := 'PRESELECT';
 *     end if;
 *   else
 *     v_status := v_old.status;
 *     if v_has_keyword and v_old.status <> 'enabled' then
 *       v_status := 'enabled'; v_operation := 'ENABLE';
 *     elsif not v_has_keyword and v_old.status = 'enabled' then
 *       v_status := 'disabled'; v_operation := 'DISABLE';
 *     elsif v_old.status = 'preselected' and cardinality(v_reasons) > 0 then
 *       v_status := 'excluded'; v_operation := 'EXCLUDE';
 *     elsif v_old.status = 'excluded' and cardinality(v_reasons) = 0 then
 *       v_status := 'preselected'; v_operation := 'REOPEN';
 *     end if;
 *   end if;
 *   -- Encerrado sem avaliação: some da tela (o HIDE vem depois da mudança de situação, se houver)
 *   if v_is_closed and v_status in ('preselected', 'excluded')
 *      and (not v_exists or v_old.hidden_at is null) then
 *     v_hide := true;
 *   end if;
 *
 *   if not v_exists then
 *     insert into public.screening_offers (
 *       search_id, offer_id, event_id, event_description, is_private_event, manager_id, manager_name,
 *       seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year,
 *       offer_value, city, state, capital_distance_km, end_date, offer_data, description, alerts,
 *       data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at
 *     ) values (
 *       p_search_id, v_offer_id, nullif(p_offer->>'event_id', '')::bigint, left(p_offer->>'event_description', 500),
 *       v_is_private, v_manager_id, left(p_offer->>'manager_name', 200),
 *       v_seller_id, left(p_offer->>'seller_name', 200), v_subcategory_id, left(p_offer->>'subcategory_name', 200),
 *       v_manufacture_year, v_model_year, nullif(p_offer->>'offer_value', '')::numeric(14, 2),
 *       left(v_city, 120), v_state, v_distance, nullif(p_offer->>'end_date', '')::timestamptz,
 *       coalesce(p_offer->'offer_data', '{}'::jsonb), p_offer->>'description', v_alerts,
 *       v_data_complete, case when v_data_complete then now() end,
 *       v_status, case when v_status = 'excluded' then v_reasons else '{}' end,
 *       case when v_status = 'enabled' then now() end, case when v_hide then now() end
 *     )
 *     returning id into v_id;
 *   else
 *     v_id := v_old.id;
 *     update public.screening_offers set
 *       event_id = coalesce(nullif(p_offer->>'event_id', '')::bigint, event_id),
 *       event_description = coalesce(left(p_offer->>'event_description', 500), event_description),
 *       is_private_event = v_is_private,
 *       manager_id = v_manager_id,
 *       manager_name = coalesce(left(p_offer->>'manager_name', 200), manager_name),
 *       seller_id = v_seller_id,
 *       seller_name = coalesce(left(p_offer->>'seller_name', 200), seller_name),
 *       subcategory_id = v_subcategory_id,
 *       subcategory_name = coalesce(left(p_offer->>'subcategory_name', 200), subcategory_name),
 *       manufacture_year = v_manufacture_year,
 *       model_year = v_model_year,
 *       offer_value = coalesce(nullif(p_offer->>'offer_value', '')::numeric(14, 2), offer_value),
 *       city = coalesce(left(v_city, 120), city),
 *       state = coalesce(v_state, state),
 *       capital_distance_km = case when v_city_found then v_distance else capital_distance_km end,
 *       end_date = coalesce(nullif(p_offer->>'end_date', '')::timestamptz, end_date),
 *       -- Oferta completa e descrição: só troca quando vierem (a Edge Function pula a busca completa
 *       -- de lote já completo e atualizado)
 *       offer_data = case when p_offer ? 'offer_data' then p_offer->'offer_data' else offer_data end,
 *       description = case when p_offer ? 'description' then p_offer->>'description' else description end,
 *       -- Sem alertas na entrada: mantém os da Edge Function já gravados e refaz os do banco
 *       alerts = case when p_offer ? 'alerts' then v_alerts
 *                     else (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(alerts) a
 *                           where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found'))
 *                          || v_alerts end,
 *       data_complete = data_complete or v_data_complete,
 *       fetched_at = case when v_data_complete then now() else fetched_at end,
 *       status = v_status,
 *       exclusion_reasons = case when v_status = 'excluded' then v_reasons else '{}' end,
 *       enabled_at = case when v_operation = 'ENABLE' then now() else enabled_at end,
 *       hidden_at = case when v_hide then now() else hidden_at end,
 *       last_seen_at = case when v_is_closed then last_seen_at else now() end
 *     where id = v_id;
 *   end if;
 *
 *   -- Histórico
 *   if v_operation is not null then
 *     insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *     values (v_id, v_operation, case when v_exists then v_old.status end, v_status, 'system',
 *             jsonb_build_object('run_id', p_run_id)
 *             || case when v_status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_reasons))
 *                     else '{}'::jsonb end);
 *   end if;
 *   if v_hide then
 *     insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *     values (v_id, 'HIDE', v_status, v_status, 'system', jsonb_build_object('run_id', p_run_id));
 *   end if;
 *
 *   return jsonb_build_object('ok', true, 'status', v_status, 'operation', v_operation, 'hidden', v_hide,
 *                             'exclusion_reasons', to_jsonb(case when v_status = 'excluded' then v_reasons else '{}' end));
 * end;
 * $$;
 * revoke execute on function public.save_screening_offer(uuid, uuid, jsonb) from public, anon, authenticated;
 * grant execute on function public.save_screening_offer(uuid, uuid, jsonb) to db_edge_worker, service_role;
 *
 * -------------------------------------------------------------------------
 * [BANCO] finish_screening_run — migração 20261205150000
 * -------------------------------------------------------------------------
 * create or replace function public.finish_screening_run(
 *   p_run_id uuid,
 *   p_status text,
 *   p_counts jsonb default '{}'::jsonb,
 *   p_error_message text default null
 * )
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * begin
 *   if p_status is null or p_status not in ('success', 'failed') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_status');
 *   end if;
 *   if p_counts is not null and jsonb_typeof(p_counts) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_counts');
 *   end if;
 *   update public.screening_runs
 *      set status = p_status, finished_at = now(), counts = coalesce(p_counts, '{}'::jsonb),
 *          error_message = left(p_error_message, 1000)
 *    where id = p_run_id and status = 'running';
 *   if not found then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   return jsonb_build_object('ok', true);
 * end;
 * $$;
 * revoke execute on function public.finish_screening_run(uuid, text, jsonb, text) from public, anon, authenticated;
 * grant execute on function public.finish_screening_run(uuid, text, jsonb, text) to db_edge_worker, service_role;
 *
 * -------------------------------------------------------------------------
 * [BANCO] normalize_screening_name — migração 20261205150000
 * -------------------------------------------------------------------------
 * create or replace function public.normalize_screening_name(p_name text)
 * returns text
 * language sql
 * immutable
 * set search_path to 'public', 'pg_temp'
 * as $$
 *   select translate(lower(btrim(p_name)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
 * $$;
 * revoke execute on function public.normalize_screening_name(text) from public, anon, authenticated;
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "./db.ts";
import { debugLog, logError } from "./logger.ts";
import { OFFER_BASE_URLS, UF_STATE_MAP, buildOfferCard } from "./offer-query.ts";
import { isOpenOffer, isPrivateEventOffer, type UpstreamOfferStatusFields } from "./upstream-offer.ts";
import type { UpstreamGroup, UpstreamOffer } from "./hydrate-data.ts";

// =========================================================================
// [1] LIMITES
// =========================================================================

/** Lotes por página na API de ofertas (mesmo teto da vitrine). */
const PAGE_SIZE = 60;
/** Teto de páginas por listagem (60 x 50 = 3.000 lotes por busca). */
const MAX_PAGES = 50;
/** Tempo máximo de uma execução (a Edge Function tem limite de parede; deixa folga). */
const TIME_BUDGET_MS = 120_000;
/** Tempo máximo de cada chamada à API de ofertas. */
const FETCH_TIMEOUT_MS = 15_000;
/** Gravações simultâneas (o pool do db_edge_worker tem 2 conexões, ver `_shared/db.ts`). */
const SAVE_CONCURRENCY = 2;
/** Teto de lotes sumidos da listagem conferidos pelo id em cada busca. */
const CLOSED_CHECK_LIMIT = 100;
/** Tamanho do trecho da descrição guardado no alerta de termo. */
const EXCERPT_RADIUS = 60;

const OFFER_BASE_URL = OFFER_BASE_URLS.production;
const UPSTREAM_INIT: RequestInit = {
  method: "GET",
  headers: { Accept: "application/json", Origin: "https://www.superbid.net", Referer: "https://www.superbid.net/" },
};

// =========================================================================
// [2] TIPOS
// =========================================================================

/** Lote como vem da listagem (campos do card + os de situação). */
type RawOffer = UpstreamOffer & { statusId?: number | null };

/** Lote já gravado e não encerrado (de `get_screening_run_config`). */
type KnownOffer = { offer_id: number; status: string; data_complete: boolean; fetched_at: string | null };

/** Busca ativa da execução (de `get_screening_run_config`). */
type ScreeningSearch = {
  id: string;
  search_key: string;
  name: string;
  offer_filter: string;
  financing_keyword: string | null;
  min_year: number | null;
  allowed_subcategory_ids: number[];
  alert_terms: string[];
  max_capital_distance_km: number | null;
  manager_ids: number[];
  blocked_seller_ids: string[];
  known_offers: KnownOffer[];
};

/** Contagens gravadas em `screening_runs.counts`. */
export type ScreeningCounts = {
  found: number;
  preselected: number;
  excluded: number;
  enabled: number;
  disabled: number;
  reopened: number;
  hidden: number;
  closed_checked: number;
  skipped_searches: number;
  errors: number;
};

/** Resultado de `startScreeningRun`. */
export type StartRunResult =
  | { ok: true; runId: string }
  | { ok: false; error: string; runningSince?: string };

/** Resposta das funções do banco (`{ ok, error?, ... }`). */
type DbResult = { ok?: boolean; error?: string; [key: string]: unknown };

// =========================================================================
// [3] UTILITÁRIOS
// =========================================================================

/** Texto em minúsculas e sem acento (mesma regra de `normalize_screening_name` no banco). */
function normalizeText(value: string): string {
  return value.normalize("NFC").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Estado como vem da Superbid (nome) → UF. Já em UF ou desconhecido: UF ou null. */
const UF_BY_STATE_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(UF_STATE_MAP).map(([uf, name]) => [normalizeText(name), uf]),
);
function stateToUf(state: string | undefined): string | null {
  const value = String(state ?? "").trim();
  if (/^[A-Za-z]{2}$/.test(value)) return value.toUpperCase();
  return UF_BY_STATE_NAME[normalizeText(value)] ?? null;
}

/** Valor de uma propriedade do template do produto (ex.: identificacao/anofabricacao). */
function templateValue(groups: UpstreamGroup[], groupId: string, propId: string): string | undefined {
  return groups.find((g) => g.id === groupId)?.properties.find((p) => p.id === propId)?.value;
}

/** Ano válido ou null. */
function toYear(value: string | undefined): number | null {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

/** Inteiro positivo ou null. */
function toPositiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Alertas de termos na descrição: cada termo da busca achado (sem diferenciar maiúsculas e
 * acentos) vira `{ type: "term", term, excerpt }`, com um trecho em volta. Só alerta, não exclui.
 */
function findTermAlerts(description: string, terms: string[]): Array<Record<string, string>> {
  if (!description || terms.length === 0) return [];
  const original = description.normalize("NFC");
  const haystack = normalizeText(original);
  const alerts: Array<Record<string, string>> = [];
  for (const term of terms) {
    const needle = normalizeText(String(term ?? "").trim());
    if (!needle) continue;
    const at = haystack.indexOf(needle);
    if (at < 0) continue;
    const start = Math.max(0, at - EXCERPT_RADIUS);
    const end = Math.min(original.length, at + needle.length + EXCERPT_RADIUS);
    const excerpt = `${start > 0 ? "…" : ""}${original.slice(start, end).replace(/\s+/g, " ").trim()}${end < original.length ? "…" : ""}`;
    alerts.push({ type: "term", term: String(term).trim(), excerpt });
  }
  return alerts;
}

/** Executa `worker` sobre `items` com teto de concorrência (mesmo molde do notification-dispatcher). */
async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  const executing: Promise<void>[] = [];
  for (const item of items) {
    const p = worker(item).then(() => {
      executing.splice(executing.indexOf(p), 1);
    });
    executing.push(p);
    if (executing.length >= limit) await Promise.race(executing);
  }
  await Promise.all(executing);
}

// =========================================================================
// [4] API DE OFERTAS DA SUPERBID
// =========================================================================

/** Uma página da listagem de lotes abertos da busca (com ou sem a palavra de financiamento). */
async function fetchOffersPage(filter: string, keyword: string | null, pageNumber: number): Promise<{ offers: RawOffer[]; total: number }> {
  const params = new URLSearchParams();
  params.append("portalId", "[2,15]");
  params.append("locale", "pt_BR");
  params.append("timeZoneId", "America/Sao_Paulo");
  params.append("requestOrigin", "marketplace");
  if (keyword) params.append("keyword", keyword);
  // statusId:1 no filtro (e não searchType=opened): traz também lote de evento privado
  params.append("filter", `${filter};statusId:1`);
  params.append("orderBy", "endDate:asc");
  params.append("pageNumber", String(pageNumber));
  params.append("pageSize", String(PAGE_SIZE));

  const response = await fetch(`${OFFER_BASE_URL}/offers/?${params.toString()}`, {
    ...UPSTREAM_INIT,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`UPSTREAM_HTTP_${response.status}`);
  const data = (await response.json()) as { offers?: RawOffer[]; total?: number; totalElements?: number };
  const offers = Array.isArray(data.offers) ? data.offers : [];
  return { offers, total: Number(data.total ?? data.totalElements ?? offers.length) || 0 };
}

/** Todos os lotes abertos da busca (até MAX_PAGES ou o fim do tempo). */
async function listOpenOffers(filter: string, keyword: string | null, deadline: number): Promise<{ offers: RawOffer[]; complete: boolean }> {
  const offers: RawOffer[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (Date.now() > deadline) return { offers, complete: false };
    const { offers: batch, total } = await fetchOffersPage(filter, keyword, page);
    for (const offer of batch) {
      if (isOpenOffer(offer as unknown as UpstreamOfferStatusFields)) offers.push(offer);
    }
    if (batch.length < PAGE_SIZE || page * PAGE_SIZE >= total) return { offers, complete: true };
  }
  return { offers, complete: false };
}

/** O lote encerrou (ou saiu da API)? Consulta pelo id, sem `searchType` (pega evento privado). */
async function isOfferClosed(offerId: number): Promise<boolean> {
  const params = new URLSearchParams({
    portalId: "[2,15]",
    locale: "pt_BR",
    timeZoneId: "America/Sao_Paulo",
    filter: `id:[${offerId}]`,
    pageNumber: "1",
    pageSize: "1",
    requestOrigin: "marketplace",
  });
  const response = await fetch(`${OFFER_BASE_URL}/offers/?${params.toString()}`, {
    ...UPSTREAM_INIT,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`UPSTREAM_HTTP_${response.status}`);
  const data = (await response.json()) as { offers?: RawOffer[] };
  const offer = data.offers?.[0];
  return !offer || !isOpenOffer(offer as unknown as UpstreamOfferStatusFields);
}

// =========================================================================
// [5] MONTAGEM DO LOTE PARA O BANCO
// =========================================================================

/** Dados do lote para `save_screening_offer` (o banco decide situação e motivos). */
function buildSavePayload(raw: RawOffer, hasKeyword: boolean, alertTerms: string[]): Record<string, unknown> {
  const groups = raw.product?.template?.groups || [];
  const description = raw.offerDescription?.offerDescription || raw.product?.shortDesc || "";
  const location = raw.product?.location;
  return {
    offer_id: Number(raw.id),
    event_id: toPositiveInt(raw.auction?.id),
    event_description: raw.auction?.desc || null,
    is_private_event: isPrivateEventOffer(raw as unknown as UpstreamOfferStatusFields),
    manager_id: toPositiveInt(raw.manager?.id),
    manager_name: raw.manager?.name || null,
    seller_id: raw.seller?.id ? String(raw.seller.id) : null,
    seller_name: raw.seller?.company?.[0]?.fantasyName || raw.seller?.name || null,
    subcategory_id: toPositiveInt(raw.product?.subCategory?.id),
    subcategory_name: raw.product?.subCategory?.description || null,
    manufacture_year: toYear(templateValue(groups, "identificacao", "anofabricacao")),
    model_year: toYear(templateValue(groups, "identificacao", "anomodelo")),
    offer_value: raw.price || raw.offerDetail?.referenceValue || null,
    city: location?.city || null,
    state: stateToUf(location?.state),
    end_date: raw.endDate || null,
    offer_data: buildOfferCard(raw),
    description,
    alerts: findTermAlerts(description, alertTerms),
    data_complete: true,
    has_financing_keyword: hasKeyword,
    is_closed: false,
  };
}

// =========================================================================
// [6] BANCO (funções do Screening, só db_edge_worker executa)
// =========================================================================

/** Abre a execução. `searchId` = uma busca só; sem ele, todas as ativas. */
export async function startScreeningRun(
  triggerType: "schedule" | "manual",
  triggeredBy: string,
  searchId: string | null,
): Promise<StartRunResult> {
  const [row] = await sql`
    select public.start_screening_run(
      ${triggerType}, ${triggeredBy},
      case when ${searchId}::uuid is null then '{}'::uuid[] else array[${searchId}::uuid] end
    ) as r`;
  const result = (row?.r ?? {}) as DbResult;
  if (result.ok === true && typeof result.run_id === "string") return { ok: true, runId: result.run_id };
  return {
    ok: false,
    error: String(result.error || "start_failed"),
    runningSince: typeof result.running_since === "string" ? result.running_since : undefined,
  };
}

/** Grava um lote; devolve a resposta do banco. */
async function saveOffer(runId: string, searchId: string, payload: Record<string, unknown>): Promise<DbResult> {
  const [row] = await sql`
    select public.save_screening_offer(${runId}::uuid, ${searchId}::uuid, ${JSON.stringify(payload)}::jsonb) as r`;
  return (row?.r ?? {}) as DbResult;
}

/** Fecha a execução. */
async function finishRun(runId: string, status: "success" | "failed", counts: ScreeningCounts, errorMessage: string | null): Promise<void> {
  await sql`
    select public.finish_screening_run(${runId}::uuid, ${status}, ${JSON.stringify(counts)}::jsonb, ${errorMessage}) as r`;
}

// =========================================================================
// [7] EXECUÇÃO
// =========================================================================

/** Soma na contagem a operação devolvida pelo banco. */
function countResult(counts: ScreeningCounts, result: DbResult): void {
  if (result.ok !== true) {
    counts.errors++;
    return;
  }
  switch (result.operation) {
    case "PRESELECT": counts.preselected++; break;
    case "EXCLUDE": counts.excluded++; break;
    case "ENABLE": counts.enabled++; break;
    case "DISABLE": counts.disabled++; break;
    case "REOPEN": counts.reopened++; break;
  }
  if (result.hidden === true) counts.hidden++;
}

/** Uma busca: listagens, gravação dos lotes e conferência dos lotes que sumiram. */
async function runSearch(runId: string, search: ScreeningSearch, counts: ScreeningCounts, deadline: number): Promise<boolean> {
  // Lotes com a palavra de financiamento (habilitados)
  const keywordIds = new Set<string>();
  let keywordOffers: RawOffer[] = [];
  if (search.financing_keyword) {
    const listed = await listOpenOffers(search.offer_filter, search.financing_keyword, deadline);
    if (!listed.complete) return false;
    keywordOffers = listed.offers;
    for (const offer of keywordOffers) keywordIds.add(String(offer.id));
  }

  // Todos os lotes abertos da busca
  const listed = await listOpenOffers(search.offer_filter, null, deadline);
  const byId = new Map<string, RawOffer>();
  for (const offer of [...listed.offers, ...keywordOffers]) byId.set(String(offer.id), offer);
  counts.found += byId.size;
  debugLog(`[screening] Busca ${search.search_key}: ${byId.size} lotes abertos (${keywordIds.size} com a palavra).`);

  await runWithConcurrency([...byId.values()], SAVE_CONCURRENCY, async (raw) => {
    if (Date.now() > deadline) return;
    try {
      const payload = buildSavePayload(raw, keywordIds.has(String(raw.id)), search.alert_terms || []);
      countResult(counts, await saveOffer(runId, search.id, payload));
    } catch (err) {
      counts.errors++;
      logError("[screening] Falha ao gravar lote", err, { offerId: String(raw.id), searchKey: search.search_key });
    }
  });

  // Lotes conhecidos que sumiram da listagem: encerrados? (só com a listagem completa)
  if (!listed.complete) return false;
  const missing = (search.known_offers || []).filter((k) => !byId.has(String(k.offer_id))).slice(0, CLOSED_CHECK_LIMIT);
  await runWithConcurrency(missing, SAVE_CONCURRENCY, async (known) => {
    if (Date.now() > deadline) return;
    try {
      counts.closed_checked++;
      if (await isOfferClosed(known.offer_id)) {
        countResult(counts, await saveOffer(runId, search.id, { offer_id: known.offer_id, is_closed: true }));
      }
    } catch (err) {
      counts.errors++;
      logError("[screening] Falha ao conferir lote encerrado", err, { offerId: String(known.offer_id), searchKey: search.search_key });
    }
  });
  return Date.now() <= deadline;
}

/**
 * Executa a busca já aberta por `startScreeningRun` e fecha a execução. Nunca lança: erro
 * inesperado fecha a execução como "failed" (a mensagem fica no log, não no banco).
 */
export async function executeScreeningRun(runId: string): Promise<void> {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const counts: ScreeningCounts = {
    found: 0, preselected: 0, excluded: 0, enabled: 0, disabled: 0, reopened: 0,
    hidden: 0, closed_checked: 0, skipped_searches: 0, errors: 0,
  };
  try {
    const [row] = await sql`select public.get_screening_run_config(${runId}::uuid) as r`;
    const config = (row?.r ?? {}) as DbResult & { searches?: ScreeningSearch[] };
    if (config.ok !== true) throw new Error(`CONFIG_${config.error || "failed"}`);

    let timedOut = false;
    for (const search of config.searches || []) {
      if (Date.now() > deadline) {
        timedOut = true;
        break;
      }
      try {
        const finished = await runSearch(runId, search, counts, deadline);
        if (!finished) {
          if (Date.now() > deadline) timedOut = true;
          else counts.skipped_searches++;
        }
      } catch (err) {
        counts.skipped_searches++;
        logError("[screening] Busca interrompida", err, { searchKey: search.search_key });
      }
    }

    const problems: string[] = [];
    if (timedOut) problems.push("Tempo limite atingido; o restante entra na próxima execução.");
    if (counts.skipped_searches > 0) problems.push(`${counts.skipped_searches} busca(s) sem listagem completa da Superbid.`);
    if (counts.errors > 0) problems.push(`${counts.errors} lote(s) com erro ao gravar ou conferir.`);
    await finishRun(runId, problems.length ? "failed" : "success", counts, problems.join(" ") || null);
    debugLog(`[screening] Execução ${runId} encerrada.`, counts);
  } catch (err) {
    logError("[screening] Execução falhou", err, { runId });
    try {
      await finishRun(runId, "failed", counts, "Erro inesperado na execução (detalhe no log da Edge Function).");
    } catch (finishErr) {
      logError("[screening] Não foi possível fechar a execução", finishErr, { runId });
    }
  }
}

/** Roda em segundo plano quando o runtime permite (`EdgeRuntime.waitUntil`); senão, aguarda. */
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
export async function runInBackground(task: Promise<void>): Promise<void> {
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
    EdgeRuntime.waitUntil(task);
    return;
  }
  await task;
}
