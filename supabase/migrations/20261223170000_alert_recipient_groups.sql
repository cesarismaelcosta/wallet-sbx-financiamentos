-- =============================================================================
-- Alertas por grupo: cada destinatário escolhe de quais grupos recebe.
--
-- 1) notification_alert_recipients: a coluna alert_category (texto, sempre 'ALL') vira
--    alert_categories (lista), na mesma posição. A tabela é recriada numa transação só.
--    Quem estava com 'ALL' fica nos 4 grupos (continua recebendo tudo).
-- 2) RPCs da tela /backoffice/alerts (só admin): create passa a receber os grupos, update é
--    nova, toggle e delete não deixam ficar sem nenhum destinatário ativo.
--
-- Grupos (mesmos códigos de supabase/functions/_shared/alert-catalog.ts):
--   ACCESS = Acesso, INTEGRATION = Integração, OPERATION = Operação, SECURITY = Segurança
-- =============================================================================
begin;

create temp table tmp_alert_recipients on commit drop as
  select * from public.notification_alert_recipients;

drop table public.notification_alert_recipients;

create table public.notification_alert_recipients (
  id uuid not null default gen_random_uuid(),
  name text not null,
  email text not null,
  alert_categories text[] not null,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now()),
  constraint notification_alert_recipients_pkey primary key (id),
  constraint notification_alert_recipients_email_key unique (email),
  constraint notification_alert_recipients_categories_check check (
    cardinality(alert_categories) > 0
    and alert_categories <@ array['ACCESS', 'INTEGRATION', 'OPERATION', 'SECURITY']
  )
);

comment on table public.notification_alert_recipients is
  'Destinatários dos alertas de sistema. alert_categories: grupos que a pessoa recebe (ACCESS, INTEGRATION, OPERATION, SECURITY).';

insert into public.notification_alert_recipients (id, name, email, alert_categories, is_active, created_at, updated_at)
select id, name, email, array['ACCESS', 'INTEGRATION', 'OPERATION', 'SECURITY'], is_active, created_at, updated_at
  from tmp_alert_recipients;

-- Mesmos objetos de antes (o índice por categoria saiu: a tabela é pequena)
create index idx_notification_alert_recipients_active
  on public.notification_alert_recipients using btree (is_active) where (is_active = true);
create trigger trg_updated_at_notification_alert_recipients
  before update on public.notification_alert_recipients
  for each row execute function public.handle_updated_at();
alter table public.notification_alert_recipients enable row level security;
create policy "Leitura_Staff" on public.notification_alert_recipients
  for select to authenticated using (public.check_user_role(array['admin', 'manager', 'viewer']));
revoke all on public.notification_alert_recipients from public, anon, authenticated;
grant all on public.notification_alert_recipients to service_role;

-- -----------------------------------------------------------------------------
-- Cadastro (versão 2: recebe os grupos)
-- -----------------------------------------------------------------------------
drop function public.create_backoffice_alert(text, text);

create function public.create_backoffice_alert(p_name text, p_email text, p_categories text[])
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' or length(v_email) > 200 then
    raise exception 'invalid_email';
  end if;

  begin
    insert into public.notification_alert_recipients (name, email, alert_categories, is_active)
    values (v_name, v_email, array(select distinct c from unnest(p_categories) c order by c), true);
  exception
    when unique_violation then raise exception 'email_in_use';
    when check_violation then raise exception 'invalid_categories';
  end;
end;
$$;

-- -----------------------------------------------------------------------------
-- Edição (versão 1)
-- -----------------------------------------------------------------------------
create function public.update_backoffice_alert(p_id uuid, p_name text, p_email text, p_categories text[])
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' or length(v_email) > 200 then
    raise exception 'invalid_email';
  end if;

  begin
    update public.notification_alert_recipients
       set name = v_name,
           email = v_email,
           alert_categories = array(select distinct c from unnest(p_categories) c order by c)
     where id = p_id;
    if not found then
      raise exception 'not_found';
    end if;
  exception
    when unique_violation then raise exception 'email_in_use';
    when check_violation then raise exception 'invalid_categories';
  end;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ativar / inativar (versão 2: não inativa o último ativo)
-- -----------------------------------------------------------------------------
create or replace function public.toggle_backoffice_alert(p_id uuid, p_active boolean)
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

  -- Uma alteração por vez, para duas pessoas não inativarem os dois últimos juntas
  lock table public.notification_alert_recipients in share row exclusive mode;
  if p_active is not true and not exists (
    select 1 from public.notification_alert_recipients where is_active and id <> p_id
  ) then
    raise exception 'last_active_recipient';
  end if;

  update public.notification_alert_recipients set is_active = coalesce(p_active, false) where id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Exclusão (versão 2: não exclui o último ativo)
-- -----------------------------------------------------------------------------
create or replace function public.delete_backoffice_alert(p_id uuid)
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

  lock table public.notification_alert_recipients in share row exclusive mode;
  if not exists (
    select 1 from public.notification_alert_recipients where is_active and id <> p_id
  ) then
    raise exception 'last_active_recipient';
  end if;

  delete from public.notification_alert_recipients where id = p_id;
end;
$$;

revoke all on function public.create_backoffice_alert(text, text, text[]) from public, anon;
revoke all on function public.update_backoffice_alert(uuid, text, text, text[]) from public, anon;
revoke all on function public.toggle_backoffice_alert(uuid, boolean) from public, anon;
revoke all on function public.delete_backoffice_alert(uuid) from public, anon;
grant execute on function public.create_backoffice_alert(text, text, text[]) to authenticated;
grant execute on function public.update_backoffice_alert(uuid, text, text, text[]) to authenticated;
grant execute on function public.toggle_backoffice_alert(uuid, boolean) to authenticated;
grant execute on function public.delete_backoffice_alert(uuid) to authenticated;

commit;
