/**
 * @fileoverview Edge Function: SBX-SIMULATION-QUERY — simulações do cliente logado (tela /produtos/simulacoes)
 * @path supabase/functions/sbx-simulation-query/index.ts
 *
 * Devolve as simulações do cliente da sessão sbX e as consultas de seguro, com as regras gravadas
 * em cada uma (`raw_payload`): a rota pode mudar ou ficar inativa depois. Da rota de hoje, só a vigência das tarifas
 * do cartão. Mesma segurança da `sbx-offer-query`: GET, sessão validada pelo
 * wrapper (`withSecurity`, `authMode: session`, cabeçalhos obrigatórios e 60 chamadas por minuto por IP no
 * `registry.ts`). O cliente é sempre o `user_id` do token, nunca um parâmetro do navegador.
 *
 * Modos (query string `mode`):
 * - `full` (padrão, tela Simulações): uma página (24) das simulações de uma seção e a quantidade de cada produto e
 *   aba. Parâmetros:
 *   - `sections`: seções da tela, em ordem de preferência; `;` separa as seções e `,` os produtos (`8;2,3,4,5;1`).
 *     Vale a primeira em que o cliente tem algo. Sem ele, ou fora do formato: 400 `invalid_sections`.
 *   - `tab` (opcional): sem ela, a primeira aba com simulação. `page` (opcional): 1.
 *   - `refresh=0`: não confere os lotes (troca de página, aba ou seção). Sem ele, consulta na Superbid, de uma vez,
 *     todos os lotes do cliente com `offer_available` true ou null e grava a situação (`_shared/offer-status.ts`),
 *     antes de ler a página. Falha da Superbid, ou mais de 5 segundos: responde com o que está no banco e `offers_refreshed` = false; o
 *     mesmo quando ela responde e não devolve nenhum dos lotes pedidos.
 * - `light` (botão "Minhas simulações" da home e menu do avatar): só o banco, sem consultar a Superbid, e só as
 *   quantidades (`counts`): nenhuma simulação sai.
 * - `detail` + `simulation_id` ("Ver detalhes" das simulações da FlowCredi): condições e parcelas gravadas em
 *   `simulation_consults`, da última vez que o cliente simulou. Só lê: não simula de novo nem chama o parceiro.
 *   Simulação de outro cliente e simulação que não existe têm a mesma resposta (404 `not_found`).
 *
 * Leitura da lista pela RPC `get_customer_simulations` (o `db_edge_worker` não lê `status_types`, `product_types`,
 * `partners` nem `orchestrator_configs`; AGENTS.md §7, padrão 2). O detalhe lê direto `simulations` e
 * `simulation_consults`, que o papel já lê. Sem CPF, e-mail nem telefone na resposta.
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_customer_simulations
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_customer_simulations(p_entity_id text, p_products integer[], p_tab text, p_page integer, p_page_size integer)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   -- Abas, na ordem da tela: sem p_tab, abre na primeira que tem alguma simulação
 *   c_tabs constant text[] := array['published', 'active', 'expired', 'closed', 'all'];
 *   v_size integer := least(greatest(coalesce(p_page_size, 24), 1), 100);
 *   v_result jsonb;
 * begin
 *   if nullif(p_entity_id, '') is null then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_entity');
 *   end if;
 *
 *   with simulation_items as (
 *     select s.id, s.created_at, s.product_id, s.status_id, so.id as offer_row_id, so.offer_id, so.offer_available,
 *            -- Regra e selo com que a simulação foi feita, gravados nela: a rota pode mudar ou ficar inativa depois
 *            s.raw_payload->'rules' as rules,
 *            nullif(s.raw_payload->'page_configs'->'offer_panel'->'partner'->>'label', '') as partner_label,
 *            nullif(s.raw_payload->'page_configs'->'offer_panel'->'partner'->>'name', '') as partner_name,
 *            today_route.fees_valid_from
 *       from public.simulations s
 *       left join public.simulation_offers so on so.simulation_id = s.id
 *       -- Única leitura da rota de hoje, só do cartão: a vigência das tarifas compara a simulação com a tabela que vale agora.
 *       -- Mesma ordem da orchestrator (EVENT > SELLER > PRODUCT > SUBCATEGORY > CATEGORY), só do parceiro
 *       -- da simulação e do tipo de pessoa do cliente (PF ou PJ; PF+PJ serve para os dois)
 *       left join lateral (
 *         select oc.rules->>'payment_fees_valid_from' as fees_valid_from
 *           from public.orchestrator_configs oc
 *          where s.product_id = 8
 *            and oc.is_active
 *            and oc.partner_id = s.partner_id
 *            and oc.entity_type in ('PF+PJ', case when s.entity_type in ('J', 'PJ') then 'PJ' else 'PF' end)
 *            and ((oc.config_type = 'EVENT' and oc.lookup_id::text = so.event_id)
 *              or (oc.config_type = 'SELLER' and oc.lookup_id::text = so.seller_id)
 *              or (oc.config_type = 'PRODUCT' and oc.lookup_id = s.product_id)
 *              or (oc.config_type = 'SUBCATEGORY' and oc.lookup_id = so.subcategory_id)
 *              or (oc.config_type = 'CATEGORY' and oc.lookup_id = so.category_id))
 *          order by array_position(array['EVENT', 'SELLER', 'PRODUCT', 'SUBCATEGORY', 'CATEGORY'], oc.config_type), oc.id
 *          limit 1
 *       ) today_route on true
 *      where s.entity_id = p_entity_id
 *   ),
 *   -- Consultas de seguro (9, 10), que não gravam simulação, com a regra e o selo gravados na visita. A ida ao site do parceiro
 *   -- (REDIRECT_PARTNER_PAGE) atualiza a mesma linha da consulta: é sempre um item por consulta
 *   redirect_items as (
 *     select vu.id, vu.created_at, vu.product_id, vu.raw_payload->'rules' as rules,
 *            nullif(vu.raw_payload->'page_configs'->'offer_panel'->'partner'->>'label', '') as partner_label,
 *            nullif(vu.raw_payload->'page_configs'->'offer_panel'->'partner'->>'name', '') as partner_name
 *       from public.visit_updates vu
 *       join public.visit_entities ve on ve.visit_id = vu.visit_id
 *      where ve.entity_id = p_entity_id
 *        and (vu.action_description = 'REDIRECT_PARTNER_PAGE'
 *             or (vu.product_id in (9, 10) and vu.action in ('CONSULT', 'REDIRECT', 'CONTACT')))
 *   ),
 *   -- expired: passou a validade gravada (sem validade, não expira); outdated: cartão simulado antes da vigência das tarifas de hoje
 *   dated as (
 *     select x.*,
 *            case when x.rules->>'simulation_validity_days' ~ '^[0-9]{1,6}$' and (x.rules->>'simulation_validity_days')::integer > 0
 *                 then x.created_at < now() - (x.rules->>'simulation_validity_days')::integer * interval '24 hours'
 *                 else false end as expired,
 *            case when x.fees_valid_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
 *                 then x.created_at < x.fees_valid_from::date::timestamp at time zone 'America/Sao_Paulo'
 *                 else false end as outdated
 *       from (
 *         select false as is_redirect, i.id, i.created_at, i.product_id, i.status_id, i.offer_row_id, i.offer_id, i.offer_available, i.rules, i.partner_label, i.partner_name, i.fees_valid_from from simulation_items i
 *         union all
 *         select true, i.id, i.created_at, i.product_id, null, null, null, null, i.rules, i.partner_label, i.partner_name, null from redirect_items i
 *       ) x
 *   ),
 *   -- Aba de cada uma, pelo produto: seguro (9, 10); crédito (6, 7); cartão (8) e financiamento (os demais).
 *   -- Encerrada (lote fora de negócio) vem antes de expirada.
 *   -- Crédito expirado não aparece nem conta: sem lote, não há o que mostrar. A validade só vale para o que não foi enviado
 *   -- ao banco: sem status, 0 pendente envio, 8 falha, 9 com ofertas e 10 sem ofertas.
 *   -- Seguro expirado também não aparece nem conta: não tem valor nem lote para rever
 *   items as materialized (
 *     select d.*,
 *            case when d.is_redirect or d.product_id in (9, 10) then 'all'
 *                 when d.product_id in (6, 7) then 'active'
 *                 when d.offer_available is false then 'closed'
 *                 when case when d.product_id = 8 then d.outdated else d.expired end then 'expired'
 *                 else 'published' end as tab
 *       from dated d
 *      where not (d.product_id in (6, 7) and not d.is_redirect and d.expired and coalesce(d.status_id, 0) in (0, 8, 9, 10))
 *        and not ((d.is_redirect or coalesce(d.product_id, 0) in (9, 10)) and d.expired)
 *   ),
 *   -- Quantidade de cada produto e aba. current: as vigentes, a conta do botão da home
 *   counts as (
 *     select coalesce(jsonb_agg(jsonb_build_object('product_id', c.product_id, 'tab', c.tab, 'total', c.total, 'current', c.current_total)
 *                               order by c.product_id, array_position(c_tabs, c.tab)), '[]'::jsonb) as list
 *       from (
 *         select i.product_id, i.tab, count(*) as total,
 *                count(*) filter (where i.tab = 'active' or (not i.expired and (i.tab = 'published' or i.is_redirect))) as current_total
 *           from items i
 *          group by i.product_id, i.tab
 *       ) c
 *   ),
 *   chosen as (
 *     select case when p_tab = any (c_tabs) then p_tab
 *                 else (select i.tab from items i where i.product_id = any (p_products) order by array_position(c_tabs, i.tab) limit 1) end as tab
 *   ),
 *   filtered as (
 *     select i.* from items i, chosen c where i.product_id = any (p_products) and i.tab = c.tab
 *   ),
 *   -- Página pedida; depois da última, fica na última
 *   pager as (
 *     select t.total, least(greatest(coalesce(p_page, 1), 1), greatest(ceil(t.total / v_size::numeric)::integer, 1)) as page
 *       from (select count(*) as total from filtered) t
 *   ),
 *   paged as materialized (
 *     select f.* from filtered f
 *      order by f.created_at desc, f.id desc, f.offer_row_id
 *      limit v_size offset (select (g.page - 1) * v_size from pager g)
 *   ),
 *   -- Dados do card, só das simulações da página
 *   simulation_rows as (
 *     select s.created_at, s.id, i.offer_row_id,
 *            jsonb_build_object(
 *              'id', s.id,
 *              'created_at', s.created_at,
 *              'product_id', s.product_id,
 *              'product_name', pt.name,
 *              'partner_id', s.partner_id,
 *              'partner_name', p.name,
 *              'status_id', s.status_id,
 *              'status_name', st.name,
 *              'stage_id', s.stage_id,
 *              'financial_institution', case when fi.id is not null
 *                then jsonb_build_object('id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url) end,
 *              'requested_value', s.requested_value,
 *              'financed_amount', s.financed_amount,
 *              'down_payment_amount', s.down_payment_amount,
 *              'down_payment_percentage', s.down_payment_percentage,
 *              'installments', s.installments,
 *              'installment_value', s.installment_value,
 *              'last_installment_value', s.last_installment_value,
 *              'cet_rate', coalesce(s.cet_rate, main.taxa_mensal),
 *              'taxa_anual', main.taxa_anual,
 *              'regime', main.regime,
 *              'indexador', main.indexador,
 *              'tabela', main.tabela,
 *              'produto', main.produto,
 *              'id_produto', main.id_produto,
 *              'amortization_type', s.amortization_type,
 *              'whatsapp', coalesce(nullif(s.raw_payload->'integration_details'->>'urlWhatsApp', ''),
 *                                   nullif(s.raw_payload->'integration_details'->>'whatsapp_number', '')),
 *              -- Protocolo da FlowCredi (processoId), só do que foi enviado: vai na mensagem do WhatsApp. Outro parceiro: nulo
 *              'protocol', case when s.product_id in (1, 6, 7) and coalesce(s.status_id, 0) not in (0, 8, 9, 10)
 *                then nullif(s.external_operation_id, '') end,
 *              'partnership', case when i.partner_name is not null
 *                then jsonb_build_object('label', i.partner_label, 'name', i.partner_name) end,
 *              'has_detail', coalesce(jsonb_array_length(cond.banks), 0) > 0,
 *              'banks', coalesce(cond.banks, '[]'::jsonb),
 *              'bank_responses', coalesce(resp.items, '[]'::jsonb),
 *              'installment_options', coalesce(card.options, '[]'::jsonb),
 *              'credit', credit.info,
 *              'offer', case when so.id is not null then jsonb_build_object(
 *                'offer_id', so.offer_id,
 *                'offer_description', so.offer_description,
 *                'offer_detailed_description', so.offer_details->>'offer_detailed_description',
 *                'category', so.offer_details->>'category',
 *                'subcategory', so.offer_details->>'subcategory',
 *                'offer_value', so.offer_value,
 *                'offer_current_value', so.offer_current_value,
 *                'offer_available', so.offer_available,
 *                'offer_checked_at', so.offer_checked_at,
 *                'event_description', so.event_description,
 *                'event_end_date', so.event_end_date,
 *                'offer_type_id', so.offer_details->'offer_type_id',
 *                'is_shopping', so.offer_details->'is_shopping',
 *                'lot_number', so.offer_details->'lot_number',
 *                'price_formatted', so.offer_details->>'price_formatted',
 *                'system_metric', so.offer_details->>'system_metric',
 *                'offer_status_sold', so.offer_details->'offer_status_sold',
 *                'location', so.offer_details->'location',
 *                'photos', coalesce(so.offer_details->'photos', '[]'::jsonb),
 *                'event', jsonb_build_object(
 *                  'event_end_date', so.event_end_date,
 *                  'modality_id', so.event_details->'modality_id',
 *                  'modality_desc', so.event_details->>'modality_desc'
 *                ),
 *                'seller', jsonb_build_object('trade_name', coalesce(so.trade_name, so.legal_name))
 *              ) end,
 *              'rules', jsonb_build_object(
 *                'simulation_validity_days', i.rules->'simulation_validity_days',
 *                'payment_fees_valid_from', i.fees_valid_from,
 *                'default_installments', i.rules->'default_installments'
 *              )
 *            ) as row_data
 *       from paged i
 *       join public.simulations s on s.id = i.id
 *       left join public.simulation_offers so on so.id = i.offer_row_id
 *       left join public.product_types pt on pt.id = s.product_id
 *       left join public.partners p on p.id = s.partner_id
 *       left join public.status_types st on st.id = s.status_id
 *       left join public.financial_institutions fi on fi.id = s.financial_institution_id
 *       -- Condições da última simulação gravada (FlowCredi). Financiamento: uma por banco, a exibida ao cliente (is_selected).
 *       -- Crédito (6 e 7): todas as exibidas; são opções da própria FlowCredi, com o mesmo nome de banco. chosen: a que o
 *       -- cliente marcou no passo de ofertas ao continuar.
 *       -- Condição com visivel = false nunca aparece.
 *       left join lateral (
 *         select jsonb_agg(c.b order by (c.b->>'is_selected')::boolean desc, (c.b->>'installment_value')::numeric) as banks
 *           from (
 *             select distinct on (case when s.product_id in (6, 7) then sc.id::text else sc.simulation_details->>'financial_institution_name' end)
 *                    jsonb_build_object(
 *                      'consult_id', sc.id,
 *                      'bank', sc.simulation_details->>'financial_institution_name',
 *                      'logo', sc.simulation_details->'details'->>'logoUrl',
 *                      'is_selected', coalesce(sc.is_selected, false),
 *                      'chosen', coalesce(sc.simulation_details->>'chosen', '') = 'true',
 *                      'installments', sc.installments,
 *                      'installment_value', sc.installment_value,
 *                      'last_installment_value', sc.last_installment_value,
 *                      'financed_amount', sc.financed_amount,
 *                      'taxa_mensal', nullif(sc.simulation_details->'details'->>'taxaJurosMensal', '')::numeric,
 *                      'taxa_anual', nullif(sc.simulation_details->'details'->>'taxaJurosAnual', '')::numeric,
 *                      'cet', nullif(sc.simulation_details->'details'->>'cet', '')::numeric,
 *                      'regime', sc.simulation_details->'details'->>'interestRegime',
 *                      'indexador', sc.simulation_details->'details'->>'rateIndexer',
 *                      'tabela', sc.simulation_details->'details'->>'tabela',
 *                      'id_produto', sc.simulation_details->'details'->>'idProduto',
 *                      'produto', sc.simulation_details->'details'->>'produto'
 *                    ) as b
 *               from public.simulation_consults sc
 *              where sc.simulation_id = s.id
 *                and sc.installment_value is not null
 *                and sc.simulation_details->>'financial_institution_name' is not null
 *                and sc.simulation_details ? 'details'
 *                and sc.simulation_details->'details'->>'visivel' is distinct from 'false'
 *                and (s.product_id not in (6, 7) or sc.is_selected)
 *                and sc.created_at = (select max(c2.created_at) from public.simulation_consults c2
 *                                      where c2.simulation_id = s.id and c2.simulation_details ? 'details')
 *              order by case when s.product_id in (6, 7) then sc.id::text else sc.simulation_details->>'financial_institution_name' end,
 *                       sc.is_selected desc nulls last,
 *                       sc.installments desc nulls last, nullif(sc.simulation_details->'details'->>'taxaJurosAnual', '')::numeric
 *           ) c
 *       ) cond on true
 *       -- Condição principal: a que ficou em simulations; depois do envio (sem os detalhes), a primeira da lista
 *       left join lateral (
 *         select coalesce(nullif(d->>'taxaJurosMensal', ''), cond.banks->0->>'taxa_mensal')::numeric as taxa_mensal,
 *                coalesce(nullif(d->>'taxaJurosAnual', ''), cond.banks->0->>'taxa_anual')::numeric as taxa_anual,
 *                coalesce(d->>'interestRegime', cond.banks->0->>'regime') as regime,
 *                coalesce(d->>'rateIndexer', cond.banks->0->>'indexador') as indexador,
 *                coalesce(d->>'tabela', cond.banks->0->>'tabela') as tabela,
 *                coalesce(d->>'produto', cond.banks->0->>'produto') as produto,
 *                coalesce(d->>'idProduto', cond.banks->0->>'id_produto') as id_produto
 *           from (select s.simulation_details->'details' as d) x
 *       ) main on true
 *       -- Resposta de cada banco à proposta enviada (webhook da FlowCredi): só nome, logo e status, nunca o motivo.
 *       -- Logo: pelo de-para de bancos do parceiro (código do banco; sem ele, o nome)
 *       left join lateral (
 *         select jsonb_agg(jsonb_build_object(
 *                  'bank', b->>'bankName',
 *                  'logo', lg.logo_url,
 *                  'status_id', rt.status_id,
 *                  'status_name', bst.name
 *                ) order by b->>'bankName') as items
 *           from (
 *             select su.simulation_details->'banks' as banks
 *               from public.simulation_updates su
 *              where su.simulation_id = s.id
 *                and jsonb_typeof(su.simulation_details->'banks') = 'array'
 *              order by su.created_at desc
 *              limit 1
 *           ) u
 *           cross join lateral jsonb_array_elements(u.banks) b
 *           left join public.result_partner_types rt on rt.partner_id = s.partner_id and rt.description = b->>'status'
 *           left join public.status_types bst on bst.id = rt.status_id
 *           left join lateral (
 *             select fr.logo_url
 *               from public.financial_institution_partners m
 *               join public.financial_institutions fr on fr.id = m.financial_institution_id
 *              where m.partner_id = s.partner_id
 *                and public.normalize_partner_description(m.description)
 *                  = public.normalize_partner_description(coalesce(nullif(b->>'bankCode', ''), b->>'bankName'))
 *                and m.is_active and fr.is_active
 *              limit 1
 *           ) lg on true
 *          where nullif(b->>'bankName', '') is not null
 *       ) resp on true
 *       -- Cartão: todas as parcelas gravadas na última simulação (1x, 3x, 6x…), com o valor daquele dia
 *       left join lateral (
 *         select jsonb_agg(jsonb_build_object('installments', sc.installments, 'installment_value', sc.installment_value, 'fee_percent', nullif(sc.simulation_details->>'fee_percent', '')::numeric) order by sc.installments) as options
 *           from public.simulation_consults sc
 *          where s.product_id = 8
 *            and sc.simulation_id = s.id
 *            and sc.installments is not null
 *            and sc.installment_value is not null
 *            and sc.created_at = (select max(c2.created_at) from public.simulation_consults c2 where c2.simulation_id = s.id)
 *       ) card on true
 *       -- Crédito (6 home equity, 7 car equity): o valor que o cliente pediu e a garantia que informou.
 *       -- A placa sai mascarada (ABC••23); CEP e banco do saldo devedor não saem
 *       left join lateral (
 *         select jsonb_build_object(
 *                  'requested_credit', case when jsonb_typeof(s.raw_payload->'simulation_details'->'requested_value') = 'number'
 *                    then (s.raw_payload->'simulation_details'->>'requested_value')::numeric else s.financed_amount end,
 *                  'property_type', h.real_estate_type,
 *                  'property_city', h.city,
 *                  'property_state', h.state,
 *                  'vehicle_year', v.manufacture_year,
 *                  'vehicle_state', v.licensing_state,
 *                  'vehicle_plate', case when length(v.plate) = 7 then left(v.plate, 3) || '••' || right(v.plate, 2) end,
 *                  'vehicle_own', case when v.kinship_degree is not null then v.kinship_degree = 'SELF' end,
 *                  'asset_value', coalesce(h.estimated_value, v.declared_value),
 *                  'debt_free', coalesce(h.is_debt_free, v.is_debt_free),
 *                  'debt_amount', coalesce(h.debt_amount, v.debt_amount)
 *                ) as info
 *           from (select 1) x
 *           left join lateral (
 *             select ch.real_estate_type, ch.city, ch.state, ch.estimated_value, ch.is_debt_free, ch.debt_amount
 *               from public.simulation_collateral_home ch
 *              where s.product_id = 6 and ch.simulation_id = s.id
 *              order by ch.created_at desc
 *              limit 1
 *           ) h on true
 *           left join lateral (
 *             select regexp_replace(cv.license_plate, '[^A-Za-z0-9]', '', 'g') as plate, cv.manufacture_year, cv.licensing_state,
 *                    cv.kinship_degree, cv.declared_value, cv.is_debt_free, cv.debt_amount
 *               from public.simulation_collateral_vehicle cv
 *              where s.product_id = 7 and cv.simulation_id = s.id
 *              order by cv.created_at desc
 *              limit 1
 *           ) v on true
 *          where s.product_id in (6, 7)
 *       ) credit on true
 *      where not i.is_redirect
 *   ),
 *   -- Dados do card das consultas de seguro da página. redirected: a pessoa foi ao site do parceiro
 *   redirect_rows as (
 *     select vu.created_at, vu.id,
 *            jsonb_build_object(
 *              'id', vu.id,
 *              'created_at', vu.created_at,
 *              'product_id', vu.product_id,
 *              'product_name', pt.name,
 *              'partner_id', vu.partner_id,
 *              'partner_name', p.name,
 *              'page_url', split_part(regexp_replace(vu.origin_url, '^https?://[^/]+', ''), '?', 1),
 *              'redirected', coalesce(vu.action_description = 'REDIRECT_PARTNER_PAGE', false),
 *              'whatsapp', coalesce(nullif(vu.raw_payload->'integration_details'->>'urlWhatsApp', ''),
 *                                   nullif(vu.raw_payload->'integration_details'->>'whatsapp_number', '')),
 *              'partnership', case when i.partner_name is not null
 *                then jsonb_build_object('label', i.partner_label, 'name', i.partner_name) end
 *            ) as row_data
 *       from paged i
 *       join public.visit_updates vu on vu.id = i.id
 *       left join public.product_types pt on pt.id = vu.product_id
 *       left join public.partners p on p.id = vu.partner_id
 *      where i.is_redirect
 *   )
 *   select jsonb_build_object(
 *            'ok', true,
 *            'counts', (select list from counts),
 *            -- Lotes que ainda podem mudar (true ou nulo), de todas as simulações: a sbx-simulation-query confere na Superbid
 *            'pending_offers', (select coalesce(jsonb_agg(distinct i.offer_id), '[]'::jsonb) from items i
 *                                where nullif(i.offer_id, '') is not null and i.offer_available is not false),
 *            'tab', (select tab from chosen),
 *            'page', (select page from pager),
 *            'page_size', v_size,
 *            'total', (select total from pager),
 *            -- Selo "Parceria com:" do alto da tela: só quando todas as simulações da aba, em todas as páginas, têm o mesmo.
 *            -- Com selos diferentes (ou alguma sem selo) vem nulo, e cada card mostra o seu
 *            'partnership', (
 *              select case when count(*) = 1 and max(b.partner_name) is not null
 *                          then jsonb_build_object('label', max(b.partner_label), 'name', max(b.partner_name)) end
 *                from (select distinct i.partner_label, i.partner_name
 *                        from filtered i) b),
 *            'simulations', (select coalesce(jsonb_agg(r.row_data order by r.created_at desc, r.id desc, r.offer_row_id), '[]'::jsonb) from simulation_rows r),
 *            'partner_redirects', (select coalesce(jsonb_agg(r.row_data order by r.created_at desc, r.id desc), '[]'::jsonb) from redirect_rows r))
 *     into v_result;
 *
 *   return v_result;
 * exception when others then
 *   return jsonb_build_object('ok', false, 'error', 'database_error');
 * end;
 * $function$;
 *
 * revoke execute on function public.get_customer_simulations(text, integer[], text, integer, integer) from public, anon, authenticated, service_role;
 * grant execute on function public.get_customer_simulations(text, integer[], text, integer, integer) to db_edge_worker;
 *
 * Histórico:
 * - 31/12/2026: a falha da sbX é gravada em simulation_events (`_shared/lookup-failures.ts`). A resposta não muda (v216).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 28/12/2026: `get_customer_simulations` devolve o protocolo da solicitação enviada à FlowCredi (`protocol`); esta função só
 *   repassa (v165).
 * - 28/12/2026: `get_customer_simulations` devolve cada consulta de seguro (antes, só a ida ao site do parceiro), com o WhatsApp e o
 *   selo gravados nela, e deixa de fora a expirada; esta função só repassa.
 * - 28/12/2026: `get_customer_simulations`: o selo do alto olha só a aba pedida, e não todas as abas dos produtos.
 * - 28/12/2026: `get_customer_simulations` lê a validade, a Parcela Padrão, o WhatsApp e o selo do histórico da simulação, e não
 *   da rota de hoje (menos a vigência das tarifas do cartão); selo da seção só quando todas têm o mesmo.
 * - 27/12/2026: `offers_refreshed` = false também quando a Superbid não devolve nenhum dos lotes pedidos (antes, true).
 * - 27/12/2026: a RPC devolve todas as opções simuladas no crédito, a que o cliente marcou (`chosen`) e o logo dos bancos que
 *   responderam; esta função só repassa.
 * - 27/12/2026: a RPC devolve o valor pedido e a garantia no crédito (`credit`) e deixa de fora o crédito expirado que não foi
 *   enviado ao banco; esta função só repassa.
 * - 27/12/2026: resposta em páginas de 24, com as quantidades por produto e aba contadas no banco; `light` só com as
 *   quantidades; lotes conferidos só ao abrir a tela.
 * - 27/12/2026: a RPC devolve a vigência das tarifas do cartão (`rules.payment_fees_valid_from`), no lugar da dos fatores.
 * - 27/12/2026: a RPC devolve a tarifa de cada prazo do cartão (`installment_options[].fee_percent`); esta função só repassa.
 * - 27/12/2026: a RPC devolve também a Parcela Padrão da rota (`rules.default_installments`), do carrossel de parcelas do cartão.
 * - 27/12/2026: CET ao ano de cada banco na RPC (imóveis).
 * - 27/12/2026: modo `detail` (condições gravadas); modo `light` só com o resumo; na RPC, rota escolhida como na
 *   orchestrator (com o tipo de pessoa), condição exibida de cada banco, regime e índice da taxa e resposta de
 *   cada banco à proposta.
 * - 26/12/2026: o lote da RPC passou a trazer os campos do card de ofertas (fotos, local, modalidade, vendedor).
 * - 26/12/2026: criação.
 */

