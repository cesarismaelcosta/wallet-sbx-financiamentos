-- =============================================================================
-- BASELINE — estrutura do banco Wallet sbX (gerada a partir de dev em 28/11/2026)
-- Só estrutura (sem dados). Em dev e homol NÃO executar: só registrar como aplicada.
-- Em produção: rodar inteiro num projeto novo, depois o seed.sql.
-- =============================================================================
set check_function_bodies = off;

create extension if not exists pg_trgm with schema extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_cron;
do $r$ begin
  if not exists (select 1 from pg_roles where rolname = 'db_edge_worker') then
    create role db_edge_worker login; -- senha: definir no painel/Vault, nunca em arquivo
  end if;
end $r$;

create type public.backofficerole as enum ('admin', 'manager', 'viewer');
create table public.allowed_email_domains (
  id uuid default gen_random_uuid() not null,
  domain text not null,
  is_active boolean default true,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default timezone('utc'::text, now())
);
create table public.backoffice_access_requests (
  id uuid default gen_random_uuid() not null,
  email text not null,
  name text,
  partners jsonb default '[]'::jsonb not null,
  products jsonb default '[]'::jsonb not null,
  reason text not null,
  status text default 'pending'::text not null,
  rejected_reason text,
  requested_at timestamp with time zone default now() not null,
  decided_at timestamp with time zone,
  decided_by text
);
create table public.backoffice_user_details (
  id uuid default gen_random_uuid() not null,
  backoffice_user_id uuid,
  target_email text not null,
  action text not null,
  actor_email text not null,
  old_values jsonb,
  new_values jsonb not null,
  created_at timestamp with time zone default now() not null
);
create table public.backoffice_users (
  id uuid default gen_random_uuid() not null,
  name text,
  email text not null,
  sbx_login text,
  role backofficerole default 'viewer'::backofficerole not null,
  is_active boolean default true,
  allowed_partners jsonb default '[]'::jsonb,
  allowed_products jsonb default '[]'::jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  updated_by text
);
create table public.category_types (
  id integer not null,
  name text not null,
  product_id integer,
  is_active boolean default true,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.edge_rate_limit_blocks (
  bucket_key text not null,
  window_start timestamp with time zone not null,
  blocked_count integer default 1 not null,
  max_requests integer not null,
  window_seconds integer not null,
  last_blocked_at timestamp with time zone default now() not null
);
create table public.edge_rate_limits (
  bucket_key text not null,
  window_start timestamp with time zone default now() not null,
  request_count integer default 1 not null
);
create table public.financial_institutions (
  id integer not null,
  name text not null,
  logo_url text,
  is_active boolean default true,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.login_history (
  id uuid default uuid_generate_v4() not null,
  email text,
  origin_page text,
  origin_function text,
  event text,
  success boolean,
  failure_reason text,
  ip_address text,
  country text,
  state text,
  city text,
  user_agent text,
  device_type text,
  operating_system text,
  origin_details jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default now()
);
create table public.login_history_details (
  id uuid default gen_random_uuid() not null,
  login_history_id uuid not null,
  actor_email text not null,
  record_type text not null,
  record_id uuid not null,
  subject_document_hash text,
  ip_address text,
  user_agent text,
  created_at timestamp with time zone default now() not null
);
create table public.notification_alert_recipients (
  id uuid default gen_random_uuid() not null,
  name text not null,
  email text not null,
  alert_category text default 'ALL'::text not null,
  is_active boolean default true not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);
create table public.notification_outbox (
  id uuid default gen_random_uuid() not null,
  context_type text not null,
  visit_id uuid,
  visit_update_id uuid,
  simulation_id uuid,
  simulation_update_id uuid,
  channel text not null,
  template_slug text not null,
  recipient_type text not null,
  recipient text not null,
  subject text,
  rendered_content text,
  attachments jsonb,
  raw_payload jsonb,
  status text default 'pending'::text not null,
  retry_count integer default 0,
  max_retries integer default 3,
  error_message text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);
create table public.notifications (
  id uuid not null,
  context_type text not null,
  visit_id uuid,
  visit_update_id uuid,
  simulation_id uuid,
  simulation_update_id uuid,
  channel text not null,
  template_slug text not null,
  recipient_type text not null,
  recipient text not null,
  subject text,
  rendered_content text,
  attachments jsonb,
  raw_payload jsonb,
  status text default 'sent'::text not null,
  created_at timestamp with time zone not null,
  sent_at timestamp with time zone default timezone('utc'::text, now()) not null
);
create table public.orchestrator_configs (
  id bigint generated always as identity not null,
  partner_id bigint,
  config_type text not null,
  lookup_id bigint not null,
  page_url text,
  is_active boolean default true,
  home_key text,
  home_status text default 'hidden'::text not null,
  home_order integer,
  is_integrated boolean default false,
  integration_method text,
  entity_type text default 'PF+PJ'::text,
  integration_details jsonb default '{}'::jsonb,
  rules jsonb default '{"allow_custom_value": true, "installment_options": [12, 24, 36, 48, 60], "default_installments": 48, "max_down_payment_percentage": 80, "min_down_payment_percentage": 20}'::jsonb,
  consent_configs jsonb default '[]'::jsonb,
  page_configs jsonb default '{"box_bg": "bg-white/80", "box_radius": "rounded-3xl", "primary_color": "#8B5CF6"}'::jsonb,
  page_faqs jsonb default '[]'::jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  home_offer_filter text,
  offer_query_keyword text
);
create table public.partners (
  id bigint generated always as identity not null,
  name text not null,
  document text,
  business_model text,
  phone text,
  email text,
  contact_type text,
  logo_url text,
  is_active boolean default true,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default timezone('utc'::text, now())
);
create table public.product_types (
  id integer generated always as identity not null,
  name text not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.result_partner_types (
  id character varying not null,
  partner_id integer not null,
  status_id integer not null,
  description text not null,
  result_id character varying,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.result_types (
  id character varying not null,
  description text not null,
  status_id integer not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.simulation_collateral_home (
  id uuid default gen_random_uuid() not null,
  simulation_id uuid not null,
  real_estate_type text,
  estimated_value numeric,
  is_debt_free boolean,
  debt_amount numeric default 0,
  city text,
  state text,
  collateral_details jsonb default '{}'::jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.simulation_collateral_vehicle (
  id uuid default gen_random_uuid() not null,
  simulation_id uuid not null,
  license_plate text,
  licensing_state text,
  brand text,
  model text,
  manufacture_year integer,
  model_year integer,
  doors integer,
  fipe_code text,
  fipe_value numeric,
  declared_value numeric,
  is_debt_free boolean,
  debt_amount numeric default 0,
  kinship_degree text,
  collateral_details jsonb default '{}'::jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.simulation_consents (
  id uuid default gen_random_uuid() not null,
  simulation_id uuid not null,
  consent_id text,
  accepted boolean default true,
  accepted_at timestamp with time zone default now(),
  partner_id bigint,
  product_id integer,
  entity_id text,
  document text,
  name text,
  phone text,
  email text,
  birth_date date,
  gender text,
  entity_details jsonb,
  ip_address text,
  country text,
  state text,
  city text,
  user_agent text,
  device_type text,
  operating_system text,
  origin_details jsonb,
  manager_details jsonb,
  seller_details jsonb,
  event_details jsonb,
  offer_details jsonb,
  page_snapshot jsonb default '{}'::jsonb,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.simulation_consults (
  id uuid default gen_random_uuid() not null,
  simulation_id uuid not null,
  financial_institution_id integer,
  is_selected boolean default false,
  amortization_type text,
  installment_value numeric,
  last_installment_value numeric,
  requested_value numeric,
  down_payment_amount numeric,
  down_payment_percentage numeric,
  financed_amount numeric,
  installments integer,
  cet_rate numeric,
  external_operation_id text,
  status_id integer,
  simulation_details jsonb,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.simulation_offers (
  id uuid default gen_random_uuid() not null,
  simulation_id uuid not null,
  manager_name text,
  manager_details jsonb,
  seller_id text,
  legal_name text,
  economic_group text,
  trade_name text,
  seller_details jsonb,
  event_id text,
  event_description text,
  event_start_date timestamp with time zone,
  event_end_date timestamp with time zone,
  event_details jsonb,
  offer_id text,
  offer_description text,
  offer_value numeric,
  category_id integer,
  subcategory_id integer,
  subcategory text,
  offer_details jsonb,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.simulation_updates (
  id uuid default gen_random_uuid() not null,
  simulation_id uuid not null,
  operation text not null,
  stage_id integer,
  status_id integer,
  result_partner_id character varying(8),
  simulation_details jsonb,
  ip_address text,
  country text,
  state text,
  city text,
  user_agent text,
  device_type text,
  operating_system text,
  origin_details jsonb,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.simulations (
  id uuid default gen_random_uuid() not null,
  visit_id uuid not null,
  is_integrated boolean default false,
  integration_method text,
  partner_id bigint,
  product_id integer,
  entity_id text,
  entity_type text,
  document text,
  name text,
  phone text,
  email text,
  birth_date date,
  gender text,
  entity_details jsonb,
  financial_institution_id integer,
  amortization_type text,
  installment_value numeric,
  last_installment_value numeric,
  requested_value numeric,
  down_payment_amount numeric,
  down_payment_percentage numeric,
  financed_amount numeric,
  installments integer,
  cet_rate numeric,
  simulation_details jsonb,
  stage_id integer,
  status_id integer,
  result_partner_id character varying,
  external_operation_id text,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.stage_types (
  id integer not null,
  name text not null,
  description text,
  "position" integer,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.status_types (
  id integer not null,
  name text not null,
  description text,
  stage_id integer,
  "position" integer,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.visit_consents (
  id uuid default gen_random_uuid() not null,
  visit_id uuid not null,
  visit_update_id uuid,
  consent_id text,
  accepted boolean default true,
  accepted_at timestamp with time zone default now(),
  target_url text,
  entity_id text,
  document text,
  name text,
  phone text,
  email text,
  birth_date date,
  gender text,
  entity_details jsonb,
  ip_address text,
  country text,
  state text,
  city text,
  user_agent text,
  device_type text,
  operating_system text,
  origin_details jsonb,
  page_snapshot jsonb,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.visit_entities (
  id uuid default gen_random_uuid() not null,
  visit_id uuid not null,
  entity_id text,
  entity_type text,
  document text,
  name text,
  phone text,
  email text,
  birth_date date,
  gender text,
  entity_details jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.visit_offers (
  id uuid default gen_random_uuid() not null,
  visit_id uuid not null,
  visit_update_id uuid,
  manager_name text,
  manager_details jsonb,
  seller_id text,
  legal_name text,
  economic_group text,
  trade_name text,
  seller_details jsonb,
  event_id text,
  event_description text,
  event_start_date timestamp with time zone,
  event_end_date timestamp with time zone,
  event_details jsonb,
  offer_id text,
  offer_description text,
  offer_value numeric,
  category_id integer,
  subcategory_id integer,
  subcategory text,
  offer_details jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.visit_orchestrator_configs (
  visit_id uuid not null,
  visit_update_id uuid not null,
  orchestrator_config_id integer not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);
create table public.visit_updates (
  id uuid default gen_random_uuid() not null,
  visit_id uuid not null,
  partner_id integer,
  product_id integer,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  origin_url text,
  target_url text,
  action text not null,
  action_description text,
  ip_address text,
  country text,
  state text,
  city text,
  user_agent text,
  device_type text,
  operating_system text,
  origin_details jsonb,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
create table public.visits (
  id uuid default gen_random_uuid() not null,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  origin_url text,
  target_url text,
  action text not null,
  action_description text,
  ip_address text,
  country text,
  state text,
  city text,
  user_agent text,
  device_type text,
  operating_system text,
  origin_details jsonb,
  raw_payload jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
CREATE OR REPLACE FUNCTION public.audit_login_stats(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_status text DEFAULT 'all'::text, p_event text DEFAULT 'all'::text, p_search text DEFAULT NULL::text)
 RETURNS TABLE(total bigint, sucessos bigint, falhas bigint, bloqueios bigint, emails_unicos bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- [FIX F3]: antes exigia só is_current_user_backoffice() (qualquer papel,
  -- inclusive viewer), permitindo usar p_search como oráculo de existência de
  -- e-mail/IP no login_history. Alinhado ao mesmo gate de get_backoffice_audit.
  if not public.is_current_user_backoffice_admin() then
    raise exception 'not authorized';
  end if;

  return query
  select
    count(*)::bigint,
    count(*) filter (where success = true)::bigint,
    count(*) filter (where success = false)::bigint,
    count(*) filter (where event = 'blocked' or failure_reason = 'account_locked')::bigint,
    count(distinct lower(email))::bigint
  from public.login_history
  where (p_from   is null or created_at >= p_from)
    and (p_to     is null or created_at <= p_to)
    and (p_status = 'all' or (p_status = 'success' and success = true)
                          or (p_status = 'fail' and success = false))
    and (p_event  = 'all' or event = p_event)
    and (p_search is null or email ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
                          or ip_address ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%');
end;
$function$
;
CREATE OR REPLACE FUNCTION public.check_rate_limit(p_bucket_key text, p_max_requests integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_count integer;
  v_window_start timestamptz;
begin
  insert into public.edge_rate_limits (bucket_key, window_start, request_count)
  values (p_bucket_key, now(), 1)
  on conflict (bucket_key) do update set
    request_count = case
      when public.edge_rate_limits.window_start <= now() - (p_window_seconds || ' seconds')::interval
        then 1
      else public.edge_rate_limits.request_count + 1
    end,
    window_start = case
      when public.edge_rate_limits.window_start <= now() - (p_window_seconds || ' seconds')::interval
        then now()
      else public.edge_rate_limits.window_start
    end
  returning request_count, window_start into v_count, v_window_start;

  if v_count > p_max_requests then
    -- Só chega aqui quando estoura -- "somente o que estourar jogamos lá".
    insert into public.edge_rate_limit_blocks (
      bucket_key, window_start, blocked_count, max_requests, window_seconds, last_blocked_at
    )
    values (p_bucket_key, v_window_start, 1, p_max_requests, p_window_seconds, now())
    on conflict (bucket_key, window_start) do update set
      blocked_count = public.edge_rate_limit_blocks.blocked_count + 1,
      last_blocked_at = now();

    return false;
  end if;

  return true;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.check_user_role(required_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     and coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false)
     and exists (
       select 1 from public.backoffice_users
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and is_active = true
          and role::text = any(required_roles)
     );
$function$
;
CREATE OR REPLACE FUNCTION public.create_backoffice_alert(p_name text, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  begin
    insert into public.notification_alert_recipients (name, email, alert_category, is_active)
    values (p_name, p_email, 'ALL', true);
  exception when unique_violation then
    raise exception 'email_in_use';
  end;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.create_backoffice_domain(p_domain text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  begin
    insert into public.allowed_email_domains (domain, is_active) values (p_domain, true);
  exception when unique_violation then
    raise exception 'domain_in_use';
  end;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.current_backoffice_actor()
 RETURNS TABLE(role text, allowed_partners jsonb, allowed_products jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_email text := auth.jwt() ->> 'email';
begin
  if v_email is null
     or not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
    return;
  end if;
  return query
  select b.role::text, b.allowed_partners, b.allowed_products
    from public.backoffice_users b
   where lower(b.email) = lower(v_email)
     and b.is_active = true;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.delete_backoffice_alert(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RAISE EXCEPTION 'forbidden';
  END IF;

  DELETE FROM notification_alert_recipients WHERE id = p_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.document_fingerprint(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  select case when coalesce(regexp_replace(p, '\D', '', 'g'), '') = '' then null
              else md5(regexp_replace(p, '\D', '', 'g')) end
$function$
;
CREATE OR REPLACE FUNCTION public.document_sha256(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'extensions', 'pg_catalog'
AS $function$
  select case when coalesce(regexp_replace(p, '\D', '', 'g'), '') = '' then null
              else encode(sha256(convert_to(regexp_replace(p, '\D', '', 'g'), 'UTF8')), 'hex') end
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_access_summary(p_detail_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor  record;
  v_det    record;
  v_record jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role <> 'admin' then
    return jsonb_build_object('error', 'forbidden');
  end if;

  select * into v_det from login_history_details where id = p_detail_id;
  if not found then
    return null;
  end if;

  if v_det.record_type = 'simulation' then
    select jsonb_build_object(
      'created_at', s.created_at,
      'name', s.name,
      'document', public.mask_document(s.document),
      'phone', public.mask_phone(s.phone),
      'email', public.mask_email(s.email),
      'product', pt.name, 'partner', p.name, 'status', st.name,
      'financed_amount', s.financed_amount, 'installments', s.installments, 'installment_value', s.installment_value,
      'offer', (select (to_jsonb(so) - 'raw_payload') || jsonb_build_object('category_types', jsonb_build_object('name', ct.name))
                from simulation_offers so left join category_types ct on ct.id = so.category_id
                where so.simulation_id = s.id limit 1)
    ) into v_record
    from simulations s
    left join product_types pt on pt.id = s.product_id
    left join partners p on p.id = s.partner_id
    left join status_types st on st.id = s.status_id
    where s.id = v_det.record_id;
  else
    select jsonb_build_object(
      'created_at', vu.created_at,
      'action', vu.action,
      'name', ve.name,
      'document', public.mask_document(ve.document),
      'phone', public.mask_phone(ve.phone),
      'email', public.mask_email(ve.email),
      'product', pt.name, 'partner', p.name,
      'offer', (select (to_jsonb(vo) - 'raw_payload') || jsonb_build_object('category_types', jsonb_build_object('name', ct.name))
                from visit_offers vo left join category_types ct on ct.id = vo.category_id
                where vo.visit_id = vu.visit_id
                order by (vo.visit_update_id = vu.id) desc nulls last, vo.created_at desc limit 1)
    ) into v_record
    from visit_updates vu
    left join visit_entities ve on ve.visit_id = vu.visit_id
    left join product_types pt on pt.id = vu.product_id
    left join partners p on p.id = vu.partner_id
    where vu.id = v_det.record_id
    limit 1;
  end if;

  return jsonb_build_object(
    'detail_id', v_det.id,
    'record_type', v_det.record_type,
    'record_id', v_det.record_id,
    'actor_email', v_det.actor_email,
    'accessed_at', v_det.created_at,
    'ip_address', v_det.ip_address,
    'user_agent', v_det.user_agent,
    'record', v_record
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_alerts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_actor RECORD;
BEGIN
    SELECT * INTO v_actor FROM public.current_backoffice_actor();
    IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
        RETURN '[]'::jsonb;
    END IF;

    RETURN COALESCE((SELECT jsonb_agg(row_to_json(a)) FROM (SELECT * FROM notification_alert_recipients ORDER BY created_at DESC) a), '[]'::jsonb);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_audit(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_status text DEFAULT 'all'::text, p_event text DEFAULT 'all'::text, p_search text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result JSONB;
  v_actor RECORD;
BEGIN
  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);

  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN '[]'::jsonb;
  END IF;

  WITH paginated_audit AS (
    SELECT
      lh.id, lh.email, lh.event, lh.success, lh.failure_reason, lh.ip_address, lh.country, lh.state, lh.city,
      lh.user_agent, lh.device_type, lh.operating_system, lh.origin_details, lh.created_at, lh.origin_page, lh.origin_function
    FROM login_history lh
    WHERE
      (p_date_from IS NULL OR lh.created_at >= p_date_from)
      AND (p_date_to IS NULL OR lh.created_at <= p_date_to)
      AND (p_status = 'all' OR (p_status = 'success' AND lh.success = true) OR (p_status = 'fail' AND lh.success = false))
      AND (p_event = 'all' OR lh.event = p_event)
      AND (p_search IS NULL OR p_search = '' OR lh.email ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' OR lh.ip_address ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
           OR (length(regexp_replace(p_search, '\D', '', 'g')) IN (11, 14) AND EXISTS (
                 SELECT 1 FROM login_history_details lhd
                 WHERE lhd.login_history_id = lh.id
                   AND lhd.subject_document_hash = public.document_sha256(p_search))))
    ORDER BY lh.created_at DESC
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', pa.id, 'email', pa.email, 'event', pa.event, 'success', pa.success, 'failure_reason', pa.failure_reason,
      'ip_address', pa.ip_address, 'country', pa.country, 'state', pa.state, 'city', pa.city,
      'user_agent', pa.user_agent, 'device_type', pa.device_type, 'operating_system', pa.operating_system,
      'origin_details', pa.origin_details, 'created_at', pa.created_at, 'origin_page', pa.origin_page, 'origin_function', pa.origin_function,
      'details', (SELECT jsonb_agg(jsonb_build_object('id', lhd.id, 'record_type', lhd.record_type, 'record_id', lhd.record_id,
                                                      'created_at', lhd.created_at, 'ip_address', lhd.ip_address) ORDER BY lhd.created_at)
                  FROM login_history_details lhd WHERE lhd.login_history_id = pa.id)
    )
  ) INTO v_result FROM paginated_audit pa;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_consult_details(p_visit_update_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result JSONB;
  v_actor RECORD;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
   SELECT * INTO v_actor FROM public.current_backoffice_actor();
   IF v_actor.role IS NULL THEN
       RETURN jsonb_build_object('error', 'forbidden');
   END IF;

   -- [FIX]: mesmo escopo de allowed_partners/allowed_products das listas.
   v_allowed_partners := v_actor.allowed_partners;
   v_allowed_products := v_actor.allowed_products;
   IF v_actor.role IN ('admin', 'manager') THEN
     v_allowed_partners := '["*"]'::jsonb;
     v_allowed_products := '["*"]'::jsonb;
   END IF;

   SELECT jsonb_build_object(
     'id', vu.id, 'action', vu.action, 'created_at', vu.created_at, 'partner_id', vu.partner_id,
     'product_id', vu.product_id, 'raw_payload', vu.raw_payload,
     'partners', CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('name', p.name, 'logo_url', p.logo_url) ELSE NULL END,
     'product_types', CASE WHEN pt.id IS NOT NULL THEN jsonb_build_object('name', pt.name) ELSE NULL END,
     'visits', jsonb_build_array(jsonb_build_object(
         'id', v.id, 'utm_source', v.utm_source, 'utm_campaign', v.utm_campaign, 'country', v.country,
         'state', v.state, 'city', v.city, 'ip_address', v.ip_address, 'operating_system', v.operating_system,
         'device_type', v.device_type, 'origin_url', v.origin_url, 'target_url', v.target_url, 'raw_payload', v.raw_payload,
         'visit_entities', (
            SELECT jsonb_agg(jsonb_build_object('id', ve.id, 'name', ve.name, 'document', ve.document, 'phone', ve.phone, 'email', ve.email, 'birth_date', ve.birth_date, 'gender', ve.gender, 'entity_type', ve.entity_type, 'entity_details', ve.entity_details))
            FROM visit_entities ve WHERE ve.visit_id = v.id
         ),
         'visit_offers', (
            SELECT jsonb_agg(jsonb_build_object('id', vo.id, 'visit_id', vo.visit_id, 'visit_update_id', vo.visit_update_id, 'manager_name', vo.manager_name, 'seller_id', vo.seller_id, 'legal_name', vo.legal_name, 'trade_name', vo.trade_name, 'event_id', vo.event_id, 'event_description', vo.event_description, 'event_start_date', vo.event_start_date, 'event_end_date', vo.event_end_date, 'offer_id', vo.offer_id, 'offer_description', vo.offer_description, 'offer_value', vo.offer_value, 'category_id', vo.category_id, 'created_at', vo.created_at, 'subcategory', vo.subcategory, 'category_types', CASE WHEN ct.id IS NOT NULL THEN jsonb_build_object('name', ct.name) ELSE NULL END))
            FROM visit_offers vo LEFT JOIN category_types ct ON vo.category_id = ct.id WHERE vo.visit_id = v.id
         ),
         'visit_consents', (
            SELECT jsonb_agg(jsonb_build_object('id', vc.id, 'consent_id', vc.consent_id, 'accepted', vc.accepted, 'accepted_at', vc.accepted_at, 'created_at', vc.created_at, 'ip_address', vc.ip_address, 'country', vc.country, 'state', vc.state, 'city', vc.city, 'operating_system', vc.operating_system, 'device_type', vc.device_type, 'origin_details', vc.origin_details, 'page_snapshot', vc.page_snapshot, 'visit_update_id', vc.visit_update_id))
            FROM visit_consents vc WHERE vc.visit_id = v.id
         )
     ))
   ) INTO v_result
   FROM visit_updates vu
   JOIN visits v ON vu.visit_id = v.id
   LEFT JOIN partners p ON vu.partner_id = p.id
   LEFT JOIN product_types pt ON vu.product_id = pt.id
   WHERE vu.id = p_visit_update_id
     -- [FIX]: registro tem que estar dentro do escopo do usuário logado.
     AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? vu.partner_id::TEXT)
     AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? vu.product_id::TEXT);

   -- [LGPD]: registra quem abriu o detalhe (dados pessoais completos).
   IF v_result IS NOT NULL THEN
     PERFORM public.log_pii_view('consult', p_visit_update_id);
   END IF;

   RETURN v_result;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_consults(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_partner_ids integer[] DEFAULT NULL::integer[], p_product_ids integer[] DEFAULT NULL::integer[], p_search text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result JSONB;
  v_actor RECORD;
  v_effective_partners TEXT[];
  v_effective_products TEXT[];
BEGIN
  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);

  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL THEN
      RETURN '[]'::jsonb;
  END IF;

  IF v_actor.role IN ('admin', 'manager') THEN
      v_effective_partners := ARRAY['*'];
      v_effective_products := ARRAY['*'];
  ELSE
      SELECT COALESCE(ARRAY_AGG(value::TEXT), '{}'::TEXT[]) INTO v_effective_partners
      FROM jsonb_array_elements_text(v_actor.allowed_partners);

      SELECT COALESCE(ARRAY_AGG(value::TEXT), '{}'::TEXT[]) INTO v_effective_products
      FROM jsonb_array_elements_text(v_actor.allowed_products);
  END IF;

  WITH paginated_results AS (
    SELECT
      v.id AS v_id, vu.id AS vu_id, vu.action, vu.created_at, vu.partner_id, vu.product_id, vu.raw_payload,
      v.utm_source, v.state,
      p.id AS p_id, p.name AS p_name, p.logo_url AS p_logo_url,
      pt.id AS pt_id, pt.name AS pt_name
    FROM visit_updates vu
    JOIN visits v ON vu.visit_id = v.id
    LEFT JOIN partners p ON vu.partner_id = p.id
    LEFT JOIN product_types pt ON vu.product_id = pt.id
    WHERE vu.action IN ('SIMULATE', 'CONSULT', 'REDIRECT')
      AND (p_search IS NULL OR btrim(p_search) = '' OR EXISTS (
          SELECT 1 FROM visit_entities ves
          WHERE ves.visit_id = v.id
            AND (ves.name ILIKE '%' || btrim(p_search) || '%'
                 OR (regexp_replace(p_search, '\D', '', 'g') <> ''
                     AND regexp_replace(coalesce(ves.document, ''), '\D', '', 'g') LIKE '%' || regexp_replace(p_search, '\D', '', 'g') || '%'))))
      AND (p_date_from IS NULL OR vu.created_at >= p_date_from)
      AND (p_date_to IS NULL OR vu.created_at <= p_date_to)
      AND (p_partner_ids IS NULL OR vu.partner_id = ANY(p_partner_ids))
      AND (p_product_ids IS NULL OR vu.product_id = ANY(p_product_ids))
      AND (
        v_effective_partners IS NULL
        OR '{"*"}'::TEXT[] <@ v_effective_partners
        OR vu.partner_id::TEXT = ANY(v_effective_partners)
      )
      AND (
        v_effective_products IS NULL
        OR '{"*"}'::TEXT[] <@ v_effective_products
        OR vu.product_id::TEXT = ANY(v_effective_products)
      )
    ORDER BY vu.created_at DESC
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', pr.v_id, 'row_id', pr.vu_id, 'action', pr.action, 'created_at', pr.created_at,
      'partner_id', pr.partner_id, 'product_id', pr.product_id, 'raw_payload', pr.raw_payload,
      'utm_source', pr.utm_source, 'state', pr.state,
      'partners', CASE WHEN pr.p_id IS NOT NULL THEN jsonb_build_object('name', pr.p_name, 'logo_url', pr.p_logo_url) ELSE NULL END,
      'product_types', CASE WHEN pr.pt_id IS NOT NULL THEN jsonb_build_object('name', pr.pt_name) ELSE NULL END,
      'visit_entities', (SELECT jsonb_agg(jsonb_build_object('name', ve.name, 'document', public.mask_document(ve.document), 'phone', public.mask_phone(ve.phone), 'email', public.mask_email(ve.email))) FROM visit_entities ve WHERE ve.visit_id = pr.v_id),
      'visit_offers', (
         SELECT jsonb_agg(jsonb_build_object(
          'visit_update_id', vo.visit_update_id, 'offer_id', vo.offer_id, 'offer_description', vo.offer_description,
          'offer_value', vo.offer_value, 'event_id', vo.event_id, 'event_description', vo.event_description,
          'event_start_date', vo.event_start_date, 'event_end_date', vo.event_end_date, 'created_at', vo.created_at,
          'category_types', jsonb_build_object('name', ct.name)
         ))
         FROM visit_offers vo LEFT JOIN category_types ct ON vo.category_id = ct.id
         WHERE vo.visit_id = pr.v_id
      ),
      -- [FIX F8]: calcula "houve contato?" aqui dentro, já escopado pela mesma
      -- CTE (pr.v_id só existe se a visita já passou pelo filtro de
      -- allowed_partners/allowed_products acima). Elimina a necessidade do
      -- frontend fazer supabase.from("visit_updates") direto depois.
      'has_contact', EXISTS (
        SELECT 1 FROM visit_updates vuc
        WHERE vuc.visit_id = pr.v_id AND UPPER(vuc.action) LIKE '%CONTACT%'
      )
    )
  ) INTO v_result
  FROM paginated_results pr;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_domains()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ 
DECLARE
    v_actor RECORD;
BEGIN 
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE(
    (SELECT jsonb_agg(row_to_json(d)) 
     FROM (SELECT id, domain, is_active, created_at, updated_at FROM allowed_email_domains ORDER BY created_at DESC) d), 
    '[]'::jsonb
  ); 
END; 
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_orchestrator_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ 
DECLARE 
  v_result JSONB; 
  v_actor RECORD;
BEGIN 
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT jsonb_build_object(
    'configs', (SELECT COALESCE(jsonb_agg(row_to_json(oc)), '[]'::jsonb) FROM (SELECT * FROM orchestrator_configs ORDER BY id ASC) oc),
    'products', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name)), '[]'::jsonb) FROM product_types pt),
    'categories', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', ct.id, 'name', ct.name)), '[]'::jsonb) FROM category_types ct),
    'partners', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'logo_url', p.logo_url)), '[]'::jsonb) FROM partners p)
  ) INTO v_result; 
  
  RETURN v_result; 
END; 
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_session()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_caller_email text := auth.jwt() ->> 'email';
  v_user_record record;
begin
  if v_caller_email is null then
    return jsonb_build_object('error', 'token_ausente_ou_invalido');
  end if;
  if not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
    return jsonb_build_object('error', 'login_google_obrigatorio');
  end if;
  select * into v_user_record from public.backoffice_users where lower(email) = lower(v_caller_email);
  if not found then
    return jsonb_build_object('error', 'user_does_not_exist');
  elsif v_user_record.is_active = false then
    return jsonb_build_object('error', 'user_inactive');
  end if;
  return jsonb_build_object(
    'email', v_user_record.email,
    'name', v_user_record.name,
    'role', v_user_record.role,
    'is_active', v_user_record.is_active,
    'allowed_partners', v_user_record.allowed_partners,
    'allowed_products', v_user_record.allowed_products
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_simulation_details(p_simulation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_result jsonb;
  v_actor record;
  v_allowed_partners jsonb;
  v_allowed_products jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    return jsonb_build_object('error', 'forbidden');
  end if;

  -- mesmo escopo de allowed_partners/allowed_products das listas
  v_allowed_partners := v_actor.allowed_partners;
  v_allowed_products := v_actor.allowed_products;
  if v_actor.role in ('admin', 'manager') then
    v_allowed_partners := '["*"]'::jsonb;
    v_allowed_products := '["*"]'::jsonb;
  end if;

  select jsonb_build_object(
    'id', s.id, 'created_at', s.created_at, 'updated_at', s.updated_at, 'name', s.name, 'document', s.document, 'phone', s.phone, 'email', s.email,
    'amortization_type', s.amortization_type, 'installment_value', s.installment_value, 'last_installment_value', s.last_installment_value,
    'requested_value', s.requested_value, 'down_payment_amount', s.down_payment_amount, 'down_payment_percentage', s.down_payment_percentage,
    'financed_amount', s.financed_amount, 'installments', s.installments, 'cet_rate', s.cet_rate,
    'raw_payload', s.raw_payload, 'entity_details', s.entity_details, 'birth_date', s.birth_date, 'gender', s.gender, 'entity_type', s.entity_type,
    'simulation_details', s.simulation_details, 'product_id', s.product_id, 'partner_id', s.partner_id, 'stage_id', s.stage_id, 'status_id', s.status_id,
    'partners', case when p.id is not null then jsonb_build_object('id', p.id, 'name', p.name, 'logo_url', p.logo_url) else null end,
    'product_types', case when pt.id is not null then jsonb_build_object('id', pt.id, 'name', pt.name) else null end,
    'stage_types', case when st.id is not null then jsonb_build_object('id', st.id, 'name', st.name, 'description', st.description) else null end,
    'status_types', case when stt.id is not null then jsonb_build_object('id', stt.id, 'name', stt.name, 'description', stt.description) else null end,
    'financial_institutions', case when fi.id is not null then jsonb_build_object('id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url) else null end,
    'result_partner_types', case when rpt.id is not null then jsonb_build_object('id', rpt.id, 'description', rpt.description) else null end,
    'visits', case when v.id is not null then jsonb_build_object('id', v.id, 'created_at', v.created_at, 'utm_source', v.utm_source, 'utm_campaign', v.utm_campaign, 'country', v.country, 'state', v.state, 'city', v.city, 'ip_address', v.ip_address, 'operating_system', v.operating_system, 'device_type', v.device_type, 'origin_url', v.origin_url, 'target_url', v.target_url) else null end,
    'simulation_offers', (select jsonb_agg(jsonb_build_object('id', so.id, 'simulation_id', so.simulation_id, 'manager_name', so.manager_name, 'seller_id', so.seller_id, 'legal_name', so.legal_name, 'trade_name', so.trade_name, 'event_id', so.event_id, 'event_description', so.event_description, 'event_end_date', so.event_end_date, 'event_start_date', so.event_start_date, 'offer_id', so.offer_id, 'offer_description', so.offer_description, 'offer_value', so.offer_value, 'category_id', so.category_id, 'subcategory_id', so.subcategory_id, 'subcategory', so.subcategory, 'offer_details', so.offer_details, 'event_details', so.event_details, 'manager_details', so.manager_details, 'category_types', case when ct.id is not null then jsonb_build_object('id', ct.id, 'name', ct.name) else null end)) from simulation_offers so left join category_types ct on so.category_id = ct.id where so.simulation_id = s.id),
    'simulation_consents', (select jsonb_agg(jsonb_build_object('id', sc.id, 'consent_id', sc.consent_id, 'accepted', sc.accepted, 'accepted_at', sc.accepted_at, 'created_at', sc.created_at, 'ip_address', sc.ip_address, 'country', sc.country, 'state', sc.state, 'city', sc.city, 'operating_system', sc.operating_system, 'device_type', sc.device_type, 'origin_details', sc.origin_details, 'page_snapshot', sc.page_snapshot)) from simulation_consents sc where sc.simulation_id = s.id),
    'simulation_updates', (select jsonb_agg(jsonb_build_object('id', su.id, 'operation', su.operation, 'created_at', su.created_at, 'ip_address', su.ip_address, 'country', su.country, 'state', su.state, 'city', su.city, 'user_agent', su.user_agent, 'device_type', su.device_type, 'operating_system', su.operating_system, 'origin_details', su.origin_details)) from simulation_updates su where su.simulation_id = s.id),
    'simulation_consults', (select jsonb_agg(jsonb_build_object(
        'id', c.id, 'created_at', c.created_at, 'status_id', c.status_id, 'is_selected', c.is_selected,
        'financial_institution_id', c.financial_institution_id,
        'financial_institutions', case when cfi.id is not null then jsonb_build_object('id', cfi.id, 'name', cfi.name, 'logo_url', cfi.logo_url) else null end,
        'amortization_type', c.amortization_type, 'installment_value', c.installment_value, 'last_installment_value', c.last_installment_value,
        'requested_value', c.requested_value, 'down_payment_amount', c.down_payment_amount, 'financed_amount', c.financed_amount,
        'installments', c.installments, 'cet_rate', c.cet_rate, 'external_operation_id', c.external_operation_id,
        'simulation_details', c.simulation_details
      ) order by c.is_selected desc nulls last, c.installment_value nulls last)
      from simulation_consults c
      left join financial_institutions cfi on cfi.id::text = c.financial_institution_id::text
      where c.simulation_id = s.id),
    'collateral_home', (select to_jsonb(h) - 'simulation_id' from simulation_collateral_home h where h.simulation_id = s.id limit 1),
    'collateral_vehicle', (select to_jsonb(cv) - 'simulation_id' from simulation_collateral_vehicle cv where cv.simulation_id = s.id limit 1)
  ) into v_result
  from simulations s
  left join partners p on s.partner_id = p.id
  left join product_types pt on s.product_id = pt.id
  left join stage_types st on s.stage_id = st.id
  left join status_types stt on s.status_id = stt.id
  left join financial_institutions fi on s.financial_institution_id = fi.id
  left join result_partner_types rpt on s.result_partner_id = rpt.id
  left join visits v on s.visit_id = v.id
  where s.id = p_simulation_id
    and (v_allowed_partners is null or v_allowed_partners ? '*' or v_allowed_partners ? s.partner_id::text)
    and (v_allowed_products is null or v_allowed_products ? '*' or v_allowed_products ? s.product_id::text);

  -- LGPD: registra quem abriu o detalhe (dados pessoais completos)
  if v_result is not null then
    perform public.log_pii_view('simulation', p_simulation_id);
  end if;

  return v_result;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_simulations(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_search text DEFAULT NULL::text, p_partner_ids integer[] DEFAULT NULL::integer[], p_product_ids integer[] DEFAULT NULL::integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_result jsonb;
  v_caller_email text := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role text;
  v_allowed_partners jsonb;
  v_allowed_products jsonb;
begin
  -- [FIX F6]: sem isso, uma chamada direta ao RPC podia pedir qualquer
  -- volume de PII (name/document/phone/email) numa única página.
  p_limit := least(greatest(coalesce(p_limit, 50), 1), 200);

  select role, allowed_partners, allowed_products
  into v_role, v_allowed_partners, v_allowed_products
  from backoffice_users
  where lower(email) = lower(v_caller_email) and is_active = true;

  if v_role is null then return '[]'::jsonb; end if;

  if v_role in ('admin', 'manager') then
    v_allowed_partners := '["*"]'::jsonb;
    v_allowed_products := '["*"]'::jsonb;
  end if;

  with paginated_simulations as (
    select s.id, s.created_at, s.updated_at, s.name, s.document, s.phone, s.email, s.financed_amount, s.installment_value, s.installments, s.down_payment_percentage, s.partner_id, s.product_id, s.status_id, s.stage_id, s.financial_institution_id, p.id as p_id, p.name as p_name, p.logo_url as p_logo_url, pt.id as pt_id, pt.name as pt_name, st.id as st_id, st.name as st_name, stt.id as stt_id, stt.name as stt_name, fi.id as fi_id, fi.name as fi_name, fi.logo_url as fi_logo_url
    from simulations s
    left join partners p on s.partner_id = p.id
    left join product_types pt on s.product_id = pt.id
    left join stage_types st on s.stage_id = st.id
    left join status_types stt on s.status_id = stt.id
    left join financial_institutions fi on s.financial_institution_id = fi.id
    where (p_search is null or p_search = '' or s.name ilike '%' || p_search || '%' or regexp_replace(s.document, '\D', '', 'g') like '%' || regexp_replace(p_search, '\D', '', 'g') || '%')
      and (p_partner_ids is null or s.partner_id = any(p_partner_ids))
      and (p_product_ids is null or s.product_id = any(p_product_ids))
      and (v_allowed_partners is null or v_allowed_partners ? '*' or v_allowed_partners ? s.partner_id::text)
      and (v_allowed_products is null or v_allowed_products ? '*' or v_allowed_products ? s.product_id::text)
    order by s.created_at desc
    limit p_limit offset p_offset
  )
  select jsonb_agg(jsonb_build_object(
    'id', ps.id, 'created_at', ps.created_at, 'updated_at', ps.updated_at, 'name', ps.name, 'document', public.mask_document(ps.document), 'phone', public.mask_phone(ps.phone), 'email', public.mask_email(ps.email), 'financed_amount', ps.financed_amount, 'installment_value', ps.installment_value, 'installments', ps.installments, 'down_payment_percentage', ps.down_payment_percentage, 'partner_id', ps.partner_id, 'product_id', ps.product_id, 'status_id', ps.status_id, 'stage_id', ps.stage_id,
    'partners', case when ps.p_id is not null then jsonb_build_object('id', ps.p_id, 'name', ps.p_name, 'logo_url', ps.p_logo_url) else null end,
    'product_types', case when ps.pt_id is not null then jsonb_build_object('id', ps.pt_id, 'name', ps.pt_name) else null end,
    'stage_types', case when ps.st_id is not null then jsonb_build_object('id', ps.st_id, 'name', ps.st_name) else null end,
    'status_types', case when ps.stt_id is not null then jsonb_build_object('id', ps.stt_id, 'name', ps.stt_name) else null end,
    'financial_institutions', case when ps.fi_id is not null then jsonb_build_object('id', ps.fi_id, 'name', ps.fi_name, 'logo_url', ps.fi_logo_url) else null end,
    'simulation_offers', (select jsonb_agg(jsonb_build_object('offer_description', so.offer_description, 'offer_value', so.offer_value, 'event_id', so.event_id, 'event_description', so.event_description, 'event_end_date', so.event_end_date)) from simulation_offers so where so.simulation_id = ps.id)
  )) into v_result from paginated_simulations ps;

  return coalesce(v_result, '[]'::jsonb);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_user_history(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role <> 'admin' then
    return jsonb_build_object('error', 'forbidden');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'action', d.action, 'actor_email', d.actor_email,
             'old_values', d.old_values, 'new_values', d.new_values, 'created_at', d.created_at) order by d.created_at desc)
    from backoffice_user_details d where d.backoffice_user_id = p_user_id), '[]'::jsonb);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.get_backoffice_users_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE 
  v_result JSONB;
  v_actor RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT jsonb_build_object(
    'users', (
      SELECT COALESCE(jsonb_agg(row_to_json(bu)), '[]'::jsonb)
      FROM (SELECT * FROM backoffice_users ORDER BY created_at DESC) bu
    ),
    'domains', (
      SELECT COALESCE(jsonb_agg(d.domain), '[]'::jsonb)
      FROM allowed_email_domains d WHERE d.is_active = true
    ),
    'partners', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)), '[]'::jsonb)
      FROM partners p
    ),
    'products', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name)), '[]'::jsonb)
      FROM product_types pt
    )
  ) INTO v_result;

  RETURN v_result;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_dashboard_contact_count(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE 
  v_count INT;
  v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role TEXT;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
  SELECT role, allowed_partners, allowed_products INTO v_role, v_allowed_partners, v_allowed_products FROM backoffice_users WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;
  IF v_role IS NULL THEN RETURN 0; END IF;
  IF v_role IN ('admin', 'manager') THEN v_allowed_partners := '["*"]'::jsonb; v_allowed_products := '["*"]'::jsonb; END IF;

  SELECT COUNT(DISTINCT v.id) INTO v_count FROM visits v JOIN visit_updates vu ON v.id = vu.visit_id
  WHERE vu.action = 'CONTACT' AND v.created_at >= p_start AND v.created_at <= p_end
    AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? vu.partner_id::TEXT)
    AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? vu.product_id::TEXT);
  RETURN COALESCE(v_count, 0);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_dashboard_simulations_raw(p_start timestamp with time zone, p_end timestamp with time zone, p_partner_ids integer[] DEFAULT NULL::integer[], p_product_ids integer[] DEFAULT NULL::integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE 
  v_result JSONB;
  v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role TEXT;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
  SELECT role, allowed_partners, allowed_products INTO v_role, v_allowed_partners, v_allowed_products FROM backoffice_users WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;
  IF v_role IS NULL THEN RETURN '[]'::jsonb; END IF;
  IF v_role IN ('admin', 'manager') THEN v_allowed_partners := '["*"]'::jsonb; v_allowed_products := '["*"]'::jsonb; END IF;

  SELECT jsonb_agg(jsonb_build_object(
      'id', s.id, 'financed_amount', s.financed_amount, 'document', public.document_fingerprint(s.document), 'created_at', s.created_at,
      'partner_id', s.partner_id, 'product_id', s.product_id,
      'status_types', CASE WHEN stt.id IS NOT NULL THEN jsonb_build_object('name', stt.name) ELSE NULL END,
      'partners', CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('name', p.name) ELSE NULL END,
      'product_types', CASE WHEN pt.id IS NOT NULL THEN jsonb_build_object('name', pt.name) ELSE NULL END
  )) INTO v_result FROM simulations s
  LEFT JOIN status_types stt ON s.status_id = stt.id LEFT JOIN partners p ON s.partner_id = p.id LEFT JOIN product_types pt ON s.product_id = pt.id
  WHERE s.created_at >= p_start AND s.created_at <= p_end
    AND (p_partner_ids IS NULL OR s.partner_id = ANY(p_partner_ids)) AND (p_product_ids IS NULL OR s.product_id = ANY(p_product_ids))
    AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? s.partner_id::TEXT)
    AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? s.product_id::TEXT)
  LIMIT 5000;
  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_dashboard_visits_raw(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result JSONB;
  v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role TEXT;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
  SELECT role, allowed_partners, allowed_products INTO v_role, v_allowed_partners, v_allowed_products
  FROM backoffice_users WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;
  IF v_role IS NULL THEN RETURN '[]'::jsonb; END IF;
  IF v_role IN ('admin', 'manager') THEN v_allowed_partners := '["*"]'::jsonb; v_allowed_products := '["*"]'::jsonb; END IF;

  SELECT jsonb_agg(jsonb_build_object(
      'id', v.id, 'action', v.action, 'utm_source', v.utm_source, 'created_at', v.created_at, 'ip_address', v.ip_address,
      'visit_entities', (SELECT jsonb_agg(jsonb_build_object('document', public.document_fingerprint(ve.document))) FROM visit_entities ve WHERE ve.visit_id = v.id),
      -- [FIX F2]: mesmo filtro de escopo aplicado aqui dentro, não só no EXISTS do WHERE externo.
      'visit_updates', (
        SELECT jsonb_agg(jsonb_build_object('id', vu.id, 'partner_id', vu.partner_id, 'product_id', vu.product_id, 'action', vu.action))
        FROM visit_updates vu
        WHERE vu.visit_id = v.id
          AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? vu.partner_id::TEXT)
          AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? vu.product_id::TEXT)
      )
  )) INTO v_result FROM visits v
  WHERE v.created_at >= p_start AND v.created_at <= p_end
  AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR EXISTS (SELECT 1 FROM visit_updates vu2 WHERE vu2.visit_id = v.id AND v_allowed_partners ? vu2.partner_id::TEXT))
  AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR EXISTS (SELECT 1 FROM visit_updates vu3 WHERE vu3.visit_id = v.id AND v_allowed_products ? vu3.product_id::TEXT))
  LIMIT 10000;
  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.handle_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.has_backoffice_access(p_login text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.backoffice_users
    where p_login is not null
      and length(btrim(p_login)) between 2 and 100
      and lower(sbx_login) = lower(btrim(p_login))
      and is_active = true
  );
$function$
;
CREATE OR REPLACE FUNCTION public.is_current_user_backoffice()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     and coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false)
     and exists (
       select 1 from public.backoffice_users
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and is_active = true
     );
$function$
;
CREATE OR REPLACE FUNCTION public.is_current_user_backoffice_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     and coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false)
     and exists (
       select 1 from public.backoffice_users bu
        where lower(bu.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and bu.is_active = true
          and bu.role = 'admin'
     );
$function$
;
CREATE OR REPLACE FUNCTION public.log_access_event(p_event text, p_success boolean DEFAULT true, p_origin_page text DEFAULT NULL::text, p_origin_function text DEFAULT NULL::text, p_failure_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_email text := auth.email();
  v_headers jsonb := current_setting('request.headers', true)::jsonb;
  -- IP: mesma regra das Edge Functions (SBXW-17). cf-connecting-ip é definido pela Cloudflare
  -- (não forjável); os demais cabeçalhos podem ser enviados pelo cliente e só valem como reserva.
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
  -- Zero-Trust Identity: sem e-mail verificado via JWT, não grava nada.
  if v_email is null then
    return;
  end if;

  -- Filtro Ofensivo contra Log Flooding: evento fora da allowlist é
  -- descartado silenciosamente (mesmo comportamento neutro de sempre).
  if p_event not in ('page_view','ui_error','blocked','login','refresh','logout','failed_attempt') then
    return;
  end if;

  -- Rate limit: 20 eventos / 60s por e-mail.
  select count(*) into v_recent_count
  from public.login_history
  where email = v_email and created_at >= now() - interval '60 seconds';

  if v_recent_count >= 20 then
    return;
  end if;

  -- Staff-check: eventos que representam uma SESSÃO válida de backoffice
  -- (login/logout/refresh com success != false) exigem e-mail cadastrado e
  -- ativo em backoffice_users. "blocked"/"failed_attempt"/"page_view"/
  -- "ui_error" continuam liberados para qualquer JWT autenticado.
  if p_event in ('login','logout','refresh') and v_effective_success is distinct from false then
    select exists(
      select 1 from public.backoffice_users
      where email = lower(v_email) and is_active = true
    ) into v_is_staff;

    if not v_is_staff then
      return;
    end if;
  end if;

  -- Sanitização Anti-XSS (fallback de rotas invasivas).
  v_safe_page := case when p_origin_page in (
    '/backoffice','/backoffice/login','/backoffice/simulations','/backoffice/consults',
    '/backoffice/users','/backoffice/audit','/backoffice/reports','/backoffice/configs',
    '/backoffice/domains','/backoffice/alerts','/backoffice/routes',
    '/backoffice/sandbox','/backoffice/sandbox/help'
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
$function$
;
CREATE OR REPLACE FUNCTION public.log_backoffice_user_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor text := coalesce(nullif(new.updated_by, ''), auth.email(), 'sistema');
  v_new   jsonb := jsonb_build_object('role', new.role, 'is_active', new.is_active, 'sbx_login', new.sbx_login,
                                      'allowed_partners', new.allowed_partners, 'allowed_products', new.allowed_products);
  v_old   jsonb;
begin
  if tg_op = 'INSERT' then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'CREATE', v_actor, null, v_new);
    return new;
  end if;
  v_old := jsonb_build_object('role', old.role, 'is_active', old.is_active, 'sbx_login', old.sbx_login,
                              'allowed_partners', old.allowed_partners, 'allowed_products', old.allowed_products);
  if new.is_active is distinct from old.is_active then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, case when new.is_active then 'ACTIVATE' else 'DEACTIVATE' end, v_actor, v_old, v_new);
  end if;
  if new.role is distinct from old.role then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'ROLE_CHANGE', v_actor, v_old, v_new);
  end if;
  if new.allowed_partners is distinct from old.allowed_partners or new.allowed_products is distinct from old.allowed_products then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'PERMISSIONS_CHANGE', v_actor, v_old, v_new);
  end if;
  if new.sbx_login is distinct from old.sbx_login then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'SBX_LOGIN_CHANGE', v_actor, v_old, v_new);
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.log_pii_view(p_record_type text, p_record_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_email   text := lower(auth.email());
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip      text;
  v_ua      text;
  v_doc     text;
  v_lh_id   uuid;
begin
  if v_email is null or p_record_id is null or p_record_type not in ('simulation', 'consult') then
    return;
  end if;

  v_ip := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', ''),
    '0.0.0.0');
  v_ua := coalesce(v_headers->>'user-agent', '');

  if p_record_type = 'simulation' then
    select s.document into v_doc from simulations s where s.id = p_record_id;
  else
    select ve.document into v_doc
    from visit_updates vu join visit_entities ve on ve.visit_id = vu.visit_id
    where vu.id = p_record_id
    limit 1;
  end if;

  select lh.id into v_lh_id from login_history lh
  where lower(lh.email) = v_email
    and lh.event = 'page_view'
  order by lh.created_at desc
  limit 1;

  if v_lh_id is null then
    insert into login_history (email, origin_page, origin_function, event, success, ip_address, country, state, city, device_type, operating_system, user_agent)
    values (
      v_email,
      case when p_record_type = 'simulation' then '/backoffice/simulations' else '/backoffice/consults' end,
      case when p_record_type = 'simulation' then 'get_backoffice_simulation_details' else 'get_backoffice_consult_details' end,
      'pii_view', true, v_ip, coalesce(nullif(v_headers->>'cf-ipcountry', ''), 'N/A'), 'N/A', 'N/A',
      case when v_ua ilike '%Mobi%' then 'Mobile' else 'Desktop' end,
      case when v_ua ilike '%Windows%' then 'Windows' when v_ua ilike '%Mac%' then 'MacOS'
           when v_ua ilike '%Android%' then 'Android' when v_ua ilike '%iPhone%' then 'iOS' else 'Linux/Other' end,
      v_ua)
    returning id into v_lh_id;
  end if;

  -- Uma linha por registro em cada entrada no menu: já registrado neste grupo = não grava de novo.
  if exists (
    select 1 from login_history_details d
    where d.login_history_id = v_lh_id and d.record_type = p_record_type and d.record_id = p_record_id
  ) then
    return;
  end if;

  insert into login_history_details (login_history_id, actor_email, record_type, record_id, subject_document_hash, ip_address, user_agent)
  values (v_lh_id, v_email, p_record_type, p_record_id, public.document_sha256(v_doc), v_ip, v_ua);
exception when others then
  raise warning '[log_pii_view] falha ao registrar acesso: %', sqlerrm;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.log_simulation_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    -- Lógica interna de trigger de auditoria de simulação
    return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.mask_document(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  select case
    when p is null or p = '' then p
    when length(regexp_replace(p, '\D', '', 'g')) = 11
      then left(regexp_replace(p, '\D', '', 'g'), 3) || '.***.***-' || right(regexp_replace(p, '\D', '', 'g'), 2)
    when length(regexp_replace(p, '\D', '', 'g')) = 14
      then left(regexp_replace(p, '\D', '', 'g'), 2) || '.***.***/****-' || right(regexp_replace(p, '\D', '', 'g'), 2)
    else '***' end
$function$
;
CREATE OR REPLACE FUNCTION public.mask_email(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  select case
    when p is null or p = '' or position('@' in p) = 0 then p
    else left(split_part(p, '@', 1), 2) || '***@' || split_part(p, '@', 2) end
$function$
;
CREATE OR REPLACE FUNCTION public.mask_phone(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  select case
    when p is null or p = '' then p
    when length(regexp_replace(p, '\D', '', 'g')) >= 4 then '(**) *****-' || right(regexp_replace(p, '\D', '', 'g'), 4)
    else '***' end
$function$
;
CREATE OR REPLACE FUNCTION public.register_access_log(_email text, _event text, _success boolean, _failure_reason text, _origin_details jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    insert into public.login_history (email, event, success, failure_reason, origin_details)
    values (_email, _event, _success, _failure_reason, _origin_details);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.save_backoffice_orchestrator_config(p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      offer_query_keyword = case when p_payload ? 'offer_query_keyword'
                                 then nullif(trim(p_payload->>'offer_query_keyword'), '')
                                 else offer_query_keyword end,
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
      home_key, home_status, home_order, home_offer_filter, offer_query_keyword, is_integrated,
      integration_details, rules, page_configs, consent_configs, page_faqs
    ) values (
      (p_payload->>'lookup_id')::bigint, p_payload->>'config_type', p_payload->>'entity_type', p_payload->>'page_url',
      p_payload->>'integration_method', (p_payload->>'partner_id')::bigint, coalesce((p_payload->>'is_active')::boolean, true),
      nullif(trim(p_payload->>'home_key'), ''), coalesce(nullif(p_payload->>'home_status', ''), 'hidden'),
      nullif(p_payload->>'home_order', '')::int, nullif(trim(p_payload->>'home_offer_filter'), ''),
      nullif(trim(p_payload->>'offer_query_keyword'), ''),
      coalesce((p_payload->>'is_integrated')::boolean, true), p_payload->'integration_details', p_payload->'rules',
      p_payload->'page_configs', p_payload->'consent_configs', p_payload->'page_faqs'
    );
  end if;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.simulation_stats(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_partner_ids bigint[] DEFAULT NULL::bigint[], p_product_ids integer[] DEFAULT NULL::integer[], p_search text DEFAULT NULL::text, p_status text[] DEFAULT NULL::text[])
 RETURNS TABLE(total bigint, com_condicoes bigint, leads_enviados bigint, pre_aprovadas bigint, volume numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user  public.backoffice_users;
  v_parts text[];
  v_prods text[];
begin
  select * into v_user
  from public.backoffice_users
  where lower(email) = lower(coalesce(case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end,''))
    and is_active = true;

  if v_user.id is null then
    raise exception 'not authorized';
  end if;

  if v_user.role = 'viewer' then
    v_parts := array(select jsonb_array_elements_text(coalesce(v_user.allowed_partners, '[]'::jsonb)));
    v_prods := array(select jsonb_array_elements_text(coalesce(v_user.allowed_products, '[]'::jsonb)));
  end if;

  return query
  select
    count(*)::bigint,
    count(*) filter (where s.status_id = 9)::bigint,
    count(*) filter (where s.status_id = 11)::bigint,
    count(*) filter (where s.status_id = 12)::bigint,
    coalesce(sum(s.financed_amount) filter (where s.status_id in (11, 12)), 0)::numeric
  from public.simulations s
  left join public.status_types st on st.id = s.status_id
  where (p_from is null or s.created_at >= p_from)
    and (p_to   is null or s.created_at <= p_to)
    and (v_parts is null or '*' = any(v_parts) or s.partner_id::text = any(v_parts))
    and (v_prods is null or '*' = any(v_prods) or s.product_id::text = any(v_prods))
    and (p_partner_ids is null or s.partner_id = any(p_partner_ids))
    and (p_product_ids is null or s.product_id = any(p_product_ids))
    and (p_status is null or st.name = any(p_status))
    and (p_search is null
         or s.name ilike '%'||p_search||'%'
         or regexp_replace(coalesce(s.document,''), '\D', '', 'g') like '%'||regexp_replace(p_search, '\D', '', 'g')||'%');
end;
$function$
;
CREATE OR REPLACE FUNCTION public.toggle_backoffice_alert(p_id uuid, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE notification_alert_recipients SET is_active = p_active WHERE id = p_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.toggle_backoffice_domain(p_id uuid, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ 
DECLARE
  v_actor RECORD;
BEGIN 
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE allowed_email_domains SET is_active = p_active, updated_at = NOW() WHERE id = p_id; 
END; 
$function$
;
CREATE OR REPLACE FUNCTION public.visit_stats(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_partner_ids bigint[] DEFAULT NULL::bigint[], p_product_ids integer[] DEFAULT NULL::integer[], p_search text DEFAULT NULL::text, p_status text[] DEFAULT NULL::text[])
 RETURNS TABLE(total bigint, consultas bigint, sites_parceiros bigint, simulacoes bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user  public.backoffice_users;
  v_parts text[];
  v_prods text[];
begin
  select * into v_user
  from public.backoffice_users
  where lower(email) = lower(coalesce(case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end,''))
    and is_active = true;

  if v_user.id is null then
    raise exception 'not authorized';
  end if;

  if v_user.role = 'viewer' then
    v_parts := array(select jsonb_array_elements_text(coalesce(v_user.allowed_partners, '[]'::jsonb)));
    v_prods := array(select jsonb_array_elements_text(coalesce(v_user.allowed_products, '[]'::jsonb)));
  end if;

  return query
  select
    count(*)::bigint,
    count(*) filter (where upper(v.action) like '%CONSULT%')::bigint,
    count(*) filter (where upper(v.action) like '%REDIRECT%')::bigint,
    count(*) filter (where upper(v.action) like '%SIMUL%')::bigint
  from public.visits v
  where (p_from is null or v.created_at >= p_from)
    and (p_to   is null or v.created_at <= p_to)
    -- [FIX F4]: visits não tem partner_id/product_id — esses campos vivem em
    -- visit_updates. Antes: v.partner_id/v.product_id (coluna inexistente,
    -- quebrava a função). Agora: EXISTS em visit_updates, mesmo padrão de
    -- get_dashboard_visits_raw.
    and (v_parts is null or '*' = any(v_parts) or exists (
          select 1 from public.visit_updates vu where vu.visit_id = v.id and vu.partner_id::text = any(v_parts)))
    and (v_prods is null or '*' = any(v_prods) or exists (
          select 1 from public.visit_updates vu where vu.visit_id = v.id and vu.product_id::text = any(v_prods)))
    and (p_partner_ids is null or exists (
          select 1 from public.visit_updates vu where vu.visit_id = v.id and vu.partner_id = any(p_partner_ids)))
    and (p_product_ids is null or exists (
          select 1 from public.visit_updates vu where vu.visit_id = v.id and vu.product_id = any(p_product_ids)))
    and (
      p_status is null
      or ('Qualificadas' = any(p_status) and upper(coalesce(v.action,'VISIT')) not like '%VISIT%')
      or (('SIMULAÇÃO' = any(p_status)) and upper(v.action) like '%SIMUL%')
      or (('CONSULTA'  = any(p_status)) and upper(v.action) like '%CONSULT%')
      or (('PARCEIRO'  = any(p_status)) and upper(v.action) like '%REDIRECT%')
      or (('VISITA'    = any(p_status)) and upper(coalesce(v.action,'VISIT')) like '%VISIT%')
    )
    and (
      p_search is null
      or exists (
        select 1
        from public.visit_entities e
        where e.visit_id = v.id
          and (
            e.name ilike '%'||p_search||'%'
            or regexp_replace(coalesce(e.document,''), '\D', '', 'g')
               like '%'||regexp_replace(p_search, '\D', '', 'g')||'%'
          )
      )
    );
end;
$function$
;
alter table public.allowed_email_domains add constraint allowed_email_domains_pkey PRIMARY KEY (id);
alter table public.backoffice_access_requests add constraint backoffice_access_requests_pkey PRIMARY KEY (id);
alter table public.backoffice_access_requests add constraint backoffice_access_requests_reason_check CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)));
alter table public.backoffice_access_requests add constraint backoffice_access_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
alter table public.backoffice_user_details add constraint backoffice_user_details_action_check CHECK ((action = ANY (ARRAY['CREATE'::text, 'ACTIVATE'::text, 'DEACTIVATE'::text, 'ROLE_CHANGE'::text, 'PERMISSIONS_CHANGE'::text, 'SBX_LOGIN_CHANGE'::text])));
alter table public.backoffice_user_details add constraint backoffice_user_details_pkey PRIMARY KEY (id);
alter table public.backoffice_users add constraint backoffice_users_email_key UNIQUE (email);
alter table public.backoffice_users add constraint backoffice_users_pkey PRIMARY KEY (id);
alter table public.category_types add constraint category_types_pkey PRIMARY KEY (id);
alter table public.edge_rate_limit_blocks add constraint edge_rate_limit_blocks_pkey PRIMARY KEY (bucket_key, window_start);
alter table public.edge_rate_limits add constraint edge_rate_limits_pkey PRIMARY KEY (bucket_key);
alter table public.financial_institutions add constraint financial_institutions_pkey PRIMARY KEY (id);
alter table public.login_history_details add constraint login_history_details_pkey PRIMARY KEY (id);
alter table public.login_history_details add constraint login_history_details_record_type_check CHECK ((record_type = ANY (ARRAY['simulation'::text, 'consult'::text])));
alter table public.login_history add constraint login_history_pkey PRIMARY KEY (id);
alter table public.notification_alert_recipients add constraint notification_alert_recipients_email_key UNIQUE (email);
alter table public.notification_alert_recipients add constraint notification_alert_recipients_pkey PRIMARY KEY (id);
alter table public.notification_outbox add constraint notification_outbox_channel_check CHECK ((channel = ANY (ARRAY['email'::text, 'whatsapp'::text, 'sms'::text, 'push'::text])));
alter table public.notification_outbox add constraint notification_outbox_context_type_check CHECK ((context_type = ANY (ARRAY['SIMULATION'::text, 'VISIT'::text, 'SYSTEM_ERROR'::text, 'BACKOFFICE_ACCESS'::text])));
alter table public.notification_outbox add constraint notification_outbox_pkey PRIMARY KEY (id);
alter table public.notification_outbox add constraint notification_outbox_recipient_type_check CHECK ((recipient_type = ANY (ARRAY['ENTITY'::text, 'PARTNER'::text, 'INTERNAL'::text])));
alter table public.notification_outbox add constraint notification_outbox_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'dead_letter'::text])));
alter table public.notifications add constraint notifications_channel_check CHECK ((channel = ANY (ARRAY['email'::text, 'whatsapp'::text, 'sms'::text, 'push'::text])));
alter table public.notifications add constraint notifications_context_type_check CHECK ((context_type = ANY (ARRAY['SIMULATION'::text, 'VISIT'::text, 'SYSTEM_ERROR'::text, 'BACKOFFICE_ACCESS'::text])));
alter table public.notifications add constraint notifications_pkey PRIMARY KEY (id);
alter table public.notifications add constraint notifications_recipient_type_check CHECK ((recipient_type = ANY (ARRAY['ENTITY'::text, 'PARTNER'::text, 'INTERNAL'::text])));
alter table public.notifications add constraint notifications_status_check CHECK ((status = 'sent'::text));
alter table public.orchestrator_configs add constraint orchestrator_configs_config_type_check CHECK ((config_type = ANY (ARRAY['EVENT'::text, 'SELLER'::text, 'PRODUCT'::text, 'SUBCATEGORY'::text, 'CATEGORY'::text])));
alter table public.orchestrator_configs add constraint orchestrator_configs_entity_type_check CHECK ((entity_type = ANY (ARRAY['PF'::text, 'PJ'::text, 'PF+PJ'::text])));
alter table public.orchestrator_configs add constraint orchestrator_configs_home_status_check CHECK ((home_status = ANY (ARRAY['visible'::text, 'coming_soon'::text, 'hidden'::text])));
alter table public.orchestrator_configs add constraint orchestrator_configs_integration_method_check CHECK ((integration_method = ANY (ARRAY['API'::text, 'EMAIL'::text, 'FILE'::text, 'MANUAL'::text])));
alter table public.orchestrator_configs add constraint orchestrator_configs_pkey PRIMARY KEY (id);
alter table public.partners add constraint partners_business_model_check CHECK ((business_model = ANY (ARRAY['bank'::text, 'corban'::text, 'seller'::text])));
alter table public.partners add constraint partners_contact_type_check CHECK ((contact_type = ANY (ARRAY['whatsapp'::text, 'email'::text])));
alter table public.partners add constraint partners_pkey PRIMARY KEY (id);
alter table public.product_types add constraint product_types_name_key UNIQUE (name);
alter table public.product_types add constraint product_types_pkey PRIMARY KEY (id);
alter table public.result_partner_types add constraint result_partner_types_id_check CHECK ((length((id)::text) = 8));
alter table public.result_partner_types add constraint result_partner_types_pkey PRIMARY KEY (id);
alter table public.result_partner_types add constraint unique_partner_message UNIQUE (partner_id, description);
alter table public.result_types add constraint result_types_id_check CHECK ((char_length((id)::text) = 5));
alter table public.result_types add constraint result_types_pkey PRIMARY KEY (id);
alter table public.simulation_collateral_home add constraint simulation_collateral_home_pkey PRIMARY KEY (id);
alter table public.simulation_collateral_vehicle add constraint simulation_collateral_vehicle_pkey PRIMARY KEY (id);
alter table public.simulation_consents add constraint simulation_consents_pkey PRIMARY KEY (id);
alter table public.simulation_consults add constraint simulation_consults_pkey PRIMARY KEY (id);
alter table public.simulation_offers add constraint simulation_offers_pkey1 PRIMARY KEY (id);
alter table public.simulation_updates add constraint check_operation_type CHECK ((operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text])));
alter table public.simulation_updates add constraint simulation_updates_pkey PRIMARY KEY (id);
alter table public.simulations add constraint simulations_entity_type_check CHECK ((entity_type = ANY (ARRAY['F'::text, 'J'::text])));
alter table public.simulations add constraint simulations_integration_method_check CHECK ((integration_method = ANY (ARRAY['API'::text, 'EMAIL'::text, 'FILE'::text, 'MANUAL'::text])));
alter table public.simulations add constraint simulations_pkey PRIMARY KEY (id);
alter table public.stage_types add constraint stage_types_pkey PRIMARY KEY (id);
alter table public.status_types add constraint status_types_pkey PRIMARY KEY (id);
alter table public.visit_consents add constraint visit_consents_pkey PRIMARY KEY (id);
alter table public.visit_consents add constraint visit_consents_update_consent_unique UNIQUE (visit_update_id, consent_id);
alter table public.visit_entities add constraint visit_entities_entity_type_check CHECK ((entity_type = ANY (ARRAY['F'::text, 'J'::text])));
alter table public.visit_entities add constraint visit_entities_pkey PRIMARY KEY (id);
alter table public.visit_offers add constraint visit_offers_pkey PRIMARY KEY (id);
alter table public.visit_orchestrator_configs add constraint visit_orchestrator_configs_pkey1 PRIMARY KEY (visit_id, visit_update_id, orchestrator_config_id);
alter table public.visit_updates add constraint visit_updates_pkey1 PRIMARY KEY (id);
alter table public.visits add constraint visits_pkey1 PRIMARY KEY (id);
alter table public.backoffice_user_details add constraint backoffice_user_details_backoffice_user_id_fkey FOREIGN KEY (backoffice_user_id) REFERENCES backoffice_users(id) ON DELETE SET NULL;
alter table public.category_types add constraint category_types_product_id_fkey FOREIGN KEY (product_id) REFERENCES product_types(id);
alter table public.login_history_details add constraint login_history_details_login_history_id_fkey FOREIGN KEY (login_history_id) REFERENCES login_history(id) ON DELETE CASCADE;
alter table public.orchestrator_configs add constraint orchestrator_configs_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES partners(id);
alter table public.result_partner_types add constraint result_partner_types_result_id_fkey FOREIGN KEY (result_id) REFERENCES result_types(id);
alter table public.result_types add constraint result_types_status_id_fkey FOREIGN KEY (status_id) REFERENCES status_types(id);
alter table public.simulation_collateral_home add constraint simulation_collateral_home_simulation_id_fkey FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE;
alter table public.simulation_collateral_vehicle add constraint simulation_collateral_vehicle_simulation_id_fkey FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE;
alter table public.simulation_consents add constraint simulation_consents_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE SET NULL;
alter table public.simulation_consents add constraint simulation_consents_product_id_fkey FOREIGN KEY (product_id) REFERENCES product_types(id) ON DELETE SET NULL;
alter table public.simulation_consents add constraint simulation_consents_simulation_id_fkey FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE;
alter table public.simulation_consults add constraint simulation_consults_financial_institution_id_fkey FOREIGN KEY (financial_institution_id) REFERENCES financial_institutions(id);
alter table public.simulation_consults add constraint simulation_consults_simulation_id_fkey FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE;
alter table public.simulation_consults add constraint simulation_consults_status_id_fkey FOREIGN KEY (status_id) REFERENCES status_types(id);
alter table public.simulation_offers add constraint simulation_offers_category_id_fkey FOREIGN KEY (category_id) REFERENCES category_types(id);
alter table public.simulation_offers add constraint simulation_offers_simulation_id_fkey FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE;
alter table public.simulation_updates add constraint simulation_updates_result_partner_id_fkey FOREIGN KEY (result_partner_id) REFERENCES result_partner_types(id);
alter table public.simulation_updates add constraint simulation_updates_simulation_id_fkey FOREIGN KEY (simulation_id) REFERENCES simulations(id) ON DELETE CASCADE;
alter table public.simulation_updates add constraint simulation_updates_stage_id_fkey FOREIGN KEY (stage_id) REFERENCES stage_types(id);
alter table public.simulation_updates add constraint simulation_updates_status_id_fkey FOREIGN KEY (status_id) REFERENCES status_types(id);
alter table public.simulations add constraint simulations_financial_institution_id_fkey FOREIGN KEY (financial_institution_id) REFERENCES financial_institutions(id);
alter table public.simulations add constraint simulations_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES partners(id);
alter table public.simulations add constraint simulations_product_id_fkey FOREIGN KEY (product_id) REFERENCES product_types(id);
alter table public.simulations add constraint simulations_result_partner_id_fkey FOREIGN KEY (result_partner_id) REFERENCES result_partner_types(id);
alter table public.simulations add constraint simulations_stage_id_fkey FOREIGN KEY (stage_id) REFERENCES stage_types(id);
alter table public.simulations add constraint simulations_status_id_fkey FOREIGN KEY (status_id) REFERENCES status_types(id);
alter table public.simulations add constraint simulations_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE;
alter table public.status_types add constraint status_types_stage_id_fkey FOREIGN KEY (stage_id) REFERENCES stage_types(id);
alter table public.visit_consents add constraint visit_consents_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE;
alter table public.visit_consents add constraint visit_consents_visit_update_id_fkey FOREIGN KEY (visit_update_id) REFERENCES visit_updates(id) ON DELETE CASCADE;
alter table public.visit_entities add constraint visit_entities_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE;
alter table public.visit_offers add constraint visit_offers_category_id_fkey FOREIGN KEY (category_id) REFERENCES category_types(id) ON DELETE SET NULL;
alter table public.visit_offers add constraint visit_offers_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE;
alter table public.visit_orchestrator_configs add constraint visit_orch_configs_config_id_fkey FOREIGN KEY (orchestrator_config_id) REFERENCES orchestrator_configs(id) ON DELETE CASCADE;
alter table public.visit_orchestrator_configs add constraint visit_orch_configs_visit_update_id_fkey FOREIGN KEY (visit_update_id) REFERENCES visit_updates(id) ON DELETE CASCADE;
alter table public.visit_updates add constraint visit_updates_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE SET NULL;
alter table public.visit_updates add constraint visit_updates_product_id_fkey FOREIGN KEY (product_id) REFERENCES product_types(id) ON DELETE SET NULL;
alter table public.visit_updates add constraint visit_updates_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX backoffice_access_requests_pending_key ON public.backoffice_access_requests USING btree (lower(email)) WHERE (status = 'pending'::text);
CREATE INDEX backoffice_user_details_user_idx ON public.backoffice_user_details USING btree (backoffice_user_id, created_at DESC);
CREATE UNIQUE INDEX backoffice_users_sbx_login_key ON public.backoffice_users USING btree (lower(sbx_login)) WHERE (sbx_login IS NOT NULL);
CREATE INDEX idx_backoffice_access_requests_email ON public.backoffice_access_requests USING btree (lower(email), requested_at DESC);
CREATE INDEX idx_backoffice_users_auth_lookup ON public.backoffice_users USING btree (email, is_active);
CREATE INDEX idx_backoffice_users_created_desc ON public.backoffice_users USING btree (created_at DESC);
CREATE INDEX idx_backoffice_users_lower_email ON public.backoffice_users USING btree (lower(email));
CREATE INDEX idx_category_types_product_id ON public.category_types USING btree (product_id);
CREATE INDEX idx_login_history_city_null ON public.login_history USING btree (created_at DESC) WHERE (city IS NULL);
CREATE INDEX idx_login_history_created_at ON public.login_history USING btree (created_at DESC);
CREATE INDEX idx_login_history_email ON public.login_history USING btree (email);
CREATE INDEX idx_login_history_email_date ON public.login_history USING btree (email, created_at DESC);
CREATE INDEX idx_login_history_email_trgm ON public.login_history USING gin (email gin_trgm_ops);
CREATE INDEX idx_login_history_event_date ON public.login_history USING btree (event, created_at DESC);
CREATE INDEX idx_login_history_ip_trgm ON public.login_history USING gin (ip_address gin_trgm_ops);
CREATE INDEX idx_login_history_success_date ON public.login_history USING btree (success, created_at DESC);
CREATE INDEX idx_login_history_success_failure ON public.login_history USING btree (success, failure_reason);
CREATE INDEX idx_notification_alert_recipients_active ON public.notification_alert_recipients USING btree (is_active) WHERE (is_active = true);
CREATE INDEX idx_notification_alert_recipients_category ON public.notification_alert_recipients USING btree (alert_category);
CREATE INDEX idx_notification_outbox_status ON public.notification_outbox USING btree (status);
CREATE INDEX idx_notification_outbox_status_created ON public.notification_outbox USING btree (status, created_at) WHERE (status = 'pending'::text);
CREATE INDEX idx_orchestrator_configs_lookup_composite ON public.orchestrator_configs USING btree (partner_id, config_type, lookup_id);
CREATE INDEX idx_result_partner_types_result_id ON public.result_partner_types USING btree (result_id);
CREATE INDEX idx_result_types_status_id ON public.result_types USING btree (status_id);
CREATE INDEX idx_simulation_collateral_home_sim_id ON public.simulation_collateral_home USING btree (simulation_id);
CREATE INDEX idx_simulation_collateral_vehicle_sim_id ON public.simulation_collateral_vehicle USING btree (simulation_id);
CREATE INDEX idx_simulation_consents_partner_id ON public.simulation_consents USING btree (partner_id);
CREATE INDEX idx_simulation_consents_product_id ON public.simulation_consents USING btree (product_id);
CREATE INDEX idx_simulation_consents_simulation_id ON public.simulation_consents USING btree (simulation_id);
CREATE INDEX idx_simulation_consults_fi_id ON public.simulation_consults USING btree (financial_institution_id);
CREATE INDEX idx_simulation_consults_simulation_id ON public.simulation_consults USING btree (simulation_id);
CREATE INDEX idx_simulation_consults_status_id ON public.simulation_consults USING btree (status_id);
CREATE INDEX idx_simulation_offers_category_id ON public.simulation_offers USING btree (category_id);
CREATE INDEX idx_simulation_offers_simulation_id ON public.simulation_offers USING btree (simulation_id);
CREATE UNIQUE INDEX idx_simulation_offers_unique_composite ON public.simulation_offers USING btree (simulation_id, offer_id);
CREATE INDEX idx_simulation_updates_created_at_desc ON public.simulation_updates USING btree (created_at DESC);
CREATE INDEX idx_simulation_updates_result_partner_id ON public.simulation_updates USING btree (result_partner_id);
CREATE INDEX idx_simulation_updates_simulation_id ON public.simulation_updates USING btree (simulation_id);
CREATE INDEX idx_simulation_updates_stage_id ON public.simulation_updates USING btree (stage_id);
CREATE INDEX idx_simulation_updates_status_id ON public.simulation_updates USING btree (status_id);
CREATE INDEX idx_simulations_created_at_desc ON public.simulations USING btree (created_at DESC);
CREATE INDEX idx_simulations_entity_product ON public.simulations USING btree (entity_id, product_id);
CREATE INDEX idx_simulations_feed_composite ON public.simulations USING btree (created_at DESC, partner_id, product_id);
CREATE INDEX idx_simulations_financial_institution_id ON public.simulations USING btree (financial_institution_id);
CREATE INDEX idx_simulations_partner_id ON public.simulations USING btree (partner_id);
CREATE INDEX idx_simulations_product_id ON public.simulations USING btree (product_id);
CREATE INDEX idx_simulations_result_partner_id ON public.simulations USING btree (result_partner_id);
CREATE INDEX idx_simulations_stage_id ON public.simulations USING btree (stage_id);
CREATE INDEX idx_simulations_status_id ON public.simulations USING btree (status_id);
CREATE INDEX idx_simulations_visit_id ON public.simulations USING btree (visit_id);
CREATE INDEX idx_status_types_stage_id ON public.status_types USING btree (stage_id);
CREATE INDEX idx_visit_consents_visit_id ON public.visit_consents USING btree (visit_id);
CREATE INDEX idx_visit_consents_visit_update_id ON public.visit_consents USING btree (visit_update_id);
CREATE INDEX idx_visit_entities_visit_id ON public.visit_entities USING btree (visit_id);
CREATE INDEX idx_visit_offers_category_id ON public.visit_offers USING btree (category_id);
CREATE UNIQUE INDEX idx_visit_offers_unique_composite ON public.visit_offers USING btree (visit_id, visit_update_id, offer_id);
CREATE INDEX idx_visit_offers_visit_created ON public.visit_offers USING btree (visit_id, created_at DESC);
CREATE INDEX idx_visit_offers_visit_id ON public.visit_offers USING btree (visit_id);
CREATE INDEX idx_visit_offers_visit_offer ON public.visit_offers USING btree (visit_id, offer_id) WHERE (offer_id IS NOT NULL);
CREATE INDEX idx_visit_orch_configs_config_id ON public.visit_orchestrator_configs USING btree (orchestrator_config_id);
CREATE INDEX idx_visit_orch_configs_visit_id ON public.visit_orchestrator_configs USING btree (visit_id);
CREATE INDEX idx_visit_orch_configs_visit_update_id ON public.visit_orchestrator_configs USING btree (visit_update_id);
CREATE INDEX idx_visit_updates_action ON public.visit_updates USING btree (action);
CREATE INDEX idx_visit_updates_partner_id ON public.visit_updates USING btree (partner_id);
CREATE INDEX idx_visit_updates_product_id ON public.visit_updates USING btree (product_id);
CREATE INDEX idx_visit_updates_visit_id ON public.visit_updates USING btree (visit_id);
CREATE INDEX idx_visits_created_at ON public.visits USING btree (created_at DESC);
CREATE INDEX login_history_details_actor_idx ON public.login_history_details USING btree (actor_email, created_at DESC);
CREATE INDEX login_history_details_login_history_id_idx ON public.login_history_details USING btree (login_history_id);
CREATE INDEX login_history_details_record_idx ON public.login_history_details USING btree (record_type, record_id);
CREATE INDEX login_history_details_subject_idx ON public.login_history_details USING btree (subject_document_hash, created_at DESC);
CREATE TRIGGER trg_updated_at_allowed_email_domains BEFORE UPDATE ON public.allowed_email_domains FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_backoffice_user_details AFTER INSERT OR UPDATE ON public.backoffice_users FOR EACH ROW EXECUTE FUNCTION log_backoffice_user_change();
CREATE TRIGGER trg_updated_at_backoffice_users BEFORE UPDATE ON public.backoffice_users FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_category_types BEFORE UPDATE ON public.category_types FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_financial_institutions BEFORE UPDATE ON public.financial_institutions FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_login_history BEFORE UPDATE ON public.login_history FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_notification_alert_recipients BEFORE UPDATE ON public.notification_alert_recipients FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_outbox BEFORE UPDATE ON public.notification_outbox FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_notifications BEFORE UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_orchestrator_configs BEFORE UPDATE ON public.orchestrator_configs FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_partners BEFORE UPDATE ON public.partners FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_product_types BEFORE UPDATE ON public.product_types FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_result_partner_types BEFORE UPDATE ON public.result_partner_types FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_result_types BEFORE UPDATE ON public.result_types FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_simulation_collateral_home BEFORE UPDATE ON public.simulation_collateral_home FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_simulation_collateral_vehicle BEFORE UPDATE ON public.simulation_collateral_vehicle FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_simulation_consents BEFORE UPDATE ON public.simulation_consents FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_simulation_consults BEFORE UPDATE ON public.simulation_consults FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_simulation_offers BEFORE UPDATE ON public.simulation_offers FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_simulation_updates BEFORE UPDATE ON public.simulation_updates FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_simulations BEFORE UPDATE ON public.simulations FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_stage_types BEFORE UPDATE ON public.stage_types FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_status_types BEFORE UPDATE ON public.status_types FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_visit_consents BEFORE UPDATE ON public.visit_consents FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_visit_entities BEFORE UPDATE ON public.visit_entities FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_visit_offers BEFORE UPDATE ON public.visit_offers FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_visit_orchestrator_configs BEFORE UPDATE ON public.visit_orchestrator_configs FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
CREATE TRIGGER trg_updated_at_visits BEFORE UPDATE ON public.visits FOR EACH ROW EXECUTE FUNCTION handle_updated_at();
alter table public.allowed_email_domains enable row level security;
alter table public.backoffice_access_requests enable row level security;
alter table public.backoffice_user_details enable row level security;
alter table public.backoffice_users enable row level security;
alter table public.category_types enable row level security;
alter table public.edge_rate_limit_blocks enable row level security;
alter table public.edge_rate_limits enable row level security;
alter table public.financial_institutions enable row level security;
alter table public.login_history enable row level security;
alter table public.login_history_details enable row level security;
alter table public.notification_alert_recipients enable row level security;
alter table public.notification_outbox enable row level security;
alter table public.notifications enable row level security;
alter table public.orchestrator_configs enable row level security;
alter table public.partners enable row level security;
alter table public.product_types enable row level security;
alter table public.result_partner_types enable row level security;
alter table public.result_types enable row level security;
alter table public.simulation_collateral_home enable row level security;
alter table public.simulation_collateral_vehicle enable row level security;
alter table public.simulation_consents enable row level security;
alter table public.simulation_consults enable row level security;
alter table public.simulation_offers enable row level security;
alter table public.simulation_updates enable row level security;
alter table public.simulations enable row level security;
alter table public.stage_types enable row level security;
alter table public.status_types enable row level security;
alter table public.visit_consents enable row level security;
alter table public.visit_entities enable row level security;
alter table public.visit_offers enable row level security;
alter table public.visit_orchestrator_configs enable row level security;
alter table public.visit_updates enable row level security;
alter table public.visits enable row level security;
create policy "Acesso_Admin_Total" on public.allowed_email_domains as permissive for all to authenticated using (check_user_role(ARRAY['admin'::text]));
create policy "Sem_Acesso_Direto" on public.backoffice_access_requests as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Acesso_Admin_Total" on public.backoffice_user_details as permissive for all to authenticated using (check_user_role(ARRAY['admin'::text]));
create policy "Leitura_Staff" on public.backoffice_users as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.category_types as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Sem_Acesso_Direto" on public.edge_rate_limit_blocks as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.edge_rate_limits as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Leitura_Staff" on public.financial_institutions as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Acesso_Admin_Total" on public.login_history as permissive for all to authenticated using (check_user_role(ARRAY['admin'::text]));
create policy "Acesso_Admin_Total" on public.login_history_details as permissive for all to authenticated using (check_user_role(ARRAY['admin'::text]));
create policy "Leitura_Staff" on public.notification_alert_recipients as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff_Outbox" on public.notification_outbox as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.notifications as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.orchestrator_configs as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.partners as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.product_types as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.result_partner_types as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.result_types as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.simulation_collateral_home as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.simulation_collateral_vehicle as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.simulation_consents as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.simulation_consults as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.simulation_offers as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.simulation_updates as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.simulations as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.stage_types as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.status_types as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.visit_consents as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.visit_entities as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.visit_offers as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.visit_orchestrator_configs as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.visit_updates as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.visits as permissive for select to authenticated using (check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
revoke all on table public.allowed_email_domains from anon, authenticated, service_role, db_edge_worker; grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on table public.allowed_email_domains to service_role;
revoke all on table public.backoffice_access_requests from anon, authenticated, service_role, db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.backoffice_access_requests to service_role;
revoke all on table public.backoffice_user_details from anon, authenticated, service_role, db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.backoffice_user_details to service_role;
revoke all on table public.backoffice_users from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.backoffice_users to authenticated; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.backoffice_users to service_role;
revoke all on table public.category_types from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.category_types to anon; grant SELECT on table public.category_types to authenticated; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.category_types to service_role;
revoke all on table public.edge_rate_limit_blocks from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.edge_rate_limit_blocks to service_role;
revoke all on table public.edge_rate_limits from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.edge_rate_limits to service_role;
revoke all on table public.financial_institutions from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.financial_institutions to anon; grant SELECT on table public.financial_institutions to authenticated; grant SELECT on table public.financial_institutions to db_edge_worker; grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on table public.financial_institutions to service_role;
revoke all on table public.login_history from anon, authenticated, service_role, db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.login_history to service_role;
revoke all on table public.login_history_details from anon, authenticated, service_role, db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.login_history_details to service_role;
revoke all on table public.notification_alert_recipients from anon, authenticated, service_role, db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.notification_alert_recipients to service_role;
revoke all on table public.notification_outbox from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.notification_outbox to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.notification_outbox to service_role;
revoke all on table public.notifications from anon, authenticated, service_role, db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.notifications to service_role;
revoke all on table public.orchestrator_configs from anon, authenticated, service_role, db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.orchestrator_configs to service_role;
revoke all on table public.partners from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.partners to anon; grant SELECT on table public.partners to authenticated; grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on table public.partners to service_role;
revoke all on table public.product_types from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.product_types to anon; grant SELECT on table public.product_types to authenticated; grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on table public.product_types to service_role;
revoke all on table public.result_partner_types from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.result_partner_types to anon; grant SELECT on table public.result_partner_types to authenticated; grant INSERT, SELECT, UPDATE on table public.result_partner_types to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.result_partner_types to service_role;
revoke all on table public.result_types from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.result_types to anon; grant SELECT on table public.result_types to authenticated; grant MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE on table public.result_types to service_role;
revoke all on table public.simulation_collateral_home from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.simulation_collateral_home to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.simulation_collateral_home to service_role;
revoke all on table public.simulation_collateral_vehicle from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.simulation_collateral_vehicle to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.simulation_collateral_vehicle to service_role;
revoke all on table public.simulation_consents from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.simulation_consents to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.simulation_consents to service_role;
revoke all on table public.simulation_consults from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.simulation_consults to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.simulation_consults to service_role;
revoke all on table public.simulation_offers from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.simulation_offers to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.simulation_offers to service_role;
revoke all on table public.simulation_updates from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.simulation_updates to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.simulation_updates to service_role;
revoke all on table public.simulations from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.simulations to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.simulations to service_role;
revoke all on table public.stage_types from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.stage_types to anon; grant SELECT on table public.stage_types to authenticated; grant REFERENCES, SELECT, TRIGGER, TRUNCATE on table public.stage_types to service_role;
revoke all on table public.status_types from anon, authenticated, service_role, db_edge_worker; grant SELECT on table public.status_types to anon; grant SELECT on table public.status_types to authenticated; grant REFERENCES, SELECT, TRIGGER, TRUNCATE on table public.status_types to service_role;
revoke all on table public.visit_consents from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.visit_consents to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.visit_consents to service_role;
revoke all on table public.visit_entities from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.visit_entities to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.visit_entities to service_role;
revoke all on table public.visit_offers from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.visit_offers to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.visit_offers to service_role;
revoke all on table public.visit_orchestrator_configs from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.visit_orchestrator_configs to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.visit_orchestrator_configs to service_role;
revoke all on table public.visit_updates from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.visit_updates to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.visit_updates to service_role;
revoke all on table public.visits from anon, authenticated, service_role, db_edge_worker; grant INSERT, SELECT, UPDATE on table public.visits to db_edge_worker; grant DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.visits to service_role;
revoke all on function audit_login_stats(timestamp with time zone,timestamp with time zone,text,text,text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function audit_login_stats(timestamp with time zone,timestamp with time zone,text,text,text) to authenticated;
revoke all on function check_rate_limit(text,integer,integer) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function check_rate_limit(text,integer,integer) to service_role;
revoke all on function check_user_role(text[]) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function check_user_role(text[]) to authenticated;
revoke all on function create_backoffice_alert(text,text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function create_backoffice_alert(text,text) to authenticated;
revoke all on function create_backoffice_domain(text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function create_backoffice_domain(text) to authenticated;
revoke all on function current_backoffice_actor() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function current_backoffice_actor() to authenticated;
revoke all on function delete_backoffice_alert(uuid) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function delete_backoffice_alert(uuid) to authenticated;
revoke all on function document_fingerprint(text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function document_fingerprint(text) to service_role;
revoke all on function document_sha256(text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function document_sha256(text) to service_role;
revoke all on function get_backoffice_access_summary(uuid) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_access_summary(uuid) to authenticated; grant execute on function get_backoffice_access_summary(uuid) to service_role;
revoke all on function get_backoffice_alerts() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_alerts() to authenticated;
revoke all on function get_backoffice_audit(integer,integer,timestamp with time zone,timestamp with time zone,text,text,text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_audit(integer,integer,timestamp with time zone,timestamp with time zone,text,text,text) to authenticated;
revoke all on function get_backoffice_consult_details(uuid) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_consult_details(uuid) to authenticated;
revoke all on function get_backoffice_consults(integer,integer,timestamp with time zone,timestamp with time zone,integer[],integer[],text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_consults(integer,integer,timestamp with time zone,timestamp with time zone,integer[],integer[],text) to authenticated; grant execute on function get_backoffice_consults(integer,integer,timestamp with time zone,timestamp with time zone,integer[],integer[],text) to service_role;
revoke all on function get_backoffice_domains() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_domains() to authenticated;
revoke all on function get_backoffice_orchestrator_data() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_orchestrator_data() to authenticated;
revoke all on function get_backoffice_session() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_session() to authenticated;
revoke all on function get_backoffice_simulation_details(uuid) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_simulation_details(uuid) to authenticated;
revoke all on function get_backoffice_simulations(integer,integer,text,integer[],integer[]) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_simulations(integer,integer,text,integer[],integer[]) to authenticated;
revoke all on function get_backoffice_user_history(uuid) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_user_history(uuid) to authenticated; grant execute on function get_backoffice_user_history(uuid) to service_role;
revoke all on function get_backoffice_users_data() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_backoffice_users_data() to authenticated;
revoke all on function get_dashboard_contact_count(timestamp with time zone,timestamp with time zone) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_dashboard_contact_count(timestamp with time zone,timestamp with time zone) to authenticated;
revoke all on function get_dashboard_simulations_raw(timestamp with time zone,timestamp with time zone,integer[],integer[]) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_dashboard_simulations_raw(timestamp with time zone,timestamp with time zone,integer[],integer[]) to authenticated;
revoke all on function get_dashboard_visits_raw(timestamp with time zone,timestamp with time zone) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function get_dashboard_visits_raw(timestamp with time zone,timestamp with time zone) to authenticated;
revoke all on function handle_updated_at() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function handle_updated_at() to authenticated; grant execute on function handle_updated_at() to service_role;
revoke all on function has_backoffice_access(text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function has_backoffice_access(text) to service_role; grant execute on function has_backoffice_access(text) to db_edge_worker;
revoke all on function is_current_user_backoffice() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function is_current_user_backoffice() to authenticated;
revoke all on function is_current_user_backoffice_admin() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function is_current_user_backoffice_admin() to authenticated;
revoke all on function log_access_event(text,boolean,text,text,text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function log_access_event(text,boolean,text,text,text) to authenticated; grant execute on function log_access_event(text,boolean,text,text,text) to service_role;
revoke all on function log_backoffice_user_change() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function log_backoffice_user_change() to service_role;
revoke all on function log_pii_view(text,uuid) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function log_pii_view(text,uuid) to service_role;
revoke all on function log_simulation_status_change() from public, anon, authenticated, service_role, db_edge_worker; grant execute on function log_simulation_status_change() to authenticated; grant execute on function log_simulation_status_change() to service_role;
revoke all on function mask_document(text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function mask_document(text) to service_role;
revoke all on function mask_email(text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function mask_email(text) to service_role;
revoke all on function mask_phone(text) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function mask_phone(text) to service_role;
revoke all on function register_access_log(text,text,boolean,text,jsonb) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function register_access_log(text,text,boolean,text,jsonb) to service_role;
revoke all on function save_backoffice_orchestrator_config(jsonb) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function save_backoffice_orchestrator_config(jsonb) to authenticated;
revoke all on function simulation_stats(timestamp with time zone,timestamp with time zone,bigint[],integer[],text,text[]) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function simulation_stats(timestamp with time zone,timestamp with time zone,bigint[],integer[],text,text[]) to authenticated; grant execute on function simulation_stats(timestamp with time zone,timestamp with time zone,bigint[],integer[],text,text[]) to service_role;
revoke all on function toggle_backoffice_alert(uuid,boolean) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function toggle_backoffice_alert(uuid,boolean) to authenticated;
revoke all on function toggle_backoffice_domain(uuid,boolean) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function toggle_backoffice_domain(uuid,boolean) to authenticated;
revoke all on function visit_stats(timestamp with time zone,timestamp with time zone,bigint[],integer[],text,text[]) from public, anon, authenticated, service_role, db_edge_worker; grant execute on function visit_stats(timestamp with time zone,timestamp with time zone,bigint[],integer[],text,text[]) to authenticated;
comment on table public.backoffice_access_requests is 'Pedidos de acesso ao backoffice (quem entrou com Google e não está em backoffice_users). Lido e gravado só pela Edge Function manage-backoffice-users.';
comment on table public.login_history_details is 'Detalhe de eventos do login_history com acesso a dados pessoais (pii_view): quem abriu qual registro de qual cliente.';
comment on column public.login_history_details.record_type is 'simulation = simulations.id | consult = visit_updates.id';
comment on column public.login_history_details.subject_document_hash is 'sha256 do CPF/CNPJ (só dígitos) do cliente do registro, para busca "quem acessou o cliente X".';
comment on column public.orchestrator_configs.home_offer_filter is 'Filtro da Superbid para contar lotes do botão da home (com keyword financiamentosuperbidpay). Vazio = não conta.';
comment on column public.orchestrator_configs.offer_query_keyword is 'Palavra (keyword) da consulta de lotes na Superbid para o botão da home e a lista. Vazio = todos os lotes abertos.';
comment on column public.orchestrator_configs.home_key is 'Botão da home que esta linha alimenta (chave do flowsConfig em produtos.index.lazy.tsx).';
comment on column public.orchestrator_configs.home_status is 'Exibição na home: visible | coming_soon (Em breve, desabilitado) | hidden.';
comment on column public.orchestrator_configs.home_order is 'Ordem do botão na home.';
comment on column public.partners.business_model is 'Define se o parceiro é um Banco Direto, um Correspondente (Fandi) ou o próprio Vendedor (Financiamento Próprio).';
comment on column public.simulation_consults.is_selected is 'Condição exibida ao cliente (FlowCredi: uma por banco, com as parcelas)';
comment on column public.simulation_consults.amortization_type is 'Tabela de amortização: SAC | PRICE';
comment on column public.simulation_consults.installment_value is '1ª parcela (no PRICE, a parcela fixa)';
comment on column public.simulation_consults.last_installment_value is 'Última parcela';
comment on column public.simulations.amortization_type is 'Tabela de amortização: SAC | PRICE';
comment on column public.simulations.installment_value is '1ª parcela (no PRICE, a parcela fixa)';
comment on column public.simulations.last_installment_value is 'Última parcela';
