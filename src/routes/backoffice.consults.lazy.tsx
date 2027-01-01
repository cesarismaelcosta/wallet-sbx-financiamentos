/**
 * ============================================================================
 * @fileoverview Monitor de Consultas e Visitas (Backoffice Otimizado)
 * @module Backoffice/Consults
 * @path src/routes/backoffice.consults.lazy.tsx
 *
 * =========================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: OLAP TEMPORAL DETERMINISM
 * =========================================================================
 * Torre de controle de topo de funil de alta performance. Utiliza payload enxuto
 * na listagem principal, filtros de data no servidor, importação dinâmica do Excel
 * e carregamento sob demanda no Sheet de auditoria.
 *
 * [MUDANÇAS ARQUITETURAIS - 1:N OFFERS]:
 * Com a introdução do Cart Preservation, uma visita passou a possuir N ofertas.
 * A extração `visit_offers[0]` foi substituída pelo "Extrator Temporal Determinístico",
 * que ordena as ofertas por `created_at DESC` em memória, assegurando que o Analista
 * visualizará sempre o último pageview / última intenção do lead.
 *
 * [EVENT-LEVEL CONTEXT & RENDERIZAÇÃO INCONDICIONAL]:
 * 1. {Backward Compatibility}: Se não houver amarração do update (legacy), fallback para raiz.
 * 2. {Safe Merge}: Mescla do layout da raiz com os dados do update, evitando
 *    que payloads magros do Fast Path apaguem a renderização do frontend.
 * 3. {UI Resilience}: A renderização incondicional foi restaurada. Painéis como FAQ
 *    e Product assumem a responsabilidade de não renderizar se não houver dados,
 *    em vez do Sheet derrubar a tela antecipadamente com validações estritas.
 *
 * [ENTERPRISE ZERO-TRUST - OBFUSCATION V3]:
 * - As antigas queries diretas PostgREST foram blindadas e substituídas de forma
 *   cirúrgica pelos RPCs `get_backoffice_consults` e `get_backoffice_consult_details`.
 *   O esquema de tabelas financeiras agora encontra-se 100% oculto da aba Network (F12).
 *
 * [EXPORTAR EXCEL]: traz a lista inteira, não só a página da tela: busca pela mesma RPC da lista, em lotes de 200
 * (máximo da RPC), com os mesmos filtros (inclusive Situação) e a mesma permissão. O filtro de status vale para a lista
 * inteira.
 *
 * [CARTÕES]: contam as mesmas linhas da lista, com os mesmos filtros (RPC visit_stats): uma por consulta, simulação ou
 * ida a site parceiro. A mesma visita pode ter mais de uma linha.
 *
 * =========================================================================
 * ⚙️ DEPENDÊNCIA DE INFRAESTRUTURA (POSTGRESQL RPCs)
 * =========================================================================
 * Para que este componente funcione, as seguintes Stored Procedures DEVEM
 * existir no Supabase:
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 1: Listagem Geral de Consultas (Otimizada com CTE)
 * -------------------------------------------------------------------------
 * [ATUALIZADO - 2026-09-13]: A assinatura mudou — não recebe mais
 * p_allowed_partners/p_allowed_products como parâmetro vindo do cliente.
 * A resolução de permissões agora é feita inteiramente dentro da função,
 * via current_backoffice_actor() (mesmo padrão do restante do backoffice),
 * fechando a possibilidade de um cliente malicioso forjar esses arrays.
 * [FIX F6 - 2026-09-16]: sem teto em p_limit, uma chamada direta ao RPC
 * podia extrair qualquer volume de PII numa única página. Adicionado
 * p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) no início.
 *
 * [SECURITY FIX F8 - 2026-09-16]: a tela fazia um segundo
 * supabase.from("visit_updates") direto (só visit_id/action, sem PII, mas
 * ainda uma leitura crua, protegida só por "é do backoffice", sem escopo de
 * parceiro) para descobrir quais visitas tiveram contato. Corrigido
 * calculando "has_contact" aqui dentro, já escopado pela mesma CTE
 * (paginated_results só contém visitas dentro do allowed_partners/
 * allowed_products do usuário) — elimina essa última leitura direta na tela.
 * [LGPD] p_search: busca nome/CPF no banco, porque a lista vem mascarada.
 * CREATE OR REPLACE FUNCTION public.get_backoffice_consults(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_partner_ids integer[] DEFAULT NULL::integer[], p_product_ids integer[] DEFAULT NULL::integer[], p_search text DEFAULT NULL::text, p_status text[] DEFAULT NULL::text[])
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *   v_result JSONB;
 *   v_actor RECORD;
 *   v_effective_partners TEXT[];
 *   v_effective_products TEXT[];
 * BEGIN
 *   p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
 *
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL THEN
 *       RETURN '[]'::jsonb;
 *   END IF;
 *
 *   IF v_actor.role IN ('admin', 'manager') THEN
 *       v_effective_partners := ARRAY['*'];
 *       v_effective_products := ARRAY['*'];
 *   ELSE
 *       SELECT COALESCE(ARRAY_AGG(value::TEXT), '{}'::TEXT[]) INTO v_effective_partners
 *       FROM jsonb_array_elements_text(v_actor.allowed_partners);
 *
 *       SELECT COALESCE(ARRAY_AGG(value::TEXT), '{}'::TEXT[]) INTO v_effective_products
 *       FROM jsonb_array_elements_text(v_actor.allowed_products);
 *   END IF;
 *
 *   WITH paginated_results AS (
 *     SELECT
 *       v.id AS v_id, vu.id AS vu_id, vu.action, vu.created_at, vu.partner_id, vu.product_id, vu.raw_payload,
 *       v.utm_source, v.state,
 *       p.id AS p_id, p.name AS p_name, p.logo_url AS p_logo_url,
 *       pt.id AS pt_id, pt.name AS pt_name
 *     FROM visit_updates vu
 *     JOIN visits v ON vu.visit_id = v.id
 *     LEFT JOIN partners p ON vu.partner_id = p.id
 *     LEFT JOIN product_types pt ON vu.product_id = pt.id
 *     WHERE vu.action IN ('SIMULATE', 'CONSULT', 'REDIRECT')
 *       AND (p_search IS NULL OR btrim(p_search) = '' OR EXISTS (
 *           SELECT 1 FROM visit_entities ves
 *           WHERE ves.visit_id = v.id
 *             AND (ves.name ILIKE '%' || btrim(p_search) || '%'
 *                  OR (regexp_replace(p_search, '\D', '', 'g') <> ''
 *                      AND regexp_replace(coalesce(ves.document, ''), '\D', '', 'g') LIKE '%' || regexp_replace(p_search, '\D', '', 'g') || '%'))))
 *       AND (p_date_from IS NULL OR vu.created_at >= p_date_from)
 *       AND (p_date_to IS NULL OR vu.created_at <= p_date_to)
 *       AND (p_partner_ids IS NULL OR vu.partner_id = ANY(p_partner_ids))
 *       AND (p_product_ids IS NULL OR vu.product_id = ANY(p_product_ids))
 *       -- Situação da tela, pela ação gravada
 *       AND (p_status IS NULL OR CASE vu.action WHEN 'SIMULATE' THEN 'SIMULAÇÃO' WHEN 'CONSULT' THEN 'CONSULTA' WHEN 'REDIRECT' THEN 'PARCEIRO' END = ANY(p_status))
 *       AND (
 *         v_effective_partners IS NULL
 *         OR '{"*"}'::TEXT[] <@ v_effective_partners
 *         OR vu.partner_id::TEXT = ANY(v_effective_partners)
 *       )
 *       AND (
 *         v_effective_products IS NULL
 *         OR '{"*"}'::TEXT[] <@ v_effective_products
 *         OR vu.product_id::TEXT = ANY(v_effective_products)
 *       )
 *     ORDER BY vu.created_at DESC
 *     LIMIT p_limit OFFSET p_offset
 *   )
 *   SELECT jsonb_agg(
 *     jsonb_build_object(
 *       'id', pr.v_id, 'row_id', pr.vu_id, 'action', pr.action, 'created_at', pr.created_at,
 *       'partner_id', pr.partner_id, 'product_id', pr.product_id, 'raw_payload', pr.raw_payload,
 *       'utm_source', pr.utm_source, 'state', pr.state,
 *       'partners', CASE WHEN pr.p_id IS NOT NULL THEN jsonb_build_object('name', pr.p_name, 'logo_url', pr.p_logo_url) ELSE NULL END,
 *       'product_types', CASE WHEN pr.pt_id IS NOT NULL THEN jsonb_build_object('name', pr.pt_name) ELSE NULL END,
 *       'visit_entities', (SELECT jsonb_agg(jsonb_build_object('name', ve.name, 'document', public.mask_document(ve.document), 'phone', public.mask_phone(ve.phone), 'email', public.mask_email(ve.email))) FROM visit_entities ve WHERE ve.visit_id = pr.v_id),
 *       'visit_offers', (
 *          SELECT jsonb_agg(jsonb_build_object(
 *           'visit_update_id', vo.visit_update_id, 'offer_id', vo.offer_id, 'offer_description', vo.offer_description,
 *           'offer_value', vo.offer_value, 'event_id', vo.event_id, 'event_description', vo.event_description,
 *           'event_start_date', vo.event_start_date, 'event_end_date', vo.event_end_date, 'created_at', vo.created_at,
 *           'category_types', jsonb_build_object('name', ct.name)
 *          ))
 *          FROM visit_offers vo LEFT JOIN category_types ct ON vo.category_id = ct.id
 *          WHERE vo.visit_id = pr.v_id
 *       ),
 *       -- [FIX F8]: calcula "houve contato?" aqui dentro, já escopado pela mesma
 *       -- CTE (pr.v_id só existe se a visita já passou pelo filtro de
 *       -- allowed_partners/allowed_products acima). Elimina a necessidade do
 *       -- frontend fazer supabase.from("visit_updates") direto depois.
 *       'has_contact', EXISTS (
 *         SELECT 1 FROM visit_updates vuc
 *         WHERE vuc.visit_id = pr.v_id AND UPPER(vuc.action) LIKE '%CONTACT%'
 *       )
 *     )
 *   ) INTO v_result
 *   FROM paginated_results pr;
 *
 *   RETURN COALESCE(v_result, '[]'::jsonb);
 * END;
 * $function$;
 * -- EXECUTE: authenticated (postgres dono)
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 2: Detalhes Profundos da Consulta (Modal)
 * -------------------------------------------------------------------------
 * [SECURITY FIX - 2026-09-13]: Esta função estava SEM checagem de autorização,
 * permitindo que qualquer usuário autenticado (não apenas staff do backoffice)
 * chamasse o RPC com um p_visit_update_id arbitrário e obtivesse PII completo
 * do lead (nome, CPF/CNPJ, telefone, e-mail, data de nascimento, IP, geo).
 * Corrigido adicionando o mesmo gate usado em get_backoffice_simulation_details.
 * Aplicado em dev e homologação.
 * [SECURITY FIX - 2026-09-15]: O gate acima só checava "é algum usuário
 * backoffice ativo?", sem restringir o registro ao partner_id/product_id do
 * usuário — ao contrário de get_backoffice_consults (PROCEDURE 1), que já
 * filtrava por allowed_partners/allowed_products. Um "viewer" restrito a um
 * parceiro conseguia puxar PII completa de consultas de OUTROS parceiros,
 * bastando saber o UUID. Corrigido replicando o mesmo filtro de escopo usado
 * na listagem. Migration: 20260915180000_fix_backoffice_detail_rpc_scope.sql
 * — aplicar em dev e homologação.
 * CREATE OR REPLACE FUNCTION public.get_backoffice_consult_details(p_visit_update_id uuid)
 * RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
 * SET search_path TO 'public', 'pg_temp' AS $$
 * DECLARE
 *   v_result JSONB;
 *   v_actor RECORD;
 *   v_allowed_partners JSONB;
 *   v_allowed_products JSONB;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL THEN
 *       RETURN jsonb_build_object('error', 'forbidden');
 *   END IF;
 *
 *   v_allowed_partners := v_actor.allowed_partners;
 *   v_allowed_products := v_actor.allowed_products;
 *   IF v_actor.role IN ('admin', 'manager') THEN
 *     v_allowed_partners := '["*"]'::jsonb;
 *     v_allowed_products := '["*"]'::jsonb;
 *   END IF;
 *
 *   SELECT jsonb_build_object(
 *     'id', vu.id, 'action', vu.action, 'created_at', vu.created_at, 'partner_id', vu.partner_id,
 *     'product_id', vu.product_id, 'raw_payload', vu.raw_payload,
 *     'partners', CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('name', p.name, 'logo_url', p.logo_url) ELSE NULL END,
 *     'product_types', CASE WHEN pt.id IS NOT NULL THEN jsonb_build_object('name', pt.name) ELSE NULL END,
 *     'visits', jsonb_build_array(jsonb_build_object(
 *         'id', v.id, 'utm_source', v.utm_source, 'utm_campaign', v.utm_campaign, 'country', v.country,
 *         'state', v.state, 'city', v.city, 'ip_address', v.ip_address, 'operating_system', v.operating_system,
 *         'device_type', v.device_type, 'origin_url', v.origin_url, 'target_url', v.target_url, 'raw_payload', v.raw_payload,
 *         'visit_entities', (
 *            SELECT jsonb_agg(jsonb_build_object('id', ve.id, 'name', ve.name, 'document', ve.document, 'phone', ve.phone, 'email', ve.email, 'birth_date', ve.birth_date, 'gender', ve.gender, 'entity_type', ve.entity_type, 'entity_details', ve.entity_details)) FROM visit_entities ve WHERE ve.visit_id = v.id
 *         ),
 *         'visit_offers', (
 *            SELECT jsonb_agg(jsonb_build_object('id', vo.id, 'visit_id', vo.visit_id, 'visit_update_id', vo.visit_update_id, 'manager_name', vo.manager_name, 'seller_id', vo.seller_id, 'legal_name', vo.legal_name, 'trade_name', vo.trade_name, 'event_id', vo.event_id, 'event_description', vo.event_description, 'event_start_date', vo.event_start_date, 'event_end_date', vo.event_end_date, 'offer_id', vo.offer_id, 'offer_description', vo.offer_description, 'offer_value', vo.offer_value, 'category_id', vo.category_id, 'created_at', vo.created_at, 'subcategory', vo.subcategory, 'category_types', CASE WHEN ct.id IS NOT NULL THEN jsonb_build_object('name', ct.name) ELSE NULL END)) FROM visit_offers vo LEFT JOIN category_types ct ON vo.category_id = ct.id WHERE vo.visit_id = v.id
 *         ),
 *         'visit_consents', (
 *            SELECT jsonb_agg(jsonb_build_object('id', vc.id, 'consent_id', vc.consent_id, 'accepted', vc.accepted, 'accepted_at', vc.accepted_at, 'created_at', vc.created_at, 'ip_address', vc.ip_address, 'country', vc.country, 'state', vc.state, 'city', vc.city, 'operating_system', vc.operating_system, 'device_type', vc.device_type, 'origin_details', vc.origin_details, 'page_snapshot', vc.page_snapshot, 'visit_update_id', vc.visit_update_id)) FROM visit_consents vc WHERE vc.visit_id = v.id
 *         )
 *     ))
 *   ) INTO v_result FROM visit_updates vu JOIN visits v ON vu.visit_id = v.id LEFT JOIN partners p ON vu.partner_id = p.id LEFT JOIN product_types pt ON vu.product_id = pt.id
 *   WHERE vu.id = p_visit_update_id
 *     -- [FIX]: registro tem que estar dentro do escopo do usuário logado.
 *     AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? vu.partner_id::TEXT)
 *     AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? vu.product_id::TEXT);
 *   -- [LGPD] (migração 20260930190200): registra quem abriu o detalhe.
 *   --   log_pii_view (mig. 20260930190300) grava 1 linha em login_history_details por registro aberto
 *   --   (uma vez por registro em cada entrada no menu; reabrir no mesmo grupo não duplica)
 *   --   (quem, registro, hash do CPF, IP, UA), ligada à última página visitada pelo usuário
 *   --   (linha 'page_view' do menu onde ele está). Não cria linha nova em login_history.
 *   IF v_result IS NOT NULL THEN
 *     PERFORM public.log_pii_view('consult', p_visit_update_id);
 *   END IF;
 *   RETURN v_result;
 * END;
 * $$;
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 3: Cartões do topo (contagens)
 * -------------------------------------------------------------------------
 * Conta as linhas da lista (PROCEDURE 1), com os mesmos filtros e o mesmo escopo de parceiro e produto.
 * CREATE OR REPLACE FUNCTION public.visit_stats(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_partner_ids bigint[] DEFAULT NULL::bigint[], p_product_ids integer[] DEFAULT NULL::integer[], p_search text DEFAULT NULL::text, p_status text[] DEFAULT NULL::text[])
 *  RETURNS TABLE(total bigint, consultas bigint, sites_parceiros bigint, simulacoes bigint)
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_user  public.backoffice_users;
 *   v_parts text[];
 *   v_prods text[];
 * begin
 *   select * into v_user
 *   from public.backoffice_users
 *   where lower(email) = lower(coalesce(case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end,''))
 *     and is_active = true;
 *
 *   if v_user.id is null then
 *     raise exception 'not authorized';
 *   end if;
 *
 *   if v_user.role = 'viewer' then
 *     v_parts := array(select jsonb_array_elements_text(coalesce(v_user.allowed_partners, '[]'::jsonb)));
 *     v_prods := array(select jsonb_array_elements_text(coalesce(v_user.allowed_products, '[]'::jsonb)));
 *   end if;
 *
 *   -- Conta as mesmas linhas da lista (get_backoffice_consults), com os mesmos filtros: uma por consulta, simulação ou ida a
 *   -- site parceiro. [FIX F4]: partner_id e product_id vivem em visit_updates, a tabela contada aqui.
 *   return query
 *   select
 *     count(*)::bigint,
 *     count(*) filter (where vu.action = 'CONSULT')::bigint,
 *     count(*) filter (where vu.action = 'REDIRECT')::bigint,
 *     count(*) filter (where vu.action = 'SIMULATE')::bigint
 *   from public.visit_updates vu
 *   where vu.action in ('SIMULATE', 'CONSULT', 'REDIRECT')
 *     and (p_from is null or vu.created_at >= p_from)
 *     and (p_to   is null or vu.created_at <= p_to)
 *     and (v_parts is null or '*' = any(v_parts) or vu.partner_id::text = any(v_parts))
 *     and (v_prods is null or '*' = any(v_prods) or vu.product_id::text = any(v_prods))
 *     and (p_partner_ids is null or vu.partner_id = any(p_partner_ids))
 *     and (p_product_ids is null or vu.product_id = any(p_product_ids))
 *     and (p_status is null or case vu.action when 'SIMULATE' then 'SIMULAÇÃO' when 'CONSULT' then 'CONSULTA' when 'REDIRECT' then 'PARCEIRO' end = any(p_status))
 *     and (p_search is null or btrim(p_search) = '' or exists (
 *           select 1 from public.visit_entities e
 *           where e.visit_id = vu.visit_id
 *             and (e.name ilike '%' || btrim(p_search) || '%'
 *                  or (regexp_replace(p_search, '\D', '', 'g') <> ''
 *                      and regexp_replace(coalesce(e.document, ''), '\D', '', 'g') like '%' || regexp_replace(p_search, '\D', '', 'g') || '%'))));
 * end;
 * $function$
 * -- EXECUTE: authenticated (postgres dono)
 * ============================================================================
 *
 * [BANCO] RPCs que a tela chama (assinatura e retorno; SQL completo neste cabeçalho, igual ao
 * do baseline, supabase/migrations/20261217210000_baseline.sql):
 *   get_backoffice_consults(p_limit int default 50, p_offset int default 0, p_date_from timestamptz default null,
 *     p_date_to timestamptz default null, p_partner_ids int[] default null, p_product_ids int[] default null,
 *     p_search text default null, p_status text[] default null) -> jsonb
 *   visit_stats(p_from timestamptz default null, p_to timestamptz default null, p_partner_ids bigint[] default null,
 *     p_product_ids int[] default null, p_search text default null, p_status text[] default null)
 *     -> table(total, consultas, sites_parceiros, simulacoes)
 *   get_backoffice_consult_details(p_visit_update_id uuid) -> jsonb
 *
 * Histórico:
 * - 01/01/2027: rodapé do painel com PDF (ícone e nome do botão dos relatórios), Passos (painel StepsPanel, por cima) e Fechar.
 * - 31/12/2026: o resumo das funções do banco diz onde está o SQL completo: neste cabeçalho (v228). Nada muda no funcionamento.
 * - 31/12/2026: opções dos filtros pela RPC `get_backoffice_filter_options` (`src/lib/backoffice-filter-options.ts`), que já devolve só o que o
 *   usuário pode ver, e não mais lendo as tabelas direto (v227).
 * - 30/12/2026: a impressão não copia mais os scripts da página (v208).
 * - 25/12/2026: o filtro Situação passa a ser feito no banco (p_status em get_backoffice_consults): vale para a lista
 *   inteira, e não só para a página aberta. Os cartões contam as mesmas linhas da lista e seguem todos os filtros,
 *   inclusive Situação e busca (visit_stats); "Total de visitas (filtro)" vira "Total (filtro)" (v113).
 * - 25/12/2026: no período personalizado, o último dia entra inteiro (v108).
 * - 25/12/2026: comentários nas funções que não tinham e volta dos comentários antigos que tinham saído (v107). Nada muda na tela.
 * - 25/12/2026: SQL completo de get_backoffice_consults, igual ao do banco (v105).
 * - 25/12/2026: assinaturas das RPCs da tela no cabeçalho; a RPC get_backoffice_consults deixa de aceitar
 *   service_role (v100).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 *
 * [BANCO] migração 20261123140000 — só sessão de login Google libera dados do backoffice:
 *   current_backoffice_actor(), check_user_role(), is_current_user_backoffice(),
 *   is_current_user_backoffice_admin() e get_backoffice_session() exigem no token
 *   amr @> [{"method":"sso/saml"}] (migração 20261130120000).
 *   visit_stats: o e-mail do token só vale com public.is_current_user_backoffice().
 *   get_backoffice_consults / get_backoffice_consult_details: via current_backoffice_actor().
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { RefreshCw, Search, Filter, FileSpreadsheet, ChevronDown, ChevronLeft, ChevronRight, FileDown, ListOrdered, Loader2, Calendar as CalendarIcon, Camera } from "lucide-react";
import { DateRange } from "react-day-picker";
import { useAuth } from "@/integrations/auth/AuthContext";

import { Button } from "@/components/ui/button";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Calendar } from "@/components/ui/calendar";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { StepsPanel, formatStepDate, type StepsSource } from "@/components/backoffice/StepsPanel";
import { toast } from "sonner";

// Fábrica de Painéis Compartilhados
import { PanelProduct } from "@/features/financial-hub/components/shared/renderes/PanelProduct";
import { PanelOffer } from "@/features/financial-hub/components/shared/renderes/PanelOffer";
import { PanelSeller } from "@/features/financial-hub/components/shared/renderes/PanelSeller";
import { PanelEntity } from "@/features/financial-hub/components/shared/renderes/PanelEntity";
import { PanelAcceptedConsents } from "@/features/financial-hub/components/shared/renderes/PanelAcceptedConsents";
import { PanelConsents } from "@/features/financial-hub/components/shared/renderes/PanelConsents";
import { PanelFAQ } from "@/features/financial-hub/components/shared/renderes/PanelFAQ";
import { PanelFooter } from "@/features/financial-hub/components/shared/renderes/PanelFooter";
import { PanelVisit } from "@/features/financial-hub/components/shared/renderes/PanelVisit";

import { supabase } from "@/integrations/supabase/client";
import { fetchFilterOptions } from "@/lib/backoffice-filter-options";
import type { FaqItem, PageConfigs } from "@/features/financial-hub/components/shared/types";
import type { RpcArgs } from "@/integrations/supabase/client";
import { printHead } from "@/lib/print-head";

export type ConsultEntity = {
  name?: string | null;
  document?: string | null;
  phone?: string | null;
  email?: string | null;
  birth_date?: string | null;
  gender?: string | null;
  entity_type?: string | null;
  entity_details?: Record<string, unknown> | null;
};

export type ConsultOffer = {
  offer_description?: string | null;
  offer_value?: number | null;
  manager_name?: string | null;
  legal_name?: string | null;
  event_end_date?: string | null;
  name?: string | null;
  logo_url?: string | null;
  [key: string]: unknown;
};

export type ConsultRow = {
  id: string;
  row_id?: string;
  created_at: string | null;
  product_types?: { name?: string } | null;
  partners?: { name?: string; logo_url?: string } | null;
  utm_source?: string | null;
  state?: string | null;
  visit_entities?: ConsultEntity | null;
  visit_offers?: ConsultOffer | null;
  visit_consents?: Array<Record<string, unknown>> | null;
  all_offers?: ConsultOffer[];
  has_contact?: boolean;
  action?: string | null;
  raw_payload?: unknown;
  [key: string]: unknown;
};

/** Oferta da visita (visit_offers), com o update a que pertence. */
type VisitOfferRow = ConsultOffer & { visit_update_id?: string | null; created_at?: string | null };