import { serve } from "../_shared/deps/http.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { recordLookupFailure } from "../_shared/lookup-failures.ts";
import { logError } from "../_shared/logger.ts";
import { OFFER_BASE_URLS } from "../_shared/offer-query.ts";
import { refreshOfferStatuses } from "../_shared/offer-status.ts";
import { chooseSection, parsePage, parseSections, parseSimulationId, parseTab, toDetailConsults, type ConsultRow, type ProductTabCount } from "./simulation-data.ts";

/** Simulações por página: o mesmo número da lista de ofertas. */
const PAGE_SIZE = 24;

/** Resposta da RPC `get_customer_simulations`. */
interface CustomerSimulations {
  ok: boolean;
  error?: string;
  counts?: ProductTabCount[];
  /** Lotes que ainda podem mudar, de todas as simulações. Só para esta função: não vai para o navegador. */
  pending_offers?: string[];
  tab?: string | null;
  page?: number;
  page_size?: number;
  total?: number;
  partnership?: Record<string, unknown> | null;
  simulations?: Record<string, unknown>[];
  partner_redirects?: Record<string, unknown>[];
}

/** Lê no banco uma página das simulações do cliente. Sem produtos: só as quantidades e os lotes a conferir. */
async function readSimulations(entityId: string, products: number[] | null = null, tab: string | null = null, page = 1): Promise<CustomerSimulations> {
  const list = products ? `{${products.join(",")}}` : null;
  const [row] = await sql`select public.get_customer_simulations(${entityId}::text, ${list}::integer[], ${tab}::text, ${page}::integer, ${PAGE_SIZE}::integer) as r`;
  return (row?.r ?? { ok: false, error: "database_error" }) as CustomerSimulations;
}

