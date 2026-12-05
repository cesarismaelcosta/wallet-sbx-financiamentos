-- =============================================================================
-- Screening: funções das telas (/screening e Backoffice > Screening > Usuários)
--
-- Todas `security definer` com search_path fixo; `execute` só para authenticated (e service_role).
-- As tabelas screening_* continuam sem acesso direto (Sem_Acesso_Direto): tudo passa por aqui.
--
-- Quem é quem (current_screening_actor): sessão de login GOOGLE (amr oauth + provider google,
-- mesma regra de current_backoffice_actor, migração 20261123140000) e e-mail ATIVO em
-- screening_users. Não depende de backoffice_users.
--   viewer  = vê lista, alertas, execuções, configuração e oportunidades perdidas;
--   manager = também aprova, nega e volta para pré-selecionado;
--   admin   = também edita buscas, agentes, vendedores bloqueados e destinatários.
-- Usuários do Screening (get_screening_users / save_screening_user): só admin do BACKOFFICE
-- (is_current_user_backoffice_admin), na tela Backoffice > Screening > Usuários.
--
-- Erros previsíveis voltam como código (`{ ok: false, error: "<codigo>" }`), nunca a mensagem do
-- Postgres. Telas traduzem o código.
--
--  1) current_screening_actor()            -> (email, name, role) ou nada
--  2) get_screening_session()              -> { email, name, role } ou { error }
--  3) get_screening_offers(...)            -> cards por busca e situação, com contagens
--  4) save_screening_offer_review(...)     -> aprovar / negar (motivo) / voltar para pré-selecionado
--  5) get_screening_runs(limit)            -> últimas execuções
--  6) get_screening_config()               -> buscas (com agentes e vendedores bloqueados) e destinatários
--  7) save_screening_search(payload)       -> cria/edita busca (admin)
--  8) save_screening_manager(...)          -> agente aceito na busca (admin)
--  9) save_screening_blocked_seller(...)   -> vendedor bloqueado na busca (admin)
-- 10) save_screening_recipient(payload)    -> destinatário do aviso diário (admin)
-- 11) get_screening_lost_opportunities(...) -> lotes fora dos filtros por agente, vendedor e motivo
-- 12) get_screening_users()                -> usuários do Screening (admin do backoffice)
-- 13) save_screening_user(payload)         -> concede/altera acesso (admin do backoffice)
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) Quem é quem
-- -----------------------------------------------------------------------------
create or replace function public.current_screening_actor()
returns table (email text, name text, role text)
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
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
     and u.is_active = true;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2) Sessão (mesmo molde de get_backoffice_session)
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_session()
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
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
  end if;
  return jsonb_build_object('email', lower(v_user.email), 'name', v_user.name, 'role', v_user.role);
end;
$$;

-- -----------------------------------------------------------------------------
-- 3) Lista de lotes (cards)
-- -----------------------------------------------------------------------------
-- p_status: preselected | approved | enabled | disabled | rejected | excluded (padrão preselected).
-- Só lotes completos (data_complete) e não escondidos (hidden_at vazio).
-- counts = quantos lotes em cada situação, com o mesmo filtro de busca.
create or replace function public.get_screening_offers(
  p_search_id uuid default null,
  p_status text default 'preselected',
  p_page integer default 1,
  p_page_size integer default 30
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_status text := coalesce(nullif(p_status, ''), 'preselected');
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 30), 1), 500);
  v_total bigint;
  v_offers jsonb;
  v_counts jsonb;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_status not in ('preselected', 'approved', 'enabled', 'disabled', 'rejected', 'excluded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;

  select count(*) into v_total
    from public.screening_offers o
   where o.status = v_status and o.hidden_at is null and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id);

  select coalesce(jsonb_agg(x.card order by x.end_date nulls last, x.offer_id), '[]'::jsonb) into v_offers
  from (
    select o.end_date, o.offer_id,
      jsonb_build_object(
        'id', o.id,
        'offer_id', o.offer_id,
        'search_id', o.search_id,
        'search_name', s.name,
        'status', o.status,
        'offer_data', o.offer_data,
        'alerts', o.alerts,
        'is_private_event', o.is_private_event,
        'event_id', o.event_id,
        'manager_id', o.manager_id,
        'manager_name', o.manager_name,
        'seller_id', o.seller_id,
        'seller_name', o.seller_name,
        'subcategory_name', o.subcategory_name,
        'manufacture_year', o.manufacture_year,
        'model_year', o.model_year,
        'offer_value', o.offer_value,
        'city', o.city,
        'state', o.state,
        'capital_distance_km', o.capital_distance_km,
        'end_date', o.end_date,
        'exclusion_reasons', to_jsonb(o.exclusion_reasons),
        'reviewed_by', o.reviewed_by,
        'reviewed_at', o.reviewed_at,
        'review_reason', o.review_reason,
        'enabled_at', o.enabled_at,
        'first_seen_at', o.first_seen_at
      ) as card
    from public.screening_offers o
    join public.screening_searches s on s.id = o.search_id
    where o.status = v_status and o.hidden_at is null and o.data_complete
      and (p_search_id is null or o.search_id = p_search_id)
    order by o.end_date nulls last, o.offer_id
    limit v_size offset (v_page - 1) * v_size
  ) x;

  select coalesce(jsonb_object_agg(c.status, c.n), '{}'::jsonb) into v_counts
  from (
    select o.status, count(*) as n
      from public.screening_offers o
     where o.hidden_at is null and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
     group by o.status
  ) c;

  return jsonb_build_object('ok', true, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'counts', v_counts, 'offers', v_offers);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4) Avaliação manual (manager e admin)
