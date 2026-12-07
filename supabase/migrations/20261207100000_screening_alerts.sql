-- =============================================================================
-- Screening: destinatários e e-mail diário configurável por pessoa (tela Alertas)
--
-- 1) screening_valid_email_alerts(jsonb), screening_default_email_alerts(), screening_parse_send_days(jsonb)
--    e screening_parse_search_ids(jsonb): validação e padrão dos campos de envio.
-- 2) screening_users recriada com os campos de envio: email_enabled, email_alerts (jsonb), search_ids,
--    send_days e last_digest_sent_at. Quem já existe fica com o e-mail de hoje (conversão abaixo).
-- 3) screening_recipients (volta): quem recebe o e-mail diário sem ter acesso ao módulo.
-- 4) Telas (só admin do backoffice): get/save_screening_users e get/save_screening_recipient(s).
-- 5) screening_digest_card: o card do e-mail com tudo que o card da tela mostra.
-- 6) E-mail diário (só db_edge_worker e service_role): get_screening_daily_digest (quem recebe, com
--    dias, buscas e janela), get_screening_digest_sections (as seções de uma janela) e
--    mark_screening_digest_sent (grava o último envio).
-- Não recria is_current_user_backoffice_admin() nem current_screening_actor(): só chama (o mesmo SQL
-- serve em homol, SAML, e em DEV, Google).
--
-- Rodar inteiro no SQL Editor (um ambiente por vez). Tudo numa transação.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) Validação e padrão dos campos de envio
-- -----------------------------------------------------------------------------

-- Alertas: objeto com as 8 chaves fixas. Lote = {"format":"total"} ou {"format":"cards","limit":5|10|20|30};
-- avisos (run_failed, run_no_changes) = {}. Chave ausente = alerta desligado.
create or replace function public.screening_valid_email_alerts(p jsonb)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_typeof(p) = 'object', false) and not exists (
    select 1 from jsonb_each(p) e
     where not (
       (e.key in ('run_failed', 'run_no_changes') and e.value = '{}'::jsonb)
       or (e.key in ('new_preselected', 'open_preselected', 'new_excluded', 'enabled_new', 'enabled_error', 'enabled_all')
           and (e.value = '{"format": "total"}'::jsonb
                or (jsonb_typeof(e.value) = 'object'
                    and e.value->>'format' = 'cards'
                    and (select count(*) from jsonb_object_keys(e.value)) = 2
                    and e.value->'limit' = any (array['5', '10', '20', '30']::jsonb[]))))
     )
  );
$$;

-- Padrão de cadastro novo: os 8 alertas ligados, os de lote com fotos (30)
create or replace function public.screening_default_email_alerts()
returns jsonb
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select '{"new_preselected": {"format": "cards", "limit": 30}, "open_preselected": {"format": "cards", "limit": 30},
           "new_excluded": {"format": "cards", "limit": 30}, "enabled_new": {"format": "cards", "limit": 30},
           "enabled_error": {"format": "cards", "limit": 30}, "enabled_all": {"format": "cards", "limit": 30},
           "run_failed": {}, "run_no_changes": {}}'::jsonb;
$$;

-- Dias de envio (ISO: 1 = seg … 7 = dom) vindos da tela: array de 1 a 7, sem repetir e em ordem.
-- Inválido ou vazio = null (quem chama devolve invalid_days).
create or replace function public.screening_parse_send_days(p jsonb)
returns smallint[]
language plpgsql
immutable
set search_path to 'public', 'pg_temp'
as $$
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then
    return null;
  end if;
  if exists (select 1 from jsonb_array_elements(p) x where x::text !~ '^[1-7]$') then
    return null;
  end if;
  return (select array_agg(distinct x::text::smallint order by x::text::smallint) from jsonb_array_elements(p) x);
end;
$$;

