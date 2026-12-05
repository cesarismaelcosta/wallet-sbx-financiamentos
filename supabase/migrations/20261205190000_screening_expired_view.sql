-- =============================================================================
-- Screening: lista de lotes por situação + Abertos / Vencidos (na hora da consulta)
--
-- Antes: a mudança de grupo dependia da busca (closed_at e hidden_at); lote vencido às 14h ficava
-- em "Pré-selecionados" até a busca do dia seguinte, e o pré-selecionado vencido sumia da tela.
-- Agora get_screening_offers decide na consulta:
--   vencido = closed_at preenchido (a busca viu o lote encerrado) OU data de fim (end_date) passada.
-- - p_expired = false (Abertos): não vencidos e visíveis (hidden_at vazio).
-- - p_expired = true (Vencidos): vencidos de qualquer situação, inclusive os que a busca escondeu
--   (hidden_at) — nada some da tela: "Pré-selecionado vencido", "Habilitado vencido" etc.
-- - A situação "enabled_closed" (Habilitados encerrados) deixa de existir: é Habilitados + Vencidos.
-- - counts = { open: {situação: n}, expired: {situação: n} } para as abas.
-- Troca a função de 4 parâmetros pela de 5 (p_expired). A busca continua gravando closed_at,
-- hidden_at e o histórico como antes.
-- =============================================================================

begin;

drop function public.get_screening_offers(uuid, text, integer, integer);

create or replace function public.get_screening_offers(
  p_search_id uuid default null,
  p_status text default 'preselected',
  p_expired boolean default false,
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
  v_expired boolean := coalesce(p_expired, false);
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
  if v_status not in ('preselected', 'approved', 'enabled', 'disabled', 'rejected', 'excluded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;

  -- Vencido = encerrado pela busca (closed_at) ou data de fim passada; aberto também precisa estar visível
  select count(*) into v_total
    from public.screening_offers o
   where o.status = v_status and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id)
     and (o.closed_at is not null or o.end_date < now()) = v_expired
     and (v_expired or o.hidden_at is null);

  select coalesce(jsonb_agg(x.card order by x.sort_end, x.offer_id), '[]'::jsonb) into v_offers
  from (
    -- Abertos: o que encerra primeiro vem antes; Vencidos: o que venceu por último vem antes
    select case when v_expired then -extract(epoch from coalesce(o.end_date, o.closed_at)) else extract(epoch from o.end_date) end as sort_end,
      o.offer_id,
      jsonb_build_object(
        'id', o.id,
        'offer_id', o.offer_id,
        'search_id', o.search_id,
        'search_name', s.name,
        'status', o.status,
        'is_expired', (o.closed_at is not null or o.end_date < now()),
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
    where o.status = v_status and o.data_complete
      and (p_search_id is null or o.search_id = p_search_id)
      and (o.closed_at is not null or o.end_date < now()) = v_expired
      and (v_expired or o.hidden_at is null)
    order by sort_end nulls last, o.offer_id
    limit v_size offset (v_page - 1) * v_size
  ) x;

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
                            'expired', v_expired, 'counts', v_counts, 'offers', v_offers);
end;
$$;

revoke execute on function public.get_screening_offers(uuid, text, boolean, integer, integer) from public, anon;
grant execute on function public.get_screening_offers(uuid, text, boolean, integer, integer) to authenticated, service_role;
comment on function public.get_screening_offers(uuid, text, boolean, integer, integer) is
  'Screening: cards por busca e situação, Abertos ou Vencidos (closed_at preenchido ou data de fim passada, calculado na consulta), com contagens por situação em open/expired.';

commit;