-- -----------------------------------------------------------------------------
-- approve: preselected -> approved (APPROVE)
-- reject : preselected | approved -> rejected, motivo obrigatório (REJECT)
-- reopen : approved | rejected -> preselected (REOPEN)
-- Grava o histórico com o e-mail de quem fez, IP (cf-connecting-ip, mesma regra de
-- log_access_event), país e navegador.
create or replace function public.save_screening_offer_review(
  p_screening_offer_id uuid,
  p_action text,
  p_reason text default null
)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_offer public.screening_offers%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status text;
  v_operation text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null or v_actor.role not in ('manager', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_action is null or p_action not in ('approve', 'reject', 'reopen') then
    return jsonb_build_object('ok', false, 'error', 'invalid_action');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'reason_too_long');
  end if;

  select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if p_action = 'approve' and v_offer.status = 'preselected' then
    v_status := 'approved'; v_operation := 'APPROVE';
  elsif p_action = 'reject' and v_offer.status in ('preselected', 'approved') then
    if v_reason is null then
      return jsonb_build_object('ok', false, 'error', 'reason_required');
    end if;
    v_status := 'rejected'; v_operation := 'REJECT';
  elsif p_action = 'reopen' and v_offer.status in ('approved', 'rejected') then
    v_status := 'preselected'; v_operation := 'REOPEN';
  else
    return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'status', v_offer.status);
  end if;

  update public.screening_offers set
    status = v_status,
    reviewed_by = case when v_operation = 'REOPEN' then null else v_actor.email end,
    reviewed_at = case when v_operation = 'REOPEN' then null else now() end,
    review_reason = case when v_operation = 'REJECT' then v_reason else null end
  where id = v_offer.id;

  v_ip := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', '')
  );
  insert into public.screening_offer_updates (
    screening_offer_id, operation, previous_status, status, actor, reason, ip_address, country, user_agent
  ) values (
    v_offer.id, v_operation, v_offer.status, v_status, v_actor.email, v_reason, left(v_ip, 100),
    nullif(v_headers->>'cf-ipcountry', ''), left(nullif(v_headers->>'user-agent', ''), 500)
  );

  return jsonb_build_object('ok', true, 'status', v_status);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5) Últimas execuções
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_runs(p_limit integer default 10)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'runs', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'trigger_type', r.trigger_type, 'triggered_by', r.triggered_by,
      'status', r.status, 'started_at', r.started_at, 'finished_at', r.finished_at,
      'counts', r.counts, 'error_message', r.error_message,
      'search_names', coalesce((select jsonb_agg(s.name order by s.name) from public.screening_searches s
                                where s.id = any (r.search_ids)), '[]'::jsonb)
    ) order by r.started_at desc)
    from (select * from public.screening_runs order by started_at desc
          limit least(greatest(coalesce(p_limit, 10), 1), 50)) r
  ), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 6) Configuração (leitura: qualquer perfil)
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_config()
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object(
    'ok', true,
    'role', v_actor.role,
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'search_key', s.search_key, 'name', s.name, 'offer_filter', s.offer_filter,
        'financing_keyword', s.financing_keyword, 'min_year', s.min_year,
        'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids), 'alert_terms', to_jsonb(s.alert_terms),
        'max_capital_distance_km', s.max_capital_distance_km, 'is_active', s.is_active,
        'updated_at', s.updated_at, 'updated_by', s.updated_by,
        'managers', coalesce((select jsonb_agg(jsonb_build_object(
            'id', m.id, 'manager_id', m.manager_id, 'manager_name', m.manager_name, 'is_active', m.is_active,
            'updated_at', m.updated_at, 'updated_by', coalesce(m.updated_by, m.created_by))
            order by m.manager_name nulls last, m.manager_id)
          from public.screening_managers m where m.search_id = s.id), '[]'::jsonb),
        'blocked_sellers', coalesce((select jsonb_agg(jsonb_build_object(
            'id', b.id, 'seller_id', b.seller_id, 'seller_name', b.seller_name, 'reason', b.reason,
            'is_active', b.is_active, 'updated_at', b.updated_at, 'updated_by', coalesce(b.updated_by, b.created_by))
            order by b.seller_name nulls last, b.seller_id)
          from public.screening_blocked_sellers b where b.search_id = s.id), '[]'::jsonb)
      ) order by s.name)
      from public.screening_searches s), '[]'::jsonb),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'email', r.email, 'slack_id', r.slack_id,
        'channels', to_jsonb(r.channels), 'search_ids', to_jsonb(r.search_ids), 'is_active', r.is_active)
        order by r.name)
      from public.screening_recipients r), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 7) Busca (admin): com id edita; sem id cria (search_key obrigatório)
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_search(p_payload jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_min_year integer;
  v_distance integer;
  v_subcats integer[];
  v_terms text[];
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;

  begin
    v_min_year := nullif(p_payload->>'min_year', '')::integer;
    v_distance := nullif(p_payload->>'max_capital_distance_km', '')::integer;
    v_subcats := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
                   coalesce(p_payload->'allowed_subcategory_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_terms := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                 coalesce(p_payload->'alert_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  if exists (select 1 from unnest(v_terms) t where length(t) > 100) or cardinality(v_terms) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_alert_terms');
  end if;

  begin
    if p_payload ? 'id' then
      update public.screening_searches set
        name = btrim(p_payload->>'name'),
        offer_filter = btrim(p_payload->>'offer_filter'),
        financing_keyword = nullif(btrim(coalesce(p_payload->>'financing_keyword', '')), ''),
        min_year = v_min_year,
        allowed_subcategory_ids = v_subcats,
        alert_terms = v_terms,
        max_capital_distance_km = v_distance,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_actor.email
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_searches (search_key, name, offer_filter, financing_keyword, min_year,
        allowed_subcategory_ids, alert_terms, max_capital_distance_km, is_active, updated_by)
      values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
        nullif(btrim(coalesce(p_payload->>'financing_keyword', '')), ''), v_min_year, v_subcats, v_terms, v_distance,
        coalesce((p_payload->>'is_active')::boolean, false), v_actor.email)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'search_key_in_use');
    when check_violation or not_null_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 8) Agente aceito na busca (admin): cria ou atualiza (desligar = is_active false)
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_manager(
  p_search_id uuid,
  p_manager_id bigint,
  p_manager_name text default null,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_manager_id is null or p_manager_id <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_manager_id');
  end if;
  if not exists (select 1 from public.screening_searches where id = p_search_id) then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;
  insert into public.screening_managers (search_id, manager_id, manager_name, is_active, created_by, updated_by)
  values (p_search_id, p_manager_id, nullif(left(btrim(coalesce(p_manager_name, '')), 200), ''),
          coalesce(p_is_active, true), v_actor.email, v_actor.email)
  on conflict (search_id, manager_id) do update set
    manager_name = coalesce(excluded.manager_name, screening_managers.manager_name),
    is_active = excluded.is_active,
    updated_by = v_actor.email
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 9) Vendedor bloqueado na busca (admin): motivo obrigatório ao bloquear
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_blocked_seller(
  p_search_id uuid,
  p_seller_id text,
  p_seller_name text default null,
  p_reason text default null,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_seller text := nullif(btrim(coalesce(p_seller_id, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_seller is null or length(v_seller) > 50 then
    return jsonb_build_object('ok', false, 'error', 'invalid_seller_id');
  end if;
  if not exists (select 1 from public.screening_searches where id = p_search_id) then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'reason_too_long');
  end if;
  -- Já cadastrado: atualiza (desbloquear ou religar mantém o motivo gravado se não vier outro)
  update public.screening_blocked_sellers set
    seller_name = coalesce(nullif(left(btrim(coalesce(p_seller_name, '')), 200), ''), seller_name),
    reason = coalesce(v_reason, reason),
    is_active = coalesce(p_is_active, true),
    updated_by = v_actor.email
  where search_id = p_search_id and seller_id = v_seller
  returning id into v_id;
  if v_id is not null then
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  -- Bloqueio novo exige motivo
  if v_reason is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;
  insert into public.screening_blocked_sellers (search_id, seller_id, seller_name, reason, is_active, created_by, updated_by)
  values (p_search_id, v_seller, nullif(left(btrim(coalesce(p_seller_name, '')), 200), ''), v_reason,
          coalesce(p_is_active, true), v_actor.email, v_actor.email)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 10) Destinatário do aviso diário (admin): com id edita; sem id cria
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_recipient(p_payload jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_channels text[];
  v_search_ids uuid[];
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  begin
    v_channels := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(
                    coalesce(p_payload->'channels', '[]'::jsonb)) x), '{}');
    v_search_ids := coalesce((select array_agg(distinct x::uuid) from jsonb_array_elements_text(
                      coalesce(p_payload->'search_ids', '[]'::jsonb)) x), '{}');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;

  begin
    if p_payload ? 'id' then
      update public.screening_recipients set
        name = btrim(p_payload->>'name'),
        email = nullif(lower(btrim(coalesce(p_payload->>'email', ''))), ''),
        slack_id = nullif(upper(btrim(coalesce(p_payload->>'slack_id', ''))), ''),
        channels = v_channels,
        search_ids = v_search_ids,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_actor.email
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_recipients (name, email, slack_id, channels, search_ids, is_active, updated_by)
      values (btrim(p_payload->>'name'), nullif(lower(btrim(coalesce(p_payload->>'email', ''))), ''),
              nullif(upper(btrim(coalesce(p_payload->>'slack_id', ''))), ''), v_channels, v_search_ids,
              coalesce((p_payload->>'is_active')::boolean, true), v_actor.email)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'email_in_use');
    when check_violation or not_null_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 11) Oportunidades perdidas: lotes fora dos filtros vistos nos últimos p_days dias
