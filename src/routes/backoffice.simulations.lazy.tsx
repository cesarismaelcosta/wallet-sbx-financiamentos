/**
 * @fileoverview Monitor de Simulações (Backoffice Otimizado)
 * @path src/routes/backoffice.simulations.lazy.tsx
 *
 * ============================================================================
 * [ARQUITETURA, CLEAN ARCHITECTURE & PERFORMANCE]
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: RESILIENT RENDERING & FALLBACKS
 * ============================================================================
 * Monitoramento operacional de alta performance. Utiliza payload enxuto na listagem
 * principal, paginação/limite server-side e carregamento sob demanda de metadados
 * pesados no Sheet de detalhes.
 *
 * [REVERSÃO E SANEAMENTO ARQUITETURAL]:
 * 1. {Strict Rendering Restoration}: O painel de layout agora reage diretamente
 *    à presença nativa das configurações no Payload da Simulação. Se for Seguro
 *    (sem UI embarcada), os painéis de layout recolhem sem destruir a tela.
 * 2. {Temporal Integrity}: Os painéis de LGPD visual (Consents) não leem mais 
 *    do snapshot transacional da auditoria. Eles voltam a ler apenas a intenção
 *    original do produto, parando o vazamento cruzado de loops de renderização.
 * 
 * [ENTERPRISE ZERO-TRUST - OBFUSCATION V3]:
 * - As antigas queries diretas PostgREST (que expunham todo o esquema de relacionamentos)
 *   foram removidas. O React agora chama as RPCs `get_backoffice_simulations` e 
 *   `get_backoffice_simulation_details`. O banco de dados financeiro é totalmente
 *   opaco para inspeção via rede.
 * - RBAC SERVER-SIDE: O frontend não injeta mais os escopos (p_allowed_*). O próprio
 *   banco valida o JWT e restringe o acesso.
 *
 * [EXPORTAR EXCEL]: traz a lista inteira, não só a página da tela: busca pela mesma RPC da lista, em lotes de 200
 * (máximo da RPC), com os mesmos filtros (inclusive Período e Situação) e a mesma permissão.
 *
 * =========================================================================
 * ⚙️ DEPENDÊNCIA DE INFRAESTRUTURA (POSTGRESQL RPCs)
 * =========================================================================
 * Para que este componente funcione, as seguintes Stored Procedures DEVEM existir:
 * 
 * -------------------------------------------------------------------------
 * PROCEDURE 1: Listagem Geral de Simulações (BLINDADA SERVER-SIDE)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_backoffice_simulations(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_search text DEFAULT NULL::text, p_partner_ids integer[] DEFAULT NULL::integer[], p_product_ids integer[] DEFAULT NULL::integer[], p_status text[] DEFAULT NULL::text[])
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *   v_result JSONB;
 *   v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
 *   v_role TEXT;
 *   v_allowed_partners JSONB;
 *   v_allowed_products JSONB;
 * BEGIN
 *   -- [FIX F6]: sem isso, uma chamada direta ao RPC podia pedir qualquer
 *   -- volume de PII (name/document/phone/email) numa única página.
 *   p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
 *
 *   SELECT role, allowed_partners, allowed_products
 *   INTO v_role, v_allowed_partners, v_allowed_products
 *   FROM backoffice_users
 *   WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;
 *
 *   IF v_role IS NULL THEN RETURN '[]'::jsonb; END IF;
 *
 *   IF v_role IN ('admin', 'manager') THEN
 *     v_allowed_partners := '["*"]'::jsonb;
 *     v_allowed_products := '["*"]'::jsonb;
 *   END IF;
 *
 *   WITH paginated_simulations AS (
 *     SELECT s.id, s.created_at, s.updated_at, s.name, s.document, s.phone, s.email, s.financed_amount, s.installment_value, s.installments, s.down_payment_percentage, s.partner_id, s.product_id, s.status_id, s.stage_id, s.financial_institution_id, p.id AS p_id, p.name AS p_name, p.logo_url AS p_logo_url, pt.id AS pt_id, pt.name AS pt_name, st.id AS st_id, st.name AS st_name, stt.id AS stt_id, stt.name AS stt_name, fi.id AS fi_id, fi.name AS fi_name, fi.logo_url AS fi_logo_url
 *     FROM simulations s
 *     LEFT JOIN partners p ON s.partner_id = p.id
 *     LEFT JOIN product_types pt ON s.product_id = pt.id
 *     LEFT JOIN stage_types st ON s.stage_id = st.id
 *     LEFT JOIN status_types stt ON s.status_id = stt.id
 *     LEFT JOIN financial_institutions fi ON s.financial_institution_id = fi.id
 *     WHERE (p_search IS NULL OR p_search = '' OR s.name ILIKE '%' || p_search || '%' OR regexp_replace(s.document, '\D', '', 'g') LIKE '%' || regexp_replace(p_search, '\D', '', 'g') || '%')
 *       AND (p_date_from IS NULL OR s.created_at >= p_date_from)
 *       AND (p_date_to IS NULL OR s.created_at <= p_date_to)
 *       AND (p_partner_ids IS NULL OR s.partner_id = ANY(p_partner_ids))
 *       AND (p_product_ids IS NULL OR s.product_id = ANY(p_product_ids))
 *       AND (p_status IS NULL OR stt.name = ANY(p_status))
 *       AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? s.partner_id::TEXT)
 *       AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? s.product_id::TEXT)
 *     ORDER BY s.created_at DESC
 *     LIMIT p_limit OFFSET p_offset
 *   )
 *   SELECT jsonb_agg(jsonb_build_object(
 *     'id', ps.id, 'created_at', ps.created_at, 'updated_at', ps.updated_at, 'name', ps.name, 'document', public.mask_document(ps.document), 'phone', public.mask_phone(ps.phone), 'email', public.mask_email(ps.email), 'financed_amount', ps.financed_amount, 'installment_value', ps.installment_value, 'installments', ps.installments, 'down_payment_percentage', ps.down_payment_percentage, 'partner_id', ps.partner_id, 'product_id', ps.product_id, 'status_id', ps.status_id, 'stage_id', ps.stage_id,
 *     'partners', CASE WHEN ps.p_id IS NOT NULL THEN jsonb_build_object('id', ps.p_id, 'name', ps.p_name, 'logo_url', ps.p_logo_url) ELSE NULL END,
 *     'product_types', CASE WHEN ps.pt_id IS NOT NULL THEN jsonb_build_object('id', ps.pt_id, 'name', ps.pt_name) ELSE NULL END,
 *     'stage_types', CASE WHEN ps.st_id IS NOT NULL THEN jsonb_build_object('id', ps.st_id, 'name', ps.st_name) ELSE NULL END,
 *     'status_types', CASE WHEN ps.stt_id IS NOT NULL THEN jsonb_build_object('id', ps.stt_id, 'name', ps.stt_name) ELSE NULL END,
 *     'financial_institutions', CASE WHEN ps.fi_id IS NOT NULL THEN jsonb_build_object('id', ps.fi_id, 'name', ps.fi_name, 'logo_url', ps.fi_logo_url) ELSE NULL END,
 *     'banks', (SELECT jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'logo_url', b.logo_url, 'installments', b.installments, 'installment_value', b.installment_value) ORDER BY (b.id = ps.fi_id) DESC, b.installment_value NULLS LAST, b.id)
 *       -- Bancos com condição exibida ao cliente, um por banco. O principal vem na frente, com a parcela gravada na simulação; os outros, com a menor parcela
 *       FROM (
 *         SELECT DISTINCT ON (cfi.id) cfi.id, cfi.name, cfi.logo_url, c.installments, c.installment_value
 *         FROM simulation_consults c
 *         JOIN financial_institutions cfi ON cfi.id = c.financial_institution_id
 *         WHERE c.simulation_id = ps.id AND c.is_selected
 *         ORDER BY cfi.id, (cfi.id = ps.fi_id AND c.installment_value = ps.installment_value AND c.installments = ps.installments) DESC NULLS LAST, c.installment_value NULLS LAST
 *       ) b),
 *     'simulation_offers', (SELECT jsonb_agg(jsonb_build_object('offer_description', so.offer_description, 'offer_value', so.offer_value, 'event_id', so.event_id, 'event_description', so.event_description, 'event_end_date', so.event_end_date)) FROM simulation_offers so WHERE so.simulation_id = ps.id)
 *   )) INTO v_result FROM paginated_simulations ps;
 *
 *   RETURN COALESCE(v_result, '[]'::jsonb);
 * END;
 * $function$;
 * -- EXECUTE: authenticated (postgres dono)
 * 
 * -------------------------------------------------------------------------
 * PROCEDURE 2: Detalhes Profundos da Simulação (Modal)
 * -------------------------------------------------------------------------
 * [SECURITY FIX - 2026-09-15]: Esta função só checava "é algum usuário
 * backoffice ativo?" (via current_backoffice_actor()), sem restringir o
 * registro ao partner_id/product_id do usuário — ao contrário da PROCEDURE 1
 * acima, que já filtrava por allowed_partners/allowed_products. Um "viewer"
 * restrito a um parceiro conseguia puxar PII completa (nome, CPF, telefone,
 * e-mail) de simulações de OUTROS parceiros, bastando saber o UUID. Corrigido
 * replicando o mesmo filtro de escopo usado na listagem. Migration:
 * 20260915180000_fix_backoffice_detail_rpc_scope.sql — aplicar em dev e homologação.
 * CREATE OR REPLACE FUNCTION public.get_backoffice_simulation_details(p_simulation_id uuid)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_result jsonb;
 *   v_actor record;
 *   v_allowed_partners jsonb;
 *   v_allowed_products jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     return jsonb_build_object('error', 'forbidden');
 *   end if;
 *
 *   -- mesmo escopo de allowed_partners/allowed_products das listas
 *   v_allowed_partners := v_actor.allowed_partners;
 *   v_allowed_products := v_actor.allowed_products;
 *   if v_actor.role in ('admin', 'manager') then
 *     v_allowed_partners := '["*"]'::jsonb;
 *     v_allowed_products := '["*"]'::jsonb;
 *   end if;
 *
 *   select jsonb_build_object(
 *     'id', s.id, 'created_at', s.created_at, 'updated_at', s.updated_at, 'name', s.name, 'document', s.document, 'phone', s.phone, 'email', s.email,
 *     'amortization_type', s.amortization_type, 'installment_value', s.installment_value, 'last_installment_value', s.last_installment_value,
 *     'requested_value', s.requested_value, 'down_payment_amount', s.down_payment_amount, 'down_payment_percentage', s.down_payment_percentage,
 *     'financed_amount', s.financed_amount, 'installments', s.installments, 'cet_rate', s.cet_rate,
 *     'raw_payload', s.raw_payload, 'entity_details', s.entity_details, 'birth_date', s.birth_date, 'gender', s.gender, 'entity_type', s.entity_type,
 *     'simulation_details', s.simulation_details, 'product_id', s.product_id, 'partner_id', s.partner_id, 'stage_id', s.stage_id, 'status_id', s.status_id,
 *     'partners', case when p.id is not null then jsonb_build_object('id', p.id, 'name', p.name, 'logo_url', p.logo_url) else null end,
 *     'product_types', case when pt.id is not null then jsonb_build_object('id', pt.id, 'name', pt.name) else null end,
 *     'stage_types', case when st.id is not null then jsonb_build_object('id', st.id, 'name', st.name, 'description', st.description) else null end,
 *     'status_types', case when stt.id is not null then jsonb_build_object('id', stt.id, 'name', stt.name, 'description', stt.description) else null end,
 *     'financial_institutions', case when fi.id is not null then jsonb_build_object('id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url) else null end,
 *     'result_partner_types', case when rpt.id is not null then jsonb_build_object('id', rpt.id, 'description', rpt.description) else null end,
 *     'visits', case when v.id is not null then jsonb_build_object('id', v.id, 'created_at', v.created_at, 'utm_source', v.utm_source, 'utm_campaign', v.utm_campaign, 'country', v.country, 'state', v.state, 'city', v.city, 'ip_address', v.ip_address, 'operating_system', v.operating_system, 'device_type', v.device_type, 'origin_url', v.origin_url, 'target_url', v.target_url) else null end,
 *     'simulation_offers', (select jsonb_agg(jsonb_build_object('id', so.id, 'simulation_id', so.simulation_id, 'manager_name', so.manager_name, 'seller_id', so.seller_id, 'legal_name', so.legal_name, 'trade_name', so.trade_name, 'event_id', so.event_id, 'event_description', so.event_description, 'event_end_date', so.event_end_date, 'event_start_date', so.event_start_date, 'offer_id', so.offer_id, 'offer_description', so.offer_description, 'offer_value', so.offer_value, 'category_id', so.category_id, 'subcategory_id', so.subcategory_id, 'subcategory', so.subcategory, 'offer_details', so.offer_details, 'event_details', so.event_details, 'manager_details', so.manager_details, 'category_types', case when ct.id is not null then jsonb_build_object('id', ct.id, 'name', ct.name) else null end)) from simulation_offers so left join category_types ct on so.category_id = ct.id where so.simulation_id = s.id),
 *     'simulation_consents', (select jsonb_agg(jsonb_build_object('id', sc.id, 'consent_id', sc.consent_id, 'accepted', sc.accepted, 'accepted_at', sc.accepted_at, 'created_at', sc.created_at, 'ip_address', sc.ip_address, 'country', sc.country, 'state', sc.state, 'city', sc.city, 'operating_system', sc.operating_system, 'device_type', sc.device_type, 'origin_details', sc.origin_details, 'page_snapshot', sc.page_snapshot)) from simulation_consents sc where sc.simulation_id = s.id),
 *     'simulation_updates', (select jsonb_agg(jsonb_build_object('id', su.id, 'operation', su.operation, 'created_at', su.created_at, 'ip_address', su.ip_address, 'country', su.country, 'state', su.state, 'city', su.city, 'user_agent', su.user_agent, 'device_type', su.device_type, 'operating_system', su.operating_system, 'origin_details', su.origin_details, 'status_id', su.status_id, 'stage_id', su.stage_id, 'simulation_details', su.simulation_details) order by su.created_at) from simulation_updates su where su.simulation_id = s.id),
 *     'simulation_consults', (select jsonb_agg(jsonb_build_object(
 *         'id', c.id, 'created_at', c.created_at, 'status_id', c.status_id, 'is_selected', c.is_selected,
 *         'financial_institution_id', c.financial_institution_id,
 *         'financial_institutions', case when cfi.id is not null then jsonb_build_object('id', cfi.id, 'name', cfi.name, 'logo_url', cfi.logo_url) else null end,
 *         'amortization_type', c.amortization_type, 'installment_value', c.installment_value, 'last_installment_value', c.last_installment_value,
 *         'requested_value', c.requested_value, 'down_payment_amount', c.down_payment_amount, 'financed_amount', c.financed_amount,
 *         'installments', c.installments, 'cet_rate', c.cet_rate, 'external_operation_id', c.external_operation_id,
 *         'simulation_details', c.simulation_details
 *       ) order by c.is_selected desc nulls last, c.installment_value nulls last)
 *       from simulation_consults c
 *       left join financial_institutions cfi on cfi.id::text = c.financial_institution_id::text
 *       where c.simulation_id = s.id),
 *     'collateral_home', (select to_jsonb(h) - 'simulation_id' from simulation_collateral_home h where h.simulation_id = s.id limit 1),
 *     'collateral_vehicle', (select to_jsonb(cv) - 'simulation_id' from simulation_collateral_vehicle cv where cv.simulation_id = s.id limit 1)
 *   ) into v_result
 *   from simulations s
 *   left join partners p on s.partner_id = p.id
 *   left join product_types pt on s.product_id = pt.id
 *   left join stage_types st on s.stage_id = st.id
 *   left join status_types stt on s.status_id = stt.id
 *   left join financial_institutions fi on s.financial_institution_id = fi.id
 *   left join result_partner_types rpt on s.result_partner_id = rpt.id
 *   left join visits v on s.visit_id = v.id
 *   where s.id = p_simulation_id
 *     and (v_allowed_partners is null or v_allowed_partners ? '*' or v_allowed_partners ? s.partner_id::text)
 *     and (v_allowed_products is null or v_allowed_products ? '*' or v_allowed_products ? s.product_id::text);
 *
 *   -- LGPD: registra quem abriu o detalhe (dados pessoais completos)
 *   if v_result is not null then
 *     perform public.log_pii_view('simulation', p_simulation_id);
 *   end if;
 *
 *   return v_result;
 * end;
 * $function$;
 * -- EXECUTE: authenticated (postgres dono)
 * ============================================================================
 *
 * [BANCO] RPCs que a tela chama (assinatura e retorno; SQL completo neste cabeçalho, igual ao
 * do baseline, supabase/migrations/20261217210000_baseline.sql):
 *   get_backoffice_simulations(p_limit int default 50, p_offset int default 0, p_date_from timestamptz default null,
 *     p_date_to timestamptz default null, p_search text default null, p_partner_ids int[] default null,
 *     p_product_ids int[] default null, p_status text[] default null) -> jsonb
 *   simulation_stats(p_from timestamptz default null, p_to timestamptz default null, p_partner_ids bigint[] default null,
 *     p_product_ids int[] default null, p_search text default null, p_status text[] default null)
 *     -> table(total, com_condicoes, leads_enviados, pre_aprovadas, volume)
 *   get_backoffice_simulation_details(p_simulation_id uuid) -> jsonb
 *
 * [LGPD] get_backoffice_simulation_details só devolve registro dentro do escopo (parceiros e produtos) do usuário logado
 *   e registra quem abriu o detalhe. log_pii_view grava 1 linha em login_history_details por registro aberto (uma vez por
 *   registro em cada entrada no menu; reabrir no mesmo grupo não duplica): quem, registro, hash do CPF, IP e UA, ligada à
 *   última página visitada pelo usuário (linha 'page_view' do menu onde ele está). Só cria linha em login_history, com o
 *   evento 'pii_view', quando não há nenhum 'page_view' da pessoa.
 *
 * [BANCOS NA LISTA]: a coluna Parceiro / Bancos mostra todos os bancos com condição, em carrossel (`BankStack.tsx`). Começa no
 * banco principal; ao trocar, a parcela da linha passa a ser a do banco na frente. O Excel leva o banco principal.
 *
 * -------------------------------------------------------------------------
 * [BANCO] simulation_stats (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.simulation_stats(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_partner_ids bigint[] DEFAULT NULL::bigint[], p_product_ids integer[] DEFAULT NULL::integer[], p_search text DEFAULT NULL::text, p_status text[] DEFAULT NULL::text[])
 *  RETURNS TABLE(total bigint, com_condicoes bigint, leads_enviados bigint, pre_aprovadas bigint, volume numeric)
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
 *   return query
 *   select
 *     count(*)::bigint,
 *     count(*) filter (where s.status_id = 9)::bigint,
 *     count(*) filter (where s.status_id = 11)::bigint,
 *     count(*) filter (where s.status_id = 12)::bigint,
 *     coalesce(sum(s.financed_amount) filter (where s.status_id in (11, 12)), 0)::numeric
 *   from public.simulations s
 *   left join public.status_types st on st.id = s.status_id
 *   where (p_from is null or s.created_at >= p_from)
 *     and (p_to   is null or s.created_at <= p_to)
 *     and (v_parts is null or '*' = any(v_parts) or s.partner_id::text = any(v_parts))
 *     and (v_prods is null or '*' = any(v_prods) or s.product_id::text = any(v_prods))
 *     and (p_partner_ids is null or s.partner_id = any(p_partner_ids))
 *     and (p_product_ids is null or s.product_id = any(p_product_ids))
 *     and (p_status is null or st.name = any(p_status))
 *     and (p_search is null
 *          or s.name ilike '%'||p_search||'%'
 *          or regexp_replace(coalesce(s.document,''), '\D', '', 'g') like '%'||regexp_replace(p_search, '\D', '', 'g')||'%');
 * end;
 * $function$;
 * revoke execute on function public.simulation_stats(timestamp with time zone, timestamp with time zone, bigint[], integer[], text, text[]) from public, anon, service_role;
 * grant execute on function public.simulation_stats(timestamp with time zone, timestamp with time zone, bigint[], integer[], text, text[]) to authenticated;
 * comment on function public.simulation_stats(timestamp with time zone, timestamp with time zone, bigint[], integer[], text, text[]) is 'Backoffice: Simulações — totais do período (com condições, sem ofertas etc.) para os cards da tela, no escopo do usuário.';
 *
 * Histórico:
 * - 01/01/2027: rodapé do painel com PDF (ícone e nome do botão dos relatórios), Passos (painel StepsPanel, por cima) e Fechar.
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 31/12/2026: opções dos filtros pela RPC `get_backoffice_filter_options` (`src/lib/backoffice-filter-options.ts`), que já devolve só o que o
 *   usuário pode ver, e não mais lendo as tabelas direto (v227).
 * - 30/12/2026: carrossel de bancos na lista, com a parcela de cada um; get_backoffice_simulations devolve `banks` (v213).
 * - 30/12/2026: a impressão não copia mais os scripts da página (v208).
 * - 25/12/2026: o filtro Situação passa a ser feito no banco (p_status em get_backoffice_simulations): vale para a lista
 *   inteira, e não só para a página aberta, e os cartões acompanham a escolha (v109).
 * - 25/12/2026: o filtro Período passa a valer também para a lista e o Excel (p_date_from e p_date_to em
 *   get_backoffice_simulations); no período personalizado, o último dia entra inteiro (v108).
 * - 25/12/2026: comentários nas funções que não tinham e volta dos comentários antigos que tinham saído (v107). Nada muda na tela.
 * - 25/12/2026: SQL de get_backoffice_simulations e get_backoffice_simulation_details igual ao do banco (v104).
 * - 25/12/2026: assinaturas das RPCs da tela no cabeçalho.
 *
 * @author César Ismael Pereira da Costa
 *
 * [BANCO] migração 20261123140000 — só sessão de login Google libera dados do backoffice:
 *   current_backoffice_actor(), check_user_role(), is_current_user_backoffice(),
 *   is_current_user_backoffice_admin() e get_backoffice_session() exigem no token
 *   amr @> [{"method":"sso/saml"}] (migração 20261130120000).
 *   get_backoffice_simulations e simulation_stats: o e-mail do token só vale com
 *   public.is_current_user_backoffice() (case when ... then auth.jwt() ->> 'email' end).
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { RefreshCw, Search, Filter, FileSpreadsheet, ChevronDown, ChevronLeft, ChevronRight, FileDown, ListOrdered, Loader2 } from "lucide-react";
import { DateRange } from "react-day-picker";
import { useAuth } from "@/integrations/auth/AuthContext";

import { Button } from "@/components/ui/button";
import { BankStack, banksOfRow, type SimulationBank } from "@/components/backoffice/BankStack";
import { StepsPanel, formatStepDate, type StepsSource } from "@/components/backoffice/StepsPanel";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Calendar } from "@/components/ui/calendar";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";

// Fábrica de Painéis (Shared Renderers)
import { PanelProduct } from "@/features/financial-hub/components/shared/renderes/PanelProduct";
import { PanelOffer } from "@/features/financial-hub/components/shared/renderes/PanelOffer";
import { PanelSeller } from "@/features/financial-hub/components/shared/renderes/PanelSeller";
import { PanelEntity } from "@/features/financial-hub/components/shared/renderes/PanelEntity";
import { PanelAcceptedConsents } from "@/features/financial-hub/components/shared/renderes/PanelAcceptedConsents";
import { PanelConsents } from "@/features/financial-hub/components/shared/renderes/PanelConsents";
import { PanelFooter } from "@/features/financial-hub/components/shared/renderes/PanelFooter";
import { PanelSimulation } from "@/features/financial-hub/components/shared/renderes/PanelSimulation";
import { PanelFlowcredi } from "@/features/financial-hub/components/shared/renderes/PanelFlowcredi";
import { PanelVisit } from "@/features/financial-hub/components/shared/renderes/PanelVisit";
import { PanelFAQ } from "@/features/financial-hub/components/shared/renderes/PanelFAQ";

import { supabase } from "@/integrations/supabase/client";
import { fetchFilterOptions } from "@/lib/backoffice-filter-options";
import type { FaqItem, PageConfigs } from "@/features/financial-hub/components/shared/types";
import type { RpcArgs } from "@/integrations/supabase/client";
import { printHead } from "@/lib/print-head";

// ============================================================================
// [TIPAGENS FORTES - PREVENÇÃO DE ANY]
// ============================================================================

export type DropdownItem = {
  id: number | string;
  name: string;
};

export type OfferView = {
  offer_id?: string | number | null;
  offer_description?: string | null;
  offer_value?: number | null;
  event_id?: string | number | null;
  event_description?: string | null;
  manager_name?: string | null;
  legal_name?: string | null;
  seller_id?: string | number | null;
  category_types?: { id?: number; name?: string } | null;
  [key: string]: unknown;
};

export type SimulationRow = {
  id: string;
  created_at: string | null;
  updated_at: string | null;
  name: string | null;
  document: string | null;
  phone: string | null;
  email: string | null;
  financed_amount: number | null;
  installment_value: number | null;
  installments: number | null;
  down_payment_percentage: number | null;
  partner_id: number | null;
  product_id: number | null;
  status_id: number | null;
  stage_id: number | null;
  financial_institution_id?: number | null;
  raw_payload?: string | Record<string, unknown> | null;
  entity_details?: Record<string, unknown> | null;
  simulation_details?: Record<string, unknown> | null;
  partners?: { id: number; name: string; logo_url: string } | null;
  product_types?: { id: number; name: string } | null;
  stage_types?: { id: number; name: string } | null;
  status_types?: { id: number; name: string } | null;
  financial_institutions?: { id: number; name: string; logo_url: string } | null;
  /** Bancos com condição, o principal na frente (só na lista). */
  banks?: SimulationBank[] | null;
  simulation_offers?: Array<Record<string, unknown>> | null;
  simulation_consents?: Array<Record<string, unknown>> | null;
  simulation_updates?: Array<Record<string, unknown>> | null;
  simulation_consults?: Array<Record<string, unknown>> | null;
};

