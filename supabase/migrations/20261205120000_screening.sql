-- =============================================================================
-- Screening: pré-seleção de lotes para financiamento (módulo /screening)
-- Controle separado das rotas (orchestrator_configs não muda). Uma busca diária (Edge Function,
-- fase 2) lê os lotes abertos da Superbid por busca (Carros, Caminhões, Imóveis), aplica os
-- filtros diretos e os alertas, e grava os lotes completos para avaliação manual na tela
-- do módulo /screening (fase 3). Avisos diários por e-mail e Slack (fase 4).
--
-- 1) screening_searches: as buscas e os filtros/alertas de cada uma.
-- 2) screening_managers: agentes (manager do lote) aceitos por busca.
-- 3) screening_blocked_sellers: vendedores bloqueados por busca, com motivo.
-- 4) screening_offers: os lotes encontrados, com a situação ATUAL (oferta completa, alertas).
--    screening_offer_updates: o histórico de cada mudança de situação do lote (quem, quando,
--    de/para, motivo), no mesmo padrão de visits/visit_updates e simulations/simulation_updates.
-- 5) screening_recipients: quem recebe o aviso diário (e-mail e/ou Slack).
-- 6) screening_municipalities: cidades do IBGE (coordenadas e capital) para a distância.
--    A carga dos dados vem numa migração à parte.
-- 7) screening_users: quem acessa o módulo e com que perfil (viewer, manager, admin).
--    Usuários próprios do módulo, pelo e-mail da conta Google: o login usa o mesmo SSO do
--    backoffice (sessão Google), mas o acesso vale por estar ATIVO aqui, sem depender de
--    backoffice_users (que não muda). A liberação é dada pelo admin no backoffice.
--    sbx_login (opcional) = login da Superbid da mesma pessoa: com ele, o menu do avatar no site
--    (jornada do cliente) mostra o link do Screening, como já faz com o backoffice
--    (has_screening_access, mesmo molde de has_backoffice_access).
-- 8) screening_runs: cada execução da busca (agendada ou pelo botão "Atualizar agora" do menu,
--    só admin e manager do Screening), com quem disparou, as buscas, início/fim, situação e
--    contagens. Trava: só uma execução rodando por vez; a que passa de 15 min rodando é marcada
--    como "failed" por screening_start_run (fase 2) e libera a próxima.
-- 9) notification_outbox / notifications: context_type SCREENING e canal slack.
--
-- Oportunidades perdidas: lote barrado pelos filtros diretos (agente não liberado, vendedor
-- bloqueado, ano, subcategoria) é gravado como "excluded", com os motivos em exclusion_reasons,
-- só com os dados da listagem (sem a oferta completa).
--
-- Acesso: todas as tabelas novas com RLS e a política "Sem_Acesso_Direto" (nada para anon e
-- authenticated) e nenhuma permissão para o db_edge_worker. Tudo por RPC (security definer,
-- search_path fixo):
-- - Edge Functions (screening-daily agendada, screening-run manual): pelo db_edge_worker, só com
--   execute nas funções screening_check_runner, screening_start_run (trava de uma execução;
--   libera a que está "running" há mais de 15 min), screening_get_run_config, screening_save_offer
--   e screening_finish_run (migração da fase 2).
-- - Tela /screening: RPCs get_screening_* / save_screening_* que checam a sessão Google e o usuário
--   ativo em screening_users (fase 3). "Atualizar agora": só admin e manager do Screening.
-- Rodar inteiro no SQL Editor (um ambiente por vez). Tudo numa transação.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) Buscas
-- -----------------------------------------------------------------------------
create table public.screening_searches (
  id uuid not null default gen_random_uuid(),
  search_key text not null,
  name text not null,
  offer_filter text not null,
  financing_keyword text,
  min_year integer,
  allowed_subcategory_ids integer[] not null default '{}',
  alert_terms text[] not null default '{}',
  max_capital_distance_km integer,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint screening_searches_pkey primary key (id),
  constraint screening_searches_search_key_key unique (search_key),
  constraint screening_searches_search_key_check check (search_key ~ '^[a-z0-9_]{1,40}$'),
  constraint screening_searches_name_check check (length(btrim(name)) between 1 and 80),
  constraint screening_searches_offer_filter_check check (length(btrim(offer_filter)) between 1 and 500),
  constraint screening_searches_min_year_check check (min_year is null or min_year between 1950 and 2100),
  constraint screening_searches_distance_check check (max_capital_distance_km is null or max_capital_distance_km > 0)
);
comment on table public.screening_searches is
  'Screening (pré-seleção): buscas de lotes na Superbid (ex.: carros, caminhoes, imoveis) e seus filtros. offer_filter = filtro da API de ofertas; financing_keyword = palavra que a Superbid põe no lote habilitado (lote achado com ela vira "enabled"); min_year = ano mínimo (fabricação ou modelo; vazio = sem filtro, ex.: imóveis); allowed_subcategory_ids vazio = todas; alert_terms = termos procurados na descrição (só alerta, não exclui); max_capital_distance_km = alerta acima dessa distância da capital da UF. Busca inativa não roda.';