-- -----------------------------------------------------------------------------
-- Conta também os já encerrados (hidden): a oportunidade foi perdida do mesmo jeito.
-- by_manager.is_allowed = o agente já está liberado (ativo) na busca.
create or replace function public.get_screening_lost_opportunities(
  p_search_id uuid default null,
  p_days integer default 30
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  return jsonb_build_object(
    'ok', true,
    'since', v_since,
    'by_reason', coalesce((
      select jsonb_object_agg(r.reason, r.n) from (
        select unnest(o.exclusion_reasons) as reason, count(*) as n
          from public.screening_offers o
         where o.status = 'excluded' and o.first_seen_at >= v_since
           and (p_search_id is null or o.search_id = p_search_id)
         group by 1) r), '{}'::jsonb),
    'by_manager', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_id', g.search_id, 'manager_id', g.manager_id, 'manager_name', g.manager_name,
        'offers', g.n, 'total_value', g.total_value,
        'is_allowed', exists (select 1 from public.screening_managers m
                              where m.search_id = g.search_id and m.manager_id = g.manager_id and m.is_active))
        order by g.n desc, g.manager_name)
      from (
        select o.search_id, o.manager_id, max(o.manager_name) as manager_name, count(*) as n,
               sum(o.offer_value) as total_value
          from public.screening_offers o
         where o.status = 'excluded' and 'manager_not_allowed' = any (o.exclusion_reasons)
           and o.first_seen_at >= v_since and (p_search_id is null or o.search_id = p_search_id)
         group by o.search_id, o.manager_id) g), '[]'::jsonb),
    'by_seller', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_id', g.search_id, 'seller_id', g.seller_id, 'seller_name', g.seller_name,
        'offers', g.n, 'total_value', g.total_value)
        order by g.n desc, g.seller_name)
      from (
        select o.search_id, o.seller_id, max(o.seller_name) as seller_name, count(*) as n,
               sum(o.offer_value) as total_value
          from public.screening_offers o
         where o.status = 'excluded' and 'seller_blocked' = any (o.exclusion_reasons)
           and o.first_seen_at >= v_since and (p_search_id is null or o.search_id = p_search_id)
         group by o.search_id, o.seller_id) g), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 12) Usuários do Screening (admin do backoffice)
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_users()
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'users', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'name', u.name, 'sbx_login', u.sbx_login, 'role', u.role,
      'is_active', u.is_active, 'granted_by', u.granted_by, 'granted_at', u.granted_at,
      'updated_at', u.updated_at, 'updated_by', u.updated_by) order by lower(u.email))
    from public.screening_users u), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 13) Concede / altera acesso (admin do backoffice): com id edita; sem id cria
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_user(p_payload jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_admin text := lower(auth.jwt() ->> 'email');
  v_id uuid;
  v_email text;
  v_role text;
  v_login text;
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

  begin
    if p_payload ? 'id' then
      update public.screening_users set
        email = v_email,
        name = nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''),
        sbx_login = v_login,
        role = v_role,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_admin
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_users (email, name, sbx_login, role, is_active, granted_by, updated_by)
      values (v_email, nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''), v_login, v_role,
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
$$;

