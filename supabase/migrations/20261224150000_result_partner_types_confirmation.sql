-- =============================================================================
-- Resultados: de-para das respostas dos parceiros com situação e registro de quem alterou
-- Migration: 20261224150000_result_partner_types_confirmation.sql
--
-- result_partner_types (recriada para as colunas novas ficarem no lugar certo):
--   status_id    passa a aceitar vazio (resposta nova que ainda não tem status nosso)
--   is_confirmed nova: false = Pendente. Confirmado sem status = Ignorado
--   updated_by   nova: e-mail de quem alterou pela tela
-- Chaves novas: partner_id -> partners e status_id -> status_types (não existiam).
-- As linhas atuais entram como confirmadas; ids, status e datas não mudam.
-- =============================================================================
begin;
lock table public.result_partner_types, public.simulations, public.simulation_updates in access exclusive mode;

-- 1. Cópia dos dados
create temp table tmp_result_partner_types on commit drop as select * from public.result_partner_types;

-- 2. Recria com as colunas na ordem certa
alter table public.simulations drop constraint simulations_result_partner_id_fkey;
alter table public.simulation_updates drop constraint simulation_updates_result_partner_id_fkey;
drop table public.result_partner_types;

create table public.result_partner_types (
  id varchar not null,
  partner_id integer not null,
  status_id integer,
  description text not null,
  result_id varchar,
  is_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint result_partner_types_pkey primary key (id),
  constraint unique_partner_message unique (partner_id, description),
  constraint result_partner_types_id_check check (length((id)::text) = 8),
  constraint result_partner_types_result_id_fkey foreign key (result_id) references public.result_types (id),
  constraint result_partner_types_partner_id_fkey foreign key (partner_id) references public.partners (id),
  constraint result_partner_types_status_id_fkey foreign key (status_id) references public.status_types (id)
);

-- 3. Devolve os dados (antes do gatilho: updated_at não muda)
insert into public.result_partner_types
  (id, partner_id, status_id, description, result_id, is_confirmed, created_at, updated_at)
select id, partner_id, status_id, description, result_id, true, created_at, updated_at
  from tmp_result_partner_types;

-- 4. Índices, chaves que apontam para ela, gatilho, comentários, RLS e permissões
create index idx_result_partner_types_result_id on public.result_partner_types (result_id);
create index idx_result_partner_types_status_id on public.result_partner_types (status_id);

alter table public.simulations add constraint simulations_result_partner_id_fkey
  foreign key (result_partner_id) references public.result_partner_types (id);
alter table public.simulation_updates add constraint simulation_updates_result_partner_id_fkey
  foreign key (result_partner_id) references public.result_partner_types (id);

create trigger trg_updated_at_result_partner_types before update on public.result_partner_types
  for each row execute function public.handle_updated_at();

comment on table public.result_partner_types is 'Mapeamento de mensagens brutas de parceiros para resultados sbX.';
comment on column public.result_partner_types.status_id is
  'Status nosso (status_types). Vazio e não confirmado = pendente; vazio e confirmado = ignorado.';
comment on column public.result_partner_types.is_confirmed is
  'false = pendente: a resposta chegou do parceiro e ninguém confirmou o status ainda.';
comment on column public.result_partner_types.updated_by is
  'E-mail de quem alterou pela tela. Vazio = criado pelo sistema ou por migration.';

alter table public.result_partner_types enable row level security;
create policy "Leitura_Staff" on public.result_partner_types
  for select to authenticated
  using (public.check_user_role(array['admin'::text, 'manager'::text, 'viewer'::text]));

revoke all on table public.result_partner_types from public, anon, authenticated, service_role;
grant all on table public.result_partner_types to service_role;
grant select on table public.result_partner_types to anon, authenticated;
grant select, insert, update on table public.result_partner_types to db_edge_worker;

-- 5. Mesma quantidade e mesmo conteúdo de antes
do $$
begin
  if (select count(*) from public.result_partner_types) <> (select count(*) from tmp_result_partner_types)
     or exists (select id, partner_id, status_id, description, result_id, created_at, updated_at from tmp_result_partner_types
                except
                select id, partner_id, status_id, description, result_id, created_at, updated_at from public.result_partner_types) then
    raise exception 'result_partner_types: dados diferentes depois de recriar';
  end if;
end;
$$;
commit;