create trigger trg_updated_at_screening_searches
  before update on public.screening_searches
  for each row execute function public.handle_updated_at();

-- Buscas iniciais, inativas: ativar depois de cadastrar agentes e filtros na tela.
-- Filtro e palavra copiados da configuração atual da vitrine (só como ponto de partida).
insert into public.screening_searches (search_key, name, offer_filter, financing_keyword)
values
  ('carros', 'Carros', 'product.subCategory.category.description:carros', 'financiamentosuperbidpay'),
  ('caminhoes', 'Caminhões', 'product.subCategory.category.description:caminhoes', 'financiamentosuperbidpay'),
  ('imoveis', 'Imóveis', 'product.productType.description:imoveis', 'financiamentoimobiliariosbx');

-- -----------------------------------------------------------------------------
-- 2) Agentes aceitos por busca (manager do lote)
-- -----------------------------------------------------------------------------
create table public.screening_managers (
  id uuid not null default gen_random_uuid(),
  search_id uuid not null,
  manager_id bigint not null,
  manager_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  constraint screening_managers_pkey primary key (id),
  constraint screening_managers_search_id_fkey foreign key (search_id)
    references public.screening_searches (id) on delete cascade,
  constraint screening_managers_search_manager_key unique (search_id, manager_id)
);
comment on table public.screening_managers is
  'Screening (pré-seleção): agentes de vendas (manager do lote na Superbid) aceitos em cada busca. Só lotes de agente ativo da lista entram; busca sem agente ativo não pré-seleciona nada.';

create index idx_screening_managers_search_id
  on public.screening_managers using btree (search_id);

create trigger trg_updated_at_screening_managers
  before update on public.screening_managers
  for each row execute function public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 3) Vendedores bloqueados por busca
-- -----------------------------------------------------------------------------
create table public.screening_blocked_sellers (
  id uuid not null default gen_random_uuid(),
  search_id uuid not null,
  seller_id text not null,
  seller_name text,
  reason text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  constraint screening_blocked_sellers_pkey primary key (id),
  constraint screening_blocked_sellers_search_id_fkey foreign key (search_id)
    references public.screening_searches (id) on delete cascade,
  constraint screening_blocked_sellers_search_seller_key unique (search_id, seller_id),
  constraint screening_blocked_sellers_reason_check check (length(btrim(reason)) between 1 and 500)
);
comment on table public.screening_blocked_sellers is
  'Screening (pré-seleção): vendedores bloqueados em cada busca (lote de vendedor bloqueado ativo nunca entra), com o motivo.';

create index idx_screening_blocked_sellers_search_id
  on public.screening_blocked_sellers using btree (search_id);

create trigger trg_updated_at_screening_blocked_sellers
  before update on public.screening_blocked_sellers
  for each row execute function public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 4) Lotes
