-- =============================================================================
-- Home: botão "Aguarde novos lotes" quando a Superbid não tem lote aberto
-- 1) orchestrator_configs.home_offer_filter (texto): filtro da Superbid usado para
--    contar os lotes do botão da home (junto com a palavra financiamentosuperbidpay).
--    Vazio = o botão não conta lotes (cartão, equity, seguros).
--    A contagem é feita pela Edge Function orchestrator-configs (?mode=home).
-- 2) Valores iniciais: carros, caminhões e imóveis (mesmo filtro da lista sbx-offer-query).
-- 3) save_backoffice_orchestrator_config grava o campo novo. Se o payload não trouxer
--    a chave (tela antiga), o valor atual é mantido.
-- Rodar inteiro no SQL Editor (um ambiente por vez). Tudo numa transação.
-- =============================================================================

begin;

alter table public.orchestrator_configs
  add column if not exists home_offer_filter text;

comment on column public.orchestrator_configs.home_offer_filter is
  'Filtro da Superbid para contar lotes do botão da home (com keyword financiamentosuperbidpay). Vazio = não conta.';

update public.orchestrator_configs set home_offer_filter = 'product.subCategory.category.description:carros'
 where home_key = 'carros' and home_offer_filter is null;
update public.orchestrator_configs set home_offer_filter = 'product.subCategory.category.description:caminhoes'
 where home_key = 'caminhoes' and home_offer_filter is null;
update public.orchestrator_configs set home_offer_filter = 'product.productType.description:imoveis'
 where home_key = 'imoveis' and home_offer_filter is null;

create or replace function public.save_backoffice_orchestrator_config(p_payload jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
      raise exception 'forbidden';
  end if;

  if p_payload ? 'id' then
    update orchestrator_configs set
      lookup_id = (p_payload->>'lookup_id')::bigint,
      config_type = p_payload->>'config_type',
      entity_type = p_payload->>'entity_type',
      page_url = p_payload->>'page_url',
      integration_method = p_payload->>'integration_method',
      partner_id = (p_payload->>'partner_id')::bigint,
      is_active = (p_payload->>'is_active')::boolean,
      home_key = nullif(trim(p_payload->>'home_key'), ''),
      home_status = coalesce(nullif(p_payload->>'home_status', ''), 'hidden'),
      home_order = nullif(p_payload->>'home_order', '')::int,
      home_offer_filter = case when p_payload ? 'home_offer_filter'
                               then nullif(trim(p_payload->>'home_offer_filter'), '')
                               else home_offer_filter end,
      is_integrated = (p_payload->>'is_integrated')::boolean,
      integration_details = p_payload->'integration_details',
      rules = p_payload->'rules',
      page_configs = p_payload->'page_configs',
      consent_configs = p_payload->'consent_configs',
      page_faqs = p_payload->'page_faqs',
      updated_at = now()
    where id = (p_payload->>'id')::bigint;
  else
    insert into orchestrator_configs (
      lookup_id, config_type, entity_type, page_url, integration_method, partner_id, is_active,
      home_key, home_status, home_order, home_offer_filter, is_integrated,
      integration_details, rules, page_configs, consent_configs, page_faqs
    ) values (
      (p_payload->>'lookup_id')::bigint, p_payload->>'config_type', p_payload->>'entity_type', p_payload->>'page_url',
      p_payload->>'integration_method', (p_payload->>'partner_id')::bigint, coalesce((p_payload->>'is_active')::boolean, true),
      nullif(trim(p_payload->>'home_key'), ''), coalesce(nullif(p_payload->>'home_status', ''), 'hidden'),
      nullif(p_payload->>'home_order', '')::int, nullif(trim(p_payload->>'home_offer_filter'), ''),
      coalesce((p_payload->>'is_integrated')::boolean, true), p_payload->'integration_details', p_payload->'rules',
      p_payload->'page_configs', p_payload->'consent_configs', p_payload->'page_faqs'
    );
  end if;
end;
$function$;

revoke execute on function public.save_backoffice_orchestrator_config(jsonb) from public, anon;
grant execute on function public.save_backoffice_orchestrator_config(jsonb) to authenticated;

commit;

-- Conferência (rodar depois):
-- select home_key, entity_type, home_offer_filter from public.orchestrator_configs
--  where home_key is not null order by home_key;   -- carros (2), caminhoes (2), imoveis (1) com filtro
