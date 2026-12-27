/**
 * @fileoverview Edge Function: SBX-SIMULATION-QUERY — simulações do cliente logado (tela /produtos/simulacoes)
 * @path supabase/functions/sbx-simulation-query/index.ts
 *
 * Devolve as simulações do cliente da sessão sbX e as idas ao site do parceiro (seguro), com as regras da rota
 * (validade e vigência das tarifas do cartão). Mesma segurança da `sbx-offer-query`: GET, sessão validada pelo
 * wrapper (`withSecurity`, `authMode: session`, cabeçalhos obrigatórios e 10 chamadas por minuto por IP no
 * `registry.ts`). O cliente é sempre o `user_id` do token, nunca um parâmetro do navegador.
 *
 * Modos (query string `mode`):
 * - `full` (padrão, tela Simulações): antes de responder, consulta na Superbid, de uma vez, os lotes das
 *   simulações com `offer_available` true ou null e grava a situação (`_shared/offer-status.ts`). Falha da
 *   Superbid: responde com o que está no banco e `offers_refreshed` = false.
 * - `light` (botão "Minhas simulações" da home e menu do avatar): só o banco, sem consultar a Superbid, e só o
 *   resumo para contar (`toSummary`): sem valores, bancos, fotos nem contatos.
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
 * CREATE OR REPLACE FUNCTION public.get_customer_simulations(p_entity_id text)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_simulations jsonb;
 *   v_redirects jsonb;
 * begin
 *   if nullif(p_entity_id, '') is null then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_entity');
 *   end if;
 *
 *   select coalesce(jsonb_agg(row_data order by created_at desc), '[]'::jsonb)
 *     into v_simulations
 *     from (
 *       select s.created_at,
 *              jsonb_build_object(
 *                'id', s.id,
 *                'created_at', s.created_at,
 *                'product_id', s.product_id,
 *                'product_name', pt.name,
 *                'partner_id', s.partner_id,
 *                'partner_name', p.name,
 *                'status_id', s.status_id,
 *                'status_name', st.name,
 *                'stage_id', s.stage_id,
 *                'financial_institution', case when fi.id is not null
 *                  then jsonb_build_object('id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url) end,
 *                'requested_value', s.requested_value,
 *                'financed_amount', s.financed_amount,
 *                'down_payment_amount', s.down_payment_amount,
 *                'down_payment_percentage', s.down_payment_percentage,
 *                'installments', s.installments,
 *                'installment_value', s.installment_value,
 *                'last_installment_value', s.last_installment_value,
 *                'cet_rate', coalesce(s.cet_rate, main.taxa_mensal),
 *                'taxa_anual', main.taxa_anual,
 *                'regime', main.regime,
 *                'indexador', main.indexador,
 *                'tabela', main.tabela,
 *                'produto', main.produto,
 *                'id_produto', main.id_produto,
 *                'amortization_type', s.amortization_type,
 *                'whatsapp', coalesce(cfg.integration_details->>'urlWhatsApp', cfg.integration_details->>'whatsapp_number'),
 *                'partnership', case
 *                  when nullif(cfg.page_configs->'offer_panel'->'partner'->>'name', '') is not null
 *                  then jsonb_build_object(
 *                    'label', cfg.page_configs->'offer_panel'->'partner'->>'label',
 *                    'name', cfg.page_configs->'offer_panel'->'partner'->>'name'
 *                  ) end,
 *                'has_detail', coalesce(jsonb_array_length(cond.banks), 0) > 0,
 *                'banks', coalesce(cond.banks, '[]'::jsonb),
 *                'bank_responses', coalesce(resp.items, '[]'::jsonb),
 *                'installment_options', coalesce(card.options, '[]'::jsonb),
 *                'offer', case when so.id is not null then jsonb_build_object(
 *                  'offer_id', so.offer_id,
 *                  'offer_description', so.offer_description,
 *                  'offer_detailed_description', so.offer_details->>'offer_detailed_description',
 *                  'category', so.offer_details->>'category',
 *                  'subcategory', so.offer_details->>'subcategory',
 *                  'offer_value', so.offer_value,
 *                  'offer_current_value', so.offer_current_value,
 *                  'offer_available', so.offer_available,
 *                  'offer_checked_at', so.offer_checked_at,
 *                  'event_description', so.event_description,
 *                  'event_end_date', so.event_end_date,
 *                  'offer_type_id', so.offer_details->'offer_type_id',
 *                  'is_shopping', so.offer_details->'is_shopping',
 *                  'lot_number', so.offer_details->'lot_number',
 *                  'price_formatted', so.offer_details->>'price_formatted',
 *                  'system_metric', so.offer_details->>'system_metric',
 *                  'offer_status_sold', so.offer_details->'offer_status_sold',
 *                  'location', so.offer_details->'location',
 *                  'photos', coalesce(so.offer_details->'photos', '[]'::jsonb),
 *                  'event', jsonb_build_object(
 *                    'event_end_date', so.event_end_date,
 *                    'modality_id', so.event_details->'modality_id',
 *                    'modality_desc', so.event_details->>'modality_desc'
 *                  ),
 *                  'seller', jsonb_build_object('trade_name', coalesce(so.trade_name, so.legal_name))
 *                ) end,
 *                'rules', jsonb_build_object(
 *                  'simulation_validity_days', cfg.rules->'simulation_validity_days',
 *                  'payment_fees_valid_from', cfg.rules->'payment_fees_valid_from',
 *                  'default_installments', cfg.rules->'default_installments'
 *                )
 *              ) as row_data
 *         from public.simulations s
 *         left join public.simulation_offers so on so.simulation_id = s.id
 *         left join public.product_types pt on pt.id = s.product_id
 *         left join public.partners p on p.id = s.partner_id
 *         left join public.status_types st on st.id = s.status_id
 *         left join public.financial_institutions fi on fi.id = s.financial_institution_id
 *         -- Rota: mesma ordem da orchestrator (EVENT > SELLER > PRODUCT > SUBCATEGORY > CATEGORY), só do parceiro
 *         -- da simulação e do tipo de pessoa do cliente (PF ou PJ; PF+PJ serve para os dois)
 *         left join lateral (
 *           select oc.rules, oc.integration_details, oc.page_configs
 *             from public.orchestrator_configs oc
 *            where oc.is_active
 *              and oc.partner_id = s.partner_id
 *              and oc.entity_type in ('PF+PJ', case when s.entity_type in ('J', 'PJ') then 'PJ' else 'PF' end)
 *              and ((oc.config_type = 'EVENT' and oc.lookup_id::text = so.event_id)
 *                or (oc.config_type = 'SELLER' and oc.lookup_id::text = so.seller_id)
 *                or (oc.config_type = 'PRODUCT' and oc.lookup_id = s.product_id)
 *                or (oc.config_type = 'SUBCATEGORY' and oc.lookup_id = so.subcategory_id)
 *                or (oc.config_type = 'CATEGORY' and oc.lookup_id = so.category_id))
 *            order by array_position(array['EVENT', 'SELLER', 'PRODUCT', 'SUBCATEGORY', 'CATEGORY'], oc.config_type), oc.id
 *            limit 1
 *         ) cfg on true
 *         -- Condições da última simulação gravada (FlowCredi): uma por banco, a exibida ao cliente (is_selected).
 *         -- Condição com visivel = false nunca aparece.
 *         left join lateral (
 *           select jsonb_agg(c.b order by (c.b->>'is_selected')::boolean desc, (c.b->>'installment_value')::numeric) as banks
 *             from (
 *               select distinct on (sc.simulation_details->>'financial_institution_name')
 *                      jsonb_build_object(
 *                        'consult_id', sc.id,
 *                        'bank', sc.simulation_details->>'financial_institution_name',
 *                        'logo', sc.simulation_details->'details'->>'logoUrl',
 *                        'is_selected', coalesce(sc.is_selected, false),
 *                        'installments', sc.installments,
 *                        'installment_value', sc.installment_value,
 *                        'last_installment_value', sc.last_installment_value,
 *                        'financed_amount', sc.financed_amount,
 *                        'taxa_mensal', nullif(sc.simulation_details->'details'->>'taxaJurosMensal', '')::numeric,
 *                        'taxa_anual', nullif(sc.simulation_details->'details'->>'taxaJurosAnual', '')::numeric,
 *                        'cet', nullif(sc.simulation_details->'details'->>'cet', '')::numeric,
 *                        'regime', sc.simulation_details->'details'->>'interestRegime',
 *                        'indexador', sc.simulation_details->'details'->>'rateIndexer',
 *                        'tabela', sc.simulation_details->'details'->>'tabela',
 *                        'id_produto', sc.simulation_details->'details'->>'idProduto',
 *                        'produto', sc.simulation_details->'details'->>'produto'
 *                      ) as b
 *                 from public.simulation_consults sc
 *                where sc.simulation_id = s.id
 *                  and sc.installment_value is not null
 *                  and sc.simulation_details->>'financial_institution_name' is not null
 *                  and sc.simulation_details ? 'details'
 *                  and sc.simulation_details->'details'->>'visivel' is distinct from 'false'
 *                  and sc.created_at = (select max(c2.created_at) from public.simulation_consults c2
 *                                        where c2.simulation_id = s.id and c2.simulation_details ? 'details')
 *                order by sc.simulation_details->>'financial_institution_name', sc.is_selected desc nulls last,
 *                         sc.installments desc nulls last, nullif(sc.simulation_details->'details'->>'taxaJurosAnual', '')::numeric
 *             ) c
 *         ) cond on true
 *         -- Condição principal: a que ficou em simulations; depois do envio (sem os detalhes), a primeira da lista
 *         left join lateral (
 *           select coalesce(nullif(d->>'taxaJurosMensal', ''), cond.banks->0->>'taxa_mensal')::numeric as taxa_mensal,
 *                  coalesce(nullif(d->>'taxaJurosAnual', ''), cond.banks->0->>'taxa_anual')::numeric as taxa_anual,
 *                  coalesce(d->>'interestRegime', cond.banks->0->>'regime') as regime,
 *                  coalesce(d->>'rateIndexer', cond.banks->0->>'indexador') as indexador,
 *                  coalesce(d->>'tabela', cond.banks->0->>'tabela') as tabela,
 *                  coalesce(d->>'produto', cond.banks->0->>'produto') as produto,
 *                  coalesce(d->>'idProduto', cond.banks->0->>'id_produto') as id_produto
 *             from (select s.simulation_details->'details' as d) x
 *         ) main on true
 *         -- Resposta de cada banco à proposta enviada (webhook da FlowCredi): só nome e status, nunca o motivo
 *         left join lateral (
 *           select jsonb_agg(jsonb_build_object(
 *                    'bank', b->>'bankName',
 *                    'status_id', rt.status_id,
 *                    'status_name', bst.name
 *                  ) order by b->>'bankName') as items
 *             from (
 *               select su.simulation_details->'banks' as banks
 *                 from public.simulation_updates su
 *                where su.simulation_id = s.id
 *                  and jsonb_typeof(su.simulation_details->'banks') = 'array'
 *                order by su.created_at desc
 *                limit 1
 *             ) u
 *             cross join lateral jsonb_array_elements(u.banks) b
 *             left join public.result_partner_types rt on rt.partner_id = s.partner_id and rt.description = b->>'status'
 *             left join public.status_types bst on bst.id = rt.status_id
 *            where nullif(b->>'bankName', '') is not null
 *         ) resp on true
 *         -- Cartão: todas as parcelas gravadas na última simulação (1x, 3x, 6x…), com o valor daquele dia
 *         left join lateral (
 *           select jsonb_agg(jsonb_build_object('installments', sc.installments, 'installment_value', sc.installment_value, 'fee_percent', nullif(sc.simulation_details->>'fee_percent', '')::numeric) order by sc.installments) as options
 *             from public.simulation_consults sc
 *            where s.product_id = 8
 *              and sc.simulation_id = s.id
 *              and sc.installments is not null
 *              and sc.installment_value is not null
 *              and sc.created_at = (select max(c2.created_at) from public.simulation_consults c2 where c2.simulation_id = s.id)
 *         ) card on true
 *        where s.entity_id = p_entity_id
 *     ) t;
 *
 *   select coalesce(jsonb_agg(row_data order by created_at desc), '[]'::jsonb)
 *     into v_redirects
 *     from (
 *       select vu.created_at,
 *              jsonb_build_object(
 *                'id', vu.id,
 *                'created_at', vu.created_at,
 *                'product_id', vu.product_id,
 *                'product_name', pt.name,
 *                'partner_id', vu.partner_id,
 *                'partner_name', p.name,
 *                'page_url', oc.page_url,
 *                'rules', jsonb_build_object('simulation_validity_days', oc.rules->'simulation_validity_days')
 *              ) as row_data
 *         from public.visit_updates vu
 *         join public.visit_entities ve on ve.visit_id = vu.visit_id
 *         join public.orchestrator_configs oc
 *           on oc.is_active and oc.config_type = 'PRODUCT' and oc.lookup_id = vu.product_id
 *          and oc.partner_id = vu.partner_id
 *          and split_part(regexp_replace(vu.origin_url, '^https?://[^/]+', ''), '?', 1) = oc.page_url
 *         left join public.product_types pt on pt.id = vu.product_id
 *         left join public.partners p on p.id = vu.partner_id
 *        where ve.entity_id = p_entity_id
 *          and vu.action_description = 'REDIRECT_PARTNER_PAGE'
 *     ) t;
 *
 *   return jsonb_build_object('ok', true, 'simulations', v_simulations, 'partner_redirects', v_redirects);
 * exception when others then
 *   return jsonb_build_object('ok', false, 'error', 'database_error');
 * end;
 * $function$;
 *
 * revoke execute on function public.get_customer_simulations(text) from public, anon, authenticated, service_role, db_edge_worker;
 * grant execute on function public.get_customer_simulations(text) to db_edge_worker;
 *
 * Histórico:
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

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { logError } from "../_shared/logger.ts";
import { OFFER_BASE_URLS } from "../_shared/offer-query.ts";
import { refreshOfferStatuses } from "../_shared/offer-status.ts";
import { parseSimulationId, toDetailConsults, toSummary, type ConsultRow } from "./simulation-data.ts";

/** Lote de uma simulação como a RPC devolve (só o que a função usa). */
interface CustomerOffer {
  offer_id?: string | null;
  offer_available?: boolean | null;
  offer_current_value?: number | null;
  offer_checked_at?: string | null;
}

