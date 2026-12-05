-- =============================================================================
-- Screening: screening_searches com as colunas em ordem (padrão: sem colunas novas no fim)
--
-- max_age_years e exclusion_terms entraram no fim (migrações 20261205210000 e 20261205220000).
-- A tabela é recriada na ordem dos dados: cria a nova, copia as buscas, apaga a antiga e renomeia;
-- refaz chave, unique, CHECKs, gatilho, RLS, política, permissões, comentários e as FKs de
-- screening_managers, screening_blocked_sellers e screening_offers. Os ids não mudam.
-- =============================================================================

begin;

create table public.screening_searches_new (
  id uuid not null default gen_random_uuid(),
  search_key text not null,
  name text not null,
  offer_filter text not null,
  financing_keyword text,
  allowed_subcategory_ids integer[] not null default '{}'::integer[],
  max_age_years integer,
  alert_terms text[] not null default '{}'::text[],
  exclusion_terms text[] not null default '{}'::text[],
  max_capital_distance_km integer,
  is_active boolean not null default false,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  updated_by text
);

insert into public.screening_searches_new (id, search_key, name, offer_filter, financing_keyword, allowed_subcategory_ids,
  max_age_years, alert_terms, exclusion_terms, max_capital_distance_km, is_active, created_at, updated_at, updated_by)
select id, search_key, name, offer_filter, financing_keyword, allowed_subcategory_ids,
  max_age_years, alert_terms, exclusion_terms, max_capital_distance_km, is_active, created_at, updated_at, updated_by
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
  add constraint screening_searches_max_age_years_check check (max_age_years is null or max_age_years between 1 and 100),
  add constraint screening_searches_distance_check check (max_capital_distance_km is null or max_capital_distance_km > 0);

alter table public.screening_managers
  add constraint screening_managers_search_id_fkey foreign key (search_id) references public.screening_searches (id) on delete cascade;
alter table public.screening_blocked_sellers
  add constraint screening_blocked_sellers_search_id_fkey foreign key (search_id) references public.screening_searches (id) on delete cascade;
alter table public.screening_offers
  add constraint screening_offers_search_id_fkey foreign key (search_id) references public.screening_searches (id) on delete restrict;

create trigger trg_updated_at_screening_searches
  before update on public.screening_searches
  for each row execute function public.handle_updated_at();

alter table public.screening_searches enable row level security;
revoke all on public.screening_searches from public, anon, authenticated;
grant all on public.screening_searches to service_role;
create policy "Sem_Acesso_Direto" on public.screening_searches
  as restrictive for all to anon, authenticated using (false) with check (false);

comment on table public.screening_searches is
  'Screening (pré-seleção): buscas de lotes na Superbid (ex.: carros, caminhoes, imoveis) e seus filtros. offer_filter = filtro da API de ofertas; financing_keyword = palavra que a Superbid põe no lote habilitado (lote achado com ela vira "enabled"); allowed_subcategory_ids vazio = todas; max_age_years = idade máxima pelo ano de fabricação; alert_terms = termos que só alertam; exclusion_terms = termos que tiram da lista (título ou descrição); max_capital_distance_km = alerta acima dessa distância da capital da UF. Busca inativa não roda.';
comment on column public.screening_searches.max_age_years is
  'Idade máxima do veículo em anos, pelo ano de fabricação (ano corrente - ano de fabricação). Vazio = qualquer idade.';
comment on column public.screening_searches.exclusion_terms is
  'Termos no título ou na descrição do lote (sem acento/maiúscula) que tiram o lote da lista (Fora dos filtros).';

commit;