-- Buscas escolhidas vindas da tela: array de uuids que existem em screening_searches (vazio = todas).
-- Inválido = null (quem chama devolve invalid_searches). Array não aceita FK: a validação fica aqui.
create or replace function public.screening_parse_search_ids(p jsonb)
returns uuid[]
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $$
declare
  v_ids uuid[];
begin
  if p is null or jsonb_typeof(p) <> 'array' then
    return null;
  end if;
  if exists (select 1 from jsonb_array_elements(p) x
              where jsonb_typeof(x) <> 'string'
                 or x #>> '{}' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    return null;
  end if;
  v_ids := coalesce((select array_agg(distinct (x #>> '{}')::uuid order by (x #>> '{}')::uuid) from jsonb_array_elements(p) x), '{}');
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from public.screening_searches s where s.id = i)) then
    return null;
  end if;
  return v_ids;
end;
$$;

revoke execute on function public.screening_valid_email_alerts(jsonb) from public, anon;
revoke execute on function public.screening_default_email_alerts() from public, anon;
revoke execute on function public.screening_parse_send_days(jsonb) from public, anon, authenticated;
revoke execute on function public.screening_parse_search_ids(jsonb) from public, anon, authenticated;
-- Validação e padrão entram na check e no default das tabelas: quem grava precisa executar
grant execute on function public.screening_valid_email_alerts(jsonb) to authenticated, service_role;
grant execute on function public.screening_default_email_alerts() to authenticated, service_role;
grant execute on function public.screening_parse_send_days(jsonb) to service_role;
grant execute on function public.screening_parse_search_ids(jsonb) to service_role;

comment on function public.screening_valid_email_alerts(jsonb) is
  'Screening: true se email_alerts é válido. Chaves: new_preselected, open_preselected, new_excluded, enabled_new, enabled_error, enabled_all ({"format":"total"} ou {"format":"cards","limit":5|10|20|30}); run_failed e run_no_changes ({}). Chave ausente = desligado.';
comment on function public.screening_default_email_alerts() is
  'Screening: email_alerts de cadastro novo (os 8 alertas, os de lote com fotos, 30 cards).';
comment on function public.screening_parse_send_days(jsonb) is
  'Screening: dias de envio da tela (ISO 1 = seg … 7 = dom) → smallint[] sem repetir e em ordem; null se inválido ou vazio.';
comment on function public.screening_parse_search_ids(jsonb) is
  'Screening: buscas da tela → uuid[] (vazio = todas); null se algum id não for uuid ou não existir em screening_searches.';

-- -----------------------------------------------------------------------------
-- 2) screening_users com os campos de envio
-- -----------------------------------------------------------------------------
-- Colunas na ordem lógica: a tabela é recriada (mesmo molde da 20261205220011). Nenhuma FK aponta
-- para screening_users.
create table public.screening_users_new (
  id uuid not null default gen_random_uuid(),
  email text not null,
  name text,
  sbx_login text,
  role text not null default 'viewer',
  email_enabled boolean not null default true,
  email_alerts jsonb not null default public.screening_default_email_alerts(),
  search_ids uuid[] not null default '{}',
  send_days smallint[] not null default '{1,2,3,4,5,6,7}',
  last_digest_sent_at timestamptz,
  is_active boolean not null default true,
  granted_by text,
  granted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);

revoke all on public.screening_users_new from public, anon, authenticated;
grant all on public.screening_users_new to service_role;
alter table public.screening_users_new enable row level security;
create policy "Sem_Acesso_Direto" on public.screening_users_new
  as restrictive for all to anon, authenticated using (false) with check (false);

-- Conversão: cada seção marcada vira "com fotos, 30"; quem recebia algo ganha também os Habilitados
-- (novos e com erro com fotos; o total por busca só o total, como a linha "Habilitados:" de hoje)
-- e os avisos de falha e de sem alterações, que já iam para todos. Array vazio continua sem receber.
insert into public.screening_users_new
  (id, email, name, sbx_login, role, email_enabled, email_alerts, search_ids, send_days, is_active,
   granted_by, granted_at, created_at, updated_at, updated_by)
select u.id, u.email, u.name, u.sbx_login, u.role, true,
       case when cardinality(u.email_alerts) = 0 then '{}'::jsonb else
         coalesce((select jsonb_object_agg(a, '{"format": "cards", "limit": 30}'::jsonb) from unnest(u.email_alerts) a), '{}'::jsonb)
         || '{"enabled_new": {"format": "cards", "limit": 30}, "enabled_error": {"format": "cards", "limit": 30},
              "enabled_all": {"format": "total"}, "run_failed": {}, "run_no_changes": {}}'::jsonb
       end,
       '{}', '{1,2,3,4,5,6,7}', u.is_active, u.granted_by, u.granted_at, u.created_at, u.updated_at, u.updated_by
  from public.screening_users u;

drop table public.screening_users;
alter table public.screening_users_new rename to screening_users;

alter table public.screening_users
  add constraint screening_users_pkey primary key (id),
  add constraint screening_users_email_check check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add constraint screening_users_role_check check (role = any (array['viewer'::text, 'manager'::text, 'admin'::text])),
  add constraint screening_users_email_alerts_check check (public.screening_valid_email_alerts(email_alerts)),
  add constraint screening_users_send_days_check
    check (cardinality(send_days) between 1 and 7 and send_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]);

