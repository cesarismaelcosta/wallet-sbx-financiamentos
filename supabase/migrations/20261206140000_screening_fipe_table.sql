-- =============================================================================
-- Screening: tabela FIPE da busca (separada do corte em %)
--
-- 1) screening_searches ganha fipe_vehicle_type (cars/trucks; vazio = sem FIPE), entre
--    min_offer_value e min_fipe_percent (tabela recriada: restrições, trigger, RLS, permissões,
--    comentários e FKs). Carga: carros → cars, caminhoes → trucks, demais vazio.
--    min_fipe_percent continua só o corte (below_fipe); não liga a FIPE.
-- 2) Busca com tabela FIPE:
--    - get_screening_fipe_targets: só lotes dessas buscas; vehicle_type vem da busca (antes era
--      pelo nome da busca); com a descrição (igual à 20261206130000);
--    - save_screening_offer_review: aprovar sem FIPE encontrada → fipe_required (lotes já
--      aprovados não mudam);
--    - get_screening_offers: bloco fipe com vehicle_type (a tela mostra a FIPE e trava o Aprovar).
-- 3) get_screening_config / save_screening_search com fipe_vehicle_type.
-- Trocas por texto conferidas (sem o trecho esperado, a migração para com erro e nada muda).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1) screening_searches com fipe_vehicle_type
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
  fipe_vehicle_type text,
  min_fipe_percent numeric(5, 2),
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
  max_mileage_km, min_offer_value, fipe_vehicle_type, min_fipe_percent, max_damaged_items, exclude_bad_engine, alert_terms, exclusion_terms,
  max_capital_distance_km, is_active, created_at, updated_at, updated_by)
select id, search_key, name, offer_filter, allowed_subcategory_ids, max_age_years,
  max_mileage_km, min_offer_value,
  -- Carga inicial das buscas que já existem (depois, pela configuração)
  case search_key when 'carros' then 'cars' when 'caminhoes' then 'trucks' end,
  min_fipe_percent, max_damaged_items, exclude_bad_engine, alert_terms, exclusion_terms,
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
  add constraint screening_searches_fipe_vehicle_type_check check (fipe_vehicle_type is null or fipe_vehicle_type in ('cars', 'trucks')),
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
  'Screening (pré-seleção): buscas de lotes na Superbid e seus filtros. offer_filter = filtro da API de ofertas; palavra de financiamento = a da rota (orchestrator_configs.offer_query_keyword); allowed_subcategory_ids vazio = todas; max_age_years = idade máxima (fabricação); max_mileage_km = quilometragem máxima (pelo texto); min_offer_value = valor mínimo; fipe_vehicle_type = tabela FIPE da busca (cars/trucks; vazio = sem FIPE); min_fipe_percent = corte em % da FIPE; max_damaged_items = máximo de itens avariados no laudo; exclude_bad_engine = tira motor ruim; alert_terms = termos que só alertam; exclusion_terms = termos que tiram da lista; max_capital_distance_km = alerta acima dessa distância. Busca inativa não roda.';
comment on column public.screening_searches.max_age_years is 'Idade máxima do veículo em anos, pelo ano de fabricação (ano corrente - ano de fabricação). Vazio = qualquer idade.';
comment on column public.screening_searches.max_mileage_km is 'Quilometragem máxima (tirada do título/descrição); acima dela o lote sai da lista. Sem km informada não exclui. Vazio = sem limite.';
comment on column public.screening_searches.min_offer_value is 'Valor mínimo (lance atual/valor de venda) para ficar na lista. Vazio = sem mínimo.';
comment on column public.screening_searches.fipe_vehicle_type is 'Tabela FIPE da busca: cars (carros e utilitários) ou trucks (caminhões). Preenchida: o motor e o botão consultam a FIPE e o lote só é aprovado com FIPE encontrada (fipe_required). Vazio = busca sem FIPE.';
comment on column public.screening_searches.min_fipe_percent is 'Valor mínimo do lote em % do valor FIPE (1 a 100). Abaixo disso o lote sai da lista (below_fipe): muito abaixo da FIPE costuma ser sinistro/destruído e não financiável. Sem FIPE encontrada não exclui. Vazio = sem corte.';
comment on column public.screening_searches.max_damaged_items is 'Máximo de itens "avariado/a" no laudo da descrição; acima disso o lote sai da lista. Vazio = sem limite.';
comment on column public.screening_searches.exclude_bad_engine is 'Tira da lista lote com motor desmontado, avariado, fundido, que não funciona ou não liga (laudo).';
comment on column public.screening_searches.exclusion_terms is 'Termos no título ou na descrição do lote (sem acento/maiúscula) que tiram o lote da lista (Fora dos filtros).';

alter table public.screening_managers add constraint screening_managers_search_id_fkey
  foreign key (search_id) references public.screening_searches (id) on update cascade on delete cascade;
alter table public.screening_blocked_sellers add constraint screening_blocked_sellers_search_id_fkey
  foreign key (search_id) references public.screening_searches (id) on update cascade on delete cascade;
alter table public.screening_offers add constraint screening_offers_search_id_fkey
  foreign key (search_id) references public.screening_searches (id) on update cascade on delete restrict;