-- -----------------------------------------------------------------------------
create table public.screening_offers (
  id uuid not null default gen_random_uuid(),
  search_id uuid not null,
  offer_id bigint not null,
  event_id bigint,
  event_description text,
  is_private_event boolean not null default false,
  manager_id bigint,
  manager_name text,
  seller_id text,
  seller_name text,
  subcategory_id integer,
  subcategory_name text,
  manufacture_year integer,
  model_year integer,
  offer_value numeric(14, 2),
  city text,
  state text,
  capital_distance_km numeric(8, 1),
  end_date timestamptz,
  offer_data jsonb not null default '{}'::jsonb,
  description text,
  alerts jsonb not null default '[]'::jsonb,
  data_complete boolean not null default false,
  fetched_at timestamptz,
  status text not null default 'preselected',
  exclusion_reasons text[] not null default '{}',
  enabled_at timestamptz,
  hidden_at timestamptz,
  reviewed_by text,
  reviewed_at timestamptz,
  review_reason text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint screening_offers_pkey primary key (id),
  constraint screening_offers_search_id_fkey foreign key (search_id)
    references public.screening_searches (id) on delete restrict,
  constraint screening_offers_offer_id_key unique (offer_id),
  constraint screening_offers_status_check
    check (status = any (array['preselected'::text, 'approved'::text, 'enabled'::text, 'disabled'::text, 'rejected'::text, 'excluded'::text])),
  constraint screening_offers_exclusion_reasons_check
    check (exclusion_reasons <@ array['manager_not_allowed'::text, 'seller_blocked'::text, 'below_min_year'::text, 'subcategory_not_allowed'::text]
           and ((status = 'excluded') = (cardinality(exclusion_reasons) >= 1))),
  constraint screening_offers_rejected_reason_check
    check (status <> 'rejected' or length(btrim(coalesce(review_reason, ''))) between 1 and 500),
  constraint screening_offers_alerts_check check (jsonb_typeof(alerts) = 'array'),
  constraint screening_offers_state_check check (state is null or state ~ '^[A-Z]{2}$')
);
comment on table public.screening_offers is
  'Screening (pré-seleção): lotes encontrados pela busca diária. offer_data = oferta completa da Superbid no formato do card da vitrine; description = descrição completa (onde se procuram os termos); alerts = lista de {type, term?, excerpt?, value?} (termo, distância, cidade não localizada, evento privado); data_complete = só aparece na tela com oferta e descrição completas. status: preselected (Pré-selecionado) / approved (Aprovado) / enabled (Habilitado: lote achado com a palavra de financiamento) / disabled (Desligado: financiamento desligado depois de habilitado) / rejected (Negado, com motivo) / excluded (Fora dos filtros: oportunidade perdida, motivos em exclusion_reasons = manager_not_allowed, seller_blocked, below_min_year, subcategory_not_allowed; só dados da listagem, reavaliado enquanto aberto). hidden_at = lote encerrado sem avaliação (some da tela, não volta). Toda mudança de situação grava uma linha em screening_offer_updates.';

create index idx_screening_offers_search_id
  on public.screening_offers using btree (search_id);
create index idx_screening_offers_created_at_desc
  on public.screening_offers using btree (created_at desc);
create index idx_screening_offers_search_status
  on public.screening_offers using btree (search_id, status, end_date)
  where hidden_at is null;
create index idx_screening_offers_manager_id
  on public.screening_offers using btree (manager_id);
create index idx_screening_offers_excluded_manager
  on public.screening_offers using btree (search_id, manager_id)
  where status = 'excluded';
create index idx_screening_offers_excluded_seller
  on public.screening_offers using btree (search_id, seller_id)
  where status = 'excluded';
create index idx_screening_offers_end_date
  on public.screening_offers using btree (end_date)
  where hidden_at is null and status = 'preselected';

create trigger trg_updated_at_screening_offers
  before update on public.screening_offers
  for each row execute function public.handle_updated_at();

