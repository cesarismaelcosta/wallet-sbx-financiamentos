-- =============================================================================
-- Resultados: RPCs da tela /backoffice/results
-- Migration: 20261224160000_backoffice_result_partner_types.sql
--
-- Leitura, cadastro, associação e "ignorar" das respostas dos parceiros (result_partner_types). Só admin.
-- Associar uma resposta pendente corrige as simulações que esperavam por ela; trocar o status de uma já
-- cadastrada vale só para as próximas. Não muda nenhuma tabela.
-- Requer a 20261224150000_result_partner_types_confirmation.sql.
-- =============================================================================
begin;

-- 1. Leitura da tela (só admin; os demais recebem listas vazias)
create or replace function public.get_backoffice_result_partner_types()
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
    return jsonb_build_object('results', '[]'::jsonb, 'statuses', '[]'::jsonb, 'partners', '[]'::jsonb);
  end if;

  -- Simulações que chegaram com cada resposta pendente: gravadas com ela (result_partner_id) ou com ela em
  -- algum banco do último aviso do parceiro (simulation_updates.simulation_details.banks)
  with pending as (
    select r.id, r.partner_id, r.description from public.result_partner_types r where not r.is_confirmed
  ), last_notice as (
    select distinct on (u.simulation_id) u.simulation_id, s.partner_id, u.simulation_details -> 'banks' as banks
      from public.simulation_updates u
      join public.simulations s on s.id = u.simulation_id
     where s.partner_id in (select p.partner_id from pending p)
       and jsonb_typeof(u.simulation_details -> 'banks') = 'array'
     order by u.simulation_id, u.created_at desc
  ), waiting as (
    select p.id, s.id as simulation_id
      from pending p
      join public.simulations s on s.result_partner_id = p.id
    union
    select p.id, n.simulation_id
      from pending p
      join last_notice n on n.partner_id = p.partner_id
     where exists (select 1 from jsonb_array_elements(n.banks) b where btrim(b ->> 'status') = p.description)
  )
  select coalesce(jsonb_object_agg(t.id, t.total), '{}'::jsonb) into v_waiting
    from (select id, count(*) as total from waiting group by id) t;

  return jsonb_build_object(
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'partner_id', r.partner_id, 'status_id', r.status_id, 'description', r.description,
        'is_confirmed', r.is_confirmed, 'created_at', r.created_at, 'updated_at', r.updated_at,
        'updated_by', r.updated_by,
        'simulations_count', coalesce((v_waiting ->> r.id)::integer, 0)
      ) order by p.name, r.description)
        from public.result_partner_types r
        join public.partners p on p.id = r.partner_id), '[]'::jsonb),
    'statuses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', st.id, 'name', st.name, 'stage_name', sg.name
      ) order by st.name)
        from public.status_types st
        left join public.stage_types sg on sg.id = st.stage_id), '[]'::jsonb),
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.partners p), '[]'::jsonb)
  );
end;
$$;

-- 2. Uso interno das RPCs abaixo: leva o status recém-confirmado às simulações que estavam esperando.
-- p_old_status_id = status sugerido enquanto a resposta estava pendente (vazio = não tinha).
create or replace function public.apply_result_partner_type(p_id varchar, p_old_status_id integer)
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  -- Aprovação do parceiro (9 Com ofertas, 12 Pré-aprovado): vem da resposta dele, nunca do texto. A mesma
  -- regra está em _shared/partner-results.ts
  c_approval constant integer[] := array[9, 12];
  -- Do mais avançado para o menos avançado. Mesma ordem de PRIORITY em financial-gateway-webhook/flowcredi-service.ts
  c_priority constant integer[] := array[6, 5, 14, 1, 12, 4, 3, 11, 2, 13, 7, 8];
  -- Só recusas: o banco da simulação não muda (REFUSED no mesmo arquivo)
  c_refused constant integer[] := array[2, 13, 7, 8];
  v_result record;
  v_messages integer := 0;
  v_banks integer := 0;
