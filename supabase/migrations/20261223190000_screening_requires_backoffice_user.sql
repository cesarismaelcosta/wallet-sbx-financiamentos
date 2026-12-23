-- [DEV] Versão do DEV: igual à de homologação, mas com o login Google (oauth) em vez de SAML
-- em current_screening_actor e get_screening_session (o DEV não usa SAML).
-- =============================================================================
-- Screening: só entra e só fica cadastrado quem tem cadastro ATIVO no backoffice.
--
-- Antes, o Screening conferia só screening_users. Agora confere também backoffice_users, na inclusão,
-- na edição, no login e a cada uso. Inativar a pessoa no backoffice tira o acesso dela ao Screening;
-- reativar devolve. Nenhum dado muda.
--
-- 1) has_active_backoffice_user (nova, versão 1): a regra num lugar só. Uso interno das funções
--    abaixo; não é chamável pelo navegador (revelaria quem tem cadastro).
-- 2) current_screening_actor (versão 2): porta de todas as RPCs do módulo.
-- 3) get_screening_session (versão 2): login; erro novo backoffice_user_required.
-- 4) get_screening_user_role (versão 2): Edge Functions screening-run, screening-financing e fipe-lookup.
-- 5) has_screening_access (versão 2): acesso pelo login da Superbid.
-- 6) save_screening_user (versão 2): inclusão e edição; erro novo backoffice_user_required.
-- Permissões das funções 2 a 6: as mesmas de antes (create or replace mantém).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) has_active_backoffice_user (versão 1)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_active_backoffice_user(p_email text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.backoffice_users b
     where lower(b.email) = lower(btrim(p_email))
       and b.is_active = true
  );
$function$;

revoke all on function public.has_active_backoffice_user(text) from public, anon, authenticated;
comment on function public.has_active_backoffice_user(text) is 'O e-mail tem cadastro ativo em backoffice_users. Uso interno das funções do Screening.';

-- -----------------------------------------------------------------------------
-- 2) current_screening_actor (versão 2)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_screening_actor()
 RETURNS TABLE(email text, name text, role text)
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
  select lower(u.email), u.name, u.role
    from public.screening_users u
   where lower(u.email) = lower(v_email)
     and u.is_active = true
     and public.has_active_backoffice_user(u.email);
end;
$function$;

comment on function public.current_screening_actor() is 'Screening: e-mail, nome e perfil de quem chama (sessão Google + ativo em screening_users + ativo em backoffice_users). Vazio = sem acesso.';

-- -----------------------------------------------------------------------------
-- 3) get_screening_session (versão 2)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_screening_session()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_email text := auth.jwt() ->> 'email';
  v_user public.screening_users%rowtype;
begin
  if v_email is null then
    return jsonb_build_object('error', 'token_ausente_ou_invalido');
  end if;
  if not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
    return jsonb_build_object('error', 'login_google_obrigatorio');
  end if;
  select * into v_user from public.screening_users where lower(email) = lower(v_email);
  if not found then
    return jsonb_build_object('error', 'user_does_not_exist');
  elsif not v_user.is_active then
    return jsonb_build_object('error', 'user_inactive');
  elsif not public.has_active_backoffice_user(v_email) then
    return jsonb_build_object('error', 'backoffice_user_required');
  end if;
  return jsonb_build_object('email', lower(v_user.email), 'name', v_user.name, 'role', v_user.role);
end;
$function$;

comment on function public.get_screening_session() is 'Screening: sessão do módulo /backoffice/screening. Exige login Google, ativo em screening_users e ativo em backoffice_users.';

-- -----------------------------------------------------------------------------
-- 4) get_screening_user_role (versão 2)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_screening_user_role(p_email text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select role from public.screening_users
  where p_email is not null
    and length(btrim(p_email)) between 3 and 200
    and lower(email) = lower(btrim(p_email))
    and is_active = true
    and public.has_active_backoffice_user(email)
  limit 1;
$function$;

comment on function public.get_screening_user_role(text) is 'Screening: perfil ativo (viewer, manager, admin) do e-mail em screening_users, ou null. Exige também cadastro ativo em backoffice_users. Usado por screening-run, screening-financing e fipe-lookup.';

-- -----------------------------------------------------------------------------
-- 5) has_screening_access (versão 2)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_screening_access(p_login text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.screening_users
    where p_login is not null
      and length(btrim(p_login)) between 2 and 100
      and lower(sbx_login) = lower(btrim(p_login))
      and is_active = true
      and public.has_active_backoffice_user(email)
  );