-- Histórico das mudanças de situação do lote (mesmo padrão de visit_updates / simulation_updates)
create table public.screening_offer_updates (
  id uuid not null default gen_random_uuid(),
  screening_offer_id uuid not null,
  operation text not null,
  previous_status text,
  status text not null,
  actor text not null,
  reason text,
  details jsonb not null default '{}'::jsonb,
  ip_address text,
  country text,
  user_agent text,
  device_type text,
  operating_system text,
  raw_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint screening_offer_updates_pkey primary key (id),
  constraint screening_offer_updates_screening_offer_id_fkey foreign key (screening_offer_id)
    references public.screening_offers (id) on delete cascade,
  constraint screening_offer_updates_operation_check
    check (operation = any (array['PRESELECT'::text, 'EXCLUDE'::text, 'APPROVE'::text, 'REJECT'::text, 'ENABLE'::text, 'DISABLE'::text, 'REOPEN'::text, 'HIDE'::text])),
  constraint screening_offer_updates_status_check
    check (status = any (array['preselected'::text, 'approved'::text, 'enabled'::text, 'disabled'::text, 'rejected'::text, 'excluded'::text])),
  constraint screening_offer_updates_previous_status_check
    check (previous_status is null or previous_status = any (array['preselected'::text, 'approved'::text, 'enabled'::text, 'disabled'::text, 'rejected'::text, 'excluded'::text])),
  constraint screening_offer_updates_reason_check check (reason is null or length(reason) <= 500)
);
comment on table public.screening_offer_updates is
  'Screening: histórico de cada mudança de situação de um lote (screening_offers guarda só a atual). operation: PRESELECT (busca diária pré-selecionou), EXCLUDE (ficou fora dos filtros), APPROVE / REJECT (avaliação), ENABLE (habilitado: achado com a palavra de financiamento ou, na fase 2, pelo Webdesk), DISABLE (financiamento desligado), REOPEN (voltou para Pré-selecionado), HIDE (encerrou sem avaliação). actor = e-mail de quem fez ou "system" (busca diária). details = dados da mudança (ex.: motivos de exclusão); raw_payload = resposta da Superbid/Webdesk na fase 2, sempre sem segredos (stripSecrets).';

create index idx_screening_offer_updates_screening_offer_id
  on public.screening_offer_updates using btree (screening_offer_id, created_at desc);
create index idx_screening_offer_updates_created_at_desc
  on public.screening_offer_updates using btree (created_at desc);

create trigger trg_updated_at_screening_offer_updates
  before update on public.screening_offer_updates
  for each row execute function public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 5) Quem recebe o aviso diário
-- -----------------------------------------------------------------------------
create table public.screening_recipients (
  id uuid not null default gen_random_uuid(),
  name text not null,
  email text,
  slack_id text,
  channels text[] not null default '{email}',
  search_ids uuid[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint screening_recipients_pkey primary key (id),
  constraint screening_recipients_name_check check (length(btrim(name)) between 1 and 120),
  constraint screening_recipients_channels_check
    check (cardinality(channels) >= 1 and channels <@ array['email'::text, 'slack'::text]),
  constraint screening_recipients_email_check
    check (not ('email' = any (channels)) or (email is not null and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  constraint screening_recipients_slack_check
    check (not ('slack' = any (channels)) or (slack_id is not null and slack_id ~ '^[A-Z0-9]{8,20}$'))
);
comment on table public.screening_recipients is
  'Screening (pré-seleção): quem recebe o aviso diário dos lotes pré-selecionados ainda não avaliados. channels = email e/ou slack; slack_id = ID do usuário ou do canal no Slack (o token do app fica só como secret da Edge Function); search_ids vazio = todas as buscas.';

create unique index screening_recipients_email_key
  on public.screening_recipients using btree (lower(email)) where email is not null;

create trigger trg_updated_at_screening_recipients
  before update on public.screening_recipients
  for each row execute function public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 6) Cidades do IBGE (distância até a capital da UF)
-- -----------------------------------------------------------------------------
create table public.screening_municipalities (
  ibge_code integer not null,
  name text not null,
  normalized_name text not null,
  state text not null,
  latitude numeric(9, 6) not null,
  longitude numeric(9, 6) not null,
  is_capital boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint screening_municipalities_pkey primary key (ibge_code),
  constraint screening_municipalities_state_check check (state ~ '^[A-Z]{2}$')
);
comment on table public.screening_municipalities is
  'Screening (pré-seleção): cidades do IBGE com coordenadas e a marcação de capital, para o alerta de distância até a capital da UF (linha reta). normalized_name = nome em minúsculas, sem acento, para achar a cidade do lote. Carga em migração à parte.';

create index idx_screening_municipalities_lookup
  on public.screening_municipalities using btree (state, normalized_name);
create unique index screening_municipalities_state_capital_key
  on public.screening_municipalities using btree (state) where is_capital;

create trigger trg_updated_at_screening_municipalities
  before update on public.screening_municipalities
  for each row execute function public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 7) Quem acessa o módulo (usuários próprios, pelo e-mail da conta Google)
-- -----------------------------------------------------------------------------
create table public.screening_users (
  id uuid not null default gen_random_uuid(),
  email text not null,
  name text,
  sbx_login text,
  role text not null default 'viewer',
  is_active boolean not null default true,
  granted_by text,
  granted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint screening_users_pkey primary key (id),
  constraint screening_users_email_check check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint screening_users_role_check check (role = any (array['viewer'::text, 'manager'::text, 'admin'::text]))
);
comment on table public.screening_users is
  'Screening: quem acessa o módulo /screening e com que perfil, pelo e-mail da conta Google. viewer = vê lista, alertas e configuração; manager = também aprova e nega; admin = também edita buscas, agentes, vendedores bloqueados e destinatários. O login usa o mesmo SSO do backoffice (sessão Google), mas o acesso vale só por estar ativo aqui (independe de backoffice_users). A liberação é dada pelo admin no backoffice. sbx_login (opcional) = login da Superbid da pessoa: mostra o link do Screening no menu do avatar do site (has_screening_access).';

create unique index screening_users_email_key
  on public.screening_users using btree (lower(email));
create unique index screening_users_sbx_login_key
  on public.screening_users using btree (lower(sbx_login)) where sbx_login is not null;

create trigger trg_updated_at_screening_users
  before update on public.screening_users
  for each row execute function public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 8) Execuções da busca (agendada ou manual)