begin
  select * into v_result from public.result_partner_types where id = p_id;
  if v_result.status_id is null then
    return 0;
  end if;

  -- 2.1 A simulação foi gravada com esta resposta e o status sugerido. Se já andou para outro status, não muda
  if p_old_status_id is not null and p_old_status_id <> v_result.status_id
     and not (p_old_status_id = any (c_approval)) and not (v_result.status_id = any (c_approval)) then
    with changed as (
      update public.simulations s
         set status_id = v_result.status_id,
             stage_id = coalesce((select st.stage_id from public.status_types st where st.id = v_result.status_id), s.stage_id)
       where s.result_partner_id = p_id and s.status_id = p_old_status_id
      returning s.id
    ), changed_consults as (
      update public.simulation_consults c
         set status_id = v_result.status_id
        from changed
       where c.simulation_id = changed.id and c.is_selected and c.status_id = p_old_status_id
      returning c.id
    )
    select count(*) into v_messages from changed;
  end if;

  -- 2.2 A resposta veio num banco do último aviso do parceiro: refaz a escolha do banco mais avançado, como o
  -- webhook. Se o status da simulação mudou depois do aviso, não muda
  with last_notice as (
    select distinct on (u.simulation_id) u.simulation_id, u.status_id, u.simulation_details -> 'banks' as banks
      from public.simulation_updates u
      join public.simulations s on s.id = u.simulation_id
     where s.partner_id = v_result.partner_id
       and jsonb_typeof(u.simulation_details -> 'banks') = 'array'
     order by u.simulation_id, u.created_at desc
  ), winner as (
    select n.simulation_id, w.*
      from last_notice n
      join public.simulations s on s.id = n.simulation_id and s.status_id is not distinct from n.status_id
      cross join lateral (
        select r.id as result_id, r.status_id,
               coalesce(nullif(btrim(b ->> 'bankCode'), ''), nullif(btrim(b ->> 'bankName'), '')) as bank_code
          from jsonb_array_elements(n.banks) b
          join public.result_partner_types r
            on r.partner_id = v_result.partner_id and r.description = btrim(b ->> 'status')
           and r.is_confirmed and r.status_id is not null
         order by array_position(c_priority, r.status_id) nulls last,
                  case when jsonb_typeof(b -> 'termMonths') = 'number' then (b ->> 'termMonths')::numeric end desc nulls last,
                  case when jsonb_typeof(b -> 'annualNominalRate') = 'number' then (b ->> 'annualNominalRate')::numeric end asc nulls last
         limit 1
      ) w
     where exists (select 1 from jsonb_array_elements(n.banks) b where btrim(b ->> 'status') = v_result.description)
  ), target as (
    select w.simulation_id, w.result_id, w.status_id, coalesce(st.stage_id, 3) as stage_id,
           case when w.status_id = any (c_refused) then null else w.bank_code end as bank_code,
           (select m.financial_institution_id from public.financial_institution_partners m
             where m.partner_id = v_result.partner_id and m.is_active
               and public.normalize_partner_description(m.description) = public.normalize_partner_description(w.bank_code)) as institution_id
      from winner w
      join public.status_types st on st.id = w.status_id
  ), changed as (
    update public.simulations s
       set status_id = t.status_id,
           stage_id = t.stage_id,
           result_partner_id = t.result_id,
           financial_institution_id = case when t.bank_code is null then s.financial_institution_id else t.institution_id end,
           simulation_details = case when t.bank_code is null then s.simulation_details
             else coalesce(s.simulation_details, '{}'::jsonb) || jsonb_build_object('financial_institution_partner_code', t.bank_code) end
      from target t
     where s.id = t.simulation_id
       and (s.status_id, s.result_partner_id) is distinct from (t.status_id, t.result_id)
    returning s.id
  )
  select count(*) into v_banks from changed;

  return v_messages + v_banks;
end;
$$;

-- 3. Cadastro pela tela. O id segue o padrão da tabela: parceiro (2) + status (2) + sequência (4)
create or replace function public.create_backoffice_result_partner_type(
  p_partner_id integer, p_description text, p_status_id integer)
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id varchar;
  v_prefix text;
  v_description text := btrim(coalesce(p_description, ''));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_description) not between 1 and 500 then
    raise exception 'invalid_description';
  end if;
  if p_status_id is null or not exists (select 1 from public.status_types where id = p_status_id) then
    raise exception 'invalid_status';
  end if;
  if p_partner_id is null or not exists (select 1 from public.partners where id = p_partner_id) then
    raise exception 'invalid_partner';
  end if;

  -- Mesma trava das Edge Functions (_shared/partner-results.ts): um id novo por vez em cada parceiro
  perform pg_advisory_xact_lock(1000, p_partner_id);
  v_prefix := lpad(p_partner_id::text, 2, '0') || lpad(p_status_id::text, 2, '0');
  select v_prefix || lpad((coalesce(max(right(id, 4)::integer), 0) + 1)::text, 4, '0') into v_id
    from public.result_partner_types where left(id, 4) = v_prefix;

  begin
    insert into public.result_partner_types (id, partner_id, status_id, description, is_confirmed, updated_by)
    values (v_id, p_partner_id, p_status_id, v_description, true, lower(auth.email()));
  exception
    when unique_violation then raise exception 'description_in_use';
  end;
  return public.apply_result_partner_type(v_id, null);
end;
$$;

-- 4. Associa uma pendente (corrige as simulações que esperavam) ou troca o status de uma cadastrada (vale só
-- para as próximas). Devolve quantas simulações foram corrigidas
create or replace function public.update_backoffice_result_partner_type(p_id varchar, p_status_id integer)
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_old record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if p_status_id is null or not exists (select 1 from public.status_types where id = p_status_id) then
    raise exception 'invalid_status';
  end if;

  select status_id, is_confirmed into v_old from public.result_partner_types where id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;

  update public.result_partner_types
     set status_id = p_status_id, is_confirmed = true, updated_by = lower(auth.email())
   where id = p_id;

  if v_old.is_confirmed then
    return 0;
  end if;
  return public.apply_result_partner_type(p_id, v_old.status_id);
end;
$$;

-- 5. Ignorar (p_active = false) e voltar para Pendentes. Só para resposta sem status
create or replace function public.toggle_backoffice_result_partner_type(p_id varchar, p_active boolean)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_status integer;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  select status_id into v_status from public.result_partner_types where id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_status is not null then
    raise exception 'has_status';
  end if;
  update public.result_partner_types
     set is_confirmed = not coalesce(p_active, false), updated_by = lower(auth.email())
   where id = p_id;
end;
$$;

revoke all on function public.get_backoffice_result_partner_types() from public, anon;
revoke all on function public.apply_result_partner_type(varchar, integer) from public, anon, authenticated, service_role;
revoke all on function public.create_backoffice_result_partner_type(integer, text, integer) from public, anon;
revoke all on function public.update_backoffice_result_partner_type(varchar, integer) from public, anon;
revoke all on function public.toggle_backoffice_result_partner_type(varchar, boolean) from public, anon;
grant execute on function public.get_backoffice_result_partner_types() to authenticated;
grant execute on function public.create_backoffice_result_partner_type(integer, text, integer) to authenticated;
grant execute on function public.update_backoffice_result_partner_type(varchar, integer) to authenticated;
grant execute on function public.toggle_backoffice_result_partner_type(varchar, boolean) to authenticated;

-- 6. Registro de acesso: página nova na lista (o resto da função não muda)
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
    '/backoffice/financial-institutions','/backoffice/results'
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
