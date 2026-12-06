-- =============================================================================
-- Screening: sem FIPE não aprova (buscas com FIPE)
--
-- Busca "com FIPE" = screening_searches.min_fipe_percent preenchido (configuração da busca,
-- "Valor mínimo em % da FIPE"). Nada com nome de busca ou parceiro.
-- 1) save_screening_offer_review: aprovar (de Pré-selecionado, Fora dos filtros ou Retirado) lote de
--    busca com FIPE exige fipe_status = 'found'; senão erro fipe_required. Lotes já aprovados não mudam.
--    Troca por texto conferida na função atual (migração 20261205290000): sem o trecho, para com erro.
-- 2) get_screening_fipe_targets: só lotes de buscas com FIPE (o motor e o botão não gastam consulta
--    da FIPE com imóveis ou buscas sem FIPE). Mesmo retorno da 20261206130000 (com descrição).
-- =============================================================================

begin;

do $do$
declare
  v_def text := pg_get_functiondef('public.save_screening_offer_review(uuid,text,text)'::regprocedure);
  v_from text := $f$  if p_action = 'approve' and v_offer.status in ('preselected', 'excluded', 'rejected') then$f$;
  v_to text := $f$  -- Busca com FIPE (min_fipe_percent preenchido): só aprova com FIPE encontrada
  if p_action = 'approve' and v_offer.fipe_status is distinct from 'found'
     and exists (select 1 from public.screening_searches s where s.id = v_offer.search_id and s.min_fipe_percent is not null) then
    return jsonb_build_object('ok', false, 'error', 'fipe_required');
  end if;
  if p_action = 'approve' and v_offer.status in ('preselected', 'excluded', 'rejected') then$f$;
begin
  if position(v_from in v_def) = 0 then
    raise exception 'save_screening_offer_review: trecho esperado não encontrado';
  end if;
  execute replace(v_def, v_from, v_to);
end
$do$;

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
      'vehicle_type', case when o.search_key ilike '%caminh%' then 'trucks' else 'cars' end,
      'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
      'description', left(btrim(regexp_replace(regexp_replace(coalesce(o.description, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g')), 3000),
      'model_year', o.model_year,
      'fipe_code', nullif(o.offer_data->'offer'->'vehicle_details'->>'fipe_code', '')) order by o.first_seen_at desc)
    from (
      select i.*, s.search_key from public.screening_offers i
        join public.screening_searches s on s.id = i.search_id and s.min_fipe_percent is not null
       where i.status in ('preselected', 'approved') and i.hidden_at is null and i.closed_at is null
         and (case when cardinality(p_ids) > 0 then i.id = any (p_ids) else i.fipe_checked_at is null end)
       order by i.first_seen_at desc
       limit v_limit
    ) o), '[]'::jsonb));
end;
$$;

revoke execute on function public.get_screening_fipe_targets(uuid[], integer) from public, anon, authenticated;
grant execute on function public.get_screening_fipe_targets(uuid[], integer) to db_edge_worker, service_role;
comment on function public.get_screening_fipe_targets(uuid[], integer) is
  'Screening: lotes para consultar a FIPE (pendentes ou os informados; só pré-selecionados e aprovados de buscas com min_fipe_percent), com título e descrição. Motor e fipe-lookup.';

commit;
