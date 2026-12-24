-- =============================================================================
-- Bancos: quem alterou, e os códigos a associar com data e quantidade de simulações
-- Migration: 20261224110000_financial_institutions_updated_by.sql
--
-- Coluna nova updated_by nas duas tabelas (mesmo padrão das tabelas do Screening): e-mail de quem
--   alterou pelo backoffice. Vazio = nunca alterado pela tela (dado inicial ou linha criada sozinha).
-- As RPCs da tela mantêm nome, parâmetros e permissões; a de leitura devolve também updated_at,
--   updated_by e simulations_count (simulações sem banco por causa do código).
-- Requer a 20261224100000_financial_institution_partners.sql.
-- =============================================================================
begin;

-- 1. Colunas
alter table public.financial_institutions add column updated_by text;
alter table public.financial_institution_partners add column updated_by text;

comment on column public.financial_institutions.updated_by is
  'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';
comment on column public.financial_institution_partners.updated_by is
  'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';
comment on column public.financial_institution_partners.financial_institution_id is
  'Banco nosso. Vazio = a associar (linha criada sozinha quando chega um banco novo).';

-- 2. RPCs da tela (só admin)
create or replace function public.get_backoffice_financial_institutions()
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_waiting jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('institutions', '[]'::jsonb, 'mappings', '[]'::jsonb, 'partners', '[]'::jsonb);
  end if;

  -- Simulações sem banco por causa de cada código a associar (na simulação ou em alguma consulta dela)
  with pending as (
    select m.id, m.partner_id, public.normalize_partner_description(m.description) as code
      from public.financial_institution_partners m
     where m.financial_institution_id is null
  ), waiting as (
    select p.id, s.id as simulation_id
      from pending p
      join public.simulations s on s.partner_id = p.partner_id
     where s.financial_institution_id is null
       and public.normalize_partner_description(s.simulation_details ->> 'financial_institution_partner_code') = p.code
    union
    select p.id, s.id
      from pending p
      join public.simulations s on s.partner_id = p.partner_id
      join public.simulation_consults c on c.simulation_id = s.id
     where c.financial_institution_id is null
       and public.normalize_partner_description(c.simulation_details ->> 'financial_institution_partner_code') = p.code
  )
  select coalesce(jsonb_object_agg(t.id, t.total), '{}'::jsonb) into v_waiting
    from (select id, count(*) as total from waiting group by id) t;

  return jsonb_build_object(
    'institutions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url, 'is_active', coalesce(fi.is_active, false),
        'updated_at', fi.updated_at, 'updated_by', fi.updated_by
      ) order by fi.name, fi.id) from public.financial_institutions fi), '[]'::jsonb),
    'mappings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'partner_id', m.partner_id, 'financial_institution_id', m.financial_institution_id,
        'description', m.description, 'partner_name', m.partner_name, 'is_active', m.is_active,
        'created_at', m.created_at,
        'simulations_count', coalesce((v_waiting ->> m.id::text)::integer, 0)
      ) order by m.partner_id, m.description) from public.financial_institution_partners m), '[]'::jsonb),
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.partners p), '[]'::jsonb)
  );
end;
$$;

create or replace function public.create_backoffice_financial_institution(p_id integer, p_name text, p_logo_url text)
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id integer := p_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_id is not null and v_id not between 1 and 999 then
    raise exception 'invalid_code';
  end if;
  if v_logo is not null and v_logo !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/logos/[a-z0-9_]+_400_400\.png$' then
    raise exception 'invalid_logo';
  end if;

  -- Sem COMPE: próximo número interno, a partir de 9001 (um cadastro por vez)
  if v_id is null then
    lock table public.financial_institutions in share row exclusive mode;
    select greatest(coalesce(max(id), 0), 9000) + 1 into v_id from public.financial_institutions;
  end if;

  begin
    insert into public.financial_institutions (id, name, logo_url, is_active, updated_by)
    values (v_id, v_name, v_logo, true, lower(auth.email()));
  exception
    when unique_violation then raise exception 'code_in_use';
  end;
  return v_id;
end;
$$;

create or replace function public.update_backoffice_financial_institution(p_id integer, p_name text, p_logo_url text)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_logo is not null and v_logo !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/logos/[a-z0-9_]+_400_400\.png$' then
    raise exception 'invalid_logo';
  end if;

  update public.financial_institutions set name = v_name, logo_url = v_logo, updated_by = lower(auth.email()) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

create or replace function public.toggle_backoffice_financial_institution(p_id integer, p_active boolean)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  update public.financial_institutions set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

create or replace function public.create_backoffice_financial_institution_partner(
  p_partner_id bigint, p_description text, p_partner_name text, p_financial_institution_id integer)
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_description text := btrim(coalesce(p_description, ''));
  v_partner_name text := nullif(btrim(coalesce(p_partner_name, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_description) not between 1 and 200 then
    raise exception 'invalid_description';
  end if;
  if length(v_partner_name) > 200 then
    raise exception 'invalid_partner_name';
  end if;
  if p_financial_institution_id is null then
    raise exception 'invalid_institution';
  end if;

  begin
    insert into public.financial_institution_partners (partner_id, financial_institution_id, description, partner_name, updated_by)
    values (p_partner_id, p_financial_institution_id, v_description, v_partner_name, lower(auth.email()))
    returning id into v_id;
  exception
    when unique_violation then raise exception 'description_in_use';
    when foreign_key_violation or not_null_violation then raise exception 'not_found';
  end;
  return public.apply_financial_institution_partner(v_id, null);
end;
$$;

create or replace function public.update_backoffice_financial_institution_partner(
  p_id uuid, p_partner_name text, p_financial_institution_id integer)
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_old integer;
  v_partner_name text := nullif(btrim(coalesce(p_partner_name, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_partner_name) > 200 then
    raise exception 'invalid_partner_name';
  end if;

  select financial_institution_id into v_old
    from public.financial_institution_partners where id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;

  begin
    update public.financial_institution_partners
       set partner_name = v_partner_name, financial_institution_id = p_financial_institution_id,
           updated_by = lower(auth.email())
     where id = p_id;
  exception
    when foreign_key_violation then raise exception 'not_found';
  end;
  return public.apply_financial_institution_partner(p_id, v_old);
end;
$$;

create or replace function public.toggle_backoffice_financial_institution_partner(p_id uuid, p_active boolean)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  update public.financial_institution_partners set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

commit;