/** Aceite da visita (visit_consents), com o update a que pertence. */
type VisitConsentRow = Record<string, unknown> & { visit_update_id?: string | null };

/** Visita como vem em get_backoffice_consult_details (visits[0]). */
type ConsultVisit = {
  id: string;
  visit_offers?: VisitOfferRow[] | VisitOfferRow | null;
  visit_consents?: VisitConsentRow[] | VisitConsentRow | null;
  visit_entities?: ConsultEntity[] | ConsultEntity | null;
  raw_payload?: unknown;
  [key: string]: unknown;
};

/** Detalhe de uma consulta (get_backoffice_consult_details). */
type ConsultDetail = {
  id?: string;
  visits?: ConsultVisit[] | ConsultVisit | null;
  created_at: string | null;
  action?: string | null;
  raw_payload?: unknown;
  partner_id?: number | null;
  product_id?: number | null;
  partners?: ConsultRow["partners"];
  product_types?: ConsultRow["product_types"];
};

/** Partes do raw_payload usadas no detalhe (configuração do produto gravada na visita). */
type ConsultRawPayload = {
  page_configs?: PageConfigs | null;
  page_faqs?: FaqItem[] | FaqItem | null;
  consent_configs?: Array<Record<string, unknown>> | null;
};

export const Route = createLazyFileRoute("/backoffice/consults")({
  component: ConsultsPage,
});

