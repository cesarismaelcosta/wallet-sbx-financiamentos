-- =============================================================================
-- Screening: valor FIPE do lote e corte "muito abaixo da FIPE" (não financiável)
--
-- 1) screening_searches ganha min_fipe_percent (depois de min_offer_value): lote com valor abaixo
--    desse % do valor FIPE sai da lista (motivo below_fipe; provável sinistro/destruído). Vazio = sem corte.
-- 2) screening_offers ganha, depois de mileage_km: fipe_code, fipe_model, fipe_value, fipe_reference,
--    fipe_status (found/options/not_found), fipe_candidates (versões quando há mais de uma) e
--    fipe_checked_at. O valor FIPE fica só no nosso banco (não vai para a Superbid).
--    Colunas no meio: as duas tabelas são recriadas (cria _new, copia, troca, refaz restrições,
--    índices, trigger, RLS, permissões, comentários e FKs). screening_digest_card (usa o tipo da
--    linha) é apagada antes e recriada no fim, igual à da migração 20261205360000.
-- 3) get_screening_exclusion_reasons ganha p_fipe_value (motivo below_fipe); recálculo e
--    save_screening_offer passam o valor FIPE gravado.
-- 4) RPCs da FIPE (motor e Edge Function fipe-lookup; só db_edge_worker e service_role):
--    get_screening_fipe_targets(p_ids uuid[], p_limit int) -> { ok, offers[{id, offer_id, vehicle_type, title, model_year, fipe_code}] }
--      p_ids vazio = pendentes (pré-selecionados e aprovados sem consulta), senão os informados
--      (só pré-selecionados e aprovados: a consulta gratuita aceita 500 por dia).
--    save_screening_offer_fipe(p_screening_offer_id, p_result, p_actor) -> { ok, status, below_fipe }
--      p_result: resultado da busca { status found|options|not_found, candidates[] } ou
--      { status: 'chosen', fipe_code } (versão escolhida entre as gravadas; erro fipe_not_in_candidates).
--      grava o resultado; pré-selecionado abaixo do corte vai para Fora dos filtros (below_fipe).
-- 5) get_screening_offers devolve o bloco "fipe"; get_screening_config/save_screening_search, min_fipe_percent.
-- =============================================================================

begin;

drop function if exists public.screening_digest_card(public.screening_offers);

