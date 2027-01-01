/**
 * @fileoverview Relatório Funil (Backoffice › Relatórios)
 * @path src/features/reports/FunnelReport.tsx
 *
 * Aberto pelo cartão "Funil" de /backoffice/reports. Mesma apresentação de Publicações (./report-ui.tsx).
 *  1. Visitas: Visitaram → Consultaram. Visitaram é sempre o total, porque na visita ainda não há produto. Botões: Todos ou
 *     um grupo; mudam Consultaram e as consultas por visita.
 *  2. Um funil por grupo de produto, contado em consultas (uma visita pode consultar mais de um produto):
 *     - Carros e Caminhões (e Máquinas): Consultas → Simularam → retorno do parceiro: Pré-aprovadas, Negadas e Erros.
 *       Conta todo retorno que a consulta já teve; por ter mais de um, a soma pode passar de Simularam.
 *     - Imobiliário e Equity: Consultas → Consulta de condições → Enviaram → das enviadas: Pendente de resposta,
 *       Aprovadas (com Contrato assinado, Em formalização e Paga), Com pendências, Negadas e Erros. Vale só o último
 *       status depois do envio, um por consulta: a soma dos retornos (com as canceladas) é o total de Enviaram.
 *       Apoio: Consultou e não enviou (viu as condições ou parou em Pendente envio) e Canceladas, quando houver.
 *     - Seguros: Consultas → Foram ao parceiro
 *     Cada quadro tem botões com os produtos que tiveram consulta (dois ou mais); em Seguros, Auto e Residencial
 *     aparecem sempre. Todos marcados ao abrir,
 *     e sempre fica pelo menos um. Valem só para o quadro.
 *  3. Consultas por dia, semana ou mês. Botões: Todos (barra dividida pelos grupos) ou um grupo (dividida pelos produtos dele).
 *     A linha de cima mostra o Total do período e o de cada parte da barra.
 *  4. Uma tabela por grupo: uma linha por dia, semana ou mês com consulta, os passos do grupo e, sob um título comum, os
 *     retornos do parceiro; a linha Total e
 *     os mesmos botões de produto, que valem só para a tabela.
 *  5. Consultas Cartão: consultas de Cartão de Crédito por dia, semana ou mês, numa cor só, com o Total em cima.
 * A consulta conta uma vez, mesmo com várias simulações; conta na data da visita. Todo percentual dos grupos é sobre
 * as consultas, porque o Car Equity pode ir direto para a proposta. Cartão de Crédito só entra no 5.
 * Usuário = cliente com login; as visitas sem login aparecem à parte. Só contagens: nenhum dado pessoal.
 * Origem: Superbid = UTM ou endereço de entrada da Superbid (a UTM se mantém no login); Nossa página = todo o resto.
 * Páginas por visita: páginas abertas (visitas e páginas de produto), sem contar as novas simulações na mesma página.
 * Mês escolhido: 1 e 2 são sempre o total dele. Período: muda só 3, 4 e 5, igual ao de Publicações
 * (Dia = o mês; Semana = 30 semanas; Mês = 24 meses).
 *
 * ============================================================================
 * [BANCO] RPC da tela (estrutura em supabase/migrations/20261217210000_baseline.sql)
 * ============================================================================
 * CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_funnel"(p_month date DEFAULT NULL::date, p_period text DEFAULT 'day'::text, p_origin text DEFAULT 'all'::text)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   c_tz constant text := 'America/Sao_Paulo';
 *   c_none constant jsonb := '{"consults":0,"simulated":0,"simulations":0,"conditions":0,"not_sent":0,"sent":0,"approved":0,"pending_response":0,"with_issues":0,"denied":0,"error":0,"cancelled":0,"redirected":0}';
 *   v_actor record;
 *   v_partners jsonb;
 *   v_products jsonb;
 *   v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
 *   v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
 *   v_result jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     raise exception 'forbidden';
 *   end if;
 *   -- viewer vê só as consultas dos parceiros e produtos liberados, como no Dashboard
 *   if v_actor.role not in ('admin', 'manager') then
 *     v_partners := v_actor.allowed_partners;
 *     v_products := v_actor.allowed_products;
 *   end if;
 *   if p_period is null or p_period not in ('day', 'week', 'month') then
 *     raise exception 'invalid_period';
 *   end if;
 *   if p_origin is null or p_origin not in ('all', 'superbid', 'direct') then
 *     raise exception 'invalid_origin';
 *   end if;
 *
 *   with bars as (
 *     -- dia: o mês; semana: 30 semanas (segunda a domingo) até a última do mês, ou até a atual; mês: 24 meses até o escolhido
 *     select g::date as bar_start,
 *            case p_period when 'day' then g::date when 'week' then g::date + 6
 *                 else (g + interval '1 month')::date - 1 end as bar_end
 *       from generate_series(
 *         case p_period when 'day' then v_month::timestamp when 'week' then v_last_week - interval '29 weeks'
 *              else v_month::timestamp - interval '23 months' end,
 *         case p_period when 'month' then v_month::timestamp when 'week' then v_last_week
 *              else v_month::timestamp + interval '1 month' - interval '1 day' end,
 *         case p_period when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end
 *       ) g
 *   ),
 *   -- Produtos (product_types) de cada grupo. Cartão de Crédito (8) é o grupo card: entra em Consultaram e nos gráficos de UTM
 *   -- de Visitas; na tela, não tem quadro nem entra no gráfico Consultas (tem o gráfico dele, card_days)
 *   product_groups as (
 *     select t.id as product_id, t.name, x.grp
 *       from (values (2, 'vehicles'), (3, 'vehicles'), (4, 'vehicles'), (5, 'vehicles'),
 *                    (1, 'realestate'), (6, 'realestate'), (7, 'realestate'),
 *                    (9, 'insurance'), (10, 'insurance'), (8, 'card')) x(id, grp)
 *       join public.product_types t on t.id = x.id
 *   ),
 *   visit_base as materialized (
 *     -- source: a UTM da visita (utm_source), como no Dashboard; sem UTM, "Orgânico". medium: o utm_medium (abertura da Superbid)
 *     select v.id, (v.created_at at time zone c_tz)::date as day, e.entity_id,
 *            coalesce(nullif(btrim(v.utm_source), ''), 'Orgânico') as source,
 *            nullif(btrim(v.utm_medium), '') as medium, nullif(btrim(v.utm_campaign), '') as campaign
 *       from public.visits v
 *       left join public.visit_entities e on e.visit_id = v.id
 *      where v.created_at >= (select min(bar_start) from bars)::timestamp at time zone c_tz
 *        and v.created_at < ((select max(bar_end) from bars) + 1)::timestamp at time zone c_tz
 *        -- superbid: a UTM (mantida no login) ou o endereço de onde a visita veio; direct: todo o resto
 *        and (p_origin = 'all' or (p_origin = 'superbid') = (
 *              coalesce(v.utm_source, '') ~* 'superbid' or coalesce(v.origin_url, '') ~* '^https?://([^/?#]+\.)?superbid\.net([/:?#]|$)'))
 *   ),
 *   -- Uma linha por consulta, na data da visita. Ao simular ou ir ao parceiro a consulta muda de ação (visit_updates.action);
 *   -- o vínculo em visit_orchestrator_configs fica e é ele que diz que houve consulta
 *   consults as materialized (
 *     select u.id, u.visit_id, u.created_at, u.action, b.day, b.entity_id, g.product_id, g.grp
 *       from visit_base b
 *       join public.visit_updates u on u.visit_id = b.id and u.action in ('CONSULT', 'SIMULATE', 'REDIRECT')
 *       -- sem produto na consulta: vale o da categoria da oferta
 *       join product_groups g on g.product_id = coalesce(u.product_id, (
 *              select c.product_id from public.visit_offers o join public.category_types c on c.id = o.category_id
 *               where o.visit_update_id = u.id and o.visit_id = u.visit_id and c.product_id is not null limit 1))
 *      where exists (select 1 from public.visit_orchestrator_configs k where k.visit_update_id = u.id)
 *        and (v_partners is null or v_partners ? '*' or v_partners ? u.partner_id::text)
 *        and (v_products is null or v_products ? '*' or v_products ? g.product_id::text)
 *   ),
 *   -- Consultas de Cartão de Crédito (8) por dia, com a mesma regra de consults
 *   card_days as (
 *     select b.day, count(*) as n
 *       from visit_base b
 *       join public.visit_updates u on u.visit_id = b.id and u.action in ('CONSULT', 'SIMULATE', 'REDIRECT')
 *      where coalesce(u.product_id, (
 *              select c.product_id from public.visit_offers o join public.category_types c on c.id = o.category_id
 *               where o.visit_update_id = u.id and o.visit_id = u.visit_id and c.product_id is not null limit 1)) = 8
 *        and exists (select 1 from public.visit_orchestrator_configs k where k.visit_update_id = u.id)
 *        and (v_partners is null or v_partners ? '*' or v_partners ? u.partner_id::text)
 *        and (v_products is null or v_products ? '*' or v_products ? '8')
 *      group by b.day
 *   ),
 *   -- Páginas de cada visita do mês: as visitas a páginas e as páginas de produto (consultas, de qualquer produto)
 *   month_pages as (
 *     select b.id as visit_id, b.entity_id, count(u.id) as pages
 *       from visit_base b
 *       left join public.visit_updates u on u.visit_id = b.id
 *        and (u.action = 'VISIT' or exists (select 1 from public.visit_orchestrator_configs k where k.visit_update_id = u.id))
 *      where b.day >= v_month and b.day < v_month + interval '1 month'
 *      group by b.id, b.entity_id
 *   ),
 *   -- Cada simulação fica na última consulta do mesmo produto feita antes dela, na mesma visita
 *   linked as (
 *     select s.id as simulation_id, c.id as consult_id, c.grp
 *       from public.simulations s
 *       join visit_base b on b.id = s.visit_id
 *       cross join lateral (
 *         select k.id, k.grp from consults k
 *          where k.visit_id = s.visit_id and (s.product_id is null or k.product_id = s.product_id)
 *          order by (k.created_at <= s.created_at) desc, abs(extract(epoch from s.created_at - k.created_at)) limit 1
 *       ) c
 *   ),
 *   -- O histórico (simulation_updates) guarda cada nova simulação e cada etapa
 *   history as (
 *     select l.consult_id, l.grp, h.id, h.created_at, h.stage_id, h.status_id,
 *            -- saiu para o parceiro: qualquer status depois de Pendente envio, ou já em Proposta, Formalização ou Paga.
 *            -- Cancelada (7) e Falha (8) valem em qualquer etapa: só contam do Lead (6) em diante
 *            coalesce(h.status_id in (1, 2, 3, 4, 5, 6, 11, 12, 13, 14) or h.stage_id in (3, 4, 5)
 *                     or (h.status_id in (7, 8) and h.stage_id = 6), false) as is_sent
 *       from linked l
 *       join public.simulation_updates h on h.simulation_id = l.simulation_id
 *   ),
 *   results as (
 *     select x.consult_id,
 *            -- veículos: cada envio à instituição é uma simulação; os demais: etapa Simulação (2)
 *            count(*) filter (where x.grp = 'vehicles' or x.stage_id = 2) as simulations,
 *            bool_or(x.status_id = 9) as conditions,                               -- Com ofertas
 *            bool_or(x.status_id in (0, 9)) as offered,                            -- Com ofertas ou Pendente envio
 *            bool_or(x.is_sent) as sent,
 *            -- veículos: todo retorno que a consulta já teve (pode ter mais de um)
 *            bool_or(x.status_id in (1, 12)) as any_approved,                      -- Aprovada, Pré-aprovado
 *            bool_or(x.status_id in (2, 13)) as any_denied,                        -- Recusada, Negado
 *            bool_or(x.status_id = 8) as any_error,                                -- Falha
 *            -- imobiliário e equity: só o último status depois do envio, um por consulta: a soma dos retornos é o total enviado
 *            coalesce((array_agg(x.status_id order by x.created_at desc, x.id) filter (where x.is_sent))[1], 11) as last_status
 *       from history x
 *      group by x.consult_id
 *   ),
 *   -- Retorno de cada consulta, pela regra do grupo
 *   answers as (
 *     select c.id as consult_id, r.simulations, r.conditions, r.sent,
 *            r.offered and not r.sent as not_sent,
 *            case c.grp when 'vehicles' then r.any_approved else r.sent and r.last_status in (1, 5, 6, 12, 14) end as approved,  -- com Contrato assinado, Paga e Em formalização
 *            case c.grp when 'vehicles' then r.any_denied else r.sent and r.last_status in (2, 13) end as denied,
 *            case c.grp when 'vehicles' then r.any_error else r.sent and r.last_status = 8 end as error,
 *            r.sent and r.last_status = 4 as with_issues,                          -- Com pendência
 *            r.sent and r.last_status = 7 as cancelled,
 *            r.sent and r.last_status not in (1, 2, 4, 5, 6, 7, 8, 12, 13, 14) as pending_response  -- Enviado, Em análise
 *       from consults c
 *       join results r on r.consult_id = c.id
 *   ),
 *   -- Contagem de cada produto em cada barra e no mês escolhido (bar_start nulo)
 *   counts as (
 *     select c.product_id, c.grp, k.bar_start,
 *            jsonb_build_object(
 *              'consults', count(*),
 *              'simulated', count(*) filter (where r.simulations > 0),
 *              'simulations', coalesce(sum(r.simulations), 0),
 *              'conditions', count(*) filter (where r.conditions),
 *              'not_sent', count(*) filter (where r.not_sent),
 *              'sent', count(*) filter (where r.sent),
 *              'approved', count(*) filter (where r.approved),
 *              'pending_response', count(*) filter (where r.pending_response),
 *              'with_issues', count(*) filter (where r.with_issues),
 *              'denied', count(*) filter (where r.denied),
 *              'error', count(*) filter (where r.error),
 *              'cancelled', count(*) filter (where r.cancelled),
 *              'redirected', count(*) filter (where c.action = 'REDIRECT')) as n
 *       from consults c
 *       join bars b on c.day between b.bar_start and b.bar_end
 *       cross join lateral (
 *         select b.bar_start union all select null where c.day >= v_month and c.day < v_month + interval '1 month'
 *       ) k(bar_start)
 *       left join answers r on r.consult_id = c.id
 *      group by c.product_id, c.grp, k.bar_start
 *   )
 *   select jsonb_build_object(
 *     'month', v_month,
 *     -- meses com visita, do primeiro ao atual (lista Mês de referência)
 *     'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date from public.visits),
 *     'current_month', date_trunc('month', now() at time zone c_tz)::date,
 *     -- visitas, consultas e produtos: total do mês escolhido; as barras: o período
 *     'visits', (select jsonb_build_object('total', count(*), 'users', count(distinct entity_id), 'pages', coalesce(sum(pages), 0),
 *                                          'no_login', count(*) filter (where entity_id is null)) from month_pages),
 *     'consults', (select jsonb_build_object('total', count(*), 'visits', count(distinct visit_id),
 *                                            'users', count(distinct entity_id),
 *                                            'pages', (select coalesce(sum(m.pages), 0) from month_pages m
 *                                                       where exists (select 1 from consults c where c.visit_id = m.visit_id))) from consults
 *                   where day >= v_month and day < v_month + interval '1 month'),
 *     -- visitas do mês por UTM, para os três gráficos embaixo de Visitas: source (com o medium, para abrir a Superbid), medium e campaign
 *     'visit_utms', jsonb_build_object(
 *         'sources', coalesce((select jsonb_agg(jsonb_build_object('source', x.source, 'medium', x.medium, 'visits', x.n) order by x.n desc, x.source, x.medium)
 *                             from (select b.source, b.medium, count(*) as n from visit_base b where b.day >= v_month and b.day < v_month + interval '1 month' group by b.source, b.medium) x), '[]'::jsonb),
 *         'mediums', coalesce((select jsonb_agg(jsonb_build_object('medium', x.medium, 'visits', x.n) order by x.n desc, x.medium)
 *                             from (select b.medium, count(*) as n from visit_base b where b.day >= v_month and b.day < v_month + interval '1 month' group by b.medium) x), '[]'::jsonb),
 *         'campaigns', coalesce((select jsonb_agg(jsonb_build_object('campaign', x.campaign, 'visits', x.n) order by x.n desc, x.campaign)
 *                             from (select b.campaign, count(*) as n from visit_base b where b.day >= v_month and b.day < v_month + interval '1 month' group by b.campaign) x), '[]'::jsonb)),
 *     -- o mesmo, só das visitas que consultaram cada grupo (o número de Consultaram do grupo)
 *     'visit_utms_by', (select coalesce(jsonb_object_agg(g.grp, jsonb_build_object(
 *           'sources', coalesce((select jsonb_agg(jsonb_build_object('source', x.source, 'medium', x.medium, 'visits', x.n) order by x.n desc, x.source, x.medium)
 *                               from (select b.source, b.medium, count(*) as n from visit_base b where b.day >= v_month and b.day < v_month + interval '1 month' and exists (select 1 from consults c where c.visit_id = b.id and c.grp = g.grp) group by b.source, b.medium) x), '[]'::jsonb),
 *           'mediums', coalesce((select jsonb_agg(jsonb_build_object('medium', x.medium, 'visits', x.n) order by x.n desc, x.medium)
 *                               from (select b.medium, count(*) as n from visit_base b where b.day >= v_month and b.day < v_month + interval '1 month' and exists (select 1 from consults c where c.visit_id = b.id and c.grp = g.grp) group by b.medium) x), '[]'::jsonb),
 *           'campaigns', coalesce((select jsonb_agg(jsonb_build_object('campaign', x.campaign, 'visits', x.n) order by x.n desc, x.campaign)
 *                               from (select b.campaign, count(*) as n from visit_base b where b.day >= v_month and b.day < v_month + interval '1 month' and exists (select 1 from consults c where c.visit_id = b.id and c.grp = g.grp) group by b.campaign) x), '[]'::jsonb))), '{}'::jsonb)
 *                         from (select distinct c.grp from consults c where c.day >= v_month and c.day < v_month + interval '1 month') g),
 *     -- o mesmo, por grupo: a mesma visita pode consultar mais de um grupo, então não dá para somar
 *     'consults_by', (select coalesce(jsonb_object_agg(x.grp, x.n), '{}'::jsonb) from (
 *         select c.grp, jsonb_build_object('total', count(*), 'visits', count(distinct c.visit_id),
 *                                          'users', count(distinct c.entity_id),
 *                                          'pages', (select coalesce(sum(m.pages), 0) from month_pages m
 *                                                     where exists (select 1 from consults k where k.visit_id = m.visit_id and k.grp = c.grp))) as n
 *           from consults c
 *          where c.day >= v_month and c.day < v_month + interval '1 month'
 *          group by c.grp) x),
 *     -- todos os produtos dos grupos, com zero quando não houve consulta: a tela decide quais mostra
 *     'products', coalesce((select jsonb_agg(jsonb_build_object('id', g.product_id, 'name', g.name, 'group', g.grp) || coalesce(t.n, c_none) order by g.product_id)
 *                             from product_groups g left join counts t on t.product_id = g.product_id and t.bar_start is null
 *                            where v_products is null or v_products ? '*' or v_products ? g.product_id::text), '[]'::jsonb),
 *     -- cada barra: consultas por grupo e de cartão (gráficos) e a contagem por produto (tabelas)
 *     'bars', (select jsonb_agg(jsonb_build_object('start', b.bar_start, 'end', b.bar_end,
 *         'by', (select coalesce(jsonb_object_agg(x.grp, x.n), '{}'::jsonb) from (
 *                  select t.grp, sum((t.n ->> 'consults')::integer) as n from counts t where t.bar_start = b.bar_start group by t.grp) x),
 *         'card', (select coalesce(sum(d.n), 0) from card_days d where d.day between b.bar_start and b.bar_end),
 *         'products', (select coalesce(jsonb_agg(jsonb_build_object('id', t.product_id) || t.n order by t.product_id), '[]'::jsonb)
 *                        from counts t where t.bar_start = b.bar_start)
 *       ) order by b.bar_start) from bars b)
 *   ) into v_result;
 *   return v_result;
 * end;
 * $function$;
 * COMMENT ON FUNCTION "public"."get_backoffice_report_funnel"(p_month date, p_period text, p_origin text) IS 'Backoffice: Relatório Funil (/backoffice/reports) — visitas, consultas (Cartão de Crédito incluído em Consultaram), os passos de cada grupo de produto e o retorno do parceiro no mês, e por dia, semana ou mês, e as visitas do mês por UTM (source, medium e campaign), no total e das que consultaram cada grupo. Só contagens.';
 * revoke all on function public.get_backoffice_report_funnel(date, text, text) from public, anon;
 * grant execute on function public.get_backoffice_report_funnel(date, text, text) to authenticated;
 *
 * Histórico:
 * - 01/01/2027: Cartão entra em Visitas (botão e Consultaram); os gráficos de UTM de Visitas seguem os botões (`visit_utms_by`, visitas que
 *   consultaram o grupo); sai o gráfico Origem do acesso dos quadros (e `sources` da RPC).
 * - 01/01/2027: embaixo de Visitas, as visitas do mês por UTM source (Superbid aberta por medium), medium e campaign (`visit_utms`).
 * - 01/01/2027: gráfico Origem do acesso com a Superbid aberta por utm_medium (`sources.medium` da RPC).
 * - 01/01/2027: botões de produto de cada quadro: os com consulta no mês e os do título do grupo (Carros e Caminhões;
 *   Imobiliário, Home Equity e Car Equity; em Seguros, Auto e Residencial), estes desabilitados quando não houve consulta.
 *   Máquinas só com consulta.
 * - 01/01/2027: gráfico Origem do acesso no pé dos três quadros, com a mesma altura: a linha que o separa acompanha o quadro
 *   mais alto.
 * - 01/01/2027: em cada quadro de grupo, embaixo do funil, o gráfico "Origem do acesso (UTM source)" das consultas do mês,
 *   no formato do Dashboard, somando os produtos marcados. A RPC devolve `sources` (consultas por produto e UTM da visita).
 * - 31/12/2026: linha Total nos gráficos Consultas e Consultas Cartão (v218).
 * - 27/12/2026: retorno do parceiro nos quadros, nas tabelas e no Excel (v138): negadas e erros em Carros e Caminhões;
 *   consulta de condições, enviadas e as cinco respostas em Imobiliário e Equity.
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 * - 25/12/2026: criação (v97): visitas, um funil por grupo de produto, consultas por período e uma tabela por grupo;
 *   em Consultaram, o número passa a dizer "visitas · % do total" (v98); gráfico Consultas Cartão (v99).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Building2, Car, House, Tractor, Truck, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { supabase } from "@/integrations/supabase/client";
import {
  ChartPanel, Choice, MonthSelect, PERIODS, ReportFrame, dayMonth, monthLabel, number, type ChartBar, type ChartSeries, type Period,
} from "./report-ui";

/** Grupo de produtos do relatório. */
type GroupKey = "vehicles" | "realestate" | "insurance";
/** Botões de Visitas: os grupos e o Cartão de Crédito (`card`), que não tem quadro. */
type VisitKey = GroupKey | "card";
/** Visitas do mês por UTM, como a RPC devolve em `visit_utms`. */
type VisitUtms = {
  sources: { source: string; medium: string | null; visits: number }[];
  mediums: { medium: string | null; visits: number }[];
  campaigns: { campaign: string | null; visits: number }[];
};
/** Sem visita no mês (ou grupo sem consulta): os três gráficos vazios. */
const NO_UTMS: VisitUtms = { sources: [], mediums: [], campaigns: [] };
/** Passo do funil depois da consulta ou retorno do parceiro. Os nomes são os da RPC. */
type StepKey = "simulated" | "conditions" | "not_sent" | "sent" | "approved" | "pending_response" | "with_issues" | "denied" | "error" | "redirected";
/** Contagens de um produto: as consultas, os passos e os números de apoio. */
type Counts = Record<StepKey | "consults" | "simulations" | "cancelled", number>;
/** Produto com o total do mês de referência. */
type Product = Counts & { id: number; name: string; group: GroupKey };
/** De onde a visita veio. */
type Origin = "all" | "superbid" | "direct";
/** Números de "Consultaram": consultas, visitas, usuários e páginas. */
type Consults = { total: number; visits: number; users: number; pages: number };
/** Resposta da RPC get_backoffice_report_funnel. */
type ReportData = {
  month: string; first_month: string; current_month: string;
  visits: { total: number; users: number; no_login: number; pages: number };
  consults: Consults;
  consults_by: Partial<Record<VisitKey, Consults>>;
  products: Product[];
  /** Visitas do mês por UTM: source (com o medium), medium e campaign. */
  visit_utms?: VisitUtms;
  /** O mesmo, só das visitas que consultaram cada grupo (sem consulta no mês, o grupo não vem). */
  visit_utms_by?: Partial<Record<VisitKey, VisitUtms>>;
  bars: { start: string; end: string; by: Partial<Record<GroupKey, number>>; card: number; products: (Counts & { id: number })[] }[];
};