-- -----------------------------------------------------------------------------
-- 2) Funções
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
      'vehicle_type', o.fipe_vehicle_type,
      'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
      'description', left(btrim(regexp_replace(regexp_replace(coalesce(o.description, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g')), 3000),
      'model_year', o.model_year,
      'fipe_code', nullif(o.offer_data->'offer'->'vehicle_details'->>'fipe_code', '')) order by o.first_seen_at desc)
    from (
      select i.*, s.fipe_vehicle_type from public.screening_offers i
        join public.screening_searches s on s.id = i.search_id and s.fipe_vehicle_type is not null
       where i.status in ('preselected', 'approved') and i.hidden_at is null and i.closed_at is null
         and (case when cardinality(p_ids) > 0 then i.id = any (p_ids) else i.fipe_checked_at is null end)
       order by i.first_seen_at desc
       limit v_limit
    ) o), '[]'::jsonb));
end;
$$;
revoke execute on function public.get_screening_fipe_targets(uuid[], integer) from public, anon, authenticated;
grant execute on function public.get_screening_fipe_targets(uuid[], integer) to db_edge_worker, service_role;
comment on function public.get_screening_fipe_targets(uuid[], integer) is
  'Screening: lotes para consultar a FIPE (pendentes ou os informados; só pré-selecionados e aprovados de buscas com tabela FIPE), com título e descrição. Motor e fipe-lookup.';

do $do$
declare
  v_def text;
  v_from text;
  v_to text;
begin
  -- Aprovar sem FIPE encontrada em busca com tabela FIPE: fipe_required
  v_def := pg_get_functiondef('public.save_screening_offer_review(uuid,text,text)'::regprocedure);
  v_from := $f$  if p_action = 'approve' and v_offer.status in ('preselected', 'excluded', 'rejected') then$f$;
  v_to := $f$  -- Busca com tabela FIPE: só aprova com FIPE encontrada
  if p_action = 'approve' and v_offer.fipe_status is distinct from 'found'
     and exists (select 1 from public.screening_searches s where s.id = v_offer.search_id and s.fipe_vehicle_type is not null) then
    return jsonb_build_object('ok', false, 'error', 'fipe_required');
  end if;
$f$ || v_from;
  if position(v_from in v_def) = 0 then raise exception 'save_screening_offer_review: trecho esperado não encontrado'; end if;
  execute replace(v_def, v_from, v_to);

  -- Lista: tabela FIPE da busca no bloco fipe
  v_def := pg_get_functiondef('public.get_screening_offers(uuid,text,boolean,integer,integer,text,text[],bigint,bigint,text)'::regprocedure);
  if position('s.min_fipe_percent as search_min_fipe_percent,' in v_def) = 0
     or position($f$'min_percent', x.search_min_fipe_percent)$f$ in v_def) = 0 then
    raise exception 'get_screening_offers: trechos esperados não encontrados';
  end if;
  v_def := replace(v_def, 's.min_fipe_percent as search_min_fipe_percent,',
                   's.min_fipe_percent as search_min_fipe_percent, s.fipe_vehicle_type as search_fipe_vehicle_type,');
  v_def := replace(v_def, $f$'min_percent', x.search_min_fipe_percent)$f$,
                   $f$'min_percent', x.search_min_fipe_percent, 'vehicle_type', x.search_fipe_vehicle_type)$f$);
  execute v_def;

  -- Configuração: devolve a tabela FIPE
  v_def := pg_get_functiondef('public.get_screening_config()'::regprocedure);
  v_from := $f$'min_fipe_percent', s.min_fipe_percent,$f$;
  if position(v_from in v_def) = 0 then raise exception 'get_screening_config: trecho esperado não encontrado'; end if;
  execute replace(v_def, v_from, $f$'fipe_vehicle_type', s.fipe_vehicle_type, $f$ || v_from);

  -- Gravação da busca: fipe_vehicle_type ('' = sem FIPE; ausente no payload = mantém)
  v_def := pg_get_functiondef('public.save_screening_search(jsonb)'::regprocedure);
  if position('v_min_fipe numeric(5, 2);' in v_def) = 0
     or position($f$v_min_fipe := nullif(p_payload->>'min_fipe_percent', '')::numeric(5, 2);$f$ in v_def) = 0
     or position('min_fipe_percent = v_min_fipe,' in v_def) = 0
     or position('min_fipe_percent, max_damaged_items, exclude_bad_engine,' in v_def) = 0
     or position('v_min_value, v_min_fipe, v_max_damaged,' in v_def) = 0 then
    raise exception 'save_screening_search: trechos esperados não encontrados';
  end if;
  v_def := replace(v_def, 'v_min_fipe numeric(5, 2);', 'v_min_fipe numeric(5, 2);' || chr(10) || '  v_fipe_type text;');
  v_def := replace(v_def, $f$v_min_fipe := nullif(p_payload->>'min_fipe_percent', '')::numeric(5, 2);$f$,
    $f$v_min_fipe := nullif(p_payload->>'min_fipe_percent', '')::numeric(5, 2);
    v_fipe_type := nullif(btrim(coalesce(p_payload->>'fipe_vehicle_type', '')), '');$f$);
  v_def := replace(v_def, 'min_fipe_percent = v_min_fipe,',
    $f$fipe_vehicle_type = case when p_payload ? 'fipe_vehicle_type' then v_fipe_type else fipe_vehicle_type end,
        min_fipe_percent = v_min_fipe,$f$);
  v_def := replace(v_def, 'min_fipe_percent, max_damaged_items, exclude_bad_engine,', 'fipe_vehicle_type, min_fipe_percent, max_damaged_items, exclude_bad_engine,');
  v_def := replace(v_def, 'v_min_value, v_min_fipe, v_max_damaged,', 'v_min_value, v_fipe_type, v_min_fipe, v_max_damaged,');
  execute v_def;
end
$do$;

commit;