-- -----------------------------------------------------------------------------
-- 1) screening_searches com min_fipe_percent
-- -----------------------------------------------------------------------------
create table public.screening_searches_new (
  id uuid not null default gen_random_uuid(),
  search_key text not null,
  name text not null,
  offer_filter text not null,
  allowed_subcategory_ids integer[] not null default '{}'::integer[],
  max_age_years integer,
  max_mileage_km integer,
  min_offer_value numeric(14,2),
  min_fipe_percent numeric(5,2),
  max_damaged_items integer,
  exclude_bad_engine boolean not null default false,
  alert_terms text[] not null default '{}'::text[],
  exclusion_terms text[] not null default '{}'::text[],
  max_capital_distance_km integer,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.screening_searches_new (id, search_key, name, offer_filter, allowed_subcategory_ids, max_age_years,
  max_mileage_km, min_offer_value, min_fipe_percent, max_damaged_items, exclude_bad_engine, alert_terms, exclusion_terms,
  max_capital_distance_km, is_active, created_at, updated_at, updated_by)
select id, search_key, name, offer_filter, allowed_subcategory_ids, max_age_years,
  max_mileage_km, min_offer_value, null, max_damaged_items, exclude_bad_engine, alert_terms, exclusion_terms,
  max_capital_distance_km, is_active, created_at, updated_at, updated_by
  from public.screening_searches;

alter table public.screening_managers drop constraint screening_managers_search_id_fkey;
alter table public.screening_blocked_sellers drop constraint screening_blocked_sellers_search_id_fkey;
alter table public.screening_offers drop constraint screening_offers_search_id_fkey;
drop table public.screening_searches;
alter table public.screening_searches_new rename to screening_searches;

alter table public.screening_searches
  add constraint screening_searches_pkey primary key (id),
  add constraint screening_searches_search_key_key unique (search_key),
  add constraint screening_searches_search_key_check check (search_key ~ '^[a-z0-9_]{1,40}$'),
  add constraint screening_searches_name_check check (length(btrim(name)) between 1 and 80),
  add constraint screening_searches_offer_filter_check check (length(btrim(offer_filter)) between 1 and 500),
  add constraint screening_searches_max_age_years_check check (max_age_years is null or (max_age_years between 1 and 100)),
  add constraint screening_searches_max_mileage_km_check check (max_mileage_km is null or max_mileage_km > 0),
  add constraint screening_searches_min_offer_value_check check (min_offer_value is null or min_offer_value > 0),
  add constraint screening_searches_min_fipe_percent_check check (min_fipe_percent is null or (min_fipe_percent > 0 and min_fipe_percent <= 100)),
  add constraint screening_searches_max_damaged_items_check check (max_damaged_items is null or max_damaged_items >= 0),
  add constraint screening_searches_distance_check check (max_capital_distance_km is null or max_capital_distance_km > 0);

create trigger trg_updated_at_screening_searches
  before update on public.screening_searches
  for each row execute function public.handle_updated_at();

alter table public.screening_searches enable row level security;
revoke all on public.screening_searches from public, anon, authenticated;
grant all on public.screening_searches to service_role;
create policy "Sem_Acesso_Direto" on public.screening_searches
  as restrictive for all to anon, authenticated using (false) with check (false);

comment on table public.screening_searches is
  'Screening (pré-seleção): buscas de lotes na Superbid e seus filtros. offer_filter = filtro da API de ofertas; palavra de financiamento = a da rota (orchestrator_configs.offer_query_keyword); allowed_subcategory_ids vazio = todas; max_age_years = idade máxima (fabricação); max_mileage_km = quilometragem máxima (pelo texto); min_offer_value = valor mínimo; min_fipe_percent = valor mínimo em % da FIPE; max_damaged_items = máximo de itens avariados no laudo; exclude_bad_engine = tira motor ruim; alert_terms = termos que só alertam; exclusion_terms = termos que tiram da lista; max_capital_distance_km = alerta acima dessa distância. Busca inativa não roda.';
comment on column public.screening_searches.max_age_years is 'Idade máxima do veículo em anos, pelo ano de fabricação (ano corrente - ano de fabricação). Vazio = qualquer idade.';
comment on column public.screening_searches.max_mileage_km is 'Quilometragem máxima (tirada do título/descrição); acima dela o lote sai da lista. Sem km informada não exclui. Vazio = sem limite.';
comment on column public.screening_searches.min_offer_value is 'Valor mínimo (lance atual/valor de venda) para ficar na lista. Vazio = sem mínimo.';
comment on column public.screening_searches.min_fipe_percent is 'Valor mínimo do lote em % do valor FIPE (1 a 100). Abaixo disso o lote sai da lista (below_fipe): muito abaixo da FIPE costuma ser sinistro/destruído e não financiável. Sem FIPE encontrada não exclui. Vazio = sem corte.';
comment on column public.screening_searches.max_damaged_items is 'Máximo de itens "avariado/a" no laudo da descrição; acima disso o lote sai da lista. Vazio = sem limite.';
comment on column public.screening_searches.exclude_bad_engine is 'Tira da lista lote com motor desmontado, avariado, fundido, que não funciona ou não liga (laudo).';
comment on column public.screening_searches.exclusion_terms is 'Termos no título ou na descrição do lote (sem acento/maiúscula) que tiram o lote da lista (Fora dos filtros).';

alter table public.screening_managers add constraint screening_managers_search_id_fkey
  foreign key (search_id) references public.screening_searches (id) on update cascade on delete cascade;
alter table public.screening_blocked_sellers add constraint screening_blocked_sellers_search_id_fkey
  foreign key (search_id) references public.screening_searches (id) on update cascade on delete cascade;

-- -----------------------------------------------------------------------------
-- 2) screening_offers com as colunas da FIPE
-- -----------------------------------------------------------------------------
create table public.screening_offers_new (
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
  mileage_km integer,
  fipe_code text,
  fipe_model text,
  fipe_value numeric(14,2),
  fipe_reference text,
  fipe_status text,
  fipe_candidates jsonb not null default '[]'::jsonb,
  fipe_checked_at timestamptz,
  offer_value numeric(14,2),
  visits integer,
  city text,
  state text,
  capital_distance_km numeric(8,1),
  end_date timestamptz,
  offer_data jsonb not null default '{}'::jsonb,
  description text,
  alerts jsonb not null default '[]'::jsonb,
  matched_terms text[] not null default '{}'::text[],
  data_complete boolean not null default false,
  fetched_at timestamptz,
  status text not null default 'preselected'::text,
  exclusion_reasons text[] not null default '{}'::text[],
  enabled_at timestamptz,
  hidden_at timestamptz,
  closed_at timestamptz,
  reviewed_by text,
  reviewed_at timestamptz,
  review_reason text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.screening_offers_new (id, search_id, offer_id, event_id, event_description, is_private_event, manager_id,
  manager_name, seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year, mileage_km,
  fipe_code, fipe_model, fipe_value, fipe_reference, fipe_status, fipe_candidates, fipe_checked_at,
  offer_value, visits, city, state, capital_distance_km, end_date, offer_data, description, alerts, matched_terms,
  data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, reviewed_by, reviewed_at,
  review_reason, first_seen_at, last_seen_at, created_at, updated_at)
select id, search_id, offer_id, event_id, event_description, is_private_event, manager_id,
  manager_name, seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year, mileage_km,
  null, null, null, null, null, '[]'::jsonb, null,
  offer_value, visits, city, state, capital_distance_km, end_date, offer_data, description, alerts, matched_terms,
  data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, reviewed_by, reviewed_at,
  review_reason, first_seen_at, last_seen_at, created_at, updated_at
  from public.screening_offers;

alter table public.screening_offer_updates drop constraint screening_offer_updates_screening_offer_id_fkey;
drop table public.screening_offers;
alter table public.screening_offers_new rename to screening_offers;

alter table public.screening_offers
  add constraint screening_offers_pkey primary key (id),
  add constraint screening_offers_offer_id_key unique (offer_id),
  add constraint screening_offers_search_id_fkey foreign key (search_id)
    references public.screening_searches (id) on update cascade on delete restrict,
  add constraint screening_offers_alerts_check check (jsonb_typeof(alerts) = 'array'),
  add constraint screening_offers_mileage_km_check check (mileage_km is null or mileage_km > 0),
  add constraint screening_offers_fipe_code_check check (fipe_code is null or fipe_code ~ '^\d{6}-\d$'),
  add constraint screening_offers_fipe_value_check check (fipe_value is null or fipe_value > 0),
  add constraint screening_offers_fipe_status_check check (fipe_status is null or fipe_status = any (array['found'::text, 'options'::text, 'not_found'::text])),
  add constraint screening_offers_fipe_candidates_check check (jsonb_typeof(fipe_candidates) = 'array'),
  add constraint screening_offers_state_check check (state is null or state ~ '^[A-Z]{2}$'),
  add constraint screening_offers_status_check check (status = any (array['preselected'::text, 'approved'::text, 'enabled'::text, 'disabled'::text, 'rejected'::text, 'excluded'::text])),
  add constraint screening_offers_exclusion_reasons_check check (
    (exclusion_reasons <@ array['manager_not_allowed'::text, 'seller_blocked'::text, 'above_max_age'::text, 'subcategory_not_allowed'::text,
                                'term_found'::text, 'below_min_value'::text, 'damaged_items'::text, 'bad_engine'::text,
                                'above_max_mileage'::text, 'below_fipe'::text])
    and ((status = 'excluded') = (cardinality(exclusion_reasons) >= 1))),
  add constraint screening_offers_rejected_reason_check check (
    status <> 'rejected' or length(btrim(coalesce(review_reason, ''))) between 1 and 500);

create index idx_screening_offers_search_id on public.screening_offers using btree (search_id);
create index idx_screening_offers_search_status on public.screening_offers using btree (search_id, status, end_date) where (hidden_at is null);
create index idx_screening_offers_end_date on public.screening_offers using btree (end_date) where ((hidden_at is null) and (status = 'preselected'));
create index idx_screening_offers_search_last_seen on public.screening_offers using btree (search_id, last_seen_at) where ((hidden_at is null) and (closed_at is null));
create index idx_screening_offers_manager_id on public.screening_offers using btree (manager_id);
create index idx_screening_offers_created_at_desc on public.screening_offers using btree (created_at desc);
create index idx_screening_offers_excluded_manager on public.screening_offers using btree (search_id, manager_id) where (status = 'excluded');
create index idx_screening_offers_excluded_seller on public.screening_offers using btree (search_id, seller_id) where (status = 'excluded');
create index idx_screening_offers_fipe_pending on public.screening_offers using btree (first_seen_at desc)
  where (fipe_checked_at is null and status in ('preselected', 'approved') and hidden_at is null and closed_at is null);

create trigger trg_updated_at_screening_offers
  before update on public.screening_offers
  for each row execute function public.handle_updated_at();

alter table public.screening_offers enable row level security;
revoke all on public.screening_offers from public, anon, authenticated;
grant all on public.screening_offers to service_role;
create policy "Sem_Acesso_Direto" on public.screening_offers
  as restrictive for all to anon, authenticated using (false) with check (false);

comment on table public.screening_offers is
  'Screening (pré-seleção): lotes encontrados pela busca. offer_data = oferta no formato do card da vitrine; description = descrição completa; alerts = [{type, term?, excerpt?, value?}]; matched_terms = termos que tiraram o lote da lista; mileage_km = quilometragem pelo texto; fipe_* = valor FIPE do veículo (só no nosso banco). status: preselected / approved / enabled / disabled / rejected / excluded (Fora dos filtros, motivos em exclusion_reasons = manager_not_allowed, seller_blocked, above_max_age, subcategory_not_allowed, term_found, below_min_value, damaged_items, bad_engine, above_max_mileage, below_fipe). hidden_at = encerrado sem avaliação; closed_at = encerrado na Superbid. Toda mudança de situação grava screening_offer_updates.';
comment on column public.screening_offers.mileage_km is 'Quilometragem tirada do título/descrição ("Quilometragem acima de: N", "N KM", "KM: N"); vazio quando não informada ou zero.';
comment on column public.screening_offers.fipe_code is 'Código Fipe do veículo (da Superbid, achado pela busca ou escolhido no Screening).';
comment on column public.screening_offers.fipe_model is 'Modelo na tabela FIPE correspondente ao fipe_code.';
comment on column public.screening_offers.fipe_value is 'Valor FIPE (R$) do modelo/ano no mês de fipe_reference. Só no nosso banco: usado no corte min_fipe_percent.';
comment on column public.screening_offers.fipe_reference is 'Mês de referência da tabela FIPE do fipe_value (ex.: "dezembro de 2026").';
comment on column public.screening_offers.fipe_status is 'Resultado da consulta FIPE: found (um modelo), options (várias versões; escolher no Screening), not_found (sem tabela/marca/modelo/ano). Vazio = ainda não consultado.';
comment on column public.screening_offers.fipe_candidates is 'Versões encontradas na FIPE quando fipe_status = options ([{brand, model, model_year, fipe_code, price, reference_month}]).';
comment on column public.screening_offers.fipe_checked_at is 'Quando a FIPE foi consultada. Vazio em pré-selecionado/aprovado = pendente para o motor.';
comment on column public.screening_offers.visits is 'Visitas do lote na Superbid na última leitura (campo visits da API de ofertas).';
comment on column public.screening_offers.matched_terms is 'Termos de exclusão achados no título/descrição (tag na foto e filtro).';
comment on column public.screening_offers.closed_at is 'Screening: quando o lote encerrou na Superbid (conferido pelo id). Habilitado com closed_at = Habilitado encerrado.';

alter table public.screening_offer_updates add constraint screening_offer_updates_screening_offer_id_fkey
  foreign key (screening_offer_id) references public.screening_offers (id) on delete cascade;

-- -----------------------------------------------------------------------------
-- 3) Motivos de exclusão com a FIPE
-- -----------------------------------------------------------------------------
drop function if exists public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric);

