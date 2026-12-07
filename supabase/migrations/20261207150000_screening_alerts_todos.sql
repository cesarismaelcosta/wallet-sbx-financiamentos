-- =============================================================================
-- Screening › Alertas: opção "Todos" em Habilitados novos
--
-- Habilitados novos aceita {"format":"cards","limit":"all"}: todos os lotes com foto, sem o corte de 30.
-- Só esse alerta tem "Todos"; os outros continuam 5|10|20|30 ou só o total.
-- - screening_valid_email_alerts: aceita "all" só em enabled_new (a constraint usa esta função);
-- - get_screening_daily_digest: na soma de alertas do mesmo e-mail, "all" vence qualquer número;
-- - get_screening_digest_sections: a lista enabled_new vem inteira (trava de segurança em 500 cards).
-- Não muda tabela nem permissão. Rodar depois da 20261207100000_screening_alerts.sql.
-- =============================================================================

create or replace function public.screening_valid_email_alerts(p jsonb)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_typeof(p) = 'object', false) and not exists (
    select 1 from jsonb_each(p) e
     where not (
       (e.key in ('run_failed', 'run_no_changes') and e.value = '{}'::jsonb)
       or (e.key in ('new_preselected', 'open_preselected', 'new_excluded', 'enabled_new', 'enabled_error', 'enabled_all')
           and (e.value = '{"format": "total"}'::jsonb
                or (jsonb_typeof(e.value) = 'object'
                    and e.value->>'format' = 'cards'
                    and (select count(*) from jsonb_object_keys(e.value)) = 2
                    and (e.value->'limit' = any (array['5', '10', '20', '30']::jsonb[])
                         or (e.key = 'enabled_new' and e.value->'limit' = '"all"'::jsonb)))))
     )
  );
$$;

