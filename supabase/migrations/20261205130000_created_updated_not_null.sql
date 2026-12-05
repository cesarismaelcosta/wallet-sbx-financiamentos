-- =============================================================================
-- created_at / updated_at obrigatórios (not null) nas tabelas antigas
-- As tabelas novas (screening_*) já nascem com not null. As antigas aceitavam vazio.
-- Em dev (2026-12-05) nenhuma linha tem created_at ou updated_at vazio.
--
-- 1) Confere: se alguma tabela da lista tiver created_at/updated_at vazio, PARA (erro com a lista)
--    e nada muda. Não preenche datas por conta própria (seria inventar a data de criação).
-- 2) Sem vazios: set not null nas 24 tabelas (48 colunas). Os defaults não mudam.
--
-- Rodar inteiro no SQL Editor (um ambiente por vez). Tudo numa transação.
-- set not null lê a tabela inteira e a trava durante a conferência: rodar fora do horário de pico
-- em produção.
-- =============================================================================

begin;

do $$
declare
  v_tables text[] := array[
    'allowed_email_domains', 'backoffice_users', 'category_types', 'financial_institutions',
    'login_history', 'orchestrator_configs', 'partners', 'product_types', 'result_partner_types',
    'result_types', 'simulation_collateral_home', 'simulation_collateral_vehicle',
    'simulation_consents', 'simulation_consults', 'simulation_offers', 'simulation_updates',
    'simulations', 'stage_types', 'status_types', 'visit_consents', 'visit_entities',
    'visit_offers', 'visit_updates', 'visits'
  ];
  v_table text;
  v_column text;
  v_nulls bigint;
  v_found text := '';
begin
  -- 1) Conferência
  foreach v_table in array v_tables loop
    foreach v_column in array array['created_at', 'updated_at'] loop
      execute format('select count(*) from public.%I where %I is null', v_table, v_column) into v_nulls;
      if v_nulls > 0 then
        v_found := v_found || format('%s.%s (%s) ', v_table, v_column, v_nulls);
      end if;
    end loop;
  end loop;
  if v_found <> '' then
    raise exception 'Há datas vazias; nada foi alterado: %', v_found;
  end if;

  -- 2) Obrigatórios
  foreach v_table in array v_tables loop
    execute format('alter table public.%I alter column created_at set not null, alter column updated_at set not null', v_table);
  end loop;
end $$;

commit;

-- Conferência (deve voltar vazio):
-- select c.table_name, c.column_name
--   from information_schema.columns c
--   join information_schema.tables t using (table_schema, table_name)
--  where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
--    and c.column_name in ('created_at', 'updated_at') and c.is_nullable = 'YES';
