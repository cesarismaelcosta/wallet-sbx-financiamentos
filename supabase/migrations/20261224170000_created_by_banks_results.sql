-- =============================================================================
-- Bancos e Resultados: quem cadastrou (created_by)
-- Migration: 20261224170000_created_by_banks_results.sql
--
-- Coluna nova created_by, depois das datas e antes de updated_by, em financial_institutions,
-- financial_institution_partners e result_partner_types. As três são recriadas para a coluna ficar no lugar certo.
-- Fim de cada tabela: created_at, updated_at, created_by, updated_by.
-- Linhas que já existem ficam com created_by vazio. Nenhum outro dado muda; tudo o que a tabela tinha volta igual.
-- As três RPCs de cadastro passam a gravar created_by.
-- =============================================================================
begin;
lock table public.financial_institutions, public.financial_institution_partners, public.result_partner_types,
  public.simulations, public.simulation_consults, public.simulation_updates in access exclusive mode;

-- 1. Cópia dos dados
create temp table tmp_financial_institutions on commit drop as select * from public.financial_institutions;
create temp table tmp_financial_institution_partners on commit drop as select * from public.financial_institution_partners;
create temp table tmp_result_partner_types on commit drop as select * from public.result_partner_types;

-- 2. Solta as chaves que apontam para elas e recria as tabelas com as colunas na ordem certa
alter table public.simulations drop constraint simulations_financial_institution_id_fkey;
alter table public.simulation_consults drop constraint simulation_consults_financial_institution_id_fkey;
alter table public.simulations drop constraint simulations_result_partner_id_fkey;
alter table public.simulation_updates drop constraint simulation_updates_result_partner_id_fkey;
drop table public.financial_institution_partners;
drop table public.financial_institutions;
drop table public.result_partner_types;

create table public.financial_institutions (
  id integer not null,
  name text not null,
  logo_url text,
  is_active boolean default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  constraint financial_institutions_pkey primary key (id)
);

create table public.financial_institution_partners (
  id uuid not null default gen_random_uuid(),
  partner_id bigint not null,
  financial_institution_id integer,
  description text not null,
  partner_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  constraint financial_institution_partners_pkey primary key (id),
  constraint financial_institution_partners_partner_id_fkey
    foreign key (partner_id) references public.partners (id),
  constraint financial_institution_partners_financial_institution_id_fkey
    foreign key (financial_institution_id) references public.financial_institutions (id),
  constraint financial_institution_partners_description_check
    check (length(btrim(description)) between 1 and 200)
);

create table public.result_partner_types (
  id varchar not null,
  partner_id integer not null,
  status_id integer,
  description text not null,
  result_id varchar,
  is_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  constraint result_partner_types_pkey primary key (id),
  constraint unique_partner_message unique (partner_id, description),
  constraint result_partner_types_id_check check (length((id)::text) = 8),
  constraint result_partner_types_result_id_fkey foreign key (result_id) references public.result_types (id),
  constraint result_partner_types_partner_id_fkey foreign key (partner_id) references public.partners (id),
  constraint result_partner_types_status_id_fkey foreign key (status_id) references public.status_types (id)
);

-- 3. Devolve os dados (antes dos gatilhos: updated_at não muda)
insert into public.financial_institutions (id, name, logo_url, is_active, created_at, updated_at, updated_by)
select id, name, logo_url, is_active, created_at, updated_at, updated_by
  from tmp_financial_institutions;
insert into public.financial_institution_partners
  (id, partner_id, financial_institution_id, description, partner_name, is_active, created_at, updated_at, updated_by)
select id, partner_id, financial_institution_id, description, partner_name, is_active, created_at, updated_at, updated_by
  from tmp_financial_institution_partners;
insert into public.result_partner_types
  (id, partner_id, status_id, description, result_id, is_confirmed, created_at, updated_at, updated_by)
select id, partner_id, status_id, description, result_id, is_confirmed, created_at, updated_at, updated_by
  from tmp_result_partner_types;

-- 4. Índices, chaves que apontam para elas, gatilhos e comentários
create unique index financial_institution_partners_partner_description_key
  on public.financial_institution_partners (partner_id, public.normalize_partner_description(description));
create index idx_financial_institution_partners_financial_institution_id
  on public.financial_institution_partners (financial_institution_id);
create index idx_result_partner_types_result_id on public.result_partner_types (result_id);
create index idx_result_partner_types_status_id on public.result_partner_types (status_id);

alter table public.simulations add constraint simulations_financial_institution_id_fkey
  foreign key (financial_institution_id) references public.financial_institutions (id);
alter table public.simulation_consults add constraint simulation_consults_financial_institution_id_fkey
  foreign key (financial_institution_id) references public.financial_institutions (id);
alter table public.simulations add constraint simulations_result_partner_id_fkey
  foreign key (result_partner_id) references public.result_partner_types (id);
alter table public.simulation_updates add constraint simulation_updates_result_partner_id_fkey
  foreign key (result_partner_id) references public.result_partner_types (id);

create trigger trg_updated_at_financial_institutions before update on public.financial_institutions
  for each row execute function public.handle_updated_at();
create trigger trg_updated_at_financial_institution_partners before update on public.financial_institution_partners
  for each row execute function public.handle_updated_at();
create trigger trg_updated_at_result_partner_types before update on public.result_partner_types
  for each row execute function public.handle_updated_at();

comment on column public.financial_institutions.created_by is
  'E-mail de quem cadastrou no backoffice. Vazio = dado inicial ou linha criada sozinha.';
