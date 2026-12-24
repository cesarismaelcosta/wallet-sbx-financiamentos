-- =============================================================================
-- Categorias: RPCs da tela /backoffice/categories e quem criou e alterou
-- Migration: 20261224180000_backoffice_category_types.sql
--
-- category_types = categorias da Superbid (o id é o código dela, que vem na oferta) e o nosso produto.
-- 1. Colunas novas created_by e updated_by, nesta ordem, depois das datas. Ordem final: id, name, product_id,
--    is_active, created_at, updated_at, created_by, updated_by. São as últimas da tabela: não precisa recriar.
-- 2. RPCs da tela (só admin). A leitura traz também as pendentes: códigos que chegaram em ofertas e não estão
--    cadastrados. Cadastrar uma categoria corrige as visitas e simulações que chegaram com ela e
--    foram gravadas sem categoria (_shared/category-types.ts).
-- 3. Página nova na lista de log_access_event.
-- =============================================================================
begin;

-- 1. Colunas
alter table public.category_types add column created_by text;
alter table public.category_types add column updated_by text;

comment on column public.category_types.created_by is
  'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';
comment on column public.category_types.updated_by is
  'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';

-- 2. RPCs
-- 2.1 Leitura da tela (só admin; os demais recebem listas vazias)
create or replace function public.get_backoffice_category_types()
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('categories', '[]'::jsonb, 'pending', '[]'::jsonb, 'products', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'product_id', c.product_id,
        'created_at', c.created_at, 'updated_at', c.updated_at,
        'created_by', c.created_by, 'updated_by', c.updated_by
      ) order by c.name)
        from public.category_types c), '[]'::jsonb),
    -- Pendentes: códigos que chegaram em ofertas e não estão cadastrados, com o nome e a data da primeira
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'created_at', p.created_at) order by p.created_at desc)
        from (
          select o.id, coalesce((array_agg(o.name order by o.created_at desc) filter (where o.name <> ''))[1], '') as name,
                 min(o.created_at) as created_at
            from (
              select offer_details ->> 'category_id' as id, left(btrim(coalesce(offer_details ->> 'category', '')), 100) as name, created_at
                from public.visit_offers where category_id is null
              union all
              select offer_details ->> 'category_id', left(btrim(coalesce(offer_details ->> 'category', '')), 100), created_at
                from public.simulation_offers where category_id is null
            ) o
           where o.id ~ '^[1-9][0-9]{0,8}$'
             and not exists (select 1 from public.category_types c where c.id::text = o.id)
           group by o.id
        ) p), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.product_types p), '[]'::jsonb)
  );
end;
$$;

-- 2.2 Cadastro. p_id = código da categoria na Superbid. Devolve quantas visitas e simulações foram corrigidas:
-- as que chegaram com este código e foram gravadas sem categoria (o código fica em offer_details)
create or replace function public.create_backoffice_category_type(p_id integer, p_name text, p_product_id integer)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_visits integer;
  v_simulations integer;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if p_id is null or p_id < 1 then
    raise exception 'invalid_id';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'invalid_name';
  end if;
  if p_product_id is not null and not exists (select 1 from public.product_types where id = p_product_id) then
    raise exception 'invalid_product';
  end if;

  begin
    insert into public.category_types (id, name, product_id, created_by, updated_by)
    values (p_id, v_name, p_product_id, lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'id_in_use';
  end;

  with changed as (
    update public.visit_offers set category_id = p_id
     where category_id is null and offer_details ->> 'category_id' = p_id::text
    returning visit_id
  )
  select count(distinct visit_id) into v_visits from changed;
  with changed as (
    update public.simulation_offers set category_id = p_id
     where category_id is null and offer_details ->> 'category_id' = p_id::text
    returning simulation_id
  )
  select count(distinct simulation_id) into v_simulations from changed;

  return jsonb_build_object('visits', v_visits, 'simulations', v_simulations);
end;
$$;

-- 2.3 Edição do nome e do produto. O código não muda: visitas, simulações e rotas apontam para ele
create or replace function public.update_backoffice_category_type(p_id integer, p_name text, p_product_id integer)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'invalid_name';
  end if;
  if p_product_id is not null and not exists (select 1 from public.product_types where id = p_product_id) then
    raise exception 'invalid_product';
  end if;

  update public.category_types
     set name = v_name, product_id = p_product_id, updated_by = lower(auth.email())
   where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

revoke all on function public.get_backoffice_category_types() from public, anon;
revoke all on function public.create_backoffice_category_type(integer, text, integer) from public, anon;
revoke all on function public.update_backoffice_category_type(integer, text, integer) from public, anon;
grant execute on function public.get_backoffice_category_types() to authenticated;
grant execute on function public.create_backoffice_category_type(integer, text, integer) to authenticated;
grant execute on function public.update_backoffice_category_type(integer, text, integer) to authenticated;

-- 3. Registro de acesso: página nova na lista (o resto da função não muda)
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
    '/backoffice/financial-institutions','/backoffice/results',
    '/backoffice/categories'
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
