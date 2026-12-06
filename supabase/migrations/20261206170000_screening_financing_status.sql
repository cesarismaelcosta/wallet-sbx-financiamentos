-- =============================================================================
-- Screening — itens A, B, F e H do plano (migração 20261206170000)
--
-- A. Financiamento ligado na Superbid = palavra de financiamento na descrição OU "Aceita
--    financiamento" = Sim (grupo financiamento, propriedade aceitafinanciamento). O motor manda
--    accepts_financing e superbid_fipe_code (codigofipe) de cada lote lido.
-- F. Nova situação enabled_error ("Habilitado com erro"): financiamento ligado mas faltando item.
--    Completo = palavra + Sim + Código Fipe (este só nas buscas com tabela FIPE, carros e
--    caminhões). O que falta fica em offer_data.financing.missing (keyword, accepts, fipe_code).
--    Ligado e completo = enabled; Habilitado/Habilitado com erro sem nenhum dos dois = disabled.
-- H. Lote Habilitado (ou com erro) mantém os motivos de Fora dos filtros (exclusion_reasons),
--    mostrados como alerta na tela.
-- B. Lote encerrado por ter saído da listagem completa: o motor manda closed_reason
--    "not_listed"; o histórico grava o motivo (HIDE com reason, ou CLOSE para quem não some).
--
-- Ajustes: checks de status/operação/motivos; save_screening_offer (troca de trechos, com
-- conferência); save_screening_offers (contagem enabled_error); get_screening_offers (aba nova);
-- save_screening_financing (Corrigir e Retirar do Habilitado com erro); get_screening_financing_target
-- (financing); recalculate_screening_search (motivos dos habilitados); get_screening_enabled_offers
-- (nova: habilitados abertos, para a busca incremental reler pelo id); get_screening_daily_digest
-- (itens G e H: dados da execução, total de habilitados e lista dos habilitados com erro).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Checks
-- -----------------------------------------------------------------------------
alter table public.screening_offers drop constraint screening_offers_status_check;
alter table public.screening_offers add constraint screening_offers_status_check
  check (status = any (array['preselected', 'approved', 'enabled', 'enabled_error', 'disabled', 'rejected', 'excluded']));

alter table public.screening_offers drop constraint screening_offers_exclusion_reasons_check;
alter table public.screening_offers add constraint screening_offers_exclusion_reasons_check
  check (exclusion_reasons <@ array['manager_not_allowed', 'seller_blocked', 'above_max_age', 'subcategory_not_allowed',
                                    'term_found', 'below_min_value', 'damaged_items', 'bad_engine', 'above_max_mileage', 'below_fipe']
         and (status <> 'excluded' or cardinality(exclusion_reasons) >= 1)
         and (status in ('excluded', 'enabled', 'enabled_error') or cardinality(exclusion_reasons) = 0));

alter table public.screening_offer_updates drop constraint screening_offer_updates_status_check;
alter table public.screening_offer_updates add constraint screening_offer_updates_status_check
  check (status = any (array['preselected', 'approved', 'enabled', 'enabled_error', 'disabled', 'rejected', 'excluded']));

alter table public.screening_offer_updates drop constraint screening_offer_updates_previous_status_check;
alter table public.screening_offer_updates add constraint screening_offer_updates_previous_status_check
  check (previous_status is null
         or previous_status = any (array['preselected', 'approved', 'enabled', 'enabled_error', 'disabled', 'rejected', 'excluded']));

alter table public.screening_offer_updates drop constraint screening_offer_updates_operation_check;
alter table public.screening_offer_updates add constraint screening_offer_updates_operation_check
  check (operation = any (array['PRESELECT', 'EXCLUDE', 'APPROVE', 'REJECT', 'ENABLE', 'DISABLE', 'REOPEN', 'HIDE', 'CLOSE']));

