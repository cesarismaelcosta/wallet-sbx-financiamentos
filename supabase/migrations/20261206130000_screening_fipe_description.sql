-- =============================================================================
-- Screening: get_screening_fipe_targets devolve também a descrição do lote (texto, sem HTML)
--
-- A busca da FIPE (`_shared/fipe.ts`) usa a descrição para a tração (4x2, 4x4…: tira versões com
-- outra tração) e como desempate entre versões. Sem coluna nova; mesma assinatura e permissões.
--   get_screening_fipe_targets(p_ids uuid[], p_limit int)
--     -> { ok, offers[{id, offer_id, vehicle_type, title, description, model_year, fipe_code}] }
--   description = screening_offers.description sem tags HTML, até 3000 caracteres.
-- =============================================================================

begin;

create or replace function public.get_screening_fipe_targets(p_ids uuid[] default null, p_limit integer default 40)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
begin
  return jsonb_build_object('ok', true, 'offers', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'offer_id', o.offer_id,
      'vehicle_type', case when s.search_key ilike '%caminh%' then 'trucks' else 'cars' end,
      'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
      'description', left(btrim(regexp_replace(regexp_replace(coalesce(o.description, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g')), 3000),
      'model_year', o.model_year,
      'fipe_code', nullif(o.offer_data->'offer'->'vehicle_details'->>'fipe_code', '')) order by o.first_seen_at desc)
    from (
      select i.* from public.screening_offers i
       where i.status in ('preselected', 'approved') and i.hidden_at is null and i.closed_at is null
         and (case when cardinality(p_ids) > 0 then i.id = any (p_ids) else i.fipe_checked_at is null end)
       order by i.first_seen_at desc
       limit v_limit
    ) o
    join public.screening_searches s on s.id = o.search_id), '[]'::jsonb));
end;
$$;

revoke execute on function public.get_screening_fipe_targets(uuid[], integer) from public, anon, authenticated;
grant execute on function public.get_screening_fipe_targets(uuid[], integer) to db_edge_worker, service_role;
comment on function public.get_screening_fipe_targets(uuid[], integer) is
  'Screening: lotes para consultar a FIPE (pendentes ou os informados; só pré-selecionados e aprovados), com título e descrição em texto. Motor e fipe-lookup.';

commit;
