-- =============================================================================
-- Screening — tag "JÁ HABILITOU · N" (migração 20261206210000)
-- get_screening_offers devolve seller_enabled_count nos Pré-selecionados e Aprovados: quantos OUTROS
-- lotes do mesmo vendedor já ficaram Habilitados (ou Habilitado com erro) em algum momento, inclusive
-- os encerrados (enabled_at preenchido ou situação enabled/enabled_error). Nas outras situações: null.
-- Troca de trecho conferida (aborta se não achar).
-- =============================================================================
do $$
declare
  v_def text := pg_get_functiondef('public.get_screening_offers(uuid,text,boolean,integer,integer,text,text[],bigint,bigint,text)'::regprocedure);
  v_old text := $q$'first_seen_at', x.first_seen_at$q$;
  v_new text := $q$'first_seen_at', x.first_seen_at,
           'seller_enabled_count', case when x.status in ('preselected', 'approved') and x.seller_id is not null then (
             select count(*) from public.screening_offers e
              where e.seller_id = x.seller_id and e.id <> x.id
                and (e.enabled_at is not null or e.status in ('enabled', 'enabled_error'))) end$q$;
begin
  if strpos(v_def, v_old) = 0 then
    raise exception 'get_screening_offers: trecho não encontrado';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
