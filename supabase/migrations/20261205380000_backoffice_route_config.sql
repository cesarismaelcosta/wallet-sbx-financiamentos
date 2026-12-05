-- =============================================================================
-- Backoffice: configuração completa da rota (Sandbox)
--
-- get_backoffice_route_config: mesma cascata da Edge Function orchestrator-configs
-- (EVENT > SELLER > PRODUCT > CATEGORY; perfil PF ou PJ, aceita também PF+PJ; só ativas) e devolve a
-- linha inteira de orchestrator_configs. Só para quem é do backoffice (is_current_user_backoffice).
-- Motivo: a orchestrator-configs (sessão do hub, cliente) passa a devolver só `rules`; o Sandbox, que
-- mostra a configuração inteira para a equipe, lê por aqui.
-- Erros em código: { ok: false, error: 'forbidden' | 'missing_parameter' | 'not_found' }.
-- =============================================================================

begin;

create or replace function public.get_backoffice_route_config(
  p_event_id text default null,
  p_seller_id text default null,
  p_product_id text default null,
  p_category_id text default null,
  p_entity_type text default null
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_profile text := case when upper(coalesce(p_entity_type, '')) in ('J', 'PJ') then 'PJ' else 'PF' end;
  v_step record;
  v_row public.orchestrator_configs%rowtype;
begin
  if not public.is_current_user_backoffice() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if coalesce(p_event_id, p_seller_id, p_product_id, p_category_id) is null then
    return jsonb_build_object('ok', false, 'error', 'missing_parameter');
  end if;

  -- Cascata: a primeira que achar vale; perfil exato antes de PF+PJ
  for v_step in
    select * from (values (1, 'EVENT', p_event_id), (2, 'SELLER', p_seller_id),
                          (3, 'PRODUCT', p_product_id), (4, 'CATEGORY', p_category_id)) s(ord, kind, id)
    where nullif(btrim(s.id), '') is not null and s.id <> 'undefined' and btrim(s.id) ~ '^\d{1,18}$'
    order by s.ord
  loop
    select * into v_row
      from public.orchestrator_configs c
     where c.lookup_id = btrim(v_step.id)::bigint
       and c.config_type = v_step.kind
       and c.is_active
       and c.entity_type in (v_profile, 'PF+PJ')
     order by (c.entity_type = v_profile) desc
     limit 1;
    if found then
      return jsonb_build_object('ok', true, 'matched_by', v_step.kind, 'config', to_jsonb(v_row));
    end if;
  end loop;

  return jsonb_build_object('ok', false, 'error', 'not_found');
end;
$$;

revoke execute on function public.get_backoffice_route_config(text, text, text, text, text) from public, anon;
grant execute on function public.get_backoffice_route_config(text, text, text, text, text) to authenticated, service_role;

comment on function public.get_backoffice_route_config(text, text, text, text, text) is
  'Backoffice (Sandbox): configuração completa da rota pela mesma cascata da orchestrator-configs (EVENT > SELLER > PRODUCT > CATEGORY, PF/PJ). Só usuário do backoffice.';

commit;
