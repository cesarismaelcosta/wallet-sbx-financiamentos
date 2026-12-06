-- =============================================================================
-- Screening — compatibilidade do save_screening_offer com o motor antigo (migração 20261206190000)
-- Motor que ainda não manda accepts_financing (Edge Function screening-run/screening-daily antes do
-- deploy dos itens A/F): vale a regra antiga (palavra = Habilitado completo), sem "Habilitado com
-- erro". Com accepts_financing no lote, vale a regra nova (migração 20261206170000).
-- Troca de trecho conferida (aborta se não achar).
-- =============================================================================
do $$
declare
  v_def text := pg_get_functiondef('public.save_screening_offer(uuid,uuid,jsonb)'::regprocedure);
  v_old text := $q$  v_target := case when cardinality(v_missing) = 0 then 'enabled' else 'enabled_error' end;$q$;
  v_new text := $q$  v_target := case when cardinality(v_missing) = 0 then 'enabled' else 'enabled_error' end;
  -- Motor antigo (sem accepts_financing): só a palavra, sem "Habilitado com erro"
  if not (p_offer ? 'accepts_financing') then
    v_on := v_has_keyword;
    v_target := 'enabled';
    v_missing := '{}';
  end if;$q$;
begin
  if strpos(v_def, v_old) = 0 then
    raise exception 'save_screening_offer: trecho não encontrado';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
