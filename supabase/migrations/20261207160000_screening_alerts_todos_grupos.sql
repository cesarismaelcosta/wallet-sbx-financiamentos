-- =============================================================================
-- Screening › Alertas: "Todos" em todos os grupos de lotes
--
-- Os 6 alertas de lote aceitam {"format":"cards","limit":"all"} (antes, só Habilitados novos).
-- - screening_valid_email_alerts: "all" vale para todos os alertas de lote;
-- - get_screening_digest_sections: todas as listas vêm inteiras (trava de segurança em 500 cards).
-- get_screening_daily_digest não muda ("all" já vence qualquer número desde a 20261207110000).
-- Não muda tabela nem permissão. Rodar depois da 20261207110000_screening_alerts_todos.sql.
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
                    and e.value->'limit' = any (array['5', '10', '20', '30', '"all"']::jsonb[]))))
     )
  );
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
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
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
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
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
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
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
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      'enabled_error_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())),
      'enabled_all', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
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
  'Screening: true se email_alerts é válido. Chaves: new_preselected, open_preselected, new_excluded, enabled_new, enabled_error, enabled_all ({"format":"total"} ou {"format":"cards","limit":5|10|20|30|"all"}); run_failed e run_no_changes ({}). Chave ausente = desligado.';
comment on function public.get_screening_digest_sections(uuid, timestamptz, uuid[]) is
  'Screening (e-mail diário, só db_edge_worker/service_role): seções de uma janela (since) por busca ativa (p_search_ids vazio = todas): pré-selecionados novos e antigos, novos fora dos filtros (por motivo e cards), Habilitados novos, com erro e todos. Até 500 cards por lista (opção Todos); totais em *_total.';
