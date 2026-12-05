-- =============================================================================
-- Screening: alertas por e-mail no usuário e fim da tabela screening_recipients
--
-- 1) screening_users ganha email_alerts (depois de role): quais seções do e-mail diário a pessoa recebe.
--    new_preselected = pré-selecionados novos; open_preselected = pré-selecionados que já existiam;
--    new_excluded = novos fora dos filtros, por motivo. Vazio = não recebe. Quem já existe fica com os três.
--    Coluna no meio: a tabela é recriada (cria _new, copia, troca, refaz restrições, índices, trigger,
--    RLS, permissões e comentário). Nenhuma FK aponta para screening_users.
-- 2) get_screening_users / save_screening_user leem e gravam email_alerts.
-- 3) get_screening_daily_digest: recipients = [{ email, alerts }] dos usuários ativos com algum alerta.
-- 4) screening_recipients sai (nunca foi usada): tabela, save_screening_recipient e o bloco
--    "recipients" da get_screening_config.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) screening_users com email_alerts
-- -----------------------------------------------------------------------------
create table public.screening_users_new (
  id uuid not null default gen_random_uuid(),
  email text not null,
  name text,
  sbx_login text,
  role text not null default 'viewer',
  email_alerts text[] not null default array['new_preselected', 'open_preselected', 'new_excluded'],
  is_active boolean not null default true,
  granted_by text,
  granted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.screening_users_new
  (id, email, name, sbx_login, role, email_alerts, is_active, granted_by, granted_at, created_at, updated_at, updated_by)
select id, email, name, sbx_login, role, array['new_preselected', 'open_preselected', 'new_excluded'], is_active,
       granted_by, granted_at, created_at, updated_at, updated_by
  from public.screening_users;

drop table public.screening_users;
alter table public.screening_users_new rename to screening_users;

alter table public.screening_users
  add constraint screening_users_pkey primary key (id),
  add constraint screening_users_email_check check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add constraint screening_users_role_check check (role = any (array['viewer'::text, 'manager'::text, 'admin'::text])),
  add constraint screening_users_email_alerts_check
    check (email_alerts <@ array['new_preselected'::text, 'open_preselected'::text, 'new_excluded'::text]);

create unique index screening_users_email_key
  on public.screening_users using btree (lower(email));
create unique index screening_users_sbx_login_key
  on public.screening_users using btree (lower(sbx_login)) where sbx_login is not null;

create trigger trg_updated_at_screening_users
  before update on public.screening_users
  for each row execute function public.handle_updated_at();

alter table public.screening_users enable row level security;
create policy "Sem_Acesso_Direto" on public.screening_users
  as restrictive for all to anon, authenticated using (false) with check (false);
revoke all on public.screening_users from public, anon, authenticated;
grant all on public.screening_users to service_role;

comment on table public.screening_users is
  'Screening: quem acessa o módulo /screening e com que perfil, pelo e-mail da conta do SSO do backoffice. viewer = vê lista, alertas e configuração; manager = também aprova e nega; admin = também edita buscas, agentes e vendedores bloqueados. O acesso vale só por estar ativo aqui (independe de backoffice_users). A liberação é dada pelo admin no backoffice. sbx_login (opcional) = login da Superbid da pessoa: mostra o link do Screening no menu do avatar do site (has_screening_access). email_alerts = seções do e-mail diário que a pessoa recebe (vazio = não recebe).';
comment on column public.screening_users.email_alerts is
  'Seções do e-mail diário: new_preselected (pré-selecionados novos), open_preselected (pré-selecionados que já existiam), new_excluded (novos fora dos filtros, por motivo). Vazio = não recebe.';

-- -----------------------------------------------------------------------------
-- 2) Usuários do Screening (admin do backoffice)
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
      'email_alerts', to_jsonb(u.email_alerts), 'is_active', u.is_active, 'granted_by', u.granted_by,
      'granted_at', u.granted_at, 'updated_at', u.updated_at, 'updated_by', u.updated_by) order by lower(u.email))
    from public.screening_users u), '[]'::jsonb));
