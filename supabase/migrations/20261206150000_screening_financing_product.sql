-- =============================================================================
-- Screening: get_screening_financing_target devolve o número do produto da Superbid
--
-- O motor passa a guardar offer_data.offer.product_id (já vem na API de ofertas). Com ele, a Edge
-- Function screening-financing vai direto ao produto do Webdesk, sem perguntar de novo à API de
-- ofertas (lote antigo, sem o número: ela ainda pergunta, até a próxima Busca completa).
--   get_screening_financing_target(p_screening_offer_id)
--     -> { ok, screening_offer_id, offer_id, product_id, status, closed_at, search_key, keyword, title,
--          model_year, fipe{code,value,status} }
-- Sem tabela nova nem coluna nova; mesma assinatura e permissões da 20261206120000.
-- =============================================================================

begin;

create or replace function public.get_screening_financing_target(p_screening_offer_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_offer public.screening_offers%rowtype;
  v_key text;
begin
  select * into v_offer from public.screening_offers where id = p_screening_offer_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select s.search_key into v_key from public.screening_searches s where s.id = v_offer.search_id;
  return jsonb_build_object(
    'ok', true,
    'screening_offer_id', v_offer.id,
    'offer_id', v_offer.offer_id,
    'product_id', case when v_offer.offer_data->'offer'->>'product_id' ~ '^[0-9]{1,15}$'
                       then (v_offer.offer_data->'offer'->>'product_id')::bigint end,
    'status', v_offer.status,
    'closed_at', v_offer.closed_at,
    'search_key', v_key,
    'keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc
                 where oc.home_key = v_key and nullif(btrim(oc.offer_query_keyword), '') is not null),
    'title', coalesce(v_offer.offer_data->'offer'->>'offer_description', ''),
    'model_year', v_offer.model_year,
    'fipe', jsonb_build_object('code', v_offer.fipe_code, 'value', v_offer.fipe_value, 'status', v_offer.fipe_status));
end;
$$;

revoke execute on function public.get_screening_financing_target(uuid) from public, anon, authenticated;
grant execute on function public.get_screening_financing_target(uuid) to db_edge_worker, service_role;
comment on function public.get_screening_financing_target(uuid) is
  'Screening: dados do lote para ligar/desligar o financiamento na Superbid, com o número do produto (só Edge Function screening-financing).';

commit;
