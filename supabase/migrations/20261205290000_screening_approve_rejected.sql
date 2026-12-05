-- =============================================================================
-- Screening: aprovar lote retirado
--
-- save_screening_offer_review: Aprovar também em lote Retirado (Retirado → Aprovado direto, sem
-- passar por Pré-selecionado). A tela troca o "Voltar" por Aprovar (Retirados) e Retirar (Aprovados).
-- =============================================================================

begin;

create or replace function public.save_screening_offer_review(p_screening_offer_id uuid, p_action text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_offer public.screening_offers%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status text;
  v_operation text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null or v_actor.role not in ('manager', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_action is null or p_action not in ('approve', 'reject', 'reopen') then
    return jsonb_build_object('ok', false, 'error', 'invalid_action');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'reason_too_long');
  end if;

  select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- Aprovar: pré-selecionado, Fora dos filtros (decisão manual acima do filtro) ou retirado
  if p_action = 'approve' and v_offer.status in ('preselected', 'excluded', 'rejected') then
    v_status := 'approved'; v_operation := 'APPROVE';
  elsif p_action = 'reject' and v_offer.status in ('preselected', 'approved') then
    if v_reason is null then
      return jsonb_build_object('ok', false, 'error', 'reason_required');
    end if;
    v_status := 'rejected'; v_operation := 'REJECT';
  elsif p_action = 'reopen' and v_offer.status in ('approved', 'rejected') then
    v_status := 'preselected'; v_operation := 'REOPEN';
  else
    return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'status', v_offer.status);
  end if;

  update public.screening_offers set
    status = v_status,
    exclusion_reasons = '{}',
    reviewed_by = case when v_operation = 'REOPEN' then null else v_actor.email end,
    reviewed_at = case when v_operation = 'REOPEN' then null else now() end,
    review_reason = case when v_operation = 'REJECT' then v_reason else null end
  where id = v_offer.id;

  v_ip := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', '')
  );
  insert into public.screening_offer_updates (
    screening_offer_id, operation, previous_status, status, actor, reason, ip_address, country, user_agent, details
  ) values (
    v_offer.id, v_operation, v_offer.status, v_status, v_actor.email, v_reason, left(v_ip, 100),
    nullif(v_headers->>'cf-ipcountry', ''), left(nullif(v_headers->>'user-agent', ''), 500),
    case when v_offer.status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_offer.exclusion_reasons)) else '{}'::jsonb end
  );

  return jsonb_build_object('ok', true, 'status', v_status);
end;
$$;

commit;