create unique index screening_users_email_key
  on public.screening_users using btree (lower(email));
create unique index screening_users_sbx_login_key
  on public.screening_users using btree (lower(sbx_login)) where sbx_login is not null;

create trigger trg_updated_at_screening_users
  before update on public.screening_users
  for each row execute function public.handle_updated_at();

comment on table public.screening_users is
  'Screening: quem acessa o módulo /backoffice/screening e com que perfil, pelo e-mail da conta do SSO do backoffice. viewer = vê lista, alertas e configuração; manager = também aprova e nega; admin = também edita buscas, agentes e vendedores bloqueados. O acesso vale só por estar ativo aqui (independe de backoffice_users). A liberação é dada pelo admin no backoffice. sbx_login (opcional) = login da Superbid da pessoa: mostra o link do Screening no menu do avatar do site (has_screening_access). E-mail diário: email_enabled liga/desliga o envio (sem mexer no acesso nem na configuração); email_alerts, search_ids e send_days dizem o que, de quais buscas e em que dias recebe; last_digest_sent_at marca a janela dos "novos".';
comment on column public.screening_users.email_enabled is
  'Recebe o e-mail diário (true/false). Independe de is_active (acesso ao módulo) e mantém a configuração de envio quando desligado.';
comment on column public.screening_users.email_alerts is
  'Alertas do e-mail diário (jsonb, validado por screening_valid_email_alerts). Chave ausente = desligado; {} = não recebe.';
comment on column public.screening_users.search_ids is
  'Buscas do e-mail diário (screening_searches.id). Vazio = todas. Sem FK (array): o save valida; o e-mail ignora id que não existe mais ou busca inativa.';
comment on column public.screening_users.send_days is
  'Dias de envio do resumo (ISO: 1 = seg … 7 = dom), no fuso de Brasília. O aviso de falha sai todo dia.';
comment on column public.screening_users.last_digest_sent_at is
  'Último resumo enviado (generated_at da digest). "Novos" contam a partir daqui; nulo = desde o início da execução.';

-- -----------------------------------------------------------------------------
-- 3) screening_recipients: e-mail diário sem acesso ao módulo
-- -----------------------------------------------------------------------------
create table public.screening_recipients (
  id uuid not null default gen_random_uuid(),
  name text not null,
  email text not null,
  note text,
  email_alerts jsonb not null default public.screening_default_email_alerts(),
  search_ids uuid[] not null default '{}',
  send_days smallint[] not null default '{1,2,3,4,5}',
  last_digest_sent_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  constraint screening_recipients_pkey primary key (id),
  constraint screening_recipients_name_check check (length(btrim(name)) between 1 and 120),
  constraint screening_recipients_email_check check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint screening_recipients_note_check check (note is null or length(note) <= 500),
  constraint screening_recipients_email_alerts_check check (public.screening_valid_email_alerts(email_alerts)),
  constraint screening_recipients_send_days_check
    check (cardinality(send_days) between 1 and 7 and send_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[])
);