/** Resposta da RPC `get_customer_simulations`. */
interface CustomerSimulations {
  ok: boolean;
  error?: string;
  simulations?: Array<{ offer?: CustomerOffer | null } & Record<string, unknown>>;
  partner_redirects?: Record<string, unknown>[];
}

/** Lê as simulações do cliente no banco. */
async function readSimulations(entityId: string): Promise<CustomerSimulations> {
  const [row] = await sql`select public.get_customer_simulations(${entityId}) as r`;
  return (row?.r ?? { ok: false, error: "database_error" }) as CustomerSimulations;
}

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

      let result = await readSimulations(entityId);
      if (!result.ok) {
        return { status: 500, data: { success: false, code: result.error ?? "database_error" } };
      }

      let offersRefreshed = false;
      if (mode === "full") {
        // Só os lotes que ainda podem mudar (true ou null); depois de false, não consulta de novo
        const pending = (result.simulations ?? [])
          .map((simulation) => simulation.offer)
          .filter((offer): offer is CustomerOffer => Boolean(offer?.offer_id) && offer?.offer_available !== false)
          .map((offer) => String(offer.offer_id));
        if (pending.length === 0) {
          offersRefreshed = true;
        } else {
          const saved = await refreshOfferStatuses(sql, OFFER_BASE_URLS[environment], pending);
          if (saved) {
            offersRefreshed = true;
            result = await readSimulations(entityId);
          }
        }
      }

      return {
        status: 200,
        data: {
          success: true,
          mode,
          offers_refreshed: offersRefreshed,
          simulations: mode === "light" ? (result.simulations ?? []).map(toSummary) : result.simulations ?? [],
          partner_redirects: mode === "light" ? (result.partner_redirects ?? []).map(toSummary) : result.partner_redirects ?? [],
        },
      };
    } catch (err) {
      logError("sbx-simulation-query", err);
      return { status: 500, data: { success: false, code: "database_error" } };
    }
  }),
);
