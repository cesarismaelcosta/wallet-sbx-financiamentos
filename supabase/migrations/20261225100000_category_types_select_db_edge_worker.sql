-- =============================================================================
-- Categorias: leitura de category_types pelo db_edge_worker
-- Migration: 20261225100000_category_types_select_db_edge_worker.sql
--
-- _shared/category-types.ts passa a ler category_types com `sql` (db_edge_worker), como os de-paras de banco
-- (financial-institutions.ts) e de resposta (partner-results.ts). Só leitura: não grava nem altera.
-- Não cria nem altera tabela; não apaga nada.
-- =============================================================================
begin;
grant select on table public.category_types to db_edge_worker;
commit;