create unique index screening_recipients_email_key
  on public.screening_recipients using btree (lower(email));

create trigger trg_updated_at_screening_recipients
  before update on public.screening_recipients
  for each row execute function public.handle_updated_at();

revoke all on public.screening_recipients from public, anon, authenticated;
grant all on public.screening_recipients to service_role;
alter table public.screening_recipients enable row level security;
create policy "Sem_Acesso_Direto" on public.screening_recipients
  as restrictive for all to anon, authenticated using (false) with check (false);

comment on table public.screening_recipients is
  'Screening: quem recebe o e-mail diário sem ter acesso ao módulo (gestores, listas de e-mail). Cadastro na tela Backoffice › Screening › Alertas (só admin do backoffice). Sem exclusão: desativar com is_active = false. Mesmo e-mail aqui e em screening_users = um e-mail só, com os alertas somados.';
comment on column public.screening_recipients.name is 'Nome de quem recebe (1 a 120 caracteres).';
comment on column public.screening_recipients.email is 'E-mail (único, sem diferenciar maiúsculas).';
comment on column public.screening_recipients.note is 'Observação livre (até 500 caracteres).';
comment on column public.screening_recipients.email_alerts is
  'Alertas do e-mail diário (jsonb, validado por screening_valid_email_alerts). Chave ausente = desligado.';
comment on column public.screening_recipients.search_ids is
  'Buscas do e-mail diário (screening_searches.id). Vazio = todas. Sem FK (array): o save valida; o e-mail ignora id que não existe mais ou busca inativa.';
comment on column public.screening_recipients.send_days is
  'Dias de envio do resumo (ISO: 1 = seg … 7 = dom), no fuso de Brasília. O aviso de falha sai todo dia.';
comment on column public.screening_recipients.last_digest_sent_at is
  'Último resumo enviado (generated_at da digest). "Novos" contam a partir daqui; nulo = desde o início da execução.';
comment on column public.screening_recipients.is_active is 'Recebe o e-mail diário (false = desativado, mantém a configuração).';

-- -----------------------------------------------------------------------------
-- 4) Telas: usuários e destinatários (só admin do backoffice)
-- -----------------------------------------------------------------------------

-- Buscas para o seletor das telas
create or replace function public.screening_search_options()
returns jsonb
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'search_key', s.search_key, 'name', s.name, 'is_active', s.is_active)
                            order by s.is_active desc, s.name), '[]'::jsonb)
    from public.screening_searches s;
$$;
revoke execute on function public.screening_search_options() from public, anon, authenticated;
comment on function public.screening_search_options() is
  'Screening: buscas ({id, search_key, name, is_active}) para o seletor de envio das telas Usuários e Alertas. Só chamada por funções security definer.';

create or replace function public.get_screening_users()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'searches', public.screening_search_options(), 'users', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'name', u.name, 'sbx_login', u.sbx_login, 'role', u.role,
      'email_enabled', u.email_enabled, 'email_alerts', u.email_alerts, 'search_ids', to_jsonb(u.search_ids),
      'send_days', to_jsonb(u.send_days), 'last_digest_sent_at', u.last_digest_sent_at,
      'is_active', u.is_active, 'granted_by', u.granted_by, 'granted_at', u.granted_at,
      'updated_at', u.updated_at, 'updated_by', u.updated_by) order by lower(u.email))
    from public.screening_users u), '[]'::jsonb));
end;
$$;

