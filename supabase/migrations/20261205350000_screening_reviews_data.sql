-- =============================================================================
-- Screening: avaliações feitas em dev (lotes retirados), para homologação
--
-- Em dev foram retirados 2 eventos inteiros ("Retirar evento"), 80 lotes de Carros:
--   evento 804111: 16 lotes; evento 799716: 64 lotes. Motivo: "Evento retirado no Screening".
-- Grava esses lotes como Retirados (só o essencial; data_complete = false). Na Busca completa de homol
-- a busca preenche foto, descrição e dados pelo offer_id e mantém a situação Retirado. Também grava a
-- linha de histórico (REJECT, evento inteiro). Lote que já existir em homol vira Retirado do mesmo jeito.
-- Pode rodar de novo.
-- =============================================================================

begin;

with lotes(offer_id, event_id) as (
  select x, 804111::bigint from unnest(array[5112923,5114330,5114331,5114332,5114333,5114334,5114335,5114336,5114337,5114338,5114339,5114340,5114341,5114342,5114343,5114344]::bigint[]) x
  union all
  select x, 799716::bigint from unnest(array[5126583,5126584,5126585,5126586,5126587,5126588,5126589,5126590,5126591,5126592,5126593,5126596,5126598,5126599,5126600,5126601,5126602,5126603,5126604,5126605,5126606,5126607,5126608,5126609,5126610,5126611,5126612,5126613,5130353,5130354,5130355,5130356,5130357,5130358,5130359,5130360,5130361,5130362,5130364,5130368,5130369,5130370,5130371,5130372,5130373,5130374,5130375,5130376,5130377,5130378,5130379,5130380,5130381,5130382,5130383,5130384,5130385,5130386,5130387,5130388,5130389,5130390,5130391,5130392]::bigint[]) x
), gravados as (
  insert into public.screening_offers (search_id, offer_id, event_id, status, reviewed_by, reviewed_at, review_reason, data_complete)
  select s.id, l.offer_id, l.event_id, 'rejected', 'cesar.costa@superbid.net', '2026-12-05 19:58:00+00', 'Evento retirado no Screening', false
    from lotes l cross join public.screening_searches s
   where s.search_key = 'carros'
  on conflict (offer_id) do update set
    status = 'rejected', exclusion_reasons = '{}', reviewed_by = excluded.reviewed_by,
    reviewed_at = excluded.reviewed_at, review_reason = excluded.review_reason
  returning id, event_id
)
insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, reason, details)
select g.id, 'REJECT', 'preselected', 'rejected', 'cesar.costa@superbid.net', 'Evento retirado no Screening',
       jsonb_build_object('event_id', g.event_id, 'scope', 'event', 'source', 'dev')
  from gravados g
 where not exists (select 1 from public.screening_offer_updates u
                    where u.screening_offer_id = g.id and u.operation = 'REJECT' and u.details->>'source' = 'dev');

commit;