const safeArray = <T,>(data: T | T[] | null | undefined): T[] => {
  if (!data) return [];
  return Array.isArray(data) ? data : [data];
};

// Cores originais mantidas
const STATUS_STYLES: Record<string, string> = {
  visita: "bg-chart-2/10 text-chart-2",
  simulacao: "bg-primary/10 text-primary",
  consulta: "bg-chart-3/10 text-chart-3",
  parceiro: "bg-chart-5/10 text-chart-5",
  default: "bg-muted text-muted-foreground",
};

function statusClass(status: string) {
  const key = status
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return STATUS_STYLES[key] ?? STATUS_STYLES.default;
}

const BRL = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

function formatDate(iso: string | null) {
  if (!iso) return { d: "—", h: "" };
  const dt = new Date(iso);
  return {
    d: dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }),
    h: dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
  };
}

export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return isMobile;
}

/** Lote do botão Excel: o máximo que a RPC da lista devolve por chamada. */
const EXPORT_BATCH_SIZE = 200;

/** Situação da linha, pela ação gravada na visita. */
function getVisitStatus(r: Record<string, unknown>): string {
  const act = (String(r.action ?? "")).toUpperCase();
  if (act.includes("SIMULATE")) return "SIMULAÇÃO";
  if (act.includes("CONSULT")) return "CONSULTA";
  if (act.includes("REDIRECT")) return "PARCEIRO";
  return "CONSULTA";
}