create or replace function public.save_screening_user(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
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
$$;

create or replace function public.get_screening_recipients()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'searches', public.screening_search_options(), 'recipients', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'email', r.email, 'note', r.note, 'email_alerts', r.email_alerts,
      'search_ids', to_jsonb(r.search_ids), 'send_days', to_jsonb(r.send_days),
      'last_digest_sent_at', r.last_digest_sent_at, 'is_active', r.is_active,
      'created_at', r.created_at, 'updated_at', r.updated_at, 'created_by', r.created_by,
      'updated_by', r.updated_by) order by lower(r.email))
    from public.screening_recipients r), '[]'::jsonb));
end;
$$;

create or replace function public.save_screening_recipient(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_admin text := lower(auth.jwt() ->> 'email');
  v_id uuid;
  v_name text;
  v_email text;
  v_note text;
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
  v_name := btrim(coalesce(p_payload->>'name', ''));
  v_email := lower(btrim(coalesce(p_payload->>'email', '')));
  v_note := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  if length(v_name) not between 1 and 120 then
    return jsonb_build_object('ok', false, 'error', 'invalid_name');
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_note');
  end if;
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
    if p_payload ? 'id' then
      update public.screening_recipients set
        name = v_name,
        email = v_email,
        note = case when p_payload ? 'note' then v_note else note end,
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
      insert into public.screening_recipients
        (name, email, note, email_alerts, search_ids, send_days, is_active, created_by, updated_by)
      values (v_name, v_email, v_note, coalesce(v_alerts, public.screening_default_email_alerts()),
              coalesce(v_searches, '{}'), coalesce(v_days, '{1,2,3,4,5}'),
              coalesce((p_payload->>'is_active')::boolean, true), v_admin, v_admin)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'email_in_use');
    when invalid_text_representation or check_violation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke execute on function public.get_screening_users() from public, anon;
revoke execute on function public.save_screening_user(jsonb) from public, anon;
revoke execute on function public.get_screening_recipients() from public, anon;
revoke execute on function public.save_screening_recipient(jsonb) from public, anon;
grant execute on function public.get_screening_users() to authenticated, service_role;
grant execute on function public.save_screening_user(jsonb) to authenticated, service_role;
grant execute on function public.get_screening_recipients() to authenticated, service_role;
grant execute on function public.save_screening_recipient(jsonb) to authenticated, service_role;

comment on function public.get_screening_users() is
  'Screening › Usuários (só admin do backoffice): { ok, users[], searches[] } com os campos de envio do e-mail diário.';
comment on function public.save_screening_user(jsonb) is
  'Screening › Usuários (só admin do backoffice): cria (sem id) ou edita. Payload: { id?, email, name?, sbx_login?, role, email_enabled?, email_alerts?, search_ids?, send_days?, is_active? }; chave ausente mantém o valor (edição) ou usa o padrão (cadastro). Erros: forbidden, invalid_payload, invalid_email, invalid_role, invalid_sbx_login, invalid_alerts, invalid_days, invalid_searches, email_in_use, sbx_login_in_use, not_found.';
comment on function public.get_screening_recipients() is
  'Screening › Alertas (só admin do backoffice): { ok, recipients[], searches[] }.';
comment on function public.save_screening_recipient(jsonb) is
  'Screening › Alertas (só admin do backoffice): cria (sem id) ou edita um destinatário. Payload: { id?, name, email, note?, email_alerts?, search_ids?, send_days?, is_active? }. Sem exclusão (desativar). Erros: forbidden, invalid_payload, invalid_name, invalid_email, invalid_note, invalid_alerts, invalid_days, invalid_searches, email_in_use, not_found.';

