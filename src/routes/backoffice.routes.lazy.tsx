/**
 * ============================================================================
 * @fileoverview Consulta e Gestão de Rotas / Orchestrator (Backoffice)
 * @module Backoffice/OrchestratorConfigs
 * @route /backoffice/routes
 * @path src/routes/backoffice.routes.lazy.tsx
 *
 * @description
 * Este módulo atua como o painel central de governança e inspeção das rotas e
 * configurações do Orchestrator. Ele realiza a listagem e edição de JSONs vitais.
 *
 * NOVO: Inclui um Editor Híbrido (Split-Screen) com Live Preview em tempo real
 * usando os Painéis Compartilhados (Shared Renderers) para consistência visual.
 *
 * [ENTERPRISE ZERO-TRUST - OBFUSCATION V3]:
 * - (LEITURA): A orquestração exigia 4 requisições separadas que travavam o client
 *   e expunham os dicionários. Tudo foi envelopado na RPC `get_backoffice_orchestrator_data`.
 * - (ESCRITA): Inserções e Atualizações (Upserts) são roteadas para a RPC 
 *   `save_backoffice_orchestrator_config`, blindando as regras de parsing.
 *
 * [REGRAS & INTEGRAÇÃO] (aba "Regras & Integração"): todas as chaves de `rules` e
 * `integration_details` usadas pelas rotas são editáveis (campo vazio = sem regra):
 * 1. Credenciais & Canais: cnpjLoja, urlWhatsApp, urlRedirect, email (EMAIL) e
 *    partner_environment (Produção | Staging; ausente = produção).
 * 2. Regras — Parcelamento: installment_options, payment_factors (parceiros), payment_fees (cartão), default_installments,
 *    max_financed_amount, min/max_down_payment_percentage, max_offer_cap_percent,
 *    allow_custom_value.
 * 3. Regras — Valores, prazos e elegibilidade (LimitsRulesBuilder): min/max_property_value,
 *    min_vehicle_value, min_financed_amount, min_loan_amount, min_monthly_income,
 *    max_financing_percentage, max_loan_percentage, loan_percentage_by_type,
 *    min/max/default_term_months, term_step_months, min_loan_term_months, max_age_at_term_end_months,
 *    blocked_property_types, allowed_licensing_states, max_vehicle_age_years, fixed_bank,
 *    subcategory_limits, allow_private_events (aceita lote de evento privado; ausente = sim),
 *    visible_bank_conditions (condições exibidas por banco no financiamento imobiliário; car equity: produtos simulados),
 *    show_offers_step (car equity: etapa de ofertas na jornada; ausente = ligada),
 *    simulation_validity_days (tela Simulações: dias até Expirado; no crédito, some se não foi enviada ao
 *    banco; ausente = não expira).
 * 2a. Parcelamento: payment_fees_valid_from (cartão: vigência da tabela de tarifas, AAAA-MM-DD).
 * 2b. Parcelamento: payment_fees (cartão: tarifa em % por prazo, no lugar do fator). É a tarifa mostrada ao cliente e a
 *    que forma a parcela. Rota do cartão só salva com a tarifa de todos os prazos. Mudou a tarifa, mudar também a tabela da
 *    página da conta (`CARD_FEES` em sbxpay.lazy.tsx).
 * Chave nova em rules/integration_details: incluir aqui e em ProductRules/IntegrationDetails.
 *
 * [EXIBIÇÃO NA HOME] (aba Geral > "Exibição na Home"):
 * - home_key: botão da home (chave do flowsConfig em produtos.index.lazy.tsx).
 * - home_status: visible | coming_soon (Em breve, desabilitado) | hidden.
 * - home_order: ordem do botão. Migração: 20261003120000_orchestrator_configs_home_fields.sql
 * - home_offer_filter: filtro da Superbid para contar os lotes do botão (com a palavra de
 *   offer_query_keyword). Com filtro e total 0, a home mostra o botão desabilitado
 *   com "Aguarde novos lotes". Vazio = não conta. Migração: 20261128100000_home_offer_filter.sql
 * - offer_query_keyword: palavra (keyword) da consulta de lotes na Superbid, usada na contagem
 *   da home e na lista (sbx-offer-query). Sem valor padrão: vazio = sem palavra (todos os
 *   lotes abertos do filtro). Vale a primeira preenchida entre as linhas do botão (PF e PJ).
 *   Migração: 20261128120000_offer_query_keyword.sql
 *
 * ---------------------------------------------------------------------------
 * SQL DA TABELA E DAS RPCs (referência — manter sincronizado com o banco)
 * ---------------------------------------------------------------------------
 *
 * create table public.orchestrator_configs (
 *   id bigint generated always as identity not null,
 *   partner_id bigint,
 *   config_type text not null,
 *   lookup_id bigint not null,
 *   page_url text,
 *   is_active boolean default true,
 *   home_key text,
 *   home_status text not null default 'hidden'::text,
 *   home_order integer,
 *   home_offer_filter text,
 *   offer_query_keyword text,
 *   is_integrated boolean default false,
 *   integration_method text,
 *   entity_type text default 'PF+PJ'::text,
 *   integration_details jsonb default '{}'::jsonb,
 *   rules jsonb default '{"allow_custom_value": true, "installment_options": [12, 24, 36, 48, 60], "default_installments": 48, "max_down_payment_percentage": 80, "min_down_payment_percentage": 20}'::jsonb,
 *   consent_configs jsonb default '[]'::jsonb,
 *   page_configs jsonb default '{"box_bg": "bg-white/80", "box_radius": "rounded-3xl", "primary_color": "#8B5CF6"}'::jsonb,
 *   page_faqs jsonb default '[]'::jsonb,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,  -- e-mail de quem cadastrou no backoffice; vazio = dado inicial
 *   updated_by text,  -- e-mail de quem alterou por último no backoffice
 *   constraint orchestrator_configs_pkey PRIMARY KEY (id),
 *   constraint orchestrator_configs_config_type_check CHECK ((config_type = ANY (ARRAY['EVENT'::text, 'SELLER'::text, 'PRODUCT'::text, 'SUBCATEGORY'::text, 'CATEGORY'::text]))),
 *   constraint orchestrator_configs_entity_type_check CHECK ((entity_type = ANY (ARRAY['PF'::text, 'PJ'::text, 'PF+PJ'::text]))),
 *   constraint orchestrator_configs_home_status_check CHECK ((home_status = ANY (ARRAY['visible'::text, 'coming_soon'::text, 'hidden'::text]))),
 *   constraint orchestrator_configs_integration_method_check CHECK ((integration_method = ANY (ARRAY['API'::text, 'EMAIL'::text, 'FILE'::text, 'MANUAL'::text]))),
 *   constraint orchestrator_configs_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES public.partners(id)
 * );
 *
 * CREATE INDEX idx_orchestrator_configs_lookup_composite ON public.orchestrator_configs USING btree (partner_id, config_type, lookup_id);
 * CREATE TRIGGER trg_updated_at_orchestrator_configs BEFORE UPDATE ON public.orchestrator_configs FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
 *
 * alter table public.orchestrator_configs enable row level security;
 * create policy "Leitura_Staff" on public.orchestrator_configs for select to authenticated
 *   using (public.check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
 *
 * revoke all on table public.orchestrator_configs from public, anon, authenticated, service_role, db_edge_worker;
 * -- ninguém acessa a tabela direto, nem a chave secreta: a tela usa as funções abaixo; as Edge Functions, get_journey_routes,
 * -- get_home_routes, get_offer_search_routes e get_active_route_partners (SQL no cabeçalho de cada arquivo que as chama)
 *
 * CREATE OR REPLACE FUNCTION public.get_backoffice_orchestrator_data()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *   v_result JSONB;
 *   v_actor RECORD;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *       RETURN jsonb_build_object('error', 'forbidden');
 *   END IF;
 *
 *   -- configs: row_to_json devolve todas as colunas (inclui home_key, home_status, home_order)
 *   SELECT jsonb_build_object(
 *     'configs', (SELECT COALESCE(jsonb_agg(row_to_json(oc)), '[]'::jsonb) FROM (SELECT * FROM orchestrator_configs ORDER BY id ASC) oc),
 *     'products', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name)), '[]'::jsonb) FROM product_types pt),
 *     'categories', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', ct.id, 'name', ct.name)), '[]'::jsonb) FROM category_types ct),
 *     'partners', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'logo_url', p.logo_url)), '[]'::jsonb) FROM partners p)
 *   ) INTO v_result;
 *
 *   RETURN v_result;
 * END;
 * $function$;
 *
 * CREATE OR REPLACE FUNCTION "public"."save_backoffice_orchestrator_config"("p_payload" "jsonb") RETURNS "jsonb"
 *     LANGUAGE "plpgsql" SECURITY DEFINER
 *     SET "search_path" TO 'public', 'pg_temp'
 *     AS $$
 * declare
 *   v_actor record;
 *   -- O que o admin marcou para mudar também nas simulações já feitas; sem isto, a mudança vale só para as novas
 *   v_whatsapp boolean := coalesce((p_payload->'update_simulations'->>'whatsapp')::boolean, false);
 *   v_validity boolean := coalesce((p_payload->'update_simulations'->>'validity')::boolean, false);
 *   v_updated integer := 0;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then raise exception 'forbidden'; end if;
 *   if p_payload ? 'id' then
 *     update orchestrator_configs set
 *       lookup_id = (p_payload->>'lookup_id')::bigint,
 *       config_type = p_payload->>'config_type',
 *       entity_type = p_payload->>'entity_type',
 *       page_url = p_payload->>'page_url',
 *       integration_method = p_payload->>'integration_method',
 *       partner_id = (p_payload->>'partner_id')::bigint,
 *       is_active = (p_payload->>'is_active')::boolean,
 *       home_key = nullif(trim(p_payload->>'home_key'), ''),
 *       home_status = coalesce(nullif(p_payload->>'home_status', ''), 'hidden'),
 *       home_order = nullif(p_payload->>'home_order', '')::int,
 *       home_offer_filter = case when p_payload ? 'home_offer_filter' then nullif(trim(p_payload->>'home_offer_filter'), '') else home_offer_filter end,
 *       offer_query_keyword = case when p_payload ? 'offer_query_keyword' then nullif(trim(p_payload->>'offer_query_keyword'), '') else offer_query_keyword end,
 *       is_integrated = (p_payload->>'is_integrated')::boolean,
 *       integration_details = p_payload->'integration_details',
 *       rules = p_payload->'rules',
 *       page_configs = p_payload->'page_configs',
 *       consent_configs = p_payload->'consent_configs',
 *       page_faqs = p_payload->'page_faqs',
 *       updated_at = now(),
 *       updated_by = lower(auth.email())
 *     where id = (p_payload->>'id')::bigint;
 *
 *     if v_whatsapp or v_validity then
 *       with chosen as materialized (
 *         select c.is_visit, c.item_id, c.new_validity, c.change_whatsapp and v_whatsapp as whatsapp, c.change_validity and v_validity as validity,
 *                -- Fica gravado na própria simulação quem mudou, quando, e o valor de antes e de depois
 *                jsonb_build_object('at', now(), 'by', lower(auth.email()), 'orchestrator_config_id', (p_payload->>'id')::bigint)
 *                  || case when c.change_whatsapp and v_whatsapp then jsonb_build_object('whatsapp', jsonb_build_object('from', c.old_whatsapp,
 *                       'to', coalesce(nullif(p_payload->'integration_details'->>'urlWhatsApp', ''), nullif(p_payload->'integration_details'->>'whatsapp_number', '')))) else '{}'::jsonb end
 *                  || case when c.change_validity and v_validity then jsonb_build_object('simulation_validity_days', jsonb_build_object('from', c.old_validity,
 *                       'to', c.new_validity)) else '{}'::jsonb end as log
 *           from public.route_simulations_to_update(p_payload) c
 *          where (c.change_whatsapp and v_whatsapp) or (c.change_validity and v_validity)
 *       ),
 *       simulations_done as (
 *         update public.simulations s
 *            set raw_payload = s.raw_payload
 *              || case when c.whatsapp then jsonb_build_object('integration_details', jsonb_build_object(
 *                   'urlWhatsApp', p_payload->'integration_details'->'urlWhatsApp', 'whatsapp_number', p_payload->'integration_details'->'whatsapp_number')) else '{}'::jsonb end
 *              || case when c.validity then jsonb_build_object('rules', (coalesce(nullif(s.raw_payload->'rules', 'null'::jsonb), '{}'::jsonb) - 'simulation_validity_days')
 *                   || case when c.new_validity is null then '{}'::jsonb else jsonb_build_object('simulation_validity_days', c.new_validity) end) else '{}'::jsonb end
 *              || jsonb_build_object('rule_updates', coalesce(s.raw_payload->'rule_updates', '[]'::jsonb) || c.log)
 *           from chosen c
 *          where not c.is_visit and s.id = c.item_id
 *         returning 1
 *       ),
 *       visits_done as (
 *         update public.visit_updates vu
 *            set raw_payload = vu.raw_payload
 *              || case when c.whatsapp then jsonb_build_object('integration_details', coalesce(nullif(vu.raw_payload->'integration_details', 'null'::jsonb), '{}'::jsonb) || jsonb_build_object(
 *                   'urlWhatsApp', p_payload->'integration_details'->'urlWhatsApp', 'whatsapp_number', p_payload->'integration_details'->'whatsapp_number')) else '{}'::jsonb end
 *              || case when c.validity then jsonb_build_object('rules', (coalesce(nullif(vu.raw_payload->'rules', 'null'::jsonb), '{}'::jsonb) - 'simulation_validity_days')
 *                   || case when c.new_validity is null then '{}'::jsonb else jsonb_build_object('simulation_validity_days', c.new_validity) end) else '{}'::jsonb end
 *              || jsonb_build_object('rule_updates', coalesce(vu.raw_payload->'rule_updates', '[]'::jsonb) || c.log)
 *           from chosen c
 *          where c.is_visit and vu.id = c.item_id
 *         returning 1
 *       )
 *       select (select count(*) from simulations_done) + (select count(*) from visits_done) into v_updated;
 *     end if;
 *   else
 *     insert into orchestrator_configs (
 *       lookup_id, config_type, entity_type, page_url, integration_method, partner_id, is_active,
 *       home_key, home_status, home_order, home_offer_filter, offer_query_keyword, is_integrated,
 *       integration_details, rules, page_configs, consent_configs, page_faqs, created_by, updated_by
 *     ) values (
 *       (p_payload->>'lookup_id')::bigint, p_payload->>'config_type', p_payload->>'entity_type', p_payload->>'page_url',
 *       p_payload->>'integration_method', (p_payload->>'partner_id')::bigint, coalesce((p_payload->>'is_active')::boolean, true),
 *       nullif(trim(p_payload->>'home_key'), ''), coalesce(nullif(p_payload->>'home_status', ''), 'hidden'),
 *       nullif(p_payload->>'home_order', '')::int, nullif(trim(p_payload->>'home_offer_filter'), ''),
 *       nullif(trim(p_payload->>'offer_query_keyword'), ''),
 *       coalesce((p_payload->>'is_integrated')::boolean, true), p_payload->'integration_details', p_payload->'rules',
 *       p_payload->'page_configs', p_payload->'consent_configs', p_payload->'page_faqs',
 *       lower(auth.email()), lower(auth.email())
 *     );
 *   end if;
 *   return jsonb_build_object('updated_simulations', v_updated);
 * end;
 * $$;
 *
 * CREATE OR REPLACE FUNCTION "public"."get_backoffice_route_simulations_impact"("p_payload" "jsonb") RETURNS "jsonb"
 *     LANGUAGE "plpgsql" STABLE SECURITY DEFINER
 *     SET "search_path" TO 'public', 'pg_temp'
 *     AS $$
 * declare v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then raise exception 'forbidden'; end if;
 *   return (
 *     select jsonb_build_object(
 *       'whatsapp', count(*) filter (where c.change_whatsapp),
 *       'validity', count(*) filter (where c.change_validity),
 *       'total', count(*),
 *       'expires_now', count(*) filter (where c.expires_now),
 *       -- O que está gravado nelas hoje; '' = sem contato e 0 = não expira
 *       'whatsapp_from', coalesce(jsonb_agg(distinct coalesce(c.old_whatsapp, '')) filter (where c.change_whatsapp), '[]'::jsonb),
 *       'validity_from', coalesce(jsonb_agg(distinct coalesce(c.old_validity, 0)) filter (where c.change_validity), '[]'::jsonb)
 *     )
 *     from public.route_simulations_to_update(p_payload) c
 *   );
 * end;
 * $$;
 *
 * CREATE OR REPLACE FUNCTION "public"."route_simulations_to_update"("p_payload" "jsonb") RETURNS TABLE("is_visit" boolean, "item_id" "uuid", "change_whatsapp" boolean, "change_validity" boolean, "expires_now" boolean, "old_whatsapp" "text", "old_validity" integer, "new_validity" integer)
 *     LANGUAGE "sql" STABLE SECURITY DEFINER
 *     SET "search_path" TO 'public', 'pg_temp'
 *     AS $_$
 *   with route as (
 *     -- A rota como vai ser salva
 *     select p_payload->>'id' as id,
 *            coalesce(nullif(p_payload->'integration_details'->>'urlWhatsApp', ''),
 *                     nullif(p_payload->'integration_details'->>'whatsapp_number', '')) as whatsapp,
 *            case when p_payload->'rules'->>'simulation_validity_days' ~ '^[0-9]{1,6}$'
 *                 then nullif((p_payload->'rules'->>'simulation_validity_days')::integer, 0) end as validity,
 *            case when p_payload->'rules'->>'payment_fees_valid_from' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
 *                 then (p_payload->'rules'->>'payment_fees_valid_from')::date::timestamp at time zone 'America/Sao_Paulo' end as fees_from
 *   ),
 *   stored as (
 *     -- Cartão (8) não usa validade, nem o crédito (6, 7) já enviado ao banco: a
 *     -- validade só vale sem status, 0 pendente envio, 8 falha, 9 com ofertas e 10 sem ofertas (a mesma regra de get_customer_simulations)
 *     select false as is_visit, s.id, s.created_at, s.raw_payload,
 *            s.product_id is distinct from 8
 *              and not (coalesce(s.product_id, 0) in (6, 7) and coalesce(s.status_id, 0) not in (0, 8, 9, 10)) as uses_validity,
 *            s.product_id is not distinct from 8 as is_card
 *       from public.simulations s, route r
 *      where s.raw_payload->>'orchestrator_config_id' = r.id
 *        -- Todos os lotes encerrados: não muda mais
 *        and (not exists (select 1 from public.simulation_offers so where so.simulation_id = s.id)
 *             or exists (select 1 from public.simulation_offers so where so.simulation_id = s.id and so.offer_available is distinct from false))
 *     union all
 *     -- Consultas de seguro (9, 10), com ou sem ida ao site do parceiro: a regra fica gravada na visita
 *     select true, vu.id, vu.created_at, vu.raw_payload, true, false
 *       from public.visit_updates vu, route r
 *      where (vu.action_description = 'REDIRECT_PARTNER_PAGE'
 *             or (vu.product_id in (9, 10) and vu.action in ('CONSULT', 'REDIRECT', 'CONTACT')))
 *        and vu.raw_payload->>'orchestrator_config_id' = r.id
 *   ),
 *   valued as (
 *     select st.*,
 *            coalesce(nullif(st.raw_payload->'integration_details'->>'urlWhatsApp', ''),
 *                     nullif(st.raw_payload->'integration_details'->>'whatsapp_number', '')) as whatsapp,
 *            case when st.raw_payload->'rules'->>'simulation_validity_days' ~ '^[0-9]{1,6}$'
 *                 then nullif((st.raw_payload->'rules'->>'simulation_validity_days')::integer, 0) end as validity
 *       from stored st
 *   ),
 *   -- Só as não expiradas: pela validade gravada nelas; no cartão, pela vigência das tarifas
 *   compared as (
 *     select v.is_visit, v.id, v.created_at, v.whatsapp, v.validity, r.validity as next_validity,
 *            v.whatsapp is distinct from r.whatsapp as change_whatsapp,
 *            v.uses_validity and v.validity is distinct from r.validity as change_validity
 *       from valued v, route r
 *      where not (v.uses_validity and v.validity is not null and v.created_at < now() - v.validity * interval '24 hours')
 *        and not (v.is_card and r.fees_from is not null and v.created_at < r.fees_from)
 *   )
 *   select c.is_visit, c.id, c.change_whatsapp, c.change_validity,
 *          c.change_validity and c.next_validity is not null and c.created_at < now() - c.next_validity * interval '24 hours',
 *          c.whatsapp, c.validity, c.next_validity
 *     from compared c
 *    where c.change_whatsapp or c.change_validity;
 * $_$;
 *
 * Permissão das RPCs: EXECUTE só para authenticated (sem public, anon e service_role); route_simulations_to_update é interna e ninguém executa direto.
 *
 * Histórico:
 * - 31/12/2026: SQL do cabeçalho: a tabela fica sem acesso também para a chave secreta (v226). Nada muda na tela.
 * - 30/12/2026: a impressão não copia mais os scripts da página (v208).
 * - 28/12/2026: Car Equity: Etapa de ofertas ligada por padrão e textos de ajuda dela e das Condições exibidas (v167).
 * - 28/12/2026: seguro: a mudança do WhatsApp e da validade vale também para as consultas já feitas; texto de ajuda da Validade.
 * - 28/12/2026: ao salvar, se o WhatsApp ou a validade mudou, pergunta se as simulações não expiradas também mudam
 *   (UpdateSimulationsPanel); a gravação da rota e das simulações é uma só.
 * - 28/12/2026: textos de ajuda dizem o que vale para as simulações já feitas e o que vale só para as novas.
 * - 27/12/2026: texto de ajuda da Validade da simulação: no crédito, a expirada e não enviada deixa de aparecer.
 * - 27/12/2026: cartão: "Tarifas por prazo" e "Vigência das tarifas" no lugar dos fatores (obrigatório para salvar);
 *   fator e o seu construtor só nas rotas de parceiro. Comentário nas funções e tipos que não tinham.
 * - 27/12/2026: texto de ajuda da Parcela Padrão, que passa a valer no cartão; comentário nas funções que não tinham.
 * - 26/12/2026: campos Validade da simulação (dias) e Vigência dos fatores (cartão), da tela Simulações do cliente.
 * - 25/12/2026: comentários nas funções que não tinham e volta dos comentários antigos que tinham saído (v107). Nada muda na tela.
 * - 25/12/2026: orchestrator_configs com home_offer_filter e offer_query_keyword depois de home_order e com created_by e
 *   updated_by no fim; save_backoffice_orchestrator_config grava os dois (v103).
 * ============================================================================
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useRef } from "react";
import {
  Loader2, RefreshCw, Search, Layers, FileText, HelpCircle, X,
  Code2, SlidersHorizontal, Filter, ChevronDown, Plus, Edit, Save, LayoutTemplate,
  Settings2, Copy, Printer,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { UpdateSimulationsPanel } from "@/features/routes/UpdateSimulationsPanel";
import { cardFeesError, isCardRoute } from "@/lib/card-fees";
import { printHead } from "@/lib/print-head";
import {
  changedInRoute, optionsToAsk, routeValidity, routeWhatsapp, savedMessage, type RouteImpact, type SimulationsToUpdate,
} from "@/lib/route-simulations";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { supabase } from "@/integrations/supabase/client";
import { ICON_MAP } from "@/features/financial-hub/components/shared/icons-map";

// ✨ [REUSO ARQUITETURAL]: Importação dos Painéis Compartilhados em vez de recriar no arquivo
import { PanelProduct } from "@/features/financial-hub/components/shared/renderes/PanelProduct";
import { PanelConsents } from "@/features/financial-hub/components/shared/renderes/PanelConsents";
import { PanelFAQ } from "@/features/financial-hub/components/shared/renderes/PanelFAQ";
import { PanelFooter } from "@/features/financial-hub/components/shared/renderes/PanelFooter";
import type { ConsentConfig, FaqItem, IntegrationDetails, PageConfigs, ProductRules } from "@/features/financial-hub/components/shared/types";
import type { Json } from "@/integrations/supabase/types";

export const Route = createLazyFileRoute("/backoffice/routes")({
  component: OrchestratorConfigsBackofficePage,
});

/** Botões da home (chaves do flowsConfig em src/routes/produtos.index.lazy.tsx). */
const HOME_KEY_OPTIONS = [
  { value: "cartao", label: "Cartão" },
  { value: "carros", label: "Carros" },
  { value: "caminhoes", label: "Caminhões" },
  { value: "imoveis", label: "Imóveis" },
  { value: "floorPlan", label: "Floor Plan (Vendedor)" },
  { value: "equityCarro", label: "Crédito com carro (Car Equity)" },
  { value: "equityImovel", label: "Crédito com imóvel (Home Equity)" },
  { value: "seguroResidencial", label: "Seguro Residencial" },
  { value: "seguroAuto", label: "Seguro Auto" },
];

