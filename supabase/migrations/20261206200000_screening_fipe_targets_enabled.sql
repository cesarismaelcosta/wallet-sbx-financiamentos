-- =============================================================================
-- Screening — FIPE dos Habilitados (migração 20261206200000)
-- Lote que entra direto como Habilitado (financiamento já ligado na Superbid) nunca era consultado
-- ("FIPE pendente"). get_screening_fipe_targets passa a incluir enabled e enabled_error, tanto na
-- busca dos pendentes (motor, no fim da busca) quanto pelo id (botão "Consultar FIPE").
-- O Código Fipe da Superbid (vehicle_details.fipe_code) continua indo no fipe_code: preenchido, a
-- consulta é feita por ele (_shared/fipe.ts, resolveFipe).
-- Troca de trecho conferida (aborta se não achar).
-- =============================================================================
do $$
declare
  v_def text := pg_get_functiondef('public.get_screening_fipe_targets(uuid[],integer)'::regprocedure);
  v_old text := $q$where (i.status in ('preselected', 'approved') or (cardinality(p_ids) > 0 and i.status = 'enabled_error'))$q$;
  v_new text := $q$where i.status in ('preselected', 'approved', 'enabled', 'enabled_error')$q$;
begin
  if strpos(v_def, v_old) = 0 then
    raise exception 'get_screening_fipe_targets: trecho não encontrado';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
