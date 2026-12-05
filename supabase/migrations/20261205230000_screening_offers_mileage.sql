-- =============================================================================
-- Screening: quilometragem do veículo e screening_offers com as colunas em ordem
--
-- 1) screening_offers.mileage_km: quilometragem tirada do título e da descrição, nesta ordem:
--    "Quilometragem acima de: 158188", "88.763 KM", "KM: 45000". Zero ("00000" = KM não coletado)
--    fica vazio. Calculada em save_screening_offer e preenchida agora nos lotes gravados.
-- 2) A tabela é recriada com as colunas na ordem dos dados (sem colunas novas no fim): cria a
--    nova, copia os lotes, apaga a antiga e renomeia; refaz chaves, CHECKs, índices, gatilho, RLS,
--    política, permissões, comentários e a FK de screening_offer_updates. Os ids não mudam.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) Quilometragem pelo texto
-- -----------------------------------------------------------------------------
create or replace function public.screening_mileage_from_text(p_text text)
returns integer
language plpgsql
immutable
set search_path to 'public', 'pg_temp'
as $$
declare
  v_plain text := lower(regexp_replace(coalesce(p_text, ''), '<[^>]*>', ' ', 'g'));
  v_m text[];
  v_km bigint;
begin
  v_m := regexp_match(v_plain, 'quilometragem[^0-9]{0,25}([0-9][0-9\.]{0,9})');
  if v_m is null then
    v_m := regexp_match(v_plain, '([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{2,7})\s*km\M');
  end if;
  if v_m is null then
    v_m := regexp_match(v_plain, '\mkm\s*[:\-]?\s*([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{2,7})');
  end if;
  if v_m is null then
    return null;
  end if;
  v_km := nullif(regexp_replace(v_m[1], '\.', '', 'g'), '')::bigint;
  if v_km is null or v_km <= 0 or v_km > 3000000 then
    return null;
  end if;
  return v_km::integer;
end;
$$;
revoke execute on function public.screening_mileage_from_text(text) from public, anon;

-- -----------------------------------------------------------------------------
-- 2) Tabela recriada com as colunas em ordem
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
  offer_value numeric(14,2),
  visits integer,
  city text,
  state text,
  capital_distance_km numeric(8,1),
  end_date timestamp with time zone,
  offer_data jsonb not null default '{}'::jsonb,
  description text,
  alerts jsonb not null default '[]'::jsonb,
  matched_terms text[] not null default '{}'::text[],
  data_complete boolean not null default false,
  fetched_at timestamp with time zone,
  status text not null default 'preselected'::text,
  exclusion_reasons text[] not null default '{}'::text[],
  enabled_at timestamp with time zone,
  hidden_at timestamp with time zone,
  closed_at timestamp with time zone,
  reviewed_by text,
  reviewed_at timestamp with time zone,
  review_reason text,
  first_seen_at timestamp with time zone not null default now(),
  last_seen_at timestamp with time zone not null default now(),
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

