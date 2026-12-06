-- =============================================================================
-- Item K — Filtro Percentual FIPE (PREPARADO, NÃO APLICADO; só depois do OK do percentual do J)
-- Uso: trocar :PCT (ex.: 30) e :SEARCH_KEY ('carros' ou 'caminhoes'); rodar no SQL Editor.
-- 1. Grava o corte na busca (min_fipe_percent).
-- 2. Fora dos filtros abaixo do corte: ganha o motivo below_fipe (continua em Fora dos filtros).
-- 3. Retirados (rejected) abaixo do corte: vão para Fora dos filtros com below_fipe; a avaliação
--    manual é limpa e o histórico registra (EXCLUDE, reason fipe_cut).
-- Só lotes abertos, com FIPE encontrada (fipe_status = 'found', fipe_value > 0); compara com o
-- offer_value gravado (lance atual / valor de venda). O cron não muda (FIPE só dos pré-selecionados,
-- no fim da busca).
-- =============================================================================
begin;

update public.screening_searches set min_fipe_percent = :PCT where search_key = :'SEARCH_KEY';

with s as (select id from public.screening_searches where search_key = :'SEARCH_KEY'),
alvo as (
  select o.id from public.screening_offers o, s
   where o.search_id = s.id and o.status = 'excluded' and o.closed_at is null
     and o.fipe_status = 'found' and o.fipe_value > 0 and o.offer_value is not null
     and o.offer_value < o.fipe_value * :PCT / 100.0
     and not ('below_fipe' = any (o.exclusion_reasons))
)
update public.screening_offers o set exclusion_reasons = array_append(o.exclusion_reasons, 'below_fipe')
  from alvo where o.id = alvo.id;

with s as (select id from public.screening_searches where search_key = :'SEARCH_KEY'),
alvo as (
  select o.id, o.offer_value, o.fipe_value, o.fipe_code,
         array(select distinct r from unnest(public.get_screening_exclusion_reasons(o.search_id, o.manager_id, o.seller_id,
                 o.manufacture_year, o.model_year, o.subcategory_id,
                 coalesce(o.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(o.description, ''),
                 o.offer_value, o.fipe_value) || array['below_fipe']) r) as reasons
    from public.screening_offers o, s
   where o.search_id = s.id and o.status = 'rejected' and o.closed_at is null
     and o.fipe_status = 'found' and o.fipe_value > 0 and o.offer_value is not null
     and o.offer_value < o.fipe_value * :PCT / 100.0
),
upd as (
  update public.screening_offers o set status = 'excluded', exclusion_reasons = alvo.reasons,
         reviewed_by = null, reviewed_at = null, review_reason = null
    from alvo where o.id = alvo.id
  returning o.id, alvo.reasons, alvo.offer_value, alvo.fipe_value, alvo.fipe_code
)
insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
select id, 'EXCLUDE', 'rejected', 'excluded', 'system',
       jsonb_build_object('reason', 'fipe_cut', 'exclusion_reasons', to_jsonb(reasons), 'fipe_code', fipe_code,
                          'fipe_value', fipe_value, 'offer_value', offer_value, 'min_fipe_percent', :PCT)
  from upd;

-- Conferência
select o.status, count(*) as lotes, count(*) filter (where 'below_fipe' = any (o.exclusion_reasons)) as com_below_fipe
  from public.screening_offers o join public.screening_searches s on s.id = o.search_id
 where s.search_key = :'SEARCH_KEY' and o.closed_at is null
 group by 1 order by 1;

commit;
