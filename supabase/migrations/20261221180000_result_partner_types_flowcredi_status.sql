-- =============================================================================
-- De-para inicial dos status da FlowCredi (parceiro 3) em result_partner_types
-- =============================================================================
-- O webhook da FlowCredi (financial-gateway-webhook/flowcredi-service.ts) lê o
-- status de cada banco (`status` da Process Bank API) e procura o código aqui
-- (partner_id = 3, description = código). Código sem linha → a simulação não
-- muda de status e um alerta interno pede o cadastro.
-- Códigos: os vistos em homologação (21/12/2026) + REPROVADO (exemplo da doc).
-- Lista completa a pedir à FlowCredi: novos códigos entram como novas linhas.
-- id = parceiro (2) + status (2) + contador (4), o mesmo formato de persist-data.ts.
-- Não sobrescreve linha que já exista para o mesmo código.
-- =============================================================================

insert into public.result_partner_types (id, partner_id, status_id, description)
select v.id, 3, v.status_id, v.description
from (values
  ('03110001', 11, 'ENVIADO'),       -- Enviado
  ('03030001',  3, 'EM_ANALISE'),    -- Em análise
  ('03120001', 12, 'PRE_APROVADO'),  -- Pré-aprovado
  ('03010001',  1, 'APROVADO'),      -- Aprovada
  ('03080001',  8, 'ERRO'),          -- Falha
  ('03130001', 13, 'REPROVADO')      -- Negado
) as v(id, status_id, description)
where not exists (
  select 1 from public.result_partner_types r
  where r.partner_id = 3 and r.description = v.description
)
and not exists (select 1 from public.result_partner_types r where r.id = v.id);
