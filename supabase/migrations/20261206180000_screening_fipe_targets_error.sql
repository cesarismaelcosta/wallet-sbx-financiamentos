-- =============================================================================
-- Screening — FIPE do Habilitado com erro (item F; migração 20261206180000)
-- O Corrigir sem FIPE encontrada abre a janela da FIPE antes: a consulta pelo id
-- (get_screening_fipe_targets com p_ids) passa a aceitar também enabled_error. A busca dos
-- pendentes (sem ids, a do motor) continua só com Pré-selecionados e Aprovados.
-- Troca de trecho conferida (aborta se não achar).
-- =============================================================================
do $$
declare
  v_def text := pg_get_functiondef('public.get_screening_fipe_targets(uuid[],integer)'::regprocedure);
  v_old text := $q$where i.status in ('preselected', 'approved') and i.hidden_at is null$q$;
  v_new text := $q$where (i.status in ('preselected', 'approved') or (cardinality(p_ids) > 0 and i.status = 'enabled_error'))
         and i.hidden_at is null$q$;
begin
  if strpos(v_def, v_old) = 0 then
    raise exception 'get_screening_fipe_targets: trecho não encontrado';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
