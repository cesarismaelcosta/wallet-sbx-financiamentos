-- =============================================================================
-- Bancos: de-para dos parceiros, cadastro pelo backoffice e envio de logo
-- Migration: 20261224100000_financial_institution_partners.sql
--
-- financial_institutions (já existe; colunas não mudam): id = código COMPE do banco, ou número
--   interno a partir de 9001 quando o banco não tem COMPE.
-- financial_institution_partners (nova): como cada parceiro chama o banco (código, ou nome quando só
--   vem o nome) e a qual banco nosso ele corresponde. Sem ligação = "a ligar".
-- Telas: /backoffice/financial-institutions (só admin). Só estrutura; os dados ficam na migration
-- 20261224101000_financial_institutions_data.sql.
-- =============================================================================
begin;

-- 1. Texto do parceiro sem acento, sem maiúscula e sem espaço nas pontas ("Itaú" = "ITAU")
create or replace function public.normalize_partner_description(p_text text)
returns text
language sql immutable strict parallel safe
set search_path to 'public', 'pg_temp'
as $$
  select lower(translate(btrim(p_text),
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
    'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'));
$$;
revoke all on function public.normalize_partner_description(text) from public, anon, authenticated;
grant execute on function public.normalize_partner_description(text) to db_edge_worker, service_role;

-- 2. Tabela
create table public.financial_institution_partners (
  id uuid not null default gen_random_uuid(),
  partner_id bigint not null,
  financial_institution_id integer,
  description text not null,
  partner_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_institution_partners_pkey primary key (id),
  constraint financial_institution_partners_partner_id_fkey
    foreign key (partner_id) references public.partners (id),
  constraint financial_institution_partners_financial_institution_id_fkey
    foreign key (financial_institution_id) references public.financial_institutions (id),
  constraint financial_institution_partners_description_check
    check (length(btrim(description)) between 1 and 200)
);
create unique index financial_institution_partners_partner_description_key
  on public.financial_institution_partners (partner_id, public.normalize_partner_description(description));
create index idx_financial_institution_partners_financial_institution_id
  on public.financial_institution_partners (financial_institution_id);

create trigger trg_updated_at_financial_institution_partners
  before update on public.financial_institution_partners
  for each row execute function public.handle_updated_at();

comment on table public.financial_institution_partners is
  'De-para dos bancos: como cada parceiro chama o banco e a qual financial_institutions ele corresponde.';
comment on column public.financial_institution_partners.financial_institution_id is
  'Banco nosso. Vazio = a ligar (linha criada sozinha quando chega um banco novo).';
comment on column public.financial_institution_partners.description is
  'O que o parceiro mandou: o código, ou o nome quando só vem o nome.';
comment on column public.financial_institution_partners.partner_name is
  'Nome do banco no parceiro, quando vem junto com o código.';

alter table public.financial_institution_partners enable row level security;
create policy "Leitura_Staff" on public.financial_institution_partners
  for select to authenticated
  using (public.check_user_role(array['admin', 'manager', 'viewer']));

revoke all on table public.financial_institution_partners from public, anon, authenticated, service_role;
grant select on table public.financial_institution_partners to authenticated, service_role;
grant select, insert on table public.financial_institution_partners to db_edge_worker;

-- 3. RPCs da tela (só admin)
create or replace function public.get_backoffice_financial_institutions()
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('institutions', '[]'::jsonb, 'mappings', '[]'::jsonb, 'partners', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'institutions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url, 'is_active', coalesce(fi.is_active, false)
      ) order by fi.name, fi.id) from public.financial_institutions fi), '[]'::jsonb),
    'mappings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'partner_id', m.partner_id, 'financial_institution_id', m.financial_institution_id,
        'description', m.description, 'partner_name', m.partner_name, 'is_active', m.is_active,
        'created_at', m.created_at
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
    insert into public.financial_institutions (id, name, logo_url, is_active)
    values (v_id, v_name, v_logo, true);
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

  update public.financial_institutions set name = v_name, logo_url = v_logo where id = p_id;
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
  update public.financial_institutions set is_active = coalesce(p_active, false) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