-- -----------------------------------------------------------------------------
create table public.screening_runs (
  id uuid not null default gen_random_uuid(),
  trigger_type text not null,
  triggered_by text not null,
  search_ids uuid[] not null default '{}',
  status text not null default 'running',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  counts jsonb not null default '{}'::jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint screening_runs_pkey primary key (id),
  constraint screening_runs_trigger_type_check check (trigger_type = any (array['schedule'::text, 'manual'::text])),
  constraint screening_runs_status_check check (status = any (array['running'::text, 'success'::text, 'failed'::text])),
  constraint screening_runs_error_message_check check (error_message is null or length(error_message) <= 1000)
);
comment on table public.screening_runs is
  'Screening: cada execução da busca. trigger_type: schedule (cron diário) ou manual (botão "Atualizar agora" no menu do módulo); triggered_by = e-mail de quem clicou ou "system"; search_ids vazio = todas as buscas ativas; counts = {found, preselected, excluded, enabled, hidden, errors}. Só uma execução "running" por vez (índice único parcial); a que passa de 15 min rodando é marcada como failed por screening_start_run e libera a próxima. "Atualizar agora" só para admin e manager do Screening. A tela mostra a última.';

create index idx_screening_runs_created_at_desc
  on public.screening_runs using btree (created_at desc);
create unique index screening_runs_running_key
  on public.screening_runs using btree ((true)) where status = 'running';

create trigger trg_updated_at_screening_runs
  before update on public.screening_runs
  for each row execute function public.handle_updated_at();

-- [BANCO] has_screening_access — link do Screening no menu do avatar do site
-- Mesmo molde de has_backoffice_access: devolve só true/false, para o db_edge_worker (sbx-auth e
-- financial-gateway-gate gravam screeningAccess no token da sessão), sem ler a tabela.
create or replace function public.has_screening_access(p_login text)
returns boolean
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from public.screening_users
    where p_login is not null
      and length(btrim(p_login)) between 2 and 100
      and lower(sbx_login) = lower(btrim(p_login))
      and is_active = true
  );
$$;
revoke execute on function public.has_screening_access(text) from public, anon, authenticated;
grant execute on function public.has_screening_access(text) to db_edge_worker, service_role;
comment on function public.has_screening_access(text) is
  'Screening: o login da Superbid tem acesso ativo ao módulo (screening_users.sbx_login). Só true/false; usado no login do site para mostrar o link do Screening no menu do avatar.';

