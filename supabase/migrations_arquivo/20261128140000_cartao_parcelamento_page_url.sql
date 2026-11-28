-- =============================================================================
-- Cartão: rota /financiamentos/cartao -> /parcelamento/cartao
-- Troca só o caminho no page_url (mantém o domínio de cada ambiente).
-- Rodar no SQL Editor (um ambiente por vez).
-- =============================================================================
begin;

update public.orchestrator_configs
   set page_url = replace(page_url, '/financiamentos/cartao', '/parcelamento/cartao'),
       updated_at = now()
 where page_url like '%/financiamentos/cartao%';

commit;

-- Conferência:
-- select id, home_key, page_url from public.orchestrator_configs where page_url like '%cartao%';
-- (esperado: .../parcelamento/cartao)
