-- =============================================================================
-- De-paras: acesso do db_edge_worker (category_types e claim_rate_limit_alert)
-- Migration: 20261225100000_depara_db_edge_worker.sql
--
-- 1. _shared/category-types.ts passa a ler category_types com `sql` (db_edge_worker), como os de-paras de banco
--    (financial-institutions.ts) e de resposta (partner-results.ts). Só leitura.
-- 2. _shared/category-types.ts e o webhook da FlowCredi chamam claim_rate_limit_alert pelo `sql` (db_edge_worker), e não pelo
--    cliente de serviço (padrão do AGENTS.md: Edge Function acessa o banco pelo db_edge_worker; dado fora das
--    tabelas das jornadas, por função security definer com execute para o db_edge_worker).
--    A função passa a security definer (só grava em edge_rate_limits, chave com prefixo 'alert:'; search_path
--    já fixo) e ganha execute para o db_edge_worker. O service_role continua (usado por _shared/rate-limit.ts).
--    O db_edge_worker não ganha acesso à tabela edge_rate_limits.
--
-- Não cria nem altera tabela; não apaga nada.
-- =============================================================================
begin;
grant select on table public.category_types to db_edge_worker;

alter function public.claim_rate_limit_alert(text) security definer;
revoke execute on function public.claim_rate_limit_alert(text) from public, anon, authenticated;
grant execute on function public.claim_rate_limit_alert(text) to db_edge_worker;
commit;