/** Passo ou coluna: a contagem e o nome mostrado. */
type StepItem<K> = { key: K; label: string };
/**
 * `showAll`: mostra todos os produtos do grupo; sem ele, só os que tiveram consulta.
 * `steps`: passos do quadro. `columns`: colunas da tabela e do Excel. `returns`: retornos do parceiro, abaixo do último
 * passo no quadro e sob o mesmo título na tabela. `extra`: colunas que só o Excel tem.
 */
type Group = {
  key: GroupKey; label: string; color: string; showAll?: boolean;
  /** Produtos do título do grupo: o botão fica sempre, desabilitado quando não houve consulta no mês. */
  pinned?: number[];
  steps: StepItem<StepKey>[]; columns: StepItem<keyof Counts>[];
  returns?: { title: string; steps: StepItem<StepKey>[] }; extra?: StepItem<keyof Counts>[];
};
/** Grupos, com os passos depois da consulta. Os produtos de cada grupo estão na RPC. */
const GROUPS: Group[] = [
  {
    key: "vehicles", label: "Carros e Caminhões", color: "hsl(var(--chart-1))", pinned: [2, 5],
    steps: [{ key: "simulated", label: "Simularam" }],
    columns: [{ key: "simulated", label: "Simularam" }, { key: "simulations", label: "Simulações" }],
    returns: { title: "Retorno do parceiro", steps: [{ key: "approved", label: "Pré-aprovadas" }, { key: "denied", label: "Negadas" }, { key: "error", label: "Erros" }] },
  },
  {
    key: "realestate", label: "Imobiliário e Equity", color: "hsl(var(--chart-3))", pinned: [1, 6, 7],
    steps: [{ key: "conditions", label: "Consulta de condições" }, { key: "sent", label: "Enviaram" }],
    columns: [{ key: "conditions", label: "Consulta de condições" }, { key: "not_sent", label: "Não enviou" }, { key: "sent", label: "Enviaram" }],
    returns: {
      title: "Das enviadas",
      steps: [
        { key: "pending_response", label: "Pendente de resposta" }, { key: "approved", label: "Aprovadas" }, { key: "with_issues", label: "Com pendências" },
        { key: "denied", label: "Negadas" }, { key: "error", label: "Erros" },
      ],
    },
    extra: [{ key: "simulations", label: "Simulações" }, { key: "cancelled", label: "Canceladas" }],
  },
  { key: "insurance", label: "Seguros", color: "hsl(var(--chart-4))", showAll: true, steps: [{ key: "redirected", label: "Foram ao parceiro" }], columns: [{ key: "redirected", label: "Foram ao parceiro" }] },
];
/** Opções do filtro Origem. */
const ORIGINS: { key: Origin; label: string }[] = [{ key: "all", label: "Todas" }, { key: "superbid", label: "Superbid" }, { key: "direct", label: "Nossa página" }];
/** Ícone de cada produto (product_types.id) nos botões dos quadros. */
const PRODUCT_ICONS: Record<number, LucideIcon> = { 1: Building2, 2: Car, 3: Tractor, 4: Tractor, 5: Truck, 6: House, 7: Car, 9: Car, 10: House };
/** Car Equity (product_types.id): pode ir direto para a proposta. */
const CAR_EQUITY = 7;
/** Como os botões de Categoria de Publicações, em tamanho menor. Quadro estreito: só o texto, sem o ícone. */
const SMALL_TOGGLE = "h-9 min-w-0 gap-1 rounded-none border-l border-border px-2 text-[11px] font-normal first:border-l-0 @max-[230px]:px-1 @max-[230px]:text-[10px] xl:h-6 data-[state=on]:bg-[image:var(--gradient-accent)] data-[state=on]:text-white data-[state=on]:hover:text-white";
/** Produtos do grupo no gráfico, na ordem em que aparecem. */
const PRODUCT_COLORS = ["hsl(var(--chart-1))", "hsl(var(--chart-3))", "hsl(var(--chart-4))", "hsl(var(--chart-2))", "hsl(var(--chart-5))"];
/** Escolha única em Visitas e no gráfico. */
const GROUP_OPTIONS: { key: GroupKey | "all"; label: string }[] = [{ key: "all", label: "Todos" }, ...GROUPS.map(({ key, label }) => ({ key, label }))];
/** Botões de Visitas: os do gráfico e o Cartão. */
const VISIT_OPTIONS: { key: VisitKey | "all"; label: string }[] = [...GROUP_OPTIONS, { key: "card", label: "Cartão" }];
/** Cor única do gráfico Consultas Cartão. */
const CARD_SERIES = [{ key: "card", label: "Cartão de Crédito", color: "hsl(var(--chart-1))" }];
/** Números de "Consultaram" quando não houve consulta. */
const NO_CONSULTS: Consults = { total: 0, visits: 0, users: 0, pages: 0 };
/** Cor das barras do quadro Visitas. */
const VISIT_COLOR = "hsl(var(--chart-2))";