create or replace function public.get_screening_exclusion_reasons(
  p_search_id uuid, p_manager_id bigint, p_seller_id text, p_manufacture_year integer, p_model_year integer,
  p_subcategory_id integer, p_text text default null, p_offer_value numeric default null, p_fipe_value numeric default null)
returns text[]
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $$
declare
  v_search public.screening_searches%rowtype;
  v_reasons text[] := '{}';
  v_laudo jsonb;
begin
  select * into v_search from public.screening_searches where id = p_search_id;
  if p_manager_id is null or not exists (
    select 1 from public.screening_managers
    where search_id = p_search_id and manager_id = p_manager_id and is_active) then
    v_reasons := v_reasons || 'manager_not_allowed'::text;
  end if;
  if p_seller_id is not null and exists (
    select 1 from public.screening_blocked_sellers
    where search_id = p_search_id and seller_id = p_seller_id and is_active) then
    v_reasons := v_reasons || 'seller_blocked'::text;
  end if;
  -- Idade: ano corrente - ano de fabricação; sem ano de fabricação não exclui (vira alerta)
  if v_search.max_age_years is not null and p_manufacture_year is not null
     and extract(year from (now() at time zone 'America/Sao_Paulo'))::integer - p_manufacture_year > v_search.max_age_years then
    v_reasons := v_reasons || 'above_max_age'::text;
  end if;
  if cardinality(v_search.allowed_subcategory_ids) > 0
     and (p_subcategory_id is null or not (p_subcategory_id = any (v_search.allowed_subcategory_ids))) then
    v_reasons := v_reasons || 'subcategory_not_allowed'::text;
  end if;
  -- Termo que tira da lista no título ou na descrição
  if cardinality(v_search.exclusion_terms) > 0
     and jsonb_array_length(public.screening_term_matches(v_search.exclusion_terms, p_text, 'excluded_term')) > 0 then
    v_reasons := v_reasons || 'term_found'::text;
  end if;
  -- Quilometragem acima do máximo (pelo texto; sem km informada não exclui)
  if v_search.max_mileage_km is not null
     and coalesce(public.screening_mileage_from_text(p_text), 0) > v_search.max_mileage_km then
    v_reasons := v_reasons || 'above_max_mileage'::text;
  end if;
  -- Valor (lance atual/venda) abaixo do mínimo
  if v_search.min_offer_value is not null and p_offer_value is not null and p_offer_value < v_search.min_offer_value then
    v_reasons := v_reasons || 'below_min_value'::text;
  end if;
  -- Valor muito abaixo da FIPE (provável sinistro/destruído); sem FIPE não exclui
  if v_search.min_fipe_percent is not null and p_offer_value is not null and coalesce(p_fipe_value, 0) > 0
     and p_offer_value < p_fipe_value * v_search.min_fipe_percent / 100 then
    v_reasons := v_reasons || 'below_fipe'::text;
  end if;
  -- Laudo: itens avariados acima do máximo e motor ruim
  if v_search.max_damaged_items is not null or v_search.exclude_bad_engine then
    v_laudo := public.screening_laudo(p_text);
    if v_search.max_damaged_items is not null and (v_laudo->>'damaged_items')::integer > v_search.max_damaged_items then
      v_reasons := v_reasons || 'damaged_items'::text;
    end if;
    if v_search.exclude_bad_engine and (v_laudo->>'engine_bad')::boolean then
      v_reasons := v_reasons || 'bad_engine'::text;
    end if;
  end if;
  return v_reasons;