/** Resposta de falha da RPC. */
const databaseFailure = (result: CustomerSimulations) => ({ status: 500, data: { success: false, code: result.error ?? "database_error" } });

/**
 * Condições gravadas de uma simulação do cliente (última vez que simulou). `null` = a simulação não existe ou é
 * de outro cliente.
 */
async function readDetail(simulationId: string, entityId: string): Promise<Record<string, unknown>[] | null> {
  const [owner] = await sql`select id from public.simulations where id = ${simulationId}::uuid and entity_id = ${entityId}`;
  if (!owner) return null;
  const rows = await sql`
    select status_id, is_selected, requested_value, financed_amount, installments, installment_value, last_installment_value,
           simulation_details->'details' as details,
           simulation_details->'installment_schedule' as installment_schedule
      from public.simulation_consults
     where simulation_id = ${simulationId}::uuid
       and simulation_details ? 'details'
       and created_at = (select max(created_at) from public.simulation_consults
                          where simulation_id = ${simulationId}::uuid and simulation_details ? 'details')
     order by installment_value`;
  return toDetailConsults(rows as unknown as ConsultRow[]);
}

serve(
  withSecurity("sbx-simulation-query", async (req: Request, ctx?: RequestContext) => {
    const entityId = ctx?.auth?.user_id ?? "";
    const environment = ctx?.auth?.environment === "production" ? "production" : "staging";
    const params = new URL(req.url).searchParams;
    const mode = params.get("mode") === "light" ? "light" : "full";

    try {
      if (!entityId) return { status: 401, data: { success: false, code: "UNAUTHORIZED" } };

      if (params.get("mode") === "detail") {
        const simulationId = parseSimulationId(params.get("simulation_id"));
        const consults = simulationId ? await readDetail(simulationId, entityId) : null;
        if (!consults) return { status: 404, data: { success: false, code: "not_found" } };
        return { status: 200, data: { success: true, mode: "detail", simulation_id: simulationId, consults } };
      }

      if (mode === "light") {
        const summary = await readSimulations(entityId);
        if (!summary.ok) return databaseFailure(summary);
        return { status: 200, data: { success: true, mode, counts: summary.counts ?? [] } };
      }

      const sections = parseSections(params.get("sections"));
      if (!sections) return { status: 400, data: { success: false, code: "invalid_sections" } };
      const refresh = params.get("refresh") !== "0";

      // Trocar de página, aba ou seção já diz a seção e não confere lotes: uma leitura só
      let products = sections[0];
      let offersRefreshed: boolean | null = null;
      if (refresh || sections.length > 1) {
        const overview = await readSimulations(entityId);
        if (!overview.ok) return databaseFailure(overview);
        products = chooseSection(sections, overview.counts ?? []);
        if (refresh) {
          // Só os lotes que ainda podem mudar (true ou null); depois de false, não consulta de novo
          const pending = overview.pending_offers ?? [];
          const refreshed = pending.length === 0 ? null : await refreshOfferStatuses(sql, OFFER_BASE_URLS[environment], pending, (error) =>
            recordLookupFailure(sql, req, { origin: "sbx", event: "offer_lookup", step: "my_simulations", error, userId: ctx?.auth?.user_id, raw: { list: true, offers: pending.length } }));
          // Sem lote a conferir está em dia; null (falha) ou lista vazia (nenhum voltou) = não conferido
          offersRefreshed = pending.length === 0 || (refreshed !== null && refreshed.length > 0);
        }
      }

      const result = await readSimulations(entityId, products, parseTab(params.get("tab")), parsePage(params.get("page")));
      if (!result.ok) return databaseFailure(result);
      return {
        status: 200,
        data: {
          success: true,
          mode,
          offers_refreshed: offersRefreshed,
          counts: result.counts ?? [],
          products,
          tab: result.tab ?? null,
          page: result.page ?? 1,
          page_size: result.page_size ?? PAGE_SIZE,
          total: result.total ?? 0,
          partnership: result.partnership ?? null,
          simulations: result.simulations ?? [],
          partner_redirects: result.partner_redirects ?? [],
        },
      };
    } catch (err) {
      logError("sbx-simulation-query", err);
      return { status: 500, data: { success: false, code: "database_error" } };
    }
  }),
);
