-- =============================================================================
-- Screening: mesmos ids de busca do ambiente de dev (para levar os lotes trabalhados)
--
-- Os lotes de dev (screening_offers + histórico) vão para homol com o search_id de dev. Esta migração
-- deixa as buscas de qualquer ambiente com os ids de dev (pelo search_key) e passa as FKs que apontam
-- para screening_searches a ON UPDATE CASCADE (agentes, vendedores bloqueados e lotes acompanham).
-- Em dev não muda nada (os ids já são esses). Pode rodar de novo.
-- =============================================================================

begin;

alter table public.screening_managers drop constraint screening_managers_search_id_fkey;
alter table public.screening_managers
  add constraint screening_managers_search_id_fkey foreign key (search_id) references public.screening_searches (id)
  on update cascade on delete cascade;
alter table public.screening_blocked_sellers drop constraint screening_blocked_sellers_search_id_fkey;
alter table public.screening_blocked_sellers
  add constraint screening_blocked_sellers_search_id_fkey foreign key (search_id) references public.screening_searches (id)
  on update cascade on delete cascade;
alter table public.screening_offers drop constraint screening_offers_search_id_fkey;
alter table public.screening_offers
  add constraint screening_offers_search_id_fkey foreign key (search_id) references public.screening_searches (id)
  on update cascade on delete restrict;

update public.screening_searches set id = '5d44f6d1-7b78-4e2d-b790-a55768a795d6' where search_key = 'carros' and id <> '5d44f6d1-7b78-4e2d-b790-a55768a795d6';
update public.screening_searches set id = '677b99e4-ff89-4d69-a1bd-678378913614' where search_key = 'caminhoes' and id <> '677b99e4-ff89-4d69-a1bd-678378913614';
update public.screening_searches set id = 'ed21aa67-178a-44dd-b606-2b100bd76e64' where search_key = 'imoveis' and id <> 'ed21aa67-178a-44dd-b606-2b100bd76e64';

commit;
