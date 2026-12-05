-- =============================================================================
-- Screening: dados do e-mail diário (resumo da busca agendada)
--
-- get_screening_daily_digest(p_run_id): para a Edge Function montar o e-mail ao fim da busca diária
-- (trigger 'schedule' concluída). Devolve:
--   recipients = e-mails dos usuários ATIVOS do Screening;
--   searches[] (buscas ativas), cada uma com
--     new_preselected  = pré-selecionados abertos que entraram nesta execução (first_seen_at >= início);
--     open_preselected = pré-selecionados abertos que já existiam;
--     new_excluded     = { motivo: quantidade } dos lotes que entraram nesta execução Fora dos filtros;
--     excluded_sample  = até 10 desses lotes (maior valor primeiro).
--   Cada lote: offer_id, título, valor, cidade/UF, foto, encerramento, motivos, termos e km.
-- Listas limitadas (30 por grupo) para o e-mail não ficar enorme; os totais vêm em *_total.
-- Só db_edge_worker e service_role executam (o db_edge_worker não lê as tabelas screening_*).
-- =============================================================================

begin;

-- Lote resumido para o e-mail
create or replace function public.screening_digest_card(o public.screening_offers)
returns jsonb
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select jsonb_build_object(
    'offer_id', o.offer_id,
    'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
    'offer_value', o.offer_value,
    'city', o.city,
    'state', o.state,
    'end_date', o.end_date,
    'photo', (select p->>'link' from jsonb_array_elements(coalesce(o.offer_data->'offer'->'photos', '[]'::jsonb)) p
               order by (p->>'highlight')::boolean desc nulls last limit 1),
    'manager_name', o.manager_name,
    'seller_name', o.seller_name,
    'mileage_km', o.mileage_km,
    'manufacture_year', o.manufacture_year,
    'model_year', o.model_year,
    'exclusion_reasons', to_jsonb(o.exclusion_reasons),
    'matched_terms', to_jsonb(o.matched_terms));
$$;

create or replace function public.get_screening_daily_digest(p_run_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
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
    'recipients', coalesce((
      select jsonb_agg(distinct lower(u.email)) from public.screening_users u where u.is_active), '[]'::jsonb),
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
             order by o.offer_value desc nulls last limit 10) c), '[]'::jsonb)
      ) order by s.name)
      from public.screening_searches s where s.is_active), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.screening_digest_card(public.screening_offers) from public, anon, authenticated;
revoke execute on function public.get_screening_daily_digest(uuid) from public, anon, authenticated;
grant execute on function public.get_screening_daily_digest(uuid) to db_edge_worker, service_role;
comment on function public.get_screening_daily_digest(uuid) is
  'Screening: dados do e-mail diário da busca agendada (destinatários = usuários ativos; por busca: pré-selecionados novos e existentes, novos fora dos filtros por motivo).';

commit;