const HOME_STATUS_OPTIONS = [
  { value: "visible", label: "Visível" },
  { value: "coming_soon", label: "Em breve" },
  { value: "hidden", label: "Oculto" },
];

/** Linha de `orchestrator_configs`, como a RPC devolve e como é enviada para salvar. */
type OrchestratorRow = {
  id?: string | number;
  lookup_id: string;
  config_type: string;
  entity_type: string;
  page_url: string;
  integration_method: string;
  partner_id?: string | number | null;
  is_active?: boolean;
  home_key?: string | null;
  home_status?: string;
  home_order?: number | null;
  home_offer_filter?: string | null;
  offer_query_keyword?: string | null;
  is_integrated?: boolean;
  page_configs?: PageConfigs | null;
  integration_details?: IntegrationDetails | null;
  rules?: ProductRules | null;
  consent_configs?: ConsentConfig[] | null;
  page_faqs?: FaqItem[] | null;
  created_at?: string;
};

// Rascunhos do editor: o JSON é digitado/montado aos poucos, então tudo é opcional.
type DraftLink = { text?: string; type?: string; url?: string; tooltip_text?: string; terms_url?: string };
/** Termo de consentimento em edição (`consent_configs`). */
type DraftConsent = { id?: string; template_text?: string; links?: DraftLink[]; position?: number; is_required?: boolean; terms_type?: string };
/** Pedaço de texto do painel da oferta (título ou descrição), com o seu tipo. */
type DraftTextPart = { text?: string; type?: string };
/** Benefício do painel da oferta: ícone, título e descrição. */
type DraftBenefit = { icon?: string; title?: string; description?: string };
/** Rodapé: texto e o link de cada palavra entre chaves. */
type DraftFooter = { template_text?: string; links?: DraftLink[] };
/** Textos da página em edição (`page_configs`): painel da oferta e rodapé. */
type DraftPageConfigs = {
  offer_panel?: {
    partner?: { name?: string; label?: string };
    headline?: { parts?: DraftTextPart[] };
    description?: { parts?: DraftTextPart[] };
    benefits?: DraftBenefit[];
  };
  footer?: DraftFooter;
};
/** Pergunta frequente em edição (`page_faqs`). */
type DraftFaq = { question?: string; answer?: string; bullets?: string[]; position?: number };
/** Conteúdo já lido de cada JSON do editor: alimenta os campos, o Live Preview e o que é salvo. */
type RoutePreview = {
  page_configs: DraftPageConfigs | null;
  consent_configs: DraftConsent[] | null;
  page_faqs: DraftFaq[] | null;
  rules: ProductRules | null;
  integration_details: IntegrationDetails | null;
};

// =========================================================================
// [SUB-COMPONENTES DE CONSTRUTORES/BUILDERS]
// =========================================================================