/** Colunas do grupo na tabela e no Excel: os passos e, depois, os retornos do parceiro. */
const groupColumns = (group: Group): StepItem<keyof Counts>[] => [...group.columns, ...(group.returns?.steps ?? [])];
/** Texto da data na tabela: dia/mês; na semana, o primeiro e o último dia; no mês, mês/ano. */
const dateLabel = (bar: { start: string; end: string }, period: Period) =>
  period === "month" ? monthLabel(bar.start) : period === "week" ? `${dayMonth(bar.start)} a ${dayMonth(bar.end)}` : dayMonth(bar.start);
/** Nome curto do produto nos botões e no gráfico: "Fin. Carros" → "Carros". */
const shortName = (name: string) => name.replace(/^(Fin\.|Seguro)\s+/, "");
/** Soma um número (ex.: "consults") de todos os itens da lista: produtos do quadro ou linhas da tabela. */
const sum = (list: Counts[], key: keyof Counts) => list.reduce((total, p) => total + p[key], 0);
/** Número com vírgula e quantidade fixa de casas decimais (ex.: 2 → "2,0"). */
const decimal = (n: number, digits = 1) => n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Média de `a` por `b`, já em texto (ex.: páginas por visita). Sem base (`b` = 0), mostra "—" em vez de dividir por zero. */
const ratio = (a: number, b: number, digits = 1) => (b > 0 ? decimal(a / b, digits) : "—");
/** Quanto `a` representa de `b`, já em texto (ex.: "37,5%"). Sem base (`b` = 0), mostra "—". */
const percent = (a: number, b: number) => (b > 0 ? `${decimal((a / b) * 100)}%` : "—");