-- Uso interno das duas RPCs abaixo: corrige o banco das simulações que já chegaram com esse texto.
-- O texto do parceiro fica em simulation_details.financial_institution_partner_code: em cada consulta
-- (simulation_consults) e na simulação (o banco principal, também quando vem do webhook).
-- Só mexe em quem ainda está com a ligação anterior (p_old_id; vazio = a ligar).
create or replace function public.apply_financial_institution_partner(p_id uuid, p_old_id integer)
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_map record;
  v_key text;
  v_count integer;
begin
  select * into v_map from public.financial_institution_partners where id = p_id;
  if v_map.financial_institution_id is not distinct from p_old_id then
    return 0;
  end if;
  v_key := public.normalize_partner_description(v_map.description);

  with changed_consults as (
    update public.simulation_consults c
       set financial_institution_id = v_map.financial_institution_id
      from public.simulations s
     where s.id = c.simulation_id
       and s.partner_id = v_map.partner_id
       and c.financial_institution_id is not distinct from p_old_id
       and public.normalize_partner_description(c.simulation_details ->> 'financial_institution_partner_code') = v_key
    returning c.simulation_id
  ), changed_simulations as (
    update public.simulations s
       set financial_institution_id = v_map.financial_institution_id
     where s.partner_id = v_map.partner_id
       and s.financial_institution_id is not distinct from p_old_id
       and public.normalize_partner_description(s.simulation_details ->> 'financial_institution_partner_code') = v_key
    returning s.id
  )
  select count(*) into v_count
    from (select simulation_id from changed_consults union select id from changed_simulations) t;
  return v_count;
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
    insert into public.financial_institution_partners (partner_id, financial_institution_id, description, partner_name)
    values (p_partner_id, p_financial_institution_id, v_description, v_partner_name)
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
       set partner_name = v_partner_name, financial_institution_id = p_financial_institution_id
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
  update public.financial_institution_partners set is_active = coalesce(p_active, false) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

-- 4. Logos: quem pode gravar e em qual arquivo. Só admin; só <banco>_400_400.png e
-- <banco>_email_96.png; nunca por cima da logo de um parceiro (partners.logo_url).
create or replace function public.can_write_bank_logo(p_name text)
returns boolean
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select public.is_current_user_backoffice_admin()
     and coalesce(p_name, '') ~ '^[a-z0-9_]{1,80}_(400_400|email_96)\.png$'
     and not exists (
       select 1 from public.partners p
        where p.logo_url like '%/logos/' || replace(regexp_replace(p_name, '_(400_400|email_96)\.png$', ''), '_', '\_') || '\_400\_400.png'
     );
$$;

revoke all on function public.get_backoffice_financial_institutions() from public, anon;
revoke all on function public.create_backoffice_financial_institution(integer, text, text) from public, anon;
revoke all on function public.update_backoffice_financial_institution(integer, text, text) from public, anon;
revoke all on function public.toggle_backoffice_financial_institution(integer, boolean) from public, anon;
revoke all on function public.apply_financial_institution_partner(uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.create_backoffice_financial_institution_partner(bigint, text, text, integer) from public, anon;
revoke all on function public.update_backoffice_financial_institution_partner(uuid, text, integer) from public, anon;
revoke all on function public.toggle_backoffice_financial_institution_partner(uuid, boolean) from public, anon;
revoke all on function public.can_write_bank_logo(text) from public, anon;
grant execute on function public.get_backoffice_financial_institutions() to authenticated;
grant execute on function public.create_backoffice_financial_institution(integer, text, text) to authenticated;
grant execute on function public.update_backoffice_financial_institution(integer, text, text) to authenticated;
grant execute on function public.toggle_backoffice_financial_institution(integer, boolean) to authenticated;
grant execute on function public.create_backoffice_financial_institution_partner(bigint, text, text, integer) to authenticated;
grant execute on function public.update_backoffice_financial_institution_partner(uuid, text, integer) to authenticated;
grant execute on function public.toggle_backoffice_financial_institution_partner(uuid, boolean) to authenticated;
grant execute on function public.can_write_bank_logo(text) to authenticated;

-- Bucket logos: só PNG de até 1 MB (vale para arquivo novo; os que já existem ficam como estão)
update storage.buckets set file_size_limit = 1048576, allowed_mime_types = array['image/png'] where id = 'logos';

drop policy if exists "Logos_Banco_Leitura_Admin" on storage.objects;
drop policy if exists "Logos_Banco_Inserir_Admin" on storage.objects;
drop policy if exists "Logos_Banco_Alterar_Admin" on storage.objects;
create policy "Logos_Banco_Leitura_Admin" on storage.objects for select to authenticated
  using (bucket_id = 'logos' and public.can_write_bank_logo(name));
create policy "Logos_Banco_Inserir_Admin" on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and public.can_write_bank_logo(name));
create policy "Logos_Banco_Alterar_Admin" on storage.objects for update to authenticated
  using (bucket_id = 'logos' and public.can_write_bank_logo(name))
  with check (bucket_id = 'logos' and public.can_write_bank_logo(name));