/** Linha da lista a partir do JSON da RPC (na página e no botão Excel). */
function toConsultRow(u: Record<string, unknown>): ConsultRow {
  const entity = safeArray(u.visit_entities)[0] || null;

  const visitOffers = safeArray(u.visit_offers as VisitOfferRow[] | VisitOfferRow | null);
  let updateOffers = visitOffers.filter((o) => o.visit_update_id === u.row_id);

  // Se a busca pelo update não retornou nada, varre a raiz por legado (ofertas sem update_id gravado)
  if (updateOffers.length === 0) {
    updateOffers = visitOffers.filter((o) => !o.visit_update_id);
  }

  const sortedOffers = updateOffers.sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
  );

  let eventPayload = {};
  if (typeof u.raw_payload === "string") {
    try {
      eventPayload = JSON.parse(u.raw_payload);
    } catch (e) {
      // raw_payload não é JSON válido: mantém o objeto vazio
    }
  } else {
    eventPayload = u.raw_payload || {};
  }

  return {
    id: u.id,
    row_id: u.row_id,
    created_at: u.created_at,
    action: u.action,
    utm_source: u.utm_source,
    state: u.state,
    visit_entities: entity,
    visit_offers: sortedOffers[0] || {},
    all_offers: sortedOffers,
    partner_id: u.partner_id,
    product_id: u.product_id,
    partners: u.partners,
    product_types: u.product_types,
    raw_payload: eventPayload,
    has_contact: Boolean(u.has_contact),
  } as ConsultRow; // montada a partir do JSON da função
}

/** Fim do dia: o calendário devolve o último dia à meia-noite, e assim ele entra inteiro no período personalizado. */
const endOfDay = (day: Date) => {
  const end = new Date(day);
  end.setHours(23, 59, 59, 999);
  return end;
};