/**
 * Busca o relatório na RPC get_backoffice_report_funnel (SQL no cabeçalho), que devolve só contagens.
 * `month` nulo = mês atual, decidido pelo banco. Os três filtros são aplicados no banco, não na tela.
 * Em erro, lança uma mensagem genérica, que a tela mostra em toast; o detalhe do banco não aparece para o usuário.
 */
async function fetchReport(month: string | null, period: Period, origin: Origin): Promise<ReportData> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("get_backoffice_report_funnel", { p_month: month, p_period: period, p_origin: origin });
  if (error || !data) throw new Error("Não foi possível carregar o relatório.");
  return data as ReportData;
}

/** Passo do funil: nome, número, percentual, barra e as informações de apoio. `aligned`: em colunas iguais, para comparar um passo com o outro. `small`: retorno do parceiro, menor que os passos. */
function Step({ label, value, base, color, note, info = [], aligned, small }: {
  label: string; value: number; base: number; color: string; note?: string; info?: [string, string][]; aligned?: boolean; small?: boolean;
}) {
  return (
    <div className={small ? "mt-2" : "mt-4"}>
      <div className="flex items-baseline justify-between gap-3 text-sm text-foreground">
        <span>{label}</span>
        <span className="tabular-nums"><b className={`${small ? "text-base" : "text-lg"} font-semibold`}>{number(value)}</b>{note && <span className="ml-1.5 text-xs text-muted-foreground">{note}</span>}</span>
      </div>
      <div className={`mt-1 rounded-r-[4px] bg-muted ${small ? "h-3" : "h-5"}`}><div className="h-full rounded-r-[4px]" style={{ width: base > 0 ? `${(value / base) * 100}%` : 0, background: color }} /></div>
      {info.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
          {info.map(([name, text]) => <span key={name} className={aligned ? "sm:w-[9.5rem]" : undefined}>{name}: <b className="font-semibold text-foreground">{text}</b></span>)}
        </p>
      )}
    </div>
  );
}