end;
$$;
revoke execute on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric, numeric) to service_role;

create or replace function public.recalculate_screening_search(p_search_id uuid, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_search public.screening_searches%rowtype;
  v_offer record;
  v_reasons text[];
  v_excluded integer := 0;
  v_reopened integer := 0;
begin
  select * into v_search from public.screening_searches where id = p_search_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;

  -- Termos e alertas de termo de todos os lotes da busca
  update public.screening_offers o set
    alerts = (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(o.alerts) a
               where coalesce(a->>'type', '') not in ('term', 'excluded_term'))
             || x.terms,
    matched_terms = public.screening_matched_terms(x.terms)
  from (
    select i.id,
           public.screening_term_matches(v_search.exclusion_terms,
             coalesce(i.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(i.description, ''), 'excluded_term')
           || public.screening_term_matches(v_search.alert_terms,
             coalesce(i.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(i.description, ''), 'term') as terms
      from public.screening_offers i
     where i.search_id = p_search_id
  ) x
  where o.id = x.id;

  for v_offer in
    select id, status, exclusion_reasons, manager_id, seller_id, manufacture_year, model_year, subcategory_id, offer_value, fipe_value,
           coalesce(offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(description, '') as search_text
      from public.screening_offers
     where search_id = p_search_id and status in ('preselected', 'excluded')
       and hidden_at is null and closed_at is null
     for update
  loop
    v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_offer.manager_id, v_offer.seller_id,
                                                        v_offer.manufacture_year, v_offer.model_year, v_offer.subcategory_id,
                                                        v_offer.search_text, v_offer.offer_value, v_offer.fipe_value);
    if v_offer.status = 'preselected' and cardinality(v_reasons) > 0 then
      update public.screening_offers set status = 'excluded', exclusion_reasons = v_reasons where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'EXCLUDE', 'preselected', 'excluded', coalesce(p_actor, 'system'),
              jsonb_build_object('reason', 'config_change', 'exclusion_reasons', to_jsonb(v_reasons)));
      v_excluded := v_excluded + 1;
    elsif v_offer.status = 'excluded' and cardinality(v_reasons) = 0 then
      update public.screening_offers set status = 'preselected', exclusion_reasons = '{}' where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'REOPEN', 'excluded', 'preselected', coalesce(p_actor, 'system'),
              jsonb_build_object('reason', 'config_change'));
      v_reopened := v_reopened + 1;
    elsif v_offer.status = 'excluded' and v_reasons is distinct from v_offer.exclusion_reasons then
      update public.screening_offers set exclusion_reasons = v_reasons where id = v_offer.id;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'excluded', v_excluded, 'reopened', v_reopened);