-- -----------------------------------------------------------------------------
-- 5) Card do e-mail: os mesmos campos do card da tela (ScreeningOfferRow), sem botões
-- -----------------------------------------------------------------------------
create or replace function public.screening_digest_card(o public.screening_offers)
returns jsonb
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select jsonb_build_object(
    'offer_id', o.offer_id,
    'status', o.status,
    'lot_number', o.offer_data->'offer'->>'lot_number',
    'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
    -- modalidade (mesma regra de getOfferCategory) e encerramento ("Encerra dd/mm hh:mm")
    'is_shopping', (o.offer_data->'offer'->>'is_shopping')::boolean,
    'offer_type_id', o.offer_data->'offer'->'offer_type_id',
    'modality_id', o.offer_data->'event'->'modality_id',
    'modality_desc', o.offer_data->'event'->>'modality_desc',
    'event_end_date', o.offer_data->'event'->>'event_end_date',
    'end_date', o.end_date,
    'search_name', s.name,
    'subcategory_name', o.subcategory_name,
    'manufacture_year', o.manufacture_year,
    'model_year', o.model_year,
    'visits', o.visits,
    'city', coalesce(nullif(o.offer_data->'offer'->'location'->>'city', ''), o.city),
    'state', coalesce(nullif(o.offer_data->'offer'->'location'->>'state', ''), o.state),
    'capital_distance_km', o.capital_distance_km,
    'seller_name', coalesce(o.offer_data->'seller'->>'trade_name', o.seller_name),
    'event_id', o.event_id,
    'event_description', o.event_description,
    'offer_value', o.offer_value,
    'price_formatted', o.offer_data->'offer'->>'price_formatted',
    -- FIPE só nas buscas com FIPE (isFipeSearch: fipe_vehicle_type), como a FipeLine
    'fipe_search', s.fipe_vehicle_type is not null,
    'fipe_status', o.fipe_status,
    'fipe_code', o.fipe_code,
    'fipe_value', o.fipe_value,
    'fipe_percent', case when o.fipe_value > 0 and o.offer_value is not null
                         then round(o.offer_value / o.fipe_value * 100) end,
    'fipe_min_percent', s.min_fipe_percent,
    'manager_name', o.manager_name,
    'mileage_km', o.mileage_km,
    'photo', (select p->>'link' from jsonb_array_elements(coalesce(o.offer_data->'offer'->'photos', '[]'::jsonb)) p
               order by (p->>'highlight')::boolean desc nulls last limit 1),
    'exclusion_reasons', to_jsonb(o.exclusion_reasons),
    'matched_terms', to_jsonb(o.matched_terms),
    -- "Falta: …" do Habilitado com erro
    'missing', case when o.status = 'enabled_error' then coalesce(o.offer_data->'financing'->'missing', '[]'::jsonb) else '[]'::jsonb end
  )
  from public.screening_searches s
  where s.id = o.search_id;
$$;

-- -----------------------------------------------------------------------------
-- 6) E-mail diário (só db_edge_worker e service_role)
-- -----------------------------------------------------------------------------