/**
 * Linha "Total · parte · parte" de um gráfico, no mesmo formato de Notificações e Falhas. Soma todas as barras do período.
 * Com uma parte só, mostra apenas o Total, que seria igual a ela.
 */
function ChartTotals({ bars, series }: { bars: ChartBar[]; series: ChartSeries[] }) {
  const parts = series.map((s) => ({ ...s, total: bars.reduce((total, b) => total + (b.by[s.key] ?? 0), 0) }));
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      Total: <b className="font-semibold text-foreground">{number(parts.reduce((total, p) => total + p.total, 0))}</b>
      {parts.length > 1 && parts.map((p) => <span key={p.key}> · {p.label}: <b className="font-semibold text-foreground">{number(p.total)}</b></span>)}
    </p>
  );
}

/** Produtos marcados num quadro ou tabela. Produto que só aparece em outro período entra marcado; se só sobrar desmarcado, valem todos. */
function useProducts(all: Product[]) {
  const [hidden, setHidden] = useState<number[]>([]);
  const visible = all.filter((p) => !hidden.includes(p.id));
  /** Guarda os desmarcados a partir dos que ficaram marcados; não mexe em produto de outro período. */
  const select = (ids: number[]) => setHidden([...hidden.filter((id) => !all.some((p) => p.id === id)), ...all.map((p) => p.id).filter((id) => !ids.includes(id))]);
  return { products: visible.length > 0 ? visible : all, select };
}

/** Opção dos botões pequenos: valor, texto e ícone. */
type SmallOption<T> = { key: T; label: string; icon?: LucideIcon; disabled?: boolean };
/** Moldura dos botões pequenos. */
const SMALL_GROUP = "flex w-fit max-w-full gap-0 border border-border bg-card";
/**
 * Monta os botões pequenos de SmallChoice e SmallToggle. Em quadro estreito (até 290px), some o ícone e fica o texto,
 * cortado se não couber; o nome inteiro aparece ao passar o mouse.
 */
const smallItems = <T extends string | number>(list: SmallOption<T>[]) => list.map((o) => (
  <ToggleGroupItem key={o.key} value={String(o.key)} title={o.label} disabled={o.disabled} className={`${SMALL_TOGGLE} disabled:opacity-40`}>
    {o.icon && <o.icon className="h-3 w-3 shrink-0 @max-[290px]:hidden" strokeWidth={1.5} />}
    <span className="truncate">{o.label}</span>
  </ToggleGroupItem>
));

/** Botões pequenos de escolha única. */
function SmallChoice<T extends string>({ label, list, value, onChange }: {
  label: string; list: SmallOption<T>[]; value: T; onChange: (key: T) => void;
}) {
  return (
    <div className="mt-2 @container">
      <ToggleGroup type="single" value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label} className={SMALL_GROUP}>
        {smallItems(list)}
      </ToggleGroup>
    </div>
  );
}

