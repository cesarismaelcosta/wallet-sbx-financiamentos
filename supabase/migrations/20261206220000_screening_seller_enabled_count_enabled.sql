-- =============================================================================
-- Screening — tag "JÁ HABILITOU · N" também nos Habilitados e Habilitado com erro (migração 20261206220000)
-- seller_enabled_count (migração 20261206210000) passa a vir também para enabled e enabled_error
-- (outros lotes do vendedor, sem contar o próprio). Troca de trecho conferida (aborta se não achar).
-- =============================================================================
do $$
declare
  v_def text := pg_get_functiondef('public.get_screening_offers(uuid,text,boolean,integer,integer,text,text[],bigint,bigint,text)'::regprocedure);
  v_old text := $q$'seller_enabled_count', case when x.status in ('preselected', 'approved') and x.seller_id is not null$q$;
  v_new text := $q$'seller_enabled_count', case when x.status in ('preselected', 'approved', 'enabled', 'enabled_error') and x.seller_id is not null$q$;
begin
  if strpos(v_def, v_old) = 0 then
    raise exception 'get_screening_offers: trecho não encontrado';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