export const Route = createLazyFileRoute("/backoffice/simulations")({
  component: SimulationsPage,
});

// Tipagem segura com Generics para transformar qualquer coisa em Array (sem any)
const safeArray = <T,>(data: T | T[] | null | undefined): T[] => {
  if (!data) return [];
  return Array.isArray(data) ? data : [data];
};

// ============================================================================
// ✨ [DESIGN SYSTEM: NEUTRAL PURITY] - Paleta monocromática restrita
// ============================================================================
// Chave: nome do status sem acento e em minúsculas (status_types.name)
const STATUS_STYLES: Record<string, string> = {
  "com ofertas": "bg-brand-accent/10 text-brand-accent",
  enviado: "bg-brand-accent/10 text-brand-accent",
  "pre-aprovado": "bg-status-approved/15 text-status-approved",
  aprovada: "bg-status-approved/15 text-status-approved",
  "contrato assinado": "bg-status-approved/15 text-status-approved",
  paga: "bg-status-approved/15 text-status-approved",
  "em analise": "bg-status-pending/10 text-status-pending",
  "em formalizacao": "bg-status-pending/10 text-status-pending",
  "com pendencia": "bg-status-pending/10 text-status-pending",
  "sem ofertas": "bg-status-rejected/10 text-status-rejected",
  negado: "bg-status-rejected/10 text-status-rejected",
  recusada: "bg-status-rejected/10 text-status-rejected",
  falha: "bg-status-rejected/10 text-status-rejected",
  default: "bg-muted text-muted-foreground",
};