$function$;

comment on function public.has_screening_access(text) is 'Screening: o login da Superbid tem acesso ativo ao módulo (screening_users.sbx_login, com cadastro ativo em backoffice_users). Só true/false.';

-- -----------------------------------------------------------------------------
-- 6) save_screening_user (versão 2)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_screening_user(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin text := lower(auth.jwt() ->> 'email');
  v_id uuid;
  v_email text;
  v_role text;
  v_login text;
  v_alerts jsonb;
  v_days smallint[];
  v_searches uuid[];
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  v_email := lower(btrim(coalesce(p_payload->>'email', '')));
  v_role := coalesce(nullif(p_payload->>'role', ''), 'viewer');
  v_login := nullif(btrim(coalesce(p_payload->>'sbx_login', '')), '');
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;
  if v_role not in ('viewer', 'manager', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'invalid_role');
  end if;
  if v_login is not null and v_login !~ '^\S{2,100}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_sbx_login');
  end if;
  -- Campos de envio: sem a chave, mantém (edição) ou usa o padrão (cadastro)
  if p_payload ? 'email_alerts' then
    v_alerts := p_payload->'email_alerts';
    if not public.screening_valid_email_alerts(v_alerts) then
      return jsonb_build_object('ok', false, 'error', 'invalid_alerts');
    end if;
  end if;
  if p_payload ? 'send_days' then
    v_days := public.screening_parse_send_days(p_payload->'send_days');
    if v_days is null then
      return jsonb_build_object('ok', false, 'error', 'invalid_days');
    end if;
  end if;
  if p_payload ? 'search_ids' then
    v_searches := public.screening_parse_search_ids(p_payload->'search_ids');
    if v_searches is null then
      return jsonb_build_object('ok', false, 'error', 'invalid_searches');
    end if;
  end if;

  begin
    -- Fica ativo no Screening só quem tem cadastro ativo no backoffice (inativar continua permitido)
    if coalesce(
         (p_payload->>'is_active')::boolean,
         (select u.is_active from public.screening_users u where u.id = (p_payload->>'id')::uuid),
         true
       ) and not public.has_active_backoffice_user(v_email) then
      return jsonb_build_object('ok', false, 'error', 'backoffice_user_required');
    end if;

    if p_payload ? 'id' then
      update public.screening_users set
        email = v_email,
        name = nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''),
        -- sem a chave, mantém o login da Superbid (a tela não mostra o campo)
        sbx_login = case when p_payload ? 'sbx_login' then v_login else sbx_login end,
        role = v_role,
        email_enabled = coalesce((p_payload->>'email_enabled')::boolean, email_enabled),
        email_alerts = coalesce(v_alerts, email_alerts),
        search_ids = coalesce(v_searches, search_ids),
        send_days = coalesce(v_days, send_days),
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_admin
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_users
        (email, name, sbx_login, role, email_enabled, email_alerts, search_ids, send_days, is_active, granted_by, updated_by)
      values (v_email, nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''), v_login, v_role,
              coalesce((p_payload->>'email_enabled')::boolean, true),
              coalesce(v_alerts, public.screening_default_email_alerts()),
              coalesce(v_searches, '{}'), coalesce(v_days, '{1,2,3,4,5,6,7}'),
              coalesce((p_payload->>'is_active')::boolean, true), v_admin, v_admin)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      if sqlerrm like '%sbx_login%' then
        return jsonb_build_object('ok', false, 'error', 'sbx_login_in_use');
      end if;
      return jsonb_build_object('ok', false, 'error', 'email_in_use');
    when invalid_text_representation or check_violation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

comment on function public.save_screening_user(jsonb) is 'Screening › Usuários (só admin do backoffice): cria (sem id) ou edita. Payload: { id?, email, name?, sbx_login?, role, email_enabled?, email_alerts?, search_ids?, send_days?, is_active? }; chave ausente mantém o valor (edição) ou usa o padrão (cadastro). Erros: forbidden, invalid_payload, invalid_email, invalid_role, invalid_sbx_login, invalid_alerts, invalid_days, invalid_searches, email_in_use, sbx_login_in_use, not_found, backoffice_user_required (só fica ativo quem tem cadastro ativo em backoffice_users).';