end;
$$;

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
  v_alerts text[];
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
  -- Alertas: sem a chave, mantém (edição) ou usa os três (cadastro)
  if p_payload ? 'email_alerts' then
    if jsonb_typeof(p_payload->'email_alerts') <> 'array' then
      return jsonb_build_object('ok', false, 'error', 'invalid_alerts');
    end if;
    v_alerts := coalesce((select array_agg(distinct x order by x) from jsonb_array_elements_text(p_payload->'email_alerts') x), '{}');
    if not (v_alerts <@ array['new_preselected', 'open_preselected', 'new_excluded']) then
      return jsonb_build_object('ok', false, 'error', 'invalid_alerts');
    end if;
  end if;

  begin
    if p_payload ? 'id' then
      update public.screening_users set
        email = v_email,
        name = nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''),
        sbx_login = v_login,
        role = v_role,
        email_alerts = coalesce(v_alerts, email_alerts),
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_admin
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_users (email, name, sbx_login, role, email_alerts, is_active, granted_by, updated_by)
      values (v_email, nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''), v_login, v_role,
              coalesce(v_alerts, array['new_preselected', 'open_preselected', 'new_excluded']),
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
-- 3) Dados do e-mail diário: destinatários com os alertas de cada um
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_daily_digest(p_run_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'run_id', v_run.id,
    'started_at', v_run.started_at,
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('email', lower(u.email), 'alerts', to_jsonb(u.email_alerts)) order by lower(u.email))
        from public.screening_users u where u.is_active and cardinality(u.email_alerts) > 0), '[]'::jsonb),
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_key', s.search_key,
        'name', s.name,
        'new_preselected', coalesce((
          select jsonb_agg(c.card order by c.v desc nulls last) from (
            select public.screening_digest_card(o) as card, o.offer_value as v
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'preselected' and o.data_complete
               and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
               and o.first_seen_at >= v_run.started_at
             order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
        'new_preselected_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at >= v_run.started_at),
        'open_preselected', coalesce((
          select jsonb_agg(c.card order by c.v desc nulls last) from (
            select public.screening_digest_card(o) as card, o.offer_value as v
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'preselected' and o.data_complete
               and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
               and o.first_seen_at < v_run.started_at
             order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
        'open_preselected_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at < v_run.started_at),
        'new_excluded', coalesce((
          select jsonb_object_agg(r.reason, r.n) from (
            select unnest(o.exclusion_reasons) as reason, count(*) as n
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_run.started_at
             group by 1) r), '{}'::jsonb),
        'new_excluded_total', (
          select count(*) from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_run.started_at),
        'excluded_sample', coalesce((
          select jsonb_agg(c.card order by c.v desc nulls last) from (
            select public.screening_digest_card(o) as card, o.offer_value as v
              from public.screening_offers o
             where o.search_id = s.id and o.status = 'excluded' and o.data_complete
               and o.first_seen_at >= v_run.started_at
             order by o.offer_value desc nulls last limit 10) c), '[]'::jsonb)
      ) order by s.name)
      from public.screening_searches s where s.is_active), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 4) Fim da screening_recipients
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
        'financing_keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc where oc.home_key = s.search_key and nullif(btrim(oc.offer_query_keyword), '') is not null), 'max_age_years', s.max_age_years,
        'max_mileage_km', s.max_mileage_km, 'min_offer_value', s.min_offer_value, 'max_damaged_items', s.max_damaged_items, 'exclude_bad_engine', s.exclude_bad_engine,
        'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids), 'alert_terms', to_jsonb(s.alert_terms), 'exclusion_terms', to_jsonb(s.exclusion_terms),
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
      from public.screening_searches s), '[]'::jsonb)
  );
end;
$$;

drop function if exists public.save_screening_recipient(jsonb);
drop table if exists public.screening_recipients;

comment on function public.get_screening_config() is
  'Screening: buscas (com agentes e vendedores bloqueados).';
comment on function public.get_screening_daily_digest(uuid) is
  'Screening: dados do e-mail diário da busca agendada (destinatários = usuários ativos com email_alerts; por busca: pré-selecionados novos e existentes, novos fora dos filtros por motivo).';

commit;