/** Tela Consultas e Visitas: totais, lista com filtros, painel de detalhe, Excel e impressão da ficha. */
function ConsultsPage() {
  const { backofficeUser } = useAuth();
  const isMobile = useIsMobile();
  const [rows, setRows] = useState<ConsultRow[]>([]);
  const [search, setSearch] = useState("");

  const [selectedStatus, setSelectedStatus] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState<"30" | "90" | "all" | "custom">("30");
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  const [selectedPartners, setSelectedPartners] = useState<string[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);

  const [partnersList, setPartnersList] = useState<{ id: number; name: string }[]>([]);
  const [productsList, setProductsList] = useState<{ id: number; name: string }[]>([]);

  const [activeConsult, setActiveConsult] = useState<ConsultRow | null>(null);
  // Atualização da visita aberta (a consulta) e painel "Passos" (StepsPanel), por cima do painel da consulta
  const [activeUpdateId, setActiveUpdateId] = useState<string | null>(null);
  const [stepsSource, setStepsSource] = useState<StepsSource | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const printRef = useRef<HTMLDivElement>(null);

  const [stats, setStats] = useState({ total: 0, consultas: 0, sites_parceiros: 0, simulacoes: 0 });

  useEffect(() => {
    /** Opções dos filtros. O banco já devolve só os parceiros e produtos liberados para o usuário. */
    async function loadDropdowns() {
      if (!backofficeUser) return;
      const options = await fetchFilterOptions();
      setPartnersList(options.partners);
      setProductsList(options.products);
    }
    loadDropdowns();
  }, [backofficeUser]);

  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const PAGE_SIZE = 50;
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!backofficeUser) return;
    const timeoutId = setTimeout(() => {
      setPage(0);
      load(0);
      loadStats();
    }, 400);
    return () => clearTimeout(timeoutId);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando os filtros mudam
  }, [search, selectedPartners, selectedProducts, selectedStatus, dateRange, customRange]);

  /** Início e fim do período escolhido, iguais para a lista, o Excel e os cartões. Período incompleto: os dois vazios. */
  const getSelectedPeriod = () => {
    let p_date_from: string | null = null;
    let p_date_to: string | null = null;

    if (dateRange === "30") {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      p_date_from = d.toISOString();
    } else if (dateRange === "90") {
      const d = new Date();
      d.setDate(d.getDate() - 90);
      p_date_from = d.toISOString();
    } else if (dateRange === "custom" && customRange?.from && customRange?.to) {
      p_date_from = customRange.from.toISOString();
      p_date_to = endOfDay(customRange.to).toISOString();
    }

    return { p_date_from, p_date_to };
  };

  /** Uma parte da lista, com os filtros da tela (usada pela página e pelo botão Excel). */
  const fetchConsults = (limit: number, offset: number) => {
    const { p_date_from, p_date_to } = getSelectedPeriod();

    // =========================================================================
    // [ENTERPRISE ZERO-TRUST]: Consulta de Listagem via RPC do PostgreSQL
    // =========================================================================
    return supabase.rpc("get_backoffice_consults", {
      // [LGPD]: a lista traz o CPF mascarado -- a busca por nome/CPF é feita no banco.
      p_search: search.trim() !== "" ? search.trim() : null,
      p_limit: limit,
      p_offset: offset,
      p_date_from,
      p_date_to,
      p_partner_ids: selectedPartners.length > 0 ? selectedPartners.map(Number) : null,
      p_product_ids: selectedProducts.length > 0 ? selectedProducts.map(Number) : null,
      p_status: selectedStatus.length > 0 ? selectedStatus : null,
    } as RpcArgs<"get_backoffice_consults">);
  };

  /**
   * Busca uma página da lista (50 linhas). Pede 51: se a 51ª vier, existe próxima página.
   * Os filtros, inclusive a Situação, e a permissão por parceiro e produto são aplicados no banco
   * (RPC get_backoffice_consults).
   */
  async function load(targetPage: number) {
    if (!backofficeUser) return;
    setLoading(true);
    try {
      const offset = targetPage * PAGE_SIZE;

      const { data: rpcData, error: rpcError } = await fetchConsults(PAGE_SIZE + 1, offset);
      if (rpcError) throw new Error(rpcError.message);

      const visitsData = (rpcData as Record<string, unknown>[] | null) || [];
      if (!visitsData || visitsData.length === 0) {
        setRows([]);
        setTotalPages(targetPage + 1);
        return;
      }

      const hasMore = visitsData.length > PAGE_SIZE;
      const slicedData = hasMore ? visitsData.slice(0, PAGE_SIZE) : visitsData;
      setTotalPages(hasMore ? targetPage + 2 : targetPage + 1);

      // [SECURITY FIX F8]: antes fazia supabase.from("visit_updates") direto
      // (só visit_id/action, sem PII, mas ainda uma leitura crua na tabela,
      // protegida só por "é do backoffice", sem escopo de parceiro) para
      // descobrir quais visitas tiveram contato. Corrigido: get_backoffice_consults
      // agora já devolve "has_contact" calculado internamente (mesmo escopo da
      // CTE principal), eliminando essa última leitura direta na tela.
      const normalized = slicedData.map(toConsultRow);

      // [LGPD]: o filtro de busca agora é aplicado no banco (p_search).
      setRows(normalized);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Falha ao carregar listagem.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  /**
   * Cartões do topo: contam as linhas da lista, com os mesmos filtros (RPC visit_stats). Se der erro, ficam os números
   * anteriores e o erro vai para o console.
   */
  async function loadStats() {
    try {
      const { p_date_from: p_from, p_date_to: p_to } = getSelectedPeriod();

      // [SECURITY FIX F7]: antes fazia supabase.from("visit_updates") direto, com
      // join trazendo visit_entities(name, document, phone, email) — PII crua —
      // sem nenhuma restrição de parceiro/produto na RLS (que só exige "é do
      // backoffice", não escopo por parceiro). Corrigido chamando a RPC
      // visit_stats, que aplica o mesmo escopo de allowed_partners/allowed_products
      // usado no resto do backoffice e devolve só contagens agregadas, nunca PII.
      const { data, error } = await supabase.rpc("visit_stats", {
        p_from,
        p_to,
        p_partner_ids: selectedPartners.length > 0 ? selectedPartners.map(Number) : null,
        p_product_ids: selectedProducts.length > 0 ? selectedProducts.map(Number) : null,
        p_search: search.trim() !== "" ? search.trim() : null,
        p_status: selectedStatus.length > 0 ? selectedStatus : null,
      } as RpcArgs<"visit_stats">);
      if (error) throw error;

      const s = data?.[0] ?? { total: 0, consultas: 0, sites_parceiros: 0, simulacoes: 0 };
      setStats({
        total: Number(s.total) || 0,
        consultas: Number(s.consultas) || 0,
        sites_parceiros: Number(s.sites_parceiros) || 0,
        simulacoes: Number(s.simulacoes) || 0,
      });
    } catch (e) {
      console.error("Erro ao calcular estatísticas com filtros:", e);
    }
  }

  // =========================================================================
  // [ENTERPRISE ZERO-TRUST]: Consulta de Detalhes via RPC do PostgreSQL
  // =========================================================================
  async function handleSelectConsult(row: ConsultRow) {
    setDetailLoading(true);
    setActiveConsult(row);
    setActiveUpdateId(row.row_id ?? null);

    try {
      const { data: detailData, error } = await supabase.rpc("get_backoffice_consult_details", {
        p_visit_update_id: row.row_id as string,
      });
      const updateData = detailData as ConsultDetail | null;

      if (error) {
        toast.error(`Erro ao carregar detalhes: ${error.message}`);
        return;
      }

      if (updateData) {
        const visit: ConsultVisit = safeArray<ConsultVisit>(updateData.visits)[0] || ({} as ConsultVisit);

        const rawOffers = safeArray(visit.visit_offers);
        let updateOffers = rawOffers.filter((o) => o.visit_update_id === updateData.id);
        if (updateOffers.length === 0) updateOffers = rawOffers.filter((o) => !o.visit_update_id); // legacy
        const mainOffer =
          updateOffers.sort(
            (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
          )[0] || null;

        // ✨ [CORREÇÃO]: A auditoria respeita rigorosamente o evento da timeline.
        const rawConsents = safeArray(visit.visit_consents);
        let updateConsents = rawConsents.filter((c) => c.visit_update_id === updateData.id);

        if (updateConsents.length === 0) updateConsents = rawConsents.filter((c) => !c.visit_update_id);

        const { raw_payload: _, ...cleanVisit } = visit;

        setActiveConsult({
          ...cleanVisit,
          created_at: updateData.created_at,
          action: updateData.action,
          raw_payload: updateData.raw_payload,
          partner_id: updateData.partner_id,
          product_id: updateData.product_id,
          partners: updateData.partners,
          product_types: updateData.product_types,
          has_contact: row.has_contact,

          visit_entities: safeArray(visit.visit_entities)[0] || null,
          visit_offers: mainOffer,
          visit_consents: updateConsents,
        });
      }
    } catch (e) {
      console.error("Erro inesperado no handleSelectConsult:", e);
    } finally {
      setDetailLoading(false);
    }
  }

  const statusOptions = ["SIMULAÇÃO", "CONSULTA", "PARCEIRO"];
  const handleSelectStatus = (status: string) => {
    if (status === "Todas") {
      setSelectedStatus([]);
      return;
    }
    setSelectedStatus((prev) =>
      Array.isArray(prev) && prev.includes(status)
        ? prev.filter((s) => s !== status)
        : [...(Array.isArray(prev) ? prev : []), status],
    );
  };

  /**
   * Exporta para Excel a lista inteira, e não só a página da tela: busca em lotes de 200, com os mesmos filtros da lista.
   * A biblioteca xlsx só é carregada no clique (importação dinâmica).
   */
  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const all = new Map<string, ConsultRow>(); // por linha: consulta nova durante a busca não repete outra
      for (let offset = 0; ; offset += EXPORT_BATCH_SIZE) {
        const { data, error } = await fetchConsults(EXPORT_BATCH_SIZE, offset);
        if (error) throw error;
        const batch = ((data as Record<string, unknown>[] | null) || []).map(toConsultRow);
        batch.forEach((r) => all.set(String(r.row_id), r));
        if (batch.length < EXPORT_BATCH_SIZE) break;
      }
      const toExport = [...all.values()];
      if (toExport.length === 0) {
        toast.error("Não há dados para exportar.");
        return;
      }
      const XLSX = await import("xlsx");
      const dataToExport = toExport.map((r) => {
        const created = formatDate(r.created_at);
        const entity = r.visit_entities || {};
        const offer = r.visit_offers || {};
        return {
          ID: r.id,
          Data: `${created.d} ${created.h}`,
          Cliente: entity.name || "—",
          Documento: entity.document || "—",
          Telefone: entity.phone || "—",
          "E-mail": entity.email || "—",
          Produto: r.product_types?.name || "—",
          Situação: getVisitStatus(r),
          Parceiro: r.partners?.name || "—",
          "UTM Source": r.utm_source || "—",
          UF: r.state || "—",
          "Descrição da Oferta": offer.offer_description || "—",
          "Valor da Oferta": offer.offer_value || 0,
          Organizador: offer.manager_name || "—",
          Vendedor: offer.legal_name || "—",
        };
      });
      const worksheet = XLSX.utils.json_to_sheet(dataToExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Consultas");
      XLSX.writeFile(workbook, `Monitor_Consultas_${new Date().toISOString().split("T")[0]}.xlsx`);
    } catch (err: unknown) {
      const msg = (err as { message?: string } | null)?.message || String(err);
      toast.error(`Erro ao exportar consultas: ${msg}`);
    } finally {
      setExporting(false);
    }
  };

  /**
   * Imprime a ficha da consulta aberta. Copia a ficha escondida (`printRef`) e os estilos da página para um iframe
   * temporário, espera meio segundo para os estilos carregarem, abre a impressão e remove o iframe.
   */
  const handlePrintSheet = () => {
    if (!printRef.current) return;
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    iframe.contentWindow?.document.write(
      `<html><head>${printHead()}<style>@page{margin:15mm;}body{background:white!important;}</style></head><body>${printRef.current.innerHTML}</body></html>`,
    );
    iframe.contentWindow?.document.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => document.body.removeChild(iframe), 1000);
    }, 500);
  };

  return (
    <div className="font-sans space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Consultas e Visitas</h1>
          <p className="text-sm text-muted-foreground">
            Acompanhe acessos, consultas, redirecionamentos e conversões em tempo real.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <button type="button" onClick={handleExportExcel} disabled={exporting} className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50">
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            Excel
          </button>
          <Button onClick={() => load(0)} disabled={loading} className="cta-gradient border-0 rounded-none text-white">
            <RefreshCw className={`mr-2 h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Total (filtro)", value: Number(stats.total).toLocaleString("pt-BR") },
          { label: "Consultas", value: Number(stats.consultas).toLocaleString("pt-BR") },
          { label: "Sites parceiros", value: Number(stats.sites_parceiros).toLocaleString("pt-BR") },
          { label: "Simulações geradas", value: Number(stats.simulacoes).toLocaleString("pt-BR") },
        ].map((t) => (
          <div key={t.label} className="rounded-none border border-border bg-card p-4 flex flex-col justify-between text-foreground shadow-xs">
            <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground whitespace-nowrap">{t.label}</div>
            <div className="mt-2 text-xl font-semibold tracking-tight whitespace-nowrap">{t.value}</div>
          </div>
        ))}
      </div>

      <div className="rounded-none border border-border bg-card flex flex-col shadow-xs">
        <div className="flex flex-col gap-3 border-b border-border p-4 bg-muted/50">
          <div className="lg:hidden">
            <Button
              variant="outline"
              onClick={() => setMobileFilterOpen(true)}
              className="w-full h-11 rounded-none gap-2 justify-start bg-card border-border text-foreground shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"
            >
              <GradientIcon icon={Filter} size={16} /> Filtros
            </Button>
          </div>
          <div className="flex flex-col lg:flex-row lg:items-center gap-4">
            <div className="relative w-full lg:flex-1 lg:max-w-md">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente ou CPF/CNPJ..."
                className="h-11 w-full rounded-none bg-card border border-border pl-5 pr-12 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground transition-all shadow-none"
              />
              <Search className="absolute right-4 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-muted-foreground" />
            </div>

            <div className="hidden lg:flex lg:items-center lg:gap-2 lg:ml-auto">
              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-10 w-[175px] rounded-none gap-2 bg-card border-border transition-colors text-foreground justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Filter className="h-3.5 w-3.5 opacity-50 shrink-0" />
                      <span className="truncate">
                        Parceiro: {selectedPartners.length === 0 ? "Todos" : `${selectedPartners.length} sel.`}
                      </span>
                    </span>
                    <ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56 p-0 rounded-none border-border shadow-xs" align="start">
                  <Command className="bg-card">
                    <CommandList>
                      <CommandGroup>
                        <CommandItem onSelect={() => setSelectedPartners([])} className="cursor-pointer text-foreground rounded-none">
                          <div
                            className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedPartners.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}
                          >
                            {selectedPartners.length === 0 && "✓"}
                          </div>
                          Todos Parceiros
                        </CommandItem>
                        {partnersList.map((p) => {
                          const isSelected = selectedPartners.includes(String(p.id));
                          return (
                            <CommandItem
                              key={p.id}
                              onSelect={() => {
                                if (isSelected)
                                  setSelectedPartners(selectedPartners.filter((id) => id !== String(p.id)));
                                else setSelectedPartners([...selectedPartners, String(p.id)]);
                              }}
                              className={`cursor-pointer rounded-none text-foreground ${isSelected ? "bg-accent font-medium" : ""}`}
                            >
                              <div
                                className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}
                              >
                                {isSelected && "✓"}
                              </div>
                              {p.name}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-10 w-[175px] rounded-none gap-2 bg-card border-border transition-colors text-foreground justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Filter className="h-3.5 w-3.5 opacity-50 shrink-0" />
                      <span className="truncate">
                        Produto: {selectedProducts.length === 0 ? "Todos" : `${selectedProducts.length} sel.`}
                      </span>
                    </span>
                    <ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56 p-0 rounded-none border-border shadow-xs" align="start">
                  <Command className="bg-card">
                    <CommandList>
                      <CommandGroup>
                        <CommandItem onSelect={() => setSelectedProducts([])} className="cursor-pointer text-foreground rounded-none">
                          <div
                            className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedProducts.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}
                          >
                            {selectedProducts.length === 0 && "✓"}
                          </div>
                          Todos Produtos
                        </CommandItem>
                        {productsList.map((p) => {
                          const isSelected = selectedProducts.includes(String(p.id));
                          return (
                            <CommandItem
                              key={p.id}
                              onSelect={() => {
                                if (isSelected)
                                  setSelectedProducts(selectedProducts.filter((id) => id !== String(p.id)));
                                else setSelectedProducts([...selectedProducts, String(p.id)]);
                              }}
                              className={`cursor-pointer rounded-none text-foreground ${isSelected ? "bg-accent font-medium" : ""}`}
                            >
                              <div
                                className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}
                              >
                                {isSelected && "✓"}
                              </div>
                              {p.name}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-10 w-[175px] rounded-none gap-2 bg-card text-foreground border-border transition-colors justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Filter className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        Situação:{" "}
                        {selectedStatus.length === 0
                          ? "Todos"
                          : selectedStatus.includes("Qualificadas") && selectedStatus.length === 1
                            ? "Qualificadas"
                            : `${selectedStatus.length} sel.`}
                      </span>
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="p-0 w-56 bg-card border-border rounded-none shadow-xs z-50" align="start">
                  <Command className="bg-transparent">
                    <CommandList>
                      <CommandGroup>
                        <CommandItem
                          onSelect={() => handleSelectStatus("Todas")}
                          className="cursor-pointer text-foreground rounded-none hover:bg-accent"
                        >
                          <div
                            className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedStatus.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}
                          >
                            {selectedStatus.length === 0 && "✓"}
                          </div>
                          Todas
                        </CommandItem>
                        {statusOptions
                          .filter((s) => s !== "Qualificadas")
                          .map((s) => {
                            const isSelected = selectedStatus.includes(s);
                            return (
                              <CommandItem
                                key={s}
                                onSelect={() => handleSelectStatus(s)}
                                className={`cursor-pointer rounded-none text-foreground hover:bg-accent ${isSelected ? "bg-muted font-medium" : ""}`}
                              >
                                <div
                                  className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}
                                >
                                  {isSelected && "✓"}
                                </div>
                                {s}
                              </CommandItem>
                            );
                          })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-10 w-[175px] rounded-none gap-2 bg-card border-border transition-colors text-foreground justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Filter className="h-3.5 w-3.5 opacity-50 shrink-0" />
                      <span className="truncate">
                        Período:{" "}
                        {dateRange === "custom"
                          ? "Personalizado"
                          : dateRange === "30"
                            ? "30 dias"
                            : dateRange === "90"
                              ? "90 dias"
                              : "Tudo"}
                      </span>
                    </span>
                    <ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="p-0 w-auto rounded-none border-border shadow-xs" align="start">
                  <Command className="bg-card">
                    <CommandList>
                      <CommandGroup>
                        <CommandItem onSelect={() => setDateRange("30")} className="rounded-none text-foreground cursor-pointer">Últimos 30 dias</CommandItem>
                        <CommandItem onSelect={() => setDateRange("90")} className="rounded-none text-foreground cursor-pointer">Últimos 90 dias</CommandItem>
                        <CommandItem onSelect={() => setDateRange("all")} className="rounded-none text-foreground cursor-pointer">Todo o período</CommandItem>
                      </CommandGroup>
                      <div className="p-2 border-t border-border">
                        <Calendar
                          mode="range"
                          selected={customRange}
                          onSelect={(range) => {
                            setCustomRange(range);
                            setDateRange("custom");
                          }}
                          numberOfMonths={1}
                        />
                      </div>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto w-full pb-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                <th className="px-3 py-2.5 w-[75px]">Data</th>
                <th className="px-3 py-2.5 w-[140px]">Cliente</th>
                <th className="px-3 py-2.5 w-[140px]">Produto</th>
                <th className="px-3 py-2.5 w-[190px]">Oferta</th>
                <th className="px-3 py-2.5 w-[150px]">Situação</th>
                <th className="px-3 py-2.5 w-[130px]">Parceiro</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const created = formatDate(r.created_at);
                const entity = r.visit_entities || {};
                const offer = r.visit_offers || {};
                const productName = r.product_types?.name ?? "—";
                const statusName = getVisitStatus(r);
                const rawDoc = entity?.document?.replace(/\D/g, "") || "";
                const doc =
                  rawDoc.length === 14
                    ? rawDoc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")
                    : rawDoc.length === 11
                      ? rawDoc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
                      : entity?.document || "—";
                const phone = entity?.phone?.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3") ?? "";
                const endEvent = offer?.event_end_date
                  ? new Date(offer.event_end_date).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
                  : "";

              return (
                <tr
                  key={r.row_id}
                  onClick={() => handleSelectConsult(r)}
                  className="border-b border-border hover:bg-muted cursor-pointer transition-colors"
                  title="Clique para ver os detalhes completos da visita"
                >
                  <td className="px-3 py-2.5 w-[75px]">
                    <div className="font-medium text-foreground">{created.d}</div>
                    <div className="text-[11px] text-muted-foreground">{created.h}</div>
                  </td>
                  <td className="px-3 py-2.5 w-[140px]">
                    <div className="font-medium text-foreground truncate" title={entity?.name ?? undefined}>
                      {entity?.name || "—"}
                    </div>
                    <div className="text-[11px] text-muted-foreground">{doc}</div>
                    <div className="text-[11px] text-muted-foreground">{phone || "—"}</div>
                  </td>
                  <td className="px-3 py-2.5 w-[140px]">
                    <div className="font-medium text-foreground">{productName}</div>
                    <div className="text-[10px] text-muted-foreground uppercase mt-0.5 tracking-tight">
                      ORIGEM: {r.utm_source ? r.utm_source : "—"}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 max-w-[190px] sm:max-w-[220px]">
                    <div className="font-medium text-foreground truncate" title={offer?.offer_description ?? undefined}>
                      {offer?.offer_description || "—"}
                    </div>
                    <div className="text-[10px] text-muted-foreground mt-0.5">
                      {BRL(offer?.offer_value)} {endEvent ? `(Fim: ${endEvent})` : ""}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 w-[150px]">
                    <span
                      className={`inline-flex items-center rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${statusClass(statusName)}`}
                    >
                      {statusName}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 w-[130px]">
                    <div className="flex items-center gap-1.5">
                      {/* ✅ LOGOS BOLEADAS (EXCEÇÃO NO DESIGN SYSTEM) */}
                      <div
                        className="flex h-9 w-9 items-center justify-center bg-transparent shrink-0 rounded-[6px] overflow-hidden"
                        title={r.partners?.name}
                      >
                        {r.partners?.logo_url ? (
                          <img
                            src={r.partners.logo_url}
                            className="h-full w-full object-cover rounded-[6px]"
                            alt={r.partners.name}
                          />
                        ) : (
                          <span className="flex items-center justify-center h-full w-full text-[10px] font-bold uppercase text-foreground bg-accent rounded-[6px]">
                            {r.partners?.name?.slice(0, 3) || "—"}
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-medium text-foreground truncate" title={r.partners?.name}>
                        {r.partners?.name || "—"}
                      </span>
                    </div>
                  </td>
                </tr>
              );
              })}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted">
            <div className="text-xs text-muted-foreground font-medium">
              {rows.length === 0 ? "Nenhum resultado" : `${page * PAGE_SIZE + 1} a ${page * PAGE_SIZE + rows.length}`}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const prev = Math.max(0, page - 1);
                  setPage(prev);
                  load(prev);
                }}
                disabled={page === 0 || loading}
                className="h-8 text-xs rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary"
              >
                <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const next = Math.min(totalPages - 1, page + 1);
                  setPage(next);
                  load(next);
                }}
                disabled={page >= totalPages - 1 || loading}
                className="h-8 text-xs rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary"
              >
                Próxima
                <ChevronRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <Sheet open={!!activeConsult} onOpenChange={(open) => !open && setActiveConsult(null)}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto p-0 flex flex-col h-full bg-card rounded-none border-border">
          {activeConsult &&
            (() => {
              const sim = activeConsult;
              const entity = sim.visit_entities || {};
              const offer = sim.visit_offers || {};
              const statusName = getVisitStatus(sim);
              const ed = entity?.entity_details || {};

              // O Root Payload (da primeira navegação) detém as configurações imutáveis do layout.
              const rootPayload =
                typeof sim.raw_payload === "string"
                  ? (() => {
                      try {
                        return JSON.parse(sim.raw_payload);
                      } catch {
                        return {};
                      }
                    })()
                  : sim.raw_payload || {};

              const pageConfigs = rootPayload.page_configs || null;
              const pageFaqs = safeArray(rootPayload.page_faqs);
              const rawConfigs = rootPayload?.consent_configs;
              const extractedConsentConfigs = Array.isArray(rawConfigs) ? rawConfigs : [];

              return (
                <div className="flex flex-col h-full overflow-hidden">
                  <div className="p-4 sm:p-6 pb-4 border-b border-border bg-card shrink-0">
                    <SheetHeader className="space-y-3 text-left">
                      
                      {/* ✅ LOGO BOLEADA NO MODAL DETAIL */}
                      <div className="flex items-center justify-between gap-2 pr-8">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex h-7 w-7 items-center justify-center bg-transparent shrink-0 rounded-[6px] overflow-hidden">
                            {sim.partners?.logo_url ? (
                              <img src={sim.partners.logo_url} className="h-full w-full object-cover rounded-[6px]" alt={sim.partners?.name} />
                            ) : (
                              <span className="flex items-center justify-center h-full w-full text-[9px] font-bold uppercase text-foreground bg-accent rounded-[6px]">
                                {sim.partners?.name?.slice(0, 3)}
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-bold text-foreground uppercase tracking-wide truncate">{sim.partners?.name || "Parceiro N/A"}</span>
                        </div>
                        {detailLoading && <div className="flex items-center gap-1.5 text-xs text-muted-foreground bg-accent px-2.5 py-1 rounded-none"><Loader2 className="h-3 w-3 animate-spin text-brand-accent" /> Carregando detalhes...</div>}
                      </div>

                      <div className="space-y-1 pr-8 text-left w-full">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold text-foreground uppercase tracking-wider">
                            {sim.product_types?.name || "Consulta / Visita"}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-none px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${statusClass(statusName)}`}
                          >
                            {statusName}
                          </span>
                        </div>
                        <SheetTitle className="text-lg sm:text-xl font-bold text-foreground break-words text-left w-full">
                          {entity?.name || "Lead sem nome"}
                        </SheetTitle>
                      </div>
                    </SheetHeader>
                  </div>

                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <PanelVisit visitData={sim} />
                    <PanelEntity entity={entity} entityDetails={ed} />

                    {Object.keys(offer).length > 0 && <PanelOffer offer={offer} />}
                    {Object.keys(offer).length > 0 && <PanelSeller offer={offer} />}

                    {safeArray(sim.visit_consents).length > 0 && (
                      <PanelAcceptedConsents consents={sim.visit_consents} />
                    )}

                    {pageConfigs && <PanelProduct config={pageConfigs} />}

                    {extractedConsentConfigs.length > 0 && <PanelConsents configs={extractedConsentConfigs} />}

                    {pageFaqs.length > 0 && <PanelFAQ faqs={pageFaqs} isPrint={false} />}
                    {!!pageConfigs?.footer && <PanelFooter footer={pageConfigs.footer} />}
                  </div>

                  <div className="p-4 bg-card border-t border-border flex items-center justify-between gap-3 shrink-0 shadow-xs">
                    <Button
                      variant="outline"
                      onClick={handlePrintSheet}
                      className="flex-1 rounded-none text-xs gap-2 border-border text-foreground h-10 font-bold hover:bg-primary hover:text-primary-foreground hover:border-primary"
                    >
                      <FileDown className="h-4 w-4" /> PDF
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => activeUpdateId && setStepsSource({ kind: "consult", visitUpdateId: activeUpdateId })}
                      disabled={!activeUpdateId}
                      className="flex-1 rounded-none text-xs gap-2 border-border text-foreground h-10 font-bold hover:bg-primary hover:text-primary-foreground hover:border-primary"
                    >
                      <ListOrdered className="h-4 w-4" /> Passos
                    </Button>
                    <Button
                      onClick={() => setActiveConsult(null)}
                      className="cta-gradient border-0 flex-1 rounded-none text-xs text-white h-10 font-bold"
                    >
                      Fechar
                    </Button>
                  </div>
                </div>
              );
            })()}
        </SheetContent>
      </Sheet>

      <StepsPanel
        source={stepsSource}
        subtitle={activeConsult ? `${activeConsult.product_types?.name || "Consulta"}${activeConsult.created_at ? ` de ${formatStepDate(activeConsult.created_at)}` : ""}` : undefined}
        onClose={() => setStepsSource(null)}
      />

      <div style={{ display: "none" }}>
        <div ref={printRef} className="w-full text-neutral-900 bg-white p-8">
          {activeConsult &&
            (() => {
              const sim = activeConsult;
              const entity = sim.visit_entities || {};
              const offer = sim.visit_offers || {};
              const statusName = getVisitStatus(sim);
              const ed = entity?.entity_details || {};

              // 1. Extração robusta (Regra importada do Simulations)
              const rawPayloadObj = typeof sim.raw_payload === "string" 
                ? (() => { try { return JSON.parse(sim.raw_payload); } catch { return {}; } })() 
                : sim.raw_payload || {};
              
              const pageConfigs = (rawPayloadObj as ConsultRawPayload).page_configs || null;
              const pageFaqs = safeArray((rawPayloadObj as ConsultRawPayload).page_faqs);
              
              // 2. Filtros de segurança contra null/vazios (Regra importada do Simulations)
              const consentConfigsRaw = (rawPayloadObj as ConsultRawPayload)?.consent_configs || [];
              const extractedConsentConfigs = safeArray(consentConfigsRaw).filter(
                (c): c is Record<string, unknown> => c !== null && typeof c === 'object' && Object.keys(c).length > 0
              );
              
              const validConsents = safeArray(sim.visit_consents).filter(
                (c): c is Record<string, unknown> => c !== null && typeof c === 'object' && c.consent_id != null
              );

              return (
                <div className="space-y-6">
                  {/* 3. Cabeçalho formatado para o PDF (Regra importada do Simulations) */}
                  <div className="flex items-center justify-between border-b border-neutral-200 pb-4 mb-4">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-bold text-neutral-900 uppercase">
                          {sim.product_types?.name || "Consulta / Visita"}
                        </span>
                        <span className={`px-2.5 py-0.5 text-xs font-semibold rounded-none border border-neutral-300 bg-neutral-50 uppercase`}>
                          {statusName}
                        </span>
                      </div>
                      <h1 className="text-2xl font-bold text-neutral-950">{entity?.name || "Lead sem nome"}</h1>
                    </div>
                  </div>

                  {/* 4. Chamada dos painéis exatos do Consults (Usando as props do Consults) */}
                  <PanelVisit visitData={sim} />
                  <PanelEntity entity={entity} entityDetails={ed} />

                  {Object.keys(offer).length > 0 && <PanelOffer offer={offer} />}
                  {Object.keys(offer).length > 0 && <PanelSeller offer={offer} />}

                  {/* Renderizando a variável validada */}
                  {validConsents.length > 0 && <PanelAcceptedConsents consents={validConsents} />}

                  {pageConfigs && <PanelProduct config={pageConfigs} />}

                  {/* Renderizando a variável validada */}
                  {extractedConsentConfigs.length > 0 && <PanelConsents configs={extractedConsentConfigs} />}

                  {/* 5. Regras de quebra e impressão (Regra importada do Simulations) */}
                  {pageFaqs.length > 0 && <PanelFAQ faqs={pageFaqs} isPrint={true} />}
                  
                  {!!pageConfigs?.footer && (
                    <div className="pt-2 break-inside-avoid">
                      <PanelFooter footer={pageConfigs.footer} />
                    </div>
                  )}
                </div>
              );
            })()}
        </div>
      </div>

      {/* =========================================================
          GAVETA DE FILTROS MOBILE (O QUE FALTAVA)
          ========================================================= */}
      <Sheet open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
        <SheetContent side="bottom" className="rounded-none max-h-[85vh] overflow-y-auto p-6 bg-card z-50 border-t border-border">
          <SheetHeader className="mb-4 text-left">
            <SheetTitle className="text-lg font-bold text-foreground">Filtros</SheetTitle>
          </SheetHeader>
          
          <div className="flex flex-col gap-4 w-full">
            
            <div className="w-full">
              <span className="text-xs font-medium text-muted-foreground mb-1 block">Período</span>
              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="flex items-center gap-2 truncate">
                      <CalendarIcon className="h-4 w-4 shrink-0 text-brand-accent" />
                      Período: {dateRange === "custom" ? "Personalizado" : dateRange === "30" ? "30 dias" : dateRange === "90" ? "90 dias" : "Tudo"}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[calc(100vw-3rem)] sm:w-auto p-0 bg-card border-border rounded-none z-50 shadow-xs" align="start">
                  <Command className="bg-transparent">
                    <CommandList className="max-h-56 overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }} onWheelCapture={(e) => e.stopPropagation()}>
                      <CommandGroup>
                        <CommandItem onSelect={() => setDateRange("30")} className="text-foreground cursor-pointer rounded-none hover:bg-accent">Últimos 30 dias</CommandItem>
                        <CommandItem onSelect={() => setDateRange("90")} className="text-foreground cursor-pointer rounded-none hover:bg-accent">Últimos 90 dias</CommandItem>
                        <CommandItem onSelect={() => setDateRange("all")} className="text-foreground cursor-pointer rounded-none hover:bg-accent">Todo o período</CommandItem>
                      </CommandGroup>
                      <div className="border-t border-border p-3">
                        <p className="text-xs text-muted-foreground mb-2 font-medium">Personalizado:</p>
                        <Calendar mode="range" selected={customRange} onSelect={(range) => { setCustomRange(range); setDateRange("custom"); }} numberOfMonths={1} />
                      </div>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <div className="w-full">
              <span className="text-xs font-medium text-muted-foreground mb-1 block">Parceiro</span>
              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="truncate">
                      {selectedPartners.length === 0 ? "Todos Parceiros" : `${selectedPartners.length} parceiro(s) sel.`}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[calc(100vw-3rem)] sm:w-56 p-0 bg-card border-border rounded-none z-50 shadow-xs" align="start">
                  <Command className="bg-transparent">
                    <CommandList className="max-h-56 overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }} onWheelCapture={(e) => e.stopPropagation()}>
                      <CommandGroup>
                        <CommandItem onSelect={() => setSelectedPartners([])} className="text-foreground cursor-pointer rounded-none hover:bg-accent">
                          <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedPartners.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>
                            {selectedPartners.length === 0 && "✓"}
                          </div>
                          Todos Parceiros
                        </CommandItem>
                        {partnersList.map((p) => {
                          const isSelected = selectedPartners.includes(String(p.id));
                          return (
                            <CommandItem key={p.id} onSelect={() => { if (isSelected) setSelectedPartners(selectedPartners.filter((id) => id !== String(p.id))); else setSelectedPartners([...selectedPartners, String(p.id)]); }} className={`text-foreground cursor-pointer rounded-none hover:bg-accent ${isSelected ? "bg-muted font-medium" : ""}`}>
                              <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>
                                {isSelected && "✓"}
                              </div>
                              {p.name}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <div className="w-full">
              <span className="text-xs font-medium text-muted-foreground mb-1 block">Produto</span>
              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="truncate">
                      {selectedProducts.length === 0 ? "Todos Produtos" : `${selectedProducts.length} produto(s) sel.`}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[calc(100vw-3rem)] sm:w-56 p-0 bg-card border-border rounded-none z-50 shadow-xs" align="start">
                  <Command className="bg-transparent">
                    <CommandList className="max-h-56 overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }} onWheelCapture={(e) => e.stopPropagation()}>
                      <CommandGroup>
                        <CommandItem onSelect={() => setSelectedProducts([])} className="text-foreground cursor-pointer rounded-none hover:bg-accent">
                          <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedProducts.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>
                            {selectedProducts.length === 0 && "✓"}
                          </div>
                          Todos Produtos
                        </CommandItem>
                        {productsList.map((p) => {
                          const isSelected = selectedProducts.includes(String(p.id));
                          return (
                            <CommandItem key={p.id} onSelect={() => { if (isSelected) setSelectedProducts(selectedProducts.filter((id) => id !== String(p.id))); else setSelectedProducts([...selectedProducts, String(p.id)]); }} className={`text-foreground cursor-pointer rounded-none hover:bg-accent ${isSelected ? "bg-muted font-medium" : ""}`}>
                              <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>
                                {isSelected && "✓"}
                              </div>
                              {p.name}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <div className="w-full">
              <span className="text-xs font-medium text-muted-foreground mb-1 block">Situação</span>
              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="truncate">
                      {selectedStatus.length === 0 ? "Todas" : `${selectedStatus.length} selecionada(s)`}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[calc(100vw-3rem)] sm:w-56 p-0 bg-card border-border rounded-none z-50 shadow-xs" align="start">
                  <Command className="bg-transparent">
                    <CommandList className="max-h-56 overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }} onWheelCapture={(e) => e.stopPropagation()}>
                      <CommandGroup>
                        <CommandItem onSelect={() => handleSelectStatus("Todas")} className="text-foreground cursor-pointer rounded-none hover:bg-accent">
                          <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedStatus.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>
                            {selectedStatus.length === 0 && "✓"}
                          </div>
                          Todas
                        </CommandItem>
                        {statusOptions.filter((s) => s !== "Qualificadas").map((s) => {
                          const isSelected = selectedStatus.includes(s);
                          return (
                            <CommandItem key={s} onSelect={() => handleSelectStatus(s)} className={`text-foreground cursor-pointer rounded-none hover:bg-accent ${isSelected ? "bg-muted font-medium" : ""}`}>
                              <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>
                                {isSelected && "✓"}
                              </div>
                              {s}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <Button onClick={() => setMobileFilterOpen(false)} className="cta-gradient border-0 w-full h-11 rounded-none text-white font-bold mt-2 cursor-pointer">
              Aplicar Filtros
            </Button>
          </div>
        </SheetContent>
      </Sheet>

    </div>
  );
}