-- -----------------------------------------------------------------------------
-- Acesso: RLS em todas, nada para o navegador nem para o db_edge_worker (só por RPC); service role para administração
-- -----------------------------------------------------------------------------
alter table public.screening_searches enable row level security;
alter table public.screening_managers enable row level security;
alter table public.screening_blocked_sellers enable row level security;
alter table public.screening_offers enable row level security;
alter table public.screening_offer_updates enable row level security;
alter table public.screening_recipients enable row level security;
alter table public.screening_municipalities enable row level security;
alter table public.screening_users enable row level security;
alter table public.screening_runs enable row level security;

revoke all on public.screening_searches from public, anon, authenticated;
revoke all on public.screening_managers from public, anon, authenticated;
revoke all on public.screening_blocked_sellers from public, anon, authenticated;
revoke all on public.screening_offers from public, anon, authenticated;
revoke all on public.screening_offer_updates from public, anon, authenticated;
revoke all on public.screening_recipients from public, anon, authenticated;
revoke all on public.screening_municipalities from public, anon, authenticated;
revoke all on public.screening_users from public, anon, authenticated;
revoke all on public.screening_runs from public, anon, authenticated;

grant all on public.screening_searches to service_role;
grant all on public.screening_managers to service_role;
grant all on public.screening_blocked_sellers to service_role;
grant all on public.screening_offers to service_role;
grant all on public.screening_offer_updates to service_role;
grant all on public.screening_recipients to service_role;
grant all on public.screening_municipalities to service_role;
grant all on public.screening_users to service_role;
grant all on public.screening_runs to service_role;

create policy "Sem_Acesso_Direto" on public.screening_searches
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_managers
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_blocked_sellers
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_offers
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_offer_updates
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_recipients
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_municipalities
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_users
  as restrictive for all to anon, authenticated using (false) with check (false);
create policy "Sem_Acesso_Direto" on public.screening_runs
  as restrictive for all to anon, authenticated using (false) with check (false);

-- -----------------------------------------------------------------------------
-- 9) Aviso diário: tipo SCREENING e canal slack
-- -----------------------------------------------------------------------------
alter table public.notification_outbox drop constraint notification_outbox_context_type_check;
alter table public.notification_outbox add constraint notification_outbox_context_type_check
  check (context_type = any (array['SIMULATION'::text, 'VISIT'::text, 'SYSTEM_ERROR'::text, 'BACKOFFICE_ACCESS'::text, 'SCREENING'::text]));
alter table public.notifications drop constraint notifications_context_type_check;
alter table public.notifications add constraint notifications_context_type_check
  check (context_type = any (array['SIMULATION'::text, 'VISIT'::text, 'SYSTEM_ERROR'::text, 'BACKOFFICE_ACCESS'::text, 'SCREENING'::text]));

alter table public.notification_outbox drop constraint notification_outbox_channel_check;
alter table public.notification_outbox add constraint notification_outbox_channel_check
  check (channel = any (array['email'::text, 'whatsapp'::text, 'sms'::text, 'push'::text, 'slack'::text]));
alter table public.notifications drop constraint notifications_channel_check;
alter table public.notifications add constraint notifications_channel_check
  check (channel = any (array['email'::text, 'whatsapp'::text, 'sms'::text, 'push'::text, 'slack'::text]));

commit;

-- -----------------------------------------------------------------------------
-- Conferência (rodar depois)
-- -----------------------------------------------------------------------------
-- select search_key, name, is_active from public.screening_searches order by search_key;
-- select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'public' and c.relname like 'screening_%' order by 1;
-- select tablename, policyname, permissive, roles from pg_policies where tablename like 'screening_%';
-- select has_table_privilege('anon', 'public.screening_offers', 'select') as anon_select,
--        has_table_privilege('authenticated', 'public.screening_offers', 'select') as auth_select,
--        has_table_privilege('db_edge_worker', 'public.screening_offers', 'select') as worker_select;
