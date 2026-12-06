-- =============================================================================
-- Screening: financiamento na Superbid pelo próprio Screening (aba Aprovados e Habilitados)
--
-- Usadas só pela Edge Function `screening-financing` (db_edge_worker), que confere a pessoa
-- (manager/admin do Screening) e grava o produto no Webdesk antes de chamar:
--   get_screening_financing_target(p_screening_offer_id)
--     -> { ok, screening_offer_id, offer_id, status, closed_at, search_key, keyword, title, model_year,
--          fipe: { code, value, status } }
--        keyword = orchestrator_configs.offer_query_keyword da rota (home_key = search_key).
--        O Código Fipe fica só no nosso banco (não é gravado na Superbid).
--   save_screening_financing(p_screening_offer_id, p_actor, p_payload) -> { ok, status }
--     p_payload.action:
--       'enable'           aprovado   → habilitado (ENABLE)
--       'back_to_approved' habilitado → aprovado   (DISABLE; financiamento desligado na Superbid)
--       'reject'           habilitado → retirado   (REJECT; p_payload.reason obrigatório, até 500)
--     Outros campos de p_payload: product_id, environment, ip, country, user_agent (histórico).
--     Status diferente do esperado: invalid_transition. Sem motivo no reject: reason_required.
-- O db_edge_worker não lê as tabelas screening_*: só executa estas duas funções.
-- Roda depois da 20261206110000 (usa as colunas fipe_* de screening_offers).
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

create or replace function public.save_screening_financing(p_screening_offer_id uuid, p_actor text, p_payload jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_offer public.screening_offers%rowtype;
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_action text := p_payload->>'action';
  v_reason text := nullif(btrim(coalesce(p_payload->>'reason', '')), '');
  v_status text;
  v_operation text;
begin
  if v_actor !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or p_payload is null or jsonb_typeof(p_payload) <> 'object'
     or v_action is null or v_action not in ('enable', 'back_to_approved', 'reject') then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_action = 'enable' and v_offer.status = 'approved' then
    v_status := 'enabled'; v_operation := 'ENABLE';
  elsif v_action = 'back_to_approved' and v_offer.status = 'enabled' then
    v_status := 'approved'; v_operation := 'DISABLE';
  elsif v_action = 'reject' and v_offer.status = 'enabled' then
    if v_reason is null then
      return jsonb_build_object('ok', false, 'error', 'reason_required');
    end if;
    v_status := 'rejected'; v_operation := 'REJECT';
  else
    return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'status', v_offer.status);
  end if;

  update public.screening_offers set
    status = v_status,
    exclusion_reasons = '{}',
    enabled_at = case when v_status = 'enabled' then now() else enabled_at end,
    reviewed_by = case when v_operation = 'REJECT' then v_actor else reviewed_by end,
    reviewed_at = case when v_operation = 'REJECT' then now() else reviewed_at end,
    review_reason = case when v_operation = 'REJECT' then v_reason else null end
  where id = v_offer.id;

  insert into public.screening_offer_updates (
    screening_offer_id, operation, previous_status, status, actor, reason, ip_address, country, user_agent, details
  ) values (
    v_offer.id, v_operation, v_offer.status, v_status, v_actor, v_reason,
    left(nullif(p_payload->>'ip', ''), 100), left(nullif(p_payload->>'country', ''), 10),
    left(nullif(p_payload->>'user_agent', ''), 500),
    jsonb_build_object(
      'source', 'financing_button',
      'action', v_action,
      'product_id', p_payload->'product_id',
      'environment', left(coalesce(p_payload->>'environment', ''), 20))
  );
  return jsonb_build_object('ok', true, 'status', v_status);
end;
$$;

revoke execute on function public.get_screening_financing_target(uuid) from public, anon, authenticated;
revoke execute on function public.save_screening_financing(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.get_screening_financing_target(uuid) to db_edge_worker, service_role;
grant execute on function public.save_screening_financing(uuid, text, jsonb) to db_edge_worker, service_role;

comment on function public.get_screening_financing_target(uuid) is
  'Screening: dados do lote para ligar/desligar o financiamento na Superbid (só Edge Function screening-financing).';
comment on function public.save_screening_financing(uuid, text, jsonb) is
  'Screening: depois de gravar o produto no Webdesk — enable (aprovado→habilitado), back_to_approved (habilitado→aprovado) ou reject (habilitado→retirado, com motivo).';

commit;