-- -----------------------------------------------------------------------------
-- 2. Troca de trechos nas funções (cada trecho tem que existir uma vez; senão aborta)
-- -----------------------------------------------------------------------------
create or replace function pg_temp.patch_fn(p_sig text, p_pairs text[])
returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_sig::regprocedure);
  i integer;
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    if strpos(v_def, p_pairs[i]) = 0 then
      raise exception '% : trecho % não encontrado', p_sig, (i + 1) / 2;
    end if;
    v_def := replace(v_def, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute v_def;
end;
$$;

-- save_screening_offer --------------------------------------------------------
select pg_temp.patch_fn('public.save_screening_offer(uuid,uuid,jsonb)', array[
  -- variáveis
  E'  v_terms jsonb;\nbegin',
  E'  v_terms jsonb;\n  v_accepts boolean;\n  v_fipe_code text;\n  v_on boolean;\n  v_target text;\n  v_missing text[] := ''{}'';\n  v_fin jsonb;\n  v_closed_reason text;\nbegin',
  -- entrada
  E'    v_data_complete := coalesce((p_offer->>''data_complete'')::boolean, false);\n',
  E'    v_data_complete := coalesce((p_offer->>''data_complete'')::boolean, false);\n    v_accepts := coalesce((p_offer->>''accepts_financing'')::boolean, false);\n',
  -- financiamento antes da situação
  E'  -- Situação\n',
  E'  -- Financiamento (A/F): ligado = palavra ou "Aceita financiamento" = Sim; completo = palavra + Sim\n' ||
  E'  -- + Código Fipe (só nas buscas com tabela FIPE). Ligado e incompleto = Habilitado com erro.\n' ||
  E'  v_fipe_code := nullif(btrim(coalesce(p_offer->>''superbid_fipe_code'', '''')), '''');\n' ||
  E'  v_closed_reason := left(nullif(btrim(coalesce(p_offer->>''closed_reason'', '''')), ''''), 50);\n' ||
  E'  v_on := v_has_keyword or v_accepts;\n' ||
  E'  if not v_has_keyword then v_missing := array_append(v_missing, ''keyword''); end if;\n' ||
  E'  if not v_accepts then v_missing := array_append(v_missing, ''accepts''); end if;\n' ||
  E'  if v_search.fipe_vehicle_type is not null and v_fipe_code is null then\n' ||
  E'    v_missing := array_append(v_missing, ''fipe_code'');\n' ||
  E'  end if;\n' ||
  E'  v_target := case when cardinality(v_missing) = 0 then ''enabled'' else ''enabled_error'' end;\n' ||
  E'  -- Lote lido na listagem (com os campos de financiamento): guarda em offer_data.financing\n' ||
  E'  if p_offer ? ''accepts_financing'' then\n' ||
  E'    v_fin := jsonb_build_object(''keyword'', v_has_keyword, ''accepts'', v_accepts, ''fipe_code'', v_fipe_code,\n' ||
  E'                               ''missing'', to_jsonb(v_missing), ''read_at'', now());\n' ||
  E'  end if;\n\n' ||
  E'  -- Situação\n',
  -- novo
  E'    if v_has_keyword then v_status := ''enabled''; v_operation := ''ENABLE'';',
  E'    if v_on then v_status := v_target; v_operation := ''ENABLE'';',
  -- existente
  E'    if v_has_keyword and v_old.status <> ''enabled'' then\n      v_status := ''enabled''; v_operation := ''ENABLE'';\n    elsif not v_has_keyword and v_old.status = ''enabled'' then',
  E'    if v_on and v_old.status is distinct from v_target then\n      v_status := v_target; v_operation := ''ENABLE'';\n    elsif not v_on and v_old.status in (''enabled'', ''enabled_error'') then',
  -- motivos: guardados também nos habilitados (H) — insert, update e retorno
  E'case when v_status = ''excluded'' then v_reasons else ''{}'' end',
  E'case when v_status in (''excluded'', ''enabled'', ''enabled_error'') then v_reasons else ''{}'' end',
  -- insert: offer_data com financing; enabled_at em qualquer ENABLE
  E'      coalesce(p_offer->''offer_data'', ''{}''::jsonb), p_offer->>''description'', v_alerts,',
  E'      coalesce(p_offer->''offer_data'', ''{}''::jsonb) || case when v_fin is null then ''{}''::jsonb else jsonb_build_object(''financing'', v_fin) end,\n      p_offer->>''description'', v_alerts,',
  E'      case when v_status = ''enabled'' then now() end, case when v_hide then now() end,',
  E'      case when v_operation = ''ENABLE'' then now() end, case when v_hide then now() end,',
  -- update: offer_data mantém o financing gravado se não vier novo
  E'      offer_data = case when p_offer ? ''offer_data'' then p_offer->''offer_data'' else offer_data end,',
  E'      offer_data = (case when p_offer ? ''offer_data'' then p_offer->''offer_data'' else offer_data end)\n' ||
  E'                   || case when coalesce(v_fin, offer_data->''financing'') is null then ''{}''::jsonb\n' ||
  E'                        else jsonb_build_object(''financing'', coalesce(v_fin, offer_data->''financing'')) end,',
  -- histórico: o que falta no Habilitado com erro
  E'                    else ''{}''::jsonb end);\n  end if;\n  if v_hide then',
  E'                    else ''{}''::jsonb end\n' ||
  E'            || case when v_status = ''enabled_error'' then jsonb_build_object(''missing'', to_jsonb(v_missing))\n' ||
  E'                    else ''{}''::jsonb end);\n  end if;\n  if v_hide then',
  -- histórico: motivo do encerramento (B)
  E'    values (v_id, ''HIDE'', v_status, v_status, ''system'', jsonb_build_object(''run_id'', p_run_id));\n  end if;\n',
  E'    values (v_id, ''HIDE'', v_status, v_status, ''system'',\n' ||
  E'            jsonb_build_object(''run_id'', p_run_id) || case when v_closed_reason is null then ''{}''::jsonb\n' ||
  E'                    else jsonb_build_object(''reason'', v_closed_reason) end);\n' ||
  E'  end if;\n' ||
  E'  -- Encerrado sem sumir da tela (Habilitado, Aprovado, Retirado...): registro CLOSE com o motivo\n' ||
  E'  if v_is_closed and v_exists and v_old.closed_at is null and not v_hide and v_closed_reason is not null then\n' ||
  E'    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)\n' ||
  E'    values (v_id, ''CLOSE'', v_status, v_status, ''system'', jsonb_build_object(''run_id'', p_run_id, ''reason'', v_closed_reason));\n' ||
  E'  end if;\n'
]);

-- save_screening_offers: contagem dos Habilitados com erro ------------------------
select pg_temp.patch_fn('public.save_screening_offers(uuid,uuid,jsonb)', array[
  E'''enabled'', 0,\n',
  E'''enabled'', 0, ''enabled_error'', 0,\n',
  E'when ''ENABLE'' then ''enabled''',
  E'when ''ENABLE'' then case when v_result->>''status'' = ''enabled_error'' then ''enabled_error'' else ''enabled'' end'
]);

-- get_screening_offers: aba Habilitado com erro ----------------------------------
select pg_temp.patch_fn('public.get_screening_offers(uuid,text,boolean,integer,integer,text,text[],bigint,bigint,text)', array[
  E'(''preselected'', ''approved'', ''enabled'', ''disabled'', ''rejected'', ''excluded'')',
  E'(''preselected'', ''approved'', ''enabled'', ''enabled_error'', ''disabled'', ''rejected'', ''excluded'')'
]);

-- save_screening_financing: Corrigir (enable) e Retirar (reject) do Habilitado com erro ---
select pg_temp.patch_fn('public.save_screening_financing(uuid,text,jsonb)', array[
  E'if v_action = ''enable'' and v_offer.status = ''approved'' then',
  E'if v_action = ''enable'' and v_offer.status in (''approved'', ''enabled_error'') then',
  E'elsif v_action = ''reject'' and v_offer.status = ''enabled'' then',
  E'elsif v_action = ''reject'' and v_offer.status in (''enabled'', ''enabled_error'') then',
  E'    exclusion_reasons = ''{}'',',
  E'    exclusion_reasons = case when v_status = ''enabled'' then v_offer.exclusion_reasons else ''{}'' end,\n' ||
  E'    -- Corrigido pelo Webdesk: palavra + Sim + Código Fipe gravados (a próxima busca confirma)\n' ||
  E'    offer_data = case when v_action = ''enable'' and v_offer.offer_data ? ''financing''\n' ||
  E'                      then jsonb_set(v_offer.offer_data, ''{financing,missing}'', ''[]''::jsonb) else v_offer.offer_data end,'
]);

-- get_screening_financing_target: o que falta (Corrigir sem FIPE abre a FIPE antes) ---
select pg_temp.patch_fn('public.get_screening_financing_target(uuid)', array[
  E'    ''model_year'', v_offer.model_year,',
  E'    ''model_year'', v_offer.model_year,\n    ''financing'', v_offer.offer_data->''financing'','
]);

-- recalculate_screening_search: motivos dos habilitados (H) -------------------------
select pg_temp.patch_fn('public.recalculate_screening_search(uuid,text)', array[
  E'status in (''preselected'', ''excluded'')\n       and hidden_at is null',
  E'status in (''preselected'', ''excluded'', ''enabled'', ''enabled_error'')\n       and hidden_at is null',
  E'elsif v_offer.status = ''excluded'' and v_reasons is distinct from v_offer.exclusion_reasons then',
  E'elsif v_offer.status in (''excluded'', ''enabled'', ''enabled_error'') and v_reasons is distinct from v_offer.exclusion_reasons then'
]);

-- -----------------------------------------------------------------------------
-- 3. get_screening_enabled_offers (nova): Habilitados e com erro abertos que não vieram na
--    lista da palavra; a busca incremental relê esses pelo id (situação atual na Superbid)
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_enabled_offers(p_run_id uuid, p_search_id uuid, p_skip_ids bigint[] default '{}')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_run public.screening_runs%rowtype;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  return jsonb_build_object('ok', true, 'offer_ids', coalesce((
    select jsonb_agg(o.offer_id order by o.offer_id)
      from public.screening_offers o
     where o.search_id = p_search_id and o.status in ('enabled', 'enabled_error')
       and o.closed_at is null and o.hidden_at is null
       and not (o.offer_id = any (coalesce(p_skip_ids, '{}')))), '[]'::jsonb));
end;
$$;
revoke execute on function public.get_screening_enabled_offers(uuid, uuid, bigint[]) from public, anon, authenticated;
grant execute on function public.get_screening_enabled_offers(uuid, uuid, bigint[]) to db_edge_worker, service_role;

-- -----------------------------------------------------------------------------
-- 4. get_screening_daily_digest: dados da execução (G) e financiamento (H)
--    run{status, mode, started_at, finished_at, error_message, found, changes}; por busca:
--    enabled_total, enabled_error_total, enabled_error[] (card + missing, até 50)
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_daily_digest(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_run public.screening_runs%rowtype;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'run_id', v_run.id,
    'started_at', v_run.started_at,
    'run', jsonb_build_object(
      'status', v_run.status,
      'mode', v_run.mode,
      'started_at', v_run.started_at,
      'finished_at', v_run.finished_at,
      'error_message', v_run.error_message,
      'found', coalesce((v_run.counts->>'found')::integer, 0),
      -- Mudanças de situação nesta execução (entradas, habilitados, desligados, reabertos, fora)
      'changes', coalesce((v_run.counts->>'new_offers')::integer, 0) + coalesce((v_run.counts->>'enabled')::integer, 0)
               + coalesce((v_run.counts->>'enabled_error')::integer, 0) + coalesce((v_run.counts->>'disabled')::integer, 0)
               + coalesce((v_run.counts->>'reopened')::integer, 0) + coalesce((v_run.counts->>'excluded')::integer, 0)
               + coalesce((v_run.counts->>'preselected')::integer, 0)),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('email', lower(u.email), 'alerts', to_jsonb(u.email_alerts)) order by lower(u.email))
        from public.screening_users u where u.is_active and cardinality(u.email_alerts) > 0), '[]'::jsonb),
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_key', s.search_key,
        'name', s.name,
        'new_preselected', coalesce((
          select jsonb_agg(c.card order by c.v desc nulls last) from (
            select public.screening_digest_card(o) as card, o.offer_value as v
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'preselected' and o.data_complete
               and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
               and o.first_seen_at >= v_run.started_at
             order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
        'new_preselected_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at >= v_run.started_at),
        'open_preselected', coalesce((
          select jsonb_agg(c.card order by c.v desc nulls last) from (
            select public.screening_digest_card(o) as card, o.offer_value as v
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'preselected' and o.data_complete
               and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
               and o.first_seen_at < v_run.started_at
             order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
        'open_preselected_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at < v_run.started_at),
        'new_excluded', coalesce((
          select jsonb_object_agg(r.reason, r.n) from (
            select unnest(o.exclusion_reasons) as reason, count(*) as n
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_run.started_at
             group by 1) r), '{}'::jsonb),
        'new_excluded_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_run.started_at),
        'excluded_sample', coalesce((
          select jsonb_agg(c.card order by c.v desc nulls last) from (
            select public.screening_digest_card(o) as card, o.offer_value as v
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'excluded' and o.data_complete
               and o.first_seen_at >= v_run.started_at
             order by o.offer_value desc nulls last limit 10) c), '[]'::jsonb),
        -- H: total de Habilitados abertos e a lista dos Habilitados com erro (com o que falta)
        'enabled_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())),
        'enabled_error_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())),
        'enabled_error', coalesce((
          select jsonb_agg(c.card order by c.v desc nulls last) from (
            select public.screening_digest_card(o)
                     || jsonb_build_object('missing', coalesce(o.offer_data->'financing'->'missing', '[]'::jsonb)) as card,
                   o.offer_value as v
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
               and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             order by o.offer_value desc nulls last limit 50) c), '[]'::jsonb)
      ) order by s.name)
      from public.screening_searches s where s.is_active), '[]'::jsonb)
  );
end;
$function$;