/** Botões pequenos: clique marca ou desmarca; o último marcado não desmarca. Com uma opção só, não aparecem. */
function SmallToggle<T extends string | number>({ label, list, value, onChange }: {
  label: string; list: SmallOption<T>[]; value: T[]; onChange: (keys: T[]) => void;
}) {
  if (list.length < 2) return null;
  return (
    <div className="mt-2 @container">
      <ToggleGroup
        type="multiple" value={value.map(String)} onValueChange={(v) => v.length > 0 && onChange(list.map((o) => o.key).filter((key) => v.includes(String(key))))}
        aria-label={label} className={SMALL_GROUP}
      >
        {smallItems(list)}
      </ToggleGroup>
    </div>
  );
}

/**
 * Botões para marcar os produtos de um grupo, com nome curto e ícone. `selected` são os marcados; `onChange` recebe os
 * ids que ficaram marcados. Com um produto só, os botões não aparecem (regra do SmallToggle).
 */
function ProductToggle({ label, products, selected, onChange, disabled = [] }: {
  label: string; products: Product[]; selected: Product[]; onChange: (ids: number[]) => void; disabled?: number[];
}) {
  const list = products.map((p) => ({ key: p.id, label: shortName(p.name), icon: PRODUCT_ICONS[p.id], disabled: disabled.includes(p.id) }));
  return <SmallToggle label={`Produtos de ${label}`} list={list} value={selected.map((p) => p.id)} onChange={onChange} />;
}

/** Cores das barras do gráfico de origem, as mesmas do Dashboard (tokens do tema). */
const SOURCE_COLORS = ["hsl(var(--chart-1))", "hsl(var(--chart-2))", "hsl(var(--chart-3))"];
/** Altura do gráfico de origem: a mesma nos três quadros, pela maior quantidade de barras entre eles. */
const sourceHeight = (bars: number) => Math.max(120, bars * 44);

/** Visitas por UTM source e utm_medium (`visit_utms.sources` da RPC). */
type SourceRow = { source: string; medium?: string | null; consults: number };
/** Barra do gráfico de origem: a UTM source ou, embaixo da Superbid, um utm_medium dela (`sub`). */
type SourceBar = { name: string; consults: number; sub: boolean };

/**
 * Barras do gráfico de origem: uma por UTM source, da maior para a menor. A Superbid se abre logo abaixo, uma barra por
 * utm_medium (sem medium: "sem utm_medium"), recuada com "↳".
 */
export function sourceBarsOf(rows: SourceRow[]): SourceBar[] {
  const totals = new Map<string, number>();
  const mediums = new Map<string, Map<string, number>>();
  for (const r of rows) {
    totals.set(r.source, (totals.get(r.source) ?? 0) + r.consults);
    if (/superbid/i.test(r.source)) {
      const m = mediums.get(r.source) ?? new Map<string, number>();
      const medium = r.medium || "sem utm_medium";
      m.set(medium, (m.get(medium) ?? 0) + r.consults);
      mediums.set(r.source, m);
    }
  }
  const byCount = <T extends [string, number]>(a: T, b: T) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR");
  return [...totals].sort(byCount).flatMap(([name, consults]) => [
    { name, consults, sub: false },
    ...[...(mediums.get(name) ?? [])].sort(byCount).map(([medium, n]) => ({ name: `↳ ${medium}`, consults: n, sub: true })),
  ]);
}

/** Campanhas no gráfico de visitas: as 10 maiores; o resto soma em "Outras". */
const MAX_CAMPAIGNS = 10;

/** Barras de visitas por utm_medium ou utm_campaign, da maior para a menor; vazio vira "sem utm_…". */
export function utmBarsOf(rows: { value: string | null; visits: number }[], empty: string, max = Infinity): SourceBar[] {
  const bars = rows
    .map((r) => ({ name: r.value || empty, consults: r.visits, sub: false }))
    .sort((a, b) => b.consults - a.consults || a.name.localeCompare(b.name, "pt-BR"));
  if (bars.length <= max) return bars;
  const rest = bars.slice(max - 1).reduce((sum, b) => sum + b.consults, 0);
  return [...bars.slice(0, max - 1), { name: "Outras", consults: rest, sub: false }];
}

/**
 * Gráfico de barras deitadas do Funil, no formato do Dashboard: da maior para a menor, com o número na ponta. As barras
 * `sub` (aberturas da Superbid) ficam no tom mais claro.
 */
function UtmBars({ title, caption, unit, data, bars, className }: {
  title: string; caption: string; unit: "Consultas" | "Visitas"; data: SourceBar[]; bars: number; className?: string;
}) {
  let top = -1;
  // nome do número no balão ao passar o mouse
  const config = { consults: { label: unit } } satisfies ChartConfig;
  return (
    <div className={className}>
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-card-foreground">{title}</h3>
      <p className="mt-1 text-xs font-medium text-muted-foreground">{caption}</p>
      {data.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground" style={{ height: sourceHeight(bars) }}>{unit === "Consultas" ? "Nenhuma consulta no mês." : "Nenhuma visita no mês."}</p> : (
        <ChartContainer config={config} className="mt-3 w-full" style={{ height: sourceHeight(bars) }}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={120} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontWeight: 500 }} />
            <ChartTooltip cursor={{ fill: "hsl(var(--muted))", opacity: 0.8 }} content={<ChartTooltipContent className="rounded-none shadow-md border-border" />} />
            <Bar dataKey="consults" radius={[0, 4, 4, 0]} maxBarSize={28} isAnimationActive={false}>
              {data.map((d) => {
                if (!d.sub) top += 1;
                return <Cell key={d.name} fill={d.sub ? SOURCE_COLORS[2] : SOURCE_COLORS[top % SOURCE_COLORS.length]} />;
              })}
              <LabelList dataKey="consults" position="right" fill="hsl(var(--foreground))" fontSize={11} fontWeight={700} />
            </Bar>
          </BarChart>
        </ChartContainer>
      )}
    </div>
  );
}

/**
 * Embaixo de Visitas: as visitas do mês por UTM source (com a Superbid aberta por utm_medium), utm_medium e utm_campaign
 * (10 maiores e "Outras"). Contam visitas, como Visitaram: não seguem os botões de grupo.
 */
function VisitUtmCharts({ utms, month }: { utms: VisitUtms; month: string }) {
  const sources = sourceBarsOf(utms.sources.map((r) => ({ source: r.source, medium: r.medium, consults: r.visits })));
  const mediums = utmBarsOf(utms.mediums.map((r) => ({ value: r.medium, visits: r.visits })), "sem utm_medium");
  const campaigns = utmBarsOf(utms.campaigns.map((r) => ({ value: r.campaign, visits: r.visits })), "sem utm_campaign", MAX_CAMPAIGNS);
  const bars = Math.max(1, sources.length, mediums.length, campaigns.length);
  const caption = `Visitas · ${month}`;
  return (
    <div className="mt-5 grid gap-6 border-t border-border pt-4 lg:grid-cols-3">
      <UtmBars title="Origem (UTM source)" caption={caption} unit="Visitas" data={sources} bars={bars} />
      <UtmBars title="Meio (UTM medium)" caption={caption} unit="Visitas" data={mediums} bars={bars} />
      <UtmBars title="Campanha (UTM campaign)" caption={caption} unit="Visitas" data={campaigns} bars={bars} />
    </div>
  );
}