comment on column public.financial_institutions.updated_by is
  'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';

comment on table public.financial_institution_partners is
  'De-para dos bancos: como cada parceiro chama o banco e a qual financial_institutions ele corresponde.';
comment on column public.financial_institution_partners.financial_institution_id is
  'Banco nosso. Vazio = a associar (linha criada sozinha quando chega um banco novo).';
comment on column public.financial_institution_partners.description is
  'O que o parceiro mandou: o código, ou o nome quando só vem o nome.';
comment on column public.financial_institution_partners.partner_name is
  'Nome do banco no parceiro, quando vem junto com o código.';
comment on column public.financial_institution_partners.created_by is
  'E-mail de quem cadastrou no backoffice. Vazio = dado inicial ou linha criada sozinha.';
comment on column public.financial_institution_partners.updated_by is
  'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';

comment on table public.result_partner_types is 'Mapeamento de mensagens brutas de parceiros para resultados sbX.';
comment on column public.result_partner_types.status_id is
  'Status nosso (status_types). Vazio e não confirmado = pendente; vazio e confirmado = ignorado.';
comment on column public.result_partner_types.is_confirmed is
  'false = pendente: a resposta chegou do parceiro e ninguém confirmou o status ainda.';
comment on column public.result_partner_types.created_by is
  'E-mail de quem cadastrou no backoffice. Vazio = dado inicial ou linha criada sozinha.';
comment on column public.result_partner_types.updated_by is
  'E-mail de quem alterou pela tela. Vazio = criado pelo sistema ou por migration.';

-- 5. RLS, políticas e permissões (as mesmas de antes)
alter table public.financial_institutions enable row level security;
alter table public.financial_institution_partners enable row level security;
alter table public.result_partner_types enable row level security;
create policy "Leitura_Staff" on public.financial_institutions
  for select to authenticated
  using (public.check_user_role(array['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.financial_institution_partners
  for select to authenticated
  using (public.check_user_role(array['admin'::text, 'manager'::text, 'viewer'::text]));
create policy "Leitura_Staff" on public.result_partner_types
  for select to authenticated
  using (public.check_user_role(array['admin'::text, 'manager'::text, 'viewer'::text]));

revoke all on table public.financial_institutions from public, anon, authenticated, service_role;
grant select, truncate, references, trigger on table public.financial_institutions to service_role;
grant select on table public.financial_institutions to anon, authenticated, db_edge_worker;

revoke all on table public.financial_institution_partners from public, anon, authenticated, service_role;
grant select on table public.financial_institution_partners to authenticated, service_role;
grant select, insert on table public.financial_institution_partners to db_edge_worker;

revoke all on table public.result_partner_types from public, anon, authenticated, service_role;
grant all on table public.result_partner_types to service_role;
grant select on table public.result_partner_types to anon, authenticated;
grant select, insert, update on table public.result_partner_types to db_edge_worker;

-- 6. RPCs de cadastro: gravam também quem criou (mesma assinatura; as permissões continuam)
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
    insert into public.financial_institutions (id, name, logo_url, is_active, created_by, updated_by)
    values (v_id, v_name, v_logo, true, lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'code_in_use';
  end;
  return v_id;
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
    insert into public.financial_institution_partners
      (partner_id, financial_institution_id, description, partner_name, created_by, updated_by)
    values (p_partner_id, p_financial_institution_id, v_description, v_partner_name, lower(auth.email()), lower(auth.email()))
    returning id into v_id;
  exception
    when unique_violation then raise exception 'description_in_use';
    when foreign_key_violation or not_null_violation then raise exception 'not_found';
  end;
  return public.apply_financial_institution_partner(v_id, null);
end;
$$;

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
    insert into public.result_partner_types
      (id, partner_id, status_id, description, is_confirmed, created_by, updated_by)
    values (v_id, p_partner_id, p_status_id, v_description, true, lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'description_in_use';
  end;
  return public.apply_result_partner_type(v_id, null);
end;
$$;

-- 7. Mesma quantidade e mesmo conteúdo de antes
do $$
begin
  if (select count(*) from public.financial_institutions) <> (select count(*) from tmp_financial_institutions)
     or exists (select id, name, logo_url, is_active, created_at, updated_at, updated_by from tmp_financial_institutions
                except
                select id, name, logo_url, is_active, created_at, updated_at, updated_by from public.financial_institutions) then
    raise exception 'financial_institutions: dados diferentes depois de recriar';
  end if;
  if (select count(*) from public.financial_institution_partners) <> (select count(*) from tmp_financial_institution_partners)
     or exists (select id, partner_id, financial_institution_id, description, partner_name, is_active, created_at, updated_at, updated_by from tmp_financial_institution_partners
                except
                select id, partner_id, financial_institution_id, description, partner_name, is_active, created_at, updated_at, updated_by from public.financial_institution_partners) then
    raise exception 'financial_institution_partners: dados diferentes depois de recriar';
  end if;
  if (select count(*) from public.result_partner_types) <> (select count(*) from tmp_result_partner_types)
     or exists (select id, partner_id, status_id, description, result_id, is_confirmed, created_at, updated_at, updated_by from tmp_result_partner_types
                except
                select id, partner_id, status_id, description, result_id, is_confirmed, created_at, updated_at, updated_by from public.result_partner_types) then
    raise exception 'result_partner_types: dados diferentes depois de recriar';
  end if;
end;
$$;
commit;