/** Edita os fatores por prazo (`rules.payment_factors`): uma linha por prazo, em meses, com o seu fator. Só rotas de parceiro: o cartão usa a tarifa. */
function PaymentFactorsBuilder({ factors = {}, onChange }: { factors: Record<string, number>; onChange: (f: Record<string, number>) => void; }) {
  const [entries, setEntries] = useState<Array<{ term: string; factor: number | string }>>(() => Object.entries(factors || {}).map(([term, factor]) => ({ term, factor })));

  useEffect(() => {
    const currentEntriesObj = Object.entries(factors || {});
    if (currentEntriesObj.length !== entries.length) {
      setEntries(currentEntriesObj.map(([term, factor]) => ({ term, factor })));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- sincroniza só quando os fatores recebidos mudam
  }, [factors]);

  /** Guarda as linhas e devolve os fatores em `onChange`. Linha sem prazo não entra; fator vazio vira 0. */
  const triggerChange = (newEntries: Array<{ term: string; factor: number | string }>) => {
    setEntries(newEntries);
    const newObj: Record<string, number> = {};
    newEntries.forEach((item) => {
      if (item.term !== undefined && item.term !== "") newObj[item.term] = Number(item.factor) || 0;
    });
    onChange(newObj);
  };

  /** Troca o prazo ou o fator de uma linha. */
  const updateEntry = (index: number, field: "term" | "factor", value: string) => {
    const newEntries = [...entries];
    newEntries[index][field] = value;
    triggerChange(newEntries);
  };

  /** Tira uma linha. */
  const removeEntry = (index: number) => {
    const newEntries = entries.filter((_, i) => i !== index);
    triggerChange(newEntries);
  };

  /** Acrescenta uma linha vazia. Só vai para a regra depois que o prazo for digitado. */
  const addEntry = () => setEntries([...entries, { term: "", factor: "" }]);

  return (
    <div className="space-y-2 pt-2 border-t border-border">
      <div className="flex justify-between items-center">
        <label className="text-[10px] font-medium text-muted-foreground uppercase">Fatores de Pagamento por Prazo <HelpTip text="Fator por prazo (em meses) usado para calcular a parcela: valor financiado × fator. Usado nos parceiros sem cálculo próprio." /></label>
        <button type="button" onClick={addEntry} className="text-[10px] font-medium text-foreground hover:underline flex items-center">
          <Plus size={12} className="mr-0.5" /> Adicionar Fator
        </button>
      </div>

      {entries.length === 0 ? (
        <p className="text-[10px] text-muted-foreground italic">Nenhum fator customizado configurado.</p>
      ) : (
        <div className="space-y-2 bg-muted p-2.5 rounded-none border border-border">
          {entries.map((entry, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <div className="w-1/3"><Input placeholder="Prazo" value={entry.term} onChange={(e) => updateEntry(idx, "term", e.target.value)} className="h-8 text-xs font-mono bg-card rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
              <div className="flex-1"><Input type="number" step="0.00000001" placeholder="Fator" value={entry.factor} onChange={(e) => updateEntry(idx, "factor", e.target.value)} className="h-8 text-xs font-mono bg-card rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
              <button type="button" onClick={() => removeEntry(idx)} className="text-muted-foreground hover:text-destructive transition-colors p-1" title="Remover"><X size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// [REGRAS] Valores, prazos e elegibilidade (rules) — campos genéricos, sem nome de parceiro.
// Campo vazio = sem regra (a chave sai do JSON). Cobre todas as chaves de `rules` usadas
// pelas rotas além do parcelamento (ver ProductRules em shared/types.ts).
// =========================================================================
const fieldClass = "h-8 text-xs font-mono rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground";
const fieldLabel = "text-[10px] font-medium text-muted-foreground uppercase";

/** "?" ao lado do rótulo: explica o objetivo do campo ou da seção (passar o mouse ou tocar). */
function HelpTip({ text }: { text: string }) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Ajuda" onClick={(e) => e.preventDefault()} className="inline-flex align-middle ml-1 text-muted-foreground hover:text-foreground cursor-help">
            <HelpCircle size={12} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs rounded-none text-[11px] normal-case font-normal leading-snug">{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Lista separada por vírgula, gravada ao sair do campo (permite digitar a vírgula). */
function ListInput({ value, onCommit, upper = false }: { value?: string[]; onCommit: (v: string[] | undefined) => void; upper?: boolean }) {
  const joined = (value || []).join(", ");
  const [text, setText] = useState(joined);
  useEffect(() => { setText(joined); }, [joined]);
  return (
    <Input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const list = text.split(",").map((t) => (upper ? t.trim().toUpperCase() : t.trim())).filter(Boolean);
        onCommit(list.length ? Array.from(new Set(list)) : undefined);
      }}
      className={fieldClass}
    />
  );
}

/** Nome das subcategorias da Superbid usadas nos limites de imóveis (product.subCategory). */
const SUBCATEGORY_NAMES: Record<string, string> = {
  "*": "Demais subcategorias",
  "10110": "Apartamentos",
  "10111": "Casas",
  "10120": "Salas",
  "11713": "Terrenos",
};

/** Linhas chave → valores (ex.: tipo de imóvel → %, subcategoria → limites). */
function RowsBuilder<T extends Record<string, number | string | undefined>>({
  title, keyLabel, columns, value, onChange, addLabel, description, help,
}: {
  title: string; keyLabel: string; addLabel: string; help?: string;
  columns: { field: keyof T & string; label: string }[];
  value?: Record<string, T>; onChange: (v: Record<string, T> | undefined) => void;
  /** Coluna de texto ao lado da chave (gravada no campo `field`); `known` = nome padrão por chave. */
  description?: { field: keyof T & string; label: string; known?: Record<string, string> };
}) {
  /** Transforma o objeto salvo (chave → valores) nas linhas da tela. */
  const toRows = (v?: Record<string, T>) => Object.entries(v || {}).map(([k, vals]) => ({ key: k, vals: { ...vals } as Record<string, number | string | undefined> }));
  const [rows, setRows] = useState(() => toRows(value));
  useEffect(() => {
    if (Object.keys(value || {}).length !== rows.length) setRows(toRows(value));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- sincroniza só quando o valor recebido muda
  }, [value]);
  /** Guarda as linhas e devolve o objeto em `onChange`. Linha sem chave não entra; sem nenhuma linha, devolve `undefined`. */
  const commit = (next: typeof rows) => {
    setRows(next);
    const obj: Record<string, T> = {};
    next.forEach((r) => {
      if (!r.key.trim()) return;
      const vals: Record<string, number | string> = {};
      if (description) {
        const text = String(r.vals[description.field] ?? "").trim();
        if (text) vals[description.field] = text;
      }
      columns.forEach((c) => { const n = r.vals[c.field]; if (typeof n === "number" && !Number.isNaN(n)) vals[c.field] = n; });
      obj[r.key.trim()] = vals as T;
    });
    onChange(Object.keys(obj).length ? obj : undefined);
  };
  return (
    <div className="space-y-2 pt-2 border-t border-border">
      <div className="flex justify-between items-center">
        <label className={fieldLabel}>{title}{help && <HelpTip text={help} />}</label>
        <button type="button" onClick={() => setRows([...rows, { key: "", vals: {} }])} className="text-[10px] font-medium text-foreground hover:underline flex items-center">
          <Plus size={12} className="mr-0.5" /> {addLabel}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-[10px] text-muted-foreground italic">Sem regra.</p>
      ) : (
        <div className="space-y-2 bg-muted p-2.5 rounded-none border border-border">
          {/* Cabeçalho das colunas (os placeholders somem quando o campo tem valor) */}
          <div className="flex items-center gap-2">
            <div className={description ? "w-24" : "flex-1"}><span className={fieldLabel}>{keyLabel}</span></div>
            {description && <div className="flex-1"><span className={fieldLabel}>{description.label}</span></div>}
            {columns.map((c) => <div key={c.field} className="w-24"><span className={fieldLabel}>{c.label}</span></div>)}
            <div className="w-[22px]" aria-hidden="true" />
          </div>
          {rows.map((r, idx) => {
            const known = description?.known?.[r.key.trim()] ?? "";
            const text = description ? String(r.vals[description.field] ?? "") : "";
            return (
              <div key={idx} className="flex items-center gap-2">
                <div className={description ? "w-24" : "flex-1"}><Input placeholder={keyLabel} value={r.key} onChange={(e) => { const n = [...rows]; n[idx] = { ...r, key: e.target.value }; commit(n); }} className={`${fieldClass} bg-card`} /></div>
                {description && (
                  <div className="flex-1"><Input placeholder={known || description.label} value={text || known} onChange={(e) => { const n = [...rows]; n[idx] = { ...r, vals: { ...r.vals, [description.field]: e.target.value } }; commit(n); }} className={`${fieldClass} bg-card font-sans`} /></div>
                )}
                {columns.map((c) => (
                  <div key={c.field} className="w-24"><Input type="number" placeholder={c.label} value={r.vals[c.field] ?? ""} onChange={(e) => { const n = [...rows]; n[idx] = { ...r, vals: { ...r.vals, [c.field]: e.target.value === "" ? undefined : Number(e.target.value) } }; commit(n); }} className={`${fieldClass} bg-card`} /></div>
                ))}
                <button type="button" onClick={() => commit(rows.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive transition-colors p-1" title="Remover"><X size={14} /></button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Bloco "Regras — Valores, prazos e elegibilidade". */
function LimitsRulesBuilder({ rules, onChange }: { rules: ProductRules; onChange: (r: ProductRules) => void }) {
  /** Grava uma regra. Valor vazio (texto ou lista) apaga a chave: campo vazio = sem regra. */
  const set = (key: keyof ProductRules, v: unknown) => {
    const next = { ...rules } as Record<string, unknown>;
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) delete next[key];
    else next[key] = v;
    onChange(next as ProductRules);
  };
  /** Campo numérico de uma regra, com o rótulo e a ajuda. */
  const num = (key: keyof ProductRules, label: string, help?: string) => (
    <div className="space-y-1">
      <label className={fieldLabel}>{label}{help && <HelpTip text={help} />}</label>
      <Input type="number" value={(rules[key] as number | undefined) ?? ""} onChange={(e) => set(key, e.target.value === "" ? undefined : Number(e.target.value))} className={fieldClass} />
    </div>
  );
  const pctByType = Object.fromEntries(Object.entries(rules.loan_percentage_by_type || {}).map(([k, v]) => [k, { pct: v }]));
  const visibleByBank = Object.fromEntries(Object.entries(rules.visible_bank_conditions || {}).map(([k, v]) => [k, { ids: (v || []).join(", ") }]));
  return (
    <div className="space-y-3">
      <p className={fieldLabel}>Valores (R$)</p>
      <div className="grid grid-cols-3 gap-2">
        {num("min_property_value", "Imóvel mínimo", "Menor valor de imóvel aceito (financiamento imobiliário e home equity). Também limita os lotes mostrados na vitrine.")}
        {num("max_property_value", "Imóvel máximo", "Maior valor de imóvel aceito no financiamento imobiliário. Também limita os lotes mostrados na vitrine.")}
        {num("min_vehicle_value", "Veículo mínimo", "Crédito com carro (car equity): menor valor do carro dado em garantia.")}
        {num("min_financed_amount", "Financiado mínimo", "Financiamento imobiliário: menor valor que o cliente pode financiar. Vazio = R$ 10.000.")}
        {num("min_loan_amount", "Crédito mínimo", "Home equity e car equity: menor valor de crédito que o cliente pode pedir. Vazio = R$ 1.000.")}
        {num("min_monthly_income", "Renda mínima", "Financiamento imobiliário e home equity: menor renda mensal aceita. A renda é opcional; o mínimo vale quando o cliente informa.")}
      </div>
      <p className={`${fieldLabel} pt-2 border-t border-border`}>Percentuais (%)</p>
      <div className="grid grid-cols-2 gap-2">
        {num("max_financing_percentage", "Máx. financiável do bem", "Financiamento imobiliário: quanto do valor do imóvel pode ser financiado. Vazio = 80%. Os limites por subcategoria têm prioridade.")}
        {num("max_loan_percentage", "Máx. do crédito sobre o bem", "Home equity: quanto do valor do imóvel pode virar crédito (vazio = 60%). Car equity: quanto do valor do carro, antes de descontar o saldo devedor (vazio = 100%).")}
      </div>
      <RowsBuilder<{ pct?: number }>
        title="Percentual máximo por tipo de imóvel"
        help="Home equity: % máximo do crédito por tipo de imóvel (ex.: Terreno = 30). Tem prioridade sobre o campo Máx. do crédito sobre o bem."
        keyLabel="Tipo (ex.: Terreno)"
        addLabel="Adicionar tipo"
        columns={[{ field: "pct", label: "%" }]}
        value={pctByType}
        onChange={(v) => set("loan_percentage_by_type", v ? Object.fromEntries(Object.entries(v).filter(([, x]) => x.pct !== undefined).map(([k, x]) => [k, x.pct as number])) : undefined)}
      />
      <p className={`${fieldLabel} pt-2 border-t border-border`}>Prazos (meses)</p>
      <div className="grid grid-cols-3 gap-2">
        {num("min_term_months", "Mínimo", "Financiamento imobiliário: menor prazo, em meses. Vazio = 36.")}
        {num("max_term_months", "Máximo", "Maior prazo, em meses (financiamento imobiliário, home equity e car equity; no car equity vazio = 60).")}
        {num("default_term_months", "Padrão", "Prazo que já vem escolhido na simulação. Vazio = o prazo máximo.")}
        {num("term_step_months", "Passo", "De quantos em quantos meses o prazo muda no seletor. Vazio = 12.")}
        {num("min_loan_term_months", "Mínimo do crédito", "Home equity: menor prazo, em meses.")}
        {num("max_age_at_term_end_months", "Idade no fim", "Imóveis e home equity: idade, em meses, em que o contrato precisa terminar (966 = 80 anos e 6 meses). Limita o prazo na tela e no servidor. Vazio = sem limite.")}
      </div>
      <p className={`${fieldLabel} pt-2 border-t border-border`}>Jornada</p>
      <div className="flex items-center justify-between bg-muted p-2.5 rounded-none border border-border">
        <label className={fieldLabel}>Etapa de ofertas <HelpTip text="Car equity: ligado (padrão), o cliente simula no parceiro e vê as ofertas antes de enviar a solicitação. Desligado: sem simulação; os dados do crédito seguem direto na solicitação." /></label>
        <Switch checked={rules.show_offers_step !== false} onCheckedChange={(c) => set("show_offers_step", c)} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {num("simulation_validity_days", "Validade da simulação (dias)", "Tela Simulações do cliente: passado esse número de dias desde a simulação, ela aparece como Expirada (financiamento) ou deixa de aparecer (seguro e, se não foi enviado ao banco, crédito). Vazio = não expira. Ao salvar uma mudança aqui, o sistema pergunta se as simulações não expiradas também mudam; sem marcar, vale só para as novas.")}
      </div>
      <p className={`${fieldLabel} pt-2 border-t border-border`}>Elegibilidade</p>
      <div className="flex items-center justify-between bg-muted p-2.5 rounded-none border border-border">
        <label className={fieldLabel}>Aceita lotes de evento privado <HelpTip text="Ligado: lotes de evento privado da Superbid entram na vitrine, na contagem da home e na simulação. Desligado: esses lotes são recusados." /></label>
        <Switch checked={rules.allow_private_events !== false} onCheckedChange={(c) => set("allow_private_events", c)} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1"><label className={fieldLabel}>Tipos de imóvel bloqueados <HelpTip text="Home equity: tipos de imóvel recusados, separados por vírgula (ex.: Terreno, Rural)." /></label><ListInput value={rules.blocked_property_types} onCommit={(v) => set("blocked_property_types", v)} /></div>
        <div className="space-y-1"><label className={fieldLabel}>UFs de licenciamento aceitas <HelpTip text="Car equity: estados onde o carro pode estar licenciado, separados por vírgula (ex.: SP, RJ). Vazio = todos." /></label><ListInput upper value={rules.allowed_licensing_states} onCommit={(v) => set("allowed_licensing_states", v?.filter((u) => /^[A-Z]{2}$/.test(u)))} /></div>
        {num("max_vehicle_age_years", "Idade máx. do veículo (anos)", "Car equity: idade máxima do carro dado em garantia.")}
        <div className="space-y-1"><label className={fieldLabel}>Banco fixo <HelpTip text="Financiamento imobiliário: simula só com este banco. Vazio = sem banco fixo." /></label><Input value={rules.fixed_bank ?? ""} onChange={(e) => set("fixed_bank", e.target.value.trim() ? e.target.value : undefined)} className={fieldClass} /></div>
      </div>
      <RowsBuilder<{ description?: string; max_financing_percentage?: number; max_term_months?: number; min_term_months?: number }>
        title="Limites por subcategoria (* = demais)"
        help="Financiamento imobiliário: % máximo e prazos por subcategoria do lote na Superbid. * vale para as demais. Campo vazio = usa os valores gerais acima."
        keyLabel="Código"
        addLabel="Adicionar subcategoria"
        description={{ field: "description", label: "Descrição", known: SUBCATEGORY_NAMES }}
        columns={[
          { field: "max_financing_percentage", label: "% máx" },
          { field: "max_term_months", label: "Prazo máx" },
          { field: "min_term_months", label: "Prazo mín" },
        ]}
        value={rules.subcategory_limits}
        onChange={(v) => set("subcategory_limits", v)}
      />
      <RowsBuilder<{ ids?: string }>
        title="Condições exibidas por banco"
        help="Financiamento imobiliário: códigos das condições da FlowCredi que aparecem para o cliente, separados por vírgula (ex.: Itaú = Balcao, Uniclass_13). Balcao aparece como Padrão. Banco sem linha ou sem códigos = todas. As demais continuam gravadas, só não aparecem. Car equity: produtos que o cliente simula (ex.: Flow = CGA_PRICE); os demais não são gravados nem mostrados."
        keyLabel="Banco"
        addLabel="Adicionar banco"
        description={{ field: "ids", label: "Códigos das condições (separados por vírgula)" }}
        columns={[]}
        value={visibleByBank}
        onChange={(v) => set("visible_bank_conditions", v ? Object.fromEntries(Object.entries(v).map(([bank, x]) => [bank, Array.from(new Set(String(x.ids ?? "").split(",").map((s) => s.trim()).filter(Boolean)))])) : undefined)}
      />
    </div>
  );
}

/**
 * [SUB-COMPONENTE DE CONSTRUTOR] Edita um termo de consentimento da rota.
 * As palavras entre {chaves} no texto viram links: endereço da web, balão de ajuda ou termo oficial do parceiro.
 * Ao mudar o texto, o link de cada palavra que continua nele é mantido. Não salva: devolve o termo em `onUpdate`.
 */
function ConsentItemBuilder({ consent, onUpdate, onRemove }: { consent: DraftConsent; onUpdate: (c: DraftConsent) => void; onRemove: () => void; }) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  /** Atualiza o texto do termo e os links: um por palavra entre chaves, mantendo o que já estava preenchido. */
  const handleTextChange = (newText: string) => {
    const matches = newText.match(/\{([^}]+)\}/g) || [];
    const currentTags = matches.map((m) => m.replace(/[{}]/g, ""));
    const existingLinks = consent.links || [];
    const newLinks = currentTags.map((tag) => existingLinks.find((l) => l.text === tag) || { text: tag, type: "web", url: "", tooltip_text: "" });
    onUpdate({ ...consent, template_text: newText, links: newLinks });
  };

  /** Põe entre chaves a palavra selecionada no termo, que passa a ser um link. */
  const handleInsertTag = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = consent.template_text || "";
    if (start === end) { alert("Selecione uma palavra."); return; }
    const selectedText = text.substring(start, end);
    if (selectedText.includes("{") || selectedText.includes("}")) return;
    handleTextChange(text.substring(0, start) + `{${selectedText}}` + text.substring(end));
    setTimeout(() => textarea.focus(), 0);
  };

  /** Altera o link de uma palavra do termo (tipo, endereço ou texto de ajuda). */
  const updateLinkConfig = (index: number, updates: DraftLink) => {
    const newLinks = [...(consent.links || [])];
    newLinks[index] = { ...newLinks[index], ...updates };
    onUpdate({ ...consent, links: newLinks });
  };

  return (
    <div className="bg-card border border-border rounded-none p-4 shadow-sm relative group">
      <button onClick={onRemove} className="absolute top-3 right-3 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity" title="Remover Termo"><X size={16} /></button>
      <div className="grid gap-4">
        <div className="flex gap-4 items-end">
          <div className="flex-1 space-y-1.5">
            <label className="text-[10px] font-medium text-muted-foreground uppercase">ID do Termo</label>
            <Input value={consent.id} onChange={(e) => onUpdate({ ...consent, id: e.target.value })} className="h-8 text-xs font-mono bg-muted rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" />
          </div>
          <div className="w-[190px] space-y-1.5">
            <label className="text-[10px] font-medium text-muted-foreground uppercase">Tipo do termo (API)</label>
            <Input value={consent.terms_type || ""} placeholder="ex.: termos_gerais" onChange={(e) => onUpdate({ ...consent, terms_type: e.target.value.trim() || undefined })} className="h-8 text-xs font-mono bg-muted rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" />
          </div>
          <div className="flex items-center gap-2 mb-1.5">
            <Switch checked={consent.is_required} onCheckedChange={(v) => onUpdate({ ...consent, is_required: v })} />
            <span className="text-[10px] font-medium text-muted-foreground uppercase">Obrigatório?</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <label className="text-[10px] font-medium text-muted-foreground uppercase">Texto do Termo</label>
            <button onClick={handleInsertTag} className="text-[10px] font-medium text-background bg-foreground px-2 py-1 rounded-none hover:bg-foreground/90 flex items-center shadow-xs" type="button">🔗 Criar Link</button>
          </div>
          <textarea ref={textareaRef} value={consent.template_text || ""} onChange={(e) => handleTextChange(e.target.value)} className="w-full h-16 border border-border rounded-none p-2 text-xs outline-none focus:border-foreground focus:ring-1 focus:ring-foreground resize-none" placeholder="Ex: Concordo com a Política." />
        </div>

        {consent.links && consent.links.length > 0 && (
          <div className="bg-muted rounded-none p-3 border border-border space-y-2 mt-1">
            <h5 className="text-[10px] font-medium text-muted-foreground uppercase mb-2">Configuração dos Links</h5>
            {consent.links.map((link, idx: number) => (
              <div key={idx} className="flex flex-col gap-2.5 bg-card p-3 rounded-none border border-border shadow-sm">
                <div className="flex items-start justify-between gap-3 w-full">
                  <div className="flex-1">
                    <span className="text-[9px] font-medium text-muted-foreground block uppercase mb-0.5">Texto Destacado</span>
                    <span className="text-xs font-medium text-foreground leading-snug block">{link.text}</span>
                  </div>
                  <div className="w-[160px]">
                    <Select value={link.type} onValueChange={(v) => updateLinkConfig(idx, { type: v })}>
                      <SelectTrigger className="h-8 text-[11px] bg-muted rounded-none border-border"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-none border-border">
                        <SelectItem value="web" className="rounded-none cursor-pointer">Link Web</SelectItem>
                        <SelectItem value="tooltip" className="rounded-none cursor-pointer">Tooltip</SelectItem>
                        <SelectItem value="terms" className="rounded-none cursor-pointer">Termo oficial (API)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="w-full">
                  {link.type === "web" ? (
                    <Input type="url" placeholder="https://..." value={link.url || ""} onChange={(e) => updateLinkConfig(idx, { url: e.target.value })} className="h-8 text-xs w-full bg-muted rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" />
                  ) : link.type === "terms" ? (
                    <div className="space-y-1">
                      <Input type="url" placeholder="https://.../terms (API pública de termos do parceiro)" value={link.terms_url || ""} onChange={(e) => updateLinkConfig(idx, { terms_url: e.target.value })} className="h-8 text-xs w-full bg-muted rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" />
                      <p className="text-[10px] text-muted-foreground">Abre o texto oficial num modal; o termo exibido é o do "Tipo do termo (API)" acima.</p>
                    </div>
                  ) : (
                    <textarea placeholder="Balão de ajuda..." value={link.tooltip_text || ""} onChange={(e) => updateLinkConfig(idx, { tooltip_text: e.target.value })} className="w-full min-h-[70px] border border-border rounded-none p-2.5 text-xs outline-none focus:border-foreground focus:ring-1 focus:ring-foreground resize-y bg-muted" />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Edita um texto em pedaços, cada um normal, em negrito ou em destaque (título e subtítulo do painel da oferta). */
function TextPartsBuilder({ label, parts = [], onChange }: { label: string; parts: DraftTextPart[] | undefined; onChange: (p: DraftTextPart[]) => void; }) {
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-medium text-muted-foreground uppercase">{label}</label>
      <div className="space-y-2 bg-muted p-2.5 border border-border rounded-none">
        {parts.map((part, idx) => (
          <div key={idx} className="flex gap-2 items-center">
            <Input value={part.text} onChange={(e) => { const n = [...parts]; n[idx].text = e.target.value; onChange(n); }} className="h-8 text-xs flex-1 bg-card rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" placeholder="Digite..." />
            <Select value={part.type || "normal"} onValueChange={(v) => { const n = [...parts]; n[idx].type = v; onChange(n); }}>
              <SelectTrigger className="h-8 w-28 text-[11px] bg-card rounded-none border-border"><SelectValue /></SelectTrigger>
              <SelectContent className="rounded-none border-border">
                <SelectItem value="normal" className="rounded-none cursor-pointer">Normal</SelectItem>
                <SelectItem value="bold" className="rounded-none cursor-pointer">Negrito</SelectItem>
                <SelectItem value="highlight" className="rounded-none cursor-pointer">Destaque Cor</SelectItem>
              </SelectContent>
            </Select>
            <button onClick={() => onChange(parts.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive"><X size={14} /></button>
          </div>
        ))}
        <Button type="button" onClick={() => onChange([...parts, { text: "", type: "normal" }])} variant="ghost" size="sm" className="h-8 text-[10px] font-medium text-foreground w-full mt-1 border border-dashed border-border hover:bg-accent rounded-none">
          <Plus size={12} className="mr-1" /> Adicionar Pedaço de Texto
        </Button>
      </div>
    </div>
  );
}

/** Edita a lista de benefícios do painel da oferta: ícone e textos de cada um. */
function BenefitsBuilder({ benefits = [], onChange }: { benefits: DraftBenefit[] | undefined; onChange: (b: DraftBenefit[]) => void }) {
  const iconOptions = Object.keys(ICON_MAP);
  return (
    <div className="space-y-3">
      {benefits.map((ben, idx) => (
        <div key={idx} className="bg-muted p-3 rounded-none border border-border relative group space-y-3">
          <button onClick={() => onChange(benefits.filter((_, i) => i !== idx))} className="absolute top-2 right-2 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100"><X size={14} /></button>
          <div className="flex gap-3">
            <div className="w-1/3 space-y-1">
              <label className="text-[9px] font-medium text-muted-foreground uppercase">Ícone</label>
              <Select value={ben.icon} onValueChange={(v) => { const n = [...benefits]; n[idx].icon = v; onChange(n); }}>
                <SelectTrigger className="h-8 text-[11px] bg-card rounded-none border-border"><SelectValue placeholder="Escolha..." /></SelectTrigger>
                <SelectContent className="max-h-60 rounded-none border-border">
                  {iconOptions.map((iconKey) => {
                    const IconComponent = ICON_MAP[iconKey];
                    return (
                      <SelectItem key={iconKey} value={iconKey} className="rounded-none cursor-pointer">
                        <div className="flex items-center gap-2">{IconComponent && <GradientIcon icon={IconComponent} size={14} />}<span>{iconKey}</span></div>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="w-2/3 space-y-1">
              <label className="text-[9px] font-medium text-muted-foreground uppercase">Título</label>
              <Input value={ben.title} onChange={(e) => { const n = [...benefits]; n[idx].title = e.target.value; onChange(n); }} className="h-8 text-xs bg-card rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" placeholder="Ex: Até 48 meses" />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-[9px] font-medium text-muted-foreground uppercase">Descrição</label>
            <Input value={ben.description} onChange={(e) => { const n = [...benefits]; n[idx].description = e.target.value; onChange(n); }} className="h-8 text-xs bg-card rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" placeholder="Ex: Escolha a parcela" />
          </div>
        </div>
      ))}
      <Button type="button" onClick={() => onChange([...benefits, { icon: "Check", title: "", description: "" }])} variant="outline" size="sm" className="h-8 text-[10px] font-medium w-full border-dashed rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary">
        <Plus size={12} className="mr-1" /> Adicionar Benefício
      </Button>
    </div>
  );
}

/** Edita o rodapé: o texto e o endereço de cada palavra marcada entre chaves, que vira link. */
function FooterBuilder({ footer = {}, onChange }: { footer: DraftFooter | undefined; onChange: (f: DraftFooter) => void }) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  /** Atualiza o texto do rodapé e os links: um por palavra entre chaves, mantendo o que já estava preenchido. */
  const handleTextChange = (newText: string) => {
    const matches = newText.match(/\{([^}]+)\}/g) || [];
    const currentTags = matches.map((m) => m.replace(/[{}]/g, ""));
    const existingLinks = footer.links || [];
    const newLinks = currentTags.map((tag) => existingLinks.find((l) => l.text === tag) || { text: tag, url: "" });
    onChange({ ...footer, template_text: newText, links: newLinks });
  };

  /** Põe entre chaves a palavra selecionada no rodapé, que passa a ser um link. */
  const handleInsertTag = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = footer.template_text || "";
    if (start === end) { alert("Selecione uma palavra."); return; }
    const selectedText = text.substring(start, end);
    if (selectedText.includes("{") || selectedText.includes("}")) return;
    handleTextChange(text.substring(0, start) + `{${selectedText}}` + text.substring(end));
    setTimeout(() => textarea.focus(), 0);
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <label className="text-[10px] font-medium text-muted-foreground uppercase">Texto do Rodapé</label>
        <button onClick={handleInsertTag} className="text-[10px] font-medium text-background bg-foreground px-2 py-1 rounded-none hover:bg-foreground/90 flex items-center shadow-xs" type="button">🔗 Criar Link</button>
      </div>
      <textarea ref={textareaRef} value={footer.template_text || ""} onChange={(e) => handleTextChange(e.target.value)} className="w-full h-24 border border-border rounded-none p-2.5 text-xs outline-none focus:border-foreground focus:ring-1 focus:ring-foreground resize-y bg-card" placeholder="© 2026 Wallet sbX." />
      {footer.links && footer.links.length > 0 && (
        <div className="bg-muted rounded-none p-3 border border-border space-y-2 mt-2">
          <h5 className="text-[10px] font-medium text-muted-foreground uppercase mb-2">URLs Mapeadas</h5>
          {footer.links.map((link, idx: number) => (
            <div key={idx} className="flex flex-col gap-2.5 bg-card p-3 rounded-none border border-border shadow-sm">
              <div className="w-full">
                <span className="text-[9px] font-medium text-muted-foreground block uppercase mb-0.5">Texto Destacado</span>
                <span className="text-xs font-medium text-foreground leading-snug block">{link.text}</span>
              </div>
              <div className="w-full">
                <Input type="url" placeholder="https://..." value={link.url || ""} onChange={(e) => { const newLinks = [...(footer.links || [])]; newLinks[idx].url = e.target.value; onChange({ ...footer, links: newLinks }); }} className="h-8 text-xs w-full bg-muted rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// [COMPONENTE DE EDITOR]: OrchestratorConfigEditor (Split-Screen)
// =========================================================================
/** Quantas simulações não expiradas mudariam com a rota como vai ser salva (RPC `get_backoffice_route_simulations_impact`, só leitura). */
async function fetchImpact(payload: OrchestratorRow): Promise<RouteImpact> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("get_backoffice_route_simulations_impact", { p_payload: payload });
  if (error || !data) throw new Error("não foi possível contar as simulações desta rota. Tente novamente.");
  return data as RouteImpact;
}

/** Janela de edição de uma rota: dados gerais, regras e integração, oferta e rodapé, aceites e dúvidas. */
function OrchestratorConfigEditor({
  initialData = null,
  partnersList = [],
  productsList = [],
  categoriesList = [],
  onClose,
  onSave,
}: {
  initialData?: OrchestratorRow | null;
  partnersList: { id: string | number; name: string }[];
  productsList: { id: string | number; name: string }[];
  categoriesList: { id: string | number; name: string }[];
  onClose: () => void;
  onSave: (data: OrchestratorRow, options?: SimulationsToUpdate) => Promise<void>;
}) {
  const [isSaving, setIsSaving] = useState(false);
  /** Rota conferida, à espera da resposta do painel sobre as simulações já feitas. */
  const [pending, setPending] = useState<{ payload: OrchestratorRow; impact: RouteImpact; ask: SimulationsToUpdate } | null>(null);

  const [formData, setFormData] = useState({
    config_type: initialData?.config_type || "PRODUCT",
    lookup_id: initialData?.lookup_id || "",
    entity_type: initialData?.entity_type || "PF+PJ",
    page_url: initialData?.page_url || "http://localhost:8080/financiamentos/veiculos",
    integration_method: initialData?.integration_method || "API",
    partner_id: initialData?.partner_id ? String(initialData.partner_id) : "none",
    is_active: initialData?.is_active ?? true,
    home_key: initialData?.home_key || "none",
    home_status: initialData?.home_status || "hidden",
    home_order: initialData?.home_order != null ? String(initialData.home_order) : "",
    home_offer_filter: initialData?.home_offer_filter || "",
    offer_query_keyword: initialData?.offer_query_keyword || "",
    is_integrated: initialData?.is_integrated ?? true,
  });

  const [jsonEditors, setJsonEditors] = useState({
    integration_details: initialData?.integration_details && Object.keys(initialData.integration_details).length > 0 ? JSON.stringify(initialData.integration_details, null, 2) : "{\n  \n}",
    rules: initialData?.rules && Object.keys(initialData.rules).length > 0 ? JSON.stringify(initialData.rules, null, 2) : "{\n  \n}",
    page_configs: initialData?.page_configs && Object.keys(initialData.page_configs).length > 0 ? JSON.stringify(initialData.page_configs, null, 2) : "{\n  \n}",
    consent_configs: initialData?.consent_configs && initialData.consent_configs.length > 0 ? JSON.stringify(initialData.consent_configs, null, 2) : "[\n  \n]",
    page_faqs: initialData?.page_faqs && initialData.page_faqs.length > 0 ? JSON.stringify(initialData.page_faqs, null, 2) : "[\n  \n]",
  });

  const [parsedPreview, setParsedPreview] = useState<RoutePreview>({
    page_configs: initialData?.page_configs || null,
    consent_configs: initialData?.consent_configs || null,
    page_faqs: initialData?.page_faqs || null,
    rules: initialData?.rules || {},
    integration_details: initialData?.integration_details || {},
  });

  const [jsonErrors, setJsonErrors] = useState<Record<string, string | null>>({});

  /** Lê o JSON digitado: válido, atualiza a prévia; inválido, mostra o erro e mantém a prévia; vazio, limpa a prévia. */
  const handleJsonChange = (field: keyof typeof jsonEditors, value: string) => {
    setJsonEditors((prev) => ({ ...prev, [field]: value }));
    if (!value.trim() || value === "{}" || value === "[]") {
      setJsonErrors((prev) => ({ ...prev, [field]: null }));
      setParsedPreview((prev) => ({ ...prev, [field]: null }));
      return;
    }
    try {
      const parsed = JSON.parse(value);
      setJsonErrors((prev) => ({ ...prev, [field]: null }));
      if (["page_configs", "consent_configs", "page_faqs", "rules", "integration_details"].includes(field)) {
        setParsedPreview((prev) => ({ ...prev, [field]: parsed }));
      }
    } catch (caught: unknown) {
      const e = caught as Error; // erros do Supabase/edge trazem message
      setJsonErrors((prev) => ({ ...prev, [field]: `JSON Inválido: ${e.message}` }));
    }
  };

  /**
   * Confere os campos obrigatórios (no cartão, também as tarifas), monta a linha e chama `onSave`. Campo sem edição válida vai como estava no JSON.
   * Se o WhatsApp ou a validade mudou e há simulação não expirada com o valor antigo, abre antes o painel que pergunta se elas também mudam.
   */
  const handleSaveClick = async () => {
    const hasErrors = Object.values(jsonErrors).some((err) => err !== null);
    if (hasErrors) { alert("Corrija os erros de JSON antes de salvar."); return; }
    if (!formData.lookup_id) { alert("O campo Lookup ID é obrigatório."); return; }
    if (!formData.partner_id || formData.partner_id === "none") { alert("O campo Vincular Parceiro Oficial é obrigatório."); return; }

    const integrationDetailsToSave = parsedPreview.integration_details || JSON.parse(jsonEditors.integration_details || "{}");
    if (formData.integration_method === "EMAIL" && !integrationDetailsToSave.email) {
      alert("O campo E-mail de Destino é obrigatório quando o método for E-mail.");
      return;
    }

    const feesError = isCardRoute(formData.page_url) ? cardFeesError(parsedPreview.rules) : null;
    if (feesError) { alert(feesError); return; }

    try {
      setIsSaving(true);
      const payload: OrchestratorRow = {
        ...(initialData?.id ? { id: initialData.id } : {}),
        config_type: formData.config_type,
        lookup_id: formData.lookup_id,
        entity_type: formData.entity_type,
        page_url: formData.page_url,
        integration_method: formData.integration_method,
        partner_id: Number(formData.partner_id),
        is_active: formData.is_active,
        home_key: formData.home_key === "none" ? null : formData.home_key,
        home_status: formData.home_key === "none" ? "hidden" : formData.home_status,
        home_order: formData.home_key === "none" || formData.home_order === "" ? null : Number(formData.home_order),
        home_offer_filter: formData.home_key === "none" || !formData.home_offer_filter.trim() ? null : formData.home_offer_filter.trim(),
        offer_query_keyword: formData.home_key === "none" || !formData.offer_query_keyword.trim() ? null : formData.offer_query_keyword.trim(),
        is_integrated: formData.is_integrated,
        integration_details: integrationDetailsToSave,
        rules: parsedPreview.rules || JSON.parse(jsonEditors.rules || "{}"),
        page_configs: parsedPreview.page_configs || JSON.parse(jsonEditors.page_configs || "{}"),
        consent_configs: parsedPreview.consent_configs || JSON.parse(jsonEditors.consent_configs || "[]"),
        page_faqs: parsedPreview.page_faqs || JSON.parse(jsonEditors.page_faqs || "[]"),
      };

      const changed = initialData?.id ? changedInRoute(initialData, payload) : { whatsapp: false, validity: false };
      if (changed.whatsapp || changed.validity) {
        const impact = await fetchImpact(payload);
        const ask = optionsToAsk(changed, impact);
        if (ask.whatsapp || ask.validity) { setPending({ payload, impact, ask }); return; }
      }
      await onSave(payload);
    } catch (caught: unknown) {
      const e = caught as Error;
      alert(`Erro ao salvar: ${e.message}`); } 
    finally { setIsSaving(false); }
  };

  /** Resposta do painel: salva a rota e, na mesma gravação, o que foi marcado nas simulações. Com erro, nada é salvo e o painel continua aberto. */
  const handleConfirmUpdate = async (options: SimulationsToUpdate) => {
    if (!pending) return;
    try {
      setIsSaving(true);
      await onSave(pending.payload, options);
    } catch (caught: unknown) {
      alert(`Erro ao salvar: ${(caught as Error).message}`);
    } finally { setIsSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-accent flex flex-col animate-in fade-in duration-200">
      {pending && (
        <UpdateSimulationsPanel ask={pending.ask} impact={pending.impact} whatsapp={routeWhatsapp(pending.payload)} validity={routeValidity(pending.payload)}
          isSaving={isSaving} onBack={() => setPending(null)} onConfirm={handleConfirmUpdate} />
      )}
      <header className="flex items-center justify-between px-6 py-4 bg-card border-b border-border shadow-sm shrink-0">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            {initialData?.id ? <><Edit size={16} className="text-foreground" /> Editando Rota #{initialData.id}</> : <><Plus size={16} className="text-foreground" /> Nova Rota</>}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isSaving} className="rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">Cancelar</Button>
          <Button size="sm" onClick={handleSaveClick} disabled={isSaving} className="cta-gradient border-0 rounded-none text-white font-medium text-xs">
            {isSaving ? <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1.5" />} Salvar Rota
          </Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <div className="w-[60%] flex flex-col bg-card border-r border-border overflow-hidden shadow-sm z-10">
          <Tabs defaultValue="general" className="flex-1 flex flex-col h-full">
            <TabsList className="w-full justify-start rounded-none border-b border-border bg-transparent p-0 h-11 shrink-0">
              <TabsTrigger value="general" className="data-[state=active]:border-b-2 data-[state=active]:border-foreground rounded-none h-full px-5 text-muted-foreground data-[state=active]:text-foreground font-medium text-xs"><Settings2 className="w-3.5 h-3.5 mr-1.5" /> Geral</TabsTrigger>
              <TabsTrigger value="rules" className="data-[state=active]:border-b-2 data-[state=active]:border-foreground rounded-none h-full px-5 text-muted-foreground data-[state=active]:text-foreground font-medium text-xs"><Code2 className="w-3.5 h-3.5 mr-1.5" /> Regras & Integração</TabsTrigger>
              <TabsTrigger value="visual" className="data-[state=active]:border-b-2 data-[state=active]:border-foreground rounded-none h-full px-5 text-muted-foreground data-[state=active]:text-foreground font-medium text-xs"><LayoutTemplate className="w-3.5 h-3.5 mr-1.5" /> Oferta & Rodapé</TabsTrigger>
              <TabsTrigger value="legal" className="data-[state=active]:border-b-2 data-[state=active]:border-foreground rounded-none h-full px-5 text-muted-foreground data-[state=active]:text-foreground font-medium text-xs"><FileText className="w-3.5 h-3.5 mr-1.5" /> LGPD & FAQs</TabsTrigger>
            </TabsList>

            <div className="flex-1 overflow-y-auto p-6">
              <TabsContent value="general" className="space-y-5 mt-0">
                <div className="grid grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-medium text-muted-foreground uppercase">Tipo <HelpTip text="Nível em que a rota vale. Se mais de uma rota serve ao mesmo lote, vale a mais específica: Evento > Seller > Produto > Subcategoria > Categoria." /></label>
                    <Select value={formData.config_type} onValueChange={(v) => setFormData({ ...formData, config_type: v })}>
                      <SelectTrigger className="h-10 rounded-none border-border text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-none border-border text-xs">
                        <SelectItem value="EVENT" className="rounded-none cursor-pointer">Evento (EVENT)</SelectItem>
                        <SelectItem value="SELLER" className="rounded-none cursor-pointer">Seller (SELLER)</SelectItem>
                        <SelectItem value="PRODUCT" className="rounded-none cursor-pointer">Produto (PRODUCT)</SelectItem>
                        <SelectItem value="SUBCATEGORY" className="rounded-none cursor-pointer">Subcategoria (SUBCATEGORY)</SelectItem>
                        <SelectItem value="CATEGORY" className="rounded-none cursor-pointer">Categoria (CATEGORY)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-medium text-muted-foreground uppercase">Lookup ID <HelpTip text="Código do item escolhido em Tipo: id do evento, do vendedor, do produto, da subcategoria ou da categoria." /> <span className="text-destructive">*</span></label>
                    {formData.config_type === "PRODUCT" ? (
                      <Select value={String(formData.lookup_id || "")} onValueChange={(v) => setFormData({ ...formData, lookup_id: v })}>
                        <SelectTrigger className="h-10 rounded-none border-border text-xs"><SelectValue placeholder="Selecione o produto..." /></SelectTrigger>
                        <SelectContent className="max-h-60 rounded-none border-border text-xs">
                          {productsList.map((p) => <SelectItem key={p.id} value={String(p.id)} className="rounded-none cursor-pointer">{p.name} <span className="text-muted-foreground font-mono text-[10px]">(ID: {p.id})</span></SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : formData.config_type === "CATEGORY" ? (
                      <Select value={String(formData.lookup_id || "")} onValueChange={(v) => setFormData({ ...formData, lookup_id: v })}>
                        <SelectTrigger className="h-10 rounded-none border-border text-xs"><SelectValue placeholder="Selecione a categoria..." /></SelectTrigger>
                        <SelectContent className="max-h-60 rounded-none border-border text-xs">
                          {categoriesList.map((c) => <SelectItem key={c.id} value={String(c.id)} className="rounded-none cursor-pointer">{c.name} <span className="text-muted-foreground font-mono text-[10px]">(ID: {c.id})</span></SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : formData.config_type === "SELLER" ? (
                      <Select value={String(formData.lookup_id || "")} onValueChange={(v) => setFormData({ ...formData, lookup_id: v })}>
                        <SelectTrigger className="h-10 rounded-none border-border text-xs"><SelectValue placeholder="Selecione o parceiro..." /></SelectTrigger>
                        <SelectContent className="max-h-60 rounded-none border-border text-xs">
                          {partnersList.map((pt) => <SelectItem key={pt.id} value={String(pt.id)} className="rounded-none cursor-pointer">{pt.name} <span className="text-muted-foreground font-mono text-[10px]">(ID: {pt.id})</span></SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input value={formData.lookup_id} onChange={(e) => setFormData({ ...formData, lookup_id: e.target.value })} className="h-10 rounded-none font-mono text-xs border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" placeholder="Ex: ID ou código..." />
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-medium text-muted-foreground uppercase">Público <HelpTip text="Para quem a rota vale: pessoa física, jurídica ou as duas." /></label>
                    <Select value={formData.entity_type} onValueChange={(v) => setFormData({ ...formData, entity_type: v })}>
                      <SelectTrigger className="h-10 rounded-none border-border text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-none border-border text-xs">
                        <SelectItem value="PF" className="rounded-none cursor-pointer">Pessoa Física</SelectItem>
                        <SelectItem value="PJ" className="rounded-none cursor-pointer">Pessoa Jurídica</SelectItem>
                        <SelectItem value="PF+PJ" className="rounded-none cursor-pointer">Ambos (PF+PJ)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-medium text-muted-foreground uppercase">Integração <HelpTip text="Como a proposta chega ao parceiro. Fica gravado em cada simulação. Em E-mail, preencha o e-mail de destino na aba de regras." /></label>
                    <Select value={formData.integration_method} onValueChange={(v) => setFormData({ ...formData, integration_method: v })}>
                      <SelectTrigger className="h-10 rounded-none border-border text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-none border-border text-xs">
                        <SelectItem value="API" className="rounded-none cursor-pointer">API</SelectItem>
                        <SelectItem value="EMAIL" className="rounded-none cursor-pointer">E-mail</SelectItem>
                        <SelectItem value="FILE" className="rounded-none cursor-pointer">Arquivo</SelectItem>
                        <SelectItem value="MANUAL" className="rounded-none cursor-pointer">Manual</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5 col-span-2">
                    <label className="text-[10px] font-medium text-muted-foreground uppercase">URL de Destino <HelpTip text="Página da jornada aberta para o cliente quando esta rota é escolhida." /></label>
                    <Input value={formData.page_url} onChange={(e) => setFormData({ ...formData, page_url: e.target.value })} className="h-10 rounded-none font-mono text-xs border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" />
                  </div>
                  <div className="space-y-1.5 col-span-2">
                    <label className="text-[10px] font-medium text-muted-foreground uppercase flex items-center gap-1.5">Vincular Parceiro <HelpTip text="Parceiro financeiro que atende esta rota (nome, logo e integração)." /> <span className="text-destructive">*</span></label>
                    <Select value={String(formData.partner_id || "")} onValueChange={(v) => setFormData({ ...formData, partner_id: v })}>
                      <SelectTrigger className="h-10 rounded-none border-border text-xs"><SelectValue placeholder="Selecione um parceiro..." /></SelectTrigger>
                      <SelectContent className="max-h-60 rounded-none border-border text-xs">
                        {partnersList.map((p) => <SelectItem key={p.id} value={String(p.id)} className="rounded-none cursor-pointer">{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2 p-3.5 bg-muted border border-border rounded-none space-y-3">
                    <h4 className="font-medium text-xs text-foreground">Exibição na Home <HelpTip text="Botão desta rota na página de produtos (home)." /></h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-medium text-muted-foreground uppercase">Botão <HelpTip text="Qual botão da home esta rota representa. Nenhum = não aparece na home." /></label>
                        <Select value={formData.home_key} onValueChange={(v) => setFormData({ ...formData, home_key: v })}>
                          <SelectTrigger className="h-10 rounded-none border-border text-xs bg-background"><SelectValue /></SelectTrigger>
                          <SelectContent className="rounded-none border-border text-xs">
                            <SelectItem value="none" className="rounded-none cursor-pointer">Nenhum</SelectItem>
                            {HOME_KEY_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value} className="rounded-none cursor-pointer">{o.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-medium text-muted-foreground uppercase">Status <HelpTip text="Visível: aparece e pode clicar. Em breve: aparece desabilitado. Oculto: não aparece." /></label>
                        <Select value={formData.home_status} onValueChange={(v) => setFormData({ ...formData, home_status: v })} disabled={formData.home_key === "none"}>
                          <SelectTrigger className="h-10 rounded-none border-border text-xs bg-background"><SelectValue /></SelectTrigger>
                          <SelectContent className="rounded-none border-border text-xs">
                            {HOME_STATUS_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value} className="rounded-none cursor-pointer">{o.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-medium text-muted-foreground uppercase">Ordem <HelpTip text="Posição do botão na home (1 = primeiro)." /></label>
                        <Input type="number" min={1} value={formData.home_order} onChange={(e) => setFormData({ ...formData, home_order: e.target.value })} disabled={formData.home_key === "none"} className="h-10 rounded-none text-xs border-border bg-background focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" placeholder="Ex: 1" />
                      </div>
                      <div className="space-y-1.5 sm:col-span-2">
                        <label className="text-[10px] font-medium text-muted-foreground uppercase">Filtro de lotes (Superbid) <HelpTip text="Filtro da Superbid para contar os lotes abertos do botão. Sem lote, o botão aparece desabilitado com Aguarde novos lotes. Vazio = não confere." /></label>
                        <Input value={formData.home_offer_filter} onChange={(e) => setFormData({ ...formData, home_offer_filter: e.target.value })} disabled={formData.home_key === "none"} className="h-10 rounded-none text-xs border-border bg-background focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground font-mono" placeholder="Ex: product.subCategory.category.description:carros" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-medium text-muted-foreground uppercase">Palavra-chave dos lotes <HelpTip text="Só lotes com esta palavra, na home e na lista de lotes. Vazio = todos os lotes abertos do filtro." /></label>
                        <Input value={formData.offer_query_keyword} onChange={(e) => setFormData({ ...formData, offer_query_keyword: e.target.value })} disabled={formData.home_key === "none"} className="h-10 rounded-none text-xs border-border bg-background focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground font-mono" placeholder="Ex: financiamentosuperbidpay" />
                      </div>
                    </div>
                  </div>
                  <div className="col-span-2 grid grid-cols-2 gap-4 pt-2">
                    <div className="p-3.5 bg-muted border border-border rounded-none flex items-center justify-between">
                      <div><h4 className="font-medium text-xs text-foreground">Status Ativo <HelpTip text="Desligado: a rota não é usada e o botão some da home." /></h4></div>
                      <Switch checked={formData.is_active} onCheckedChange={(v) => setFormData({ ...formData, is_active: v })} />
                    </div>
                    <div className="p-3.5 bg-muted border border-border rounded-none flex items-center justify-between">
                      <div><h4 className="font-medium text-xs text-foreground">É Integrada? <HelpTip text="Ligado quando a proposta vai ao parceiro por integração automática. Fica gravado em cada simulação." /></h4></div>
                      <Switch checked={formData.is_integrated} onCheckedChange={(v) => setFormData({ ...formData, is_integrated: v })} />
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="rules" className="space-y-5 mt-0 pb-8">
                {(() => {
                  const rules = parsedPreview.rules || {};
                  const integration = parsedPreview.integration_details || {};
                  /** Atualiza as regras na prévia e no JSON do editor, para os dois ficarem iguais. */
                  const updateRules = (newRules: ProductRules) => { setParsedPreview({ ...parsedPreview, rules: newRules }); setJsonEditors({ ...jsonEditors, rules: JSON.stringify(newRules, null, 2) }); };
                  /** Atualiza os dados de integração na prévia e no JSON do editor. */
                  const updateIntegration = (newInt: IntegrationDetails) => { setParsedPreview({ ...parsedPreview, integration_details: newInt }); setJsonEditors({ ...jsonEditors, integration_details: JSON.stringify(newInt, null, 2) }); };

                  return (
                    <div className="space-y-5">
                      <div className="bg-card p-4 rounded-none border border-border shadow-sm space-y-3">
                        <h4 className="text-[10px] font-medium uppercase text-muted-foreground border-b border-border pb-2">1. Credenciais & Canais <HelpTip text="Dados de contato e de integração com o parceiro." /></h4>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">CNPJ da Loja <HelpTip text="CNPJ da loja enviado ao parceiro Fandi na proposta de veículos." /></label><Input value={integration.cnpjLoja || ""} onChange={(e) => updateIntegration({ ...integration, cnpjLoja: e.target.value })} className="h-8 text-xs font-mono rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">URL do WhatsApp <HelpTip text="Link ou número do WhatsApp do parceiro, mostrado ao cliente no botão de contato e na confirmação. Ao salvar uma mudança aqui, o sistema pergunta se as simulações não expiradas também mudam; sem marcar, vale só para as novas." /></label><Input value={integration.urlWhatsApp || ""} onChange={(e) => updateIntegration({ ...integration, urlWhatsApp: e.target.value })} className="h-8 text-xs font-mono rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[10px] font-medium text-muted-foreground uppercase">Ambiente do parceiro <HelpTip text="Ambiente do parceiro (Flowcredi) usado nas simulações. Staging = testes. Sem valor = produção." /></label>
                            <Select value={integration.partner_environment === "staging" ? "staging" : "production"} onValueChange={(v) => updateIntegration({ ...integration, partner_environment: v as "staging" | "production" })}>
                              <SelectTrigger className="h-8 text-xs rounded-none border-border focus:ring-1 focus:ring-foreground"><SelectValue /></SelectTrigger>
                              <SelectContent className="rounded-none border-border">
                                <SelectItem value="production" className="rounded-none cursor-pointer text-xs">Produção</SelectItem>
                                <SelectItem value="staging" className="rounded-none cursor-pointer text-xs">Staging (testes)</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">URL de redirecionamento <HelpTip text="Site do parceiro para onde o cliente é levado (usado no seguro auto)." /></label><Input value={integration.urlRedirect || ""} onChange={(e) => updateIntegration({ ...integration, urlRedirect: e.target.value || undefined })} className="h-8 text-xs font-mono rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                        </div>
                        {formData.integration_method === "EMAIL" && (
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase flex items-center gap-1.5">E-mail de Destino <HelpTip text="E-mail que recebe as propostas quando a integração é por e-mail." /> <span className="text-destructive">*</span></label><Input type="email" value={integration.email || ""} onChange={(e) => updateIntegration({ ...integration, email: e.target.value })} className="h-8 text-xs font-mono border-border bg-muted rounded-none focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                        )}
                      </div>
                      <div className="bg-card p-4 rounded-none border border-border shadow-sm space-y-3">
                        <h4 className="text-[10px] font-medium uppercase text-muted-foreground border-b border-border pb-2">2. Regras — Parcelamento <HelpTip text="Parcelas e entrada das simulações de veículos, parceiros e cartão." /></h4>
                        <div className="flex items-center justify-between bg-muted p-2.5 rounded-none border border-border"><label className="text-[10px] font-medium text-muted-foreground uppercase">Permite valor livre <HelpTip text="Ligado: o cliente pode pedir valor acima do lote, até o Cap máximo." /></label><Switch checked={rules.allow_custom_value === true} onCheckedChange={(c) => updateRules({ ...rules, allow_custom_value: c })} /></div>
                        <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">Opções de Parcelas <HelpTip text="Prazos que o cliente pode escolher, separados por vírgula (ex.: 12, 24, 36)." /></label><Input value={Array.isArray(rules.installment_options) ? rules.installment_options.join(", ") : ""} onChange={(e) => { const parsedArray = e.target.value.split(",").map((n) => Number(n.trim())).filter((n) => !isNaN(n) && n > 0); updateRules({ ...rules, installment_options: parsedArray }); }} className="h-8 text-xs font-mono rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                        {isCardRoute(formData.page_url) ? (
                          <>
                            <RowsBuilder<{ fee?: number }>
                              title="Tarifas por prazo"
                              help="Cartão: tarifa (%) de cada prazo, em meses. É a tarifa que o cliente vê e a que forma a parcela: valor do lote + tarifa, dividido pelo prazo. Digite a vigente."
                              keyLabel="Prazo (meses)"
                              addLabel="Adicionar prazo"
                              columns={[{ field: "fee", label: "Tarifa %" }]}
                              value={Object.fromEntries(Object.entries(rules.payment_fees || {}).map(([term, fee]) => [term, { fee: fee ?? undefined }]))}
                              onChange={(v) => updateRules({ ...rules, payment_fees: v && Object.fromEntries(Object.entries(v).map(([term, { fee }]) => [term, fee ?? null])) })}
                            />
                            <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">Vigência das tarifas <HelpTip text="Cartão: dia em que a tabela de tarifas atual passou a valer. Digite sempre que trocar as tarifas. Na tela Simulações do cliente, simulação feita antes desse dia não mostra as parcelas e pede para simular de novo. Vale também para as simulações já feitas." /></label><Input type="date" value={rules.payment_fees_valid_from ?? ""} onChange={(e) => updateRules({ ...rules, payment_fees_valid_from: e.target.value || undefined })} className="h-8 text-xs rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                          </>
                        ) : (
                          <PaymentFactorsBuilder factors={rules.payment_factors || {}} onChange={(newFactors) => updateRules({ ...rules, payment_factors: newFactors })} />
                        )}
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">Parcela Padrão <HelpTip text="Prazo que já vem escolhido na simulação. No cartão, tem de ser um dos prazos das tarifas; se não for, vale o maior. Mudar aqui vale só para as simulações novas." /></label><Input type="number" value={rules.default_installments ?? ""} onChange={(e) => updateRules({ ...rules, default_installments: Number(e.target.value) })} className="h-8 text-xs rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">Máx Financiado <HelpTip text="Cartão: maior valor que pode ser financiado, em R$. Vazio = sem limite." /></label><Input type="number" value={rules.max_financed_amount ?? ""} onChange={(e) => updateRules({ ...rules, max_financed_amount: e.target.value ? Number(e.target.value) : undefined })} className="h-8 text-xs rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                        </div>
                        <div className="grid grid-cols-3 gap-2 pt-1">
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">Min Entrada (%) <HelpTip text="Menor entrada aceita, em % do valor pedido." /></label><Input type="number" value={rules.min_down_payment_percentage ?? 0} onChange={(e) => updateRules({ ...rules, min_down_payment_percentage: Number(e.target.value) })} className="h-8 text-xs rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">Max Entrada (%) <HelpTip text="Maior entrada aceita, em % do valor pedido." /></label><Input type="number" value={rules.max_down_payment_percentage ?? 80} onChange={(e) => updateRules({ ...rules, max_down_payment_percentage: Number(e.target.value) })} className="h-8 text-xs rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                          <div className="space-y-1"><label className="text-[10px] font-medium text-muted-foreground uppercase">Cap Máximo (%) <HelpTip text="Com valor livre ligado: quanto o valor pedido pode passar do valor do lote, em %." /></label><Input type="number" value={rules.max_offer_cap_percent ?? 50} onChange={(e) => updateRules({ ...rules, max_offer_cap_percent: Number(e.target.value) })} className="h-8 text-xs rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" /></div>
                        </div>
                      </div>
                      <div className="bg-card p-4 rounded-none border border-border shadow-sm space-y-3">
                        <h4 className="text-[10px] font-medium uppercase text-muted-foreground border-b border-border pb-2">3. Regras — Valores, prazos e elegibilidade <HelpTip text="Limites de valor e prazo e quem pode contratar. Campo vazio = sem regra (vale o padrão do produto)." /></h4>
                        <LimitsRulesBuilder rules={rules} onChange={updateRules} />
                      </div>
                    </div>
                  );
                })()}
              </TabsContent>

              <TabsContent value="visual" className="space-y-5 mt-0 pb-8 min-h-[500px]">
                {(() => {
                  const config = parsedPreview.page_configs || {};
                  const offer = config.offer_panel || { partner: {}, headline: { parts: [] }, description: { parts: [] }, benefits: [] };
                  const footer = config.footer || { template_text: "", links: [] };
                  /** Atualiza os textos da página na prévia e no JSON do editor. */
                  const updateConfig = (newConfig: DraftPageConfigs) => { setParsedPreview({ ...parsedPreview, page_configs: newConfig }); setJsonEditors({ ...jsonEditors, page_configs: JSON.stringify(newConfig, null, 2) }); };

                  return (
                    <div className="space-y-5">
                      <div className="bg-card p-4 rounded-none border border-border shadow-sm space-y-3">
                        <h4 className="text-[10px] font-medium uppercase text-muted-foreground border-b border-border pb-2">1. Oferta Principal <HelpTip text="Título e subtítulo do painel da oferta na página da jornada. O selo de parceria (offer_panel.partner, no page_configs) aparece também em Minhas simulações: mudar vale só para as simulações novas." /></h4>
                        <TextPartsBuilder label="Título (Headline)" parts={offer.headline?.parts || []} onChange={(newParts) => updateConfig({ ...config, offer_panel: { ...offer, headline: { parts: newParts } } })} />
                        <TextPartsBuilder label="Subtítulo (Description)" parts={offer.description?.parts || []} onChange={(newParts) => updateConfig({ ...config, offer_panel: { ...offer, description: { parts: newParts } } })} />
                      </div>
                      <div className="bg-card p-4 rounded-none border border-border shadow-sm space-y-3">
                        <h4 className="text-[10px] font-medium uppercase text-muted-foreground border-b border-border pb-2">2. Benefícios <HelpTip text="Vantagens listadas no painel da oferta, com ícone, título e descrição." /></h4>
                        <BenefitsBuilder benefits={offer.benefits || []} onChange={(newBenefits) => updateConfig({ ...config, offer_panel: { ...offer, benefits: newBenefits } })} />
                      </div>
                      <div className="bg-card p-4 rounded-none border border-border shadow-sm space-y-3">
                        <h4 className="text-[10px] font-medium uppercase text-muted-foreground border-b border-border pb-2">3. Rodapé e Legal (Footer) <HelpTip text="Texto legal no rodapé da página da jornada, com links." /></h4>
                        <FooterBuilder footer={footer} onChange={(newFooter) => updateConfig({ ...config, footer: newFooter })} />
                      </div>
                    </div>
                  );
                })()}
              </TabsContent>

              <TabsContent value="legal" className="space-y-6 mt-0 pb-8 flex flex-col">
                <div className="flex flex-col space-y-2">
                  <div className="flex justify-between items-center bg-muted p-2.5 rounded-none border border-border">
                    <h3 className="font-medium text-foreground uppercase text-xs">Consentimentos (LGPD) <HelpTip text="Termos que o cliente aceita antes de seguir. Selecione uma palavra para virar link." /></h3>
                    <Button onClick={() => { const current = parsedPreview.consent_configs || []; const updated = [...current, { id: `consent_${Date.now()}`, template_text: "", is_required: true, position: current.length + 1, links: [] }]; setParsedPreview({ ...parsedPreview, consent_configs: updated }); setJsonEditors({ ...jsonEditors, consent_configs: JSON.stringify(updated, null, 2) }); }} size="sm" className="cta-gradient border-0 text-white text-[11px] h-7 rounded-none font-medium"><Plus size={12} className="mr-1" /> Add Termo</Button>
                  </div>
                  <div className="space-y-3">
                    {!parsedPreview.consent_configs || parsedPreview.consent_configs.length === 0 ? (
                      <div className="text-center p-5 border border-dashed border-border rounded-none text-muted-foreground text-xs bg-muted/50">Nenhum termo configurado.</div>
                    ) : (
                      parsedPreview.consent_configs.map((consent, index: number) => (
                        <ConsentItemBuilder key={index} consent={consent} onUpdate={(updatedConsent) => { const updatedList = [...parsedPreview.consent_configs!]; updatedList[index] = updatedConsent; setParsedPreview({ ...parsedPreview, consent_configs: updatedList }); setJsonEditors({ ...jsonEditors, consent_configs: JSON.stringify(updatedList, null, 2) }); }} onRemove={() => { const updatedList = parsedPreview.consent_configs!.filter((_, i: number) => i !== index); setParsedPreview({ ...parsedPreview, consent_configs: updatedList }); setJsonEditors({ ...jsonEditors, consent_configs: JSON.stringify(updatedList, null, 2) }); }} />
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-col space-y-2 border-t border-border pt-5">
                  <div className="flex justify-between items-center bg-muted p-2.5 rounded-none border border-border">
                    <h3 className="font-medium text-foreground uppercase text-xs">Dúvidas Frequentes (FAQs) <HelpTip text="Perguntas e respostas mostradas na página da jornada." /></h3>
                    <Button onClick={() => { const current = parsedPreview.page_faqs || []; const updated = [...current, { question: "", answer: "", position: current.length + 1, bullets: [] }]; setParsedPreview({ ...parsedPreview, page_faqs: updated }); setJsonEditors({ ...jsonEditors, page_faqs: JSON.stringify(updated, null, 2) }); }} size="sm" className="cta-gradient border-0 text-white text-[11px] h-7 rounded-none font-medium"><Plus size={12} className="mr-1" /> Add FAQ</Button>
                  </div>
                  <div className="space-y-3">
                    {!parsedPreview.page_faqs || parsedPreview.page_faqs.length === 0 ? (
                      <div className="text-center p-5 border border-dashed border-border rounded-none text-muted-foreground text-xs bg-muted/50">Nenhuma FAQ configurada.</div>
                    ) : (
                      parsedPreview.page_faqs.map((faq, index: number) => (
                        <div key={index} className="bg-card border border-border rounded-none p-3.5 shadow-sm relative group">
                          <button onClick={() => { const updated = parsedPreview.page_faqs!.filter((_, i: number) => i !== index); setParsedPreview({ ...parsedPreview, page_faqs: updated }); setJsonEditors({ ...jsonEditors, page_faqs: JSON.stringify(updated, null, 2) }); }} className="absolute top-3 right-3 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100"><X size={14} /></button>
                          <div className="grid gap-3 pr-5">
                            <Input value={faq.question} onChange={(e) => { const updated = [...parsedPreview.page_faqs!]; updated[index].question = e.target.value; setParsedPreview({ ...parsedPreview, page_faqs: updated }); setJsonEditors({ ...jsonEditors, page_faqs: JSON.stringify(updated, null, 2) }); }} className="h-8 text-xs font-medium rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground" placeholder="Pergunta..." />
                            <textarea value={faq.answer} onChange={(e) => { const updated = [...parsedPreview.page_faqs!]; updated[index].answer = e.target.value; setParsedPreview({ ...parsedPreview, page_faqs: updated }); setJsonEditors({ ...jsonEditors, page_faqs: JSON.stringify(updated, null, 2) }); }} className="w-full h-14 border border-border rounded-none p-2 text-xs outline-none focus:border-foreground focus:ring-1 focus:ring-foreground resize-none bg-muted" placeholder="Resposta..." />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </TabsContent>
            </div>
          </Tabs>
        </div>

        <div className="w-[40%] bg-muted overflow-y-auto relative flex flex-col">
          <div className="sticky top-0 px-6 pt-5 pb-3 z-20 bg-muted border-b border-border shadow-xs shrink-0 flex items-center justify-between">
            <h3 className="font-semibold text-xs uppercase text-foreground flex items-center gap-2"><span className="relative flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-none bg-foreground opacity-75"></span><span className="relative inline-flex rounded-none h-2 w-2 bg-foreground"></span></span> Live Preview</h3>
          </div>
          
          <div className="p-6 space-y-6 pb-20 max-w-xl mx-auto w-full">
            {parsedPreview.page_configs && Object.keys(parsedPreview.page_configs).length > 0 ? (
              <div className="bg-card p-5 rounded-none shadow-sm border border-border">
                <PanelProduct config={parsedPreview.page_configs as PageConfigs | null} />
              </div>
            ) : (<div className="text-center p-5 border border-dashed border-border rounded-none text-muted-foreground text-xs">Page Configs vazio.</div>)}
            
            {parsedPreview.consent_configs && parsedPreview.consent_configs.length > 0 && (
              <div className="bg-card p-4 rounded-none shadow-sm border border-border">
                <PanelConsents configs={parsedPreview.consent_configs} />
              </div>
            )}
            
            {parsedPreview.page_faqs && parsedPreview.page_faqs.length > 0 && (
              <div className="bg-card p-4 rounded-none shadow-sm border border-border">
                <PanelFAQ faqs={parsedPreview.page_faqs as FaqItem[]} isPrint={false} />
              </div>
            )}
            
            {parsedPreview.page_configs?.footer && (
              <div className="pt-2">
                <PanelFooter footer={parsedPreview.page_configs.footer as PageConfigs["footer"]} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// =========================================================================
// [COMPONENTE PRINCIPAL]: OrchestratorConfigsBackofficePage
// =========================================================================
/** Tela Rotas: lista das configurações do orquestrador, com busca, filtro de situação e edição. */
function OrchestratorConfigsBackofficePage() {
  const [rows, setRows] = useState<OrchestratorRow[]>([]);
  const [productsMap, setProductsMap] = useState<Record<string, string>>({});
  const [categoriesMap, setCategoriesMap] = useState<Record<string, string>>({});
  const [partnersMap, setPartnersMap] = useState<Record<string, { name: string; logo_url: string }>>({});

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"active" | "inactive" | "all">("active");

  const [isRouteDrawerOpen, setIsRouteDrawerOpen] = useState(false);
  const [activeConfig, setActiveConfig] = useState<OrchestratorRow | null>(null);

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingConfig, setEditingConfig] = useState<OrchestratorRow | null>(null);

  const printRef = useRef<HTMLDivElement>(null);

  /** Carrega as rotas e os nomes de produtos, categorias e parceiros (RPC `get_backoffice_orchestrator_data`). Com erro, a lista fica vazia. */
  async function load() {
    setLoading(true);
    try {
      const { data: rpcData, error } = await supabase.rpc('get_backoffice_orchestrator_data');
      if (error) throw error;
      const data = rpcData as {
        configs?: OrchestratorRow[];
        products?: { id: number; name: string }[];
        categories?: { id: number; name: string }[];
        partners?: { id: number; name: string; logo_url: string }[];
      } | null;

      if (data) {
        setRows((data.configs as OrchestratorRow[]) || []);
        
        const pMap: Record<string, string> = {};
        (data.products || []).forEach((p: { id: number; name: string }) => pMap[String(p.id)] = p.name);
        setProductsMap(pMap);

        const cMap: Record<string, string> = {};
        (data.categories || []).forEach((c: { id: number; name: string }) => cMap[String(c.id)] = c.name);
        setCategoriesMap(cMap);

        const ptMap: Record<string, { name: string; logo_url: string }> = {};
        (data.partners || []).forEach((pt: { id: number; name: string; logo_url: string }) => ptMap[String(pt.id)] = { name: pt.name, logo_url: pt.logo_url });
        setPartnersMap(ptMap);
      }
    } catch (err) {
      console.error("Erro crítico ao carregar dados do orchestrator:", err);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  /**
   * Duplica uma rota: remove os identificadores do original (`id` e `created_at`) e abre o Editor de Rotas.
   * Sem `id`, salvar cria uma rota nova; até lá, nada é gravado.
   */
  const handleDuplicateRoute = (config: OrchestratorRow) => {
    const { id, created_at, ...rest } = config;
    setEditingConfig(rest);
    setIsRouteDrawerOpen(false); 
    setIsEditorOpen(true);
  };

  /**
   * Salva a rota (RPC `save_backoffice_orchestrator_config`), fecha o editor e recarrega a lista. Com erro, devolve a mensagem para o editor mostrar.
   * `options` = resposta do painel sobre as simulações já feitas; com ela, o aviso no fim diz quantas mudaram de fato.
   */
  const handleSaveRoute = async (payload: OrchestratorRow, options?: SimulationsToUpdate) => {
    try {
      const { data, error } = await supabase.rpc('save_backoffice_orchestrator_config', {
        p_payload: { ...payload, ...(options ? { update_simulations: options } : {}) } as unknown as Json, // linha da configuração enviada como JSON
      });
      if (error) throw error;
      if (options) {
        // O types.ts gerado ainda diz que a RPC não devolve nada
        const saved = data as unknown as { updated_simulations?: number } | null;
        toast.success(savedMessage(options, Number(saved?.updated_simulations ?? 0)));
      }

      setIsEditorOpen(false);
      load();
    } catch (caught: unknown) {
      const err = caught as Error; // erros do Supabase/edge trazem message
      console.error("Erro de BD ao salvar a rota:", err);
      throw new Error(err.message || "Erro desconhecido ao comunicar com o banco de dados.");
    }
  };

  /** Nome do que a rota atende (produto, categoria, vendedor ou evento). Sem nome conhecido, mostra o ID. */
  const getProductOrCategoryName = (r: OrchestratorRow) => {
    if (r.config_type === "PRODUCT" && productsMap[r.lookup_id]) return productsMap[r.lookup_id];
    if (r.config_type === "CATEGORY" && categoriesMap[r.lookup_id]) return categoriesMap[r.lookup_id];
    if (r.config_type === "SELLER" && partnersMap[r.lookup_id]) return partnersMap[r.lookup_id].name;
    if (r.config_type === "EVENT") return `Evento: ${r.lookup_id}`;
    return r.lookup_id ? `ID #${r.lookup_id}` : "—";
  };

  /** Parceiro da rota (nome e logo): da coluna `partner_id` ou, sem ela, dos JSON da rota. Sem parceiro, `null`. */
  const getPartnerInfo = (r: OrchestratorRow) => {
    const partnerId = r.partner_id || r.integration_details?.partner_id || r.page_configs?.offer_panel?.partner?.id;
    if (partnerId && partnersMap[String(partnerId)]) return partnersMap[String(partnerId)];
    return null;
  };

  /** Rotas da lista, com o filtro de situação e a busca, em ordem de ID. */
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows
      .filter((r) => {
        const isActive = r.is_active !== false;
        if (statusFilter === "active" && !isActive) return false;
        if (statusFilter === "inactive" && isActive) return false;
        if (!query) return true;
        const prodName = getProductOrCategoryName(r).toLowerCase();
        return (
          String(r.id ?? "").toLowerCase().includes(query) ||
          String(r.lookup_id ?? "").toLowerCase().includes(query) ||
          (r.page_url ?? "").toLowerCase().includes(query) ||
          (r.config_type ?? "").toLowerCase().includes(query) ||
          (r.entity_type ?? "").toLowerCase().includes(query) ||
          prodName.includes(query)
        );
      })
      .sort((a, b) => {
        const idA = Number(a.id) || 0;
        const idB = Number(b.id) || 0;
        return idA - idB;
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- getProductOrCategoryName depende de productsMap/categoriesMap, já listados
  }, [rows, search, statusFilter, productsMap, categoriesMap]);

  /** Parceiros para a lista de escolha do editor. */
  const partnersList = useMemo(() => Object.entries(partnersMap).map(([id, p]) => ({ id, name: p.name })), [partnersMap]);
  /** Produtos para a lista de escolha do editor. */
  const productsList = useMemo(() => Object.entries(productsMap).map(([id, name]) => ({ id, name })), [productsMap]);
  /** Categorias para a lista de escolha do editor. */
  const categoriesList = useMemo(() => Object.entries(categoriesMap).map(([id, name]) => ({ id, name })), [categoriesMap]);

  /**
   * Imprime a ficha da rota aberta. Copia a ficha escondida (`printRef`) e os estilos da página para um iframe invisível,
   * espera meio segundo para os estilos carregarem, abre a impressão e remove o iframe.
   */
  const handlePrintSheet = () => {
    if (!printRef.current) return;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed"; iframe.style.right = "0"; iframe.style.bottom = "0"; iframe.style.width = "0"; iframe.style.height = "0"; iframe.style.border = "0";
    document.body.appendChild(iframe);
    const iframeDoc = iframe.contentWindow?.document;
    if (!iframeDoc) return;
    const headHTML = printHead();
    const reportHTML = printRef.current.innerHTML;
    iframeDoc.open();
    iframeDoc.write(`<!DOCTYPE html><html lang="pt-BR"><head>${headHTML}<style>@page { margin: 15mm; } body { background-color: white !important; color: #0f172a !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }</style></head><body>${reportHTML}</body></html>`);
    iframeDoc.close();
    setTimeout(() => { if (iframe.contentWindow) { iframe.contentWindow.focus(); iframe.contentWindow.print(); } setTimeout(() => { document.body.removeChild(iframe); }, 1000); }, 500);
  };

  return (
    <div className="space-y-6 font-sans">
      <style>{`@media print { body > *:not(#root) { display: none !important; } #main-app-content { display: none !important; } html, body, #root { background: white !important; height: auto !important; min-height: 100% !important; overflow: visible !important; position: static !important; } }`}</style>

      <div id="main-app-content" className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="page-header-title">Consulta de Rotas</h1>
            <p className="text-sm text-muted-foreground">Gerenciamento e inspeção ordenada das configurações de rotas.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => { setEditingConfig(null); setIsEditorOpen(true); }} className="rounded-none border-border bg-card text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary hidden sm:flex">
              <Plus className="mr-2 h-4 w-4" /> Nova Rota
            </Button>
            <Button size="sm" onClick={load} className="cta-gradient border-0 rounded-none text-white font-medium text-xs" disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
            </Button>
          </div>
        </div>

        <div className="rounded-none border border-border bg-card overflow-hidden shadow-xs">
          <div className="flex flex-col lg:flex-row lg:items-center gap-4 border-b border-border p-4 bg-muted/50">
            <div className="relative w-full lg:flex-1 lg:max-w-md">
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por ID, URL, Produto..." className="h-11 w-full rounded-none bg-card border-border pl-5 pr-12 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground shadow-none" />
              <Search className="absolute right-4 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-muted-foreground" />
            </div>
            <div className="flex items-center gap-2 lg:ml-auto">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-10 rounded-none gap-2 bg-card text-foreground border-border transition-colors shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <Filter className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">Status: {statusFilter === "active" ? "Ativas" : statusFilter === "inactive" ? "Inativas" : "Todas"}</span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="p-0 w-48 bg-card border-border rounded-none shadow-xs z-50" align="start">
                  <Command className="bg-transparent">
                    <CommandList className="text-xs">
                      <CommandGroup>
                        <CommandItem onSelect={() => setStatusFilter("active")} className="cursor-pointer rounded-none text-foreground hover:bg-accent aria-selected:bg-accent">Apenas Ativas</CommandItem>
                        <CommandItem onSelect={() => setStatusFilter("inactive")} className="cursor-pointer rounded-none text-foreground hover:bg-accent aria-selected:bg-accent">Apenas Inativas</CommandItem>
                        <CommandItem onSelect={() => setStatusFilter("all")} className="cursor-pointer rounded-none text-foreground hover:bg-accent aria-selected:bg-accent">Todas</CommandItem>
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <table className="w-full text-xs table-fixed">
              <thead>
                <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2.5 w-[70px]">ID</th>
                  <th className="px-3 py-2.5 w-[240px]">Regra</th>
                  <th className="px-3 py-2.5 w-[140px]">Parceiro</th>
                  <th className="px-3 py-2.5 w-[280px]">URL da Página</th>
                  <th className="px-3 py-2.5 w-[200px] text-right hidden sm:table-cell">Ações</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} className="p-10 text-center text-muted-foreground"><div className="flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-brand-accent" /> Carregando informações...</div></td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={5} className="p-10 text-center text-muted-foreground font-medium">Nenhuma rota encontrada.</td></tr>
                ) : (
                  filtered.map((r) => {
                    const prodName = getProductOrCategoryName(r);
                    const partner = getPartnerInfo(r);
                    return (
                      <tr key={r.id} className="border-b border-border hover:bg-muted transition-colors group cursor-pointer" onClick={() => { setActiveConfig(r); setIsRouteDrawerOpen(true); }}>
                        <td className="px-3 py-2.5 font-mono text-xs font-medium text-foreground">{r.id || "—"}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5"><span className="inline-flex items-center rounded-none border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-accent text-foreground">{r.config_type || "—"}</span><span className="text-[10px] font-medium text-muted-foreground">({r.entity_type || "N/A"})</span></div>
                          <div className="text-xs font-medium text-foreground mt-1 truncate" title={prodName}>{prodName}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5 truncate">
                            {/* LOGO DO PARCEIRO = rounded-[6px] - EXCEÇÃO DA REGRA GERAL */}
                            <div className="flex h-9 w-9 items-center justify-center bg-transparent shrink-0 rounded-[6px] overflow-hidden border border-border" title={partner?.name}>
                              {partner?.logo_url ? <img src={partner.logo_url} className="h-full w-full object-cover rounded-[6px]" alt={partner.name} /> : <span className="flex items-center justify-center h-full w-full text-[10px] font-bold uppercase text-foreground bg-accent rounded-[6px]">{partner?.name ? partner.name.slice(0, 3) : "—"}</span>}
                            </div>
                            <span className="text-xs font-medium text-foreground truncate" title={partner?.name}>{partner?.name || "N/A"}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground truncate" title={r.page_url}>{r.page_url || "—"}</td>
                        <td className="px-3 py-2.5 text-right hidden sm:table-cell">
                          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setActiveConfig(r); setIsRouteDrawerOpen(true); }} className="rounded-none text-muted-foreground hover:text-foreground hover:bg-accent px-2 h-8 text-[11px] font-medium"><Search className="w-3 h-3 mr-1 text-muted-foreground" /> Insp.</Button>
                            <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); handleDuplicateRoute(r); }} className="rounded-none text-foreground hover:text-foreground hover:bg-accent px-2 h-8 text-[11px] font-medium"><Copy className="w-3 h-3 mr-1 text-muted-foreground" /> Duplicar</Button>
                            <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setEditingConfig(r); setIsEditorOpen(true); }} className="rounded-none text-foreground hover:text-foreground hover:bg-accent px-2 h-8 text-[11px] font-medium"><Edit className="w-3 h-3 mr-1 text-muted-foreground" /> Edit</Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {isRouteDrawerOpen && activeConfig && (
          <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-all">
            <div className="w-full sm:max-w-xl bg-card h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-300">
              <div className="flex items-center justify-between p-4 border-b border-border bg-card shrink-0">
                <div className="flex items-center gap-2 truncate pr-2">
                  <span className="w-2.5 h-2.5 rounded-none bg-foreground shrink-0" />
                  <h3 className="text-xs sm:text-sm font-semibold uppercase text-foreground truncate">Consulta de Rota: ID #{activeConfig.id} - {getProductOrCategoryName(activeConfig)}</h3>
                </div>
                <button onClick={() => setIsRouteDrawerOpen(false)} className="p-1 rounded-none text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer shrink-0"><X size={18} /></button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
                <div className="space-y-5">
                  <div className="bg-muted p-3.5 rounded-none border border-border text-[10px] sm:text-xs space-y-1 font-mono text-foreground">
                    <p><span className="text-muted-foreground font-normal">ID Config:</span> {activeConfig.id} <span className="text-muted-foreground">|</span> <span className="text-muted-foreground font-normal">Lookup ID:</span> {activeConfig.lookup_id}</p>
                    <p><span className="text-muted-foreground font-normal">Tipo:</span> {activeConfig.config_type} ({activeConfig.entity_type})</p>
                    <p><span className="text-muted-foreground font-normal">Método:</span> {activeConfig.integration_method || "—"}</p>
                    <p className="break-words pt-1 border-t border-border mt-1.5"><span className="text-muted-foreground font-normal">URL:</span> {activeConfig.page_url}</p>
                  </div>

                  {activeConfig.page_configs?.offer_panel && (
                    <div className="bg-card p-4 rounded-none border border-border shadow-sm break-inside-avoid space-y-3">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-foreground flex items-center gap-1.5 border-b border-border pb-2"><Layers size={14} className="text-foreground" /> Offer Panel</h4>
                      <PanelProduct config={activeConfig.page_configs} />
                    </div>
                  )}

                  <div className="flex flex-col gap-3">
                    {activeConfig.integration_details && Object.keys(activeConfig.integration_details).length > 0 && (
                      <div className="bg-muted p-3.5 rounded-none border border-border text-xs overflow-hidden"><h4 className="font-medium text-foreground mb-2 uppercase text-[10px] tracking-wide flex items-center gap-1.5"><Code2 size={12} className="text-muted-foreground" /> Integration Details</h4><pre className="font-mono text-[9px] text-muted-foreground whitespace-pre-wrap break-all overflow-x-auto bg-card p-2.5 rounded-none border border-border">{JSON.stringify(activeConfig.integration_details, null, 2)}</pre></div>
                    )}
                    {activeConfig.rules && Object.keys(activeConfig.rules).length > 0 && (
                      <div className="bg-muted p-3.5 rounded-none border border-border text-xs overflow-hidden"><h4 className="font-medium text-foreground mb-2 uppercase text-[10px] tracking-wide flex items-center gap-1.5"><SlidersHorizontal size={12} className="text-muted-foreground" /> Rules</h4><pre className="font-mono text-[9px] text-muted-foreground whitespace-pre-wrap break-all overflow-x-auto bg-card p-2.5 rounded-none border border-border">{JSON.stringify(activeConfig.rules, null, 2)}</pre></div>
                    )}
                  </div>

                  {activeConfig.consent_configs && activeConfig.consent_configs.length > 0 && (
                    <div className="bg-card p-4 rounded-none border border-border shadow-sm break-inside-avoid space-y-3">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-foreground flex items-center gap-1.5 border-b border-border pb-2"><FileText size={14} className="text-foreground" /> Consentimentos</h4>
                      <PanelConsents configs={activeConfig.consent_configs} />
                    </div>
                  )}

                  {activeConfig.page_faqs && activeConfig.page_faqs.length > 0 && (
                    <div className="bg-card p-4 rounded-none border border-border shadow-sm break-inside-avoid space-y-3">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-foreground flex items-center gap-1.5 border-b border-border pb-2"><HelpCircle size={14} className="text-foreground" /> FAQs</h4>
                      <PanelFAQ faqs={activeConfig.page_faqs} isPrint={false} />
                    </div>
                  )}

                  {activeConfig.page_configs?.footer && (
                    <div className="pt-1">
                      <PanelFooter footer={activeConfig.page_configs.footer} />
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3 sm:p-4 border-t border-border bg-card flex flex-col gap-2 shrink-0 shadow-lg w-full">
                <div className="flex items-center gap-2 w-full">
                  <Button variant="outline" size="sm" onClick={() => handleDuplicateRoute(activeConfig)} className="hidden sm:flex flex-1 rounded-none text-xs gap-1.5 border-border text-foreground h-9 font-medium px-2 hover:bg-primary hover:text-primary-foreground hover:border-primary"><Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> Duplicar</Button>
                  <Button variant="outline" size="sm" onClick={handlePrintSheet} className="flex-1 rounded-none text-xs gap-1.5 border-border text-foreground h-9 font-medium px-2 hover:bg-primary hover:text-primary-foreground hover:border-primary"><Printer className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> Imprimir</Button>
                </div>
                <Button size="sm" onClick={() => setIsRouteDrawerOpen(false)} className="cta-gradient border-0 w-full rounded-none text-xs text-white h-9 font-medium">Fechar</Button>
              </div>
            </div>
          </div>
        )}

        {isEditorOpen && (
          <OrchestratorConfigEditor initialData={editingConfig} partnersList={partnersList} productsList={productsList} categoriesList={categoriesList} onClose={() => setIsEditorOpen(false)} onSave={handleSaveRoute} />
        )}
      </div>

      <div style={{ display: "none" }}>
        <div ref={printRef} className="w-full text-neutral-900 bg-white p-8">
          {activeConfig && (() => {
            const r = activeConfig;
            const prodName = getProductOrCategoryName(r);
            return (
              <div className="space-y-6">
                <div className="flex items-center justify-between border-b border-neutral-200 pb-4 mb-4">
                  <div>
                    <div className="flex items-center gap-2 mb-1"><span className="text-xs font-semibold text-neutral-900 uppercase">Consulta de Rota</span><span className={`px-2.5 py-0.5 text-xs font-semibold rounded-none border border-neutral-300 bg-neutral-50 uppercase`}>{r.is_active ? "Ativa" : "Inativa"}</span></div>
                    <h1 className="text-2xl font-bold text-neutral-950">{prodName}</h1>
                  </div>
                  <div className="text-right text-xs text-neutral-500 font-mono">ID: {r.id}<br />Lookup ID: {r.lookup_id}</div>
                </div>

                <div className="bg-neutral-50 p-4 rounded-none border border-neutral-200 text-xs space-y-1 font-mono text-neutral-700">
                  <p><b>Tipo:</b> {r.config_type} ({r.entity_type})</p><p><b>URL:</b> {r.page_url}</p><p><b>Método:</b> {r.integration_method || "—"}</p>
                </div>

                {r.page_configs?.offer_panel && (
                  <div className="bg-white p-4 rounded-none border border-neutral-200 shadow-sm break-inside-avoid">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-900 flex items-center gap-1.5 mb-3 border-b border-neutral-100 pb-2"><Layers size={14} /> Offer Panel</h4>
                    <PanelProduct config={r.page_configs} />
                  </div>
                )}
                {r.integration_details && Object.keys(r.integration_details).length > 0 && (
                  <div className="bg-neutral-50 p-4 rounded-none border border-neutral-200 text-xs overflow-hidden break-inside-avoid"><h4 className="font-medium text-neutral-900 mb-2 uppercase text-[10px] tracking-wide flex items-center gap-1.5"><Code2 size={12} /> Integration Details</h4><pre className="font-mono text-[9px] text-neutral-600 whitespace-pre-wrap break-all bg-white p-2.5 rounded-none border border-neutral-200">{JSON.stringify(r.integration_details, null, 2)}</pre></div>
                )}
                {r.rules && Object.keys(r.rules).length > 0 && (
                  <div className="bg-neutral-50 p-4 rounded-none border border-neutral-200 text-xs overflow-hidden break-inside-avoid"><h4 className="font-medium text-neutral-900 mb-2 uppercase text-[10px] tracking-wide flex items-center gap-1.5"><SlidersHorizontal size={12} /> Rules</h4><pre className="font-mono text-[9px] text-neutral-600 whitespace-pre-wrap break-all bg-white p-2.5 rounded-none border border-neutral-200">{JSON.stringify(r.rules, null, 2)}</pre></div>
                )}
                {r.consent_configs && r.consent_configs.length > 0 && (
                  <div className="bg-white p-4 rounded-none border border-neutral-200 shadow-sm break-inside-avoid">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-900 flex items-center gap-1.5 mb-3 border-b border-neutral-100 pb-2"><FileText size={14} /> Consentimentos</h4>
                    <PanelConsents configs={r.consent_configs} />
                  </div>
                )}
                {r.page_faqs && r.page_faqs.length > 0 && (
                  <div className="bg-white p-4 rounded-none border border-neutral-200 shadow-sm break-inside-avoid">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-900 flex items-center gap-1.5 mb-3 border-b border-neutral-100 pb-2"><HelpCircle size={14} /> FAQs</h4>
                    <PanelFAQ faqs={r.page_faqs} isPrint={true} />
                  </div>
                )}
                {r.page_configs?.footer && (
                  <div className="pt-2 break-inside-avoid">
                    <PanelFooter footer={r.page_configs.footer} />
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}