insert into public.screening_offers_new (id, search_id, offer_id, event_id, event_description, is_private_event, manager_id, manager_name, seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year, mileage_km, offer_value, visits, city, state, capital_distance_km, end_date, offer_data, description, alerts, matched_terms, data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, reviewed_by, reviewed_at, review_reason, first_seen_at, last_seen_at, created_at, updated_at)
select id, search_id, offer_id, event_id, event_description, is_private_event, manager_id, manager_name, seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year, public.screening_mileage_from_text(coalesce(offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(description, '')), offer_value, visits, city, state, capital_distance_km, end_date, offer_data, description, alerts, matched_terms, data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, reviewed_by, reviewed_at, review_reason, first_seen_at, last_seen_at, created_at, updated_at
  from public.screening_offers;

alter table public.screening_offer_updates drop constraint screening_offer_updates_screening_offer_id_fkey;
drop table public.screening_offers;
alter table public.screening_offers_new rename to screening_offers;

alter table public.screening_offers
  add constraint screening_offers_pkey primary key (id),
  add constraint screening_offers_offer_id_key unique (offer_id),
  add constraint screening_offers_search_id_fkey foreign key (search_id) references public.screening_searches (id) on delete restrict,
  add constraint screening_offers_alerts_check check (jsonb_typeof(alerts) = 'array'),
  add constraint screening_offers_exclusion_reasons_check
    check (exclusion_reasons <@ array['manager_not_allowed', 'seller_blocked', 'above_max_age', 'subcategory_not_allowed', 'term_found']::text[]
           and (status = 'excluded') = (cardinality(exclusion_reasons) >= 1)),
  add constraint screening_offers_rejected_reason_check
    check (status <> 'rejected' or (length(btrim(coalesce(review_reason, ''))) between 1 and 500)),
  add constraint screening_offers_state_check check (state is null or state ~ '^[A-Z]{2}$'),
  add constraint screening_offers_status_check
    check (status in ('preselected', 'approved', 'enabled', 'disabled', 'rejected', 'excluded')),
  add constraint screening_offers_mileage_km_check check (mileage_km is null or mileage_km > 0);

alter table public.screening_offer_updates
  add constraint screening_offer_updates_screening_offer_id_fkey
  foreign key (screening_offer_id) references public.screening_offers (id) on delete cascade;

create index idx_screening_offers_search_id on public.screening_offers using btree (search_id);
create index idx_screening_offers_created_at_desc on public.screening_offers using btree (created_at desc);
create index idx_screening_offers_search_status on public.screening_offers using btree (search_id, status, end_date)
  where hidden_at is null;
create index idx_screening_offers_manager_id on public.screening_offers using btree (manager_id);
create index idx_screening_offers_excluded_manager on public.screening_offers using btree (search_id, manager_id)
  where status = 'excluded';
create index idx_screening_offers_excluded_seller on public.screening_offers using btree (search_id, seller_id)
  where status = 'excluded';
create index idx_screening_offers_end_date on public.screening_offers using btree (end_date)
  where hidden_at is null and status = 'preselected';
create index idx_screening_offers_search_last_seen on public.screening_offers using btree (search_id, last_seen_at)
  where hidden_at is null and closed_at is null;

create trigger trg_updated_at_screening_offers
  before update on public.screening_offers
  for each row execute function public.handle_updated_at();

alter table public.screening_offers enable row level security;
revoke all on public.screening_offers from public, anon, authenticated;
grant all on public.screening_offers to service_role;
create policy "Sem_Acesso_Direto" on public.screening_offers
  as restrictive for all to anon, authenticated using (false) with check (false);

comment on table public.screening_offers is
  'Screening (pré-seleção): lotes encontrados pela busca. offer_data = oferta no formato do card da vitrine; description = descrição completa; alerts = [{type, term?, excerpt?, value?}]; matched_terms = termos que tiraram o lote da lista; mileage_km = quilometragem pelo texto. status: preselected / approved / enabled / disabled / rejected / excluded (Fora dos filtros, motivos em exclusion_reasons = manager_not_allowed, seller_blocked, above_max_age, subcategory_not_allowed, term_found). hidden_at = encerrado sem avaliação; closed_at = encerrado na Superbid. Toda mudança de situação grava screening_offer_updates.';
comment on column public.screening_offers.mileage_km is 'Quilometragem tirada do título/descrição ("Quilometragem acima de: N", "N KM", "KM: N"); vazio quando não informada ou zero.';
comment on column public.screening_offers.visits is 'Visitas do lote na Superbid na última leitura (campo visits da API de ofertas).';
comment on column public.screening_offers.matched_terms is 'Termos de exclusão achados no título/descrição (tag na foto e filtro).';
comment on column public.screening_offers.closed_at is
  'Screening: quando o lote encerrou na Superbid (conferido pelo id). Habilitado com closed_at = Habilitado encerrado.';

-- -----------------------------------------------------------------------------
-- 3) Gravação do lote: quilometragem
-- -----------------------------------------------------------------------------
create or replace function public.save_screening_offer(p_run_id uuid, p_search_id uuid, p_offer jsonb)
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_run public.screening_runs%rowtype;
  v_search public.screening_searches%rowtype;
  v_old public.screening_offers%rowtype;
  v_exists boolean;
  v_offer_id bigint;
  v_manager_id bigint;
  v_seller_id text;
  v_subcategory_id integer;
  v_manufacture_year integer;
  v_model_year integer;
  v_city text;
  v_state text;
  v_is_private boolean;
  v_has_keyword boolean;
  v_is_closed boolean;
  v_data_complete boolean;
  v_reasons text[] := '{}';
  v_alerts jsonb;
  v_distance numeric;
  v_city_found boolean := false;
  v_status text;
  v_operation text;
  v_hide boolean := false;
  v_id uuid;
  v_text text;
  v_terms jsonb;