/**
 * Quadro com o funil de um grupo no mês de referência: Consultas, os passos do grupo e, recuados, os retornos do parceiro.
 * Soma só os produtos marcados no próprio quadro. A barra e o percentual de todo passo são sobre as consultas, e não
 * sobre o passo anterior. Produto sem consulta no mês fica com o botão desabilitado, menos nos grupos com `showAll` (Seguros), e não entra na soma.
 * O filtro Período não muda este quadro: ele é sempre do mês.
 */
function GroupPanel({ group, products: list, month }: {
  group: Group; products: Product[]; month: string;
}) {
  // Botões: os produtos com consulta no mês e os do título do grupo (`pinned`; em Seguros, `showAll`, todos), estes
  // desabilitados quando não houve consulta
  const all = list.filter((p) => p.consults > 0);
  const buttons = group.showAll ? list : list.filter((p) => p.consults > 0 || group.pinned?.includes(p.id));
  const noConsults = buttons.filter((p) => !all.includes(p)).map((p) => p.id);
  const { products, select } = useProducts(all);
  const consults = sum(products, "consults");
  const simulated = sum(products, "simulated");
  const simulations = sum(products, "simulations");
  const cancelled = sum(products, "cancelled");
  const info: Partial<Record<StepKey, [string, string][]>> = {
    simulated: [["Simulações", number(simulations)], ["Simulações por consulta", ratio(simulations, simulated)]],
    conditions: [["Simulações", number(simulations)], ["Consultou e não enviou", number(sum(products, "not_sent"))]],
    sent: cancelled > 0 ? [["Canceladas", number(cancelled)]] : [],
  };
  return (
    <section className="flex min-w-0 flex-col border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{group.label} · {month}</h2>
      <ProductToggle label={group.label} products={buttons} selected={products} onChange={select} disabled={noConsults} />
      {consults === 0 ? <p className="py-12 text-center text-sm text-muted-foreground">Nenhuma consulta no mês.</p> : (
        <>
          <Step label="Consultas" value={consults} base={consults} color={group.color} />
          {group.steps.map((s) => {
            const value = sum(products, s.key);
            return <Step key={s.key} label={s.label} value={value} base={consults} color={group.color} note={percent(value, consults)} info={info[s.key]} />;
          })}
          {group.returns && (
            <div className="ml-2.5 mt-3 border-l-2 border-border pl-3">
              <p className="text-xs text-muted-foreground">{group.returns.title}</p>
              {group.returns.steps.map((s) => {
                const value = sum(products, s.key);
                return <Step key={s.key} small label={s.label} value={value} base={consults} color={group.color} note={percent(value, consults)} />;
              })}
            </div>
          )}
          {group.key === "vehicles" && <p className="mt-2 text-xs text-muted-foreground">A mesma consulta pode ter mais de um retorno.</p>}
          {products.some((p) => p.id === CAR_EQUITY) && <p className="mt-2 text-xs text-muted-foreground">Car Equity pode ir da consulta direto para a proposta, sem simular.</p>}
          <div className="mb-5" />
        </>
      )}
    </section>
  );
}

/**
 * Tabela do grupo: uma linha por data com consulta e o Total, somando os produtos marcados. Os retornos do parceiro ficam
 * juntos à direita, em fundo cinza e sob um título comum.
 */
