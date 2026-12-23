-- =============================================================================
-- Auditoria: a RPC log_access_event passa a reconhecer quatro telas do backoffice.
--
-- A lista de telas aceitas é fixa na função; tela fora dela era gravada como
-- "/backoffice/unknown_route". Entram: Origem, Rate limit e, do Screening, Alertas e
-- Usuários. O resto da função não muda (mesma assinatura e permissões).
-- As linhas já gravadas como "unknown_route" ficam como estão: não dá para saber a tela.
-- =============================================================================

CREATE OR REPLACE FUNCTION "public"."log_access_event"("p_event" "text", "p_success" boolean DEFAULT true, "p_origin_page" "text" DEFAULT NULL::"text", "p_origin_function" "text" DEFAULT NULL::"text", "p_failure_reason" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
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
    '/backoffice/screening-alerts','/backoffice/screening-users'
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
$$;
