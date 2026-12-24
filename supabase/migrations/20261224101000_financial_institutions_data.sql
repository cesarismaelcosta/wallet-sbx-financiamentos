-- =============================================================================
-- Bancos: correção do cadastro e de-para já conhecido
-- Migration: 20261224101000_financial_institutions_data.sql (depois da 20261224100000)
--
-- ORDEM: 1) migration 20261224100000; 2) publicar financial-gateway e financial-gateway-webhook; 3) esta.
-- As funções antigas gravam o código do parceiro direto: sem a linha 326, a simulação seria recusada.
-- Banco vazio (ambiente novo): não faz nada; os dados vêm do supabase/seed.sql.
-- Saem 262, 326, 385 e 414: não são o COMPE do banco (326 e 385 eram códigos internos do parceiro 2; 262 e
-- 414 eram teste). 326 passa para 413 (BV); 385 era teste e fica sem banco.
-- Se 262 ou 414 tiver simulação, para com erro e nada é gravado.
-- Pode rodar de novo.
-- =============================================================================
begin;
do $$
declare
  v_base text;
begin
  if not exists (select 1 from public.financial_institutions) then
    raise notice 'financial_institutions vazia: dados pelo seed.sql';
    return;
  end if;

  if exists (select 1 from public.simulations where financial_institution_id in (262, 414))
     or exists (select 1 from public.simulation_consults where financial_institution_id in (262, 414)) then
    raise exception 'Banco 262 ou 414 tem simulação: conferir antes de apagar';
  end if;

  -- Endereço do bucket deste ambiente, tirado de uma logo já cadastrada
  select substring(logo_url from '^(https://.+/logos/)') into v_base
    from public.financial_institutions where logo_url ~ '/logos/' order by id limit 1;

  insert into public.financial_institutions (id, name, logo_url, is_active) values
    (413, 'BV', v_base || 'bv_400_400.png', true),
    (655, 'BV (Votorantim)', v_base || 'bv_400_400.png', true),
    (330, 'Bari', null, true),
    (707, 'Daycoval', null, true),
    (573, 'Oxy', null, true),
    (9001, 'Kavak', null, true),
    (9002, 'Oncar', null, true)
  on conflict (id) do nothing;

  -- Guarda o código do parceiro nas simulações antigas, para o de-para continuar valendo para elas
  update public.simulations
     set simulation_details = coalesce(simulation_details, '{}'::jsonb)
           || jsonb_build_object('financial_institution_partner_code', financial_institution_id::text)
   where partner_id = 2 and financial_institution_id in (326, 385);
  update public.simulation_consults c
     set simulation_details = coalesce(c.simulation_details, '{}'::jsonb)
           || jsonb_build_object('financial_institution_partner_code', c.financial_institution_id::text)
    from public.simulations s
   where s.id = c.simulation_id and s.partner_id = 2 and c.financial_institution_id in (326, 385);

  update public.simulations set financial_institution_id = 413 where financial_institution_id = 326;
  update public.simulation_consults set financial_institution_id = 413 where financial_institution_id = 326;
  update public.simulations set financial_institution_id = null where financial_institution_id = 385;
  update public.simulation_consults set financial_institution_id = null where financial_institution_id = 385;
  delete from public.financial_institutions where id in (262, 326, 385, 414);

  insert into public.financial_institution_partners (partner_id, financial_institution_id, description, partner_name)
  select v.partner_id, v.institution_id, v.description, v.partner_name
    from (values
      (2, 413, '326', 'BV'),
      (3, 237, 'Bradesco', null),
      (3, 104, 'Caixa', null),
      (3, 77, 'Inter', null),
      (3, 341, 'Itaú', null),
      (3, 33, 'Santander', null),
      (3, 330, 'BARI', null),
      (3, 707, 'DAYCOVAL', null),
      (3, 573, 'OXY', null),
      (3, 413, 'BV', null),
      (3, 9001, 'KAVAK', null),
      (3, 9002, 'ONCAR', null)
    ) as v(partner_id, institution_id, description, partner_name)
  on conflict (partner_id, public.normalize_partner_description(description)) do update
     set financial_institution_id = excluded.financial_institution_id
   where financial_institution_partners.financial_institution_id is null;

  -- Simulações que chegaram entre a publicação das funções e esta migration (código guardado, banco vazio)
  perform public.apply_financial_institution_partner(m.id, null)
     from public.financial_institution_partners m
    where m.financial_institution_id is not null;
end;
$$;
commit;