create or replace function public.get_screening_daily_digest(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
  v_dow smallint;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;
  -- Dia da semana da execução no fuso de Brasília (ISO): o cálculo fica aqui para a edge não errar o fuso
  v_dow := extract(isodow from (v_run.started_at at time zone 'America/Sao_Paulo'))::smallint;
  return jsonb_build_object(
    'ok', true,
    'run_id', v_run.id,
    'started_at', v_run.started_at,
    'generated_at', now(),
    'run', jsonb_build_object(
      'status', v_run.status,
      'mode', v_run.mode,
      'started_at', v_run.started_at,
      'finished_at', v_run.finished_at,
      'error_message', v_run.error_message,
      'found', coalesce((v_run.counts->>'found')::integer, 0),
      'changes', coalesce((v_run.counts->>'new_offers')::integer, 0) + coalesce((v_run.counts->>'enabled')::integer, 0)
               + coalesce((v_run.counts->>'enabled_error')::integer, 0) + coalesce((v_run.counts->>'disabled')::integer, 0)
               + coalesce((v_run.counts->>'reopened')::integer, 0) + coalesce((v_run.counts->>'excluded')::integer, 0)
               + coalesce((v_run.counts->>'preselected')::integer, 0)),
    'recipients', coalesce((
      with people as (
        select 'user'::text as kind, u.id, lower(u.email) as email, u.name, u.email_alerts as alerts,
               u.search_ids, u.send_days, coalesce(u.last_digest_sent_at, v_run.started_at) as since
          from public.screening_users u
         where u.is_active and u.email_enabled and u.email_alerts <> '{}'::jsonb
        union all
        select 'recipient', r.id, lower(r.email), r.name, r.email_alerts,
               r.search_ids, r.send_days, coalesce(r.last_digest_sent_at, v_run.started_at)
          from public.screening_recipients r
         where r.is_active and r.email_alerts <> '{}'::jsonb
      ), merged as (
        select g.email,
               case when bool_or(g.kind = 'user') then 'user' else 'recipient' end as kind,
               (array_agg(g.name order by g.kind desc) filter (where g.name is not null))[1] as name,
               min(g.since) as since,
               jsonb_agg(jsonb_build_object('kind', g.kind, 'id', g.id) order by g.kind desc) as ids,
               bool_or(cardinality(g.search_ids) = 0) as all_searches
          from people g
         group by g.email
      )
      select jsonb_agg(jsonb_build_object(
               'kind', m.kind,
               'id', m.ids->0->>'id',
               'ids', m.ids,
               'email', m.email,
               'name', m.name,
               'alerts', x.alerts,
               'search_ids', to_jsonb(x.search_ids),
               'send_days', to_jsonb(x.send_days),
               'send_today', v_dow = any (x.send_days),
               'since', m.since) order by m.email)
        from merged m
        cross join lateral (
          select
            (select jsonb_object_agg(a.key, a.value) from (
               select distinct on (e.key) e.key, e.value
                 from people p, jsonb_each(p.alerts) e
                where p.email = m.email
                order by e.key, (e.value->>'format' = 'cards') desc nulls last,
                         case when e.value->>'limit' = 'all' then 2147483647
                              else coalesce((e.value->>'limit')::integer, 0) end desc) a) as alerts,
            case when m.all_searches then '{}'::uuid[] else
              (select array_agg(distinct i order by i) from people p, unnest(p.search_ids) i where p.email = m.email) end as search_ids,
            (select array_agg(distinct d order by d) from people p, unnest(p.send_days) d where p.email = m.email) as send_days
        ) x
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_screening_digest_sections(p_run_id uuid, p_since timestamptz, p_search_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_since timestamptz;
begin
  if not exists (select 1 from public.screening_runs where id = p_run_id) then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;
  v_since := coalesce(p_since, (select started_at from public.screening_runs where id = p_run_id));
  return jsonb_build_object('ok', true, 'since', v_since, 'searches', coalesce((
    select jsonb_agg(jsonb_build_object(
      'search_key', s.search_key,
      'name', s.name,
      'new_preselected', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at >= v_since
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'new_preselected_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'preselected' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and o.first_seen_at >= v_since),
      'open_preselected', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at < v_since
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'open_preselected_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'preselected' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and o.first_seen_at < v_since),
      'new_excluded', coalesce((
        select jsonb_object_agg(r.reason, r.n) from (
          select unnest(o.exclusion_reasons) as reason, count(*) as n
            from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since
           group by 1) r), '{}'::jsonb),
      'new_excluded_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since),
      'excluded_sample', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.data_complete
             and o.first_seen_at >= v_since
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      -- Habilitados novos: Habilitado hoje e com registro de habilitação na janela (conta uma vez)
      'enabled_new', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and exists (select 1 from public.screening_offer_updates up
                          where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      'enabled_new_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and exists (select 1 from public.screening_offer_updates up
                        where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)),
      -- Habilitados com erro: a lista inteira de hoje (abertos), com o "Falta: …" no card
      'enabled_error', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'enabled_error_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())),
      'enabled_all', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'enabled_all_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now()))
    ) order by s.name)
    from public.screening_searches s
    where s.is_active and (cardinality(coalesce(p_search_ids, '{}')) = 0 or s.id = any (p_search_ids))), '[]'::jsonb));
end;
$$;

comment on function public.screening_valid_email_alerts(jsonb) is
  'Screening: true se email_alerts é válido. Chaves: new_preselected, open_preselected, new_excluded, enabled_new, enabled_error, enabled_all ({"format":"total"} ou {"format":"cards","limit":5|10|20|30}; enabled_new aceita também "limit":"all" = todos); run_failed e run_no_changes ({}). Chave ausente = desligado.';
comment on function public.get_screening_digest_sections(uuid, timestamptz, uuid[]) is
  'Screening (e-mail diário, só db_edge_worker/service_role): seções de uma janela (since) por busca ativa (p_search_ids vazio = todas): pré-selecionados novos e antigos, novos fora dos filtros (por motivo e cards), Habilitados novos, com erro e todos. Até 30 cards por lista (Habilitados novos: até 500, para a opção Todos); totais em *_total.';