function statusClass(status: string | null | undefined) {
  if (!status) return STATUS_STYLES.default;
  const key = status.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return STATUS_STYLES[key] ?? STATUS_STYLES.default;
}

const BRL = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

function formatDate(iso: string | null | undefined) {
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

/**
 * Transforma o filtro Período em data inicial e final, num lugar só: a lista, o Excel e os totais usam as mesmas datas.
 * "all", ou "custom" sem dia escolhido, devolve as duas vazias (sem limite); um número são os últimos N dias até agora.
 */
function getPeriodDates(range: string, custom?: DateRange) {
  if (range === "custom" && custom?.from) {
    // O calendário devolve o último dia à meia-noite: vai até o fim dele, para o dia entrar inteiro
    const end = new Date(custom.to ?? custom.from);
    end.setHours(23, 59, 59, 999);
    return { p_from: custom.from.toISOString(), p_to: end.toISOString() };
  }
  if (range !== "all" && range !== "custom") {
    const days = Number(range);
    const date = new Date();
    date.setDate(date.getDate() - days);
    return { p_from: date.toISOString(), p_to: new Date().toISOString() };
  }
  return { p_from: null, p_to: null };
}

/** Lote do botão Excel: o máximo que a RPC da lista devolve por chamada. */
const EXPORT_BATCH_SIZE = 200;

/** Tela Simulações: totais, lista com filtros, painel de detalhe, Excel e impressão da ficha. */
function SimulationsPage() {
  const { backofficeUser } = useAuth();
  const isMobile = useIsMobile();
  const [rows, setRows] = useState<SimulationRow[]>([]);
  /** Banco na frente do carrossel, por simulação; sem escolha, vale o principal. */
  const [shownBank, setShownBank] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [statusOptions, setStatusOptions] = useState<string[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState<"30" | "90" | "all" | "custom">("30");
  const [customRange, setCustomRange] = useState<DateRange | undefined>();

  const [partnersList, setPartnersList] = useState<DropdownItem[]>([]);
  const [productsList, setProductsList] = useState<DropdownItem[]>([]);
  const [selectedPartners, setSelectedPartners] = useState<string[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const [activeSimulation, setActiveSimulation] = useState<SimulationRow | null>(null);
  // Painel "Passos" (StepsPanel), por cima do painel da simulação
  const [stepsSource, setStepsSource] = useState<StepsSource | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const [stats, setStats] = useState({ total: 0, com_condicoes: 0, leads_enviados: 0, pre_aprovadas: 0, volume: 0 });

  useEffect(() => {
    /** Opções dos filtros. O banco já devolve só os parceiros e produtos liberados para o usuário. */
    async function loadDropdowns() {
      if (!backofficeUser) return;
      const options = await fetchFilterOptions();
      setPartnersList(options.partners);
      setProductsList(options.products);
      setStatusOptions(options.statuses.map((s) => s.name));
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
    const timeoutId = setTimeout(() => { setPage(0); load(0); loadStats(); }, 400);
    return () => clearTimeout(timeoutId);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando os filtros mudam
  }, [search, selectedPartners, selectedProducts, selectedStatus, dateRange, customRange]);

  /** Uma parte da lista, com os filtros da tela (usada pela página e pelo botão Excel). */
  const fetchSimulations = (limit: number, offset: number) => {
    const { p_from, p_to } = getPeriodDates(dateRange, customRange);
    return supabase.rpc('get_backoffice_simulations', {
      p_limit: limit,
      p_offset: offset,
      p_date_from: p_from,
      p_date_to: p_to,
      p_search: search.trim() || null,
      p_partner_ids: selectedPartners.length > 0 ? selectedPartners.map(Number) : null,
      p_product_ids: selectedProducts.length > 0 ? selectedProducts.map(Number) : null,
      p_status: selectedStatus.length > 0 ? selectedStatus : null
    } as RpcArgs<"get_backoffice_simulations">);
  };

  /**
   * Busca uma página da lista (50 linhas). Pede 51: se a 51ª vier, existe próxima página.
   * Todos os filtros da tela são aplicados no banco (RPC get_backoffice_simulations), que também confere a permissão.
   * Usuário viewer sem nenhum parceiro ou produto liberado vê a lista vazia, sem ir ao banco.
   */
  async function load(targetPage: number) {
    setLoading(true);
    try {
      const offset = targetPage * PAGE_SIZE;

      if (backofficeUser && backofficeUser.role === "viewer") {
        const allowedPartners = backofficeUser.allowed_partners || [];
        const allowedProducts = backofficeUser.allowed_products || [];
        if (!allowedPartners.includes("*") && allowedPartners.length === 0) { setRows([]); setTotalPages(0); setLoading(false); return; }
        if (!allowedProducts.includes("*") && allowedProducts.length === 0) { setRows([]); setTotalPages(0); setLoading(false); return; }
      }

      const { data: simData, error: simError } = await fetchSimulations(PAGE_SIZE + 1, offset);

      if (simError) throw simError;

      if (!simData || !Array.isArray(simData) || simData.length === 0) { 
        setRows([]); setTotalPages(targetPage + 1); return; 
      }

      const hasMore = simData.length > PAGE_SIZE;
      const slicedData = hasMore ? simData.slice(0, PAGE_SIZE) : simData;

      setRows(slicedData as SimulationRow[]);
      setTotalPages(hasMore ? targetPage + 2 : targetPage + 1);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Erro ao carregar simulações: ${msg}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadStats() {
    const { p_from, p_to } = getPeriodDates(dateRange, customRange);
    const { data, error } = await supabase.rpc("simulation_stats", {
      p_from, p_to,
      p_partner_ids: selectedPartners.length > 0 ? selectedPartners.map(Number) : null,
      p_product_ids: selectedProducts.length > 0 ? selectedProducts.map(Number) : null,
      p_search: search.trim() || null,
      p_status: selectedStatus.length > 0 ? selectedStatus : null,
    } as RpcArgs<"simulation_stats">);

    if (error) { console.error("Erro ao carregar estatísticas:", error); return; }
    
    // simulation_stats: contagem por id de status (ver migration 20261025130000)
    type StatsRecord = { total?: number; com_condicoes?: number; leads_enviados?: number; pre_aprovadas?: number; volume?: number };
    const firstRow = Array.isArray(data) ? data[0] : data;
    const s = (firstRow ?? {}) as StatsRecord;
    
    setStats({
      total: Number(s.total ?? 0),
      com_condicoes: Number(s.com_condicoes ?? 0),
      leads_enviados: Number(s.leads_enviados ?? 0),
      pre_aprovadas: Number(s.pre_aprovadas ?? 0),
      volume: Number(s.volume ?? 0),
    });
    setTotalPages(Math.ceil(Number(s.total ?? 0) / PAGE_SIZE));
  }

  const handleSelectStatus = (status: string) => {
    if (status === "Todas") return setSelectedStatus([]);
    setSelectedStatus((prev) => (prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status]));
  };

  /**
   * Abre o painel na hora, com os dados da linha, e depois completa com a RPC get_backoffice_simulation_details.
   * O banco só devolve registro dentro do escopo do usuário e registra quem abriu (ver a nota [LGPD] do cabeçalho).
   */
  async function handleSelectSimulation(row: SimulationRow) {
    setDetailLoading(true);
    setActiveSimulation(row);

    try {
      const { data: fullData, error } = await supabase
        .rpc('get_backoffice_simulation_details', { p_simulation_id: row.id });

      if (error) {
        toast.error(`Erro do Banco: ${error.message}`);
        return;
      }

      if (fullData) {
        setActiveSimulation(fullData as SimulationRow);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Erro inesperado:", msg);
      toast.error(`Erro na requisição: ${msg}`);
    } finally {
      setDetailLoading(false);
    }
  }

  /**
   * Exporta para Excel a lista inteira, e não só a página da tela: busca em lotes de 200, com os mesmos filtros da lista.
   * A biblioteca xlsx só é carregada no clique (importação dinâmica).
   */
  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const all = new Map<string, SimulationRow>(); // por id: linha nova durante a busca não repete outra
      for (let offset = 0; ; offset += EXPORT_BATCH_SIZE) {
        const { data, error } = await fetchSimulations(EXPORT_BATCH_SIZE, offset);
        if (error) throw error;
        const batch = (Array.isArray(data) ? data : []) as SimulationRow[];
        batch.forEach((sim) => all.set(sim.id, sim));
        if (batch.length < EXPORT_BATCH_SIZE) break;
      }
      const toExport = [...all.values()];
      if (toExport.length === 0) { toast.error("Não há dados para exportar."); return; }
      const XLSX = await import("xlsx");
      const dataToExport = toExport.map((sim) => {
        const bank = sim.financial_institutions;
        const created = formatDate(sim.created_at);
        const rawOffer = safeArray<Record<string, unknown>>(sim.simulation_offers);
        const offerRow: OfferView = { ...rawOffer[0], category_types: safeArray(rawOffer[0]?.category_types as OfferView["category_types"])[0] || null };
        const eventoFull = offerRow?.event_description ? `[${offerRow?.event_id || "—"}] ${offerRow?.event_description}` : "—";
        return {
          ID: sim.id, Data: `${created.d} ${created.h}`, Cliente: sim.name || "—", Documento: sim.document || "—",
          Telefone: sim.phone || "—", "E-mail": sim.email || "—", Estágio: sim.stage_types?.name || "—", Produto: sim.product_types?.name || "—",
          Status: sim.status_types?.name || "—", "Parceiro Origem": sim.partners?.name || "—", "Banco Destino": bank?.name || "—",
          "Valor Financiado": sim.financed_amount || 0, "Valor Parcela": sim.installment_value || 0, "Qtd Parcelas": sim.installments || 0,
          "Descrição da Oferta": offerRow?.offer_description || "—", "Oferta ID": offerRow?.offer_id || "—", "Valor da Oferta": offerRow?.offer_value || 0,
          Evento: eventoFull, Organizador: offerRow?.manager_name || "—", "Vendedor": offerRow?.legal_name || "—", "Seller ID": offerRow?.seller_id || "—",
        };
      });
      const worksheet = XLSX.utils.json_to_sheet(dataToExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Simulações");
      XLSX.writeFile(workbook, `Monitor_Simulacoes_${new Date().toISOString().split("T")[0]}.xlsx`);
    } catch (err: unknown) {
      const msg = (err as { message?: string } | null)?.message || String(err);
      toast.error(`Erro ao exportar simulações: ${msg}`);
    } finally {
      setExporting(false);
    }
  };

  /**
   * Imprime a ficha da simulação aberta. Copia a ficha escondida (`printRef`) e os estilos da página para um iframe
   * temporário, espera meio segundo para os estilos carregarem, abre a impressão e remove o iframe.
   */
  const handlePrintSheet = () => {
    if (!printRef.current) return;
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    iframe.contentWindow?.document.write(`<html><head>${printHead()}<style>@page{margin:15mm;}body{background:white!important;}</style></head><body>${printRef.current.innerHTML}</body></html>`);
    iframe.contentWindow?.document.close();
    setTimeout(() => { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); setTimeout(() => document.body.removeChild(iframe), 1000); }, 500);
  };

  return (
    <div className="font-sans space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Monitor de Simulações</h1>
          <p className="text-sm text-muted-foreground">Acompanhe simulações, análises e aprovações em tempo real.</p>
        </div>
        <div className="flex items-center gap-4">
          <button type="button" onClick={handleExportExcel} disabled={exporting} className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50">
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            Excel
          </button>
          <Button onClick={() => load(0)} disabled={loading} className="cta-gradient border-0 rounded-none text-white"><RefreshCw className={`mr-2 h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} /> Atualizar</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_1.4fr]">
        {[
          { label: "Total", value: Number(stats.total).toLocaleString("pt-BR"), special: false },
          { label: "Simulações com ofertas", value: Number(stats.com_condicoes).toLocaleString("pt-BR"), special: false },
          { label: "Leads enviados", value: Number(stats.leads_enviados).toLocaleString("pt-BR"), special: false },
          { label: "Pré-aprovadas", value: Number(stats.pre_aprovadas).toLocaleString("pt-BR"), special: false },
          { label: "Volume (leads + pré-aprovadas)", value: BRL(Number(stats.volume)), special: true },
        ].map((t) => (
          <div 
            key={t.label} 
            className={`rounded-none border p-4 flex flex-col justify-between shadow-xs ${
              t.special 
                ? "bg-surface-alt border-border text-foreground" 
                : "border-border bg-card text-foreground"
            }`}
          >
            <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground whitespace-nowrap">
              {t.label}
            </div>
            <div className="mt-2 text-xl font-semibold tracking-tight whitespace-nowrap">
              {t.value}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-none border border-border bg-card flex flex-col shadow-xs">
        <div className="flex flex-col gap-3 border-b border-border p-4 bg-muted/50">
          <div className="lg:hidden">
            <Button variant="outline" onClick={() => setMobileFilterOpen(true)} className="w-full h-11 rounded-none gap-2 justify-start bg-card border-border text-foreground shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"><GradientIcon icon={Filter} size={16} /> Filtros</Button>
          </div>
          <div className="flex flex-col lg:flex-row lg:items-center gap-4">
            <div className="relative w-full lg:flex-1 lg:max-w-md">
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar nome ou CPF/CNPJ..." className="h-11 w-full rounded-none bg-card border border-border pl-5 pr-12 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground transition-all shadow-none" />
              <Search className="absolute right-4 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-muted-foreground" />
            </div>

            <div className="hidden lg:flex lg:items-center lg:gap-2 lg:ml-auto">
              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-10 w-[175px] rounded-none gap-2 bg-card border-border transition-colors text-foreground justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="flex items-center gap-2 truncate"><Filter className="h-3.5 w-3.5 opacity-50 shrink-0" /><span className="truncate">Parceiro: {selectedPartners.length === 0 ? "Todos" : `${selectedPartners.length} sel.`}</span></span><ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56 p-0 rounded-none border-border shadow-xs" align="start">
                  <Command className="bg-card"><CommandList><CommandGroup>
                    <CommandItem onSelect={() => setSelectedPartners([])} className="cursor-pointer text-foreground rounded-none hover:bg-accent"><div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedPartners.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>{selectedPartners.length === 0 && "✓"}</div>Todos Parceiros</CommandItem>
                    {partnersList.map((p) => {
                      const isSelected = selectedPartners.includes(String(p.id));
                      return (<CommandItem key={p.id} onSelect={() => { if (isSelected) setSelectedPartners(selectedPartners.filter((id) => id !== String(p.id))); else setSelectedPartners([...selectedPartners, String(p.id)]); }} className={`cursor-pointer rounded-none text-foreground hover:bg-accent ${isSelected ? "bg-muted font-medium" : ""}`}><div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>{isSelected && "✓"}</div>{p.name}</CommandItem>);
                    })}
                  </CommandGroup></CommandList></Command>
                </PopoverContent>
              </Popover>

              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-10 w-[175px] rounded-none gap-2 bg-card border-border transition-colors text-foreground justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="flex items-center gap-2 truncate"><Filter className="h-3.5 w-3.5 opacity-50 shrink-0" /><span className="truncate">Produto: {selectedProducts.length === 0 ? "Todos" : `${selectedProducts.length} sel.`}</span></span><ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56 p-0 rounded-none border-border shadow-xs" align="start">
                  <Command className="bg-card"><CommandList><CommandGroup>
                    <CommandItem onSelect={() => setSelectedProducts([])} className="cursor-pointer text-foreground rounded-none hover:bg-accent"><div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedProducts.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>{selectedProducts.length === 0 && "✓"}</div>Todos Produtos</CommandItem>
                    {productsList.map((p) => {
                      const isSelected = selectedProducts.includes(String(p.id));
                      return (<CommandItem key={p.id} onSelect={() => { if (isSelected) setSelectedProducts(selectedProducts.filter((id) => id !== String(p.id))); else setSelectedProducts([...selectedProducts, String(p.id)]); }} className={`cursor-pointer rounded-none text-foreground hover:bg-accent ${isSelected ? "bg-muted font-medium" : ""}`}><div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>{isSelected && "✓"}</div>{p.name}</CommandItem>);
                    })}
                  </CommandGroup></CommandList></Command>
                </PopoverContent>
              </Popover>

              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-10 w-[175px] rounded-none gap-2 bg-card text-foreground border-border transition-colors justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="flex items-center gap-2 truncate"><Filter className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Situação: {selectedStatus.length === 0 ? "Todos" : selectedStatus.includes("Qualificadas") && selectedStatus.length === 1 ? "Qualificadas" : `${selectedStatus.length} sel.`}</span></span><ChevronDown className="h-3 w-3 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="p-0 w-56 bg-card border-border rounded-none shadow-xs z-50" align="start">
                  <Command className="bg-transparent"><CommandList><CommandGroup>
                    <CommandItem onSelect={() => handleSelectStatus("Todas")} className="cursor-pointer text-foreground rounded-none hover:bg-accent"><div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selectedStatus.length === 0 ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>{selectedStatus.length === 0 && "✓"}</div>Todas</CommandItem>
                    {statusOptions.filter((s) => s !== "Qualificadas").map((s) => {
                      const isSelected = selectedStatus.includes(s);
                      return (<CommandItem key={s} onSelect={() => handleSelectStatus(s)} className={`cursor-pointer rounded-none text-foreground hover:bg-accent ${isSelected ? "bg-muted font-medium" : ""}`}><div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${isSelected ? "bg-foreground text-background border-foreground" : "opacity-50"}`}>{isSelected && "✓"}</div>{s}</CommandItem>);
                    })}
                  </CommandGroup></CommandList></Command>
                </PopoverContent>
              </Popover>

              <Popover modal={isMobile}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-10 w-[175px] rounded-none gap-2 bg-card border-border transition-colors text-foreground justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="flex items-center gap-2 truncate"><Filter className="h-3.5 w-3.5 opacity-50 shrink-0" /><span className="truncate">Período: {dateRange === "custom" ? "Personalizado" : dateRange === "30" ? "30 dias" : dateRange === "90" ? "90 dias" : "Tudo"}</span></span><ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="p-0 w-auto rounded-none border-border shadow-xs" align="start">
                  <Command className="bg-card"><CommandList><CommandGroup>
                    <CommandItem onSelect={() => setDateRange("30")} className="rounded-none text-foreground cursor-pointer hover:bg-accent">Últimos 30 dias</CommandItem>
                    <CommandItem onSelect={() => setDateRange("90")} className="rounded-none text-foreground cursor-pointer hover:bg-accent">Últimos 90 dias</CommandItem>
                    <CommandItem onSelect={() => setDateRange("all")} className="rounded-none text-foreground cursor-pointer hover:bg-accent">Todo o período</CommandItem>
                  </CommandGroup><div className="p-2 border-t border-border"><Calendar mode="range" selected={customRange} onSelect={(range) => { setCustomRange(range); setDateRange("custom"); }} numberOfMonths={1} /></div></CommandList></Command>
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
                <th className="px-3 py-2.5 w-[120px] max-w-[120px]">Cliente</th>
                <th className="px-3 py-2.5 w-[140px]">Estágio/Produto</th>
                <th className="px-3 py-2.5 w-[190px]">Oferta</th>
                <th className="px-3 py-2.5 w-[130px] text-right">Financiado</th>
                <th className="px-3 py-2.5 w-[150px]">Situação</th>
                <th className="px-3 py-2.5 w-[130px]">Parceiro / Bancos</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const created = formatDate(r.created_at);
                const updated = formatDate(r.updated_at);
                const statusName = r.status_types?.name ?? "—";
                const stageName = r.stage_types?.name ?? "—";
                const productName = r.product_types?.name ?? "—";
                const banks = banksOfRow(r);
                const bankIndex = Math.min(shownBank[r.id] ?? 0, Math.max(banks.length - 1, 0));
                // A parcela é a do banco na frente do carrossel
                const shown = banks.length > 1 ? banks[bankIndex] : r;
                const parcela = shown.installments && shown.installment_value ? `${shown.installments}x ${BRL(shown.installment_value)}` : "—";
                const rawOffers = safeArray<Record<string, unknown>>(r.simulation_offers);
                const offer = rawOffers[0] || {};
                const endEvent = offer?.event_end_date ? new Date(String(offer.event_end_date)).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
                const rawDoc = r.document?.replace(/\D/g, "") || "";
                const doc = rawDoc.length === 14 ? rawDoc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : rawDoc.length === 11 ? rawDoc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : r.document || "—";
                const phone = r.phone?.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3") ?? "";

                return (
                  <tr key={r.id} onClick={() => handleSelectSimulation(r)} className="border-b border-border hover:bg-muted cursor-pointer transition-colors">
                  <td className="px-3 py-2.5 w-[75px]"><div className="font-medium text-foreground">{created.d}</div><div className="text-[11px] text-muted-foreground">{created.h}</div></td>
                  <td className="px-3 py-2.5 w-[120px] max-w-[120px]"><div className="font-medium text-foreground truncate" title={r.name || ""}>{r.name || "—"}</div><div className="text-[11px] text-muted-foreground">{doc}</div><div className="text-[11px] text-muted-foreground">{phone || "—"}</div></td>
                  <td className="px-3 py-2.5 w-[140px]"><div className="font-medium text-foreground">{stageName}</div><div className="text-[11px] text-muted-foreground">{productName}</div><div className="text-[10px] text-muted-foreground mt-0.5 uppercase tracking-tight">{r.partners?.name || "—"}</div></td>
                  <td className="px-3 py-2.5 max-w-[190px] sm:max-w-[220px]"><div className="font-medium text-foreground truncate">{String(offer?.offer_description || "—")}</div><div className="text-[11px] text-muted-foreground truncate mt-0.5">{String(offer?.event_id || "—")} - {String(offer?.event_description || "—")}</div><div className="text-[10px] text-muted-foreground mt-0.5">{BRL(Number(offer?.offer_value || 0))} {endEvent ? `(Fim: ${endEvent})` : ""}</div></td>
                  <td className="px-3 py-2.5 w-[130px] text-right"><div className="font-semibold text-foreground">{BRL(r.financed_amount)}</div><div className="text-[10px] text-muted-foreground">{r.down_payment_percentage === 0 ? "Sem entrada" : r.down_payment_percentage != null ? `Entrada: ${r.down_payment_percentage.toFixed(0)}%` : "—"}</div><div className="text-[10px] text-muted-foreground">{parcela}</div></td>
                  <td className="px-3 py-2.5 w-[150px]"><div className="flex flex-col items-start gap-1"><span className={`inline-flex items-center whitespace-nowrap rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${statusClass(statusName)}`}>{statusName}</span><span className="text-[11px] font-medium text-foreground">{stageName}</span><span className="text-[10px] text-muted-foreground">{updated.d} {updated.h}</span></div></td>
                  <td className="px-3 py-2.5 w-[130px]">
                      <div className="flex items-start gap-1.5">
                        <div className="flex h-9 w-9 items-center justify-center bg-transparent shrink-0 rounded-[6px] overflow-hidden">
                          {r.partners?.logo_url ? (
                            <img src={r.partners.logo_url} className="h-full w-full object-cover" alt={r.partners.name} />
                          ) : (
                            <span className="flex items-center justify-center h-full w-full text-[10px] font-bold uppercase text-foreground bg-accent">
                              {r.partners?.name?.slice(0, 3)}
                            </span>
                          )}
                        </div>
                        {banks.length > 0 && (
                          <>
                            <span className="text-muted-foreground text-xs leading-9">/</span>
                            <BankStack banks={banks} index={bankIndex} onChange={(next) => setShownBank((current) => ({ ...current, [r.id]: next }))} />
                          </>
                        )}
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
            <div className="text-xs text-muted-foreground font-medium">{rows.length === 0 ? "Nenhum resultado" : `${page * PAGE_SIZE + 1} a ${page * PAGE_SIZE + rows.length}`}</div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => { const prev = Math.max(0, page - 1); setPage(prev); load(prev); }} disabled={page === 0 || loading} className="h-8 text-xs rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary"><ChevronLeft className="mr-1 h-3.5 w-3.5" />Anterior</Button>
              <Button variant="outline" size="sm" onClick={() => { const next = Math.min(totalPages - 1, page + 1); setPage(next); load(next); }} disabled={page >= totalPages - 1 || loading} className="h-8 text-xs rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary">Próxima<ChevronRight className="ml-1 h-3.5 w-3.5" /></Button>
            </div>
          </div>
        )}
      </div>

      <Sheet open={!!activeSimulation} onOpenChange={(open) => !open && setActiveSimulation(null)}>
        <SheetContent className="w-full sm:max-w-xl flex flex-col h-full p-0 overflow-hidden bg-card rounded-none">
          {activeSimulation &&
            (() => {
          const sim = activeSimulation;
          const rawOffers = safeArray<Record<string, unknown>>(sim.simulation_offers);
          const baseOffer = rawOffers[0] || {};
          const offerRow: OfferView = { ...baseOffer, category_types: safeArray(baseOffer.category_types as OfferView["category_types"])[0] || null };
              
              const bank = sim.financial_institutions || {};
              const ed = sim.entity_details || {};
              const firstUpdate = safeArray(sim.simulation_updates)[0] || {};

              const rawPayloadObj = (
                typeof sim.raw_payload === "string" 
                  ? (() => { try { return JSON.parse(sim.raw_payload); } catch { return {}; } })() 
                  : sim.raw_payload
              ) as Record<string, unknown> | null;

              const pageConfigs = (rawPayloadObj?.page_configs as Record<string, unknown>) || null;
              const pageFaqs = safeArray((rawPayloadObj as { page_faqs?: FaqItem[] | FaqItem | null } | null)?.page_faqs);
              const consentConfigsRaw = (rawPayloadObj?.consent_configs as Array<Record<string, unknown>>) || [];
              const extractedConsentConfigs = safeArray(consentConfigsRaw).filter(
                (c): c is Record<string, unknown> => c !== null && typeof c === 'object' && Object.keys(c).length > 0
              );
              const validConsents = safeArray(sim.simulation_consents).filter(
                (c): c is Record<string, unknown> => c !== null && typeof c === 'object' && c.consent_id != null
              );

              return (
                <div className="flex flex-col h-full overflow-hidden">
                  <div className="p-4 sm:p-6 pb-4 border-b border-border bg-card shrink-0">
                    <SheetHeader className="space-y-3 text-left">
                      <div className="flex items-center justify-between gap-2 pr-8">
                        <div className="flex items-center gap-2 min-w-0">
                          {/* ✅ CORREÇÃO AQUI: rounded-[6px] forçado, sem border, bg-transparent, object-cover */}
                          <div className="flex h-7 w-7 items-center justify-center bg-transparent shrink-0 rounded-[6px] overflow-hidden">
                            {sim.partners?.logo_url ? (
                              <img src={sim.partners.logo_url} className="h-full w-full object-cover" alt={sim.partners?.name} />
                            ) : (
                              <span className="flex items-center justify-center h-full w-full text-[9px] font-bold uppercase text-foreground bg-accent">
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
                          <span className="text-[11px] font-bold text-foreground uppercase tracking-wider">{sim.product_types?.name || "Financiamento"}</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`inline-flex items-center rounded-none px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${statusClass(sim.status_types?.name)}`}>
                              {sim.status_types?.name || "Pendente"}
                            </span>
                          </div>
                        </div>
                        <SheetTitle className="text-lg sm:text-xl font-bold text-foreground break-words text-left w-full">{sim.name || "—"}</SheetTitle>
                      </div>
                    </SheetHeader>
                  </div>

                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <PanelVisit visitData={sim} updateData={firstUpdate} />
                    <PanelEntity entity={sim} entityDetails={ed} />
                    
                    {Object.keys(offerRow).length > 0 && <PanelOffer offer={offerRow} />}
                    {Object.keys(offerRow).length > 0 && <PanelSeller offer={offerRow} />}
                    
                    {validConsents.length > 0 && <PanelAcceptedConsents consents={validConsents} />}
                    {Number(sim.partner_id) === 3 ? <PanelFlowcredi simulation={sim} /> : <PanelSimulation simulation={sim} bank={bank} />}
                    
                    {pageConfigs && <PanelProduct config={pageConfigs} />}
                    {extractedConsentConfigs.length > 0 && <PanelConsents configs={extractedConsentConfigs} />}
                    {pageFaqs.length > 0 && <PanelFAQ faqs={pageFaqs} isPrint={false} />}
                    {!!pageConfigs?.footer && <PanelFooter footer={pageConfigs.footer} />}
                  </div>

                  <div className="p-4 bg-card border-t border-border flex items-center justify-between gap-3 shrink-0 shadow-xs">
                    <Button variant="outline" onClick={handlePrintSheet} className="flex-1 rounded-none text-xs gap-2 border-border text-foreground h-10 font-bold hover:bg-primary hover:text-primary-foreground hover:border-primary"><FileDown className="h-4 w-4" /> PDF</Button>
                    <Button variant="outline" onClick={() => setStepsSource({ kind: "simulation", simulationId: sim.id })} className="flex-1 rounded-none text-xs gap-2 border-border text-foreground h-10 font-bold hover:bg-primary hover:text-primary-foreground hover:border-primary"><ListOrdered className="h-4 w-4" /> Passos</Button>
                    <Button onClick={() => setActiveSimulation(null)} className="cta-gradient border-0 flex-1 rounded-none text-xs text-white h-10 font-bold">Fechar</Button>
                  </div>
                </div>
              );
            })()}
        </SheetContent>
      </Sheet>

      <StepsPanel
        source={stepsSource}
        subtitle={activeSimulation ? `${activeSimulation.product_types?.name || "Simulação"}${activeSimulation.created_at ? ` de ${formatStepDate(activeSimulation.created_at)}` : ""}` : undefined}
        onClose={() => setStepsSource(null)}
      />

      <div style={{ display: "none" }}>
        <div ref={printRef} className="w-full text-slate-900 bg-white p-8">
          {activeSimulation &&
            (() => {
              const sim = activeSimulation;
              const rawOffers = safeArray<Record<string, unknown>>(sim.simulation_offers);
              const baseOffer = rawOffers[0] || {};
              const offerRow: OfferView = { ...baseOffer, category_types: safeArray(baseOffer.category_types as OfferView["category_types"])[0] || null };

              const bank = sim.financial_institutions || {};
              const ed = sim.entity_details || {};
              const firstUpdate = safeArray(sim.simulation_updates)[0] || {};
              const rawPayloadObj = typeof sim.raw_payload === "string" ? (() => { try { return JSON.parse(sim.raw_payload); } catch { return {}; } })() : sim.raw_payload || {};
              const pageConfigs = (rawPayloadObj as { page_configs?: PageConfigs | null }).page_configs || null;
              const pageFaqs = safeArray((rawPayloadObj as { page_faqs?: FaqItem[] | FaqItem | null } | null)?.page_faqs);
              const consentConfigsRaw = (rawPayloadObj?.consent_configs as Array<Record<string, unknown>>) || [];
              const extractedConsentConfigs = safeArray(consentConfigsRaw).filter(
                (c): c is Record<string, unknown> => c !== null && typeof c === 'object' && Object.keys(c).length > 0
              );
              const validConsents = safeArray(sim.simulation_consents).filter(
                (c): c is Record<string, unknown> => c !== null && typeof c === 'object' && c.consent_id != null
              );

              return (
                <div className="space-y-6">
                  <div className="flex items-center justify-between border-b border-neutral-200 pb-4 mb-4">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-bold text-neutral-900 uppercase">{sim.product_types?.name || "Financiamento"}</span>
                        <span className={`px-2.5 py-0.5 text-xs font-bold rounded-none border border-neutral-300 bg-neutral-50 text-neutral-900 uppercase`}>{sim.status_types?.name || "Pendente"}</span>
                      </div>
                      <h1 className="text-2xl font-bold text-neutral-950">{sim.name || "Cliente sem nome"}</h1>
                    </div>
                  </div>

                  <PanelVisit visitData={sim} updateData={firstUpdate} />
                  <PanelEntity entity={sim} entityDetails={ed} />

                  {Object.keys(offerRow).length > 0 && <PanelOffer offer={offerRow} />}
                  {Object.keys(offerRow).length > 0 && <PanelSeller offer={offerRow} />}
                  {validConsents.length > 0 && <PanelAcceptedConsents consents={validConsents} />}
                  {Number(sim.partner_id) === 3 ? <PanelFlowcredi simulation={sim} /> : <PanelSimulation simulation={sim} bank={bank} />}

                  {pageConfigs && <PanelProduct config={pageConfigs} />}
                  {extractedConsentConfigs.length > 0 && <PanelConsents configs={extractedConsentConfigs} />}
                  {pageFaqs.length > 0 && <PanelFAQ faqs={pageFaqs} isPrint={true} />}
                  {!!pageConfigs?.footer && <div className="pt-2 break-inside-avoid"><PanelFooter footer={pageConfigs.footer} /></div>}
                </div>
              );
            })()}
        </div>
      </div>

      {/* =========================================================
          GAVETA DE FILTROS MOBILE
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
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="flex items-center gap-2 truncate">
                      <Filter className="h-4 w-4 shrink-0 text-brand-accent" />
                      Período: {dateRange === "custom" ? "Personalizado" : dateRange === "30" ? "30 dias" : dateRange === "90" ? "90 dias" : "Tudo"}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[calc(100vw-3rem)] sm:w-auto p-0 bg-card border-border rounded-none z-50 shadow-xs" align="start">
                  <Command className="bg-card">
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
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="truncate">
                      {selectedPartners.length === 0 ? "Todos Parceiros" : `${selectedPartners.length} parceiro(s) sel.`}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[calc(100vw-3rem)] sm:w-56 p-0 bg-card border-border rounded-none z-50 shadow-xs" align="start">
                  <Command className="bg-card">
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
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border hover:bg-primary hover:text-primary-foreground hover:border-primary">
                    <span className="truncate">
                      {selectedProducts.length === 0 ? "Todos Produtos" : `${selectedProducts.length} produto(s) sel.`}
                    </span>
                    <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[calc(100vw-3rem)] sm:w-56 p-0 bg-card border-border rounded-none z-50 shadow-xs" align="start">
                  <Command className="bg-card">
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
                  <Button variant="outline" className="h-11 w-full rounded-none justify-between gap-2 bg-card text-foreground border-border hover:bg-primary hover:text-primary-foreground hover:border-primary">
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