begin
  -- Execução e busca
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  select * into v_search from public.screening_searches where id = p_search_id;
  if not found or not v_search.is_active
     or (cardinality(v_run.search_ids) > 0 and not (p_search_id = any (v_run.search_ids))) then
    return jsonb_build_object('ok', false, 'error', 'search_not_in_run');
  end if;

  -- Entrada
  if p_offer is null or jsonb_typeof(p_offer) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  begin
    v_offer_id := (p_offer->>'offer_id')::bigint;
    v_manager_id := nullif(p_offer->>'manager_id', '')::bigint;
    v_subcategory_id := nullif(p_offer->>'subcategory_id', '')::integer;
    v_manufacture_year := nullif(p_offer->>'manufacture_year', '')::integer;
    v_model_year := nullif(p_offer->>'model_year', '')::integer;
    v_is_private := coalesce((p_offer->>'is_private_event')::boolean, false);
    v_has_keyword := coalesce((p_offer->>'has_financing_keyword')::boolean, false);
    v_is_closed := coalesce((p_offer->>'is_closed')::boolean, false);
    v_data_complete := coalesce((p_offer->>'data_complete')::boolean, false);
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end;
  if v_offer_id is null or v_offer_id <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  if p_offer ? 'offer_data' and jsonb_typeof(p_offer->'offer_data') <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  if p_offer ? 'alerts' and jsonb_typeof(p_offer->'alerts') <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  v_seller_id := nullif(btrim(p_offer->>'seller_id'), '');
  v_city := nullif(btrim(p_offer->>'city'), '');
  v_state := upper(nullif(btrim(p_offer->>'state'), ''));
  if v_state is not null and v_state !~ '^[A-Z]{2}$' then
    v_state := null;
  end if;

  select * into v_old from public.screening_offers where offer_id = v_offer_id;
  v_exists := found;
  -- O lote é de uma busca só (o primeiro que achou)
  if v_exists and v_old.search_id <> p_search_id then
    return jsonb_build_object('ok', true, 'skipped', 'other_search', 'status', v_old.status);
  end if;
  -- Lote conhecido: campo que não veio (ex.: lote encerrado, fora da listagem) fica com o valor gravado
  if v_exists then
    if not (p_offer ? 'manager_id') then v_manager_id := v_old.manager_id; end if;
    if not (p_offer ? 'seller_id') then v_seller_id := v_old.seller_id; end if;
    if not (p_offer ? 'subcategory_id') then v_subcategory_id := v_old.subcategory_id; end if;
    if not (p_offer ? 'manufacture_year') then v_manufacture_year := v_old.manufacture_year; end if;
    if not (p_offer ? 'model_year') then v_model_year := v_old.model_year; end if;
    if not (p_offer ? 'is_private_event') then v_is_private := v_old.is_private_event; end if;
    v_city := coalesce(v_city, v_old.city);
    v_state := coalesce(v_state, v_old.state);
  end if;

  -- Motivos de exclusão (pela configuração da busca; mesma regra do recálculo)
  -- Sem ano na ficha: tira do título
  if v_manufacture_year is null then
    declare
      v_years integer[] := public.screening_years_from_title(
        coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description'));
    begin
      v_manufacture_year := v_years[1];
      v_model_year := coalesce(v_model_year, v_years[2]);
    end;
  end if;

  -- Texto para os termos: título (offer_data) + descrição; sem eles na entrada, os já gravados
  v_text := coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description', '')
            || ' | ' || coalesce(p_offer->>'description', v_old.description, '');
  v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_manager_id, v_seller_id,
                                                      v_manufacture_year, v_model_year, v_subcategory_id, v_text);

  -- Cidade (sem o " - UF" que a Superbid acrescenta), UF (deduzida pelo nome se vier vazia e o nome
  -- for único no país) e distância até a capital da UF: locate_screening_city
  select l.city, l.state, l.capital_distance_km, l.found
    into v_city, v_state, v_distance, v_city_found
    from public.locate_screening_city(v_city, v_state) l;

  -- Alertas: os da Edge Function (sem os tipos que o banco calcula) + os do banco
  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_alerts
    from jsonb_array_elements(coalesce(p_offer->'alerts', '[]'::jsonb)) a
   where jsonb_typeof(a) = 'object'
     and coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term');
  if v_is_private then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'private_event'));
  end if;
  if not v_city_found then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'city_not_found'));
  elsif v_search.max_capital_distance_km is not null and v_distance > v_search.max_capital_distance_km then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'capital_distance', 'value', v_distance));
  end if;
  -- Termos achados no título/descrição: os que tiram da lista (excluded_term) e os de alerta (term)
  v_terms := public.screening_term_matches(v_search.exclusion_terms, v_text, 'excluded_term')
          || public.screening_term_matches(v_search.alert_terms, v_text, 'term');
  v_alerts := v_alerts || v_terms;
  -- Busca com idade máxima e lote sem ano de fabricação: entra, com alerta
  if v_search.max_age_years is not null and v_manufacture_year is null then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'year_missing'));
  end if;

  -- Situação
  if not v_exists then
    if v_has_keyword then v_status := 'enabled'; v_operation := 'ENABLE';
    elsif cardinality(v_reasons) > 0 then v_status := 'excluded'; v_operation := 'EXCLUDE';
    else v_status := 'preselected'; v_operation := 'PRESELECT';
    end if;
  else
    v_status := v_old.status;
    if v_has_keyword and v_old.status <> 'enabled' then
      v_status := 'enabled'; v_operation := 'ENABLE';
    elsif not v_has_keyword and v_old.status = 'enabled' then
      v_status := 'disabled'; v_operation := 'DISABLE';
    elsif v_old.status = 'preselected' and cardinality(v_reasons) > 0 then
      v_status := 'excluded'; v_operation := 'EXCLUDE';
    elsif v_old.status = 'excluded' and cardinality(v_reasons) = 0 then
      v_status := 'preselected'; v_operation := 'REOPEN';
    end if;
  end if;
  -- Lote encerrado (conferido pelo id): não muda de situação (sem a listagem, a palavra de
  -- financiamento não vem; um Habilitado vira "Habilitado encerrado" pelo closed_at)
  if v_is_closed and v_exists then
    v_status := v_old.status;
    v_operation := null;
  end if;
  -- Encerrado sem avaliação: some da tela (o HIDE vem depois da mudança de situação, se houver)
  if v_is_closed and v_status in ('preselected', 'excluded')
     and (not v_exists or v_old.hidden_at is null) then
    v_hide := true;
  end if;

  if not v_exists then
    insert into public.screening_offers (
      search_id, offer_id, event_id, event_description, is_private_event, manager_id, manager_name,
      seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year,
      offer_value, city, state, capital_distance_km, end_date, offer_data, description, alerts,
      data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, visits, matched_terms, mileage_km
    ) values (
      p_search_id, v_offer_id, nullif(p_offer->>'event_id', '')::bigint, left(p_offer->>'event_description', 500),
      v_is_private, v_manager_id, left(p_offer->>'manager_name', 200),
      v_seller_id, left(p_offer->>'seller_name', 200), v_subcategory_id, left(p_offer->>'subcategory_name', 200),
      v_manufacture_year, v_model_year, nullif(p_offer->>'offer_value', '')::numeric(14, 2),
      left(v_city, 120), v_state, v_distance, nullif(p_offer->>'end_date', '')::timestamptz,
      coalesce(p_offer->'offer_data', '{}'::jsonb), p_offer->>'description', v_alerts,
      v_data_complete, case when v_data_complete then now() end,
      v_status, case when v_status = 'excluded' then v_reasons else '{}' end,
      case when v_status = 'enabled' then now() end, case when v_hide then now() end,
      case when v_is_closed then now() end, nullif(p_offer->>'visits', '')::integer,
      public.screening_matched_terms(v_terms),
      public.screening_mileage_from_text(v_text)
    )
    returning id into v_id;
  else
    v_id := v_old.id;
    update public.screening_offers set
      event_id = coalesce(nullif(p_offer->>'event_id', '')::bigint, event_id),
      event_description = coalesce(left(p_offer->>'event_description', 500), event_description),
      is_private_event = v_is_private,
      manager_id = v_manager_id,
      manager_name = coalesce(left(p_offer->>'manager_name', 200), manager_name),
      seller_id = v_seller_id,
      seller_name = coalesce(left(p_offer->>'seller_name', 200), seller_name),
      subcategory_id = v_subcategory_id,
      subcategory_name = coalesce(left(p_offer->>'subcategory_name', 200), subcategory_name),
      manufacture_year = v_manufacture_year,
      model_year = v_model_year,
      offer_value = coalesce(nullif(p_offer->>'offer_value', '')::numeric(14, 2), offer_value),
      visits = coalesce(nullif(p_offer->>'visits', '')::integer, visits),
      matched_terms = public.screening_matched_terms(v_terms),
      mileage_km = coalesce(public.screening_mileage_from_text(v_text), mileage_km),
      city = coalesce(left(v_city, 120), city),
      state = coalesce(v_state, state),
      capital_distance_km = case when v_city_found then v_distance else capital_distance_km end,
      end_date = coalesce(nullif(p_offer->>'end_date', '')::timestamptz, end_date),
      -- Oferta completa e descrição: só troca quando vierem (a Edge Function pula a busca completa
      -- de lote já completo e atualizado)
      offer_data = case when p_offer ? 'offer_data' then p_offer->'offer_data' else offer_data end,
      description = case when p_offer ? 'description' then p_offer->>'description' else description end,
      -- Sem alertas na entrada: mantém os da Edge Function já gravados e refaz os do banco
      alerts = case when p_offer ? 'alerts' then v_alerts
                    else (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(alerts) a
                          where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term'))
                         || v_alerts end,
      data_complete = data_complete or v_data_complete,
      fetched_at = case when v_data_complete then now() else fetched_at end,
      status = v_status,
      exclusion_reasons = case when v_status = 'excluded' then v_reasons else '{}' end,
      enabled_at = case when v_operation = 'ENABLE' then now() else enabled_at end,
      hidden_at = case when v_hide then now() else hidden_at end,
      closed_at = case when v_is_closed then coalesce(closed_at, now()) else null end,
      last_seen_at = case when v_is_closed then last_seen_at else now() end
    where id = v_id;
  end if;

  -- Histórico
  if v_operation is not null then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, v_operation, case when v_exists then v_old.status end, v_status, 'system',
            jsonb_build_object('run_id', p_run_id)
            || case when v_status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_reasons))
                    else '{}'::jsonb end);
  end if;
  if v_hide then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, 'HIDE', v_status, v_status, 'system', jsonb_build_object('run_id', p_run_id));
  end if;

  return jsonb_build_object('ok', true, 'status', v_status, 'operation', v_operation, 'hidden', v_hide,
                            'is_new', not v_exists,
                            'exclusion_reasons', to_jsonb(case when v_status = 'excluded' then v_reasons else '{}' end));