-- 5. Registro de acesso: página nova na lista (o resto da função não muda)
CREATE OR REPLACE FUNCTION public.log_access_event(p_event text, p_success boolean DEFAULT true, p_origin_page text DEFAULT NULL::text, p_origin_function text DEFAULT NULL::text, p_failure_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_email text := auth.email();
  v_headers jsonb := current_setting('request.headers', true)::jsonb;
  v_ip text := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', ''),
    '0.0.0.0'
  );
  v_country text := coalesce(nullif(v_headers->>'cf-ipcountry', ''), 'N/A');
  v_ua text := left(coalesce(v_headers->>'user-agent', ''), 500);
  v_device text;
  v_os text;
  v_safe_page text;
  v_safe_function text;
  v_effective_success boolean := coalesce(p_success, true);
  v_is_staff boolean;
  v_recent_count int;
begin
  if v_email is null then
    return;
  end if;

  if p_event not in ('page_view','ui_error','blocked','login','refresh','logout','failed_attempt') then
    return;
  end if;

  select count(*) into v_recent_count
  from public.login_history
  where email = v_email and created_at >= now() - interval '60 seconds';

  if v_recent_count >= 20 then
    return;
  end if;

  if p_event in ('login','logout','refresh') and v_effective_success is distinct from false then
    select exists(
      select 1 from public.backoffice_users
      where email = lower(v_email) and is_active = true
    ) into v_is_staff;

    if not v_is_staff then
      return;
    end if;
  end if;

  v_safe_page := case when p_origin_page in (
    '/backoffice','/backoffice/login','/backoffice/simulations','/backoffice/consults',
    '/backoffice/users','/backoffice/audit','/backoffice/reports','/backoffice/configs',
    '/backoffice/domains','/backoffice/alerts','/backoffice/routes',
    '/backoffice/sandbox','/backoffice/sandbox/help',
    '/backoffice/origin','/backoffice/rate-limit',
    '/backoffice/screening-alerts','/backoffice/screening-users',
    '/backoffice/financial-institutions'
  ) then p_origin_page else '/backoffice/unknown_route' end;

  v_safe_function := coalesce(left(p_origin_function, 100), 'validateUserAccess');

  v_device := case when v_ua ilike '%Mobi%' then 'Mobile' else 'Desktop' end;
  v_os := case
    when v_ua ilike '%Windows%' then 'Windows'
    when v_ua ilike '%Mac%' then 'MacOS'
    when v_ua ilike '%Android%' then 'Android'
    when v_ua ilike '%iPhone%' then 'iOS'
    else 'Linux/Other'
  end;

  insert into public.login_history (
    email, event, success, origin_page, origin_function, failure_reason,
    ip_address, country, state, city, device_type, operating_system, user_agent,
    origin_details
  ) values (
    v_email, p_event, v_effective_success, v_safe_page, v_safe_function,
    left(p_failure_reason, 100),
    v_ip, v_country, 'N/A', 'N/A', v_device, v_os, v_ua,
    jsonb_build_object(
      'event', p_event,
      'reason', coalesce(left(p_failure_reason, 100), 'sessionRefresh'),
      'success', v_effective_success,
      'origin_page', v_safe_page,
      'origin_function', v_safe_function
    )
  );
end;
$function$;

commit;