end;
$$;

-- save_screening_offer (migração 20261205280000): só a chamada dos motivos muda, para passar o valor
-- FIPE gravado (v_old.fipe_value). Troca por texto, conferindo que o trecho existe.
do $do$
declare
  v_def text := pg_get_functiondef('public.save_screening_offer(uuid,uuid,jsonb)'::regprocedure);
  v_from text := 'coalesce(nullif(p_offer->>''offer_value'', '''')::numeric, v_old.offer_value));';
  v_to text := 'coalesce(nullif(p_offer->>''offer_value'', '''')::numeric, v_old.offer_value), v_old.fipe_value);';
begin
  if position(v_from in v_def) = 0 then
    raise exception 'save_screening_offer: chamada de get_screening_exclusion_reasons não encontrada';
  end if;
  execute replace(v_def, v_from, v_to);
end
$do$;

-- -----------------------------------------------------------------------------
-- 4) RPCs da FIPE (motor e Edge Function fipe-lookup)
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_fipe_targets(p_ids uuid[] default null, p_limit integer default 40)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
begin
  return jsonb_build_object('ok', true, 'offers', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'offer_id', o.offer_id,
      'vehicle_type', case when s.search_key ilike '%caminh%' then 'trucks' else 'cars' end,
      'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
      'model_year', o.model_year,
      'fipe_code', nullif(o.offer_data->'offer'->'vehicle_details'->>'fipe_code', '')) order by o.first_seen_at desc)
    from (
      select i.* from public.screening_offers i
       where i.status in ('preselected', 'approved') and i.hidden_at is null and i.closed_at is null
         and (case when cardinality(p_ids) > 0 then i.id = any (p_ids) else i.fipe_checked_at is null end)
       order by i.first_seen_at desc
       limit v_limit
    ) o
    join public.screening_searches s on s.id = o.search_id), '[]'::jsonb));