-- Quem recebe nesta execução: usuários ativos com e-mail ligado e destinatários ativos, com algum alerta.
-- Mesmo e-mail nas duas origens = uma entrada (alertas somados: cards vence total e vale o maior limite;
-- buscas: união, vazia = todas; dias: união; since: o menor; ids: os dois, para gravar o envio).
create or replace function public.get_screening_daily_digest(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
  v_dow smallint;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;
  -- Dia da semana da execução no fuso de Brasília (ISO): o cálculo fica aqui para a edge não errar o fuso
  v_dow := extract(isodow from (v_run.started_at at time zone 'America/Sao_Paulo'))::smallint;
  return jsonb_build_object(
    'ok', true,
    'run_id', v_run.id,
    'started_at', v_run.started_at,
    'generated_at', now(),
    'run', jsonb_build_object(
      'status', v_run.status,
      'mode', v_run.mode,
      'started_at', v_run.started_at,
      'finished_at', v_run.finished_at,
      'error_message', v_run.error_message,
      'found', coalesce((v_run.counts->>'found')::integer, 0),
      'changes', coalesce((v_run.counts->>'new_offers')::integer, 0) + coalesce((v_run.counts->>'enabled')::integer, 0)
               + coalesce((v_run.counts->>'enabled_error')::integer, 0) + coalesce((v_run.counts->>'disabled')::integer, 0)
               + coalesce((v_run.counts->>'reopened')::integer, 0) + coalesce((v_run.counts->>'excluded')::integer, 0)
               + coalesce((v_run.counts->>'preselected')::integer, 0)),
    'recipients', coalesce((
      with people as (
        select 'user'::text as kind, u.id, lower(u.email) as email, u.name, u.email_alerts as alerts,
               u.search_ids, u.send_days, coalesce(u.last_digest_sent_at, v_run.started_at) as since
          from public.screening_users u
         where u.is_active and u.email_enabled and u.email_alerts <> '{}'::jsonb
        union all
        select 'recipient', r.id, lower(r.email), r.name, r.email_alerts,
               r.search_ids, r.send_days, coalesce(r.last_digest_sent_at, v_run.started_at)
          from public.screening_recipients r
         where r.is_active and r.email_alerts <> '{}'::jsonb
      ), merged as (
        select g.email,
               case when bool_or(g.kind = 'user') then 'user' else 'recipient' end as kind,
               (array_agg(g.name order by g.kind desc) filter (where g.name is not null))[1] as name,
               min(g.since) as since,
               jsonb_agg(jsonb_build_object('kind', g.kind, 'id', g.id) order by g.kind desc) as ids,
               bool_or(cardinality(g.search_ids) = 0) as all_searches
          from people g
         group by g.email
      )
      select jsonb_agg(jsonb_build_object(
               'kind', m.kind,
               'id', m.ids->0->>'id',
               'ids', m.ids,
               'email', m.email,
               'name', m.name,
               'alerts', x.alerts,
               'search_ids', to_jsonb(x.search_ids),
               'send_days', to_jsonb(x.send_days),
               'send_today', v_dow = any (x.send_days),
               'since', m.since) order by m.email)
        from merged m
        cross join lateral (
          select
            (select jsonb_object_agg(a.key, a.value) from (
               select distinct on (e.key) e.key, e.value
                 from people p, jsonb_each(p.alerts) e
                where p.email = m.email
                order by e.key, (e.value->>'format' = 'cards') desc nulls last,
                         coalesce((e.value->>'limit')::integer, 0) desc) a) as alerts,
            case when m.all_searches then '{}'::uuid[] else
              (select array_agg(distinct i order by i) from people p, unnest(p.search_ids) i where p.email = m.email) end as search_ids,
            (select array_agg(distinct d order by d) from people p, unnest(p.send_days) d where p.email = m.email) as send_days
        ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- As seções de uma janela (since) e de um conjunto de buscas (vazio = todas as ativas).
-- Listas com até 30 cards (maior valor primeiro); os totais em *_total.
create or replace function public.get_screening_digest_sections(p_run_id uuid, p_since timestamptz, p_search_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_since timestamptz;
begin
  if not exists (select 1 from public.screening_runs where id = p_run_id) then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;
  v_since := coalesce(p_since, (select started_at from public.screening_runs where id = p_run_id));
  return jsonb_build_object('ok', true, 'since', v_since, 'searches', coalesce((
    select jsonb_agg(jsonb_build_object(
      'search_key', s.search_key,
      'name', s.name,
      'new_preselected', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at >= v_since
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'new_preselected_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'preselected' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and o.first_seen_at >= v_since),
      'open_preselected', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at < v_since
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'open_preselected_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'preselected' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and o.first_seen_at < v_since),
      'new_excluded', coalesce((
        select jsonb_object_agg(r.reason, r.n) from (
          select unnest(o.exclusion_reasons) as reason, count(*) as n
            from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since
           group by 1) r), '{}'::jsonb),
      'new_excluded_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since),
      'excluded_sample', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.data_complete
             and o.first_seen_at >= v_since
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      -- Habilitados novos: Habilitado hoje e com registro de habilitação na janela (conta uma vez)
      'enabled_new', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and exists (select 1 from public.screening_offer_updates up
                          where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'enabled_new_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and exists (select 1 from public.screening_offer_updates up
                        where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)),
      -- Habilitados com erro: a lista inteira de hoje (abertos), com o "Falta: …" no card
      'enabled_error', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'enabled_error_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())),
      'enabled_all', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           order by o.offer_value desc nulls last limit 30) c), '[]'::jsonb),
      'enabled_all_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now()))
    ) order by s.name)
    from public.screening_searches s
    where s.is_active and (cardinality(coalesce(p_search_ids, '{}')) = 0 or s.id = any (p_search_ids))), '[]'::jsonb));
end;
$$;

-- Grava o envio (só a edge, depois de inserir na notification_outbox). p_sent_at = generated_at da digest,
-- para não perder o que entrou durante o envio. Nunca volta a data para trás.
create or replace function public.mark_screening_digest_sent(p_targets jsonb, p_sent_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_users integer;
  v_recipients integer;
begin
  if p_targets is null or jsonb_typeof(p_targets) <> 'array' or p_sent_at is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  update public.screening_users u set last_digest_sent_at = p_sent_at
   where u.id in (select (t->>'id')::uuid from jsonb_array_elements(p_targets) t where t->>'kind' = 'user')
     and (u.last_digest_sent_at is null or u.last_digest_sent_at < p_sent_at);
  get diagnostics v_users = row_count;
  update public.screening_recipients r set last_digest_sent_at = p_sent_at
   where r.id in (select (t->>'id')::uuid from jsonb_array_elements(p_targets) t where t->>'kind' = 'recipient')
     and (r.last_digest_sent_at is null or r.last_digest_sent_at < p_sent_at);
  get diagnostics v_recipients = row_count;
  return jsonb_build_object('ok', true, 'users', v_users, 'recipients', v_recipients);
exception
  when invalid_text_representation then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
end;
$$;

revoke execute on function public.get_screening_daily_digest(uuid) from public, anon, authenticated;
revoke execute on function public.get_screening_digest_sections(uuid, timestamptz, uuid[]) from public, anon, authenticated;
revoke execute on function public.mark_screening_digest_sent(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.get_screening_daily_digest(uuid) to db_edge_worker, service_role;
grant execute on function public.get_screening_digest_sections(uuid, timestamptz, uuid[]) to db_edge_worker, service_role;
grant execute on function public.mark_screening_digest_sent(jsonb, timestamptz) to db_edge_worker, service_role;

comment on function public.screening_digest_card(public.screening_offers) is
  'Screening: lote para o e-mail diário, com os campos do card da tela (modalidade, encerramento, lote, título, busca, subcategoria, ano, visitas, cidade/UF, distância, vendedor, evento, valor, FIPE, agente, km, foto, motivos, termos e "Falta").';
comment on function public.get_screening_daily_digest(uuid) is
  'Screening (e-mail diário, só db_edge_worker/service_role): { ok, run_id, started_at, generated_at, run{…}, recipients[{kind, id, ids[], email, name, alerts, search_ids, send_days, send_today, since}] }. Entram usuários ativos com email_enabled e destinatários ativos, com algum alerta; mesmo e-mail = uma entrada.';
comment on function public.get_screening_digest_sections(uuid, timestamptz, uuid[]) is
  'Screening (e-mail diário, só db_edge_worker/service_role): seções de uma janela (since) por busca ativa (p_search_ids vazio = todas): pré-selecionados novos e antigos, novos fora dos filtros (por motivo e cards), Habilitados novos, com erro e todos. Até 30 cards por lista; totais em *_total.';
comment on function public.mark_screening_digest_sent(jsonb, timestamptz) is
  'Screening (e-mail diário, só a edge): grava last_digest_sent_at = p_sent_at nos alvos [{kind: user|recipient, id}], sem voltar a data.';

commit;