-- -----------------------------------------------------------------------------
-- Permissões: só authenticated (cada função confere a pessoa) e service_role
-- -----------------------------------------------------------------------------
revoke execute on function public.current_screening_actor() from public, anon;
revoke execute on function public.get_screening_session() from public, anon;
revoke execute on function public.get_screening_offers(uuid, text, integer, integer) from public, anon;
revoke execute on function public.save_screening_offer_review(uuid, text, text) from public, anon;
revoke execute on function public.get_screening_runs(integer) from public, anon;
revoke execute on function public.get_screening_config() from public, anon;
revoke execute on function public.save_screening_search(jsonb) from public, anon;
revoke execute on function public.save_screening_manager(uuid, bigint, text, boolean) from public, anon;
revoke execute on function public.save_screening_blocked_seller(uuid, text, text, text, boolean) from public, anon;
revoke execute on function public.save_screening_recipient(jsonb) from public, anon;
revoke execute on function public.get_screening_lost_opportunities(uuid, integer) from public, anon;
revoke execute on function public.get_screening_users() from public, anon;
revoke execute on function public.save_screening_user(jsonb) from public, anon;

grant execute on function public.current_screening_actor() to authenticated, service_role;
grant execute on function public.get_screening_session() to authenticated, service_role;
grant execute on function public.get_screening_offers(uuid, text, integer, integer) to authenticated, service_role;
grant execute on function public.save_screening_offer_review(uuid, text, text) to authenticated, service_role;
grant execute on function public.get_screening_runs(integer) to authenticated, service_role;
grant execute on function public.get_screening_config() to authenticated, service_role;
grant execute on function public.save_screening_search(jsonb) to authenticated, service_role;
grant execute on function public.save_screening_manager(uuid, bigint, text, boolean) to authenticated, service_role;
grant execute on function public.save_screening_blocked_seller(uuid, text, text, text, boolean) to authenticated, service_role;
grant execute on function public.save_screening_recipient(jsonb) to authenticated, service_role;
grant execute on function public.get_screening_lost_opportunities(uuid, integer) to authenticated, service_role;
grant execute on function public.get_screening_users() to authenticated, service_role;
grant execute on function public.save_screening_user(jsonb) to authenticated, service_role;