end;
$$;

create or replace function public.save_screening_offer_fipe(p_screening_offer_id uuid, p_result jsonb, p_actor text)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_offer public.screening_offers%rowtype;
  v_status text := p_result->>'status';
  v_first jsonb;
  v_code text;
  v_value numeric(14,2);
  v_reasons text[];
  v_below boolean := false;
begin
  if p_result is null or jsonb_typeof(p_result) <> 'object' or v_status is null or v_status not in ('found', 'options', 'not_found', 'chosen') then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  -- chosen: a pessoa escolheu uma das versões já gravadas (fipe_candidates) pelo Código Fipe
  if v_status = 'chosen' then
    select c into v_first from jsonb_array_elements(v_offer.fipe_candidates) c
     where c->>'fipe_code' = p_result->>'fipe_code' limit 1;
    if v_first is null then
      return jsonb_build_object('ok', false, 'error', 'fipe_not_in_candidates');
    end if;
    v_status := 'found';
  elsif v_status = 'found' then
    v_first := p_result->'candidates'->0;
  end if;

  v_code := nullif(v_first->>'fipe_code', '');
  if v_code is not null and v_code !~ '^\d{6}-\d$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_fipe_code');
  end if;
  -- "R$ 478.440,00" -> 478440.00
  begin
    v_value := nullif(replace(replace(regexp_replace(coalesce(v_first->>'price', ''), '[^0-9,.]', '', 'g'), '.', ''), ',', '.'), '')::numeric;
  exception when others then
    v_value := null;
  end;

  update public.screening_offers set
    fipe_code = v_code,
    fipe_model = case when v_status = 'found' then nullif(left(v_first->>'model', 200), '') end,
    fipe_value = case when v_value > 0 then v_value end,
    fipe_reference = case when v_status = 'found' then nullif(left(v_first->>'reference_month', 40), '') end,
    fipe_status = v_status,
    fipe_candidates = case when v_status = 'options' then coalesce(p_result->'candidates', '[]'::jsonb) else '[]'::jsonb end,
    fipe_checked_at = now()
  where id = v_offer.id;

  -- Corte pela FIPE: só pré-selecionado sai sozinho; aprovado fica (decisão de quem aprovou)
  if v_offer.status = 'preselected' and v_value > 0 then
    v_reasons := public.get_screening_exclusion_reasons(v_offer.search_id, v_offer.manager_id, v_offer.seller_id,
      v_offer.manufacture_year, v_offer.model_year, v_offer.subcategory_id,
      coalesce(v_offer.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(v_offer.description, ''),
      v_offer.offer_value, v_value);
    if 'below_fipe' = any (v_reasons) then
      v_below := true;
      update public.screening_offers set status = 'excluded', exclusion_reasons = v_reasons where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'EXCLUDE', 'preselected', 'excluded', coalesce(nullif(btrim(p_actor), ''), 'system'),
              jsonb_build_object('reason', 'fipe', 'exclusion_reasons', to_jsonb(v_reasons),
                                 'fipe_code', v_code, 'fipe_value', v_value, 'offer_value', v_offer.offer_value));
    end if;
  end if;
  return jsonb_build_object('ok', true, 'status', v_status, 'below_fipe', v_below);