function GroupTable({ group, products: all, bars, period, range }: {
  group: Group; products: Product[]; bars: ReportData["bars"]; period: Period; range: string;
}) {
  const { products, select } = useProducts(all);
  const columns = groupColumns(group);
  const firstReturn = group.returns ? group.columns.length : columns.length;
  /** Fundo e divisória das colunas de retorno; as outras ficam sem estilo próprio. */
  const returnStyle = (index: number) => (index < firstReturn ? "" : `bg-muted pr-2 ${index === firstReturn ? "border-l-2 border-l-border" : ""}`);
  const rows = bars
    .map((b) => ({ key: b.start, label: dateLabel(b, period), items: b.products.filter((p) => products.some((s) => s.id === p.id)) }))
    .filter((row) => row.items.length > 0);
  const periodLabel = PERIODS.find((p) => p.key === period)?.label ?? "";
  /** Células de uma linha (data ou Total): consultas e cada coluna, com o percentual sobre as consultas da linha. */
  const cells = (items: Counts[]) => {
    const consults = sum(items, "consults");
    return (
      <>
        <td className="py-1.5">{number(consults)}</td>
        {columns.map((c, i) => (
          <td key={c.key} className={`py-1.5 pl-4 ${returnStyle(i)}`}>
            {number(sum(items, c.key))}
            {c.key !== "simulations" && <span className="ml-1.5 inline-block min-w-11 font-normal text-muted-foreground">{percent(sum(items, c.key), consults)}</span>}
          </td>
        ))}
      </>
    );
  };
  return (
    <section className="min-w-0 border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{group.label} por {periodLabel.toLowerCase()} · {range}</h2>
      <p className="mt-1 text-xs text-muted-foreground">Só as datas com consulta. Percentual sobre as consultas da linha.</p>
      <ProductToggle label={`${group.label}, tabela`} products={all} selected={products} onChange={select} />
      {rows.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma consulta no período.</p> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-xs tabular-nums">
            <thead>
              {group.returns && (
                <tr className="text-muted-foreground">
                  <td colSpan={firstReturn + 2} />
                  <th colSpan={group.returns.steps.length} scope="colgroup" className="border-l-2 border-l-border bg-muted py-1.5 text-center font-medium">{group.returns.title}</th>
                </tr>
              )}
              <tr className="border-b border-border text-right text-muted-foreground">
                <th className="py-2 pr-4 text-left font-medium">{periodLabel}</th>
                <th className="py-2 font-medium">Consultas</th>
                {columns.map((c, i) => <th key={c.key} className={`py-2 pl-4 font-medium ${returnStyle(i)}`}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-border text-right text-foreground">
                  <td className="py-1.5 pr-4 text-left">{row.label}</td>
                  {cells(row.items)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="text-right font-semibold text-foreground">
                <td className="py-1.5 pr-4 text-left">Total</td>
                {cells(rows.flatMap((row) => row.items))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Tela do relatório Funil, aberta pelo cartão de /backoffice/reports; `onBack` volta para os cartões.
 * Mês, Período e Origem buscam de novo no banco. Os botões de grupo e de produto só mudam o que aparece, sem nova busca.
 * Se um filtro muda antes de a resposta chegar, a resposta antiga é descartada.
 * O Excel segue os três filtros, mas não os botões: traz a aba Visitas e uma aba por grupo, com todos os produtos.
 */
export function FunnelReport({ onBack }: { onBack: () => void }) {
  const [month, setMonth] = useState<string | null>(null); // null = mês atual, até a primeira resposta
  const [period, setPeriod] = useState<Period>("day");
  const [origin, setOrigin] = useState<Origin>("all");
  const [visitGroup, setVisitGroup] = useState<VisitKey | "all">("all");
  const [chartGroup, setChartGroup] = useState<GroupKey | "all">("all");
  /** Resposta com os filtros que a geraram: os títulos acompanham os números. */
  const [report, setReport] = useState<{ data: ReportData; period: Period; origin: Origin } | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchReport(month, period, origin)
      .then((data) => { if (active) setReport({ data, period, origin }); })
      .catch((caught: Error) => { if (active) { setReport(null); toast.error(caught.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, period, origin]);

  const data = report?.data;
  const consults = (visitGroup === "all" ? data?.consults : data?.consults_by[visitGroup]) ?? NO_CONSULTS;
  const withConsult = new Set(data?.bars.flatMap((b) => b.products.map((p) => p.id)));
  /** Produtos do grupo com consulta no período; em Seguros, todos. */
  const productsOf = (key: GroupKey) => {
    const showAll = GROUPS.find((g) => g.key === key)?.showAll;
    return data?.products.filter((p) => p.group === key && (showAll || withConsult.has(p.id))) ?? [];
  };
  // Partes da barra: os grupos, em "Todos", ou os produtos do grupo escolhido
  const series = chartGroup === "all" ? GROUPS : productsOf(chartGroup).map((p, i) => ({
    key: String(p.id), label: shortName(p.name), color: PRODUCT_COLORS[i % PRODUCT_COLORS.length],
  }));
  const bars = (data?.bars ?? []).map((b) => {
    const by = Object.fromEntries(series.map((s) => [
      s.key, chartGroup === "all" ? (b.by[s.key as GroupKey] ?? 0) : (b.products.find((p) => String(p.id) === s.key)?.consults ?? 0),
    ]));
    return { start: b.start, end: b.end, by, total: Object.values(by).reduce((a, n) => a + n, 0) };
  });
  const cardBars = (data?.bars ?? []).map((b) => ({ start: b.start, end: b.end, by: { card: b.card }, total: b.card }));
  const chartLabel = chartGroup === "all" ? "" : ` · ${GROUPS.find((g) => g.key === chartGroup)?.label ?? ""}`;
  const refMonth = data ? monthLabel(data.month) : "";
  const range = report?.period === "month" ? `até 24 meses, terminando em ${refMonth}` : report?.period === "week" ? `até 30 semanas, terminando em ${refMonth}` : refMonth;
  const originLabel = report?.origin === "all" ? "" : ` · ${ORIGINS.find((o) => o.key === report?.origin)?.label ?? ""}`;


  /** Monta e baixa o Excel com os dados já carregados: não busca de novo no banco. */
  async function handleExport() {
    if (!report || !data) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      /** Acrescenta uma aba ao arquivo. */
      const add = (name: string, rows: (string | number)[][]) => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
      const originName = ORIGINS.find((o) => o.key === report.origin)?.label ?? "";
      add("Visitas", [
        ["Mês", "Origem", "Passo", "Visitas", "Usuários", "Visitas sem login", "Páginas", "Consultas"],
        [refMonth, originName, "Visitaram", data.visits.total, data.visits.users, data.visits.no_login, data.visits.pages, "—"],
        [refMonth, originName, "Consultaram", data.consults.visits, data.consults.users, "—", data.consults.pages, data.consults.total],
      ]);
      // Uma aba por grupo: uma linha por data e produto com consulta
      for (const g of GROUPS) {
        const columns = [...groupColumns(g), ...(g.extra ?? [])];
        add(g.label, [
          ["Início", "Fim", "Produto", "Consultas", ...columns.map((c) => c.label)],
          ...data.bars.flatMap((b) => productsOf(g.key).flatMap((product) => {
            const n = b.products.find((p) => p.id === product.id);
            if (!n) return [];
            const dates = [b.start, b.end].map((d) => d.split("-").reverse().join("/"));
            return [[...dates, product.name, n.consults, ...columns.map((c) => n[c.key])]];
          })),
        ]);
      }
      XLSX.writeFile(book, `Funil_${report.origin === "all" ? "todas" : report.origin}_${data.month.slice(0, 7)}.xlsx`);
    } catch {
      toast.error("Não foi possível exportar o relatório.");
    } finally {
      setExporting(false);
    }
  }

  const filters = (
    <>
      <MonthSelect value={month} report={data} onChange={setMonth} />
      <Choice label="Período" value={period} list={PERIODS} onChange={setPeriod} />
      <Choice label="Origem" value={origin} list={ORIGINS} onChange={setOrigin} />
    </>
  );

  return (
    <ReportFrame
      title="Funil" description="Da visita ao resultado, por grupo de produto." onBack={onBack}
      onExport={handleExport} exporting={exporting} ready={Boolean(report)} loading={loading} filters={filters}
    >
      {report && data && (
        <div className={`space-y-4 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <section className="min-w-0 border border-border bg-card p-5">
            <h2 className="text-base font-semibold text-foreground">Visitas · {refMonth}{originLabel}</h2>
            <p className="mt-1 text-xs text-muted-foreground">Visitaram é sempre o total do site: na visita ainda não há produto. Com um grupo, Consultaram e os gráficos de UTM são das visitas que consultaram o grupo.</p>
            <SmallChoice label="Produtos de Visitas" list={VISIT_OPTIONS} value={visitGroup} onChange={setVisitGroup} />
            <Step
              aligned label="Visitaram" value={data.visits.total} base={data.visits.total} color={VISIT_COLOR} note="visitas"
              info={[["Usuários", number(data.visits.users)], ["Visitas sem login", number(data.visits.no_login)], ["Páginas por visita", ratio(data.visits.pages, data.visits.total)], ["Consultas por visita", ratio(consults.total, data.visits.total, 2)]]}
            />
            <Step
              aligned label="Consultaram" value={consults.visits} base={data.visits.total} color={VISIT_COLOR} note={data.visits.total > 0 ? `visitas · ${percent(consults.visits, data.visits.total)} do total` : "visitas"}
              info={[["Usuários", number(consults.users)], ["Consultas", number(consults.total)], ["Páginas por visita", ratio(consults.pages, consults.visits)], ["Consultas por visita", ratio(consults.total, consults.visits)]]}
            />
            <VisitUtmCharts utms={(visitGroup === "all" ? data.visit_utms : data.visit_utms_by?.[visitGroup]) ?? NO_UTMS} month={refMonth} />
          </section>
          <div className="grid gap-4 lg:grid-cols-3">
            {GROUPS.map((g) => <GroupPanel key={g.key} group={g} products={data.products.filter((p) => p.group === g.key)} month={refMonth} />)}
          </div>
          <ChartPanel
            title={`Consultas${chartLabel} · ${range}${originLabel}`} hint="Cada consulta conta uma vez, mesmo com várias simulações."
            controls={(
              <>
                <ChartTotals bars={bars} series={series} />
                <SmallChoice label="Produtos do gráfico" list={GROUP_OPTIONS} value={chartGroup} onChange={setChartGroup} />
              </>
            )}
            empty="Nenhuma consulta no período." bars={bars} categories={series} period={report.period}
          />
          {GROUPS.map((g) => (
            <GroupTable key={g.key} group={g} products={productsOf(g.key)} bars={data.bars} period={report.period} range={range} />
          ))}
          <ChartPanel
            title={`Consultas Cartão · ${range}${originLabel}`} hint="Cada consulta conta uma vez, mesmo com várias simulações."
            controls={<ChartTotals bars={cardBars} series={CARD_SERIES} />}
            empty="Nenhuma consulta no período." bars={cardBars} categories={CARD_SERIES} period={report.period}
          />
        </div>
      )}
    </ReportFrame>
  );
}