end;
$$;

-- -----------------------------------------------------------------------------
-- 4) Lista de lotes: mileage_km no card
-- -----------------------------------------------------------------------------
create or replace function public.get_screening_offers(
  p_search_id uuid default null,
  p_status text default 'preselected',
  p_expired boolean default false,
  p_page integer default 1,
  p_page_size integer default 50,
  p_order text default 'value_desc',
  p_term text default null
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
  v_status text := coalesce(nullif(p_status, ''), 'preselected');
  v_expired boolean := coalesce(p_expired, false);
  v_order text := coalesce(nullif(p_order, ''), 'value_desc');
  v_term text := nullif(btrim(coalesce(p_term, '')), '');
  v_term_counts jsonb;
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 50), 1), 500);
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
  if v_order not in ('value_desc', 'value_asc', 'visits', 'end_date', 'offer_id') then
    return jsonb_build_object('ok', false, 'error', 'invalid_order');
  end if;

  -- Vencido = encerrado pela busca (closed_at) ou data de fim passada; aberto também precisa estar visível
  select count(*) into v_total
    from public.screening_offers o
   where o.status = v_status and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id)
     and (o.closed_at is not null or o.end_date < now()) = v_expired
     and (v_expired or o.hidden_at is null)
     and (v_term is null or v_term = any (o.matched_terms));

  with ordered as (
    select o.*, s.name as search_name,
           row_number() over (order by
             case when v_order = 'value_desc' then o.offer_value end desc nulls last,
             case when v_order = 'value_asc' then o.offer_value end asc nulls last,
             case when v_order = 'visits' then o.visits end desc nulls last,
             case when v_order = 'end_date' then o.end_date end asc nulls last,
             case when v_order = 'offer_id' then o.offer_id end desc,
             o.offer_id) as rn
      from public.screening_offers o
      join public.screening_searches s on s.id = o.search_id
     where o.status = v_status and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
       and (v_term is null or v_term = any (o.matched_terms))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'offer_id', x.offer_id,
           'search_id', x.search_id,
           'search_name', x.search_name,
           'status', x.status,
           'is_expired', (x.closed_at is not null or x.end_date < now()),
           'offer_data', x.offer_data,
           'alerts', x.alerts,
           'is_private_event', x.is_private_event,
           'event_id', x.event_id,
           'manager_id', x.manager_id,
           'manager_name', x.manager_name,
           'seller_id', x.seller_id,
           'seller_name', x.seller_name,
           'subcategory_name', x.subcategory_name,
           'manufacture_year', x.manufacture_year,
           'model_year', x.model_year,
           'offer_value', x.offer_value,
           'visits', x.visits,
           'mileage_km', x.mileage_km,
           'matched_terms', to_jsonb(x.matched_terms),
           'city', x.city,
           'state', x.state,
           'capital_distance_km', x.capital_distance_km,
           'end_date', x.end_date,
           'exclusion_reasons', to_jsonb(x.exclusion_reasons),
           'reviewed_by', x.reviewed_by,
           'reviewed_at', x.reviewed_at,
           'review_reason', x.review_reason,
           'enabled_at', x.enabled_at,
           'closed_at', x.closed_at,
           'first_seen_at', x.first_seen_at
         ) order by x.rn), '[]'::jsonb)
    into v_offers
    from ordered x
   where x.rn > (v_page - 1) * v_size and x.rn <= v_page * v_size;

  select jsonb_build_object(
           'open', coalesce(jsonb_object_agg(c.status, c.n) filter (where not c.expired), '{}'::jsonb),
           'expired', coalesce(jsonb_object_agg(c.status, c.n) filter (where c.expired), '{}'::jsonb))
    into v_counts
  from (
    select o.status, (o.closed_at is not null or o.end_date < now()) as expired, count(*) as n
      from public.screening_offers o
     where o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and ((o.closed_at is not null or o.end_date < now()) or o.hidden_at is null)
     group by 1, 2
  ) c;

  -- Lotes por termo (mesma busca, situação e prazo), para o filtro
  select coalesce(jsonb_object_agg(t.term, t.n), '{}'::jsonb) into v_term_counts
  from (
    select mt as term, count(*) as n
      from public.screening_offers o, unnest(o.matched_terms) mt
     where o.status = v_status and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
     group by 1
  ) t;

  return jsonb_build_object('ok', true, 'term_counts', v_term_counts, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'expired', v_expired, 'order', v_order, 'counts', v_counts, 'offers', v_offers);
end;
$$;

commit;
