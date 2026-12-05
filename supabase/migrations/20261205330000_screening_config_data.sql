-- =============================================================================
-- Screening: configuração das buscas (dados), gerada do banco de dev em 05/12/2026
--
-- Leva para outro ambiente (homol) o que foi ajustado na tela Buscas e filtros: filtros de cada busca,
-- agentes de vendas liberados e vendedores bloqueados. Pode rodar de novo sem duplicar (atualiza a
-- busca pelo search_key; agente/vendedor só entra se ainda não existir). Lotes, histórico, execuções e
-- usuários do Screening NÃO vão (cada ambiente faz a própria busca; usuários pelo backoffice).
-- Ao final recalcula os lotes já gravados.
-- =============================================================================

begin;

update public.screening_searches set name = 'Imóveis', offer_filter = 'product.productType.description:imoveis', allowed_subcategory_ids = '{}'::integer[], max_age_years = null, max_mileage_km = null, min_offer_value = null, max_damaged_items = null, exclude_bad_engine = false, alert_terms = '{}'::text[], exclusion_terms = '{}'::text[], max_capital_distance_km = null, is_active = false, updated_by = 'migracao-homol' where search_key = 'imoveis';
update public.screening_searches set name = 'Carros', offer_filter = 'product.subCategory.id:[10002,10003,10004,10005,10006,10007,10009,10010,11516];auction.subMarketplaces.subMarketplaceId:[1,4]', allowed_subcategory_ids = '{10002,10003,10004,10005,10006,10007,10009,10010,11516}'::integer[], max_age_years = 12, max_mileage_km = 200000, min_offer_value = 30000.00, max_damaged_items = 5, exclude_bad_engine = true, alert_terms = '{}'::text[], exclusion_terms = '{sucata,sinistro,"não funciona","não liga",queimad,desativado,batido,danificado,restrição,"chassi remarcado",colisão,"média monta",baixado}'::text[], max_capital_distance_km = null, is_active = true, updated_by = 'migracao-homol' where search_key = 'carros';
update public.screening_searches set name = 'Caminhões', offer_filter = 'product.subCategory.id:[10023,10024,10025,10026,10027,10028,10029,10030,10031,11108,11832,81917,10044,10045,10046,10047,10048,10049,10050,10051,10052,10054,10056,10057,10058,10060,10061,10877,10929,11098,11333,11423,11425,10040,10041];auction.subMarketplaces.subMarketplaceId:[1,4]', allowed_subcategory_ids = '{10023,10024,10025,10026,10027,10028,10029,10030,10031,11108,11832,81917,10044,10045,10046,10047,10048,10049,10050,10051,10052,10054,10056,10057,10058,10060,10061,10877,10929,11098,11333,11423,11425,10040,10041}'::integer[], max_age_years = 8, max_mileage_km = null, min_offer_value = 50000.00, max_damaged_items = 5, exclude_bad_engine = true, alert_terms = '{}'::text[], exclusion_terms = '{baixado,batido,"chassi remarcado",colisão,danificado,desativado,"média monta","não funciona","não liga",queimad,restrição,sinistro,sucata}'::text[], max_capital_distance_km = null, is_active = true, updated_by = 'migracao-homol' where search_key = 'caminhoes';

-- Agentes de vendas liberados
insert into public.screening_managers (search_id, manager_id, manager_name, is_active, created_by) select s.id, 9, 'Sold Maisativo', true, 'migracao-homol' from public.screening_searches s where s.search_key = 'carros' and not exists (select 1 from public.screening_managers m where m.search_id = s.id and m.manager_id = 9);
insert into public.screening_managers (search_id, manager_id, manager_name, is_active, created_by) select s.id, 9, 'Sold Maisativo', true, 'migracao-homol' from public.screening_searches s where s.search_key = 'caminhoes' and not exists (select 1 from public.screening_managers m where m.search_id = s.id and m.manager_id = 9);

-- Vendedores bloqueados
insert into public.screening_blocked_sellers (search_id, seller_id, seller_name, reason, is_active, created_by) select s.id, '397421', 'General Motors do Brasil Ltda (GM)', 'Vendedor rejeitado', true, 'migracao-homol' from public.screening_searches s where s.search_key = 'carros' and not exists (select 1 from public.screening_blocked_sellers b where b.search_id = s.id and b.seller_id = '397421');
insert into public.screening_blocked_sellers (search_id, seller_id, seller_name, reason, is_active, created_by) select s.id, '397421', 'General Motors do Brasil Ltda (GM)', 'Vendedor rejeitado', true, 'migracao-homol' from public.screening_searches s where s.search_key = 'caminhoes' and not exists (select 1 from public.screening_blocked_sellers b where b.search_id = s.id and b.seller_id = '397421');

-- Recalcula os lotes já gravados
select public.recalculate_screening_search(id, 'migracao-homol') from public.screening_searches;

commit;