comment on function public.current_screening_actor() is
  'Screening: e-mail, nome e perfil de quem chama (sessão Google + ativo em screening_users). Vazio = sem acesso.';
comment on function public.get_screening_session() is
  'Screening: sessão do módulo /screening (mesmo molde de get_backoffice_session).';
comment on function public.get_screening_offers(uuid, text, integer, integer) is
  'Screening: cards por busca e situação (só completos e não escondidos), com contagens por situação.';
comment on function public.save_screening_offer_review(uuid, text, text) is
  'Screening: aprovar, negar (motivo obrigatório) ou voltar para pré-selecionado. Só manager e admin; grava screening_offer_updates.';
comment on function public.get_screening_runs(integer) is
  'Screening: últimas execuções da busca.';
comment on function public.get_screening_config() is
  'Screening: buscas (com agentes e vendedores bloqueados) e destinatários.';
comment on function public.save_screening_search(jsonb) is
  'Screening: cria ou edita busca. Só admin do Screening.';
comment on function public.save_screening_manager(uuid, bigint, text, boolean) is
  'Screening: agente aceito na busca (liga/desliga). Só admin do Screening.';
comment on function public.save_screening_blocked_seller(uuid, text, text, text, boolean) is
  'Screening: vendedor bloqueado na busca (motivo obrigatório no bloqueio novo). Só admin do Screening.';
comment on function public.save_screening_recipient(jsonb) is
  'Screening: destinatário do aviso diário (e-mail e/ou Slack). Só admin do Screening.';
comment on function public.get_screening_lost_opportunities(uuid, integer) is
  'Screening: lotes fora dos filtros nos últimos dias, por motivo, agente e vendedor.';
comment on function public.get_screening_users() is
  'Screening: usuários do módulo. Só admin do backoffice.';
comment on function public.save_screening_user(jsonb) is
  'Screening: concede ou altera acesso ao módulo. Só admin do backoffice.';

commit;