end;
$$;

revoke execute on function public.get_screening_fipe_targets(uuid[], integer) from public, anon, authenticated;
revoke execute on function public.save_screening_offer_fipe(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.get_screening_fipe_targets(uuid[], integer) to db_edge_worker, service_role;
grant execute on function public.save_screening_offer_fipe(uuid, jsonb, text) to db_edge_worker, service_role;
comment on function public.get_screening_fipe_targets(uuid[], integer) is
  'Screening: lotes para consultar a FIPE (pendentes ou os informados; só pré-selecionados e aprovados). Motor e fipe-lookup.';
comment on function public.save_screening_offer_fipe(uuid, jsonb, text) is
  'Screening: grava o resultado da FIPE do lote e, em pré-selecionado, aplica o corte min_fipe_percent (below_fipe).';

-- -----------------------------------------------------------------------------
-- 5) Telas: lista de lotes (bloco fipe), configuração e gravação da busca
-- -----------------------------------------------------------------------------
-- get_screening_offers (migração 20261205320000): acrescenta o bloco "fipe" (objeto único, por causa
-- do limite de 100 argumentos do jsonb_build_object) e o % mínimo da busca. Troca por texto, conferida.
do $do$
declare
  v_def text := pg_get_functiondef('public.get_screening_offers(uuid,text,boolean,integer,integer,text,text[],bigint,bigint,text)'::regprocedure);
  v_a1 text := 's.max_damaged_items as search_max_damaged,';
  v_a2 text := '''mileage_km'', x.mileage_km,';
begin
  if position(v_a1 in v_def) = 0 or position(v_a2 in v_def) = 0 then
    raise exception 'get_screening_offers: trechos esperados não encontrados';
  end if;
  v_def := replace(v_def, v_a1, v_a1 || ' s.min_fipe_percent as search_min_fipe_percent,');
  v_def := replace(v_def, v_a2, v_a2 || '
           ''fipe'', jsonb_build_object(''code'', x.fipe_code, ''model'', x.fipe_model, ''value'', x.fipe_value,
             ''reference'', x.fipe_reference, ''status'', x.fipe_status, ''candidates'', x.fipe_candidates,
             ''checked_at'', x.fipe_checked_at, ''min_percent'', x.search_min_fipe_percent),');
  execute v_def;
end
$do$;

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
        'max_mileage_km', s.max_mileage_km, 'min_offer_value', s.min_offer_value, 'min_fipe_percent', s.min_fipe_percent,
        'max_damaged_items', s.max_damaged_items, 'exclude_bad_engine', s.exclude_bad_engine,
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

create or replace function public.save_screening_search(p_payload jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_id uuid;
  v_max_age integer;
  v_distance integer;
  v_subcats integer[];
  v_terms text[];
  v_excl text[];
  v_min_value numeric(14, 2);
  v_min_fipe numeric(5, 2);
  v_max_damaged integer;
  v_max_km integer;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  begin
    v_max_age := nullif(p_payload->>'max_age_years', '')::integer;
    v_min_value := nullif(p_payload->>'min_offer_value', '')::numeric(14, 2);
    v_min_fipe := nullif(p_payload->>'min_fipe_percent', '')::numeric(5, 2);
    v_max_damaged := nullif(p_payload->>'max_damaged_items', '')::integer;
    v_max_km := nullif(p_payload->>'max_mileage_km', '')::integer;
    v_distance := nullif(p_payload->>'max_capital_distance_km', '')::integer;
    v_subcats := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
                   coalesce(p_payload->'allowed_subcategory_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_terms := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                 coalesce(p_payload->'alert_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_excl := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                coalesce(p_payload->'exclusion_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  if exists (select 1 from unnest(v_terms || v_excl) t where length(t) > 100)
     or cardinality(v_terms) > 100 or cardinality(v_excl) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_alert_terms');
  end if;

  begin
    if p_payload ? 'id' then
      update public.screening_searches set
        name = btrim(p_payload->>'name'),
        offer_filter = btrim(p_payload->>'offer_filter'),
        max_age_years = v_max_age,
        min_offer_value = v_min_value,
        min_fipe_percent = v_min_fipe,
        max_damaged_items = v_max_damaged,
        max_mileage_km = v_max_km,
        exclude_bad_engine = coalesce((p_payload->>'exclude_bad_engine')::boolean, exclude_bad_engine),
        allowed_subcategory_ids = v_subcats,
        alert_terms = v_terms,
        exclusion_terms = v_excl,
        max_capital_distance_km = v_distance,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_actor.email
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_searches (search_key, name, offer_filter, max_age_years, max_mileage_km, min_offer_value,
        min_fipe_percent, max_damaged_items, exclude_bad_engine, allowed_subcategory_ids, alert_terms, exclusion_terms,
        max_capital_distance_km, is_active, updated_by)
      values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
              v_max_age, v_max_km, v_min_value, v_min_fipe, v_max_damaged,
              coalesce((p_payload->>'exclude_bad_engine')::boolean, false), v_subcats, v_terms, v_excl, v_distance,
              coalesce((p_payload->>'is_active')::boolean, false), v_actor.email)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'search_key_in_use');
    when check_violation or not_null_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;

  -- Recalcula os lotes já gravados da busca (agente, vendedor, idade, subcategoria, termos, FIPE)
  perform public.recalculate_screening_search(v_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- Lote resumido do e-mail diário (igual à migração 20261205360000; recriada porque usa o tipo da linha)
create or replace function public.screening_digest_card(o public.screening_offers)
returns jsonb
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select jsonb_build_object(
    'offer_id', o.offer_id,
    'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
    'offer_value', o.offer_value,
    'city', o.city,
    'state', o.state,
    'end_date', o.end_date,
    'photo', (select p->>'link' from jsonb_array_elements(coalesce(o.offer_data->'offer'->'photos', '[]'::jsonb)) p
               order by (p->>'highlight')::boolean desc nulls last limit 1),
    'manager_name', o.manager_name,
    'seller_name', o.seller_name,
    'mileage_km', o.mileage_km,
    'manufacture_year', o.manufacture_year,
    'model_year', o.model_year,
    'exclusion_reasons', to_jsonb(o.exclusion_reasons),
    'matched_terms', to_jsonb(o.matched_terms));
$$;
revoke execute on function public.screening_digest_card(public.screening_offers) from public, anon, authenticated;

commit;
