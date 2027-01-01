-- =============================================================================
-- BASELINE — estrutura completa do banco Wallet sbX, numa versão única
--
-- O que tem: tudo do schema public (46 tabelas, 168 funções, 46 políticas de RLS,
-- 45 gatilhos, índices, permissões), as extensões e as 3 políticas do Storage para as logos
-- dos bancos. Login do backoffice e do Screening na versão SAML (a mesma de produção).
-- O que NÃO tem: dados (supabase/seed.sql, seed_municipalities.sql e seed_professions.sql), senhas, Secrets, Vault,
-- jobs do cron (supabase/crons.sql) e o bucket "logos" do Storage (criado pelo seed).
--
-- Como usar:
-- - Ambiente NOVO (ex.: produção): roda inteiro pelo `supabase db push`. Depois,
--   seguir o "Roteiro de um ambiente novo" da Ajuda do Sandbox (senha do
--   db_edge_worker, Secrets, Vault, crons).
-- - DEV e HOMOLOGAÇÃO: NÃO executar (a estrutura já existe). Só registrar como
--   aplicada: supabase migration repair 20261217210000 --status applied
--
-- Igual à estrutura do banco de homologação em 30/12/2026.
-- 25/12/2026: 15 funções do Screening (12 RPCs de tela, current_screening_actor e as duas do e-mail diário)
-- ficam só com postgres e authenticated; handle_updated_at (função de gatilho) só com postgres.
-- 25/12/2026: apagada log_simulation_status_change (função de gatilho sem lógica e sem gatilho; o histórico de
-- status fica em simulation_updates).
-- 25/12/2026: 7 tabelas com as colunas na ordem certa e as de controle no fim: created_by em backoffice_users,
-- screening_users e screening_searches; created_by e updated_by em allowed_email_domains,
-- notification_alert_recipients e orchestrator_configs; screening_runs só na ordem. As 9 funções que gravam nelas
-- guardam quem criou e quem alterou.
-- 25/12/2026: o visitante (anon) perde a leitura das 8 tabelas de domínio e da sequência de product_types: a política já não
-- deixava ele ler nada. get_backoffice_consults recebe p_status (Situação) e visit_stats conta as mesmas linhas da lista.
-- 27/12/2026: situação do lote em visit_offers (offer_available, offer_checked_at) e simulation_offers (também
-- offer_current_value); 3 funções novas (get_customer_simulations, save_offer_statuses e get_backoffice_rpc_catalog);
-- comentário em todas as funções, igual ao de src/lib/sandbox-rpc-catalog.ts.
-- 27/12/2026: get_customer_simulations devolve o CET de cada banco, a Parcela Padrão da rota e a vigência das tarifas
-- (payment_fees_valid_from, no lugar de payment_factors_valid_from), as duas do cartão.
-- 27/12/2026: get_customer_simulations devolve uma página e as quantidades por produto e aba (p_products, p_tab, p_page,
-- p_page_size), no lugar da lista inteira.
-- 27/12/2026: get_customer_simulations devolve o valor pedido e a garantia no crédito (home e car equity) e deixa de fora o
-- crédito expirado que não foi enviado ao banco.
-- 27/12/2026: get_customer_simulations devolve todas as opções simuladas no crédito, a que o cliente marcou e o logo dos bancos
-- que responderam.
-- 28/12/2026: get_customer_simulations lê a validade, a Parcela Padrão, o WhatsApp e o selo do histórico da simulação
-- (raw_payload), e não da rota de hoje; só a vigência das tarifas do cartão continua na rota. Selo da seção só quando é um só.
-- 28/12/2026: save_backoffice_orchestrator_config também muda o WhatsApp e a validade das simulações já feitas, quando o admin
-- pede, e devolve quantas mudaram; 2 funções novas: route_simulations_to_update (quais mudam) e
-- get_backoffice_route_simulations_impact (as quantidades mostradas antes de salvar).
-- 28/12/2026: get_customer_simulations: o selo de parceria do alto olha só a aba pedida
-- 28/12/2026: seguro: get_customer_simulations traz também quem só consultou, com o WhatsApp e o selo, e deixa de fora as
-- consultas expiradas; route_simulations_to_update e save_backoffice_orchestrator_config mudam também o WhatsApp delas.
-- 28/12/2026: get_customer_simulations devolve o protocolo da solicitação enviada à FlowCredi (protocol).
-- 29/12/2026: result_partner_types com alert_group (grupo que recebe o alerta da resposta) e sem result_id; apagada a tabela
-- result_types, que nunca foi usada: a resposta do parceiro aponta direto para status_types.
-- 30/12/2026: função nova get_backoffice_report_notifications (relatório Notificações do backoffice).
-- 30/12/2026: get_backoffice_report_notifications usa o produto gravado no e-mail quando a simulação foi apagada ou está sem produto.
-- 30/12/2026: get_backoffice_simulations devolve também os bancos com condição (banks), um por banco.
-- 30/12/2026: cadastro de Profissões: tabela profession_types e seis funções (get_profession_types, da jornada, e as cinco da tela
-- do backoffice). log_access_event aceita /backoffice/professions.
-- 31/12/2026: registro das simulações passo a passo: tabela simulation_events e três funções (save_simulation_events,
-- claim_pending_simulation_events e finish_simulation_event), só para o db_edge_worker. Apagar a simulação ou a visita apaga os
-- eventos dela (função delete_simulation_events e gatilhos trg_delete_events_simulations e trg_delete_events_visits).
-- 31/12/2026: simulation_events com o produto (product_id) e a tela (step), e com as consultas que falharam (ViaCEP, IBGE e sbX).
-- 31/12/2026: função nova get_backoffice_report_failures (relatório Falhas do backoffice); o índice idx_simulation_events_failures
-- cobre também os eventos ignorados.
-- 31/12/2026: a chave secreta (service_role) perde o acesso às 9 tabelas e às 23 funções do Screening que ainda a aceitavam: o motor usa
-- só o db_edge_worker e a tela, só o login do funcionário.
-- 31/12/2026: usuários do backoffice: backoffice_users, backoffice_user_details e backoffice_access_requests sem acesso direto, nem
-- pela chave secreta; seis funções novas, só para o db_edge_worker (is_backoffice_admin, get_backoffice_access_state,
-- create_backoffice_access_request, get_backoffice_access_requests, reject_backoffice_access_request e save_backoffice_user).
-- 31/12/2026: allowed_email_domains sem acesso direto, nem pela chave secreta; get_backoffice_access_state diz também se o domínio
-- do e-mail é permitido.
-- 31/12/2026: histórico de acessos ao backoffice: login_history e login_history_details sem acesso direto, nem pela chave secreta; duas
-- funções novas, só para o db_edge_worker (get_pending_login_locations e save_login_location). register_access_log, sem uso, fica sem
-- permissão para ninguém.
-- 31/12/2026: visitas e simulações: as 6 tabelas de visita (visits e visit_*) e as 7 de simulação (simulations e simulation_*, menos
-- simulation_events, que já era fechada) sem acesso pela chave secreta (service_role). As Edge Functions leem, incluem e alteram pelo
-- db_edge_worker, como antes; o backoffice vê por função. Também financial_institutions e financial_institution_partners, que a chave
-- secreta podia ler e ninguém usava assim.
-- 31/12/2026: fila de e-mails (notification_outbox), e-mails enviados (notifications) e destinatários dos alertas
-- (notification_alert_recipients) sem acesso pela chave secreta; duas funções novas, só para o db_edge_worker
-- (archive_sent_notification e get_active_alert_recipients).
-- 31/12/2026: limite de chamadas: edge_rate_limits e edge_rate_limit_blocks sem acesso direto, nem pela chave secreta: check_rate_limit passa
-- a security definer e a função nova count_rate_limit_blocks conta os bloqueios da última hora. Bancos: financial_institutions e
-- financial_institution_partners sem a leitura do funcionário logado, que nenhuma tela usava.
-- 31/12/2026: rotas: orchestrator_configs sem acesso direto, nem pela chave secreta; quatro funções novas, só para o db_edge_worker
-- (get_journey_routes, get_home_routes, get_offer_search_routes e get_active_route_partners).
-- 31/12/2026: tabelas de domínio (partners, product_types, category_types, result_partner_types, stage_types e status_types) sem acesso
-- direto do funcionário logado nem da chave secreta; três funções novas: get_backoffice_filter_options e get_backoffice_result_statuses,
-- das telas do backoffice, e get_partner_product_names, só para o db_edge_worker, que segue lendo category_types e result_partner_types.
-- 01/01/2027: cache de IPs: tabela de parâmetros do app (app_settings, começa com ip_geo_cache.validity_hours = 24) e tabela
-- ip_geo_cache (unlogged), as duas sem acesso direto, nem pela chave secreta; duas funções só para o db_edge_worker (get_ip_geo_cache e
-- save_ip_geo_cache) e três da tela Cache de IPs (get_backoffice_ip_geo_cache, save_backoffice_ip_geo_cache_config e
-- delete_backoffice_ip_geo_cache). log_access_event aceita /backoffice/ip-cache. O job ip_geo_cache_cleanup fica em supabase/crons.sql.
-- 01/01/2027: nomes das UTMs na tela Parâmetros: utm.source_names (tipo lista) na app_setting_rules, save_backoffice_app_setting
-- com o tipo lista, get_backoffice_app_settings com as UTMs das visitas (options) e get_backoffice_utm_names (qualquer perfil).
-- 01/01/2027: get_backoffice_report_funnel devolve também `sources` (consultas do mês por produto e UTM da visita).
-- 01/01/2027: rate limit na tela Parâmetros: app_setting_rules com rate_limit.<função> (padrão do registry.ts), rate_limit_max
-- (o limite que vale) e check_rate_limit usando-a e gravando o limite que valeu; ip_geo_cache com created_by e updated_by.
-- 01/01/2027: Relatórios › Geolocalização (antes Origem): get_backoffice_report_geolocation no lugar da get_backoffice_visit_origins,
-- com o filtro de origem do Funil (p_origin: all, superbid ou direct).
-- 01/01/2027: tela Parâmetros: app_setting_rules (chaves aceitas, só as funções do banco leem), get_backoffice_app_settings e
-- save_backoffice_app_setting (só admin); sai a save_backoffice_ip_geo_cache_config; log_access_event aceita /backoffice/settings.
-- 01/01/2027: get_backoffice_visit_origins (Relatórios › Origem) passa a aceitar qualquer perfil do backoffice, como os
-- outros relatórios; antes só admin.
-- 01/01/2027: get_backoffice_ip_geo_cache devolve também a última execução da tarefa ip_geo_cache_cleanup (last_cleanup_job).
-- 01/01/2027: painel Passos da tela Simulações: get_backoffice_simulation_events, só leitura de simulation_events, no escopo do detalhe
-- da simulação; o conteúdo do passo só para admin.
-- =============================================================================

-- Usuário das Edge Functions (_shared/db.ts). Nasce SEM senha: a senha nunca fica
-- em arquivo. Definir depois, no SQL Editor do ambiente:
--   alter role db_edge_worker with password '<senha gerada na hora>';
-- BYPASSRLS é obrigatório: sem ele as funções não gravam visitas nem simulações.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'db_edge_worker') THEN
    CREATE ROLE db_edge_worker LOGIN BYPASSRLS;
  END IF;
END
$$;




SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";






CREATE EXTENSION IF NOT EXISTS "pg_net" WITH SCHEMA "extensions";








ALTER SCHEMA "public" OWNER TO "postgres";


-- Projeto novo do Supabase libera, por padrão, tudo o que é criado em "public" para anon e authenticated.
-- Homologação não tem esse padrão, e as permissões deste arquivo contam com isso: sem estas linhas,
-- funções internas ficariam chamáveis pelo navegador. Cada permissão necessária está nos GRANT do fim.
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "anon", "authenticated", "service_role";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "anon", "authenticated", "service_role";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "anon", "authenticated", "service_role";


CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE TYPE "public"."backofficerole" AS ENUM (
    'admin',
    'viewer',
    'manager'
);


ALTER TYPE "public"."backofficerole" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."apply_financial_institution_partner"(p_id uuid, p_old_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_map record;
  v_key text;
  v_count integer;
begin
  select * into v_map from public.financial_institution_partners where id = p_id;
  if v_map.financial_institution_id is not distinct from p_old_id then
    return 0;
  end if;
  v_key := public.normalize_partner_description(v_map.description);

  with changed_consults as (
    update public.simulation_consults c
       set financial_institution_id = v_map.financial_institution_id
      from public.simulations s
     where s.id = c.simulation_id
       and s.partner_id = v_map.partner_id
       and c.financial_institution_id is not distinct from p_old_id
       and public.normalize_partner_description(c.simulation_details ->> 'financial_institution_partner_code') = v_key
    returning c.simulation_id
  ), changed_simulations as (
    update public.simulations s
       set financial_institution_id = v_map.financial_institution_id
     where s.partner_id = v_map.partner_id
       and s.financial_institution_id is not distinct from p_old_id
       and public.normalize_partner_description(s.simulation_details ->> 'financial_institution_partner_code') = v_key
    returning s.id
  )
  select count(*) into v_count
    from (select simulation_id from changed_consults union select id from changed_simulations) t;
  return v_count;
end;
$function$;


ALTER FUNCTION "public"."apply_financial_institution_partner"(p_id uuid, p_old_id integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."apply_financial_institution_partner"(p_id uuid, p_old_id integer) IS 'Backoffice: Bancos — depois de associar (ou trocar) o banco de um código de parceiro, corrige as simulações e consultas que chegaram com aquele código. Devolve quantas mudaram.';


CREATE OR REPLACE FUNCTION "public"."apply_result_partner_type"(p_id character varying, p_old_status_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- Aprovação do parceiro (9 Com ofertas, 12 Pré-aprovado): vem da resposta dele, nunca do texto. A mesma
  -- regra está em _shared/partner-results.ts
  c_approval constant integer[] := array[9, 12];
  -- Do mais avançado para o menos avançado. Mesma ordem de PRIORITY em _shared/flowcredi-notice.ts
  c_priority constant integer[] := array[6, 5, 14, 1, 12, 4, 3, 11, 2, 13, 7, 8];
  -- Só recusas: o banco da simulação não muda (REFUSED no mesmo arquivo)
  c_refused constant integer[] := array[2, 13, 7, 8];
  v_result record;
  v_messages integer := 0;
  v_banks integer := 0;
begin
  select * into v_result from public.result_partner_types where id = p_id;
  if v_result.status_id is null then
    return 0;
  end if;

  -- 2.1 A simulação foi gravada com esta resposta e o status sugerido. Se já andou para outro status, não muda
  if p_old_status_id is not null and p_old_status_id <> v_result.status_id
     and not (p_old_status_id = any (c_approval)) and not (v_result.status_id = any (c_approval)) then
    with changed as (
      update public.simulations s
         set status_id = v_result.status_id,
             stage_id = coalesce((select st.stage_id from public.status_types st where st.id = v_result.status_id), s.stage_id)
       where s.result_partner_id = p_id and s.status_id = p_old_status_id
      returning s.id
    ), changed_consults as (
      update public.simulation_consults c
         set status_id = v_result.status_id
        from changed
       where c.simulation_id = changed.id and c.is_selected and c.status_id = p_old_status_id
      returning c.id
    )
    select count(*) into v_messages from changed;
  end if;

  -- 2.2 A resposta veio num banco do último aviso do parceiro: refaz a escolha do banco mais avançado, como o
  -- webhook. Se o status da simulação mudou depois do aviso, não muda
  with last_notice as (
    select distinct on (u.simulation_id) u.simulation_id, u.status_id, u.simulation_details -> 'banks' as banks
      from public.simulation_updates u
      join public.simulations s on s.id = u.simulation_id
     where s.partner_id = v_result.partner_id
       and jsonb_typeof(u.simulation_details -> 'banks') = 'array'
     order by u.simulation_id, u.created_at desc
  ), winner as (
    select n.simulation_id, w.*
      from last_notice n
      join public.simulations s on s.id = n.simulation_id and s.status_id is not distinct from n.status_id
      cross join lateral (
        select r.id as result_id, r.status_id,
               coalesce(nullif(btrim(b ->> 'bankCode'), ''), nullif(btrim(b ->> 'bankName'), '')) as bank_code
          from jsonb_array_elements(n.banks) b
          join public.result_partner_types r
            on r.partner_id = v_result.partner_id and r.description = btrim(b ->> 'status')
           and r.is_confirmed and r.status_id is not null
         order by array_position(c_priority, r.status_id) nulls last,
                  case when jsonb_typeof(b -> 'termMonths') = 'number' then (b ->> 'termMonths')::numeric end desc nulls last,
                  case when jsonb_typeof(b -> 'annualNominalRate') = 'number' then (b ->> 'annualNominalRate')::numeric end asc nulls last
         limit 1
      ) w
     where exists (select 1 from jsonb_array_elements(n.banks) b where btrim(b ->> 'status') = v_result.description)
  ), target as (
    select w.simulation_id, w.result_id, w.status_id, coalesce(st.stage_id, 3) as stage_id,
           case when w.status_id = any (c_refused) then null else w.bank_code end as bank_code,
           (select m.financial_institution_id from public.financial_institution_partners m
             where m.partner_id = v_result.partner_id and m.is_active
               and public.normalize_partner_description(m.description) = public.normalize_partner_description(w.bank_code)) as institution_id
      from winner w
      join public.status_types st on st.id = w.status_id
  ), changed as (
    update public.simulations s
       set status_id = t.status_id,
           stage_id = t.stage_id,
           result_partner_id = t.result_id,
           financial_institution_id = case when t.bank_code is null then s.financial_institution_id else t.institution_id end,
           simulation_details = case when t.bank_code is null then s.simulation_details
             else coalesce(s.simulation_details, '{}'::jsonb) || jsonb_build_object('financial_institution_partner_code', t.bank_code) end
      from target t
     where s.id = t.simulation_id
       and (s.status_id, s.result_partner_id) is distinct from (t.status_id, t.result_id)
    returning s.id
  )
  select count(*) into v_banks from changed;

  return v_messages + v_banks;
end;
$function$;


ALTER FUNCTION "public"."apply_result_partner_type"(p_id character varying, p_old_status_id integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."apply_result_partner_type"(p_id character varying, p_old_status_id integer) IS 'Backoffice: Resultados — depois de associar o status a uma resposta de parceiro, recalcula o status das simulações que esperavam por ela (mensagens e bancos). Também usada pelo webhook da FlowCredi. Devolve quantas mudaram.';


CREATE OR REPLACE FUNCTION "public"."audit_login_stats"("p_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_status" "text" DEFAULT 'all'::"text", "p_event" "text" DEFAULT 'all'::"text", "p_search" "text" DEFAULT NULL::"text") RETURNS TABLE("total" bigint, "sucessos" bigint, "falhas" bigint, "bloqueios" bigint, "emails_unicos" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  -- [FIX F3]: antes exigia só is_current_user_backoffice() (qualquer papel,
  -- inclusive viewer), permitindo usar p_search como oráculo de existência de
  -- e-mail/IP no login_history. Alinhado ao mesmo gate de get_backoffice_audit.
  if not public.is_current_user_backoffice_admin() then
    raise exception 'not authorized';
  end if;

  return query
  select
    count(*)::bigint,
    count(*) filter (where success = true)::bigint,
    count(*) filter (where success = false)::bigint,
    count(*) filter (where event = 'blocked' or failure_reason = 'account_locked')::bigint,
    count(distinct lower(email))::bigint
  from public.login_history
  where (p_from   is null or created_at >= p_from)
    and (p_to     is null or created_at <= p_to)
    and (p_status = 'all' or (p_status = 'success' and success = true)
                          or (p_status = 'fail' and success = false))
    and (p_event  = 'all' or event = p_event)
    and (p_search is null or email ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
                          or ip_address ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%');
end;
$$;


ALTER FUNCTION "public"."audit_login_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."audit_login_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") IS 'Backoffice: Auditoria — totais de acesso (sucessos, falhas) do período e filtros da tela. Só admin.';


CREATE OR REPLACE FUNCTION "public"."can_write_bank_logo"(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.is_current_user_backoffice_admin()
     and coalesce(p_name, '') ~ '^[a-z0-9_]{1,80}_(400_400|email_96)\.png$'
     and not exists (
       select 1 from public.partners p
        where p.logo_url like '%/logos/' || replace(regexp_replace(p_name, '_(400_400|email_96)\.png$', ''), '_', '\_') || '\_400\_400.png'
     );
$function$;


ALTER FUNCTION "public"."can_write_bank_logo"(p_name text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."can_write_bank_logo"(p_name text) IS 'Segurança: o admin do backoffice pode gravar este arquivo de logo de banco no bucket logos (nome <banco>_400_400.png ou <banco>_email_96.png, sem sobrescrever logo de parceiro).';


CREATE OR REPLACE FUNCTION "public"."check_rate_limit"("p_bucket_key" "text", "p_max_requests" integer, "p_window_seconds" integer) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_count integer;
  v_window_start timestamptz;
  -- Limite que vale: o da tela Parâmetros para a função (início da chave, antes do ":"), ou o que a Edge Function mandou
  v_max integer := public.rate_limit_max(split_part(p_bucket_key, ':', 1), p_max_requests);
begin
  insert into public.edge_rate_limits (bucket_key, window_start, request_count)
  values (p_bucket_key, now(), 1)
  on conflict (bucket_key) do update set
    request_count = case
      when public.edge_rate_limits.window_start <= now() - (p_window_seconds || ' seconds')::interval
        then 1
      else public.edge_rate_limits.request_count + 1
    end,
    window_start = case
      when public.edge_rate_limits.window_start <= now() - (p_window_seconds || ' seconds')::interval
        then now()
      else public.edge_rate_limits.window_start
    end
  returning request_count, window_start into v_count, v_window_start;

  if v_count > v_max then
    -- Só chega aqui quando estoura -- "somente o que estourar jogamos lá".
    insert into public.edge_rate_limit_blocks (
      bucket_key, window_start, blocked_count, max_requests, window_seconds, last_blocked_at
    )
    values (p_bucket_key, v_window_start, 1, v_max, p_window_seconds, now())
    on conflict (bucket_key, window_start) do update set
      blocked_count = public.edge_rate_limit_blocks.blocked_count + 1,
      last_blocked_at = now();

    return false;
  end if;

  return true;
end;
$$;


ALTER FUNCTION "public"."check_rate_limit"("p_bucket_key" "text", "p_max_requests" integer, "p_window_seconds" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."check_rate_limit"("p_bucket_key" "text", "p_max_requests" integer, "p_window_seconds" integer) IS 'Segurança: conta a chamada na janela do limite (edge_rate_limits) e devolve se ainda está dentro do limite que vale para a função (rate_limit_max: o da tela Parâmetros ou, sem ele, o que a Edge Function mandou).';


CREATE OR REPLACE FUNCTION "public"."check_screening_runner"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select true;
$$;


ALTER FUNCTION "public"."check_screening_runner"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."check_screening_runner"() IS 'Screening: confere que a conexão da Edge Function (db_edge_worker) pode chamar as funções do Screening.';



CREATE OR REPLACE FUNCTION "public"."check_user_role"("required_roles" "text"[]) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     and coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false)
     and exists (
       select 1 from public.backoffice_users
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and is_active = true
          and role::text = any(required_roles)
     );
$$;


ALTER FUNCTION "public"."check_user_role"("required_roles" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."check_user_role"("required_roles" "text"[]) IS 'Objetivo: Verifica se o usuário autenticado possui pelo menos uma das roles especificadas no array (admin, manager, viewer) na tabela backoffice_users. Segurança: SECURITY DEFINER (search_path = public). Uso em RLS: Empregada em políticas de controle de acesso granular por cargo. Acessos: Restrita a usuários autenticados (bloqueada para anon e public).';



create or replace function public.claim_pending_simulation_events(p_simulation_id uuid, p_external_operation_id text)
returns jsonb
language sql
security definer
set search_path to 'public', 'pg_temp'
as $$
  -- processed_at é a marca de "alguém está aplicando". Se quem marcou parou no meio, volta a valer depois de 5 minutos
  with claimed as (
    update public.simulation_events e
       set processed_at = now()
     where e.id in (
       -- skip locked: aviso que outro processo está reservando ou apagando é pulado, sem esperar por ele (evita deadlock)
       select p.id
         from public.simulation_events p
        where p.status = 'pending'
          and p.event = 'webhook_received'
          and (p.processed_at is null or p.processed_at < now() - interval '5 minutes')
          and (p.simulation_id = p_simulation_id
            or (p.simulation_id is null and p.raw_payload->>'external_operation_id' = nullif(p_external_operation_id, '')))
          for update skip locked)
    returning e.id, e.origin, e.simulation_update_id, e.origin_details, e.raw_payload, e.created_at
  )
  select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb) from claimed c;
$$;


ALTER FUNCTION public.claim_pending_simulation_events(uuid, text) OWNER TO "postgres";


COMMENT ON FUNCTION public.claim_pending_simulation_events(uuid, text) IS 'Jornada: reserva os avisos de parceiro que chegaram antes de a simulação ser salva (simulation_events, status pending), pela simulação ou pelo número do processo no parceiro, para aplicar. Dois processos nunca recebem o mesmo aviso. Só db_edge_worker (financial-gateway e financial-gateway-webhook).';


CREATE OR REPLACE FUNCTION "public"."claim_rate_limit_alert"(p_bucket_key text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  insert into public.edge_rate_limits (bucket_key, window_start, request_count)
  values ('alert:' || p_bucket_key, now(), 1)
  on conflict (bucket_key) do update set window_start = now(), request_count = 1
    where public.edge_rate_limits.window_start <= now() - interval '1 hour';
  return found;
end;
$function$;


ALTER FUNCTION "public"."claim_rate_limit_alert"("p_bucket_key" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."claim_rate_limit_alert"("p_bucket_key" "text") IS 'Jornada: reserva o envio de um alerta repetível (no máximo um por hora por chave), em edge_rate_limits. Devolve true se pode enviar.';


CREATE OR REPLACE FUNCTION "public"."close_screening_expired_offers"("p_run_id" "uuid", "p_search_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_run public.screening_runs%rowtype;
  v_offer record;
  v_closed integer := 0;
  v_hidden integer := 0;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  for v_offer in
    select id, status, hidden_at from public.screening_offers
     where search_id = p_search_id and closed_at is null and end_date < now()
     for update
  loop
    if v_offer.status in ('preselected', 'excluded') and v_offer.hidden_at is null then
      update public.screening_offers set closed_at = now(), hidden_at = now() where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'HIDE', v_offer.status, v_offer.status, 'system',
              jsonb_build_object('run_id', p_run_id, 'reason', 'end_date_passed'));
      v_hidden := v_hidden + 1;
    else
      update public.screening_offers set closed_at = now() where id = v_offer.id;
    end if;
    v_closed := v_closed + 1;
  end loop;
  return jsonb_build_object('ok', true, 'closed', v_closed, 'hidden', v_hidden);
end;
$$;


ALTER FUNCTION "public"."close_screening_expired_offers"("p_run_id" "uuid", "p_search_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."close_screening_expired_offers"("p_run_id" "uuid", "p_search_id" "uuid") IS 'Screening: lotes com data de fim vencida ganham closed_at; Pré-selecionado e Fora dos filtros somem da tela.';



CREATE OR REPLACE FUNCTION "public"."count_rate_limit_blocks"("p_bucket_key" "text") RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select coalesce(sum(b.blocked_count), 0)::integer
    from public.edge_rate_limit_blocks b
   where b.bucket_key = p_bucket_key
     and b.last_blocked_at >= now() - interval '1 hour';
$$;


ALTER FUNCTION "public"."count_rate_limit_blocks"("p_bucket_key" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."count_rate_limit_blocks"("p_bucket_key" "text") IS 'Segurança: conta quantas vezes uma chave (função e IP) foi barrada pelo limite de chamadas na última hora, em edge_rate_limit_blocks. Só service_role, pelo limite das Edge Functions.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_alert"("p_name" "text", "p_email" "text", "p_categories" "text"[]) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' or length(v_email) > 200 then
    raise exception 'invalid_email';
  end if;

  begin
    insert into public.notification_alert_recipients (name, email, alert_categories, is_active, created_by, updated_by)
    values (v_name, v_email, array(select distinct c from unnest(p_categories) c order by c), true,
            lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'email_in_use';
    when check_violation then raise exception 'invalid_categories';
  end;
end;
$_$;


ALTER FUNCTION "public"."create_backoffice_alert"("p_name" "text", "p_email" "text", "p_categories" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_alert"("p_name" "text", "p_email" "text", "p_categories" "text"[]) IS 'Backoffice: Alertas — cadastra um destinatário dos alertas do sistema, com os grupos de alerta. Só admin.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_category_type"(p_id integer, p_name text, p_product_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_visits integer;
  v_simulations integer;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if p_id is null or p_id < 1 then
    raise exception 'invalid_id';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'invalid_name';
  end if;
  if p_product_id is not null and not exists (select 1 from public.product_types where id = p_product_id) then
    raise exception 'invalid_product';
  end if;

  begin
    insert into public.category_types (id, name, product_id, created_by, updated_by)
    values (p_id, v_name, p_product_id, lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'id_in_use';
  end;

  with changed as (
    update public.visit_offers set category_id = p_id
     where category_id is null and offer_details ->> 'category_id' = p_id::text
    returning visit_id
  )
  select count(distinct visit_id) into v_visits from changed;
  with changed as (
    update public.simulation_offers set category_id = p_id
     where category_id is null and offer_details ->> 'category_id' = p_id::text
    returning simulation_id
  )
  select count(distinct simulation_id) into v_simulations from changed;

  return jsonb_build_object('visits', v_visits, 'simulations', v_simulations);
end;
$function$;


ALTER FUNCTION "public"."create_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) IS 'Backoffice: Categorias — cadastra uma categoria da Superbid (código) ligada ao nosso produto e corrige as ofertas pendentes daquele código. Só admin.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_domain"("p_domain" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;

  begin
    insert into public.allowed_email_domains (domain, is_active, created_by, updated_by)
    values (p_domain, true, lower(auth.email()), lower(auth.email()));
  exception when unique_violation then
    raise exception 'domain_in_use';
  end;
end;
$$;


ALTER FUNCTION "public"."create_backoffice_domain"("p_domain" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_domain"("p_domain" "text") IS 'Backoffice: Domínios — cadastra um domínio de e-mail aceito no pedido de acesso. Só admin.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_id integer := p_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_id is not null and v_id not between 1 and 999 then
    raise exception 'invalid_code';
  end if;
  -- Logo só do nosso bucket: endereço do projeto no Supabase ou domínio próprio da API
  if v_logo is not null and v_logo !~ '^https://([a-z0-9-]+\.supabase\.co|[a-z0-9.-]+\.(sbxos\.com|superbid\.net))/storage/v1/object/public/logos/[a-z0-9_]+_400_400\.png$' then
    raise exception 'invalid_logo';
  end if;

  -- Sem COMPE: próximo número interno, a partir de 9001 (um cadastro por vez)
  if v_id is null then
    lock table public.financial_institutions in share row exclusive mode;
    select greatest(coalesce(max(id), 0), 9000) + 1 into v_id from public.financial_institutions;
  end if;

  begin
    insert into public.financial_institutions (id, name, logo_url, is_active, created_by, updated_by)
    values (v_id, v_name, v_logo, true, lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'code_in_use';
  end;
  return v_id;
end;
$function$;


ALTER FUNCTION "public"."create_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) IS 'Backoffice: Bancos — cadastra um banco (COMPE ou 9001+ sem COMPE), com logo só do bucket logos (supabase.co, sbxos.com ou superbid.net). Só admin.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_financial_institution_partner"(p_partner_id bigint, p_description text, p_partner_name text, p_financial_institution_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_id uuid;
  v_description text := btrim(coalesce(p_description, ''));
  v_partner_name text := nullif(btrim(coalesce(p_partner_name, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_description) not between 1 and 200 then
    raise exception 'invalid_description';
  end if;
  if length(v_partner_name) > 200 then
    raise exception 'invalid_partner_name';
  end if;
  if p_financial_institution_id is null then
    raise exception 'invalid_institution';
  end if;

  begin
    insert into public.financial_institution_partners
      (partner_id, financial_institution_id, description, partner_name, created_by, updated_by)
    values (p_partner_id, p_financial_institution_id, v_description, v_partner_name, lower(auth.email()), lower(auth.email()))
    returning id into v_id;
  exception
    when unique_violation then raise exception 'description_in_use';
    when foreign_key_violation or not_null_violation then raise exception 'not_found';
  end;
  return public.apply_financial_institution_partner(v_id, null);
end;
$function$;


ALTER FUNCTION "public"."create_backoffice_financial_institution_partner"(p_partner_id bigint, p_description text, p_partner_name text, p_financial_institution_id integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_financial_institution_partner"(p_partner_id bigint, p_description text, p_partner_name text, p_financial_institution_id integer) IS 'Backoffice: Bancos — cadastra o de-para código do parceiro → nosso banco. Só admin.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_product_type"(p_name text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_id integer;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'invalid_name';
  end if;

  -- Um cadastro por vez
  lock table public.product_types in share row exclusive mode;
  select coalesce(max(id), 0) + 1 into v_id from public.product_types;

  begin
    insert into public.product_types (id, name, created_by, updated_by)
    values (v_id, v_name, lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'name_in_use';
  end;
  return v_id;
end;
$function$;


ALTER FUNCTION "public"."create_backoffice_product_type"(p_name text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_product_type"(p_name text) IS 'Backoffice: Produtos — cadastra um produto. Só admin.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_profession_type"(p_name text, p_synonyms text[], p_is_featured boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_id integer;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_synonyms text[];
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 2 and 200 then
    raise exception 'invalid_name';
  end if;
  -- Sinônimos: sem espaço sobrando, sem vazio e sem repetido, na ordem em que vieram
  select coalesce(array_agg(t.s order by t.n), '{}') into v_synonyms
    from (select btrim(x.s) as s, min(x.n) as n
            from unnest(coalesce(p_synonyms, '{}')) with ordinality as x(s, n)
           where btrim(coalesce(x.s, '')) <> '' group by 1) t;
  if cardinality(v_synonyms) > 200 or exists (select 1 from unnest(v_synonyms) s where length(s) > 200) then
    raise exception 'invalid_synonyms';
  end if;

  -- Um cadastro por vez; o nome não se repete, nem mudando acento ou maiúscula
  lock table public.profession_types in share row exclusive mode;
  if exists (select 1 from public.profession_types p
              where public.normalize_partner_description(p.name) = public.normalize_partner_description(v_name)) then
    raise exception 'name_in_use';
  end if;

  insert into public.profession_types (name, synonyms, is_manual, is_featured, created_by, updated_by)
  values (v_name, v_synonyms, true, coalesce(p_is_featured, false), lower(auth.email()), lower(auth.email()))
  returning id into v_id;
  return v_id;
end;
$function$;


ALTER FUNCTION "public"."create_backoffice_profession_type"(p_name text, p_synonyms text[], p_is_featured boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_profession_type"(p_name text, p_synonyms text[], p_is_featured boolean) IS 'Backoffice: Profissões — cadastra uma profissão à mão (sem código da CBO), com sinônimos. Só admin.';


CREATE OR REPLACE FUNCTION "public"."create_backoffice_result_partner_type"(p_partner_id integer, p_description text, p_status_id integer, p_alert_enabled boolean DEFAULT false, p_alert_group text DEFAULT NULL::text, p_alert_action text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_id varchar;
  v_prefix text;
  v_description text := btrim(coalesce(p_description, ''));
  v_alert_group text := nullif(btrim(coalesce(p_alert_group, '')), '');
  v_alert_action text := nullif(btrim(coalesce(p_alert_action, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_description) not between 1 and 500 then
    raise exception 'invalid_description';
  end if;
  if p_status_id is null or not exists (select 1 from public.status_types where id = p_status_id) then
    raise exception 'invalid_status';
  end if;
  if p_partner_id is null or not exists (select 1 from public.partners where id = p_partner_id) then
    raise exception 'invalid_partner';
  end if;
  if v_alert_group not in ('INTEGRATION', 'OPERATION', 'SECURITY') or (v_alert_group is null and p_alert_enabled) then
    raise exception 'invalid_alert_group';
  end if;
  if length(v_alert_action) > 500 then
    raise exception 'invalid_alert_action';
  end if;

  -- Mesma trava das Edge Functions (_shared/partner-results.ts): um id novo por vez em cada parceiro
  perform pg_advisory_xact_lock(1000, p_partner_id);
  v_prefix := lpad(p_partner_id::text, 2, '0') || lpad(p_status_id::text, 2, '0');
  select v_prefix || lpad((coalesce(max(right(id, 4)::integer), 0) + 1)::text, 4, '0') into v_id
    from public.result_partner_types where left(id, 4) = v_prefix;

  begin
    insert into public.result_partner_types
      (id, partner_id, status_id, description, is_confirmed, alert_enabled, alert_group, alert_action, created_by, updated_by)
    values (v_id, p_partner_id, p_status_id, v_description, true, coalesce(p_alert_enabled, false), v_alert_group,
            v_alert_action, lower(auth.email()), lower(auth.email()));
  exception
    when unique_violation then raise exception 'description_in_use';
  end;
  return public.apply_result_partner_type(v_id, null);
end;
$function$;


ALTER FUNCTION "public"."create_backoffice_result_partner_type"(p_partner_id integer, p_description text, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_result_partner_type"(p_partner_id integer, p_description text, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) IS 'Backoffice: Resultados — cadastra o de-para resposta do parceiro → nosso status. Só admin.';


CREATE OR REPLACE FUNCTION "public"."current_backoffice_actor"() RETURNS TABLE("role" "text", "allowed_partners" "jsonb", "allowed_products" "jsonb")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_email text := auth.jwt() ->> 'email';
begin
  if v_email is null
     or not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
    return;
  end if;
  return query
  select b.role::text, b.allowed_partners, b.allowed_products
    from public.backoffice_users b
   where lower(b.email) = lower(v_email)
     and b.is_active = true;
end;
$$;


ALTER FUNCTION "public"."current_backoffice_actor"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."current_backoffice_actor"() IS 'Segurança: perfil, parceiros e produtos de quem chama (sessão do backoffice e cadastro ativo em backoffice_users). Vazio = sem acesso. Base das RPCs do backoffice.';


CREATE OR REPLACE FUNCTION "public"."current_screening_actor"() RETURNS TABLE("email" "text", "name" "text", "role" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_email text := auth.jwt() ->> 'email';
begin
  if v_email is null
     or not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
    return;
  end if;
  return query
  select lower(u.email), u.name, u.role
    from public.screening_users u
   where lower(u.email) = lower(v_email)
     and u.is_active = true
     and public.has_active_backoffice_user(u.email);
end;
$$;


ALTER FUNCTION "public"."current_screening_actor"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."current_screening_actor"() IS 'Screening: e-mail, nome e perfil de quem chama (sessão Google + ativo em screening_users + ativo em backoffice_users). Vazio = sem acesso.';



CREATE OR REPLACE FUNCTION "public"."delete_backoffice_alert"("p_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;

  lock table public.notification_alert_recipients in share row exclusive mode;
  if not exists (
    select 1 from public.notification_alert_recipients where is_active and id <> p_id
  ) then
    raise exception 'last_active_recipient';
  end if;

  delete from public.notification_alert_recipients where id = p_id;
end;
$$;


ALTER FUNCTION "public"."delete_backoffice_alert"("p_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."delete_backoffice_alert"("p_id" "uuid") IS 'Backoffice: Alertas — exclui um destinatário dos alertas do sistema (o último ativo não sai). Só admin.';


create or replace function public.delete_simulation_events()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  -- A mesma função atende aos dois gatilhos: old.id é a visita ou a simulação que acabou de ser apagada
  if tg_table_name = 'visits' then
    delete from public.simulation_events where visit_id = old.id;
  else
    delete from public.simulation_events where simulation_id = old.id;
  end if;
  return null;
end;
$$;


ALTER FUNCTION public.delete_simulation_events() OWNER TO "postgres";


COMMENT ON FUNCTION public.delete_simulation_events() IS 'Sistema: gatilho — ao apagar uma simulação ou uma visita, apaga os eventos dela em simulation_events. Sem execute para ninguém: só os gatilhos trg_delete_events_simulations e trg_delete_events_visits.';


CREATE OR REPLACE FUNCTION "public"."disable_screening_missing_keyword"("p_run_id" "uuid", "p_search_id" "uuid", "p_offer_ids" bigint[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_run public.screening_runs%rowtype;
  v_offer record;
  v_count integer := 0;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  for v_offer in
    select id from public.screening_offers
     where search_id = p_search_id and status = 'enabled' and closed_at is null
       and not (offer_id = any (coalesce(p_offer_ids, '{}')))
     for update
  loop
    update public.screening_offers set status = 'disabled' where id = v_offer.id;
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_offer.id, 'DISABLE', 'enabled', 'disabled', 'system',
            jsonb_build_object('run_id', p_run_id, 'reason', 'financing_keyword_removed'));
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('ok', true, 'disabled', v_count);
end;
$$;


ALTER FUNCTION "public"."disable_screening_missing_keyword"("p_run_id" "uuid", "p_search_id" "uuid", "p_offer_ids" bigint[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."disable_screening_missing_keyword"("p_run_id" "uuid", "p_search_id" "uuid", "p_offer_ids" bigint[]) IS 'Screening: Habilitado aberto que saiu da listagem da palavra de financiamento vira Desligado.';



CREATE OR REPLACE FUNCTION "public"."document_fingerprint"("p" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'pg_catalog'
    AS $$
  select case when coalesce(regexp_replace(p, '\D', '', 'g'), '') = '' then null
              else md5(regexp_replace(p, '\D', '', 'g')) end
$$;


ALTER FUNCTION "public"."document_fingerprint"("p" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."document_fingerprint"("p" "text") IS 'Segurança: md5 só dos dígitos do documento (CPF/CNPJ), para agrupar sem mostrar o número.';


CREATE OR REPLACE FUNCTION "public"."document_sha256"("p" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'extensions', 'pg_catalog'
    AS $$
  select case when coalesce(regexp_replace(p, '\D', '', 'g'), '') = '' then null
              else encode(sha256(convert_to(regexp_replace(p, '\D', '', 'g'), 'UTF8')), 'hex') end
$$;


ALTER FUNCTION "public"."document_sha256"("p" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."document_sha256"("p" "text") IS 'Segurança: sha256 só dos dígitos do documento (CPF/CNPJ), para comparar sem mostrar o número.';


CREATE OR REPLACE FUNCTION "public"."finish_screening_run"("p_run_id" "uuid", "p_status" "text", "p_counts" "jsonb" DEFAULT '{}'::"jsonb", "p_error_message" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  if p_status is null or p_status not in ('success', 'failed') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;
  if p_counts is not null and jsonb_typeof(p_counts) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_counts');
  end if;
  update public.screening_runs
     set status = p_status, finished_at = now(), counts = coalesce(p_counts, '{}'::jsonb),
         error_message = left(p_error_message, 1000)
   where id = p_run_id and status = 'running';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;


ALTER FUNCTION "public"."finish_screening_run"("p_run_id" "uuid", "p_status" "text", "p_counts" "jsonb", "p_error_message" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."finish_screening_run"("p_run_id" "uuid", "p_status" "text", "p_counts" "jsonb", "p_error_message" "text") IS 'Screening: fecha a execução (success/failed) com as contagens e o erro.';



create or replace function public.finish_simulation_event(p_id uuid, p_status text, p_reason text, p_error_message text, p_simulation_id uuid, p_simulation_update_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if p_status is null or p_status = 'pending' then
    return false;
  end if;

  update public.simulation_events e
     set status = p_status,
         -- Sem motivo novo, fica o que o aviso já tinha: aplicado com simulation_not_found é o que chegou antes da simulação
         reason = coalesce(left(nullif(p_reason, ''), 60), e.reason),
         error_message = left(nullif(p_error_message, ''), 1000),
         simulation_id = coalesce(p_simulation_id, e.simulation_id),
         simulation_update_id = coalesce(p_simulation_update_id, e.simulation_update_id),
         visit_id = coalesce(e.visit_id, (select s.visit_id from public.simulations s
                                           where s.id = coalesce(p_simulation_id, e.simulation_id))),
         visit_update_id = coalesce(e.visit_update_id, (select o.visit_update_id
                                                          from public.simulation_events o
                                                         where o.simulation_id = coalesce(p_simulation_id, e.simulation_id)
                                                           and o.visit_update_id is not null
                                                         order by o.created_at desc limit 1)),
         product_id = coalesce(e.product_id, (select s.product_id from public.simulations s
                                               where s.id = coalesce(p_simulation_id, e.simulation_id))),
         processed_at = now()
   where e.id = p_id
     and e.status = 'pending';
  return found;
end;
$$;


ALTER FUNCTION public.finish_simulation_event(uuid, text, text, text, uuid, uuid) OWNER TO "postgres";


COMMENT ON FUNCTION public.finish_simulation_event(uuid, text, text, text, uuid, uuid) IS 'Jornada: fecha um aviso pendente de simulation_events com o resultado (aplicado, falhou ou ignorado) e completa a visita, a simulação e o produto. Sem motivo novo, mantém o que o aviso tinha. Devolve false se ele já estava fechado. Só db_edge_worker (financial-gateway e financial-gateway-webhook).';


create or replace function public.is_backoffice_admin(p_email text)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1 from public.backoffice_users
     where lower(email) = lower(btrim(coalesce(p_email, '')))
       and is_active = true
       and role = 'admin'
  );
$function$;


ALTER FUNCTION "public"."is_backoffice_admin"("p_email" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."is_backoffice_admin"("p_email" "text") IS 'Segurança: o e-mail é de um admin ativo do backoffice. Base das RPCs de usuários e pedidos de acesso. Só true/false; só db_edge_worker.';



create or replace function public.get_backoffice_access_state(p_email text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'domain_allowed', exists (
      select 1 from public.allowed_email_domains d
       where d.is_active and lower(btrim(d.domain)) = split_part(lower(btrim(p_email)), '@', 2)
    ),
    'registered', exists (select 1 from public.backoffice_users where lower(email) = lower(btrim(p_email))),
    'request', (
      select jsonb_build_object('id', r.id, 'status', r.status, 'partners', r.partners, 'products', r.products, 'reason', r.reason,
               'rejected_reason', r.rejected_reason, 'requested_at', r.requested_at, 'decided_at', r.decided_at)
        from public.backoffice_access_requests r
       where lower(r.email) = lower(btrim(p_email))
       order by r.requested_at desc
       limit 1
    )
  );
$function$;


ALTER FUNCTION "public"."get_backoffice_access_state"("p_email" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_access_state"("p_email" "text") IS 'Backoffice: Pedido de acesso — se o domínio do e-mail está ativo em Domínios, se a pessoa já tem cadastro no backoffice e o último pedido dela: { domain_allowed, registered, request }. Só db_edge_worker.';



create or replace function public.create_backoffice_access_request(p_email text, p_name text, p_products jsonb, p_reason text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_state jsonb;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;
  if p_products is null or jsonb_typeof(p_products) <> 'array' or jsonb_array_length(p_products) = 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_scope');
  end if;
  if length(v_reason) not between 1 and 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_reason');
  end if;
  v_state := public.get_backoffice_access_state(v_email);
  if (v_state->>'registered')::boolean then
    return jsonb_build_object('ok', false, 'error', 'already_registered');
  end if;

  begin
    insert into public.backoffice_access_requests (email, name, partners, products, reason)
    values (v_email, nullif(left(btrim(coalesce(p_name, '')), 200), ''), '[]'::jsonb, p_products, v_reason);
  exception
    -- Um pedido pendente por e-mail (índice backoffice_access_requests_pending_key)
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'request_pending');
  end;

  return jsonb_build_object(
    'ok', true,
    'request', public.get_backoffice_access_state(v_email)->'request',
    'admin_emails', (select coalesce(jsonb_agg(u.email order by u.email), '[]'::jsonb)
                       from public.backoffice_users u where u.role = 'admin' and u.is_active)
  );
end;
$function$;


ALTER FUNCTION "public"."create_backoffice_access_request"("p_email" "text", "p_name" "text", "p_products" "jsonb", "p_reason" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_backoffice_access_request"("p_email" "text", "p_name" "text", "p_products" "jsonb", "p_reason" "text") IS 'Backoffice: Pedido de acesso — grava o pedido pendente de quem ainda não tem cadastro e devolve { ok, request, admin_emails } para o aviso aos admins. Erros: invalid_email, invalid_scope, invalid_reason, already_registered, request_pending. Só db_edge_worker.';



create or replace function public.get_backoffice_access_requests(p_actor text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.is_backoffice_admin(p_actor) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'requests', coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'email', r.email, 'name', r.name, 'partners', r.partners, 'products', r.products,
             'reason', r.reason, 'requested_at', r.requested_at) order by r.requested_at)
      from public.backoffice_access_requests r where r.status = 'pending'), '[]'::jsonb));
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_access_requests"("p_actor" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_access_requests"("p_actor" "text") IS 'Backoffice: Usuários — pedidos de acesso pendentes, do mais antigo para o mais novo. Confere se p_actor é admin ativo. Só db_edge_worker.';



create or replace function public.reject_backoffice_access_request(p_actor text, p_id uuid, p_reason text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_request public.backoffice_access_requests;
begin
  if not public.is_backoffice_admin(p_actor) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if length(v_reason) not between 1 and 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_reason');
  end if;
  update public.backoffice_access_requests
     set status = 'rejected', rejected_reason = v_reason, decided_at = now(), decided_by = lower(btrim(p_actor))
   where id = p_id and status = 'pending'
  returning * into v_request;
  if v_request.id is null then
    return jsonb_build_object('ok', false, 'error', 'request_not_found');
  end if;
  return jsonb_build_object('ok', true, 'request', jsonb_build_object('email', v_request.email, 'name', v_request.name));
end;
$function$;


ALTER FUNCTION "public"."reject_backoffice_access_request"("p_actor" "text", "p_id" "uuid", "p_reason" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."reject_backoffice_access_request"("p_actor" "text", "p_id" "uuid", "p_reason" "text") IS 'Backoffice: Usuários — recusa um pedido de acesso pendente, com motivo. Confere se p_actor é admin ativo. Erros: forbidden, invalid_reason, request_not_found. Só db_edge_worker.';



create or replace function public.save_backoffice_user(p_actor text, p_payload jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_email text;
  v_name text;
  v_login text;
  v_before public.backoffice_users;
  v_user public.backoffice_users;
  v_request public.backoffice_access_requests;
begin
  if not public.is_backoffice_admin(v_actor) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  -- Perfil: obrigatório no cadastro; na alteração, só quando vier
  if (p_payload ? 'role' or not p_payload ? 'id') and coalesce(p_payload->>'role', '') not in ('viewer', 'manager', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'invalid_role');
  end if;
  v_login := nullif(btrim(coalesce(p_payload->>'sbx_login', '')), '');
  if v_login is not null and v_login !~ '^\S{2,100}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_sbx_login');
  end if;
  if (p_payload ? 'allowed_partners' and jsonb_typeof(p_payload->'allowed_partners') <> 'array')
     or (p_payload ? 'allowed_products' and jsonb_typeof(p_payload->'allowed_products') <> 'array') then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;

  begin
    if p_payload ? 'id' then
      select * into v_before from public.backoffice_users where id = (p_payload->>'id')::uuid for update;
      if v_before.id is null then
        return jsonb_build_object('ok', false, 'error', 'user_not_found');
      end if;
      -- Só muda o que vier no payload; e-mail e nome não mudam depois do cadastro
      update public.backoffice_users set
        role = case when p_payload ? 'role' then (p_payload->>'role')::public.backofficerole else role end,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        sbx_login = case when p_payload ? 'sbx_login' then v_login else sbx_login end,
        allowed_partners = coalesce(p_payload->'allowed_partners', allowed_partners),
        allowed_products = coalesce(p_payload->'allowed_products', allowed_products),
        updated_by = v_actor
      where id = v_before.id
      returning * into v_user;
      return jsonb_build_object('ok', true, 'before', to_jsonb(v_before), 'user', to_jsonb(v_user));
    end if;

    v_email := lower(btrim(coalesce(p_payload->>'email', '')));
    v_name := btrim(coalesce(p_payload->>'name', ''));
    -- Liberar um pedido: o e-mail é o do pedido, nunca o do payload
    if p_payload ? 'request_id' then
      select * into v_request from public.backoffice_access_requests
       where id = (p_payload->>'request_id')::uuid and status = 'pending' for update;
      if v_request.id is null then
        return jsonb_build_object('ok', false, 'error', 'request_not_found');
      end if;
      v_email := lower(v_request.email);
      v_name := coalesce(nullif(v_name, ''), v_request.name, '');
    end if;
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
      return jsonb_build_object('ok', false, 'error', 'invalid_email');
    end if;

    insert into public.backoffice_users (name, email, sbx_login, role, is_active, allowed_partners, allowed_products, created_by, updated_by)
    values (nullif(left(v_name, 200), ''), v_email, v_login, (p_payload->>'role')::public.backofficerole, true,
            coalesce(p_payload->'allowed_partners', '["*"]'::jsonb), coalesce(p_payload->'allowed_products', '["*"]'::jsonb), v_actor, v_actor)
    returning * into v_user;
  exception
    when unique_violation then
      if sqlerrm like '%sbx_login%' then
        return jsonb_build_object('ok', false, 'error', 'sbx_login_in_use');
      end if;
      return jsonb_build_object('ok', false, 'error', 'email_in_use');
    when invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;

  -- Pedido pendente da mesma pessoa fica como liberado, também no cadastro direto
  update public.backoffice_access_requests
     set status = 'approved', decided_at = now(), decided_by = v_actor
   where lower(email) = v_email and status = 'pending';
  return jsonb_build_object('ok', true, 'before', null, 'user', to_jsonb(v_user));
end;
$function$;


ALTER FUNCTION "public"."save_backoffice_user"("p_actor" "text", "p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_backoffice_user"("p_actor" "text", "p_payload" "jsonb") IS 'Backoffice: Usuários — cadastra (sem id), libera um pedido (request_id) ou altera (id; só muda as chaves que vierem) um usuário. Payload: { id?, request_id?, email?, name?, role?, is_active?, sbx_login?, allowed_partners?, allowed_products? }. Confere se p_actor é admin ativo; devolve { ok, before, user }. Erros: forbidden, invalid_payload, invalid_role, invalid_email, invalid_sbx_login, email_in_use, sbx_login_in_use, user_not_found, request_not_found. Só db_edge_worker.';



CREATE OR REPLACE FUNCTION "public"."get_backoffice_access_summary"("p_detail_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor  record;
  v_det    record;
  v_record jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role <> 'admin' then
    return jsonb_build_object('error', 'forbidden');
  end if;

  select * into v_det from login_history_details where id = p_detail_id;
  if not found then
    return null;
  end if;

  if v_det.record_type = 'simulation' then
    select jsonb_build_object(
      'created_at', s.created_at,
      'name', s.name,
      'document', public.mask_document(s.document),
      'phone', public.mask_phone(s.phone),
      'email', public.mask_email(s.email),
      'product', pt.name, 'partner', p.name, 'status', st.name,
      'financed_amount', s.financed_amount, 'installments', s.installments, 'installment_value', s.installment_value,
      'offer', (select (to_jsonb(so) - 'raw_payload') || jsonb_build_object('category_types', jsonb_build_object('name', ct.name))
                from simulation_offers so left join category_types ct on ct.id = so.category_id
                where so.simulation_id = s.id limit 1)
    ) into v_record
    from simulations s
    left join product_types pt on pt.id = s.product_id
    left join partners p on p.id = s.partner_id
    left join status_types st on st.id = s.status_id
    where s.id = v_det.record_id;
  else
    select jsonb_build_object(
      'created_at', vu.created_at,
      'action', vu.action,
      'name', ve.name,
      'document', public.mask_document(ve.document),
      'phone', public.mask_phone(ve.phone),
      'email', public.mask_email(ve.email),
      'product', pt.name, 'partner', p.name,
      'offer', (select (to_jsonb(vo) - 'raw_payload') || jsonb_build_object('category_types', jsonb_build_object('name', ct.name))
                from visit_offers vo left join category_types ct on ct.id = vo.category_id
                where vo.visit_id = vu.visit_id
                order by (vo.visit_update_id = vu.id) desc nulls last, vo.created_at desc limit 1)
    ) into v_record
    from visit_updates vu
    left join visit_entities ve on ve.visit_id = vu.visit_id
    left join product_types pt on pt.id = vu.product_id
    left join partners p on p.id = vu.partner_id
    where vu.id = v_det.record_id
    limit 1;
  end if;

  return jsonb_build_object(
    'detail_id', v_det.id,
    'record_type', v_det.record_type,
    'record_id', v_det.record_id,
    'actor_email', v_det.actor_email,
    'accessed_at', v_det.created_at,
    'ip_address', v_det.ip_address,
    'user_agent', v_det.user_agent,
    'record', v_record
  );
end;
$$;


ALTER FUNCTION "public"."get_backoffice_access_summary"("p_detail_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_access_summary"("p_detail_id" "uuid") IS 'Backoffice: Auditoria — detalhe de um acesso (login_history_details) para o painel da tela. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_alerts"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
    v_actor RECORD;
BEGIN
    SELECT * INTO v_actor FROM public.current_backoffice_actor();
    IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
        RETURN '[]'::jsonb;
    END IF;

    RETURN COALESCE((SELECT jsonb_agg(row_to_json(a)) FROM (SELECT * FROM notification_alert_recipients ORDER BY created_at DESC) a), '[]'::jsonb);
END;
$$;


ALTER FUNCTION "public"."get_backoffice_alerts"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_alerts"() IS 'Backoffice: Alertas — lista os destinatários dos alertas do sistema. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_audit"("p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_status" "text" DEFAULT 'all'::"text", "p_event" "text" DEFAULT 'all'::"text", "p_search" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_result JSONB;
  v_actor RECORD;
BEGIN
  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);

  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN '[]'::jsonb;
  END IF;

  WITH paginated_audit AS (
    SELECT
      lh.id, lh.email, lh.event, lh.success, lh.failure_reason, lh.ip_address, lh.country, lh.state, lh.city,
      lh.user_agent, lh.device_type, lh.operating_system, lh.origin_details, lh.created_at, lh.origin_page, lh.origin_function
    FROM login_history lh
    WHERE
      (p_date_from IS NULL OR lh.created_at >= p_date_from)
      AND (p_date_to IS NULL OR lh.created_at <= p_date_to)
      AND (p_status = 'all' OR (p_status = 'success' AND lh.success = true) OR (p_status = 'fail' AND lh.success = false))
      AND (p_event = 'all' OR lh.event = p_event)
      AND (p_search IS NULL OR p_search = '' OR lh.email ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' OR lh.ip_address ILIKE '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
           OR (length(regexp_replace(p_search, '\D', '', 'g')) IN (11, 14) AND EXISTS (
                 SELECT 1 FROM login_history_details lhd
                 WHERE lhd.login_history_id = lh.id
                   AND lhd.subject_document_hash = public.document_sha256(p_search))))
    ORDER BY lh.created_at DESC
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', pa.id, 'email', pa.email, 'event', pa.event, 'success', pa.success, 'failure_reason', pa.failure_reason,
      'ip_address', pa.ip_address, 'country', pa.country, 'state', pa.state, 'city', pa.city,
      'user_agent', pa.user_agent, 'device_type', pa.device_type, 'operating_system', pa.operating_system,
      'origin_details', pa.origin_details, 'created_at', pa.created_at, 'origin_page', pa.origin_page, 'origin_function', pa.origin_function,
      'details', (SELECT jsonb_agg(jsonb_build_object('id', lhd.id, 'record_type', lhd.record_type, 'record_id', lhd.record_id,
                                                      'created_at', lhd.created_at, 'ip_address', lhd.ip_address) ORDER BY lhd.created_at)
                  FROM login_history_details lhd WHERE lhd.login_history_id = pa.id)
    )
  ) INTO v_result FROM paginated_audit pa;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;


ALTER FUNCTION "public"."get_backoffice_audit"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_audit"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") IS 'Backoffice: Auditoria — histórico de acessos paginado, com filtros de data, evento e busca. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_category_types"()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('categories', '[]'::jsonb, 'pending', '[]'::jsonb, 'products', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'product_id', c.product_id,
        'created_at', c.created_at, 'updated_at', c.updated_at,
        'created_by', c.created_by, 'updated_by', c.updated_by
      ) order by c.name)
        from public.category_types c), '[]'::jsonb),
    -- Pendentes: códigos que chegaram em ofertas e não estão cadastrados, com o nome e a data da primeira
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'created_at', p.created_at) order by p.created_at desc)
        from (
          select o.id, coalesce((array_agg(o.name order by o.created_at desc) filter (where o.name <> ''))[1], '') as name,
                 min(o.created_at) as created_at
            from (
              select offer_details ->> 'category_id' as id, left(btrim(coalesce(offer_details ->> 'category', '')), 100) as name, created_at
                from public.visit_offers where category_id is null
              union all
              select offer_details ->> 'category_id', left(btrim(coalesce(offer_details ->> 'category', '')), 100), created_at
                from public.simulation_offers where category_id is null
            ) o
           where o.id ~ '^[1-9][0-9]{0,8}$'
             and not exists (select 1 from public.category_types c where c.id::text = o.id)
           group by o.id
        ) p), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.product_types p), '[]'::jsonb)
  );
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_category_types"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_category_types"() IS 'Backoffice: Categorias — categorias cadastradas, códigos pendentes (sem cadastro) e produtos. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_consult_details"("p_visit_update_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_result JSONB;
  v_actor RECORD;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
   SELECT * INTO v_actor FROM public.current_backoffice_actor();
   IF v_actor.role IS NULL THEN
       RETURN jsonb_build_object('error', 'forbidden');
   END IF;

   -- [FIX]: mesmo escopo de allowed_partners/allowed_products das listas.
   v_allowed_partners := v_actor.allowed_partners;
   v_allowed_products := v_actor.allowed_products;
   IF v_actor.role IN ('admin', 'manager') THEN
     v_allowed_partners := '["*"]'::jsonb;
     v_allowed_products := '["*"]'::jsonb;
   END IF;

   SELECT jsonb_build_object(
     'id', vu.id, 'action', vu.action, 'created_at', vu.created_at, 'partner_id', vu.partner_id,
     'product_id', vu.product_id, 'raw_payload', vu.raw_payload,
     'partners', CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('name', p.name, 'logo_url', p.logo_url) ELSE NULL END,
     'product_types', CASE WHEN pt.id IS NOT NULL THEN jsonb_build_object('name', pt.name) ELSE NULL END,
     'visits', jsonb_build_array(jsonb_build_object(
         'id', v.id, 'utm_source', v.utm_source, 'utm_campaign', v.utm_campaign, 'country', v.country,
         'state', v.state, 'city', v.city, 'ip_address', v.ip_address, 'operating_system', v.operating_system,
         'device_type', v.device_type, 'origin_url', v.origin_url, 'target_url', v.target_url, 'raw_payload', v.raw_payload,
         'visit_entities', (
            SELECT jsonb_agg(jsonb_build_object('id', ve.id, 'name', ve.name, 'document', ve.document, 'phone', ve.phone, 'email', ve.email, 'birth_date', ve.birth_date, 'gender', ve.gender, 'entity_type', ve.entity_type, 'entity_details', ve.entity_details))
            FROM visit_entities ve WHERE ve.visit_id = v.id
         ),
         'visit_offers', (
            SELECT jsonb_agg(jsonb_build_object('id', vo.id, 'visit_id', vo.visit_id, 'visit_update_id', vo.visit_update_id, 'manager_name', vo.manager_name, 'seller_id', vo.seller_id, 'legal_name', vo.legal_name, 'trade_name', vo.trade_name, 'event_id', vo.event_id, 'event_description', vo.event_description, 'event_start_date', vo.event_start_date, 'event_end_date', vo.event_end_date, 'offer_id', vo.offer_id, 'offer_description', vo.offer_description, 'offer_value', vo.offer_value, 'category_id', vo.category_id, 'created_at', vo.created_at, 'subcategory', vo.subcategory, 'category_types', CASE WHEN ct.id IS NOT NULL THEN jsonb_build_object('name', ct.name) ELSE NULL END))
            FROM visit_offers vo LEFT JOIN category_types ct ON vo.category_id = ct.id WHERE vo.visit_id = v.id
         ),
         'visit_consents', (
            SELECT jsonb_agg(jsonb_build_object('id', vc.id, 'consent_id', vc.consent_id, 'accepted', vc.accepted, 'accepted_at', vc.accepted_at, 'created_at', vc.created_at, 'ip_address', vc.ip_address, 'country', vc.country, 'state', vc.state, 'city', vc.city, 'operating_system', vc.operating_system, 'device_type', vc.device_type, 'origin_details', vc.origin_details, 'page_snapshot', vc.page_snapshot, 'visit_update_id', vc.visit_update_id))
            FROM visit_consents vc WHERE vc.visit_id = v.id
         )
     ))
   ) INTO v_result
   FROM visit_updates vu
   JOIN visits v ON vu.visit_id = v.id
   LEFT JOIN partners p ON vu.partner_id = p.id
   LEFT JOIN product_types pt ON vu.product_id = pt.id
   WHERE vu.id = p_visit_update_id
     -- [FIX]: registro tem que estar dentro do escopo do usuário logado.
     AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? vu.partner_id::TEXT)
     AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? vu.product_id::TEXT);

   -- [LGPD]: registra quem abriu o detalhe (dados pessoais completos).
   IF v_result IS NOT NULL THEN
     PERFORM public.log_pii_view('consult', p_visit_update_id);
   END IF;

   RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."get_backoffice_consult_details"("p_visit_update_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_consult_details"("p_visit_update_id" "uuid") IS 'Backoffice: Consultas — detalhe de uma consulta (visita e oferta), no escopo de parceiros e produtos do usuário.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_consults"("p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_partner_ids" integer[] DEFAULT NULL::integer[], "p_product_ids" integer[] DEFAULT NULL::integer[], "p_search" "text" DEFAULT NULL::"text", "p_status" "text"[] DEFAULT NULL::"text"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_result JSONB;
  v_actor RECORD;
  v_effective_partners TEXT[];
  v_effective_products TEXT[];
BEGIN
  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);

  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL THEN
      RETURN '[]'::jsonb;
  END IF;

  IF v_actor.role IN ('admin', 'manager') THEN
      v_effective_partners := ARRAY['*'];
      v_effective_products := ARRAY['*'];
  ELSE
      SELECT COALESCE(ARRAY_AGG(value::TEXT), '{}'::TEXT[]) INTO v_effective_partners
      FROM jsonb_array_elements_text(v_actor.allowed_partners);

      SELECT COALESCE(ARRAY_AGG(value::TEXT), '{}'::TEXT[]) INTO v_effective_products
      FROM jsonb_array_elements_text(v_actor.allowed_products);
  END IF;

  WITH paginated_results AS (
    SELECT
      v.id AS v_id, vu.id AS vu_id, vu.action, vu.created_at, vu.partner_id, vu.product_id, vu.raw_payload,
      v.utm_source, v.state,
      p.id AS p_id, p.name AS p_name, p.logo_url AS p_logo_url,
      pt.id AS pt_id, pt.name AS pt_name
    FROM visit_updates vu
    JOIN visits v ON vu.visit_id = v.id
    LEFT JOIN partners p ON vu.partner_id = p.id
    LEFT JOIN product_types pt ON vu.product_id = pt.id
    WHERE vu.action IN ('SIMULATE', 'CONSULT', 'REDIRECT')
      AND (p_search IS NULL OR btrim(p_search) = '' OR EXISTS (
          SELECT 1 FROM visit_entities ves
          WHERE ves.visit_id = v.id
            AND (ves.name ILIKE '%' || btrim(p_search) || '%'
                 OR (regexp_replace(p_search, '\D', '', 'g') <> ''
                     AND regexp_replace(coalesce(ves.document, ''), '\D', '', 'g') LIKE '%' || regexp_replace(p_search, '\D', '', 'g') || '%'))))
      AND (p_date_from IS NULL OR vu.created_at >= p_date_from)
      AND (p_date_to IS NULL OR vu.created_at <= p_date_to)
      AND (p_partner_ids IS NULL OR vu.partner_id = ANY(p_partner_ids))
      AND (p_product_ids IS NULL OR vu.product_id = ANY(p_product_ids))
      -- Situação da tela, pela ação gravada
      AND (p_status IS NULL OR CASE vu.action WHEN 'SIMULATE' THEN 'SIMULAÇÃO' WHEN 'CONSULT' THEN 'CONSULTA' WHEN 'REDIRECT' THEN 'PARCEIRO' END = ANY(p_status))
      AND (
        v_effective_partners IS NULL
        OR '{"*"}'::TEXT[] <@ v_effective_partners
        OR vu.partner_id::TEXT = ANY(v_effective_partners)
      )
      AND (
        v_effective_products IS NULL
        OR '{"*"}'::TEXT[] <@ v_effective_products
        OR vu.product_id::TEXT = ANY(v_effective_products)
      )
    ORDER BY vu.created_at DESC
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', pr.v_id, 'row_id', pr.vu_id, 'action', pr.action, 'created_at', pr.created_at,
      'partner_id', pr.partner_id, 'product_id', pr.product_id, 'raw_payload', pr.raw_payload,
      'utm_source', pr.utm_source, 'state', pr.state,
      'partners', CASE WHEN pr.p_id IS NOT NULL THEN jsonb_build_object('name', pr.p_name, 'logo_url', pr.p_logo_url) ELSE NULL END,
      'product_types', CASE WHEN pr.pt_id IS NOT NULL THEN jsonb_build_object('name', pr.pt_name) ELSE NULL END,
      'visit_entities', (SELECT jsonb_agg(jsonb_build_object('name', ve.name, 'document', public.mask_document(ve.document), 'phone', public.mask_phone(ve.phone), 'email', public.mask_email(ve.email))) FROM visit_entities ve WHERE ve.visit_id = pr.v_id),
      'visit_offers', (
         SELECT jsonb_agg(jsonb_build_object(
          'visit_update_id', vo.visit_update_id, 'offer_id', vo.offer_id, 'offer_description', vo.offer_description,
          'offer_value', vo.offer_value, 'event_id', vo.event_id, 'event_description', vo.event_description,
          'event_start_date', vo.event_start_date, 'event_end_date', vo.event_end_date, 'created_at', vo.created_at,
          'category_types', jsonb_build_object('name', ct.name)
         ))
         FROM visit_offers vo LEFT JOIN category_types ct ON vo.category_id = ct.id
         WHERE vo.visit_id = pr.v_id
      ),
      -- [FIX F8]: calcula "houve contato?" aqui dentro, já escopado pela mesma
      -- CTE (pr.v_id só existe se a visita já passou pelo filtro de
      -- allowed_partners/allowed_products acima). Elimina a necessidade do
      -- frontend fazer supabase.from("visit_updates") direto depois.
      'has_contact', EXISTS (
        SELECT 1 FROM visit_updates vuc
        WHERE vuc.visit_id = pr.v_id AND UPPER(vuc.action) LIKE '%CONTACT%'
      )
    )
  ) INTO v_result
  FROM paginated_results pr;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;


ALTER FUNCTION "public"."get_backoffice_consults"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_consults"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) IS 'Backoffice: Consultas — lista paginada das consultas (visitas com oferta), com filtros, no escopo de parceiros e produtos do usuário; dados pessoais mascarados.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_domains"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ 
DECLARE
    v_actor RECORD;
BEGIN 
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE(
    (SELECT jsonb_agg(row_to_json(d)) 
     FROM (SELECT id, domain, is_active, created_at, updated_at FROM allowed_email_domains ORDER BY created_at DESC) d), 
    '[]'::jsonb
  ); 
END; 
$$;


ALTER FUNCTION "public"."get_backoffice_domains"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_domains"() IS 'Backoffice: Domínios — lista os domínios de e-mail aceitos. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_filter_options"()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    return jsonb_build_object('partners', '[]'::jsonb, 'products', '[]'::jsonb, 'statuses', '[]'::jsonb);
  end if;

  -- Viewer só recebe os parceiros e produtos liberados para ele; sem nada liberado, lista vazia
  return jsonb_build_object(
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.partners p
       where p.is_active
         and (v_actor.role <> 'viewer' or coalesce(v_actor.allowed_partners ? '*' or v_actor.allowed_partners ? p.id::text, false))), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name)
        from public.product_types t
       where v_actor.role <> 'viewer' or coalesce(v_actor.allowed_products ? '*' or v_actor.allowed_products ? t.id::text, false)), '[]'::jsonb),
    -- Sem ordem definida: a tela mostra os status na ordem da tabela, como sempre mostrou
    'statuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name)) from public.status_types s), '[]'::jsonb)
  );
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_filter_options"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_filter_options"() IS 'Backoffice: Dashboard, Simulações e Consultas — opções dos filtros: parceiros ativos e produtos (id e nome), no escopo do usuário, e os status.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_financial_institutions"()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_waiting jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('institutions', '[]'::jsonb, 'mappings', '[]'::jsonb, 'partners', '[]'::jsonb);
  end if;

  -- Simulações sem banco por causa de cada código a associar (na simulação ou em alguma consulta dela)
  with pending as (
    select m.id, m.partner_id, public.normalize_partner_description(m.description) as code
      from public.financial_institution_partners m
     where m.financial_institution_id is null
  ), waiting as (
    select p.id, s.id as simulation_id
      from pending p
      join public.simulations s on s.partner_id = p.partner_id
     where s.financial_institution_id is null
       and public.normalize_partner_description(s.simulation_details ->> 'financial_institution_partner_code') = p.code
    union
    select p.id, s.id
      from pending p
      join public.simulations s on s.partner_id = p.partner_id
      join public.simulation_consults c on c.simulation_id = s.id
     where c.financial_institution_id is null
       and public.normalize_partner_description(c.simulation_details ->> 'financial_institution_partner_code') = p.code
  )
  select coalesce(jsonb_object_agg(t.id, t.total), '{}'::jsonb) into v_waiting
    from (select id, count(*) as total from waiting group by id) t;

  return jsonb_build_object(
    'institutions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url, 'is_active', coalesce(fi.is_active, false),
        'updated_at', fi.updated_at, 'updated_by', fi.updated_by
      ) order by fi.name, fi.id) from public.financial_institutions fi), '[]'::jsonb),
    'mappings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'partner_id', m.partner_id, 'financial_institution_id', m.financial_institution_id,
        'description', m.description, 'partner_name', m.partner_name, 'is_active', m.is_active,
        'created_at', m.created_at,
        'simulations_count', coalesce((v_waiting ->> m.id::text)::integer, 0)
      ) order by m.partner_id, m.description) from public.financial_institution_partners m), '[]'::jsonb),
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.partners p), '[]'::jsonb)
  );
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_financial_institutions"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_financial_institutions"() IS 'Backoffice: Bancos — bancos, de-paras por parceiro e códigos pendentes (com quantas simulações esperam). Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_ip_transactions"("p_ip_address" "text", "p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_actor RECORD;
  v_result JSONB;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
    RETURN NULL;
  END IF;

  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  p_offset := GREATEST(COALESCE(p_offset, 0), 0);

  WITH transactions AS (
    -- Endereço sem o que vem depois de "?" (pode ter identificadores da sessão).
    SELECT v.id, 'visit' AS source, v.created_at, v.action AS event, NULL::boolean AS success,
      split_part(v.target_url, '?', 1) AS page, NULL::text AS email,
      v.country, v.state, v.city, v.device_type, v.operating_system
    FROM visits v
    WHERE v.ip_address = p_ip_address
    UNION ALL
    SELECT lh.id, 'backoffice', lh.created_at, lh.event, lh.success,
      split_part(lh.origin_page, '?', 1), lh.email,
      lh.country, lh.state, lh.city, lh.device_type, lh.operating_system
    FROM login_history lh
    WHERE lh.ip_address = p_ip_address
  ), paged AS (
    SELECT * FROM transactions t
    ORDER BY t.created_at DESC, t.id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM transactions),
    'rows', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC, p.id) FROM paged p), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."get_backoffice_ip_transactions"("p_ip_address" "text", "p_limit" integer, "p_offset" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_ip_transactions"("p_ip_address" "text", "p_limit" integer, "p_offset" integer) IS 'Backoffice: Rate limit — transações (visitas e simulações) de um IP, paginadas. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_orchestrator_data"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ 
DECLARE 
  v_result JSONB; 
  v_actor RECORD;
BEGIN 
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT jsonb_build_object(
    'configs', (SELECT COALESCE(jsonb_agg(row_to_json(oc)), '[]'::jsonb) FROM (SELECT * FROM orchestrator_configs ORDER BY id ASC) oc),
    'products', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name)), '[]'::jsonb) FROM product_types pt),
    'categories', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', ct.id, 'name', ct.name)), '[]'::jsonb) FROM category_types ct),
    'partners', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'logo_url', p.logo_url)), '[]'::jsonb) FROM partners p)
  ) INTO v_result; 
  
  RETURN v_result; 
END; 
$$;


ALTER FUNCTION "public"."get_backoffice_orchestrator_data"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_orchestrator_data"() IS 'Backoffice: Rotas — configurações (orchestrator_configs) e as listas de apoio da tela. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_product_types"()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'created_at', p.created_at, 'updated_at', p.updated_at,
      'created_by', p.created_by, 'updated_by', p.updated_by
    ) order by p.id)
      from public.product_types p), '[]'::jsonb);
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_product_types"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_product_types"() IS 'Backoffice: Produtos — lista os produtos. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_profession_types"()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;

  -- cbo_version: a data do arquivo do Ministério na última importação
  return jsonb_build_object(
    'cbo_version', (select max(p.cbo_version) from public.profession_types p),
    'professions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'cbo_code', p.cbo_code, 'name', p.name, 'synonyms', p.synonyms, 'is_manual', p.is_manual,
        'is_featured', p.is_featured, 'is_active', p.is_active, 'cbo_version', p.cbo_version, 'created_at', p.created_at, 'updated_at', p.updated_at,
        'created_by', p.created_by, 'updated_by', p.updated_by
      ) order by p.is_featured desc, p.name)
        from public.profession_types p), '[]'::jsonb));
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_profession_types"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_profession_types"() IS 'Backoffice: Profissões — lista completa (ativas e inativas) e a versão da CBO em uso. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_rate_limit_blocks"("p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_search" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_actor RECORD;
  v_pattern TEXT;
  v_result JSONB;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
    RETURN NULL;
  END IF;

  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  p_offset := GREATEST(COALESCE(p_offset, 0), 0);
  -- % e _ digitados na busca valem como texto, não como curinga.
  v_pattern := '%' || replace(replace(replace(NULLIF(btrim(p_search), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  WITH blocks AS (
    -- bucket_key = "função:IP". Corta só no primeiro ":", porque IPv6 também tem ":".
    SELECT
      split_part(b.bucket_key, ':', 1) AS function_name,
      substr(b.bucket_key, strpos(b.bucket_key, ':') + 1) AS ip_address,
      b.window_start, b.blocked_count, b.max_requests, b.window_seconds, b.last_blocked_at
    FROM edge_rate_limit_blocks b
    WHERE (p_date_from IS NULL OR b.last_blocked_at >= p_date_from)
      AND (p_date_to IS NULL OR b.last_blocked_at <= p_date_to)
  ), filtered AS (
    SELECT * FROM blocks k
    WHERE v_pattern IS NULL OR k.function_name ILIKE v_pattern OR k.ip_address ILIKE v_pattern
  ), paged AS (
    SELECT * FROM filtered f
    ORDER BY f.last_blocked_at DESC, f.function_name, f.ip_address
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'blocked_calls', (SELECT COALESCE(sum(f.blocked_count), 0) FROM filtered f),
    'unique_functions', (SELECT count(DISTINCT f.function_name) FROM filtered f),
    'unique_ips', (SELECT count(DISTINCT f.ip_address) FROM filtered f),
    'rows', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.last_blocked_at DESC, p.function_name, p.ip_address) FROM paged p), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."get_backoffice_rate_limit_blocks"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_rate_limit_blocks"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text") IS 'Backoffice: Rate limit — bloqueios por limite de chamadas, paginados e com filtros. Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_failures"(p_month date DEFAULT NULL::date, p_period text DEFAULT 'day'::text, p_status text DEFAULT NULL::text, p_product_id integer DEFAULT NULL::integer, p_step text DEFAULT NULL::text, p_origin text DEFAULT NULL::text, p_limit integer DEFAULT 15, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c_tz constant text := 'America/Sao_Paulo';
  v_actor record;
  v_partners jsonb;
  v_products jsonb;
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
  v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
  v_result jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    raise exception 'forbidden';
  end if;
  -- viewer vê só as falhas dos parceiros e produtos liberados; a falha sem parceiro ou sem produto fica fora
  if v_actor.role not in ('admin', 'manager') then
    v_partners := coalesce(v_actor.allowed_partners, '[]'::jsonb);
    v_products := coalesce(v_actor.allowed_products, '[]'::jsonb);
  end if;
  if p_period is null or p_period not in ('day', 'week', 'month') then
    raise exception 'invalid_period';
  end if;
  if p_status not in ('failed', 'refused', 'ignored') then
    raise exception 'invalid_status';
  end if;

  with bars as (
    -- dia: o mês; semana: 30 semanas (segunda a domingo) até a última do mês, ou até a atual; mês: 24 meses até o escolhido
    select g::date as bar_start,
           case p_period when 'day' then g::date when 'week' then g::date + 6
                else (g + interval '1 month')::date - 1 end as bar_end
      from generate_series(
        case p_period when 'day' then v_month::timestamp when 'week' then v_last_week - interval '29 weeks'
             else v_month::timestamp - interval '23 months' end,
        case p_period when 'month' then v_month::timestamp when 'week' then v_last_week
             else v_month::timestamp + interval '1 month' - interval '1 day' end,
        case p_period when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end
      ) g
  ),
  -- Falhas do período. O parceiro é o da simulação e, sem ela, o da visita
  failures as materialized (
    select e.id, e.created_at, (e.created_at at time zone c_tz)::date as day, e.product_id,
           -- no Car Equity (7), a tela da simulação se chama "Seu crédito"
           case when e.step = 'simulation' and e.product_id = 7 then 'credit' else e.step end as step,
           e.event, e.origin, e.reason, e.status, e.error_message
      from public.simulation_events e
      left join public.simulations s on s.id = e.simulation_id
      left join public.visit_updates u on u.id = e.visit_update_id
     where e.status in ('failed', 'refused', 'ignored')
       and e.created_at >= (select min(bar_start) from bars)::timestamp at time zone c_tz
       and e.created_at < ((select max(bar_end) from bars) + 1)::timestamp at time zone c_tz
       and (v_partners is null or v_partners ? '*' or v_partners ? coalesce(s.partner_id, u.partner_id)::text)
       and (v_products is null or v_products ? '*' or v_products ? e.product_id::text)
  ),
  -- Só a tabela segue os filtros; o gráfico recebe tudo dividido, e a tela filtra sem nova busca
  filtered as (
    select f.* from failures f
     where (p_status is null or f.status = p_status)
       and (p_product_id is null or f.product_id = p_product_id)
       and (p_step is null or f.step = p_step)
       and (p_origin is null or f.origin = p_origin)
  )
  select jsonb_build_object(
    'month', v_month,
    -- meses com falha, da primeira ao atual (lista Mês de referência)
    'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date
                      from public.simulation_events where status in ('failed', 'refused', 'ignored')),
    'current_month', date_trunc('month', now() at time zone c_tz)::date,
    'products', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.id), '[]'::jsonb)
                   from public.product_types t where t.id in (select f.product_id from failures f)),
    -- cada barra: quantidade por situação, produto, etapa e origem
    'bars', (select jsonb_agg(jsonb_build_object('start', b.bar_start, 'end', b.bar_end,
        'simulations', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
            select f.status, f.product_id, f.step, f.origin, count(*) as count
              from failures f where f.day between b.bar_start and b.bar_end
             group by f.status, f.product_id, f.step, f.origin order by f.status, f.product_id, f.step, f.origin) x)
      ) order by b.bar_start) from bars b),
    'total', (select count(*) from filtered),
    -- página da tabela, da mais recente para a mais antiga; no máximo 1.000 linhas por vez (o Excel busca em partes)
    'rows', (select coalesce(jsonb_agg(to_jsonb(x) - 'id' order by x.created_at desc, x.id), '[]'::jsonb) from (
        select f.id, f.created_at, f.product_id, f.step, f.event, f.origin, f.reason, f.status, f.error_message
          from filtered f order by f.created_at desc, f.id
         limit least(greatest(coalesce(p_limit, 15), 1), 1000) offset greatest(coalesce(p_offset, 0), 0)) x)
  ) into v_result;
  return v_result;
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_report_failures"(p_month date, p_period text, p_status text, p_product_id integer, p_step text, p_origin text, p_limit integer, p_offset integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_report_failures"(p_month date, p_period text, p_status text, p_product_id integer, p_step text, p_origin text, p_limit integer, p_offset integer) IS 'Backoffice: Relatório Falhas (/backoffice/reports) — eventos das simulações com erro, recusados e ignorados: quantidades por dia, semana ou mês e a lista em páginas. Sem dados do cliente. Viewer vê só os parceiros e produtos liberados.';



CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_funnel"(p_month date DEFAULT NULL::date, p_period text DEFAULT 'day'::text, p_origin text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c_tz constant text := 'America/Sao_Paulo';
  c_none constant jsonb := '{"consults":0,"simulated":0,"simulations":0,"conditions":0,"not_sent":0,"sent":0,"approved":0,"pending_response":0,"with_issues":0,"denied":0,"error":0,"cancelled":0,"redirected":0}';
  v_actor record;
  v_partners jsonb;
  v_products jsonb;
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
  v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
  v_result jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    raise exception 'forbidden';
  end if;
  -- viewer vê só as consultas dos parceiros e produtos liberados, como no Dashboard
  if v_actor.role not in ('admin', 'manager') then
    v_partners := v_actor.allowed_partners;
    v_products := v_actor.allowed_products;
  end if;
  if p_period is null or p_period not in ('day', 'week', 'month') then
    raise exception 'invalid_period';
  end if;
  if p_origin is null or p_origin not in ('all', 'superbid', 'direct') then
    raise exception 'invalid_origin';
  end if;

  with bars as (
    -- dia: o mês; semana: 30 semanas (segunda a domingo) até a última do mês, ou até a atual; mês: 24 meses até o escolhido
    select g::date as bar_start,
           case p_period when 'day' then g::date when 'week' then g::date + 6
                else (g + interval '1 month')::date - 1 end as bar_end
      from generate_series(
        case p_period when 'day' then v_month::timestamp when 'week' then v_last_week - interval '29 weeks'
             else v_month::timestamp - interval '23 months' end,
        case p_period when 'month' then v_month::timestamp when 'week' then v_last_week
             else v_month::timestamp + interval '1 month' - interval '1 day' end,
        case p_period when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end
      ) g
  ),
  -- Produtos (product_types) de cada grupo. Cartão de Crédito (8) fica fora dos grupos: só no gráfico dele (card_days)
  product_groups as (
    select t.id as product_id, t.name, x.grp
      from (values (2, 'vehicles'), (3, 'vehicles'), (4, 'vehicles'), (5, 'vehicles'),
                   (1, 'realestate'), (6, 'realestate'), (7, 'realestate'),
                   (9, 'insurance'), (10, 'insurance')) x(id, grp)
      join public.product_types t on t.id = x.id
  ),
  visit_base as materialized (
    -- source: a UTM da visita (utm_source), como no Dashboard; sem UTM, "Orgânico"
    select v.id, (v.created_at at time zone c_tz)::date as day, e.entity_id,
           coalesce(nullif(btrim(v.utm_source), ''), 'Orgânico') as source
      from public.visits v
      left join public.visit_entities e on e.visit_id = v.id
     where v.created_at >= (select min(bar_start) from bars)::timestamp at time zone c_tz
       and v.created_at < ((select max(bar_end) from bars) + 1)::timestamp at time zone c_tz
       -- superbid: a UTM (mantida no login) ou o endereço de onde a visita veio; direct: todo o resto
       and (p_origin = 'all' or (p_origin = 'superbid') = (
             coalesce(v.utm_source, '') ~* 'superbid' or coalesce(v.origin_url, '') ~* '^https?://([^/?#]+\.)?superbid\.net([/:?#]|$)'))
  ),
  -- Uma linha por consulta, na data da visita. Ao simular ou ir ao parceiro a consulta muda de ação (visit_updates.action);
  -- o vínculo em visit_orchestrator_configs fica e é ele que diz que houve consulta
  consults as materialized (
    select u.id, u.visit_id, u.created_at, u.action, b.day, b.entity_id, b.source, g.product_id, g.grp
      from visit_base b
      join public.visit_updates u on u.visit_id = b.id and u.action in ('CONSULT', 'SIMULATE', 'REDIRECT')
      -- sem produto na consulta: vale o da categoria da oferta
      join product_groups g on g.product_id = coalesce(u.product_id, (
             select c.product_id from public.visit_offers o join public.category_types c on c.id = o.category_id
              where o.visit_update_id = u.id and o.visit_id = u.visit_id and c.product_id is not null limit 1))
     where exists (select 1 from public.visit_orchestrator_configs k where k.visit_update_id = u.id)
       and (v_partners is null or v_partners ? '*' or v_partners ? u.partner_id::text)
       and (v_products is null or v_products ? '*' or v_products ? g.product_id::text)
  ),
  -- Consultas de Cartão de Crédito (8) por dia, com a mesma regra de consults
  card_days as (
    select b.day, count(*) as n
      from visit_base b
      join public.visit_updates u on u.visit_id = b.id and u.action in ('CONSULT', 'SIMULATE', 'REDIRECT')
     where coalesce(u.product_id, (
             select c.product_id from public.visit_offers o join public.category_types c on c.id = o.category_id
              where o.visit_update_id = u.id and o.visit_id = u.visit_id and c.product_id is not null limit 1)) = 8
       and exists (select 1 from public.visit_orchestrator_configs k where k.visit_update_id = u.id)
       and (v_partners is null or v_partners ? '*' or v_partners ? u.partner_id::text)
       and (v_products is null or v_products ? '*' or v_products ? '8')
     group by b.day
  ),
  -- Páginas de cada visita do mês: as visitas a páginas e as páginas de produto (consultas, de qualquer produto)
  month_pages as (
    select b.id as visit_id, b.entity_id, count(u.id) as pages
      from visit_base b
      left join public.visit_updates u on u.visit_id = b.id
       and (u.action = 'VISIT' or exists (select 1 from public.visit_orchestrator_configs k where k.visit_update_id = u.id))
     where b.day >= v_month and b.day < v_month + interval '1 month'
     group by b.id, b.entity_id
  ),
  -- Cada simulação fica na última consulta do mesmo produto feita antes dela, na mesma visita
  linked as (
    select s.id as simulation_id, c.id as consult_id, c.grp
      from public.simulations s
      join visit_base b on b.id = s.visit_id
      cross join lateral (
        select k.id, k.grp from consults k
         where k.visit_id = s.visit_id and (s.product_id is null or k.product_id = s.product_id)
         order by (k.created_at <= s.created_at) desc, abs(extract(epoch from s.created_at - k.created_at)) limit 1
      ) c
  ),
  -- O histórico (simulation_updates) guarda cada nova simulação e cada etapa
  history as (
    select l.consult_id, l.grp, h.id, h.created_at, h.stage_id, h.status_id,
           -- saiu para o parceiro: qualquer status depois de Pendente envio, ou já em Proposta, Formalização ou Paga.
           -- Cancelada (7) e Falha (8) valem em qualquer etapa: só contam do Lead (6) em diante
           coalesce(h.status_id in (1, 2, 3, 4, 5, 6, 11, 12, 13, 14) or h.stage_id in (3, 4, 5)
                    or (h.status_id in (7, 8) and h.stage_id = 6), false) as is_sent
      from linked l
      join public.simulation_updates h on h.simulation_id = l.simulation_id
  ),
  results as (
    select x.consult_id,
           -- veículos: cada envio à instituição é uma simulação; os demais: etapa Simulação (2)
           count(*) filter (where x.grp = 'vehicles' or x.stage_id = 2) as simulations,
           bool_or(x.status_id = 9) as conditions,                               -- Com ofertas
           bool_or(x.status_id in (0, 9)) as offered,                            -- Com ofertas ou Pendente envio
           bool_or(x.is_sent) as sent,
           -- veículos: todo retorno que a consulta já teve (pode ter mais de um)
           bool_or(x.status_id in (1, 12)) as any_approved,                      -- Aprovada, Pré-aprovado
           bool_or(x.status_id in (2, 13)) as any_denied,                        -- Recusada, Negado
           bool_or(x.status_id = 8) as any_error,                                -- Falha
           -- imobiliário e equity: só o último status depois do envio, um por consulta: a soma dos retornos é o total enviado
           coalesce((array_agg(x.status_id order by x.created_at desc, x.id) filter (where x.is_sent))[1], 11) as last_status
      from history x
     group by x.consult_id
  ),
  -- Retorno de cada consulta, pela regra do grupo
  answers as (
    select c.id as consult_id, r.simulations, r.conditions, r.sent,
           r.offered and not r.sent as not_sent,
           case c.grp when 'vehicles' then r.any_approved else r.sent and r.last_status in (1, 5, 6, 12, 14) end as approved,  -- com Contrato assinado, Paga e Em formalização
           case c.grp when 'vehicles' then r.any_denied else r.sent and r.last_status in (2, 13) end as denied,
           case c.grp when 'vehicles' then r.any_error else r.sent and r.last_status = 8 end as error,
           r.sent and r.last_status = 4 as with_issues,                          -- Com pendência
           r.sent and r.last_status = 7 as cancelled,
           r.sent and r.last_status not in (1, 2, 4, 5, 6, 7, 8, 12, 13, 14) as pending_response  -- Enviado, Em análise
      from consults c
      join results r on r.consult_id = c.id
  ),
  -- Contagem de cada produto em cada barra e no mês escolhido (bar_start nulo)
  counts as (
    select c.product_id, c.grp, k.bar_start,
           jsonb_build_object(
             'consults', count(*),
             'simulated', count(*) filter (where r.simulations > 0),
             'simulations', coalesce(sum(r.simulations), 0),
             'conditions', count(*) filter (where r.conditions),
             'not_sent', count(*) filter (where r.not_sent),
             'sent', count(*) filter (where r.sent),
             'approved', count(*) filter (where r.approved),
             'pending_response', count(*) filter (where r.pending_response),
             'with_issues', count(*) filter (where r.with_issues),
             'denied', count(*) filter (where r.denied),
             'error', count(*) filter (where r.error),
             'cancelled', count(*) filter (where r.cancelled),
             'redirected', count(*) filter (where c.action = 'REDIRECT')) as n
      from consults c
      join bars b on c.day between b.bar_start and b.bar_end
      cross join lateral (
        select b.bar_start union all select null where c.day >= v_month and c.day < v_month + interval '1 month'
      ) k(bar_start)
      left join answers r on r.consult_id = c.id
     group by c.product_id, c.grp, k.bar_start
  )
  select jsonb_build_object(
    'month', v_month,
    -- meses com visita, do primeiro ao atual (lista Mês de referência)
    'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date from public.visits),
    'current_month', date_trunc('month', now() at time zone c_tz)::date,
    -- visitas, consultas e produtos: total do mês escolhido; as barras: o período
    'visits', (select jsonb_build_object('total', count(*), 'users', count(distinct entity_id), 'pages', coalesce(sum(pages), 0),
                                         'no_login', count(*) filter (where entity_id is null)) from month_pages),
    'consults', (select jsonb_build_object('total', count(*), 'visits', count(distinct visit_id),
                                           'users', count(distinct entity_id),
                                           'pages', (select coalesce(sum(m.pages), 0) from month_pages m
                                                      where exists (select 1 from consults c where c.visit_id = m.visit_id))) from consults
                  where day >= v_month and day < v_month + interval '1 month'),
    -- o mesmo, por grupo: a mesma visita pode consultar mais de um grupo, então não dá para somar
    'consults_by', (select coalesce(jsonb_object_agg(x.grp, x.n), '{}'::jsonb) from (
        select c.grp, jsonb_build_object('total', count(*), 'visits', count(distinct c.visit_id),
                                         'users', count(distinct c.entity_id),
                                         'pages', (select coalesce(sum(m.pages), 0) from month_pages m
                                                    where exists (select 1 from consults k where k.visit_id = m.visit_id and k.grp = c.grp))) as n
          from consults c
         where c.day >= v_month and c.day < v_month + interval '1 month'
         group by c.grp) x),
    -- todos os produtos dos grupos, com zero quando não houve consulta: a tela decide quais mostra
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', g.product_id, 'name', g.name, 'group', g.grp) || coalesce(t.n, c_none) order by g.product_id)
                            from product_groups g left join counts t on t.product_id = g.product_id and t.bar_start is null
                           where v_products is null or v_products ? '*' or v_products ? g.product_id::text), '[]'::jsonb),
    -- consultas do mês por produto e UTM da visita (origem do acesso), para o gráfico de cada grupo
    'sources', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'source', x.source, 'consults', x.n)
                                          order by x.n desc, x.source)
                           from (select c.product_id, c.source, count(*) as n
                                   from consults c
                                  where c.day >= v_month and c.day < v_month + interval '1 month'
                                  group by c.product_id, c.source) x), '[]'::jsonb),
    -- cada barra: consultas por grupo e de cartão (gráficos) e a contagem por produto (tabelas)
    'bars', (select jsonb_agg(jsonb_build_object('start', b.bar_start, 'end', b.bar_end,
        'by', (select coalesce(jsonb_object_agg(x.grp, x.n), '{}'::jsonb) from (
                 select t.grp, sum((t.n ->> 'consults')::integer) as n from counts t where t.bar_start = b.bar_start group by t.grp) x),
        'card', (select coalesce(sum(d.n), 0) from card_days d where d.day between b.bar_start and b.bar_end),
        'products', (select coalesce(jsonb_agg(jsonb_build_object('id', t.product_id) || t.n order by t.product_id), '[]'::jsonb)
                       from counts t where t.bar_start = b.bar_start)
      ) order by b.bar_start) from bars b)
  ) into v_result;
  return v_result;
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_report_funnel"(p_month date, p_period text, p_origin text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_report_funnel"(p_month date, p_period text, p_origin text) IS 'Backoffice: Relatório Funil (/backoffice/reports) — visitas, consultas, os passos de cada grupo de produto e o retorno do parceiro no mês, e por dia, semana ou mês, e a origem do acesso (UTM da visita) das consultas do mês, por produto. Só contagens.';



CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_notifications"(p_month date DEFAULT NULL::date, p_period text DEFAULT 'day'::text, p_alert_from date DEFAULT NULL::date, p_alert_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c_tz constant text := 'America/Sao_Paulo';
  v_actor record;
  v_partners jsonb;
  v_products jsonb;
  v_full boolean;
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
  v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
  v_result jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    raise exception 'forbidden';
  end if;
  -- viewer vê só os e-mails de simulação dos parceiros e produtos liberados, sem alerta nem Screening
  v_full := v_actor.role in ('admin', 'manager');
  if not v_full then
    v_partners := v_actor.allowed_partners;
    v_products := v_actor.allowed_products;
  end if;
  if p_period is null or p_period not in ('day', 'week', 'month') then
    raise exception 'invalid_period';
  end if;
  if p_alert_from > p_alert_to then
    raise exception 'invalid_range';
  end if;

  with bars as (
    -- dia: o mês; semana: 30 semanas (segunda a domingo) até a última do mês, ou até a atual; mês: 24 meses até o escolhido
    select g::date as bar_start,
           case p_period when 'day' then g::date when 'week' then g::date + 6
                else (g + interval '1 month')::date - 1 end as bar_end
      from generate_series(
        case p_period when 'day' then v_month::timestamp when 'week' then v_last_week - interval '29 weeks'
             else v_month::timestamp - interval '23 months' end,
        case p_period when 'month' then v_month::timestamp when 'week' then v_last_week
             else v_month::timestamp + interval '1 month' - interval '1 day' end,
        case p_period when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end
      ) g
  ),
  -- Produtos (product_types) de cada grupo: os do Funil e o Cartão de Crédito (8)
  product_groups as (
    select t.id as product_id, t.name, x.grp
      from (values (2, 'vehicles'), (3, 'vehicles'), (4, 'vehicles'), (5, 'vehicles'),
                   (1, 'realestate'), (6, 'realestate'), (7, 'realestate'),
                   (8, 'card'), (9, 'insurance'), (10, 'insurance')) x(id, grp)
      join public.product_types t on t.id = x.id
  ),
  -- Uma linha por e-mail, mesmo com vários destinatários: enviado (notifications) ou com as tentativas esgotadas
  -- (notification_outbox, dead_letter). O que ainda está na fila não entra
  emails as (
    select n.context_type, (n.created_at at time zone c_tz)::date as day, false as failed,
           n.simulation_id, n.template_slug, n.recipient, n.subject, n.raw_payload
      from public.notifications n
    union all
    select o.context_type, (o.created_at at time zone c_tz)::date, true,
           o.simulation_id, o.template_slug, o.recipient, o.subject, o.raw_payload
      from public.notification_outbox o
     where o.status = 'dead_letter'
  ),
  -- Transacional: e-mail da simulação. Simulação apagada ou sem produto: vale o produto gravado no e-mail e, sem ele, o grupo
  -- vem do modelo do e-mail
  transactional as (
    select e.day, e.failed, g.product_id,
           coalesce(g.grp, case when e.template_slug like 'fandi-%' then 'vehicles' when e.template_slug like 'flowcredi-%' then 'realestate'
                                when e.template_slug = 'simulation-result' then 'card' else 'other' end) as grp
      from emails e
      left join public.simulations s on s.id = e.simulation_id
      left join product_groups g on g.product_id::text = coalesce(s.product_id::text, e.raw_payload ->> 'product_id')
     where e.context_type in ('SIMULATION', 'VISIT')
       and e.day between (select min(bar_start) from bars) and (select max(bar_end) from bars)
       and (v_partners is null or v_partners ? '*' or v_partners ? s.partner_id::text)
       and (v_products is null or v_products ? '*' or v_products ? s.product_id::text)
  ),
  -- Alerta: tipo e motivo gravados no envio (alert_group e alert_key, chaves do catálogo de alertas). E-mail de antes dos tipos:
  -- os dois vêm do assunto e, quando ele é genérico, da mensagem, pela mesma regra dos alertas de hoje (gateAlertKey)
  alerts as materialized (
    select e.day, e.failed,
           coalesce(e.raw_payload ->> 'alert_group', case
             when e.context_type = 'BACKOFFICE_ACCESS' then 'ACCESS'
             when k.reason in ('gate_integration_error', 'offer_search_error', 'email_dead_letter') then 'INTEGRATION'
             when k.reason in ('gate_offer_error', 'fandi_model_code') then 'OPERATION'
             when k.reason = 'gate_session_expired' then 'SECURITY'
             else 'NONE' end) as type,
           k.reason
      from emails e
      cross join lateral (select coalesce(e.raw_payload ->> 'alert_key', case
             when e.context_type = 'BACKOFFICE_ACCESS' then 'backoffice_access'   -- pedido, liberação ou recusa de acesso
             when e.subject like '%Código do modelo%' then 'fandi_model_code'
             when e.subject like 'Erro na Busca%' then 'offer_search_error'
             when e.subject like '%Dead Letter%' then 'email_dead_letter'
             when e.subject like '%SESSION_EXPIRED%' then 'gate_session_expired'
             when e.subject like '%OFFER_NOT_FOUND%' or e.raw_payload ->> 'message' like 'Oferta não encontrada%' then 'gate_offer_error'
             when e.subject like 'Erro de Jornada%' or e.subject like 'Alerta de Erro no Gateway%' then 'gate_integration_error'
             else 'other' end) as reason) k
     where v_full and e.context_type in ('SYSTEM_ERROR', 'BACKOFFICE_ACCESS')
  ),
  -- Screening: Externo quando algum destinatário não é de um domínio ativo do cadastro Domínios
  screening as (
    select e.day, e.failed,
           case when exists (
             select 1 from unnest(string_to_array(e.recipient, ';')) r(email)
              where btrim(r.email) <> ''
                and not exists (select 1 from public.allowed_email_domains d
                                 where d.is_active and lower(btrim(d.domain)) = lower(split_part(btrim(r.email), '@', 2)))
           ) then 'external' else 'internal' end as audience
      from emails e
     where v_full and e.context_type = 'SCREENING'
       and e.day between (select min(bar_start) from bars) and (select max(bar_end) from bars)
  )
  select jsonb_build_object(
    'month', v_month,
    -- meses com e-mail, do primeiro ao atual (lista Mês de referência)
    'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date from public.notifications),
    'current_month', date_trunc('month', now() at time zone c_tz)::date,
    -- false = viewer: a tela mostra só o Transacional
    'full_access', v_full,
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', g.product_id, 'name', g.name, 'group', g.grp) order by g.product_id)
                            from product_groups g
                           where v_products is null or v_products ? '*' or v_products ? g.product_id::text), '[]'::jsonb),
    -- cada barra: quantidade enviada e com erro, por produto, tipo de alerta e destino do Screening
    'bars', (select jsonb_agg(jsonb_build_object('start', b.bar_start, 'end', b.bar_end,
        'transactional', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
            select t.grp as "group", t.product_id, count(*) filter (where not t.failed) as sent, count(*) filter (where t.failed) as failed
              from transactional t where t.day between b.bar_start and b.bar_end group by t.grp, t.product_id order by t.grp, t.product_id) x),
        'alerts', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
            select a.type, count(*) filter (where not a.failed) as sent, count(*) filter (where a.failed) as failed
              from alerts a where a.day between b.bar_start and b.bar_end group by a.type order by a.type) x),
        'screening', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
            select s.audience, count(*) filter (where not s.failed) as sent, count(*) filter (where s.failed) as failed
              from screening s where s.day between b.bar_start and b.bar_end group by s.audience order by s.audience) x)
      ) order by b.bar_start) from bars b),
    -- motivos dos alertas no período do quadro (nulo = desde o primeiro, ou até o último)
    'reasons', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
        select a.type, a.reason, count(*) filter (where not a.failed) as sent, count(*) filter (where a.failed) as failed
          from alerts a
         where (p_alert_from is null or a.day >= p_alert_from) and (p_alert_to is null or a.day <= p_alert_to)
         group by a.type, a.reason order by a.type, a.reason) x)
  ) into v_result;
  return v_result;
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_report_notifications"(p_month date, p_period text, p_alert_from date, p_alert_to date) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_report_notifications"(p_month date, p_period text, p_alert_from date, p_alert_to date) IS 'Backoffice: Relatório Notificações (/backoffice/reports) — e-mails enviados e com erro: transacionais por produto, alertas por tipo e motivo e Screening interno e externo, por dia, semana ou mês. Só contagens.';



CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_publications"(p_month date DEFAULT NULL::date, p_view text DEFAULT 'offers'::text, p_category text DEFAULT 'carros,caminhoes,imoveis'::text, p_period text DEFAULT 'day'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c_tz constant text := 'America/Sao_Paulo';
  c_no_live constant jsonb := '{"live":0,"live_by":{},"live_ok":0,"live_ok_by":{},"live_error":0,"live_error_by":{}}';
  v_actor record;
  v_partners jsonb;
  v_products jsonb;
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone c_tz)::date))::date;
  v_last_week timestamp := date_trunc('week', least(v_month::timestamp + interval '1 month' - interval '1 day', now() at time zone c_tz));
  v_keys text[] := string_to_array(p_category, ',');
  v_categories integer[];
  v_result jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    raise exception 'forbidden';
  end if;
  -- viewer vê só as simulações dos parceiros e produtos liberados, como no Dashboard
  if v_actor.role not in ('admin', 'manager') then
    v_partners := v_actor.allowed_partners;
    v_products := v_actor.allowed_products;
  end if;
  if p_view is null or p_view not in ('offers', 'events') then
    raise exception 'invalid_view';
  end if;
  if p_period is null or p_period not in ('day', 'week', 'month') then
    raise exception 'invalid_period';
  end if;
  -- Busca do Screening (search_key) → categoria da Superbid (category_types), que é a da simulação
  -- p_category aceita uma ou mais, separadas por vírgula
  select array_agg(case k when 'carros' then 10 when 'caminhoes' then 11 when 'imoveis' then 13 end)
    into v_categories from unnest(v_keys) k;
  if v_categories is null or array_position(v_categories, null) is not null then
    raise exception 'invalid_category';
  end if;

  with bars as (
    -- dia: o mês; semana: 30 semanas (segunda a domingo) até a última do mês, ou até a atual; mês: 24 meses até o escolhido
    select g::date as bar_start,
           case p_period when 'day' then g::date when 'week' then g::date + 6
                else (g + interval '1 month')::date - 1 end as bar_end
      from generate_series(
        case p_period when 'day' then v_month::timestamp when 'week' then v_last_week - interval '29 weeks'
             else v_month::timestamp - interval '23 months' end,
        case p_period when 'month' then v_month::timestamp when 'week' then v_last_week
             else v_month::timestamp + interval '1 month' - interval '1 day' end,
        case p_period when 'day' then interval '1 day' when 'week' then interval '7 days' else interval '1 month' end
      ) g
  ),
  marks as (
    select u.screening_offer_id, u.operation, u.created_at,
           count(*) filter (where u.operation = 'DISABLE') over (
             partition by u.screening_offer_id order by u.created_at, u.id
             rows between unbounded preceding and 1 preceding) as segment
      from public.screening_offer_updates u
     where (u.operation = 'ENABLE' and u.status in ('enabled', 'enabled_error')) or u.operation = 'DISABLE'
  ),
  segments as (
    select screening_offer_id,
           min(created_at) filter (where operation = 'ENABLE') as entered_at,
           max(created_at) filter (where operation = 'DISABLE') as disabled_at
      from marks group by screening_offer_id, segment
  ),
  live as (
    select case p_view when 'offers' then o.offer_id else o.event_id end as code, q.search_key as category,
           -- OK = tag de financiamento e "Aceita financiamento" = Sim na última leitura do Screening; faltando um = erro
           coalesce((o.offer_data->'financing'->>'keyword')::boolean and (o.offer_data->'financing'->>'accepts')::boolean,
                    o.status = 'enabled') as is_ok,
           (s.entered_at at time zone c_tz)::date as first_day,
           (least(s.disabled_at,
                  case when o.closed_at >= s.entered_at then o.closed_at end,
                  case when o.end_date >= s.entered_at then o.end_date end,
                  now()) at time zone c_tz)::date as last_day
      from segments s
      join public.screening_offers o on o.id = s.screening_offer_id
      join public.screening_searches q on q.id = o.search_id
     where s.entered_at is not null and q.search_key = any (v_keys)
  ),
  -- por barra: total (live), OK (live_ok) e erro (live_error). O código conta uma vez em cada um e,
  -- com ofertas em mais de uma categoria, entra numa só, para a soma das partes ser o total
  live_codes as (
    select b.bar_start, k.kind, l.code, min(l.category) as category
      from bars b
      join live l on l.first_day <= b.bar_end and l.last_day >= b.bar_start
      cross join lateral (values ('live'), (case when l.is_ok then 'live_ok' else 'live_error' end)) k(kind)
     where l.code is not null
     group by b.bar_start, k.kind, l.code
  ),
  live_counts as (
    select x.bar_start, x.kind, sum(x.n) as total, jsonb_object_agg(x.category, x.n) as by_category
      from (select bar_start, kind, category, count(*) as n from live_codes group by bar_start, kind, category) x
     group by x.bar_start, x.kind
  ),
  simulated as (
    select case p_view when 'offers' then nullif(so.offer_id, '') else nullif(so.event_id, '') end as code,
           case so.category_id when 10 then 'carros' when 11 then 'caminhoes' when 13 then 'imoveis' end as category,
           so.offer_description, so.event_description, si.created_at,
           (si.created_at at time zone c_tz)::date as day
      from public.simulations si
      join public.simulation_offers so on so.simulation_id = si.id
     where so.category_id = any (v_categories)
       and si.created_at >= (select min(bar_start) from bars)::timestamp at time zone c_tz
       and si.created_at < ((select max(bar_end) from bars) + 1)::timestamp at time zone c_tz
       and (v_partners is null or v_partners ? '*' or v_partners ? si.partner_id::text)
       and (v_products is null or v_products ? '*' or v_products ? si.product_id::text)
  )
  select jsonb_build_object(
    'month', v_month,
    -- meses com publicação, do primeiro ao atual (lista Mês de referência)
    'first_month', (select date_trunc('month', coalesce(min(created_at), now()) at time zone c_tz)::date
                      from public.screening_offer_updates where operation = 'ENABLE'),
    'current_month', date_trunc('month', now() at time zone c_tz)::date,
    'bars', (select jsonb_agg(c_no_live || coalesce((select jsonb_object_agg(lc.kind, lc.total) || jsonb_object_agg(lc.kind || '_by', lc.by_category)
                                                 from live_counts lc where lc.bar_start = b.bar_start), '{}'::jsonb) || jsonb_build_object(
        'start', b.bar_start, 'end', b.bar_end,
        'simulated', (select count(distinct m.code) from simulated m where m.day between b.bar_start and b.bar_end),
        -- partes da barra, por categoria
        'simulated_by', (select coalesce(jsonb_object_agg(c.category, c.n), '{}'::jsonb) from (
            select f.category, count(*) as n from (
              select m.code, min(m.category) as category from simulated m
               where m.code is not null and m.day between b.bar_start and b.bar_end group by m.code
            ) f group by f.category) c)
      ) order by b.bar_start) from bars b),
    'top', coalesce((select jsonb_agg(jsonb_build_object(
        'code', t.code, 'offer', t.offer, 'event', t.event, 'simulations', t.simulations
      ) order by t.simulations desc, t.code)
      from (
        select code, count(*) as simulations,
               case p_view when 'offers' then (array_agg(offer_description order by created_at desc))[1] end as offer,
               (array_agg(event_description order by created_at desc))[1] as event
          from simulated where code is not null group by code
      ) t), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_report_publications"(p_month date, p_view text, p_category text, p_period text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_report_publications"(p_month date, p_view text, p_category text, p_period text) IS 'Backoffice: Relatório Publicações (/backoffice/reports) — ofertas ou eventos no ar e com simulação por dia, semana ou mês, e a lista das mais simuladas.';



CREATE OR REPLACE FUNCTION "public"."get_backoffice_result_partner_types"()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_waiting jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('results', '[]'::jsonb, 'statuses', '[]'::jsonb, 'partners', '[]'::jsonb);
  end if;

  -- Simulações que chegaram com cada resposta pendente: gravadas com ela (result_partner_id) ou com ela em
  -- algum banco do último aviso do parceiro (simulation_updates.simulation_details.banks)
  with pending as (
    select r.id, r.partner_id, r.description from public.result_partner_types r where not r.is_confirmed
  ), last_notice as (
    select distinct on (u.simulation_id) u.simulation_id, s.partner_id, u.simulation_details -> 'banks' as banks
      from public.simulation_updates u
      join public.simulations s on s.id = u.simulation_id
     where s.partner_id in (select p.partner_id from pending p)
       and jsonb_typeof(u.simulation_details -> 'banks') = 'array'
     order by u.simulation_id, u.created_at desc
  ), waiting as (
    select p.id, s.id as simulation_id
      from pending p
      join public.simulations s on s.result_partner_id = p.id
    union
    select p.id, n.simulation_id
      from pending p
      join last_notice n on n.partner_id = p.partner_id
     where exists (select 1 from jsonb_array_elements(n.banks) b where btrim(b ->> 'status') = p.description)
  )
  select coalesce(jsonb_object_agg(t.id, t.total), '{}'::jsonb) into v_waiting
    from (select id, count(*) as total from waiting group by id) t;

  return jsonb_build_object(
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'partner_id', r.partner_id, 'status_id', r.status_id, 'description', r.description,
        'is_confirmed', r.is_confirmed, 'alert_enabled', r.alert_enabled, 'alert_group', r.alert_group,
        'alert_action', r.alert_action,
        'created_at', r.created_at, 'updated_at', r.updated_at, 'updated_by', r.updated_by,
        'simulations_count', coalesce((v_waiting ->> r.id)::integer, 0)
      ) order by p.name, r.description)
        from public.result_partner_types r
        join public.partners p on p.id = r.partner_id), '[]'::jsonb),
    'statuses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', st.id, 'name', st.name, 'stage_name', sg.name
      ) order by st.name)
        from public.status_types st
        left join public.stage_types sg on sg.id = st.stage_id), '[]'::jsonb),
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.partners p), '[]'::jsonb)
  );
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_result_partner_types"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_result_partner_types"() IS 'Backoffice: Resultados — de-paras de resposta de parceiro, status e respostas pendentes (com quantas simulações esperam). Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_result_statuses"("p_partner_id" bigint)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null
     or (v_actor.role = 'viewer' and not coalesce(v_actor.allowed_partners ? '*' or v_actor.allowed_partners ? p_partner_id::text, false)) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('description', r.description, 'status', s.name) order by r.id)
      from public.result_partner_types r
      join public.status_types s on s.id = r.status_id
     where r.partner_id = p_partner_id), '[]'::jsonb);
end;
$function$;


ALTER FUNCTION "public"."get_backoffice_result_statuses"("p_partner_id" bigint) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_result_statuses"("p_partner_id" bigint) IS 'Backoffice: Simulações, detalhe da FlowCredi — respostas de um parceiro e o nosso status de cada uma, só as que têm status. Parceiro fora do escopo do usuário: lista vazia.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_route_config"("p_event_id" "text" DEFAULT NULL::"text", "p_seller_id" "text" DEFAULT NULL::"text", "p_product_id" "text" DEFAULT NULL::"text", "p_category_id" "text" DEFAULT NULL::"text", "p_entity_type" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_profile text := case when upper(coalesce(p_entity_type, '')) in ('J', 'PJ') then 'PJ' else 'PF' end;
  v_step record;
  v_row public.orchestrator_configs%rowtype;
begin
  if not public.is_current_user_backoffice() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if coalesce(p_event_id, p_seller_id, p_product_id, p_category_id) is null then
    return jsonb_build_object('ok', false, 'error', 'missing_parameter');
  end if;

  -- Cascata: a primeira que achar vale; perfil exato antes de PF+PJ
  for v_step in
    select * from (values (1, 'EVENT', p_event_id), (2, 'SELLER', p_seller_id),
                          (3, 'PRODUCT', p_product_id), (4, 'CATEGORY', p_category_id)) s(ord, kind, id)
    where nullif(btrim(s.id), '') is not null and s.id <> 'undefined' and btrim(s.id) ~ '^\d{1,18}$'
    order by s.ord
  loop
    select * into v_row
      from public.orchestrator_configs c
     where c.lookup_id = btrim(v_step.id)::bigint
       and c.config_type = v_step.kind
       and c.is_active
       and c.entity_type in (v_profile, 'PF+PJ')
     order by (c.entity_type = v_profile) desc
     limit 1;
    if found then
      return jsonb_build_object('ok', true, 'matched_by', v_step.kind, 'config', to_jsonb(v_row));
    end if;
  end loop;

  return jsonb_build_object('ok', false, 'error', 'not_found');
end;
$_$;


ALTER FUNCTION "public"."get_backoffice_route_config"("p_event_id" "text", "p_seller_id" "text", "p_product_id" "text", "p_category_id" "text", "p_entity_type" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_route_config"("p_event_id" "text", "p_seller_id" "text", "p_product_id" "text", "p_category_id" "text", "p_entity_type" "text") IS 'Backoffice: Sandbox — configuração completa da rota pela mesma cascata da orchestrator-configs (EVENT > SELLER > PRODUCT > CATEGORY, PF/PJ). Só usuário do backoffice.';



CREATE OR REPLACE FUNCTION "public"."get_backoffice_route_simulations_impact"("p_payload" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then raise exception 'forbidden'; end if;
  return (
    select jsonb_build_object(
      'whatsapp', count(*) filter (where c.change_whatsapp),
      'validity', count(*) filter (where c.change_validity),
      'total', count(*),
      'expires_now', count(*) filter (where c.expires_now),
      -- O que está gravado nelas hoje; '' = sem contato e 0 = não expira
      'whatsapp_from', coalesce(jsonb_agg(distinct coalesce(c.old_whatsapp, '')) filter (where c.change_whatsapp), '[]'::jsonb),
      'validity_from', coalesce(jsonb_agg(distinct coalesce(c.old_validity, 0)) filter (where c.change_validity), '[]'::jsonb)
    )
    from public.route_simulations_to_update(p_payload) c
  );
end;
$$;


ALTER FUNCTION "public"."get_backoffice_route_simulations_impact"("p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_route_simulations_impact"("p_payload" "jsonb") IS 'Backoffice: Rotas — antes de salvar, conta as simulações não expiradas da rota que mudariam com o WhatsApp e a validade novos, e quantas expirariam na hora. Só leitura e só admin.';


create or replace function public.get_backoffice_rpc_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role <> 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  return jsonb_build_object('ok', true, 'functions', coalesce((
    select jsonb_agg(jsonb_build_object(
             'name', p.proname,
             'args', pg_get_function_identity_arguments(p.oid),
             'returns', pg_get_function_result(p.oid),
             'security_definer', p.prosecdef,
             'executors', case when p.proacl is null then jsonb_build_array('public') else coalesce((
               select jsonb_agg(distinct coalesce(r.rolname, 'public') order by coalesce(r.rolname, 'public'))
                 from aclexplode(p.proacl) a
                 left join pg_roles r on r.oid = a.grantee
                where a.privilege_type = 'EXECUTE' and coalesce(r.rolname, 'public') <> 'postgres'
             ), '[]'::jsonb) end,
             'comment', obj_description(p.oid, 'pg_proc'),
             'definition', pg_get_functiondef(p.oid)
           ) order by p.proname)
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prokind = 'f'
  ), '[]'::jsonb));
exception when others then
  return jsonb_build_object('ok', false, 'error', 'database_error');
end;
$$;


ALTER FUNCTION "public"."get_backoffice_rpc_catalog"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_rpc_catalog"() IS 'Backoffice: Ajuda do Sandbox — lista as funções de public com assinatura, quem executa, comentário e o código atual (pg_get_functiondef), para a aba "RPCs do banco". Só admin.';



CREATE OR REPLACE FUNCTION "public"."get_backoffice_session"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_caller_email text := auth.jwt() ->> 'email';
  v_user_record record;
begin
  if v_caller_email is null then
    return jsonb_build_object('error', 'token_ausente_ou_invalido');
  end if;
  if not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
    return jsonb_build_object('error', 'login_google_obrigatorio');
  end if;
  select * into v_user_record from public.backoffice_users where lower(email) = lower(v_caller_email);
  if not found then
    return jsonb_build_object('error', 'user_does_not_exist');
  elsif v_user_record.is_active = false then
    return jsonb_build_object('error', 'user_inactive');
  end if;
  return jsonb_build_object(
    'email', v_user_record.email,
    'name', v_user_record.name,
    'role', v_user_record.role,
    'is_active', v_user_record.is_active,
    'allowed_partners', v_user_record.allowed_partners,
    'allowed_products', v_user_record.allowed_products
  );
end;
$$;


ALTER FUNCTION "public"."get_backoffice_session"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_session"() IS 'Backoffice: sessão do usuário logado (perfil, parceiros e produtos liberados). Exige login do backoffice e cadastro ativo.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_simulation_details"("p_simulation_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_result jsonb;
  v_actor record;
  v_allowed_partners jsonb;
  v_allowed_products jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    return jsonb_build_object('error', 'forbidden');
  end if;

  -- mesmo escopo de allowed_partners/allowed_products das listas
  v_allowed_partners := v_actor.allowed_partners;
  v_allowed_products := v_actor.allowed_products;
  if v_actor.role in ('admin', 'manager') then
    v_allowed_partners := '["*"]'::jsonb;
    v_allowed_products := '["*"]'::jsonb;
  end if;

  select jsonb_build_object(
    'id', s.id, 'created_at', s.created_at, 'updated_at', s.updated_at, 'name', s.name, 'document', s.document, 'phone', s.phone, 'email', s.email,
    'amortization_type', s.amortization_type, 'installment_value', s.installment_value, 'last_installment_value', s.last_installment_value,
    'requested_value', s.requested_value, 'down_payment_amount', s.down_payment_amount, 'down_payment_percentage', s.down_payment_percentage,
    'financed_amount', s.financed_amount, 'installments', s.installments, 'cet_rate', s.cet_rate,
    'raw_payload', s.raw_payload, 'entity_details', s.entity_details, 'birth_date', s.birth_date, 'gender', s.gender, 'entity_type', s.entity_type,
    'simulation_details', s.simulation_details, 'product_id', s.product_id, 'partner_id', s.partner_id, 'stage_id', s.stage_id, 'status_id', s.status_id,
    'partners', case when p.id is not null then jsonb_build_object('id', p.id, 'name', p.name, 'logo_url', p.logo_url) else null end,
    'product_types', case when pt.id is not null then jsonb_build_object('id', pt.id, 'name', pt.name) else null end,
    'stage_types', case when st.id is not null then jsonb_build_object('id', st.id, 'name', st.name, 'description', st.description) else null end,
    'status_types', case when stt.id is not null then jsonb_build_object('id', stt.id, 'name', stt.name, 'description', stt.description) else null end,
    'financial_institutions', case when fi.id is not null then jsonb_build_object('id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url) else null end,
    'result_partner_types', case when rpt.id is not null then jsonb_build_object('id', rpt.id, 'description', rpt.description) else null end,
    'visits', case when v.id is not null then jsonb_build_object('id', v.id, 'created_at', v.created_at, 'utm_source', v.utm_source, 'utm_campaign', v.utm_campaign, 'country', v.country, 'state', v.state, 'city', v.city, 'ip_address', v.ip_address, 'operating_system', v.operating_system, 'device_type', v.device_type, 'origin_url', v.origin_url, 'target_url', v.target_url) else null end,
    'simulation_offers', (select jsonb_agg(jsonb_build_object('id', so.id, 'simulation_id', so.simulation_id, 'manager_name', so.manager_name, 'seller_id', so.seller_id, 'legal_name', so.legal_name, 'trade_name', so.trade_name, 'event_id', so.event_id, 'event_description', so.event_description, 'event_end_date', so.event_end_date, 'event_start_date', so.event_start_date, 'offer_id', so.offer_id, 'offer_description', so.offer_description, 'offer_value', so.offer_value, 'category_id', so.category_id, 'subcategory_id', so.subcategory_id, 'subcategory', so.subcategory, 'offer_details', so.offer_details, 'event_details', so.event_details, 'manager_details', so.manager_details, 'category_types', case when ct.id is not null then jsonb_build_object('id', ct.id, 'name', ct.name) else null end)) from simulation_offers so left join category_types ct on so.category_id = ct.id where so.simulation_id = s.id),
    'simulation_consents', (select jsonb_agg(jsonb_build_object('id', sc.id, 'consent_id', sc.consent_id, 'accepted', sc.accepted, 'accepted_at', sc.accepted_at, 'created_at', sc.created_at, 'ip_address', sc.ip_address, 'country', sc.country, 'state', sc.state, 'city', sc.city, 'operating_system', sc.operating_system, 'device_type', sc.device_type, 'origin_details', sc.origin_details, 'page_snapshot', sc.page_snapshot)) from simulation_consents sc where sc.simulation_id = s.id),
    'simulation_updates', (select jsonb_agg(jsonb_build_object('id', su.id, 'operation', su.operation, 'created_at', su.created_at, 'ip_address', su.ip_address, 'country', su.country, 'state', su.state, 'city', su.city, 'user_agent', su.user_agent, 'device_type', su.device_type, 'operating_system', su.operating_system, 'origin_details', su.origin_details, 'status_id', su.status_id, 'stage_id', su.stage_id, 'simulation_details', su.simulation_details) order by su.created_at) from simulation_updates su where su.simulation_id = s.id),
    'simulation_consults', (select jsonb_agg(jsonb_build_object(
        'id', c.id, 'created_at', c.created_at, 'status_id', c.status_id, 'is_selected', c.is_selected,
        'financial_institution_id', c.financial_institution_id,
        'financial_institutions', case when cfi.id is not null then jsonb_build_object('id', cfi.id, 'name', cfi.name, 'logo_url', cfi.logo_url) else null end,
        'amortization_type', c.amortization_type, 'installment_value', c.installment_value, 'last_installment_value', c.last_installment_value,
        'requested_value', c.requested_value, 'down_payment_amount', c.down_payment_amount, 'financed_amount', c.financed_amount,
        'installments', c.installments, 'cet_rate', c.cet_rate, 'external_operation_id', c.external_operation_id,
        'simulation_details', c.simulation_details
      ) order by c.is_selected desc nulls last, c.installment_value nulls last)
      from simulation_consults c
      left join financial_institutions cfi on cfi.id::text = c.financial_institution_id::text
      where c.simulation_id = s.id),
    'collateral_home', (select to_jsonb(h) - 'simulation_id' from simulation_collateral_home h where h.simulation_id = s.id limit 1),
    'collateral_vehicle', (select to_jsonb(cv) - 'simulation_id' from simulation_collateral_vehicle cv where cv.simulation_id = s.id limit 1)
  ) into v_result
  from simulations s
  left join partners p on s.partner_id = p.id
  left join product_types pt on s.product_id = pt.id
  left join stage_types st on s.stage_id = st.id
  left join status_types stt on s.status_id = stt.id
  left join financial_institutions fi on s.financial_institution_id = fi.id
  left join result_partner_types rpt on s.result_partner_id = rpt.id
  left join visits v on s.visit_id = v.id
  where s.id = p_simulation_id
    and (v_allowed_partners is null or v_allowed_partners ? '*' or v_allowed_partners ? s.partner_id::text)
    and (v_allowed_products is null or v_allowed_products ? '*' or v_allowed_products ? s.product_id::text);

  -- LGPD: registra quem abriu o detalhe (dados pessoais completos)
  if v_result is not null then
    perform public.log_pii_view('simulation', p_simulation_id);
  end if;

  return v_result;
end;
$$;


ALTER FUNCTION "public"."get_backoffice_simulation_details"("p_simulation_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_simulation_details"("p_simulation_id" "uuid") IS 'Backoffice: Simulações — detalhe de uma simulação (dados, oferta, consultas, histórico em simulation_updates), no escopo do usuário.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_simulations"("p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_search" "text" DEFAULT NULL::"text", "p_partner_ids" integer[] DEFAULT NULL::integer[], "p_product_ids" integer[] DEFAULT NULL::integer[], "p_status" "text"[] DEFAULT NULL::"text"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_result JSONB;
  v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role TEXT;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
  -- [FIX F6]: sem isso, uma chamada direta ao RPC podia pedir qualquer
  -- volume de PII (name/document/phone/email) numa única página.
  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);

  SELECT role, allowed_partners, allowed_products
  INTO v_role, v_allowed_partners, v_allowed_products
  FROM backoffice_users
  WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;

  IF v_role IS NULL THEN RETURN '[]'::jsonb; END IF;

  IF v_role IN ('admin', 'manager') THEN
    v_allowed_partners := '["*"]'::jsonb;
    v_allowed_products := '["*"]'::jsonb;
  END IF;

  WITH paginated_simulations AS (
    SELECT s.id, s.created_at, s.updated_at, s.name, s.document, s.phone, s.email, s.financed_amount, s.installment_value, s.installments, s.down_payment_percentage, s.partner_id, s.product_id, s.status_id, s.stage_id, s.financial_institution_id, p.id AS p_id, p.name AS p_name, p.logo_url AS p_logo_url, pt.id AS pt_id, pt.name AS pt_name, st.id AS st_id, st.name AS st_name, stt.id AS stt_id, stt.name AS stt_name, fi.id AS fi_id, fi.name AS fi_name, fi.logo_url AS fi_logo_url
    FROM simulations s
    LEFT JOIN partners p ON s.partner_id = p.id
    LEFT JOIN product_types pt ON s.product_id = pt.id
    LEFT JOIN stage_types st ON s.stage_id = st.id
    LEFT JOIN status_types stt ON s.status_id = stt.id
    LEFT JOIN financial_institutions fi ON s.financial_institution_id = fi.id
    WHERE (p_search IS NULL OR p_search = '' OR s.name ILIKE '%' || p_search || '%' OR regexp_replace(s.document, '\D', '', 'g') LIKE '%' || regexp_replace(p_search, '\D', '', 'g') || '%')
      AND (p_date_from IS NULL OR s.created_at >= p_date_from)
      AND (p_date_to IS NULL OR s.created_at <= p_date_to)
      AND (p_partner_ids IS NULL OR s.partner_id = ANY(p_partner_ids))
      AND (p_product_ids IS NULL OR s.product_id = ANY(p_product_ids))
      AND (p_status IS NULL OR stt.name = ANY(p_status))
      AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? s.partner_id::TEXT)
      AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? s.product_id::TEXT)
    ORDER BY s.created_at DESC
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_agg(jsonb_build_object(
    'id', ps.id, 'created_at', ps.created_at, 'updated_at', ps.updated_at, 'name', ps.name, 'document', public.mask_document(ps.document), 'phone', public.mask_phone(ps.phone), 'email', public.mask_email(ps.email), 'financed_amount', ps.financed_amount, 'installment_value', ps.installment_value, 'installments', ps.installments, 'down_payment_percentage', ps.down_payment_percentage, 'partner_id', ps.partner_id, 'product_id', ps.product_id, 'status_id', ps.status_id, 'stage_id', ps.stage_id,
    'partners', CASE WHEN ps.p_id IS NOT NULL THEN jsonb_build_object('id', ps.p_id, 'name', ps.p_name, 'logo_url', ps.p_logo_url) ELSE NULL END,
    'product_types', CASE WHEN ps.pt_id IS NOT NULL THEN jsonb_build_object('id', ps.pt_id, 'name', ps.pt_name) ELSE NULL END,
    'stage_types', CASE WHEN ps.st_id IS NOT NULL THEN jsonb_build_object('id', ps.st_id, 'name', ps.st_name) ELSE NULL END,
    'status_types', CASE WHEN ps.stt_id IS NOT NULL THEN jsonb_build_object('id', ps.stt_id, 'name', ps.stt_name) ELSE NULL END,
    'financial_institutions', CASE WHEN ps.fi_id IS NOT NULL THEN jsonb_build_object('id', ps.fi_id, 'name', ps.fi_name, 'logo_url', ps.fi_logo_url) ELSE NULL END,
    'banks', (SELECT jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'logo_url', b.logo_url, 'installments', b.installments, 'installment_value', b.installment_value) ORDER BY (b.id = ps.fi_id) DESC, b.installment_value NULLS LAST, b.id)
      -- Bancos com condição exibida ao cliente, um por banco. O principal vem na frente, com a parcela gravada na simulação; os outros, com a menor parcela
      FROM (
        SELECT DISTINCT ON (cfi.id) cfi.id, cfi.name, cfi.logo_url, c.installments, c.installment_value
        FROM simulation_consults c
        JOIN financial_institutions cfi ON cfi.id = c.financial_institution_id
        WHERE c.simulation_id = ps.id AND c.is_selected
        ORDER BY cfi.id, (cfi.id = ps.fi_id AND c.installment_value = ps.installment_value AND c.installments = ps.installments) DESC NULLS LAST, c.installment_value NULLS LAST
      ) b),
    'simulation_offers', (SELECT jsonb_agg(jsonb_build_object('offer_description', so.offer_description, 'offer_value', so.offer_value, 'event_id', so.event_id, 'event_description', so.event_description, 'event_end_date', so.event_end_date)) FROM simulation_offers so WHERE so.simulation_id = ps.id)
  )) INTO v_result FROM paginated_simulations ps;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;


ALTER FUNCTION "public"."get_backoffice_simulations"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text", "p_partner_ids" integer[], "p_product_ids" integer[], "p_status" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_simulations"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text", "p_partner_ids" integer[], "p_product_ids" integer[], "p_status" "text"[]) IS 'Backoffice: Simulações — lista paginada das simulações, com filtros e os bancos com condição, no escopo de parceiros e produtos do usuário; dados pessoais mascarados.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_user_history"("p_user_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role <> 'admin' then
    return jsonb_build_object('error', 'forbidden');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'action', d.action, 'actor_email', d.actor_email,
             'old_values', d.old_values, 'new_values', d.new_values, 'created_at', d.created_at) order by d.created_at desc)
    from backoffice_user_details d where d.backoffice_user_id = p_user_id), '[]'::jsonb);
end;
$$;


ALTER FUNCTION "public"."get_backoffice_user_history"("p_user_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_user_history"("p_user_id" "uuid") IS 'Backoffice: Usuários — histórico de alterações de um usuário (backoffice_user_details). Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_users_data"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE 
  v_result JSONB;
  v_actor RECORD;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RETURN jsonb_build_object('error', 'forbidden');
  END IF;

  SELECT jsonb_build_object(
    'users', (
      SELECT COALESCE(jsonb_agg(row_to_json(bu)), '[]'::jsonb)
      FROM (SELECT * FROM backoffice_users ORDER BY created_at DESC) bu
    ),
    'domains', (
      SELECT COALESCE(jsonb_agg(d.domain), '[]'::jsonb)
      FROM allowed_email_domains d WHERE d.is_active = true
    ),
    'partners', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)), '[]'::jsonb)
      FROM partners p
    ),
    'products', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name)), '[]'::jsonb)
      FROM product_types pt
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."get_backoffice_users_data"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_users_data"() IS 'Backoffice: Usuários — usuários do backoffice e listas de apoio (parceiros, produtos). Só admin.';


CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date" DEFAULT NULL::"date", "p_origin" "text" DEFAULT 'all'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_actor RECORD;
  v_today DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_current_month DATE := date_trunc('month', v_today)::date;
  v_first_month DATE;
  v_month DATE;
  v_table_start DATE;
  v_chart_start DATE;
  v_chart_end DATE;
  v_rows JSONB;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  -- Regra dos relatórios: qualquer perfil do backoffice. Só totais por país, UF e município, sem IP nem dado pessoal, e as
  -- visitas não têm parceiro nem produto: o viewer vê o mesmo que o admin.
  IF v_actor.role IS NULL THEN
    RETURN NULL;
  END IF;
  -- Origem, como no Funil: all (todas), superbid ou direct (nossa página)
  IF p_origin IS NULL OR p_origin NOT IN ('all', 'superbid', 'direct') THEN
    RAISE EXCEPTION 'invalid_origin';
  END IF;

  SELECT date_trunc('month', min(v.created_at) AT TIME ZONE 'America/Sao_Paulo')::date INTO v_first_month FROM visits v;
  v_first_month := COALESCE(v_first_month, v_current_month);

  -- Mês pedido, sempre entre a primeira visita e o mês atual.
  v_month := date_trunc('month', COALESCE(p_reference_month, v_current_month))::date;
  v_month := GREATEST(LEAST(v_month, v_current_month), v_first_month);
  v_table_start := (v_month - INTERVAL '5 months')::date;

  -- Gráficos: mês inteiro; mês em andamento = últimos 31 dias, contando hoje.
  IF v_month = v_current_month THEN
    v_chart_start := v_today - 30;
    v_chart_end := v_today;
  ELSE
    v_chart_start := v_month;
    v_chart_end := (v_month + INTERVAL '1 month' - INTERVAL '1 day')::date;
  END IF;

  WITH located AS (
    -- "N/A", vazio e IP local = sem localização (null; o relatório mostra "Não identificado").
    SELECT
      CASE WHEN v.country IN ('', 'N/A', 'LOCAL') THEN NULL ELSE v.country END AS country,
      CASE WHEN v.state IN ('', 'N/A', 'Ambiente Local') THEN NULL ELSE v.state END AS state,
      CASE WHEN v.city IN ('', 'N/A', 'Localhost') THEN NULL ELSE v.city END AS city,
      (v.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS visit_day
    FROM visits v
    WHERE v.created_at >= (LEAST(v_table_start, v_chart_start)::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND v.created_at < ((v_month + INTERVAL '1 month')::timestamp AT TIME ZONE 'America/Sao_Paulo')
      -- superbid: a UTM (mantida no login) ou o endereço de onde a visita veio; direct: todo o resto (mesma regra do Funil)
      AND (p_origin = 'all' OR (p_origin = 'superbid') = (
            COALESCE(v.utm_source, '') ~* 'superbid' OR COALESCE(v.origin_url, '') ~* '^https?://([^/?#]+\.)?superbid\.net([/:?#]|$)'))
  ), daily AS (
    SELECT l.country, l.state, l.city, l.visit_day,
      date_trunc('month', l.visit_day)::date AS visit_month, count(*) AS visit_count
    FROM located l
    GROUP BY l.country, l.state, l.city, l.visit_day
  ), grouped AS (
    SELECT d.country, d.state, d.city,
      -- Gráficos: {"AAAA-MM-DD": visitas}, só os dias com visita.
      COALESCE(jsonb_object_agg(d.visit_day, d.visit_count)
        FILTER (WHERE d.visit_day BETWEEN v_chart_start AND v_chart_end), '{}'::jsonb) AS day_counts,
      -- Tabelas: lista de 6 meses, do mais antigo para o mês de referência.
      jsonb_build_array(
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = v_table_start), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '1 month')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '2 months')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '3 months')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '4 months')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = v_month), 0)
      ) AS month_counts
    FROM daily d
    GROUP BY d.country, d.state, d.city
  )
  SELECT jsonb_agg(jsonb_build_object(
    'country', g.country, 'state', g.state, 'city', g.city,
    'day_counts', g.day_counts, 'month_counts', g.month_counts
  )) INTO v_rows FROM grouped g;

  RETURN jsonb_build_object(
    'first_month', v_first_month,
    'current_month', v_current_month,
    'reference_month', v_month,
    'chart_start', v_chart_start,
    'chart_end', v_chart_end,
    'rows', COALESCE(v_rows, '[]'::jsonb)
  );
END;
$$;


ALTER FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date", "p_origin" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date", "p_origin" "text") IS 'Backoffice: Relatórios › Geolocalização — visitas ao site por país, UF e município no mês de referência, com gráficos diários e tabelas de 6 meses, filtradas pela origem (todas, Superbid ou nossa página, como no Funil). Qualquer perfil do backoffice, como os outros relatórios; só totais.';


CREATE OR REPLACE FUNCTION public.get_customer_simulations(p_entity_id text, p_products integer[], p_tab text, p_page integer, p_page_size integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- Abas, na ordem da tela: sem p_tab, abre na primeira que tem alguma simulação
  c_tabs constant text[] := array['published', 'active', 'expired', 'closed', 'all'];
  v_size integer := least(greatest(coalesce(p_page_size, 24), 1), 100);
  v_result jsonb;
begin
  if nullif(p_entity_id, '') is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_entity');
  end if;

  with simulation_items as (
    select s.id, s.created_at, s.product_id, s.status_id, so.id as offer_row_id, so.offer_id, so.offer_available,
           -- Regra e selo com que a simulação foi feita, gravados nela: a rota pode mudar ou ficar inativa depois
           s.raw_payload->'rules' as rules,
           nullif(s.raw_payload->'page_configs'->'offer_panel'->'partner'->>'label', '') as partner_label,
           nullif(s.raw_payload->'page_configs'->'offer_panel'->'partner'->>'name', '') as partner_name,
           today_route.fees_valid_from
      from public.simulations s
      left join public.simulation_offers so on so.simulation_id = s.id
      -- Única leitura da rota de hoje, só do cartão: a vigência das tarifas compara a simulação com a tabela que vale agora.
      -- Mesma ordem da orchestrator (EVENT > SELLER > PRODUCT > SUBCATEGORY > CATEGORY), só do parceiro
      -- da simulação e do tipo de pessoa do cliente (PF ou PJ; PF+PJ serve para os dois)
      left join lateral (
        select oc.rules->>'payment_fees_valid_from' as fees_valid_from
          from public.orchestrator_configs oc
         where s.product_id = 8
           and oc.is_active
           and oc.partner_id = s.partner_id
           and oc.entity_type in ('PF+PJ', case when s.entity_type in ('J', 'PJ') then 'PJ' else 'PF' end)
           and ((oc.config_type = 'EVENT' and oc.lookup_id::text = so.event_id)
             or (oc.config_type = 'SELLER' and oc.lookup_id::text = so.seller_id)
             or (oc.config_type = 'PRODUCT' and oc.lookup_id = s.product_id)
             or (oc.config_type = 'SUBCATEGORY' and oc.lookup_id = so.subcategory_id)
             or (oc.config_type = 'CATEGORY' and oc.lookup_id = so.category_id))
         order by array_position(array['EVENT', 'SELLER', 'PRODUCT', 'SUBCATEGORY', 'CATEGORY'], oc.config_type), oc.id
         limit 1
      ) today_route on true
     where s.entity_id = p_entity_id
  ),
  -- Consultas de seguro (9, 10), que não gravam simulação, com a regra e o selo gravados na visita. A ida ao site do parceiro
  -- (REDIRECT_PARTNER_PAGE) atualiza a mesma linha da consulta: é sempre um item por consulta
  redirect_items as (
    select vu.id, vu.created_at, vu.product_id, vu.raw_payload->'rules' as rules,
           nullif(vu.raw_payload->'page_configs'->'offer_panel'->'partner'->>'label', '') as partner_label,
           nullif(vu.raw_payload->'page_configs'->'offer_panel'->'partner'->>'name', '') as partner_name
      from public.visit_updates vu
      join public.visit_entities ve on ve.visit_id = vu.visit_id
     where ve.entity_id = p_entity_id
       and (vu.action_description = 'REDIRECT_PARTNER_PAGE'
            or (vu.product_id in (9, 10) and vu.action in ('CONSULT', 'REDIRECT', 'CONTACT')))
  ),
  -- expired: passou a validade gravada (sem validade, não expira); outdated: cartão simulado antes da vigência das tarifas de hoje
  dated as (
    select x.*,
           case when x.rules->>'simulation_validity_days' ~ '^[0-9]{1,6}$' and (x.rules->>'simulation_validity_days')::integer > 0
                then x.created_at < now() - (x.rules->>'simulation_validity_days')::integer * interval '24 hours'
                else false end as expired,
           case when x.fees_valid_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
                then x.created_at < x.fees_valid_from::date::timestamp at time zone 'America/Sao_Paulo'
                else false end as outdated
      from (
        select false as is_redirect, i.id, i.created_at, i.product_id, i.status_id, i.offer_row_id, i.offer_id, i.offer_available, i.rules, i.partner_label, i.partner_name, i.fees_valid_from from simulation_items i
        union all
        select true, i.id, i.created_at, i.product_id, null, null, null, null, i.rules, i.partner_label, i.partner_name, null from redirect_items i
      ) x
  ),
  -- Aba de cada uma, pelo produto: seguro (9, 10); crédito (6, 7); cartão (8) e financiamento (os demais).
  -- Encerrada (lote fora de negócio) vem antes de expirada.
  -- Crédito expirado não aparece nem conta: sem lote, não há o que mostrar. A validade só vale para o que não foi enviado
  -- ao banco: sem status, 0 pendente envio, 8 falha, 9 com ofertas e 10 sem ofertas.
  -- Seguro expirado também não aparece nem conta: não tem valor nem lote para rever
  items as materialized (
    select d.*,
           case when d.is_redirect or d.product_id in (9, 10) then 'all'
                when d.product_id in (6, 7) then 'active'
                when d.offer_available is false then 'closed'
                when case when d.product_id = 8 then d.outdated else d.expired end then 'expired'
                else 'published' end as tab
      from dated d
     where not (d.product_id in (6, 7) and not d.is_redirect and d.expired and coalesce(d.status_id, 0) in (0, 8, 9, 10))
       and not ((d.is_redirect or coalesce(d.product_id, 0) in (9, 10)) and d.expired)
  ),
  -- Quantidade de cada produto e aba. current: as vigentes, a conta do botão da home
  counts as (
    select coalesce(jsonb_agg(jsonb_build_object('product_id', c.product_id, 'tab', c.tab, 'total', c.total, 'current', c.current_total)
                              order by c.product_id, array_position(c_tabs, c.tab)), '[]'::jsonb) as list
      from (
        select i.product_id, i.tab, count(*) as total,
               count(*) filter (where i.tab = 'active' or (not i.expired and (i.tab = 'published' or i.is_redirect))) as current_total
          from items i
         group by i.product_id, i.tab
      ) c
  ),
  chosen as (
    select case when p_tab = any (c_tabs) then p_tab
                else (select i.tab from items i where i.product_id = any (p_products) order by array_position(c_tabs, i.tab) limit 1) end as tab
  ),
  filtered as (
    select i.* from items i, chosen c where i.product_id = any (p_products) and i.tab = c.tab
  ),
  -- Página pedida; depois da última, fica na última
  pager as (
    select t.total, least(greatest(coalesce(p_page, 1), 1), greatest(ceil(t.total / v_size::numeric)::integer, 1)) as page
      from (select count(*) as total from filtered) t
  ),
  paged as materialized (
    select f.* from filtered f
     order by f.created_at desc, f.id desc, f.offer_row_id
     limit v_size offset (select (g.page - 1) * v_size from pager g)
  ),
  -- Dados do card, só das simulações da página
  simulation_rows as (
    select s.created_at, s.id, i.offer_row_id,
           jsonb_build_object(
             'id', s.id,
             'created_at', s.created_at,
             'product_id', s.product_id,
             'product_name', pt.name,
             'partner_id', s.partner_id,
             'partner_name', p.name,
             'status_id', s.status_id,
             'status_name', st.name,
             'stage_id', s.stage_id,
             'financial_institution', case when fi.id is not null
               then jsonb_build_object('id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url) end,
             'requested_value', s.requested_value,
             'financed_amount', s.financed_amount,
             'down_payment_amount', s.down_payment_amount,
             'down_payment_percentage', s.down_payment_percentage,
             'installments', s.installments,
             'installment_value', s.installment_value,
             'last_installment_value', s.last_installment_value,
             'cet_rate', coalesce(s.cet_rate, main.taxa_mensal),
             'taxa_anual', main.taxa_anual,
             'regime', main.regime,
             'indexador', main.indexador,
             'tabela', main.tabela,
             'produto', main.produto,
             'id_produto', main.id_produto,
             'amortization_type', s.amortization_type,
             'whatsapp', coalesce(nullif(s.raw_payload->'integration_details'->>'urlWhatsApp', ''),
                                  nullif(s.raw_payload->'integration_details'->>'whatsapp_number', '')),
             -- Protocolo da FlowCredi (processoId), só do que foi enviado: vai na mensagem do WhatsApp. Outro parceiro: nulo
             'protocol', case when s.product_id in (1, 6, 7) and coalesce(s.status_id, 0) not in (0, 8, 9, 10)
               then nullif(s.external_operation_id, '') end,
             'partnership', case when i.partner_name is not null
               then jsonb_build_object('label', i.partner_label, 'name', i.partner_name) end,
             'has_detail', coalesce(jsonb_array_length(cond.banks), 0) > 0,
             'banks', coalesce(cond.banks, '[]'::jsonb),
             'bank_responses', coalesce(resp.items, '[]'::jsonb),
             'installment_options', coalesce(card.options, '[]'::jsonb),
             'credit', credit.info,
             'offer', case when so.id is not null then jsonb_build_object(
               'offer_id', so.offer_id,
               'offer_description', so.offer_description,
               'offer_detailed_description', so.offer_details->>'offer_detailed_description',
               'category', so.offer_details->>'category',
               'subcategory', so.offer_details->>'subcategory',
               'offer_value', so.offer_value,
               'offer_current_value', so.offer_current_value,
               'offer_available', so.offer_available,
               'offer_checked_at', so.offer_checked_at,
               'event_description', so.event_description,
               'event_end_date', so.event_end_date,
               'offer_type_id', so.offer_details->'offer_type_id',
               'is_shopping', so.offer_details->'is_shopping',
               'lot_number', so.offer_details->'lot_number',
               'price_formatted', so.offer_details->>'price_formatted',
               'system_metric', so.offer_details->>'system_metric',
               'offer_status_sold', so.offer_details->'offer_status_sold',
               'location', so.offer_details->'location',
               'photos', coalesce(so.offer_details->'photos', '[]'::jsonb),
               'event', jsonb_build_object(
                 'event_end_date', so.event_end_date,
                 'modality_id', so.event_details->'modality_id',
                 'modality_desc', so.event_details->>'modality_desc'
               ),
               'seller', jsonb_build_object('trade_name', coalesce(so.trade_name, so.legal_name))
             ) end,
             'rules', jsonb_build_object(
               'simulation_validity_days', i.rules->'simulation_validity_days',
               'payment_fees_valid_from', i.fees_valid_from,
               'default_installments', i.rules->'default_installments'
             )
           ) as row_data
      from paged i
      join public.simulations s on s.id = i.id
      left join public.simulation_offers so on so.id = i.offer_row_id
      left join public.product_types pt on pt.id = s.product_id
      left join public.partners p on p.id = s.partner_id
      left join public.status_types st on st.id = s.status_id
      left join public.financial_institutions fi on fi.id = s.financial_institution_id
      -- Condições da última simulação gravada (FlowCredi). Financiamento: uma por banco, a exibida ao cliente (is_selected).
      -- Crédito (6 e 7): todas as exibidas; são opções da própria FlowCredi, com o mesmo nome de banco. chosen: a que o
      -- cliente marcou no passo de ofertas ao continuar.
      -- Condição com visivel = false nunca aparece.
      left join lateral (
        select jsonb_agg(c.b order by (c.b->>'is_selected')::boolean desc, (c.b->>'installment_value')::numeric) as banks
          from (
            select distinct on (case when s.product_id in (6, 7) then sc.id::text else sc.simulation_details->>'financial_institution_name' end)
                   jsonb_build_object(
                     'consult_id', sc.id,
                     'bank', sc.simulation_details->>'financial_institution_name',
                     'logo', sc.simulation_details->'details'->>'logoUrl',
                     'is_selected', coalesce(sc.is_selected, false),
                     'chosen', coalesce(sc.simulation_details->>'chosen', '') = 'true',
                     'installments', sc.installments,
                     'installment_value', sc.installment_value,
                     'last_installment_value', sc.last_installment_value,
                     'financed_amount', sc.financed_amount,
                     'taxa_mensal', nullif(sc.simulation_details->'details'->>'taxaJurosMensal', '')::numeric,
                     'taxa_anual', nullif(sc.simulation_details->'details'->>'taxaJurosAnual', '')::numeric,
                     'cet', nullif(sc.simulation_details->'details'->>'cet', '')::numeric,
                     'regime', sc.simulation_details->'details'->>'interestRegime',
                     'indexador', sc.simulation_details->'details'->>'rateIndexer',
                     'tabela', sc.simulation_details->'details'->>'tabela',
                     'id_produto', sc.simulation_details->'details'->>'idProduto',
                     'produto', sc.simulation_details->'details'->>'produto'
                   ) as b
              from public.simulation_consults sc
             where sc.simulation_id = s.id
               and sc.installment_value is not null
               and sc.simulation_details->>'financial_institution_name' is not null
               and sc.simulation_details ? 'details'
               and sc.simulation_details->'details'->>'visivel' is distinct from 'false'
               and (s.product_id not in (6, 7) or sc.is_selected)
               and sc.created_at = (select max(c2.created_at) from public.simulation_consults c2
                                     where c2.simulation_id = s.id and c2.simulation_details ? 'details')
             order by case when s.product_id in (6, 7) then sc.id::text else sc.simulation_details->>'financial_institution_name' end,
                      sc.is_selected desc nulls last,
                      sc.installments desc nulls last, nullif(sc.simulation_details->'details'->>'taxaJurosAnual', '')::numeric
          ) c
      ) cond on true
      -- Condição principal: a que ficou em simulations; depois do envio (sem os detalhes), a primeira da lista
      left join lateral (
        select coalesce(nullif(d->>'taxaJurosMensal', ''), cond.banks->0->>'taxa_mensal')::numeric as taxa_mensal,
               coalesce(nullif(d->>'taxaJurosAnual', ''), cond.banks->0->>'taxa_anual')::numeric as taxa_anual,
               coalesce(d->>'interestRegime', cond.banks->0->>'regime') as regime,
               coalesce(d->>'rateIndexer', cond.banks->0->>'indexador') as indexador,
               coalesce(d->>'tabela', cond.banks->0->>'tabela') as tabela,
               coalesce(d->>'produto', cond.banks->0->>'produto') as produto,
               coalesce(d->>'idProduto', cond.banks->0->>'id_produto') as id_produto
          from (select s.simulation_details->'details' as d) x
      ) main on true
      -- Resposta de cada banco à proposta enviada (webhook da FlowCredi): só nome, logo e status, nunca o motivo.
      -- Logo: pelo de-para de bancos do parceiro (código do banco; sem ele, o nome)
      left join lateral (
        select jsonb_agg(jsonb_build_object(
                 'bank', b->>'bankName',
                 'logo', lg.logo_url,
                 'status_id', rt.status_id,
                 'status_name', bst.name
               ) order by b->>'bankName') as items
          from (
            select su.simulation_details->'banks' as banks
              from public.simulation_updates su
             where su.simulation_id = s.id
               and jsonb_typeof(su.simulation_details->'banks') = 'array'
             order by su.created_at desc
             limit 1
          ) u
          cross join lateral jsonb_array_elements(u.banks) b
          left join public.result_partner_types rt on rt.partner_id = s.partner_id and rt.description = b->>'status'
          left join public.status_types bst on bst.id = rt.status_id
          left join lateral (
            select fr.logo_url
              from public.financial_institution_partners m
              join public.financial_institutions fr on fr.id = m.financial_institution_id
             where m.partner_id = s.partner_id
               and public.normalize_partner_description(m.description)
                 = public.normalize_partner_description(coalesce(nullif(b->>'bankCode', ''), b->>'bankName'))
               and m.is_active and fr.is_active
             limit 1
          ) lg on true
         where nullif(b->>'bankName', '') is not null
      ) resp on true
      -- Cartão: todas as parcelas gravadas na última simulação (1x, 3x, 6x…), com o valor daquele dia
      left join lateral (
        select jsonb_agg(jsonb_build_object('installments', sc.installments, 'installment_value', sc.installment_value, 'fee_percent', nullif(sc.simulation_details->>'fee_percent', '')::numeric) order by sc.installments) as options
          from public.simulation_consults sc
         where s.product_id = 8
           and sc.simulation_id = s.id
           and sc.installments is not null
           and sc.installment_value is not null
           and sc.created_at = (select max(c2.created_at) from public.simulation_consults c2 where c2.simulation_id = s.id)
      ) card on true
      -- Crédito (6 home equity, 7 car equity): o valor que o cliente pediu e a garantia que informou.
      -- A placa sai mascarada (ABC••23); CEP e banco do saldo devedor não saem
      left join lateral (
        select jsonb_build_object(
                 'requested_credit', case when jsonb_typeof(s.raw_payload->'simulation_details'->'requested_value') = 'number'
                   then (s.raw_payload->'simulation_details'->>'requested_value')::numeric else s.financed_amount end,
                 'property_type', h.real_estate_type,
                 'property_city', h.city,
                 'property_state', h.state,
                 'vehicle_year', v.manufacture_year,
                 'vehicle_state', v.licensing_state,
                 'vehicle_plate', case when length(v.plate) = 7 then left(v.plate, 3) || '••' || right(v.plate, 2) end,
                 'vehicle_own', case when v.kinship_degree is not null then v.kinship_degree = 'SELF' end,
                 'asset_value', coalesce(h.estimated_value, v.declared_value),
                 'debt_free', coalesce(h.is_debt_free, v.is_debt_free),
                 'debt_amount', coalesce(h.debt_amount, v.debt_amount)
               ) as info
          from (select 1) x
          left join lateral (
            select ch.real_estate_type, ch.city, ch.state, ch.estimated_value, ch.is_debt_free, ch.debt_amount
              from public.simulation_collateral_home ch
             where s.product_id = 6 and ch.simulation_id = s.id
             order by ch.created_at desc
             limit 1
          ) h on true
          left join lateral (
            select regexp_replace(cv.license_plate, '[^A-Za-z0-9]', '', 'g') as plate, cv.manufacture_year, cv.licensing_state,
                   cv.kinship_degree, cv.declared_value, cv.is_debt_free, cv.debt_amount
              from public.simulation_collateral_vehicle cv
             where s.product_id = 7 and cv.simulation_id = s.id
             order by cv.created_at desc
             limit 1
          ) v on true
         where s.product_id in (6, 7)
      ) credit on true
     where not i.is_redirect
  ),
  -- Dados do card das consultas de seguro da página. redirected: a pessoa foi ao site do parceiro
  redirect_rows as (
    select vu.created_at, vu.id,
           jsonb_build_object(
             'id', vu.id,
             'created_at', vu.created_at,
             'product_id', vu.product_id,
             'product_name', pt.name,
             'partner_id', vu.partner_id,
             'partner_name', p.name,
             'page_url', split_part(regexp_replace(vu.origin_url, '^https?://[^/]+', ''), '?', 1),
             'redirected', coalesce(vu.action_description = 'REDIRECT_PARTNER_PAGE', false),
             'whatsapp', coalesce(nullif(vu.raw_payload->'integration_details'->>'urlWhatsApp', ''),
                                  nullif(vu.raw_payload->'integration_details'->>'whatsapp_number', '')),
             'partnership', case when i.partner_name is not null
               then jsonb_build_object('label', i.partner_label, 'name', i.partner_name) end
           ) as row_data
      from paged i
      join public.visit_updates vu on vu.id = i.id
      left join public.product_types pt on pt.id = vu.product_id
      left join public.partners p on p.id = vu.partner_id
     where i.is_redirect
  )
  select jsonb_build_object(
           'ok', true,
           'counts', (select list from counts),
           -- Lotes que ainda podem mudar (true ou nulo), de todas as simulações: a sbx-simulation-query confere na Superbid
           'pending_offers', (select coalesce(jsonb_agg(distinct i.offer_id), '[]'::jsonb) from items i
                               where nullif(i.offer_id, '') is not null and i.offer_available is not false),
           'tab', (select tab from chosen),
           'page', (select page from pager),
           'page_size', v_size,
           'total', (select total from pager),
           -- Selo "Parceria com:" do alto da tela: só quando todas as simulações da aba, em todas as páginas, têm o mesmo.
           -- Com selos diferentes (ou alguma sem selo) vem nulo, e cada card mostra o seu
           'partnership', (
             select case when count(*) = 1 and max(b.partner_name) is not null
                         then jsonb_build_object('label', max(b.partner_label), 'name', max(b.partner_name)) end
               from (select distinct i.partner_label, i.partner_name
                       from filtered i) b),
           'simulations', (select coalesce(jsonb_agg(r.row_data order by r.created_at desc, r.id desc, r.offer_row_id), '[]'::jsonb) from simulation_rows r),
           'partner_redirects', (select coalesce(jsonb_agg(r.row_data order by r.created_at desc, r.id desc), '[]'::jsonb) from redirect_rows r))
    into v_result;

  return v_result;
exception when others then
  return jsonb_build_object('ok', false, 'error', 'database_error');
end;
$function$;


ALTER FUNCTION "public"."get_customer_simulations"("p_entity_id" "text", "p_products" integer[], "p_tab" "text", "p_page" integer, "p_page_size" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_customer_simulations"("p_entity_id" "text", "p_products" integer[], "p_tab" "text", "p_page" integer, "p_page_size" integer) IS 'Jornada: Simulações do cliente (/produtos/simulacoes) — uma página das simulações do usuário da sessão (entity_id), dos produtos e da aba pedidos (sem aba: a primeira com simulação), com produto, parceiro, status, valores, a condição exibida de cada banco (taxa, CET, regime e índice; no crédito, todas as opções e a que o cliente marcou), a resposta de cada banco à proposta com o logo, as parcelas gravadas do cartão, o lote (no mesmo formato do card de ofertas: fotos, local, lote, modalidade, vendedor), o valor pedido e a garantia no crédito (placa mascarada, sem CEP) e, do histórico da própria simulação (raw_payload), a validade, a Parcela Padrão, o WhatsApp e o selo de parceria, mesmo que a rota tenha mudado ou esteja inativa, o protocolo da solicitação enviada à FlowCredi; da rota de hoje, só a vigência das tarifas do cartão (payment_fees_valid_from). Traz também as consultas de seguro (com ou sem ida ao site do parceiro), com o WhatsApp e o selo gravados na visita, e o selo da aba, só quando é o mesmo em todas as simulações dela. Crédito expirado e não enviado ao banco e seguro expirado não aparecem nem contam. Traz sempre a quantidade de cada produto e aba e as vigentes; sem produtos, só as quantidades e os lotes a conferir. Só db_edge_worker (sbx-simulation-query).';



CREATE OR REPLACE FUNCTION "public"."get_dashboard_contact_count"("p_start" timestamp with time zone, "p_end" timestamp with time zone) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE 
  v_count INT;
  v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role TEXT;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
  SELECT role, allowed_partners, allowed_products INTO v_role, v_allowed_partners, v_allowed_products FROM backoffice_users WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;
  IF v_role IS NULL THEN RETURN 0; END IF;
  IF v_role IN ('admin', 'manager') THEN v_allowed_partners := '["*"]'::jsonb; v_allowed_products := '["*"]'::jsonb; END IF;

  SELECT COUNT(DISTINCT v.id) INTO v_count FROM visits v JOIN visit_updates vu ON v.id = vu.visit_id
  WHERE vu.action = 'CONTACT' AND v.created_at >= p_start AND v.created_at <= p_end
    AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? vu.partner_id::TEXT)
    AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? vu.product_id::TEXT);
  RETURN COALESCE(v_count, 0);
END;
$$;


ALTER FUNCTION "public"."get_dashboard_contact_count"("p_start" timestamp with time zone, "p_end" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_dashboard_contact_count"("p_start" timestamp with time zone, "p_end" timestamp with time zone) IS 'Backoffice: Início — quantidade de contatos no período, no escopo do usuário.';


CREATE OR REPLACE FUNCTION "public"."get_dashboard_simulations_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone, "p_partner_ids" integer[] DEFAULT NULL::integer[], "p_product_ids" integer[] DEFAULT NULL::integer[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE 
  v_result JSONB;
  v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role TEXT;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
  SELECT role, allowed_partners, allowed_products INTO v_role, v_allowed_partners, v_allowed_products FROM backoffice_users WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;
  IF v_role IS NULL THEN RETURN '[]'::jsonb; END IF;
  IF v_role IN ('admin', 'manager') THEN v_allowed_partners := '["*"]'::jsonb; v_allowed_products := '["*"]'::jsonb; END IF;

  SELECT jsonb_agg(jsonb_build_object(
      'id', s.id, 'financed_amount', s.financed_amount, 'document', public.document_fingerprint(s.document), 'created_at', s.created_at,
      'partner_id', s.partner_id, 'product_id', s.product_id,
      'status_types', CASE WHEN stt.id IS NOT NULL THEN jsonb_build_object('name', stt.name) ELSE NULL END,
      'partners', CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('name', p.name) ELSE NULL END,
      'product_types', CASE WHEN pt.id IS NOT NULL THEN jsonb_build_object('name', pt.name) ELSE NULL END
  )) INTO v_result FROM simulations s
  LEFT JOIN status_types stt ON s.status_id = stt.id LEFT JOIN partners p ON s.partner_id = p.id LEFT JOIN product_types pt ON s.product_id = pt.id
  WHERE s.created_at >= p_start AND s.created_at <= p_end
    AND (p_partner_ids IS NULL OR s.partner_id = ANY(p_partner_ids)) AND (p_product_ids IS NULL OR s.product_id = ANY(p_product_ids))
    AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? s.partner_id::TEXT)
    AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? s.product_id::TEXT)
  LIMIT 5000;
  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;


ALTER FUNCTION "public"."get_dashboard_simulations_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_dashboard_simulations_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[]) IS 'Backoffice: Início — simulações do período para os gráficos do painel, no escopo do usuário.';


CREATE OR REPLACE FUNCTION "public"."get_dashboard_visits_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_result JSONB;
  v_caller_email TEXT := case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end;
  v_role TEXT;
  v_allowed_partners JSONB;
  v_allowed_products JSONB;
BEGIN
  SELECT role, allowed_partners, allowed_products INTO v_role, v_allowed_partners, v_allowed_products
  FROM backoffice_users WHERE LOWER(email) = LOWER(v_caller_email) AND is_active = true;
  IF v_role IS NULL THEN RETURN '[]'::jsonb; END IF;
  IF v_role IN ('admin', 'manager') THEN v_allowed_partners := '["*"]'::jsonb; v_allowed_products := '["*"]'::jsonb; END IF;

  SELECT jsonb_agg(jsonb_build_object(
      'id', v.id, 'action', v.action, 'utm_source', v.utm_source, 'created_at', v.created_at, 'ip_address', v.ip_address,
      'visit_entities', (SELECT jsonb_agg(jsonb_build_object('document', public.document_fingerprint(ve.document))) FROM visit_entities ve WHERE ve.visit_id = v.id),
      -- [FIX F2]: mesmo filtro de escopo aplicado aqui dentro, não só no EXISTS do WHERE externo.
      'visit_updates', (
        SELECT jsonb_agg(jsonb_build_object('id', vu.id, 'partner_id', vu.partner_id, 'product_id', vu.product_id, 'action', vu.action))
        FROM visit_updates vu
        WHERE vu.visit_id = v.id
          AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR v_allowed_partners ? vu.partner_id::TEXT)
          AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR v_allowed_products ? vu.product_id::TEXT)
      )
  )) INTO v_result FROM visits v
  WHERE v.created_at >= p_start AND v.created_at <= p_end
  AND (v_allowed_partners IS NULL OR v_allowed_partners ? '*' OR EXISTS (SELECT 1 FROM visit_updates vu2 WHERE vu2.visit_id = v.id AND v_allowed_partners ? vu2.partner_id::TEXT))
  AND (v_allowed_products IS NULL OR v_allowed_products ? '*' OR EXISTS (SELECT 1 FROM visit_updates vu3 WHERE vu3.visit_id = v.id AND v_allowed_products ? vu3.product_id::TEXT))
  LIMIT 10000;
  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;


ALTER FUNCTION "public"."get_dashboard_visits_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_dashboard_visits_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone) IS 'Backoffice: Início — visitas do período para os gráficos do painel, no escopo do usuário.';


CREATE OR REPLACE FUNCTION "public"."get_profession_types"()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('name', p.name, 'synonyms', p.synonyms, 'is_featured', p.is_featured)
                     order by p.is_featured desc, p.name)
      from public.profession_types p
     where p.is_active), '[]'::jsonb);
end;
$function$;


ALTER FUNCTION "public"."get_profession_types"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_profession_types"() IS 'Jornada: profissões ativas, com os sinônimos, para as sugestões do campo Profissão do Car Equity; as que aparecem primeiro vêm no começo. Só db_edge_worker.';


CREATE OR REPLACE FUNCTION "public"."get_screening_config"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object(
    'ok', true,
    'role', v_actor.role,
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'search_key', s.search_key, 'name', s.name, 'offer_filter', s.offer_filter,
        'financing_keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc where oc.home_key = s.search_key and nullif(btrim(oc.offer_query_keyword), '') is not null), 'max_age_years', s.max_age_years,
        'max_mileage_km', s.max_mileage_km, 'min_offer_value', s.min_offer_value, 'fipe_vehicle_type', s.fipe_vehicle_type, 'min_fipe_percent', s.min_fipe_percent,
        'max_damaged_items', s.max_damaged_items, 'exclude_bad_engine', s.exclude_bad_engine,
        'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids),
        'allowed_channel_ids', to_jsonb(s.allowed_channel_ids), 'allow_no_channel', s.allow_no_channel, 'alert_terms', to_jsonb(s.alert_terms), 'exclusion_terms', to_jsonb(s.exclusion_terms),
        'max_capital_distance_km', s.max_capital_distance_km, 'is_active', s.is_active,
        'updated_at', s.updated_at, 'updated_by', s.updated_by,
        'managers', coalesce((select jsonb_agg(jsonb_build_object(
            'id', m.id, 'manager_id', m.manager_id, 'manager_name', m.manager_name, 'is_active', m.is_active,
            'updated_at', m.updated_at, 'updated_by', coalesce(m.updated_by, m.created_by))
            order by m.manager_name nulls last, m.manager_id)
          from public.screening_managers m where m.search_id = s.id), '[]'::jsonb),
        'blocked_sellers', coalesce((select jsonb_agg(jsonb_build_object(
            'id', b.id, 'seller_id', b.seller_id, 'seller_name', b.seller_name, 'reason', b.reason,
            'is_active', b.is_active, 'updated_at', b.updated_at, 'updated_by', coalesce(b.updated_by, b.created_by))
            order by b.seller_name nulls last, b.seller_id)
          from public.screening_blocked_sellers b where b.search_id = s.id), '[]'::jsonb)
      ) order by s.name)
      from public.screening_searches s), '[]'::jsonb)
  );
end;
$$;


ALTER FUNCTION "public"."get_screening_config"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_config"() IS 'Screening: buscas (com agentes e vendedores bloqueados).';



CREATE OR REPLACE FUNCTION "public"."get_screening_daily_digest"(p_run_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_run public.screening_runs%rowtype;
  v_dow smallint;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;
  -- Dia da semana da execução no fuso de Brasília (ISO): o cálculo fica aqui para a edge não errar o fuso
  v_dow := extract(isodow from (v_run.started_at at time zone 'America/Sao_Paulo'))::smallint;
  return jsonb_build_object(
    'ok', true,
    'run_id', v_run.id,
    'started_at', v_run.started_at,
    'generated_at', now(),
    'run', jsonb_build_object(
      'status', v_run.status,
      'mode', v_run.mode,
      'started_at', v_run.started_at,
      'finished_at', v_run.finished_at,
      'error_message', v_run.error_message,
      'found', coalesce((v_run.counts->>'found')::integer, 0),
      'changes', coalesce((v_run.counts->>'new_offers')::integer, 0) + coalesce((v_run.counts->>'enabled')::integer, 0)
               + coalesce((v_run.counts->>'enabled_error')::integer, 0) + coalesce((v_run.counts->>'disabled')::integer, 0)
               + coalesce((v_run.counts->>'reopened')::integer, 0) + coalesce((v_run.counts->>'excluded')::integer, 0)
               + coalesce((v_run.counts->>'preselected')::integer, 0)),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id,
               'email', lower(r.email),
               'name', r.name,
               'alerts', r.email_alerts,
               'search_ids', to_jsonb(r.search_ids),
               'send_days', to_jsonb(r.send_days),
               'send_today', v_dow = any (r.send_days),
               'since', coalesce(r.last_digest_sent_at, v_run.started_at)) order by lower(r.email))
        from public.screening_recipients r
       where r.is_active and r.email_alerts <> '{}'::jsonb), '[]'::jsonb)
  );
end;
$function$;


ALTER FUNCTION "public"."get_screening_daily_digest"("p_run_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_daily_digest"("p_run_id" "uuid") IS 'Screening: E-mail diário, só db_edge_worker: { ok, run_id, started_at, generated_at, run{…}, recipients[{kind, id, ids[], email, name, alerts, search_ids, send_days, send_today, since}] }. Entram usuários ativos com email_enabled e destinatários ativos, com algum alerta; mesmo e-mail = uma entrada.';



CREATE OR REPLACE FUNCTION "public"."get_screening_digest_sections"("p_run_id" "uuid", "p_since" timestamp with time zone, "p_search_ids" "uuid"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_since timestamptz;
begin
  if not exists (select 1 from public.screening_runs where id = p_run_id) then
    return jsonb_build_object('ok', false, 'error', 'run_not_found');
  end if;
  v_since := coalesce(p_since, (select started_at from public.screening_runs where id = p_run_id));
  return jsonb_build_object('ok', true, 'since', v_since, 'searches', coalesce((
    select jsonb_agg(jsonb_build_object(
      'search_key', s.search_key,
      'name', s.name,
      'new_preselected', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at >= v_since
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      'new_preselected_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'preselected' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and o.first_seen_at >= v_since),
      'open_preselected', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'preselected' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and o.first_seen_at < v_since
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      'open_preselected_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'preselected' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and o.first_seen_at < v_since),
      'new_excluded', coalesce((
        select jsonb_object_agg(r.reason, r.n) from (
          select unnest(o.exclusion_reasons) as reason, count(*) as n
            from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since
           group by 1) r), '{}'::jsonb),
      'new_excluded_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since),
      'excluded_sample', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'excluded' and o.data_complete
             and o.first_seen_at >= v_since
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      -- Habilitados novos: Habilitado hoje e com registro de habilitação na janela (conta uma vez)
      'enabled_new', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
             and exists (select 1 from public.screening_offer_updates up
                          where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      'enabled_new_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           and exists (select 1 from public.screening_offer_updates up
                        where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)),
      -- Habilitados com erro: a lista inteira de hoje (abertos), com o "Falta: …" no card
      'enabled_error', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      'enabled_error_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())),
      'enabled_all', coalesce((
        select jsonb_agg(c.card order by c.v desc nulls last) from (
          select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
           where o.search_id = s.id and o.status = 'enabled' and o.data_complete
             and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
           order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
      'enabled_all_total', (
        select count(*) from public.screening_offers o
         where o.search_id = s.id and o.status = 'enabled' and o.data_complete
           and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now()))
    ) order by s.name)
    from public.screening_searches s
    where s.is_active and (cardinality(coalesce(p_search_ids, '{}')) = 0 or s.id = any (p_search_ids))), '[]'::jsonb));
end;
$$;


ALTER FUNCTION "public"."get_screening_digest_sections"("p_run_id" "uuid", "p_since" timestamp with time zone, "p_search_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_digest_sections"("p_run_id" "uuid", "p_since" timestamp with time zone, "p_search_ids" "uuid"[]) IS 'Screening: E-mail diário, só db_edge_worker: seções de uma janela (since) por busca ativa (p_search_ids vazio = todas): pré-selecionados novos e antigos, novos fora dos filtros (por motivo e cards), Habilitados novos, com erro e todos. Até 500 cards por lista (opção Todos); totais em *_total.';



CREATE OR REPLACE FUNCTION "public"."get_screening_enabled_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_skip_ids" bigint[] DEFAULT '{}'::bigint[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_run public.screening_runs%rowtype;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  return jsonb_build_object('ok', true, 'offer_ids', coalesce((
    select jsonb_agg(o.offer_id order by o.offer_id)
      from public.screening_offers o
     where o.search_id = p_search_id and o.status in ('enabled', 'enabled_error')
       and o.closed_at is null and o.hidden_at is null
       and not (o.offer_id = any (coalesce(p_skip_ids, '{}')))), '[]'::jsonb));
end;
$$;


ALTER FUNCTION "public"."get_screening_enabled_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_skip_ids" bigint[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_enabled_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_skip_ids" bigint[]) IS 'Screening: lotes Habilitados da busca para conferir a palavra de financiamento na execução.';


CREATE OR REPLACE FUNCTION "public"."get_screening_exclusion_reasons"("p_search_id" "uuid", "p_manager_id" bigint, "p_seller_id" "text", "p_manufacture_year" integer, "p_model_year" integer, "p_subcategory_id" integer, "p_text" "text" DEFAULT NULL::"text", "p_offer_value" numeric DEFAULT NULL::numeric, "p_fipe_value" numeric DEFAULT NULL::numeric, "p_channel" "jsonb" DEFAULT NULL::"jsonb") RETURNS "text"[]
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_search public.screening_searches%rowtype;
  v_reasons text[] := '{}';
  v_laudo jsonb;
begin
  select * into v_search from public.screening_searches where id = p_search_id;
  if p_manager_id is null or not exists (
    select 1 from public.screening_managers
    where search_id = p_search_id and manager_id = p_manager_id and is_active) then
    v_reasons := v_reasons || 'manager_not_allowed'::text;
  end if;
  if p_seller_id is not null and exists (
    select 1 from public.screening_blocked_sellers
    where search_id = p_search_id and seller_id = p_seller_id and is_active) then
    v_reasons := v_reasons || 'seller_blocked'::text;
  end if;
  -- Idade: ano corrente - ano de fabricação; sem ano de fabricação não exclui (vira alerta)
  if v_search.max_age_years is not null and p_manufacture_year is not null
     and extract(year from (now() at time zone 'America/Sao_Paulo'))::integer - p_manufacture_year > v_search.max_age_years then
    v_reasons := v_reasons || 'above_max_age'::text;
  end if;
  if cardinality(v_search.allowed_subcategory_ids) > 0
     and (p_subcategory_id is null or not (p_subcategory_id = any (v_search.allowed_subcategory_ids))) then
    v_reasons := v_reasons || 'subcategory_not_allowed'::text;
  end if;
  -- Canal do evento: sem canal = opção da busca; com canal fora dos permitidos (lista vazia = qualquer) = retira.
  -- Sem a informação (lote gravado antes do campo): não retira.
  if jsonb_typeof(p_channel->'ids') = 'array' then
    if jsonb_array_length(p_channel->'ids') = 0 then
      if not v_search.allow_no_channel then
        v_reasons := v_reasons || 'channel_not_allowed'::text;
      end if;
    elsif cardinality(v_search.allowed_channel_ids) > 0 and not exists (
      select 1 from jsonb_array_elements_text(p_channel->'ids') c
       where c ~ '^\d+$' and c::integer = any (v_search.allowed_channel_ids)) then
      v_reasons := v_reasons || 'channel_not_allowed'::text;
    end if;
  end if;
  -- Termo que tira da lista no título ou na descrição
  if cardinality(v_search.exclusion_terms) > 0
     and jsonb_array_length(public.screening_term_matches(v_search.exclusion_terms, p_text, 'excluded_term')) > 0 then
    v_reasons := v_reasons || 'term_found'::text;
  end if;
  -- Quilometragem acima do máximo (pelo texto; sem km informada não exclui)
  if v_search.max_mileage_km is not null
     and coalesce(public.screening_mileage_from_text(p_text), 0) > v_search.max_mileage_km then
    v_reasons := v_reasons || 'above_max_mileage'::text;
  end if;
  -- Valor (lance atual/venda) abaixo do mínimo
  if v_search.min_offer_value is not null and p_offer_value is not null and p_offer_value < v_search.min_offer_value then
    v_reasons := v_reasons || 'below_min_value'::text;
  end if;
  -- Valor muito abaixo da FIPE (provável sinistro/destruído); sem FIPE não exclui
  if v_search.min_fipe_percent is not null and p_offer_value is not null and coalesce(p_fipe_value, 0) > 0
     and p_offer_value < p_fipe_value * v_search.min_fipe_percent / 100 then
    v_reasons := v_reasons || 'below_fipe'::text;
  end if;
  -- Laudo: itens avariados acima do máximo e motor ruim
  if v_search.max_damaged_items is not null or v_search.exclude_bad_engine then
    v_laudo := public.screening_laudo(p_text);
    if v_search.max_damaged_items is not null and (v_laudo->>'damaged_items')::integer > v_search.max_damaged_items then
      v_reasons := v_reasons || 'damaged_items'::text;
    end if;
    if v_search.exclude_bad_engine and (v_laudo->>'engine_bad')::boolean then
      v_reasons := v_reasons || 'bad_engine'::text;
    end if;
  end if;
  return v_reasons;
end;
$_$;


ALTER FUNCTION "public"."get_screening_exclusion_reasons"("p_search_id" "uuid", "p_manager_id" bigint, "p_seller_id" "text", "p_manufacture_year" integer, "p_model_year" integer, "p_subcategory_id" integer, "p_text" "text", "p_offer_value" numeric, "p_fipe_value" numeric, "p_channel" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_exclusion_reasons"("p_search_id" "uuid", "p_manager_id" bigint, "p_seller_id" "text", "p_manufacture_year" integer, "p_model_year" integer, "p_subcategory_id" integer, "p_text" "text", "p_offer_value" numeric, "p_fipe_value" numeric, "p_channel" "jsonb") IS 'Screening: motivos pelos quais um lote fica Fora dos filtros (agente, vendedor, idade, km, valor, avarias, motor do laudo, termos, subcategoria, canal). Uso interno.';


CREATE OR REPLACE FUNCTION "public"."get_screening_financing_target"("p_screening_offer_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_offer public.screening_offers%rowtype;
  v_key text;
  v_type text;
begin
  select * into v_offer from public.screening_offers where id = p_screening_offer_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select s.search_key, s.fipe_vehicle_type into v_key, v_type from public.screening_searches s where s.id = v_offer.search_id;
  return jsonb_build_object(
    'ok', true,
    'screening_offer_id', v_offer.id,
    'offer_id', v_offer.offer_id,
    'product_id', case when v_offer.offer_data->'offer'->>'product_id' ~ '^[0-9]{1,15}$'
                       then (v_offer.offer_data->'offer'->>'product_id')::bigint end,
    'status', v_offer.status,
    'closed_at', v_offer.closed_at,
    'search_key', v_key,
    'fipe_vehicle_type', v_type,
    'keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc
                 where oc.home_key = v_key and nullif(btrim(oc.offer_query_keyword), '') is not null),
    'title', coalesce(v_offer.offer_data->'offer'->>'offer_description', ''),
    'model_year', v_offer.model_year,
    'financing', v_offer.offer_data->'financing',
    'fipe', jsonb_build_object('code', v_offer.fipe_code, 'value', v_offer.fipe_value, 'status', v_offer.fipe_status));
end;
$_$;


ALTER FUNCTION "public"."get_screening_financing_target"("p_screening_offer_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_financing_target"("p_screening_offer_id" "uuid") IS 'Screening: dados do lote para ligar/desligar o financiamento na Superbid, com o número do produto (só Edge Function screening-financing).';



CREATE OR REPLACE FUNCTION "public"."get_screening_fipe_targets"("p_ids" "uuid"[] DEFAULT NULL::"uuid"[], "p_limit" integer DEFAULT 40) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
begin
  return jsonb_build_object('ok', true, 'offers', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'offer_id', o.offer_id,
      'vehicle_type', o.fipe_vehicle_type,
      'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
      'description', left(btrim(regexp_replace(regexp_replace(coalesce(o.description, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g')), 3000),
      'model_year', o.model_year,
      'fipe_code', nullif(o.offer_data->'offer'->'vehicle_details'->>'fipe_code', '')) order by o.first_seen_at desc)
    from (
      select i.*, s.fipe_vehicle_type from public.screening_offers i
        join public.screening_searches s on s.id = i.search_id and s.fipe_vehicle_type is not null
       where i.status in ('preselected', 'approved', 'enabled', 'enabled_error')
         and i.hidden_at is null and i.closed_at is null
         and (case when cardinality(p_ids) > 0 then i.id = any (p_ids) else i.fipe_checked_at is null end)
       order by i.first_seen_at desc
       limit v_limit
    ) o), '[]'::jsonb));
end;
$$;


ALTER FUNCTION "public"."get_screening_fipe_targets"("p_ids" "uuid"[], "p_limit" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_fipe_targets"("p_ids" "uuid"[], "p_limit" integer) IS 'Screening: lotes para consultar a FIPE (pendentes ou os informados; só pré-selecionados e aprovados de buscas com tabela FIPE), com título e descrição. Motor e fipe-lookup.';



CREATE OR REPLACE FUNCTION "public"."get_screening_lost_opportunities"("p_search_id" "uuid" DEFAULT NULL::"uuid", "p_days" integer DEFAULT 30, "p_expired" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v_expired boolean := coalesce(p_expired, false);
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  return jsonb_build_object(
    'ok', true,
    'since', v_since,
    'expired', v_expired,
    'by_reason', coalesce((
      select jsonb_object_agg(r.reason, r.n) from (
        select unnest(o.exclusion_reasons) as reason, count(*) as n
          from public.screening_offers o
         where o.status = 'excluded' and o.first_seen_at >= v_since
           and (p_search_id is null or o.search_id = p_search_id)
           and (o.closed_at is not null or o.end_date < now()) = v_expired
         group by 1) r), '{}'::jsonb),
    'by_manager', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_id', g.search_id, 'manager_id', g.manager_id, 'manager_name', g.manager_name,
        'offers', g.n, 'total_value', g.total_value,
        'is_allowed', exists (select 1 from public.screening_managers m
                              where m.search_id = g.search_id and m.manager_id = g.manager_id and m.is_active))
        order by g.n desc, g.manager_name)
      from (
        select o.search_id, o.manager_id, max(o.manager_name) as manager_name, count(*) as n,
               sum(o.offer_value) as total_value
          from public.screening_offers o
         where o.status = 'excluded' and 'manager_not_allowed' = any (o.exclusion_reasons)
           and o.first_seen_at >= v_since and (p_search_id is null or o.search_id = p_search_id)
           and (o.closed_at is not null or o.end_date < now()) = v_expired
         group by o.search_id, o.manager_id) g), '[]'::jsonb),
    'by_seller', coalesce((
      select jsonb_agg(jsonb_build_object(
        'search_id', g.search_id, 'seller_id', g.seller_id, 'seller_name', g.seller_name,
        'offers', g.n, 'total_value', g.total_value)
        order by g.n desc, g.seller_name)
      from (
        select o.search_id, o.seller_id, max(o.seller_name) as seller_name, count(*) as n,
               sum(o.offer_value) as total_value
          from public.screening_offers o
         where o.status = 'excluded' and 'seller_blocked' = any (o.exclusion_reasons)
           and o.first_seen_at >= v_since and (p_search_id is null or o.search_id = p_search_id)
           and (o.closed_at is not null or o.end_date < now()) = v_expired
         group by o.search_id, o.seller_id) g), '[]'::jsonb)
  );
end;
$$;


ALTER FUNCTION "public"."get_screening_lost_opportunities"("p_search_id" "uuid", "p_days" integer, "p_expired" boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_lost_opportunities"("p_search_id" "uuid", "p_days" integer, "p_expired" boolean) IS 'Screening: lotes Fora dos filtros por motivo, agente não liberado e vendedor bloqueado, no período, Abertos ou Vencidos.';



CREATE OR REPLACE FUNCTION "public"."get_screening_missing_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_limit" integer DEFAULT 100) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_run public.screening_runs%rowtype;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  return jsonb_build_object('ok', true, 'offer_ids', coalesce((
    select jsonb_agg(o.offer_id order by o.last_seen_at)
      from (select offer_id, last_seen_at from public.screening_offers
             where search_id = p_search_id and hidden_at is null and closed_at is null
               and last_seen_at < v_run.started_at
             order by last_seen_at
             limit least(greatest(coalesce(p_limit, 100), 1), 500)) o), '[]'::jsonb));
end;
$$;


ALTER FUNCTION "public"."get_screening_missing_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_limit" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_missing_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_limit" integer) IS 'Screening: lotes abertos da busca não vistos nesta execução (para conferir se encerraram).';



CREATE OR REPLACE FUNCTION "public"."get_screening_offer_detail"("p_screening_offer_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  v_offer public.screening_offers%rowtype;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select * into v_offer from public.screening_offers where id = p_screening_offer_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'description', v_offer.description,
    'event_open_count', case when v_offer.event_id is null then 0 else (
      select count(*) from public.screening_offers e
       where e.event_id = v_offer.event_id and e.status in ('preselected', 'approved', 'excluded')) end,
    'event_total_count', case when v_offer.event_id is null then 0 else (
      select count(*) from public.screening_offers e where e.event_id = v_offer.event_id) end,
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
               'operation', u.operation, 'previous_status', u.previous_status, 'status', u.status,
               'actor', u.actor, 'reason', u.reason, 'details', u.details, 'created_at', u.created_at)
             order by u.created_at desc)
        from public.screening_offer_updates u where u.screening_offer_id = v_offer.id), '[]'::jsonb)
  );
end;
$$;


ALTER FUNCTION "public"."get_screening_offer_detail"("p_screening_offer_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_offer_detail"("p_screening_offer_id" "uuid") IS 'Screening: descrição, histórico e contagem de lotes do evento para o painel de detalhe do lote.';



CREATE OR REPLACE FUNCTION "public"."get_screening_offers"("p_search_id" "uuid" DEFAULT NULL::"uuid", "p_status" "text" DEFAULT 'preselected'::"text", "p_expired" boolean DEFAULT false, "p_page" integer DEFAULT 1, "p_page_size" integer DEFAULT 50, "p_order" "text" DEFAULT 'value_desc'::"text", "p_terms" "text"[] DEFAULT NULL::"text"[], "p_event_id" bigint DEFAULT NULL::bigint, "p_manager_id" bigint DEFAULT NULL::bigint, "p_seller_id" "text" DEFAULT NULL::"text", "p_channel" "text" DEFAULT NULL::"text", "p_origin" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_actor record;
  v_status text := coalesce(nullif(p_status, ''), 'preselected');
  v_expired boolean := coalesce(p_expired, false);
  v_order text := coalesce(nullif(p_order, ''), 'value_desc');
  v_terms text[] := case when cardinality(p_terms) > 0 then p_terms end;
  v_term_counts jsonb;
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 50), 1), 500);
  v_total bigint;
  v_offers jsonb;
  v_counts jsonb;
  v_channel text := nullif(btrim(coalesce(p_channel, '')), '');
  v_origin jsonb;
  v_origin_reason text := nullif(btrim(coalesce(p_origin, '')), '');
  v_channel_id jsonb;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_status not in ('preselected', 'approved', 'enabled', 'enabled_error', 'disabled', 'rejected', 'excluded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;
  -- Origem: motivo que retirou o lote (AV não liberado, canal não aceito, vendedor bloqueado)
  if v_origin_reason is not null and v_origin_reason not in ('manager_not_allowed', 'channel_not_allowed', 'seller_blocked') then
    return jsonb_build_object('ok', false, 'error', 'invalid_origin');
  end if;
  -- Canal: código numérico ou 'none' (evento sem canal)
  if v_channel is not null and v_channel !~ '^(none|\d{1,6})$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_channel');
  end if;
  -- Código numérico como jsonb (só aqui o texto vira número; 'none' não passa por cast)
  if v_channel ~ '^\d{1,6}$' then
    v_channel_id := to_jsonb(v_channel::integer);
  end if;
  if v_order not in ('value_desc', 'value_asc', 'visits', 'end_date', 'offer_id') then
    return jsonb_build_object('ok', false, 'error', 'invalid_order');
  end if;

  -- Vencido = encerrado pela busca (closed_at) ou data de fim passada; aberto também precisa estar visível
  select count(*) into v_total
    from public.screening_offers o
   where o.status = v_status and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id)
     and (o.closed_at is not null or o.end_date < now()) = v_expired
     and (v_expired or o.hidden_at is null)
     and (v_terms is null or o.matched_terms && v_terms)
     and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason]);

  with ordered as (
    select o.*, s.name as search_name, s.min_offer_value as search_min_value, s.max_damaged_items as search_max_damaged, s.min_fipe_percent as search_min_fipe_percent, s.fipe_vehicle_type as search_fipe_vehicle_type,
           row_number() over (order by
             case when v_order = 'value_desc' then o.offer_value end desc nulls last,
             case when v_order = 'value_asc' then o.offer_value end asc nulls last,
             case when v_order = 'visits' then o.visits end desc nulls last,
             case when v_order = 'end_date' then o.end_date end asc nulls last,
             case when v_order = 'offer_id' then o.offer_id end desc,
             o.offer_id) as rn
      from public.screening_offers o
      join public.screening_searches s on s.id = o.search_id
     where o.status = v_status and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
       and (v_terms is null or o.matched_terms && v_terms)
     and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason])
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'offer_id', x.offer_id,
           'search_id', x.search_id,
           'search_name', x.search_name,
           'status', x.status,
           'is_expired', (x.closed_at is not null or x.end_date < now()),
           'offer_data', x.offer_data,
           'alerts', x.alerts,
           'is_private_event', x.is_private_event,
           'event_id', x.event_id,
           'event_description', x.event_description,
           'manager_id', x.manager_id,
           'manager_name', x.manager_name,
           'seller_id', x.seller_id,
           'seller_name', x.seller_name,
           'subcategory_name', x.subcategory_name,
           'manufacture_year', x.manufacture_year,
           'model_year', x.model_year,
           'offer_value', x.offer_value,
           'visits', x.visits,
           'mileage_km', x.mileage_km,
           'fipe', jsonb_build_object('code', x.fipe_code, 'model', x.fipe_model, 'value', x.fipe_value,
             'reference', x.fipe_reference, 'status', x.fipe_status, 'candidates', x.fipe_candidates,
             'checked_at', x.fipe_checked_at, 'min_percent', x.search_min_fipe_percent, 'vehicle_type', x.search_fipe_vehicle_type),
           'laudo', public.screening_laudo(x.description),
           'min_offer_value', x.search_min_value,
           'max_damaged_items', x.search_max_damaged,
           'matched_terms', to_jsonb(x.matched_terms),
           'city', x.city,
           'state', x.state,
           'capital_distance_km', x.capital_distance_km,
           'end_date', x.end_date,
           'exclusion_reasons', to_jsonb(x.exclusion_reasons),
           'reviewed_by', x.reviewed_by,
           'reviewed_at', x.reviewed_at,
           'review_reason', x.review_reason,
           'enabled_at', x.enabled_at,
           'closed_at', x.closed_at,
           'first_seen_at', x.first_seen_at,
           'seller_enabled_count', case when x.status in ('preselected', 'approved', 'enabled', 'enabled_error') and x.seller_id is not null then (
             select count(*) from public.screening_offers e
              where e.seller_id = x.seller_id and e.id <> x.id
                and (e.enabled_at is not null or e.status in ('enabled', 'enabled_error'))) end
         ) order by x.rn), '[]'::jsonb)
    into v_offers
    from ordered x
   where x.rn > (v_page - 1) * v_size and x.rn <= v_page * v_size;

  select jsonb_build_object(
           'open', coalesce(jsonb_object_agg(c.status, c.n) filter (where not c.expired), '{}'::jsonb),
           'expired', coalesce(jsonb_object_agg(c.status, c.n) filter (where c.expired), '{}'::jsonb))
    into v_counts
  from (
    select o.status, (o.closed_at is not null or o.end_date < now()) as expired, count(*) as n
      from public.screening_offers o
     where o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason])
       and ((o.closed_at is not null or o.end_date < now()) or o.hidden_at is null)
     group by 1, 2
  ) c;

  -- Lotes por termo (mesma busca, situação e prazo), para o filtro
  select coalesce(jsonb_object_agg(t.term, t.n), '{}'::jsonb) into v_term_counts
  from (
    select mt as term, count(*) as n
      from public.screening_offers o, unnest(o.matched_terms) mt
     where o.status = v_status and o.data_complete
       and (p_search_id is null or o.search_id = p_search_id)
       and (p_event_id is null or o.event_id = p_event_id)
       and (p_manager_id is null or o.manager_id = p_manager_id)
       and (p_seller_id is null or o.seller_id = p_seller_id)
       and (v_channel is null or (v_channel = 'none' and o.offer_data->'channel'->'ids' = '[]'::jsonb)
            or coalesce(o.offer_data->'channel'->'ids', '[]'::jsonb) @> v_channel_id)
       and (v_origin_reason is null or o.exclusion_reasons @> array[v_origin_reason])
       and (o.closed_at is not null or o.end_date < now()) = v_expired
       and (v_expired or o.hidden_at is null)
     group by 1
  ) t;

  -- Origem: quantos lotes cada regra de origem retirou (AV não liberado, canal não aceito, vendedor
  -- bloqueado), na mesma busca, situação e prazo; não aplica o próprio filtro de origem.
  select jsonb_build_object(
           'manager_not_allowed', count(*) filter (where o.exclusion_reasons @> array['manager_not_allowed']),
           'channel_not_allowed', count(*) filter (where o.exclusion_reasons @> array['channel_not_allowed']),
           'seller_blocked', count(*) filter (where o.exclusion_reasons @> array['seller_blocked']))
    into v_origin
    from public.screening_offers o
   where o.status = v_status and o.data_complete
     and (p_search_id is null or o.search_id = p_search_id)
     and (p_event_id is null or o.event_id = p_event_id)
     and (o.closed_at is not null or o.end_date < now()) = v_expired
     and (v_expired or o.hidden_at is null);

  return jsonb_build_object('ok', true, 'term_counts', v_term_counts, 'origin_counts', v_origin, 'total', v_total, 'page', v_page, 'page_size', v_size,
                            'expired', v_expired, 'order', v_order, 'counts', v_counts, 'offers', v_offers);
end;
$_$;


ALTER FUNCTION "public"."get_screening_offers"("p_search_id" "uuid", "p_status" "text", "p_expired" boolean, "p_page" integer, "p_page_size" integer, "p_order" "text", "p_terms" "text"[], "p_event_id" bigint, "p_manager_id" bigint, "p_seller_id" "text", "p_channel" "text", "p_origin" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_offers"("p_search_id" "uuid", "p_status" "text", "p_expired" boolean, "p_page" integer, "p_page_size" integer, "p_order" "text", "p_terms" "text"[], "p_event_id" bigint, "p_manager_id" bigint, "p_seller_id" "text", "p_channel" "text", "p_origin" "text") IS 'Screening: lotes da busca por situação (pré-selecionados, aprovados, habilitados…), com filtros, ordem, contagens por aba e paginação.';


CREATE OR REPLACE FUNCTION "public"."get_screening_recipients"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'searches', public.screening_search_options(), 'recipients', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'email', r.email, 'note', r.note, 'email_alerts', r.email_alerts,
      'search_ids', to_jsonb(r.search_ids), 'send_days', to_jsonb(r.send_days),
      'last_digest_sent_at', r.last_digest_sent_at, 'is_active', r.is_active,
      'created_at', r.created_at, 'updated_at', r.updated_at, 'created_by', r.created_by,
      'updated_by', r.updated_by) order by lower(r.email))
    from public.screening_recipients r), '[]'::jsonb));
end;
$$;


ALTER FUNCTION "public"."get_screening_recipients"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_recipients"() IS 'Screening: Alertas (só admin do backoffice): { ok, recipients[], searches[] }.';



CREATE OR REPLACE FUNCTION "public"."get_screening_run_config"("p_run_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_run public.screening_runs%rowtype;
begin
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;

  return jsonb_build_object(
    'ok', true,
    'run_id', v_run.id,
    'trigger_type', v_run.trigger_type,
    'mode', v_run.mode,
    'started_at', v_run.started_at,
    'progress', v_run.progress,
    'searches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'search_key', s.search_key,
        'name', s.name,
        'offer_filter', s.offer_filter,
        -- Palavra de financiamento da rota (orchestrator_configs.offer_query_keyword, home_key = search_key)
        'financing_keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc where oc.home_key = s.search_key and nullif(btrim(oc.offer_query_keyword), '') is not null),
        'max_age_years', s.max_age_years,
        'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids),
        'alert_terms', to_jsonb(s.alert_terms),
        'max_capital_distance_km', s.max_capital_distance_km,
        'manager_ids', coalesce((
          select jsonb_agg(m.manager_id order by m.manager_id)
          from public.screening_managers m where m.search_id = s.id and m.is_active), '[]'::jsonb),
        'blocked_seller_ids', coalesce((
          select jsonb_agg(b.seller_id order by b.seller_id)
          from public.screening_blocked_sellers b where b.search_id = s.id and b.is_active), '[]'::jsonb)
      ) order by s.search_key)
      from public.screening_searches s
      where s.is_active
        and (cardinality(v_run.search_ids) = 0 or s.id = any (v_run.search_ids))
    ), '[]'::jsonb)
  );
end;
$$;


ALTER FUNCTION "public"."get_screening_run_config"("p_run_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_run_config"("p_run_id" "uuid") IS 'Screening: buscas ativas da execução, com agentes aceitos, vendedores bloqueados e lotes conhecidos não encerrados.';



CREATE OR REPLACE FUNCTION "public"."get_screening_runs"("p_limit" integer DEFAULT 10) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'runs', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'trigger_type', r.trigger_type, 'mode', r.mode, 'triggered_by', r.triggered_by,
      'status', r.status, 'started_at', r.started_at, 'finished_at', r.finished_at,
      'counts', r.counts, 'progress', r.progress, 'error_message', r.error_message, 'updated_at', r.updated_at,
      'search_names', coalesce((select jsonb_agg(s.name order by s.name) from public.screening_searches s
                                where s.id = any (r.search_ids)), '[]'::jsonb)
    ) order by r.started_at desc)
    from (select * from public.screening_runs order by started_at desc
          limit least(greatest(coalesce(p_limit, 10), 1), 50)) r
  ), '[]'::jsonb));
end;
$$;


ALTER FUNCTION "public"."get_screening_runs"("p_limit" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_runs"("p_limit" integer) IS 'Screening: últimas execuções da busca.';



CREATE OR REPLACE FUNCTION "public"."get_screening_session"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_email text := auth.jwt() ->> 'email';
  v_user public.screening_users%rowtype;
begin
  if v_email is null then
    return jsonb_build_object('error', 'token_ausente_ou_invalido');
  end if;
  if not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
    return jsonb_build_object('error', 'login_google_obrigatorio');
  end if;
  select * into v_user from public.screening_users where lower(email) = lower(v_email);
  if not found then
    return jsonb_build_object('error', 'user_does_not_exist');
  elsif not v_user.is_active then
    return jsonb_build_object('error', 'user_inactive');
  elsif not public.has_active_backoffice_user(v_email) then
    return jsonb_build_object('error', 'backoffice_user_required');
  end if;
  return jsonb_build_object('email', lower(v_user.email), 'name', v_user.name, 'role', v_user.role);
end;
$$;


ALTER FUNCTION "public"."get_screening_session"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_session"() IS 'Screening: sessão do módulo /backoffice/screening. Exige login Google, ativo em screening_users e ativo em backoffice_users.';



CREATE OR REPLACE FUNCTION "public"."get_screening_user_role"("p_email" "text") RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select role from public.screening_users
  where p_email is not null
    and length(btrim(p_email)) between 3 and 200
    and lower(email) = lower(btrim(p_email))
    and is_active = true
    and public.has_active_backoffice_user(email)
  limit 1;
$$;


ALTER FUNCTION "public"."get_screening_user_role"("p_email" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_user_role"("p_email" "text") IS 'Screening: perfil ativo (viewer, manager, admin) do e-mail em screening_users, ou null. Exige também cadastro ativo em backoffice_users. Usado por screening-run, screening-financing e fipe-lookup.';



CREATE OR REPLACE FUNCTION "public"."get_screening_users"()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'users', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'name', u.name, 'sbx_login', u.sbx_login, 'role', u.role,
      'is_active', u.is_active, 'granted_by', u.granted_by, 'granted_at', u.granted_at,
      'updated_at', u.updated_at, 'updated_by', u.updated_by) order by lower(u.email))
    from public.screening_users u), '[]'::jsonb));
end;
$function$;


ALTER FUNCTION "public"."get_screening_users"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_screening_users"() IS 'Screening: Usuários (só admin do backoffice): { ok, users[], searches[] } com os campos de envio do e-mail diário.';



CREATE OR REPLACE FUNCTION "public"."handle_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."handle_updated_at"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."handle_updated_at"() IS 'Sistema: gatilho que grava updated_at = now() em toda alteração.';


CREATE OR REPLACE FUNCTION "public"."has_active_backoffice_user"("p_email" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select exists (
    select 1 from public.backoffice_users b
     where lower(b.email) = lower(btrim(p_email))
       and b.is_active = true
  );
$$;


ALTER FUNCTION "public"."has_active_backoffice_user"("p_email" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."has_active_backoffice_user"("p_email" "text") IS 'Screening: o e-mail tem cadastro ativo em backoffice_users. Uso interno das funções do Screening.';



CREATE OR REPLACE FUNCTION "public"."has_backoffice_access"("p_login" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select exists (
    select 1 from public.backoffice_users
    where p_login is not null
      and length(btrim(p_login)) between 2 and 100
      and lower(sbx_login) = lower(btrim(p_login))
      and is_active = true
  );
$$;


ALTER FUNCTION "public"."has_backoffice_access"("p_login" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."has_backoffice_access"("p_login" "text") IS 'Jornada: o login da Superbid tem cadastro ativo no backoffice (marca backofficeAccess do token de sessão). Só true/false; só db_edge_worker.';


CREATE OR REPLACE FUNCTION "public"."has_screening_access"("p_login" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select exists (
    select 1 from public.screening_users
    where p_login is not null
      and length(btrim(p_login)) between 2 and 100
      and lower(sbx_login) = lower(btrim(p_login))
      and is_active = true
      and public.has_active_backoffice_user(email)
  );
$$;


ALTER FUNCTION "public"."has_screening_access"("p_login" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."has_screening_access"("p_login" "text") IS 'Screening: o login da Superbid tem acesso ativo ao módulo (screening_users.sbx_login, com cadastro ativo em backoffice_users). Só true/false.';



CREATE OR REPLACE FUNCTION "public"."import_backoffice_profession_types"(p_version date, p_items jsonb, p_save boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_items jsonb;
  v_result jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if p_version is null or p_version > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'invalid_version';
  end if;
  if p_items is null or jsonb_typeof(p_items) != 'array' or jsonb_array_length(p_items) not between 1 and 10000 then
    raise exception 'invalid_items';
  end if;

  -- Uma importação por vez, e ninguém altera o cadastro entre a conta e a gravação
  lock table public.profession_types in share row exclusive mode;
  if p_version < (select max(p.cbo_version) from public.profession_types p) then
    raise exception 'old_version';
  end if;

  -- Cada linha do arquivo: código de 6 números, nome e sinônimos (sem vazio e sem repetido)
  select jsonb_agg(jsonb_build_object('code', i.code, 'name', i.name, 'synonyms', i.synonyms)) into v_items
    from (select btrim(e.item ->> 'code') as code,
                 btrim(regexp_replace(coalesce(e.item ->> 'name', ''), '\s+', ' ', 'g')) as name,
                 coalesce((select jsonb_agg(t.s order by t.n)
                             from (select btrim(x.s) as s, min(x.n) as n
                                     from jsonb_array_elements_text(
                                       case when jsonb_typeof(e.item -> 'synonyms') = 'array' then e.item -> 'synonyms' else '[]'::jsonb end
                                     ) with ordinality as x(s, n)
                                    where btrim(x.s) <> '' group by 1) t), '[]'::jsonb) as synonyms
            from jsonb_array_elements(p_items) as e(item)) i;
  if exists (select 1 from jsonb_to_recordset(v_items) as i(code text, name text)
              where i.code is null or i.code !~ '^[0-9]{6}$' or length(i.name) not between 2 and 200)
     or (select count(*) <> count(distinct i.code) from jsonb_to_recordset(v_items) as i(code text)) then
    raise exception 'invalid_items';
  end if;

  -- O que vai acontecer: a mesma conta serve para o resumo e para a gravação
  with items as (
    select i.code, i.name, i.synonyms from jsonb_to_recordset(v_items) as i(code text, name text, synonyms jsonb)
  ), pairs as (
    -- hand_made: cadastrada à mão com o mesmo nome, ou com ele num sinônimo; passa a ser a da CBO, em vez de repetir
    select i.*, c.id, c.name as old_name, c.synonyms as old_synonyms, c.cbo_version, h.id as hand_made
      from items i
      left join public.profession_types c on c.cbo_code = i.code
      left join public.profession_types h on c.id is null and h.cbo_code is null
            and exists (select 1 from unnest(h.synonyms || h.name) s
                         where public.normalize_partner_description(s) = public.normalize_partner_description(i.name))
  )
  select jsonb_build_object(
    'total', (select count(*) from items),
    'added', (select coalesce(jsonb_agg(name order by name), '[]') from pairs where id is null and hand_made is null),
    'linked', (select coalesce(jsonb_agg(name order by name), '[]') from pairs where hand_made is not null),
    'changed', (select coalesce(jsonb_agg(name order by name), '[]') from pairs
                 where id is not null and cbo_version is not null
                   and (old_name is distinct from name or to_jsonb(old_synonyms) is distinct from synonyms)),
    'returned', (select coalesce(jsonb_agg(name order by name), '[]') from pairs where id is not null and cbo_version is null),
    'removed', (select coalesce(jsonb_agg(p.name order by p.name), '[]') from public.profession_types p
                 where p.cbo_version is not null and not exists (select 1 from items i where i.code = p.cbo_code))
  ) into v_result;

  if not coalesce(p_save, false) then
    return v_result;
  end if;

  -- Saiu da CBO: fica inativa e sem versão (é assim que uma próxima importação sabe que ela voltou)
  update public.profession_types p
     set is_active = false, cbo_version = null, updated_by = lower(auth.email())
   where p.cbo_version is not null
     and not exists (select 1 from jsonb_to_recordset(v_items) as i(code text) where i.code = p.cbo_code);

  -- Cadastrada à mão que entrou na CBO: ganha o código e continua como estava (primeira da lista, ativa ou inativa)
  update public.profession_types p
     set cbo_code = i.code, cbo_version = p_version, updated_by = lower(auth.email())
    from jsonb_to_recordset(v_items) as i(code text, name text)
   where p.cbo_code is null
     and exists (select 1 from unnest(p.synonyms || p.name) s
                  where public.normalize_partner_description(s) = public.normalize_partner_description(i.name))
     and not exists (select 1 from public.profession_types c where c.cbo_code = i.code);

  -- As da CBO: nome e sinônimos do arquivo. Quem foi inativada à mão continua inativa; quem tinha saído volta ativa.
  insert into public.profession_types as p (cbo_code, name, synonyms, cbo_version, created_by, updated_by)
  select i.code, i.name, array(select jsonb_array_elements_text(i.synonyms)), p_version, lower(auth.email()), lower(auth.email())
    from jsonb_to_recordset(v_items) as i(code text, name text, synonyms jsonb)
  on conflict (cbo_code) do update
     set name = excluded.name, synonyms = excluded.synonyms, cbo_version = excluded.cbo_version,
         is_active = p.is_active or p.cbo_version is null, updated_by = excluded.updated_by;

  return v_result;
end;
$function$;


ALTER FUNCTION "public"."import_backoffice_profession_types"(p_version date, p_items jsonb, p_save boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."import_backoffice_profession_types"(p_version date, p_items jsonb, p_save boolean) IS 'Backoffice: Profissões — compara a lista da CBO com o cadastro e devolve o que entra, muda, volta e sai; só grava com p_save. Não apaga nada: o que saiu da CBO fica inativo e o que foi cadastrado à mão não muda. Só admin.';


CREATE OR REPLACE FUNCTION "public"."inactivate_user_alerts"()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  update public.screening_recipients
     set is_active = false, updated_by = new.updated_by
   where is_active and lower(email) in (lower(old.email), lower(new.email));

  if tg_table_name = 'backoffice_users' then
    -- Uma alteração por vez, como em toggle_backoffice_alert; o último ativo continua ativo
    lock table public.notification_alert_recipients in share row exclusive mode;
    update public.notification_alert_recipients r
       set is_active = false, updated_by = new.updated_by
     where r.is_active and lower(r.email) in (lower(old.email), lower(new.email))
       and exists (select 1 from public.notification_alert_recipients o
                    where o.is_active and lower(o.email) not in (lower(old.email), lower(new.email)));
  end if;
  return null;
end;
$function$;


ALTER FUNCTION "public"."inactivate_user_alerts"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."inactivate_user_alerts"() IS 'Sistema: gatilho — ao inativar um usuário (backoffice ou Screening), inativa os alertas do mesmo e-mail; o último destinatário ativo dos alertas do sistema continua ativo.';


CREATE OR REPLACE FUNCTION "public"."is_current_user_backoffice"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     and coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false)
     and exists (
       select 1 from public.backoffice_users
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and is_active = true
     );
$$;


ALTER FUNCTION "public"."is_current_user_backoffice"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."is_current_user_backoffice"() IS 'Objetivo: Valida se o e-mail do usuário logado via JWT possui cadastro ativo na tabela backoffice_users. Segurança: SECURITY DEFINER, STABLE (search_path = public). Uso em RLS: Base fundamental para as políticas de leitura e escrita ("Leitura_Staff", "Escrita_Admin_Mgr_Ins") em dezenas de tabelas operacionais (simulations, visits, partners, etc.). Acessos: Restrita a usuários autenticados (bloqueada para anon e public).';



CREATE OR REPLACE FUNCTION "public"."is_current_user_backoffice_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
     and coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false)
     and exists (
       select 1 from public.backoffice_users bu
        where lower(bu.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and bu.is_active = true
          and bu.role = 'admin'
     );
$$;


ALTER FUNCTION "public"."is_current_user_backoffice_admin"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."is_current_user_backoffice_admin"() IS 'Objetivo: Confere se o usuário autenticado via JWT possui a role de administrador ("admin") e está ativo em backoffice_users. Segurança: SECURITY DEFINER, STABLE (search_path = public). Uso em RLS: Aplicada em políticas restritivas para operações privilegiadas de exclusão e governança ("Delete_Admin", "Acesso_Admin_Total"). Acessos: Restrita a usuários autenticados (bloqueada para anon e public).';



CREATE OR REPLACE FUNCTION "public"."locate_screening_city"("p_city" "text", "p_state" "text") RETURNS TABLE("city" "text", "state" "text", "capital_distance_km" numeric, "found" boolean)
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_city text := nullif(btrim(regexp_replace(coalesce(p_city, ''), '(\s+-\s+[A-Za-z]{2})+\s*$', '')), '');
  v_state text := upper(nullif(btrim(coalesce(p_state, '')), ''));
  v_norm text;
  v_distance numeric;
begin
  if v_state is not null and v_state !~ '^[A-Z]{2}$' then
    v_state := null;
  end if;
  if v_city is null then
    return query select null::text, v_state, null::numeric, false;
    return;
  end if;
  v_norm := public.normalize_screening_name(v_city);
  -- Sem UF: só quando o nome é único no país
  if v_state is null then
    select min(m.state) into v_state
      from public.screening_municipalities m
     where m.normalized_name = v_norm
    having count(*) = 1;
  end if;
  if v_state is not null then
    select round((6371 * 2 * asin(sqrt(
             power(sin(radians(c.latitude - m.latitude) / 2), 2)
             + cos(radians(m.latitude)) * cos(radians(c.latitude))
               * power(sin(radians(c.longitude - m.longitude) / 2), 2))))::numeric, 1)
      into v_distance
      from public.screening_municipalities m
      join public.screening_municipalities c on c.state = m.state and c.is_capital
     where m.state = v_state and m.normalized_name = v_norm
     limit 1;
    if v_distance is not null then
      return query select v_city, v_state, v_distance, true;
      return;
    end if;
  end if;
  return query select v_city, v_state, null::numeric, false;
end;
$_$;


ALTER FUNCTION "public"."locate_screening_city"("p_city" "text", "p_state" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."locate_screening_city"("p_city" "text", "p_state" "text") IS 'Screening: cidade sem o " - UF" da Superbid, UF (deduzida pelo nome único quando vazia) e distância até a capital da UF (uso interno).';



CREATE OR REPLACE FUNCTION "public"."log_access_event"(p_event text, p_success boolean DEFAULT true, p_origin_page text DEFAULT NULL::text, p_origin_function text DEFAULT NULL::text, p_failure_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_email text := auth.email();
  v_headers jsonb := current_setting('request.headers', true)::jsonb;
  v_ip text := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', ''),
    '0.0.0.0'
  );
  v_country text := coalesce(nullif(v_headers->>'cf-ipcountry', ''), 'N/A');
  v_ua text := left(coalesce(v_headers->>'user-agent', ''), 500);
  v_device text;
  v_os text;
  v_safe_page text;
  v_safe_function text;
  v_effective_success boolean := coalesce(p_success, true);
  v_is_staff boolean;
  v_recent_count int;
begin
  if v_email is null then
    return;
  end if;

  if p_event not in ('page_view','ui_error','blocked','login','refresh','logout','failed_attempt') then
    return;
  end if;

  select count(*) into v_recent_count
  from public.login_history
  where email = v_email and created_at >= now() - interval '60 seconds';

  if v_recent_count >= 20 then
    return;
  end if;

  if p_event in ('login','logout','refresh') and v_effective_success is distinct from false then
    select exists(
      select 1 from public.backoffice_users
      where email = lower(v_email) and is_active = true
    ) into v_is_staff;

    if not v_is_staff then
      return;
    end if;
  end if;

  v_safe_page := case when p_origin_page in (
    '/backoffice','/backoffice/login','/backoffice/simulations','/backoffice/consults',
    '/backoffice/users','/backoffice/audit','/backoffice/reports','/backoffice/configs',
    '/backoffice/domains','/backoffice/alerts','/backoffice/routes',
    '/backoffice/sandbox','/backoffice/sandbox/help',
    '/backoffice/origin','/backoffice/rate-limit','/backoffice/ip-cache','/backoffice/settings',
    '/backoffice/screening-alerts','/backoffice/screening-users',
    '/backoffice/financial-institutions','/backoffice/results',
    '/backoffice/categories','/backoffice/products','/backoffice/professions'
  ) then p_origin_page else '/backoffice/unknown_route' end;

  v_safe_function := coalesce(left(p_origin_function, 100), 'validateUserAccess');

  v_device := case when v_ua ilike '%Mobi%' then 'Mobile' else 'Desktop' end;
  v_os := case
    when v_ua ilike '%Windows%' then 'Windows'
    when v_ua ilike '%Mac%' then 'MacOS'
    when v_ua ilike '%Android%' then 'Android'
    when v_ua ilike '%iPhone%' then 'iOS'
    else 'Linux/Other'
  end;

  insert into public.login_history (
    email, event, success, origin_page, origin_function, failure_reason,
    ip_address, country, state, city, device_type, operating_system, user_agent,
    origin_details
  ) values (
    v_email, p_event, v_effective_success, v_safe_page, v_safe_function,
    left(p_failure_reason, 100),
    v_ip, v_country, 'N/A', 'N/A', v_device, v_os, v_ua,
    jsonb_build_object(
      'event', p_event,
      'reason', coalesce(left(p_failure_reason, 100), 'sessionRefresh'),
      'success', v_effective_success,
      'origin_page', v_safe_page,
      'origin_function', v_safe_function
    )
  );
end;
$function$;


ALTER FUNCTION "public"."log_access_event"("p_event" "text", "p_success" boolean, "p_origin_page" "text", "p_origin_function" "text", "p_failure_reason" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_access_event"("p_event" "text", "p_success" boolean, "p_origin_page" "text", "p_origin_function" "text", "p_failure_reason" "text") IS 'Segurança: grava um evento de acesso ao backoffice em login_history (IP pela cf-connecting-ip, país do cabeçalho), com a página na lista de rotas conhecidas.';


CREATE OR REPLACE FUNCTION "public"."log_backoffice_user_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor text := coalesce(nullif(new.updated_by, ''), auth.email(), 'sistema');
  v_new   jsonb := jsonb_build_object('role', new.role, 'is_active', new.is_active, 'sbx_login', new.sbx_login,
                                      'allowed_partners', new.allowed_partners, 'allowed_products', new.allowed_products);
  v_old   jsonb;
begin
  if tg_op = 'INSERT' then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'CREATE', v_actor, null, v_new);
    return new;
  end if;
  v_old := jsonb_build_object('role', old.role, 'is_active', old.is_active, 'sbx_login', old.sbx_login,
                              'allowed_partners', old.allowed_partners, 'allowed_products', old.allowed_products);
  if new.is_active is distinct from old.is_active then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, case when new.is_active then 'ACTIVATE' else 'DEACTIVATE' end, v_actor, v_old, v_new);
  end if;
  if new.role is distinct from old.role then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'ROLE_CHANGE', v_actor, v_old, v_new);
  end if;
  if new.allowed_partners is distinct from old.allowed_partners or new.allowed_products is distinct from old.allowed_products then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'PERMISSIONS_CHANGE', v_actor, v_old, v_new);
  end if;
  if new.sbx_login is distinct from old.sbx_login then
    insert into backoffice_user_details (backoffice_user_id, target_email, action, actor_email, old_values, new_values)
    values (new.id, new.email, 'SBX_LOGIN_CHANGE', v_actor, v_old, v_new);
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."log_backoffice_user_change"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_backoffice_user_change"() IS 'Sistema: gatilho — registra em backoffice_user_details cada criação ou alteração de usuário do backoffice (perfil, ativo, login, parceiros, produtos).';


CREATE OR REPLACE FUNCTION "public"."log_pii_view"("p_record_type" "text", "p_record_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_email   text := lower(auth.email());
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip      text;
  v_ua      text;
  v_doc     text;
  v_lh_id   uuid;
begin
  if v_email is null or p_record_id is null or p_record_type not in ('simulation', 'consult') then
    return;
  end if;

  v_ip := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', ''),
    '0.0.0.0');
  v_ua := coalesce(v_headers->>'user-agent', '');

  if p_record_type = 'simulation' then
    select s.document into v_doc from simulations s where s.id = p_record_id;
  else
    select ve.document into v_doc
    from visit_updates vu join visit_entities ve on ve.visit_id = vu.visit_id
    where vu.id = p_record_id
    limit 1;
  end if;

  -- 1) menu onde o usuário está AGORA = última página visitada (page_view) por ele.
  --    Em Simulações/Consultas liga à entrada naquele menu; no "Ver dados completos"
  --    da Auditoria liga à entrada na Auditoria.
  select lh.id into v_lh_id from login_history lh
  where lower(lh.email) = v_email
    and lh.event = 'page_view'
  order by lh.created_at desc
  limit 1;

  -- 2) sem entrada no menu registrada: evento próprio, para não perder o acesso
  if v_lh_id is null then
    insert into login_history (email, origin_page, origin_function, event, success, ip_address, country, state, city, device_type, operating_system, user_agent)
    values (
      v_email,
      case when p_record_type = 'simulation' then '/backoffice/simulations' else '/backoffice/consults' end,
      case when p_record_type = 'simulation' then 'get_backoffice_simulation_details' else 'get_backoffice_consult_details' end,
      'pii_view', true, v_ip, coalesce(nullif(v_headers->>'cf-ipcountry', ''), 'N/A'), 'N/A', 'N/A',
      case when v_ua ilike '%Mobi%' then 'Mobile' else 'Desktop' end,
      case when v_ua ilike '%Windows%' then 'Windows' when v_ua ilike '%Mac%' then 'MacOS'
           when v_ua ilike '%Android%' then 'Android' when v_ua ilike '%iPhone%' then 'iOS' else 'Linux/Other' end,
      v_ua)
    returning id into v_lh_id;
  end if;

  -- Uma linha por registro em cada entrada no menu: já registrado neste grupo = não grava de novo.
  if exists (
    select 1 from login_history_details d
    where d.login_history_id = v_lh_id and d.record_type = p_record_type and d.record_id = p_record_id
  ) then
    return;
  end if;

  insert into login_history_details (login_history_id, actor_email, record_type, record_id, subject_document_hash, ip_address, user_agent)
  values (v_lh_id, v_email, p_record_type, p_record_id, public.document_sha256(v_doc), v_ip, v_ua);
exception when others then
  raise warning '[log_pii_view] falha ao registrar acesso: %', sqlerrm;
end;
$$;


ALTER FUNCTION "public"."log_pii_view"("p_record_type" "text", "p_record_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_pii_view"("p_record_type" "text", "p_record_id" "uuid") IS 'Segurança: registra que o usuário viu o dado pessoal completo de uma simulação ou consulta.';


CREATE OR REPLACE FUNCTION "public"."mark_screening_digest_sent"(p_targets jsonb, p_sent_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_recipients integer;
begin
  if p_targets is null or jsonb_typeof(p_targets) <> 'array' or p_sent_at is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  update public.screening_recipients r set last_digest_sent_at = p_sent_at
   where r.id in (select (t->>'id')::uuid from jsonb_array_elements(p_targets) t)
     and (r.last_digest_sent_at is null or r.last_digest_sent_at < p_sent_at);
  get diagnostics v_recipients = row_count;
  return jsonb_build_object('ok', true, 'recipients', v_recipients);
exception
  when invalid_text_representation then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
end;
$function$;


ALTER FUNCTION "public"."mark_screening_digest_sent"("p_targets" "jsonb", "p_sent_at" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mark_screening_digest_sent"("p_targets" "jsonb", "p_sent_at" timestamp with time zone) IS 'Screening: E-mail diário, só a edge: grava last_digest_sent_at = p_sent_at nos alvos [{kind: user|recipient, id}], sem voltar a data.';



CREATE OR REPLACE FUNCTION "public"."mask_document"("p" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'pg_catalog'
    AS $$
  select case
    when p is null or p = '' then p
    when length(regexp_replace(p, '\D', '', 'g')) = 11
      then left(regexp_replace(p, '\D', '', 'g'), 3) || '.***.***-' || right(regexp_replace(p, '\D', '', 'g'), 2)
    when length(regexp_replace(p, '\D', '', 'g')) = 14
      then left(regexp_replace(p, '\D', '', 'g'), 2) || '.***.***/****-' || right(regexp_replace(p, '\D', '', 'g'), 2)
    else '***' end
$$;


ALTER FUNCTION "public"."mask_document"("p" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mask_document"("p" "text") IS 'Segurança: mascara CPF (123.***.***-45) ou CNPJ nas listagens.';


CREATE OR REPLACE FUNCTION "public"."mask_email"("p" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'pg_catalog'
    AS $$
  select case
    when p is null or p = '' or position('@' in p) = 0 then p
    else left(split_part(p, '@', 1), 2) || '***@' || split_part(p, '@', 2) end
$$;


ALTER FUNCTION "public"."mask_email"("p" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mask_email"("p" "text") IS 'Segurança: mascara o e-mail (ab***@dominio) nas listagens.';


CREATE OR REPLACE FUNCTION "public"."mask_phone"("p" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'pg_catalog'
    AS $$
  select case
    when p is null or p = '' then p
    when length(regexp_replace(p, '\D', '', 'g')) >= 4 then '(**) *****-' || right(regexp_replace(p, '\D', '', 'g'), 4)
    else '***' end
$$;


ALTER FUNCTION "public"."mask_phone"("p" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mask_phone"("p" "text") IS 'Segurança: mascara o telefone ((**) *****-1234) nas listagens.';


CREATE OR REPLACE FUNCTION "public"."normalize_partner_description"(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select lower(translate(btrim(p_text),
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
    'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'));
$function$;


ALTER FUNCTION "public"."normalize_partner_description"(p_text text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."normalize_partner_description"(p_text text) IS 'Jornada: texto da resposta ou do código do parceiro em minúsculas e sem acento, para casar com os de-paras (bancos e resultados).';


CREATE OR REPLACE FUNCTION "public"."normalize_screening_name"("p_name" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select translate(lower(btrim(p_name)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
$$;


ALTER FUNCTION "public"."normalize_screening_name"("p_name" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."normalize_screening_name"("p_name" "text") IS 'Screening: nome em minúsculas e sem acento, igual a screening_municipalities.normalized_name. Uso interno.';



CREATE OR REPLACE FUNCTION "public"."normalize_screening_text"("p_text" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select translate(lower(coalesce(p_text, '')),
                   'áàâãäéèêëíìîïóòôõöúùûüçñ',
                   'aaaaaeeeeiiiiooooouuuucn');
$$;


ALTER FUNCTION "public"."normalize_screening_text"("p_text" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."normalize_screening_text"("p_text" "text") IS 'Screening: texto em minúsculas e sem acento, para os filtros de termos. Uso interno.';


CREATE OR REPLACE FUNCTION "public"."recalculate_screening_search"("p_search_id" "uuid", "p_actor" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_search public.screening_searches%rowtype;
  v_offer record;
  v_reasons text[];
  v_excluded integer := 0;
  v_reopened integer := 0;
begin
  select * into v_search from public.screening_searches where id = p_search_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;

  -- Termos e alertas de termo de todos os lotes da busca
  update public.screening_offers o set
    alerts = (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(o.alerts) a
               where coalesce(a->>'type', '') not in ('term', 'excluded_term'))
             || x.terms,
    matched_terms = public.screening_matched_terms(x.terms)
  from (
    select i.id,
           public.screening_term_matches(v_search.exclusion_terms,
             coalesce(i.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(i.description, ''), 'excluded_term')
           || public.screening_term_matches(v_search.alert_terms,
             coalesce(i.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(i.description, ''), 'term') as terms
      from public.screening_offers i
     where i.search_id = p_search_id
  ) x
  where o.id = x.id;

  for v_offer in
    select id, status, exclusion_reasons, manager_id, seller_id, manufacture_year, model_year, subcategory_id, offer_value, fipe_value,
           offer_data->'channel' as channel,
           coalesce(offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(description, '') as search_text
      from public.screening_offers
     where search_id = p_search_id and status in ('preselected', 'excluded', 'enabled', 'enabled_error')
       and hidden_at is null and closed_at is null
     for update
  loop
    v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_offer.manager_id, v_offer.seller_id,
                                                        v_offer.manufacture_year, v_offer.model_year, v_offer.subcategory_id,
                                                        v_offer.search_text, v_offer.offer_value, v_offer.fipe_value, v_offer.channel);
    if v_offer.status = 'preselected' and cardinality(v_reasons) > 0 then
      update public.screening_offers set status = 'excluded', exclusion_reasons = v_reasons where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'EXCLUDE', 'preselected', 'excluded', coalesce(p_actor, 'system'),
              jsonb_build_object('reason', 'config_change', 'exclusion_reasons', to_jsonb(v_reasons)));
      v_excluded := v_excluded + 1;
    elsif v_offer.status = 'excluded' and cardinality(v_reasons) = 0 then
      update public.screening_offers set status = 'preselected', exclusion_reasons = '{}' where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'REOPEN', 'excluded', 'preselected', coalesce(p_actor, 'system'),
              jsonb_build_object('reason', 'config_change'));
      v_reopened := v_reopened + 1;
    elsif v_offer.status in ('excluded', 'enabled', 'enabled_error') and v_reasons is distinct from v_offer.exclusion_reasons then
      update public.screening_offers set exclusion_reasons = v_reasons where id = v_offer.id;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'excluded', v_excluded, 'reopened', v_reopened);
end;
$$;


ALTER FUNCTION "public"."recalculate_screening_search"("p_search_id" "uuid", "p_actor" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."recalculate_screening_search"("p_search_id" "uuid", "p_actor" "text") IS 'Screening: recalcula Pré-selecionado ⇄ Fora dos filtros dos lotes abertos da busca depois de mudar a configuração (uso interno das funções de cadastro).';



create or replace function public.archive_sent_notification(p_id uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  -- Uma operação só: se a gravação no histórico falhar, a linha continua na fila
  with sent as (
    delete from public.notification_outbox
     where id = p_id
       and status = 'sending'
    returning *
  )
  insert into public.notifications
    (id, context_type, visit_id, visit_update_id, simulation_id, simulation_update_id, channel, template_slug,
     recipient_type, recipient, subject, rendered_content, attachments, raw_payload, status, created_at)
  select id, context_type, visit_id, visit_update_id, simulation_id, simulation_update_id, channel, template_slug,
         recipient_type, recipient, subject, rendered_content, attachments, raw_payload, 'sent', created_at
    from sent;
  return found;
end;
$function$;


ALTER FUNCTION "public"."archive_sent_notification"("p_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."archive_sent_notification"("p_id" "uuid") IS 'Sistema: passa um e-mail enviado da fila (notification_outbox) para o histórico (notifications), numa operação só. Só vale para o que está em envio (sending); devolve false se não achou. Só db_edge_worker.';



create or replace function public.get_active_alert_recipients()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(
           jsonb_agg(jsonb_build_object('email', r.email, 'alert_categories', to_jsonb(r.alert_categories)) order by r.created_at, r.id),
           '[]'::jsonb)
    from public.notification_alert_recipients r
   where r.is_active;
$function$;


ALTER FUNCTION "public"."get_active_alert_recipients"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_active_alert_recipients"() IS 'Sistema: quem recebe os alertas hoje: só o e-mail e os grupos dos destinatários ativos. Só db_edge_worker.';



create or replace function public.get_active_route_partners()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('product_id', r.product_id, 'partner_id', r.partner_id) order by r.id), '[]'::jsonb)
    from (select c.id, c.partner_id,
                 case c.config_type when 'PRODUCT' then c.lookup_id when 'CATEGORY' then t.product_id end as product_id
            from public.orchestrator_configs c
            left join public.category_types t on c.config_type = 'CATEGORY' and t.id = c.lookup_id
           where c.is_active and c.partner_id is not null) r
   where r.product_id is not null;
$function$;


ALTER FUNCTION "public"."get_active_route_partners"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_active_route_partners"() IS 'Sistema: parceiros com rota ativa (orchestrator_configs) em cada produto, pela rota do produto ou da categoria dele. Só db_edge_worker, pela Edge Function manage-backoffice-users nos pedidos de acesso.';



create or replace function public.get_home_routes()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'home_key', c.home_key, 'home_status', c.home_status, 'home_order', c.home_order,
           'home_offer_filter', c.home_offer_filter, 'offer_query_keyword', c.offer_query_keyword,
           'entity_type', c.entity_type, 'is_active', c.is_active, 'rules', c.rules) order by c.id), '[]'::jsonb)
    from public.orchestrator_configs c
   where c.home_key is not null;
$function$;


ALTER FUNCTION "public"."get_home_routes"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_home_routes"() IS 'Sistema: rotas (orchestrator_configs) que têm botão na home, inclusive as inativas, só com as colunas que decidem como o botão aparece. Só db_edge_worker, pela home com e sem login.';



create or replace function public.get_journey_routes(p_event_id bigint, p_seller_id bigint, p_product_id bigint, p_subcategory_id bigint, p_category_id bigint, p_entity_type text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'config_type', c.config_type, 'lookup_id', c.lookup_id, 'page_url', c.page_url,
           'partner_id', c.partner_id, 'is_integrated', c.is_integrated, 'integration_method', c.integration_method,
           'integration_details', c.integration_details, 'rules', c.rules, 'consent_configs', c.consent_configs,
           'page_configs', c.page_configs, 'page_faqs', c.page_faqs) order by c.id), '[]'::jsonb)
    from public.orchestrator_configs c
   where c.is_active
     and c.entity_type in (p_entity_type, 'PF+PJ')
     and ((c.config_type = 'EVENT' and c.lookup_id = p_event_id)
       or (c.config_type = 'SELLER' and c.lookup_id = p_seller_id)
       or (c.config_type = 'PRODUCT' and c.lookup_id = p_product_id)
       or (c.config_type = 'SUBCATEGORY' and c.lookup_id = p_subcategory_id)
       or (c.config_type = 'CATEGORY' and c.lookup_id = p_category_id));
$function$;


ALTER FUNCTION "public"."get_journey_routes"("p_event_id" bigint, "p_seller_id" bigint, "p_product_id" bigint, "p_subcategory_id" bigint, "p_category_id" bigint, "p_entity_type" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_journey_routes"("p_event_id" bigint, "p_seller_id" bigint, "p_product_id" bigint, "p_subcategory_id" bigint, "p_category_id" bigint, "p_entity_type" "text") IS 'Sistema: rotas ativas (orchestrator_configs) do evento, vendedor, produto, subcategoria ou categoria, para o perfil PF ou PJ. Quem escolhe a rota pela prioridade é a Edge Function. Só db_edge_worker, pela jornada e pela simulação.';



create or replace function public.get_offer_search_routes(p_product_id bigint)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'offer_query_keyword', c.offer_query_keyword, 'rules', c.rules) order by c.id), '[]'::jsonb)
    from public.orchestrator_configs c
    join public.category_types t on t.id = c.lookup_id
   where c.config_type = 'CATEGORY'
     and c.home_key is not null
     and t.product_id = p_product_id;
$function$;


ALTER FUNCTION "public"."get_offer_search_routes"("p_product_id" bigint) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_offer_search_routes"("p_product_id" bigint) IS 'Sistema: palavra da busca de lotes e regras das rotas (orchestrator_configs) das categorias de um produto. Só db_edge_worker, pela lista de ofertas com e sem login.';



CREATE OR REPLACE FUNCTION "public"."get_partner_product_names"()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'partners', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from public.partners p), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name) from public.product_types t), '[]'::jsonb)
  );
$function$;


ALTER FUNCTION "public"."get_partner_product_names"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_partner_product_names"() IS 'Sistema: id e nome de todos os parceiros e produtos, inclusive os inativos. Só db_edge_worker, pelos pedidos de acesso ao backoffice e pelos e-mails de alerta.';


create or replace function public.get_pending_login_locations(p_limit integer)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'ip_address', p.ip_address) order by p.created_at), '[]'::jsonb)
    from (
      select id, ip_address, created_at
        from public.login_history
       where city = 'N/A'
       order by created_at
       limit least(greatest(coalesce(p_limit, 30), 1), 100)
    ) p;
$function$;


ALTER FUNCTION "public"."get_pending_login_locations"("p_limit" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_pending_login_locations"("p_limit" integer) IS 'Segurança: acessos ao backoffice que ainda estão sem cidade, do mais antigo para o mais novo: só o id e o IP, no máximo 100 por vez. Usada pelo job que completa a cidade. Só db_edge_worker.';



create or replace function public.save_login_location(p_id uuid, p_country text, p_state text, p_city text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_country is null or p_country !~ '^[A-Z]{2}$' then
    return false;
  end if;

  update public.login_history
     set country = p_country,
         state = coalesce(left(nullif(btrim(p_state), ''), 120), 'N/A'),
         city = coalesce(left(nullif(btrim(p_city), ''), 120), 'N/A')
   where id = p_id
     and city = 'N/A';
  return found;
end;
$function$;


ALTER FUNCTION "public"."save_login_location"("p_id" "uuid", "p_country" "text", "p_state" "text", "p_city" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_login_location"("p_id" "uuid", "p_country" "text", "p_state" "text", "p_city" "text") IS 'Segurança: completa país, estado e cidade de um acesso ao backoffice que ainda está sem cidade; não muda mais nada nem acesso já completo. Devolve false se não gravou. Só db_edge_worker.';



CREATE OR REPLACE FUNCTION "public"."register_access_log"("_email" "text", "_event" "text", "_success" boolean, "_failure_reason" "text", "_origin_details" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
    INSERT INTO public.login_history (
        email,
        event,
        success,
        failure_reason,
        origin_details
    ) VALUES (
        _email,
        _event,
        _success,
        _failure_reason,
        _origin_details
    );
END;
$$;


ALTER FUNCTION "public"."register_access_log"("_email" "text", "_event" "text", "_success" boolean, "_failure_reason" "text", "_origin_details" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."register_access_log"("_email" "text", "_event" "text", "_success" boolean, "_failure_reason" "text", "_origin_details" "jsonb") IS 'Segurança: grava uma linha em login_history (e-mail, evento, sucesso, motivo, origem). Sem uso: ninguém tem permissão de chamar.';



CREATE OR REPLACE FUNCTION "public"."route_simulations_to_update"("p_payload" "jsonb") RETURNS TABLE("is_visit" boolean, "item_id" "uuid", "change_whatsapp" boolean, "change_validity" boolean, "expires_now" boolean, "old_whatsapp" "text", "old_validity" integer, "new_validity" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
  with route as (
    -- A rota como vai ser salva
    select p_payload->>'id' as id,
           coalesce(nullif(p_payload->'integration_details'->>'urlWhatsApp', ''),
                    nullif(p_payload->'integration_details'->>'whatsapp_number', '')) as whatsapp,
           case when p_payload->'rules'->>'simulation_validity_days' ~ '^[0-9]{1,6}$'
                then nullif((p_payload->'rules'->>'simulation_validity_days')::integer, 0) end as validity,
           case when p_payload->'rules'->>'payment_fees_valid_from' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
                then (p_payload->'rules'->>'payment_fees_valid_from')::date::timestamp at time zone 'America/Sao_Paulo' end as fees_from
  ),
  stored as (
    -- Cartão (8) não usa validade, nem o crédito (6, 7) já enviado ao banco: a
    -- validade só vale sem status, 0 pendente envio, 8 falha, 9 com ofertas e 10 sem ofertas (a mesma regra de get_customer_simulations)
    select false as is_visit, s.id, s.created_at, s.raw_payload,
           s.product_id is distinct from 8
             and not (coalesce(s.product_id, 0) in (6, 7) and coalesce(s.status_id, 0) not in (0, 8, 9, 10)) as uses_validity,
           s.product_id is not distinct from 8 as is_card
      from public.simulations s, route r
     where s.raw_payload->>'orchestrator_config_id' = r.id
       -- Todos os lotes encerrados: não muda mais
       and (not exists (select 1 from public.simulation_offers so where so.simulation_id = s.id)
            or exists (select 1 from public.simulation_offers so where so.simulation_id = s.id and so.offer_available is distinct from false))
    union all
    -- Consultas de seguro (9, 10), com ou sem ida ao site do parceiro: a regra fica gravada na visita
    select true, vu.id, vu.created_at, vu.raw_payload, true, false
      from public.visit_updates vu, route r
     where (vu.action_description = 'REDIRECT_PARTNER_PAGE'
            or (vu.product_id in (9, 10) and vu.action in ('CONSULT', 'REDIRECT', 'CONTACT')))
       and vu.raw_payload->>'orchestrator_config_id' = r.id
  ),
  valued as (
    select st.*,
           coalesce(nullif(st.raw_payload->'integration_details'->>'urlWhatsApp', ''),
                    nullif(st.raw_payload->'integration_details'->>'whatsapp_number', '')) as whatsapp,
           case when st.raw_payload->'rules'->>'simulation_validity_days' ~ '^[0-9]{1,6}$'
                then nullif((st.raw_payload->'rules'->>'simulation_validity_days')::integer, 0) end as validity
      from stored st
  ),
  -- Só as não expiradas: pela validade gravada nelas; no cartão, pela vigência das tarifas
  compared as (
    select v.is_visit, v.id, v.created_at, v.whatsapp, v.validity, r.validity as next_validity,
           v.whatsapp is distinct from r.whatsapp as change_whatsapp,
           v.uses_validity and v.validity is distinct from r.validity as change_validity
      from valued v, route r
     where not (v.uses_validity and v.validity is not null and v.created_at < now() - v.validity * interval '24 hours')
       and not (v.is_card and r.fees_from is not null and v.created_at < r.fees_from)
  )
  select c.is_visit, c.id, c.change_whatsapp, c.change_validity,
         c.change_validity and c.next_validity is not null and c.created_at < now() - c.next_validity * interval '24 hours',
         c.whatsapp, c.validity, c.next_validity
    from compared c
   where c.change_whatsapp or c.change_validity;
$_$;


ALTER FUNCTION "public"."route_simulations_to_update"("p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."route_simulations_to_update"("p_payload" "jsonb") IS 'Backoffice: Rotas — simulações não expiradas da rota (e consultas, no seguro) em que o WhatsApp ou a validade ficaria diferente. Interna: usada ao contar e ao salvar, para as duas contas serem a mesma.';


CREATE OR REPLACE FUNCTION "public"."save_backoffice_orchestrator_config"("p_payload" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  -- O que o admin marcou para mudar também nas simulações já feitas; sem isto, a mudança vale só para as novas
  v_whatsapp boolean := coalesce((p_payload->'update_simulations'->>'whatsapp')::boolean, false);
  v_validity boolean := coalesce((p_payload->'update_simulations'->>'validity')::boolean, false);
  v_updated integer := 0;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then raise exception 'forbidden'; end if;
  if p_payload ? 'id' then
    update orchestrator_configs set
      lookup_id = (p_payload->>'lookup_id')::bigint,
      config_type = p_payload->>'config_type',
      entity_type = p_payload->>'entity_type',
      page_url = p_payload->>'page_url',
      integration_method = p_payload->>'integration_method',
      partner_id = (p_payload->>'partner_id')::bigint,
      is_active = (p_payload->>'is_active')::boolean,
      home_key = nullif(trim(p_payload->>'home_key'), ''),
      home_status = coalesce(nullif(p_payload->>'home_status', ''), 'hidden'),
      home_order = nullif(p_payload->>'home_order', '')::int,
      home_offer_filter = case when p_payload ? 'home_offer_filter' then nullif(trim(p_payload->>'home_offer_filter'), '') else home_offer_filter end,
      offer_query_keyword = case when p_payload ? 'offer_query_keyword' then nullif(trim(p_payload->>'offer_query_keyword'), '') else offer_query_keyword end,
      is_integrated = (p_payload->>'is_integrated')::boolean,
      integration_details = p_payload->'integration_details',
      rules = p_payload->'rules',
      page_configs = p_payload->'page_configs',
      consent_configs = p_payload->'consent_configs',
      page_faqs = p_payload->'page_faqs',
      updated_at = now(),
      updated_by = lower(auth.email())
    where id = (p_payload->>'id')::bigint;

    if v_whatsapp or v_validity then
      with chosen as materialized (
        select c.is_visit, c.item_id, c.new_validity, c.change_whatsapp and v_whatsapp as whatsapp, c.change_validity and v_validity as validity,
               -- Fica gravado na própria simulação quem mudou, quando, e o valor de antes e de depois
               jsonb_build_object('at', now(), 'by', lower(auth.email()), 'orchestrator_config_id', (p_payload->>'id')::bigint)
                 || case when c.change_whatsapp and v_whatsapp then jsonb_build_object('whatsapp', jsonb_build_object('from', c.old_whatsapp,
                      'to', coalesce(nullif(p_payload->'integration_details'->>'urlWhatsApp', ''), nullif(p_payload->'integration_details'->>'whatsapp_number', '')))) else '{}'::jsonb end
                 || case when c.change_validity and v_validity then jsonb_build_object('simulation_validity_days', jsonb_build_object('from', c.old_validity,
                      'to', c.new_validity)) else '{}'::jsonb end as log
          from public.route_simulations_to_update(p_payload) c
         where (c.change_whatsapp and v_whatsapp) or (c.change_validity and v_validity)
      ),
      simulations_done as (
        update public.simulations s
           set raw_payload = s.raw_payload
             || case when c.whatsapp then jsonb_build_object('integration_details', jsonb_build_object(
                  'urlWhatsApp', p_payload->'integration_details'->'urlWhatsApp', 'whatsapp_number', p_payload->'integration_details'->'whatsapp_number')) else '{}'::jsonb end
             || case when c.validity then jsonb_build_object('rules', (coalesce(nullif(s.raw_payload->'rules', 'null'::jsonb), '{}'::jsonb) - 'simulation_validity_days')
                  || case when c.new_validity is null then '{}'::jsonb else jsonb_build_object('simulation_validity_days', c.new_validity) end) else '{}'::jsonb end
             || jsonb_build_object('rule_updates', coalesce(s.raw_payload->'rule_updates', '[]'::jsonb) || c.log)
          from chosen c
         where not c.is_visit and s.id = c.item_id
        returning 1
      ),
      visits_done as (
        update public.visit_updates vu
           set raw_payload = vu.raw_payload
             || case when c.whatsapp then jsonb_build_object('integration_details', coalesce(nullif(vu.raw_payload->'integration_details', 'null'::jsonb), '{}'::jsonb) || jsonb_build_object(
                  'urlWhatsApp', p_payload->'integration_details'->'urlWhatsApp', 'whatsapp_number', p_payload->'integration_details'->'whatsapp_number')) else '{}'::jsonb end
             || case when c.validity then jsonb_build_object('rules', (coalesce(nullif(vu.raw_payload->'rules', 'null'::jsonb), '{}'::jsonb) - 'simulation_validity_days')
                  || case when c.new_validity is null then '{}'::jsonb else jsonb_build_object('simulation_validity_days', c.new_validity) end) else '{}'::jsonb end
             || jsonb_build_object('rule_updates', coalesce(vu.raw_payload->'rule_updates', '[]'::jsonb) || c.log)
          from chosen c
         where c.is_visit and vu.id = c.item_id
        returning 1
      )
      select (select count(*) from simulations_done) + (select count(*) from visits_done) into v_updated;
    end if;
  else
    insert into orchestrator_configs (
      lookup_id, config_type, entity_type, page_url, integration_method, partner_id, is_active,
      home_key, home_status, home_order, home_offer_filter, offer_query_keyword, is_integrated,
      integration_details, rules, page_configs, consent_configs, page_faqs, created_by, updated_by
    ) values (
      (p_payload->>'lookup_id')::bigint, p_payload->>'config_type', p_payload->>'entity_type', p_payload->>'page_url',
      p_payload->>'integration_method', (p_payload->>'partner_id')::bigint, coalesce((p_payload->>'is_active')::boolean, true),
      nullif(trim(p_payload->>'home_key'), ''), coalesce(nullif(p_payload->>'home_status', ''), 'hidden'),
      nullif(p_payload->>'home_order', '')::int, nullif(trim(p_payload->>'home_offer_filter'), ''),
      nullif(trim(p_payload->>'offer_query_keyword'), ''),
      coalesce((p_payload->>'is_integrated')::boolean, true), p_payload->'integration_details', p_payload->'rules',
      p_payload->'page_configs', p_payload->'consent_configs', p_payload->'page_faqs',
      lower(auth.email()), lower(auth.email())
    );
  end if;
  return jsonb_build_object('updated_simulations', v_updated);
end;
$$;


ALTER FUNCTION "public"."save_backoffice_orchestrator_config"("p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_backoffice_orchestrator_config"("p_payload" "jsonb") IS 'Backoffice: Rotas — cria ou altera uma configuração de rota (orchestrator_configs: rules, page_configs, page_faqs, consent_configs). Se o admin marcar, muda também o WhatsApp e a validade das simulações não expiradas da rota, na mesma gravação, e devolve quantas mudaram. Só admin.';


create or replace function public.save_offer_statuses(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_visit integer := 0;
  v_simulation integer := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'invalid_items');
  end if;
  if jsonb_array_length(p_items) > 500 then
    return jsonb_build_object('ok', false, 'error', 'too_many_items');
  end if;

  with items as (
    select distinct on (x->>'offer_id')
           x->>'offer_id' as offer_id,
           (x->>'offer_available')::boolean as available,
           case when jsonb_typeof(x->'offer_value') = 'number' then (x->>'offer_value')::numeric end as value
      from jsonb_array_elements(p_items) x
     where nullif(x->>'offer_id', '') is not null
       and jsonb_typeof(x->'offer_available') = 'boolean'
  )
  update public.visit_offers vo
     set offer_available = i.available,
         offer_checked_at = now(),
         offer_value = case when i.available and i.value is not null then i.value else vo.offer_value end
    from items i
   where vo.offer_id = i.offer_id
     and vo.offer_available is not false;
  get diagnostics v_visit = row_count;

  with items as (
    select distinct on (x->>'offer_id')
           x->>'offer_id' as offer_id,
           (x->>'offer_available')::boolean as available,
           case when jsonb_typeof(x->'offer_value') = 'number' then (x->>'offer_value')::numeric end as value
      from jsonb_array_elements(p_items) x
     where nullif(x->>'offer_id', '') is not null
       and jsonb_typeof(x->'offer_available') = 'boolean'
  )
  update public.simulation_offers so
     set offer_available = i.available,
         offer_checked_at = now(),
         offer_current_value = case when i.available and i.value is not null then i.value else so.offer_current_value end
    from items i
   where so.offer_id = i.offer_id
     and so.offer_available is not false;
  get diagnostics v_simulation = row_count;

  return jsonb_build_object('ok', true, 'visit_offers', v_visit, 'simulation_offers', v_simulation);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'database_error');
end;
$$;


ALTER FUNCTION "public"."save_offer_statuses"("p_items" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_offer_statuses"("p_items" "jsonb") IS 'Jornada: grava a situação do lote lida na Superbid (offer_available, offer_checked_at e valor) em visit_offers e simulation_offers, só onde offer_available é true ou null. Só db_edge_worker (Screening e sbx-simulation-query).';



CREATE OR REPLACE FUNCTION "public"."save_screening_blocked_seller"("p_search_id" "uuid", "p_seller_id" "text", "p_seller_name" "text" DEFAULT NULL::"text", "p_reason" "text" DEFAULT NULL::"text", "p_is_active" boolean DEFAULT true) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  v_id uuid;
  v_seller text := nullif(btrim(coalesce(p_seller_id, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_seller is null or length(v_seller) > 50 then
    return jsonb_build_object('ok', false, 'error', 'invalid_seller_id');
  end if;
  if not exists (select 1 from public.screening_searches where id = p_search_id) then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'reason_too_long');
  end if;
  -- Já cadastrado: atualiza (desbloquear ou religar mantém o motivo gravado se não vier outro)
  update public.screening_blocked_sellers set
    seller_name = coalesce(nullif(left(btrim(coalesce(p_seller_name, '')), 200), ''), seller_name),
    reason = coalesce(v_reason, reason),
    is_active = coalesce(p_is_active, true),
    updated_by = v_actor.email
  where search_id = p_search_id and seller_id = v_seller
  returning id into v_id;
  if v_id is not null then
    -- Recalcula os lotes já gravados da busca (agente, vendedor, ano, subcategoria)
  perform public.recalculate_screening_search(p_search_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  -- Bloqueio novo exige motivo
  if v_reason is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;
  insert into public.screening_blocked_sellers (search_id, seller_id, seller_name, reason, is_active, created_by, updated_by)
  values (p_search_id, v_seller, nullif(left(btrim(coalesce(p_seller_name, '')), 200), ''), v_reason,
          coalesce(p_is_active, true), v_actor.email, v_actor.email)
  returning id into v_id;
  -- Recalcula os lotes já gravados da busca (agente, vendedor, ano, subcategoria)
  perform public.recalculate_screening_search(p_search_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;


ALTER FUNCTION "public"."save_screening_blocked_seller"("p_search_id" "uuid", "p_seller_id" "text", "p_seller_name" "text", "p_reason" "text", "p_is_active" boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_blocked_seller"("p_search_id" "uuid", "p_seller_id" "text", "p_seller_name" "text", "p_reason" "text", "p_is_active" boolean) IS 'Screening: vendedor bloqueado na busca (motivo obrigatório no bloqueio novo). Só admin do Screening.';



CREATE OR REPLACE FUNCTION "public"."save_screening_event_review"("p_event_id" bigint, "p_reason" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_offer record;
  v_count integer := 0;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null or v_actor.role not in ('manager', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_event_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_event');
  end if;
  if v_reason is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;
  if length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'reason_too_long');
  end if;

  v_ip := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', '')
  );

  for v_offer in
    select id, status, exclusion_reasons from public.screening_offers
     where event_id = p_event_id and status in ('preselected', 'approved', 'excluded')
     for update
  loop
    update public.screening_offers set
      status = 'rejected', exclusion_reasons = '{}', reviewed_by = v_actor.email, reviewed_at = now(), review_reason = v_reason
    where id = v_offer.id;
    insert into public.screening_offer_updates (
      screening_offer_id, operation, previous_status, status, actor, reason, ip_address, country, user_agent, details
    ) values (
      v_offer.id, 'REJECT', v_offer.status, 'rejected', v_actor.email, v_reason, left(v_ip, 100),
      nullif(v_headers->>'cf-ipcountry', ''), left(nullif(v_headers->>'user-agent', ''), 500),
      jsonb_build_object('event_id', p_event_id, 'scope', 'event')
        || case when v_offer.status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_offer.exclusion_reasons)) else '{}'::jsonb end
    );
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'count', v_count);
end;
$$;


ALTER FUNCTION "public"."save_screening_event_review"("p_event_id" bigint, "p_reason" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_event_review"("p_event_id" bigint, "p_reason" "text") IS 'Screening: retira (rejected, com motivo) todos os lotes abertos de um evento — pré-selecionados, aprovados e fora dos filtros.';



CREATE OR REPLACE FUNCTION "public"."save_screening_financing"("p_screening_offer_id" "uuid", "p_actor" "text", "p_payload" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_offer public.screening_offers%rowtype;
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_action text := p_payload->>'action';
  v_reason text := nullif(btrim(coalesce(p_payload->>'reason', '')), '');
  v_status text;
  v_operation text;
begin
  if v_actor !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or p_payload is null or jsonb_typeof(p_payload) <> 'object'
     or v_action is null or v_action not in ('enable', 'back_to_approved', 'reject') then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_action = 'enable' and v_offer.status in ('approved', 'enabled_error') then
    v_status := 'enabled'; v_operation := 'ENABLE';
  elsif v_action = 'back_to_approved' and v_offer.status = 'enabled' then
    v_status := 'approved'; v_operation := 'DISABLE';
  elsif v_action = 'reject' and v_offer.status in ('enabled', 'enabled_error') then
    if v_reason is null then
      return jsonb_build_object('ok', false, 'error', 'reason_required');
    end if;
    v_status := 'rejected'; v_operation := 'REJECT';
  else
    return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'status', v_offer.status);
  end if;

  update public.screening_offers set
    status = v_status,
    exclusion_reasons = case when v_status = 'enabled' then v_offer.exclusion_reasons else '{}' end,
    -- Corrigido pelo Webdesk: palavra + Sim + Código Fipe gravados (a próxima busca confirma)
    offer_data = case when v_action = 'enable' and v_offer.offer_data ? 'financing'
                      then jsonb_set(v_offer.offer_data, '{financing,missing}', '[]'::jsonb) else v_offer.offer_data end,
    enabled_at = case when v_status = 'enabled' then now() else enabled_at end,
    reviewed_by = case when v_operation = 'REJECT' then v_actor else reviewed_by end,
    reviewed_at = case when v_operation = 'REJECT' then now() else reviewed_at end,
    review_reason = case when v_operation = 'REJECT' then v_reason else null end
  where id = v_offer.id;

  insert into public.screening_offer_updates (
    screening_offer_id, operation, previous_status, status, actor, reason, ip_address, country, user_agent, details
  ) values (
    v_offer.id, v_operation, v_offer.status, v_status, v_actor, v_reason,
    left(nullif(p_payload->>'ip', ''), 100), left(nullif(p_payload->>'country', ''), 10),
    left(nullif(p_payload->>'user_agent', ''), 500),
    jsonb_build_object(
      'source', 'financing_button',
      'action', v_action,
      'product_id', p_payload->'product_id',
      'environment', left(coalesce(p_payload->>'environment', ''), 20))
  );
  return jsonb_build_object('ok', true, 'status', v_status);
end;
$_$;


ALTER FUNCTION "public"."save_screening_financing"("p_screening_offer_id" "uuid", "p_actor" "text", "p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_financing"("p_screening_offer_id" "uuid", "p_actor" "text", "p_payload" "jsonb") IS 'Screening: depois de gravar o produto no Webdesk — enable (aprovado→habilitado), back_to_approved (habilitado→aprovado) ou reject (habilitado→retirado, com motivo).';



CREATE OR REPLACE FUNCTION "public"."save_screening_manager"("p_search_id" "uuid", "p_manager_id" bigint, "p_manager_name" "text" DEFAULT NULL::"text", "p_is_active" boolean DEFAULT true) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  v_id uuid;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_manager_id is null or p_manager_id <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_manager_id');
  end if;
  if not exists (select 1 from public.screening_searches where id = p_search_id) then
    return jsonb_build_object('ok', false, 'error', 'search_not_found');
  end if;
  insert into public.screening_managers (search_id, manager_id, manager_name, is_active, created_by, updated_by)
  values (p_search_id, p_manager_id, nullif(left(btrim(coalesce(p_manager_name, '')), 200), ''),
          coalesce(p_is_active, true), v_actor.email, v_actor.email)
  on conflict (search_id, manager_id) do update set
    manager_name = coalesce(excluded.manager_name, screening_managers.manager_name),
    is_active = excluded.is_active,
    updated_by = v_actor.email
  returning id into v_id;
  -- Recalcula os lotes já gravados da busca (agente, vendedor, ano, subcategoria)
  perform public.recalculate_screening_search(p_search_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;


ALTER FUNCTION "public"."save_screening_manager"("p_search_id" "uuid", "p_manager_id" bigint, "p_manager_name" "text", "p_is_active" boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_manager"("p_search_id" "uuid", "p_manager_id" bigint, "p_manager_name" "text", "p_is_active" boolean) IS 'Screening: agente aceito na busca (liga/desliga). Só admin do Screening.';



CREATE OR REPLACE FUNCTION "public"."save_screening_offer"(p_run_id uuid, p_search_id uuid, p_offer jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_run public.screening_runs%rowtype;
  v_search public.screening_searches%rowtype;
  v_old public.screening_offers%rowtype;
  v_exists boolean;
  v_offer_id bigint;
  v_manager_id bigint;
  v_seller_id text;
  v_subcategory_id integer;
  v_manufacture_year integer;
  v_model_year integer;
  v_city text;
  v_state text;
  v_is_private boolean;
  v_has_keyword boolean;
  v_is_closed boolean;
  v_data_complete boolean;
  v_reasons text[] := '{}';
  v_alerts jsonb;
  v_distance numeric;
  v_city_found boolean := false;
  v_status text;
  v_operation text;
  v_hide boolean := false;
  v_id uuid;
  v_text text;
  v_terms jsonb;
  v_accepts boolean;
  v_fipe_code text;
  v_on boolean;
  v_target text;
  v_missing text[] := '{}';
  v_fin jsonb;
  v_closed_reason text;
begin
  -- Execução e busca
  select * into v_run from public.screening_runs where id = p_run_id;
  if not found or v_run.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  select * into v_search from public.screening_searches where id = p_search_id;
  if not found or not v_search.is_active
     or (cardinality(v_run.search_ids) > 0 and not (p_search_id = any (v_run.search_ids))) then
    return jsonb_build_object('ok', false, 'error', 'search_not_in_run');
  end if;

  -- Entrada
  if p_offer is null or jsonb_typeof(p_offer) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  begin
    v_offer_id := (p_offer->>'offer_id')::bigint;
    v_manager_id := nullif(p_offer->>'manager_id', '')::bigint;
    v_subcategory_id := nullif(p_offer->>'subcategory_id', '')::integer;
    v_manufacture_year := nullif(p_offer->>'manufacture_year', '')::integer;
    v_model_year := nullif(p_offer->>'model_year', '')::integer;
    v_is_private := coalesce((p_offer->>'is_private_event')::boolean, false);
    v_has_keyword := coalesce((p_offer->>'has_financing_keyword')::boolean, false);
    v_is_closed := coalesce((p_offer->>'is_closed')::boolean, false);
    v_data_complete := coalesce((p_offer->>'data_complete')::boolean, false);
    v_accepts := coalesce((p_offer->>'accepts_financing')::boolean, false);
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end;
  if v_offer_id is null or v_offer_id <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  if p_offer ? 'offer_data' and jsonb_typeof(p_offer->'offer_data') <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  if p_offer ? 'alerts' and jsonb_typeof(p_offer->'alerts') <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'invalid_offer');
  end if;
  v_seller_id := nullif(btrim(p_offer->>'seller_id'), '');
  v_city := nullif(btrim(p_offer->>'city'), '');
  v_state := upper(nullif(btrim(p_offer->>'state'), ''));
  if v_state is not null and v_state !~ '^[A-Z]{2}$' then
    v_state := null;
  end if;

  select * into v_old from public.screening_offers where offer_id = v_offer_id;
  v_exists := found;
  -- O lote é de uma busca só. Veio aberto em outra: a Superbid mudou o tipo dele, e ele passa para ela
  if v_exists and v_old.search_id <> p_search_id and v_is_closed then
    return jsonb_build_object('ok', true, 'skipped', 'other_search', 'status', v_old.status);
  end if;
  -- Lote conhecido: campo que não veio (ex.: lote encerrado, fora da listagem) fica com o valor gravado
  if v_exists then
    if not (p_offer ? 'manager_id') then v_manager_id := v_old.manager_id; end if;
    if not (p_offer ? 'seller_id') then v_seller_id := v_old.seller_id; end if;
    if not (p_offer ? 'subcategory_id') then v_subcategory_id := v_old.subcategory_id; end if;
    if not (p_offer ? 'manufacture_year') then v_manufacture_year := v_old.manufacture_year; end if;
    if not (p_offer ? 'model_year') then v_model_year := v_old.model_year; end if;
    if not (p_offer ? 'is_private_event') then v_is_private := v_old.is_private_event; end if;
    v_city := coalesce(v_city, v_old.city);
    v_state := coalesce(v_state, v_old.state);
  end if;

  -- Motivos de exclusão (pela configuração da busca; mesma regra do recálculo)
  -- Sem ano na ficha: tira do título
  if v_manufacture_year is null then
    declare
      v_years integer[] := public.screening_years_from_title(
        coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description'));
    begin
      v_manufacture_year := v_years[1];
      v_model_year := coalesce(v_model_year, v_years[2]);
    end;
  end if;

  -- Texto para os termos: título (offer_data) + descrição; sem eles na entrada, os já gravados
  v_text := coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description', '')
            || ' | ' || coalesce(p_offer->>'description', v_old.description, '');
  v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_manager_id, v_seller_id,
                                                      v_manufacture_year, v_model_year, v_subcategory_id, v_text,
                                                      coalesce(nullif(p_offer->>'offer_value', '')::numeric, v_old.offer_value), v_old.fipe_value,
                                                      coalesce(p_offer->'offer_data'->'channel', v_old.offer_data->'channel'));

  -- Cidade (sem o " - UF" que a Superbid acrescenta), UF (deduzida pelo nome se vier vazia e o nome
  -- for único no país) e distância até a capital da UF: locate_screening_city
  select l.city, l.state, l.capital_distance_km, l.found
    into v_city, v_state, v_distance, v_city_found
    from public.locate_screening_city(v_city, v_state) l;

  -- Alertas: os da Edge Function (sem os tipos que o banco calcula) + os do banco
  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_alerts
    from jsonb_array_elements(coalesce(p_offer->'alerts', '[]'::jsonb)) a
   where jsonb_typeof(a) = 'object'
     and coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term');
  if v_is_private then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'private_event'));
  end if;
  if not v_city_found then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'city_not_found'));
  elsif v_search.max_capital_distance_km is not null and v_distance > v_search.max_capital_distance_km then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'capital_distance', 'value', v_distance));
  end if;
  -- Termos achados no título/descrição: os que tiram da lista (excluded_term) e os de alerta (term)
  v_terms := public.screening_term_matches(v_search.exclusion_terms, v_text, 'excluded_term')
          || public.screening_term_matches(v_search.alert_terms, v_text, 'term');
  v_alerts := v_alerts || v_terms;
  -- Busca com idade máxima e lote sem ano de fabricação: entra, com alerta
  if v_search.max_age_years is not null and v_manufacture_year is null then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'year_missing'));
  end if;

  -- Financiamento (A/F): ligado = palavra ou "Aceita financiamento" = Sim; completo = palavra + Sim
  -- + Código Fipe (só nas buscas com tabela FIPE). Ligado e incompleto = Habilitado com erro.
  v_fipe_code := nullif(btrim(coalesce(p_offer->>'superbid_fipe_code', '')), '');
  v_closed_reason := left(nullif(btrim(coalesce(p_offer->>'closed_reason', '')), ''), 50);
  v_on := v_has_keyword or v_accepts;
  if not v_has_keyword then v_missing := array_append(v_missing, 'keyword'); end if;
  if not v_accepts then v_missing := array_append(v_missing, 'accepts'); end if;
  if v_search.fipe_vehicle_type is not null and v_fipe_code is null then
    v_missing := array_append(v_missing, 'fipe_code');
  end if;
  v_target := case when cardinality(v_missing) = 0 then 'enabled' else 'enabled_error' end;
  -- Motor antigo (sem accepts_financing): só a palavra, sem "Habilitado com erro"
  if not (p_offer ? 'accepts_financing') then
    v_on := v_has_keyword;
    v_target := 'enabled';
    v_missing := '{}';
  end if;
  -- Lote lido na listagem (com os campos de financiamento): guarda em offer_data.financing
  if p_offer ? 'accepts_financing' then
    v_fin := jsonb_build_object('keyword', v_has_keyword, 'accepts', v_accepts, 'fipe_code', v_fipe_code,
                               'missing', to_jsonb(v_missing), 'read_at', now());
  end if;

  -- Situação
  if not v_exists then
    if v_on then v_status := v_target; v_operation := 'ENABLE';
    elsif cardinality(v_reasons) > 0 then v_status := 'excluded'; v_operation := 'EXCLUDE';
    else v_status := 'preselected'; v_operation := 'PRESELECT';
    end if;
  else
    v_status := v_old.status;
    if v_on and v_old.status is distinct from v_target then
      v_status := v_target; v_operation := 'ENABLE';
    elsif not v_on and v_old.status in ('enabled', 'enabled_error') then
      v_status := 'disabled'; v_operation := 'DISABLE';
    elsif v_old.status = 'preselected' and cardinality(v_reasons) > 0 then
      v_status := 'excluded'; v_operation := 'EXCLUDE';
    elsif v_old.status = 'excluded' and cardinality(v_reasons) = 0 then
      v_status := 'preselected'; v_operation := 'REOPEN';
    end if;
  end if;
  -- Lote encerrado (conferido pelo id): não muda de situação (sem a listagem, a palavra de
  -- financiamento não vem; um Habilitado vira "Habilitado encerrado" pelo closed_at)
  if v_is_closed and v_exists then
    v_status := v_old.status;
    v_operation := null;
  end if;
  -- Encerrado sem avaliação: some da tela (o HIDE vem depois da mudança de situação, se houver)
  if v_is_closed and v_status in ('preselected', 'excluded')
     and (not v_exists or v_old.hidden_at is null) then
    v_hide := true;
  end if;

  if not v_exists then
    insert into public.screening_offers (
      search_id, offer_id, event_id, event_description, is_private_event, manager_id, manager_name,
      seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year,
      offer_value, city, state, capital_distance_km, end_date, offer_data, description, alerts,
      data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, visits, matched_terms, mileage_km
    ) values (
      p_search_id, v_offer_id, nullif(p_offer->>'event_id', '')::bigint, left(p_offer->>'event_description', 500),
      v_is_private, v_manager_id, left(p_offer->>'manager_name', 200),
      v_seller_id, left(p_offer->>'seller_name', 200), v_subcategory_id, left(p_offer->>'subcategory_name', 200),
      v_manufacture_year, v_model_year, nullif(p_offer->>'offer_value', '')::numeric(14, 2),
      left(v_city, 120), v_state, v_distance, nullif(p_offer->>'end_date', '')::timestamptz,
      coalesce(p_offer->'offer_data', '{}'::jsonb) || case when v_fin is null then '{}'::jsonb else jsonb_build_object('financing', v_fin) end,
      p_offer->>'description', v_alerts,
      v_data_complete, case when v_data_complete then now() end,
      v_status, case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end,
      case when v_operation = 'ENABLE' then now() end, case when v_hide then now() end,
      case when v_is_closed then now() end, nullif(p_offer->>'visits', '')::integer,
      public.screening_matched_terms(v_terms),
      public.screening_mileage_from_text(v_text)
    )
    returning id into v_id;
  else
    v_id := v_old.id;
    update public.screening_offers set
      search_id = p_search_id,
      event_id = coalesce(nullif(p_offer->>'event_id', '')::bigint, event_id),
      event_description = coalesce(left(p_offer->>'event_description', 500), event_description),
      is_private_event = v_is_private,
      manager_id = v_manager_id,
      manager_name = coalesce(left(p_offer->>'manager_name', 200), manager_name),
      seller_id = v_seller_id,
      seller_name = coalesce(left(p_offer->>'seller_name', 200), seller_name),
      subcategory_id = v_subcategory_id,
      subcategory_name = coalesce(left(p_offer->>'subcategory_name', 200), subcategory_name),
      manufacture_year = v_manufacture_year,
      model_year = v_model_year,
      offer_value = coalesce(nullif(p_offer->>'offer_value', '')::numeric(14, 2), offer_value),
      visits = coalesce(nullif(p_offer->>'visits', '')::integer, visits),
      matched_terms = public.screening_matched_terms(v_terms),
      mileage_km = coalesce(public.screening_mileage_from_text(v_text), mileage_km),
      city = coalesce(left(v_city, 120), city),
      state = coalesce(v_state, state),
      capital_distance_km = case when v_city_found then v_distance else capital_distance_km end,
      end_date = coalesce(nullif(p_offer->>'end_date', '')::timestamptz, end_date),
      -- Oferta completa e descrição: só troca quando vierem (a Edge Function pula a busca completa
      -- de lote já completo e atualizado)
      offer_data = (case when p_offer ? 'offer_data' then p_offer->'offer_data' else offer_data end)
                   || case when coalesce(v_fin, offer_data->'financing') is null then '{}'::jsonb
                        else jsonb_build_object('financing', coalesce(v_fin, offer_data->'financing')) end,
      description = case when p_offer ? 'description' then p_offer->>'description' else description end,
      -- Sem alertas na entrada: mantém os da Edge Function já gravados e refaz os do banco
      alerts = case when p_offer ? 'alerts' then v_alerts
                    else (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(alerts) a
                          where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term'))
                         || v_alerts end,
      data_complete = data_complete or v_data_complete,
      fetched_at = case when v_data_complete then now() else fetched_at end,
      status = v_status,
      exclusion_reasons = case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end,
      enabled_at = case when v_operation = 'ENABLE' then now() else enabled_at end,
      hidden_at = case when v_hide then now() else hidden_at end,
      closed_at = case when v_is_closed then coalesce(closed_at, now()) else null end,
      last_seen_at = case when v_is_closed then last_seen_at else now() end
    where id = v_id;
  end if;

  -- Histórico
  if v_operation is not null then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, v_operation, case when v_exists then v_old.status end, v_status, 'system',
            jsonb_build_object('run_id', p_run_id)
            || case when v_status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_reasons))
                    else '{}'::jsonb end
            || case when v_status = 'enabled_error' then jsonb_build_object('missing', to_jsonb(v_missing))
                    else '{}'::jsonb end);
  end if;
  if v_hide then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, 'HIDE', v_status, v_status, 'system',
            jsonb_build_object('run_id', p_run_id) || case when v_closed_reason is null then '{}'::jsonb
                    else jsonb_build_object('reason', v_closed_reason) end);
  end if;
  -- Encerrado sem sumir da tela (Habilitado, Aprovado, Retirado...): registro CLOSE com o motivo
  if v_is_closed and v_exists and v_old.closed_at is null and not v_hide and v_closed_reason is not null then
    insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
    values (v_id, 'CLOSE', v_status, v_status, 'system', jsonb_build_object('run_id', p_run_id, 'reason', v_closed_reason));
  end if;

  return jsonb_build_object('ok', true, 'status', v_status, 'operation', v_operation, 'hidden', v_hide,
                            'is_new', not v_exists,
                            'exclusion_reasons', to_jsonb(case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end));
end;
$function$;


ALTER FUNCTION "public"."save_screening_offer"("p_run_id" "uuid", "p_search_id" "uuid", "p_offer" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_offer"("p_run_id" "uuid", "p_search_id" "uuid", "p_offer" "jsonb") IS 'Screening: grava um lote da busca. O banco decide a situação e os motivos de exclusão, calcula a distância até a capital e grava o histórico em screening_offer_updates.';



CREATE OR REPLACE FUNCTION "public"."save_screening_offer_fipe"("p_screening_offer_id" "uuid", "p_result" "jsonb", "p_actor" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_offer public.screening_offers%rowtype;
  v_status text := p_result->>'status';
  v_first jsonb;
  v_code text;
  v_value numeric(14,2);
  v_reasons text[];
  v_below boolean := false;
begin
  if p_result is null or jsonb_typeof(p_result) <> 'object' or v_status is null or v_status not in ('found', 'options', 'not_found', 'chosen') then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  -- chosen: a pessoa escolheu uma das versões já gravadas (fipe_candidates) pelo Código Fipe
  if v_status = 'chosen' then
    select c into v_first from jsonb_array_elements(v_offer.fipe_candidates) c
     where c->>'fipe_code' = p_result->>'fipe_code' limit 1;
    if v_first is null then
      return jsonb_build_object('ok', false, 'error', 'fipe_not_in_candidates');
    end if;
    v_status := 'found';
  elsif v_status = 'found' then
    v_first := p_result->'candidates'->0;
  end if;

  v_code := nullif(v_first->>'fipe_code', '');
  if v_code is not null and v_code !~ '^\d{6}-\d$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_fipe_code');
  end if;
  -- "R$ 478.440,00" -> 478440.00
  begin
    v_value := nullif(replace(replace(regexp_replace(coalesce(v_first->>'price', ''), '[^0-9,.]', '', 'g'), '.', ''), ',', '.'), '')::numeric;
  exception when others then
    v_value := null;
  end;

  update public.screening_offers set
    fipe_code = v_code,
    fipe_model = case when v_status = 'found' then nullif(left(v_first->>'model', 200), '') end,
    fipe_value = case when v_value > 0 then v_value end,
    fipe_reference = case when v_status = 'found' then nullif(left(v_first->>'reference_month', 40), '') end,
    fipe_status = v_status,
    fipe_candidates = case when v_status = 'options' then coalesce(p_result->'candidates', '[]'::jsonb) else '[]'::jsonb end,
    fipe_checked_at = now()
  where id = v_offer.id;

  -- Corte pela FIPE: só pré-selecionado sai sozinho; aprovado fica (decisão de quem aprovou)
  if v_offer.status = 'preselected' and v_value > 0 then
    v_reasons := public.get_screening_exclusion_reasons(v_offer.search_id, v_offer.manager_id, v_offer.seller_id,
      v_offer.manufacture_year, v_offer.model_year, v_offer.subcategory_id,
      coalesce(v_offer.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(v_offer.description, ''),
      v_offer.offer_value, v_value, v_offer.offer_data->'channel');
    if 'below_fipe' = any (v_reasons) then
      v_below := true;
      update public.screening_offers set status = 'excluded', exclusion_reasons = v_reasons where id = v_offer.id;
      insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
      values (v_offer.id, 'EXCLUDE', 'preselected', 'excluded', coalesce(nullif(btrim(p_actor), ''), 'system'),
              jsonb_build_object('reason', 'fipe', 'exclusion_reasons', to_jsonb(v_reasons),
                                 'fipe_code', v_code, 'fipe_value', v_value, 'offer_value', v_offer.offer_value));
    end if;
  end if;
  return jsonb_build_object('ok', true, 'status', v_status, 'below_fipe', v_below);
end;
$_$;


ALTER FUNCTION "public"."save_screening_offer_fipe"("p_screening_offer_id" "uuid", "p_result" "jsonb", "p_actor" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_offer_fipe"("p_screening_offer_id" "uuid", "p_result" "jsonb", "p_actor" "text") IS 'Screening: grava o resultado da FIPE do lote e, em pré-selecionado, aplica o corte min_fipe_percent (below_fipe).';



CREATE OR REPLACE FUNCTION "public"."save_screening_offer_review"("p_screening_offer_id" "uuid", "p_action" "text", "p_reason" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  v_offer public.screening_offers%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status text;
  v_operation text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is null or v_actor.role not in ('manager', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_action is null or p_action not in ('approve', 'reject', 'reopen') then
    return jsonb_build_object('ok', false, 'error', 'invalid_action');
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'reason_too_long');
  end if;

  select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- Aprovar: pré-selecionado, Fora dos filtros (decisão manual acima do filtro) ou retirado
  -- Busca com tabela FIPE: só aprova com FIPE encontrada
  if p_action = 'approve' and v_offer.fipe_status is distinct from 'found'
     and exists (select 1 from public.screening_searches s where s.id = v_offer.search_id and s.fipe_vehicle_type is not null) then
    return jsonb_build_object('ok', false, 'error', 'fipe_required');
  end if;
  if p_action = 'approve' and v_offer.status in ('preselected', 'excluded', 'rejected') then
    v_status := 'approved'; v_operation := 'APPROVE';
  elsif p_action = 'reject' and v_offer.status in ('preselected', 'approved') then
    if v_reason is null then
      return jsonb_build_object('ok', false, 'error', 'reason_required');
    end if;
    v_status := 'rejected'; v_operation := 'REJECT';
  elsif p_action = 'reopen' and v_offer.status in ('approved', 'rejected') then
    v_status := 'preselected'; v_operation := 'REOPEN';
  else
    return jsonb_build_object('ok', false, 'error', 'invalid_transition', 'status', v_offer.status);
  end if;

  update public.screening_offers set
    status = v_status,
    exclusion_reasons = '{}',
    reviewed_by = case when v_operation = 'REOPEN' then null else v_actor.email end,
    reviewed_at = case when v_operation = 'REOPEN' then null else now() end,
    review_reason = case when v_operation = 'REJECT' then v_reason else null end
  where id = v_offer.id;

  v_ip := coalesce(
    nullif(v_headers->>'cf-connecting-ip', ''),
    nullif(split_part(v_headers->>'x-forwarded-for', ',', 1), ''),
    nullif(v_headers->>'x-real-ip', '')
  );
  insert into public.screening_offer_updates (
    screening_offer_id, operation, previous_status, status, actor, reason, ip_address, country, user_agent, details
  ) values (
    v_offer.id, v_operation, v_offer.status, v_status, v_actor.email, v_reason, left(v_ip, 100),
    nullif(v_headers->>'cf-ipcountry', ''), left(nullif(v_headers->>'user-agent', ''), 500),
    case when v_offer.status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_offer.exclusion_reasons)) else '{}'::jsonb end
  );

  return jsonb_build_object('ok', true, 'status', v_status);
end;
$$;


ALTER FUNCTION "public"."save_screening_offer_review"("p_screening_offer_id" "uuid", "p_action" "text", "p_reason" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_offer_review"("p_screening_offer_id" "uuid", "p_action" "text", "p_reason" "text") IS 'Screening: aprovar, negar (motivo obrigatório) ou voltar para pré-selecionado. Só manager e admin; grava screening_offer_updates.';



CREATE OR REPLACE FUNCTION "public"."save_screening_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_offers" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_item jsonb;
  v_result jsonb;
  v_counts jsonb := jsonb_build_object('saved', 0, 'new', 0, 'preselected', 0, 'excluded', 0, 'enabled', 0, 'enabled_error', 0,
                                       'disabled', 0, 'reopened', 0, 'hidden', 0, 'errors', 0);
  v_key text;
begin
  if p_offers is null or jsonb_typeof(p_offers) <> 'array' or jsonb_array_length(p_offers) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_offers');
  end if;
  for v_item in select value from jsonb_array_elements(p_offers) loop
    v_result := public.save_screening_offer(p_run_id, p_search_id, v_item);
    if coalesce((v_result->>'ok')::boolean, false) is false then
      if v_result->>'error' in ('run_not_running', 'search_not_in_run') then
        return jsonb_build_object('ok', false, 'error', v_result->>'error');
      end if;
      v_counts := jsonb_set(v_counts, '{errors}', to_jsonb((v_counts->>'errors')::int + 1));
      continue;
    end if;
    v_counts := jsonb_set(v_counts, '{saved}', to_jsonb((v_counts->>'saved')::int + 1));
    if coalesce((v_result->>'is_new')::boolean, false) then
      v_counts := jsonb_set(v_counts, '{new}', to_jsonb((v_counts->>'new')::int + 1));
    end if;
    v_key := case v_result->>'operation'
               when 'PRESELECT' then 'preselected' when 'EXCLUDE' then 'excluded' when 'ENABLE' then case when v_result->>'status' = 'enabled_error' then 'enabled_error' else 'enabled' end
               when 'DISABLE' then 'disabled' when 'REOPEN' then 'reopened' end;
    if v_key is not null then
      v_counts := jsonb_set(v_counts, array[v_key], to_jsonb((v_counts->>v_key)::int + 1));
    end if;
    if coalesce((v_result->>'hidden')::boolean, false) then
      v_counts := jsonb_set(v_counts, '{hidden}', to_jsonb((v_counts->>'hidden')::int + 1));
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'counts', v_counts);
end;
$$;


ALTER FUNCTION "public"."save_screening_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_offers" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_offers" "jsonb") IS 'Screening: grava uma página de lotes (até 200) com save_screening_offer e devolve as contagens.';



CREATE OR REPLACE FUNCTION "public"."save_screening_progress"("p_run_id" "uuid", "p_progress" "jsonb", "p_counts" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  if p_progress is null or jsonb_typeof(p_progress) <> 'object'
     or p_counts is null or jsonb_typeof(p_counts) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_progress');
  end if;
  update public.screening_runs set progress = p_progress, counts = p_counts
   where id = p_run_id and status = 'running';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'run_not_running');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;


ALTER FUNCTION "public"."save_screening_progress"("p_run_id" "uuid", "p_progress" "jsonb", "p_counts" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_progress"("p_run_id" "uuid", "p_progress" "jsonb", "p_counts" "jsonb") IS 'Screening: andamento e contagens parciais da execução (renova updated_at).';



CREATE OR REPLACE FUNCTION "public"."save_screening_recipient"("p_payload" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_admin text := lower(auth.jwt() ->> 'email');
  v_id uuid;
  v_name text;
  v_email text;
  v_note text;
  v_alerts jsonb;
  v_days smallint[];
  v_searches uuid[];
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  v_name := btrim(coalesce(p_payload->>'name', ''));
  v_email := lower(btrim(coalesce(p_payload->>'email', '')));
  v_note := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  if length(v_name) not between 1 and 120 then
    return jsonb_build_object('ok', false, 'error', 'invalid_name');
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_note');
  end if;
  if p_payload ? 'email_alerts' then
    v_alerts := p_payload->'email_alerts';
    if not public.screening_valid_email_alerts(v_alerts) then
      return jsonb_build_object('ok', false, 'error', 'invalid_alerts');
    end if;
  end if;
  if p_payload ? 'send_days' then
    v_days := public.screening_parse_send_days(p_payload->'send_days');
    if v_days is null then
      return jsonb_build_object('ok', false, 'error', 'invalid_days');
    end if;
  end if;
  if p_payload ? 'search_ids' then
    v_searches := public.screening_parse_search_ids(p_payload->'search_ids');
    if v_searches is null then
      return jsonb_build_object('ok', false, 'error', 'invalid_searches');
    end if;
  end if;

  begin
    if p_payload ? 'id' then
      update public.screening_recipients set
        name = v_name,
        email = v_email,
        note = case when p_payload ? 'note' then v_note else note end,
        email_alerts = coalesce(v_alerts, email_alerts),
        search_ids = coalesce(v_searches, search_ids),
        send_days = coalesce(v_days, send_days),
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_admin
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_recipients
        (name, email, note, email_alerts, search_ids, send_days, is_active, created_by, updated_by)
      values (v_name, v_email, v_note, coalesce(v_alerts, public.screening_default_email_alerts()),
              coalesce(v_searches, '{}'), coalesce(v_days, '{1,2,3,4,5}'),
              coalesce((p_payload->>'is_active')::boolean, true), v_admin, v_admin)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'email_in_use');
    when invalid_text_representation or check_violation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$_$;


ALTER FUNCTION "public"."save_screening_recipient"("p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_recipient"("p_payload" "jsonb") IS 'Screening: Alertas (só admin do backoffice): cria (sem id) ou edita um destinatário. Payload: { id?, name, email, note?, email_alerts?, search_ids?, send_days?, is_active? }. Sem exclusão (desativar). Erros: forbidden, invalid_payload, invalid_name, invalid_email, invalid_note, invalid_alerts, invalid_days, invalid_searches, email_in_use, not_found.';



CREATE OR REPLACE FUNCTION "public"."save_screening_search"("p_payload" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
  v_id uuid;
  v_max_age integer;
  v_distance integer;
  v_subcats integer[];
  v_channels integer[];
  v_terms text[];
  v_excl text[];
  v_min_value numeric(14, 2);
  v_min_fipe numeric(5, 2);
  v_fipe_type text;
  v_max_damaged integer;
  v_max_km integer;
begin
  select * into v_actor from public.current_screening_actor();
  if v_actor.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  begin
    v_max_age := nullif(p_payload->>'max_age_years', '')::integer;
    v_min_value := nullif(p_payload->>'min_offer_value', '')::numeric(14, 2);
    v_min_fipe := nullif(p_payload->>'min_fipe_percent', '')::numeric(5, 2);
    v_fipe_type := nullif(btrim(coalesce(p_payload->>'fipe_vehicle_type', '')), '');
    v_max_damaged := nullif(p_payload->>'max_damaged_items', '')::integer;
    v_max_km := nullif(p_payload->>'max_mileage_km', '')::integer;
    v_distance := nullif(p_payload->>'max_capital_distance_km', '')::integer;
    v_subcats := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
                   coalesce(p_payload->'allowed_subcategory_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_channels := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
                     coalesce(p_payload->'allowed_channel_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_terms := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                 coalesce(p_payload->'alert_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
    v_excl := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
                coalesce(p_payload->'exclusion_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  if exists (select 1 from unnest(v_terms || v_excl) t where length(t) > 100)
     or cardinality(v_terms) > 100 or cardinality(v_excl) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_alert_terms');
  end if;

  begin
    if p_payload ? 'id' then
      update public.screening_searches set
        name = btrim(p_payload->>'name'),
        offer_filter = btrim(p_payload->>'offer_filter'),
        max_age_years = v_max_age,
        min_offer_value = v_min_value,
        fipe_vehicle_type = case when p_payload ? 'fipe_vehicle_type' then v_fipe_type else fipe_vehicle_type end,
        min_fipe_percent = v_min_fipe,
        max_damaged_items = v_max_damaged,
        max_mileage_km = v_max_km,
        exclude_bad_engine = coalesce((p_payload->>'exclude_bad_engine')::boolean, exclude_bad_engine),
        allowed_subcategory_ids = v_subcats,
        allowed_channel_ids = case when p_payload ? 'allowed_channel_ids' then v_channels else allowed_channel_ids end,
        allow_no_channel = coalesce((p_payload->>'allow_no_channel')::boolean, allow_no_channel),
        alert_terms = v_terms,
        exclusion_terms = v_excl,
        max_capital_distance_km = v_distance,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_actor.email
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_searches (search_key, name, offer_filter, max_age_years, max_mileage_km, min_offer_value,
        fipe_vehicle_type, min_fipe_percent, max_damaged_items, exclude_bad_engine, allowed_subcategory_ids, alert_terms, exclusion_terms,
        max_capital_distance_km, is_active, created_by, updated_by, allowed_channel_ids, allow_no_channel)
      values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
              v_max_age, v_max_km, v_min_value, v_fipe_type, v_min_fipe, v_max_damaged,
              coalesce((p_payload->>'exclude_bad_engine')::boolean, false), v_subcats, v_terms, v_excl, v_distance,
              coalesce((p_payload->>'is_active')::boolean, false), v_actor.email, v_actor.email,
              v_channels, coalesce((p_payload->>'allow_no_channel')::boolean, true))
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'search_key_in_use');
    when check_violation or not_null_violation or invalid_text_representation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;

  -- Recalcula os lotes já gravados da busca (agente, vendedor, idade, subcategoria, termos, FIPE)
  perform public.recalculate_screening_search(v_id, v_actor.email);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;


ALTER FUNCTION "public"."save_screening_search"("p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_search"("p_payload" "jsonb") IS 'Screening: cria ou edita busca. Só admin do Screening.';



CREATE OR REPLACE FUNCTION "public"."save_screening_user"(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin text := lower(auth.jwt() ->> 'email');
  v_id uuid;
  v_email text;
  v_role text;
  v_login text;
begin
  if not public.is_current_user_backoffice_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;
  v_email := lower(btrim(coalesce(p_payload->>'email', '')));
  v_role := coalesce(nullif(p_payload->>'role', ''), 'viewer');
  v_login := nullif(btrim(coalesce(p_payload->>'sbx_login', '')), '');
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;
  if v_role not in ('viewer', 'manager', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'invalid_role');
  end if;
  if v_login is not null and v_login !~ '^\S{2,100}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_sbx_login');
  end if;

  begin
    -- Fica ativo no Screening só quem tem cadastro ativo no backoffice (inativar continua permitido)
    if coalesce(
         (p_payload->>'is_active')::boolean,
         (select u.is_active from public.screening_users u where u.id = (p_payload->>'id')::uuid),
         true
       ) and not public.has_active_backoffice_user(v_email) then
      return jsonb_build_object('ok', false, 'error', 'backoffice_user_required');
    end if;

    if p_payload ? 'id' then
      update public.screening_users set
        email = v_email,
        name = nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''),
        -- sem a chave, mantém o login da Superbid (a tela não mostra o campo)
        sbx_login = case when p_payload ? 'sbx_login' then v_login else sbx_login end,
        role = v_role,
        is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
        updated_by = v_admin
      where id = (p_payload->>'id')::uuid
      returning id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'error', 'not_found');
      end if;
    else
      insert into public.screening_users (email, name, sbx_login, role, is_active, granted_by, created_by, updated_by)
      values (v_email, nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''), v_login, v_role,
              coalesce((p_payload->>'is_active')::boolean, true), v_admin, v_admin, v_admin)
      returning id into v_id;
    end if;
  exception
    when unique_violation then
      if sqlerrm like '%sbx_login%' then
        return jsonb_build_object('ok', false, 'error', 'sbx_login_in_use');
      end if;
      return jsonb_build_object('ok', false, 'error', 'email_in_use');
    when invalid_text_representation or check_violation then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;


ALTER FUNCTION "public"."save_screening_user"("p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."save_screening_user"("p_payload" "jsonb") IS 'Screening: Usuários (só admin do backoffice): cria (sem id) ou edita. Payload: { id?, email, name?, sbx_login?, role, email_enabled?, email_alerts?, search_ids?, send_days?, is_active? }; chave ausente mantém o valor (edição) ou usa o padrão (cadastro). Erros: forbidden, invalid_payload, invalid_email, invalid_role, invalid_sbx_login, invalid_alerts, invalid_days, invalid_searches, email_in_use, sbx_login_in_use, not_found, backoffice_user_required (só fica ativo quem tem cadastro ativo em backoffice_users).';



create or replace function public.save_simulation_events(p_events jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  -- Formato de um id nosso: o que vier diferente (webhook com número inventado) é gravado vazio
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_saved integer := 0;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'invalid_events');
  end if;
  if jsonb_array_length(p_events) > 50 then
    return jsonb_build_object('ok', false, 'error', 'too_many_events');
  end if;

  with items as (
    select x,
           case when x->>'visit_id' ~ c_uuid then (x->>'visit_id')::uuid end as visit_id,
           case when x->>'visit_update_id' ~ c_uuid then (x->>'visit_update_id')::uuid end as visit_update_id,
           case when x->>'simulation_id' ~ c_uuid then (x->>'simulation_id')::uuid end as simulation_id,
           case when x->>'simulation_update_id' ~ c_uuid then (x->>'simulation_update_id')::uuid end as simulation_update_id,
           case when x->>'product_id' ~ '^[0-9]{1,6}$' then (x->>'product_id')::integer end as product_id
      from jsonb_array_elements(p_events) x
  )
  insert into public.simulation_events (
    visit_id, visit_update_id, simulation_id, simulation_update_id, product_id, step, origin, event, status, reason,
    error_message, ip_address, country, state, city, user_agent, device_type, operating_system, origin_details, raw_payload,
    processed_at, created_at
  )
  select coalesce(i.visit_id, s.visit_id),
         -- O webhook não traz a visita: a atualização da visita vem do último evento gravado desta simulação
         coalesce(i.visit_update_id, (select e.visit_update_id
                                        from public.simulation_events e
                                       where e.simulation_id = i.simulation_id
                                         and e.visit_update_id is not null
                                       order by e.created_at desc limit 1)),
         i.simulation_id, i.simulation_update_id,
         -- Produto que não existe no cadastro não é gravado: vale o da simulação e, sem ela, o da visita
         coalesce(p.id, s.product_id, u.product_id), left(nullif(i.x->>'step', ''), 40),
         left(i.x->>'origin', 40), left(i.x->>'event', 60), i.x->>'status',
         left(nullif(i.x->>'reason', ''), 60), left(nullif(i.x->>'error_message', ''), 1000),
         left(i.x->>'ip_address', 60), left(i.x->>'country', 100), left(i.x->>'state', 100), left(i.x->>'city', 200),
         left(i.x->>'user_agent', 500), left(i.x->>'device_type', 60), left(i.x->>'operating_system', 60),
         nullif(i.x->'origin_details', 'null'::jsonb),
         -- Conteúdo acima de 100 KB não é gravado: fica só o tamanho
         case when octet_length((i.x->'raw_payload')::text) > 102400
              then jsonb_build_object('truncated', true, 'size', octet_length((i.x->'raw_payload')::text))
              else nullif(i.x->'raw_payload', 'null'::jsonb) end,
         case when i.x->>'status' <> 'pending' then now() end,
         coalesce((i.x->>'created_at')::timestamptz, now())
    from items i
    left join public.simulations s on s.id = i.simulation_id
    left join public.product_types p on p.id = i.product_id
    left join public.visit_updates u on u.id = i.visit_update_id;
  get diagnostics v_saved = row_count;

  return jsonb_build_object('ok', true, 'saved', v_saved);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'database_error');
end;
$$;


ALTER FUNCTION public.save_simulation_events(jsonb) OWNER TO "postgres";


COMMENT ON FUNCTION public.save_simulation_events(jsonb) IS 'Jornada: grava os eventos das simulações e as consultas que falharam em simulation_events (até 50 por chamada), completando a visita pela simulação e o produto pela simulação ou pela visita. Número que não é um id nosso é gravado vazio. Só db_edge_worker (Edge Functions).';


CREATE OR REPLACE FUNCTION "public"."screening_default_email_alerts"() RETURNS "jsonb"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select '{"new_preselected": {"format": "cards", "limit": 30}, "open_preselected": {"format": "cards", "limit": 30},
           "new_excluded": {"format": "cards", "limit": 30}, "enabled_new": {"format": "cards", "limit": 30},
           "enabled_error": {"format": "cards", "limit": 30}, "enabled_all": {"format": "cards", "limit": 30},
           "run_failed": {}, "run_no_changes": {}}'::jsonb;
$$;


ALTER FUNCTION "public"."screening_default_email_alerts"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_default_email_alerts"() IS 'Screening: email_alerts de cadastro novo (os 8 alertas, os de lote com fotos, 30 cards).';


SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."screening_offers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "search_id" "uuid" NOT NULL,
    "offer_id" bigint NOT NULL,
    "event_id" bigint,
    "event_description" "text",
    "is_private_event" boolean DEFAULT false NOT NULL,
    "manager_id" bigint,
    "manager_name" "text",
    "seller_id" "text",
    "seller_name" "text",
    "subcategory_id" integer,
    "subcategory_name" "text",
    "manufacture_year" integer,
    "model_year" integer,
    "mileage_km" integer,
    "fipe_code" "text",
    "fipe_model" "text",
    "fipe_value" numeric(14,2),
    "fipe_reference" "text",
    "fipe_status" "text",
    "fipe_candidates" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "fipe_checked_at" timestamp with time zone,
    "offer_value" numeric(14,2),
    "visits" integer,
    "city" "text",
    "state" "text",
    "capital_distance_km" numeric(8,1),
    "end_date" timestamp with time zone,
    "offer_data" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "description" "text",
    "alerts" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "matched_terms" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "data_complete" boolean DEFAULT false NOT NULL,
    "fetched_at" timestamp with time zone,
    "status" "text" DEFAULT 'preselected'::"text" NOT NULL,
    "exclusion_reasons" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "enabled_at" timestamp with time zone,
    "hidden_at" timestamp with time zone,
    "closed_at" timestamp with time zone,
    "reviewed_by" "text",
    "reviewed_at" timestamp with time zone,
    "review_reason" "text",
    "first_seen_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_seen_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "screening_offers_alerts_check" CHECK (("jsonb_typeof"("alerts") = 'array'::"text")),
    CONSTRAINT "screening_offers_exclusion_reasons_check" CHECK ((("exclusion_reasons" <@ ARRAY['manager_not_allowed'::"text", 'seller_blocked'::"text", 'above_max_age'::"text", 'subcategory_not_allowed'::"text", 'term_found'::"text", 'below_min_value'::"text", 'damaged_items'::"text", 'bad_engine'::"text", 'above_max_mileage'::"text", 'below_fipe'::"text", 'channel_not_allowed'::"text"]) AND (("status" <> 'excluded'::"text") OR ("cardinality"("exclusion_reasons") >= 1)) AND (("status" = ANY (ARRAY['excluded'::"text", 'enabled'::"text", 'enabled_error'::"text"])) OR ("cardinality"("exclusion_reasons") = 0)))),
    CONSTRAINT "screening_offers_fipe_candidates_check" CHECK (("jsonb_typeof"("fipe_candidates") = 'array'::"text")),
    CONSTRAINT "screening_offers_fipe_code_check" CHECK ((("fipe_code" IS NULL) OR ("fipe_code" ~ '^\d{6}-\d$'::"text"))),
    CONSTRAINT "screening_offers_fipe_status_check" CHECK ((("fipe_status" IS NULL) OR ("fipe_status" = ANY (ARRAY['found'::"text", 'options'::"text", 'not_found'::"text"])))),
    CONSTRAINT "screening_offers_fipe_value_check" CHECK ((("fipe_value" IS NULL) OR ("fipe_value" > (0)::numeric))),
    CONSTRAINT "screening_offers_mileage_km_check" CHECK ((("mileage_km" IS NULL) OR ("mileage_km" > 0))),
    CONSTRAINT "screening_offers_rejected_reason_check" CHECK ((("status" <> 'rejected'::"text") OR (("length"("btrim"(COALESCE("review_reason", ''::"text"))) >= 1) AND ("length"("btrim"(COALESCE("review_reason", ''::"text"))) <= 500)))),
    CONSTRAINT "screening_offers_state_check" CHECK ((("state" IS NULL) OR ("state" ~ '^[A-Z]{2}$'::"text"))),
    CONSTRAINT "screening_offers_status_check" CHECK (("status" = ANY (ARRAY['preselected'::"text", 'approved'::"text", 'enabled'::"text", 'enabled_error'::"text", 'disabled'::"text", 'rejected'::"text", 'excluded'::"text"])))
);


ALTER TABLE "public"."screening_offers" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_offers" IS 'Screening (pré-seleção): lotes encontrados pela busca. offer_data = oferta no formato do card da vitrine; description = descrição completa; alerts = [{type, term?, excerpt?, value?}]; matched_terms = termos que tiraram o lote da lista; mileage_km = quilometragem pelo texto; fipe_* = valor FIPE do veículo (só no nosso banco). status: preselected / approved / enabled / disabled / rejected / excluded (Fora dos filtros, motivos em exclusion_reasons = manager_not_allowed, seller_blocked, above_max_age, subcategory_not_allowed, term_found, below_min_value, damaged_items, bad_engine, above_max_mileage, below_fipe). hidden_at = encerrado sem avaliação; closed_at = encerrado na Superbid. Toda mudança de situação grava screening_offer_updates.';



COMMENT ON COLUMN "public"."screening_offers"."mileage_km" IS 'Quilometragem tirada do título/descrição ("Quilometragem acima de: N", "N KM", "KM: N"); vazio quando não informada ou zero.';



COMMENT ON COLUMN "public"."screening_offers"."fipe_code" IS 'Código Fipe do veículo (da Superbid, achado pela busca ou escolhido no Screening).';



COMMENT ON COLUMN "public"."screening_offers"."fipe_model" IS 'Modelo na tabela FIPE correspondente ao fipe_code.';



COMMENT ON COLUMN "public"."screening_offers"."fipe_value" IS 'Valor FIPE (R$) do modelo/ano no mês de fipe_reference. Só no nosso banco: usado no corte min_fipe_percent.';



COMMENT ON COLUMN "public"."screening_offers"."fipe_reference" IS 'Mês de referência da tabela FIPE do fipe_value (ex.: "dezembro de 2026").';



COMMENT ON COLUMN "public"."screening_offers"."fipe_status" IS 'Resultado da consulta FIPE: found (um modelo), options (várias versões; escolher no Screening), not_found (sem tabela/marca/modelo/ano). Vazio = ainda não consultado.';



COMMENT ON COLUMN "public"."screening_offers"."fipe_candidates" IS 'Versões encontradas na FIPE quando fipe_status = options ([{brand, model, model_year, fipe_code, price, reference_month}]).';



COMMENT ON COLUMN "public"."screening_offers"."fipe_checked_at" IS 'Quando a FIPE foi consultada. Vazio em pré-selecionado/aprovado = pendente para o motor.';



COMMENT ON COLUMN "public"."screening_offers"."visits" IS 'Visitas do lote na Superbid na última leitura (campo visits da API de ofertas).';



COMMENT ON COLUMN "public"."screening_offers"."matched_terms" IS 'Termos de exclusão achados no título/descrição (tag na foto e filtro).';



COMMENT ON COLUMN "public"."screening_offers"."closed_at" IS 'Screening: quando o lote encerrou na Superbid (conferido pelo id). Habilitado com closed_at = Habilitado encerrado.';



CREATE OR REPLACE FUNCTION "public"."screening_digest_card"("o" "public"."screening_offers") RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select jsonb_build_object(
    'offer_id', o.offer_id,
    'status', o.status,
    'lot_number', o.offer_data->'offer'->>'lot_number',
    'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
    -- modalidade (mesma regra de getOfferCategory) e encerramento ("Encerra dd/mm hh:mm")
    'is_shopping', (o.offer_data->'offer'->>'is_shopping')::boolean,
    'offer_type_id', o.offer_data->'offer'->'offer_type_id',
    'modality_id', o.offer_data->'event'->'modality_id',
    'modality_desc', o.offer_data->'event'->>'modality_desc',
    'event_end_date', o.offer_data->'event'->>'event_end_date',
    'end_date', o.end_date,
    'search_name', s.name,
    'subcategory_name', o.subcategory_name,
    'manufacture_year', o.manufacture_year,
    'model_year', o.model_year,
    'visits', o.visits,
    'city', coalesce(nullif(o.offer_data->'offer'->'location'->>'city', ''), o.city),
    'state', coalesce(nullif(o.offer_data->'offer'->'location'->>'state', ''), o.state),
    'capital_distance_km', o.capital_distance_km,
    'seller_name', coalesce(o.offer_data->'seller'->>'trade_name', o.seller_name),
    'event_id', o.event_id,
    'event_description', o.event_description,
    'offer_value', o.offer_value,
    'price_formatted', o.offer_data->'offer'->>'price_formatted',
    -- FIPE só nas buscas com FIPE (isFipeSearch: fipe_vehicle_type), como a FipeLine
    'fipe_search', s.fipe_vehicle_type is not null,
    'fipe_status', o.fipe_status,
    'fipe_code', o.fipe_code,
    'fipe_value', o.fipe_value,
    'fipe_percent', case when o.fipe_value > 0 and o.offer_value is not null
                         then round(o.offer_value / o.fipe_value * 100) end,
    'fipe_min_percent', s.min_fipe_percent,
    'manager_name', o.manager_name,
    'mileage_km', o.mileage_km,
    'photo', (select p->>'link' from jsonb_array_elements(coalesce(o.offer_data->'offer'->'photos', '[]'::jsonb)) p
               order by (p->>'highlight')::boolean desc nulls last limit 1),
    'exclusion_reasons', to_jsonb(o.exclusion_reasons),
    'matched_terms', to_jsonb(o.matched_terms),
    -- "Falta: …" do Habilitado com erro
    'missing', case when o.status = 'enabled_error' then coalesce(o.offer_data->'financing'->'missing', '[]'::jsonb) else '[]'::jsonb end
  )
  from public.screening_searches s
  where s.id = o.search_id;
$$;


ALTER FUNCTION "public"."screening_digest_card"("o" "public"."screening_offers") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_digest_card"("o" "public"."screening_offers") IS 'Screening: lote para o e-mail diário, com os campos do card da tela (modalidade, encerramento, lote, título, busca, subcategoria, ano, visitas, cidade/UF, distância, vendedor, evento, valor, FIPE, agente, km, foto, motivos, termos e "Falta").';



CREATE OR REPLACE FUNCTION "public"."screening_laudo"("p_text" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_plain text := public.normalize_screening_text(regexp_replace(coalesce(p_text, ''), '<[^>]*>', ' | ', 'g'));
  v_engine text;
  v_bad boolean := false;
begin
  v_engine := btrim((regexp_match(v_plain, 'motor\s*:\s*([^|\n]{1,60})'))[1]);
  if v_engine is not null and v_engine ~ '(desmontad|avariad|fundid|nao funciona|nao liga|travad|inexistente|sem motor)' then
    v_bad := true;
  end if;
  return jsonb_build_object(
    'damaged_items', (select count(*) from regexp_matches(v_plain, 'avariad[oa]s?', 'g')),
    'engine', v_engine,
    'engine_bad', v_bad);
end;
$$;


ALTER FUNCTION "public"."screening_laudo"("p_text" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_laudo"("p_text" "text") IS 'Screening: lê o laudo na descrição do lote (motor, avarias) e diz se reprova. Uso interno.';


CREATE OR REPLACE FUNCTION "public"."screening_matched_terms"("p_alerts" "jsonb") RETURNS "text"[]
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select coalesce(array_agg(a->>'term'), '{}')
    from jsonb_array_elements(coalesce(p_alerts, '[]'::jsonb)) a
   where a->>'type' = 'excluded_term';
$$;


ALTER FUNCTION "public"."screening_matched_terms"("p_alerts" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_matched_terms"("p_alerts" "jsonb") IS 'Screening: termos de exclusão encontrados nos alertas do lote. Uso interno.';


CREATE OR REPLACE FUNCTION "public"."screening_mileage_from_text"("p_text" "text") RETURNS integer
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_plain text := lower(regexp_replace(coalesce(p_text, ''), '<[^>]*>', ' ', 'g'));
  v_m text[];
  v_km bigint;
begin
  v_m := regexp_match(v_plain, 'quilometragem[^0-9]{0,25}([0-9][0-9\.]{0,9})');
  if v_m is null then
    v_m := regexp_match(v_plain, '([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{2,7})\s*km\M');
  end if;
  if v_m is null then
    v_m := regexp_match(v_plain, '\mkm\s*[:\-]?\s*([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{2,7})');
  end if;
  if v_m is null then
    return null;
  end if;
  v_km := nullif(regexp_replace(v_m[1], '\.', '', 'g'), '')::bigint;
  if v_km is null or v_km <= 0 or v_km > 3000000 then
    return null;
  end if;
  return v_km::integer;
end;
$$;


ALTER FUNCTION "public"."screening_mileage_from_text"("p_text" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_mileage_from_text"("p_text" "text") IS 'Screening: quilometragem do lote lida na descrição. Uso interno.';


CREATE OR REPLACE FUNCTION "public"."screening_parse_search_ids"("p" "jsonb") RETURNS "uuid"[]
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_ids uuid[];
begin
  if p is null or jsonb_typeof(p) <> 'array' then
    return null;
  end if;
  if exists (select 1 from jsonb_array_elements(p) x
              where jsonb_typeof(x) <> 'string'
                 or x #>> '{}' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    return null;
  end if;
  v_ids := coalesce((select array_agg(distinct (x #>> '{}')::uuid order by (x #>> '{}')::uuid) from jsonb_array_elements(p) x), '{}');
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from public.screening_searches s where s.id = i)) then
    return null;
  end if;
  return v_ids;
end;
$_$;


ALTER FUNCTION "public"."screening_parse_search_ids"("p" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_parse_search_ids"("p" "jsonb") IS 'Screening: buscas da tela → uuid[] (vazio = todas); null se algum id não for uuid ou não existir em screening_searches.';



CREATE OR REPLACE FUNCTION "public"."screening_parse_send_days"("p" "jsonb") RETURNS smallint[]
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then
    return null;
  end if;
  if exists (select 1 from jsonb_array_elements(p) x where x::text !~ '^[1-7]$') then
    return null;
  end if;
  return (select array_agg(distinct x::text::smallint order by x::text::smallint) from jsonb_array_elements(p) x);
end;
$_$;


ALTER FUNCTION "public"."screening_parse_send_days"("p" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_parse_send_days"("p" "jsonb") IS 'Screening: dias de envio da tela (ISO 1 = seg … 7 = dom) → smallint[] sem repetir e em ordem; null se inválido ou vazio.';



CREATE OR REPLACE FUNCTION "public"."screening_search_options"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'search_key', s.search_key, 'name', s.name, 'is_active', s.is_active)
                            order by s.is_active desc, s.name), '[]'::jsonb)
    from public.screening_searches s;
$$;


ALTER FUNCTION "public"."screening_search_options"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_search_options"() IS 'Screening: buscas ({id, search_key, name, is_active}) para o seletor de envio das telas Usuários e Alertas. Só chamada por funções security definer.';



CREATE OR REPLACE FUNCTION "public"."screening_term_matches"("p_terms" "text"[], "p_text" "text", "p_type" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_plain text := regexp_replace(regexp_replace(coalesce(p_text, ''), '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g');
  v_norm text;
  v_term text;
  v_needle text;
  v_at integer;
  v_start integer;
  v_result jsonb := '[]'::jsonb;
begin
  v_norm := public.normalize_screening_text(v_plain);
  foreach v_term in array coalesce(p_terms, '{}') loop
    v_needle := public.normalize_screening_text(btrim(v_term));
    continue when v_needle = '';
    v_at := strpos(v_norm, v_needle);
    continue when v_at = 0;
    v_start := greatest(v_at - 60, 1);
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'type', p_type, 'term', btrim(v_term),
      'excerpt', case when v_start > 1 then '…' else '' end
                 || btrim(substr(v_plain, v_start, length(v_needle) + 120))
                 || case when v_at + length(v_needle) + 60 < length(v_plain) then '…' else '' end));
  end loop;
  return v_result;
end;
$$;


ALTER FUNCTION "public"."screening_term_matches"("p_terms" "text"[], "p_text" "text", "p_type" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_term_matches"("p_terms" "text"[], "p_text" "text", "p_type" "text") IS 'Screening: posições dos termos procurados no texto do lote (para destacar na tela). Uso interno.';


CREATE OR REPLACE FUNCTION "public"."screening_valid_email_alerts"("p" "jsonb") RETURNS boolean
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select coalesce(jsonb_typeof(p) = 'object', false) and not exists (
    select 1 from jsonb_each(p) e
     where not (
       (e.key in ('run_failed', 'run_no_changes') and e.value = '{}'::jsonb)
       or (e.key in ('new_preselected', 'open_preselected', 'new_excluded', 'enabled_new', 'enabled_error', 'enabled_all')
           and (e.value = '{"format": "total"}'::jsonb
                or (jsonb_typeof(e.value) = 'object'
                    and e.value->>'format' = 'cards'
                    and (select count(*) from jsonb_object_keys(e.value)) = 2
                    and e.value->'limit' = any (array['5', '10', '20', '30', '"all"']::jsonb[]))))
     )
  );
$$;


ALTER FUNCTION "public"."screening_valid_email_alerts"("p" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_valid_email_alerts"("p" "jsonb") IS 'Screening: true se email_alerts é válido. Chaves: new_preselected, open_preselected, new_excluded, enabled_new, enabled_error, enabled_all ({"format":"total"} ou {"format":"cards","limit":5|10|20|30|"all"}); run_failed e run_no_changes ({}). Chave ausente = desligado.';



CREATE OR REPLACE FUNCTION "public"."screening_years_from_title"("p_title" "text") RETURNS integer[]
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_max integer := extract(year from now())::integer + 1;
  v_m text[];
  v_fab integer;
  v_model integer;
begin
  v_m := regexp_match(coalesce(p_title, ''), '(?:^|[^0-9])((?:19|20)[0-9]{2})\s*/\s*((?:19|20)?[0-9]{2})(?:[^0-9]|$)');
  if v_m is not null then
    v_fab := v_m[1]::integer;
    v_model := case when length(v_m[2]) = 2 then (left(v_m[1], 2) || v_m[2])::integer else v_m[2]::integer end;
  else
    v_m := regexp_match(coalesce(p_title, ''), '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)');
    if v_m is not null then
      v_fab := v_m[1]::integer;
      v_model := v_fab;
    end if;
  end if;
  if v_fab is null or v_fab < 1950 or v_fab > v_max then
    return array[null, null]::integer[];
  end if;
  if v_model is null or v_model < v_fab or v_model > v_fab + 1 then
    v_model := null;
  end if;
  return array[v_fab, v_model];
end;
$_$;


ALTER FUNCTION "public"."screening_years_from_title"("p_title" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."screening_years_from_title"("p_title" "text") IS 'Screening: ano de fabricação e modelo lidos do título do lote. Uso interno.';


CREATE OR REPLACE FUNCTION "public"."simulation_stats"("p_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_partner_ids" bigint[] DEFAULT NULL::bigint[], "p_product_ids" integer[] DEFAULT NULL::integer[], "p_search" "text" DEFAULT NULL::"text", "p_status" "text"[] DEFAULT NULL::"text"[]) RETURNS TABLE("total" bigint, "com_condicoes" bigint, "leads_enviados" bigint, "pre_aprovadas" bigint, "volume" numeric)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_user  public.backoffice_users;
  v_parts text[];
  v_prods text[];
begin
  select * into v_user
  from public.backoffice_users
  where lower(email) = lower(coalesce(case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end,''))
    and is_active = true;

  if v_user.id is null then
    raise exception 'not authorized';
  end if;

  if v_user.role = 'viewer' then
    v_parts := array(select jsonb_array_elements_text(coalesce(v_user.allowed_partners, '[]'::jsonb)));
    v_prods := array(select jsonb_array_elements_text(coalesce(v_user.allowed_products, '[]'::jsonb)));
  end if;

  return query
  select
    count(*)::bigint,
    count(*) filter (where s.status_id = 9)::bigint,
    count(*) filter (where s.status_id = 11)::bigint,
    count(*) filter (where s.status_id = 12)::bigint,
    coalesce(sum(s.financed_amount) filter (where s.status_id in (11, 12)), 0)::numeric
  from public.simulations s
  left join public.status_types st on st.id = s.status_id
  where (p_from is null or s.created_at >= p_from)
    and (p_to   is null or s.created_at <= p_to)
    and (v_parts is null or '*' = any(v_parts) or s.partner_id::text = any(v_parts))
    and (v_prods is null or '*' = any(v_prods) or s.product_id::text = any(v_prods))
    and (p_partner_ids is null or s.partner_id = any(p_partner_ids))
    and (p_product_ids is null or s.product_id = any(p_product_ids))
    and (p_status is null or st.name = any(p_status))
    and (p_search is null
         or s.name ilike '%'||p_search||'%'
         or regexp_replace(coalesce(s.document,''), '\D', '', 'g') like '%'||regexp_replace(p_search, '\D', '', 'g')||'%');
end;
$$;


ALTER FUNCTION "public"."simulation_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."simulation_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) IS 'Backoffice: Simulações — totais do período (com condições, sem ofertas etc.) para os cards da tela, no escopo do usuário.';


CREATE OR REPLACE FUNCTION "public"."start_screening_run"("p_trigger_type" "text", "p_triggered_by" "text", "p_search_ids" "uuid"[] DEFAULT '{}'::"uuid"[], "p_mode" "text" DEFAULT 'full'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_search_ids uuid[] := coalesce(p_search_ids, '{}');
  v_run_id uuid;
  v_running record;
begin
  if p_trigger_type is null or p_trigger_type not in ('schedule', 'manual') then
    return jsonb_build_object('ok', false, 'error', 'invalid_trigger_type');
  end if;
  if p_mode is null or p_mode not in ('incremental', 'full') then
    return jsonb_build_object('ok', false, 'error', 'invalid_mode');
  end if;
  if p_trigger_type = 'schedule' and p_triggered_by is distinct from 'system' then
    return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
  end if;
  if p_trigger_type = 'manual'
     and (p_triggered_by is null or p_triggered_by !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_triggered_by) > 200) then
    return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
  end if;
  if cardinality(v_search_ids) > 20 then
    return jsonb_build_object('ok', false, 'error', 'invalid_search_ids');
  end if;
  -- Busca pedida tem que existir e estar ativa
  if cardinality(v_search_ids) > 0 and exists (
    select 1 from unnest(v_search_ids) as s(id)
    where not exists (select 1 from public.screening_searches ss where ss.id = s.id and ss.is_active)
  ) then
    return jsonb_build_object('ok', false, 'error', 'search_not_active');
  end if;
  if cardinality(v_search_ids) = 0 and not exists (select 1 from public.screening_searches where is_active) then
    return jsonb_build_object('ok', false, 'error', 'no_active_search');
  end if;

  -- Agendada: no máximo uma (rodando ou concluída) a cada 20 h; repetição da chamada não roda de novo
  if p_trigger_type = 'schedule' and exists (
    select 1 from public.screening_runs r
     where r.trigger_type = 'schedule'
       and r.status in ('running', 'success')
       and r.started_at > now() - interval '20 hours'
  ) then
    return jsonb_build_object('ok', false, 'error', 'scheduled_already_ran');
  end if;

  -- Libera a execução presa: 5 min sem avançar (cada página gravada atualiza updated_at)
  update public.screening_runs
     set status = 'failed', finished_at = now(),
         error_message = 'Execução interrompida: ficou 5 minutos sem avançar.'
   where status = 'running' and updated_at < now() - interval '5 minutes';

  begin
    insert into public.screening_runs (trigger_type, triggered_by, search_ids, mode)
    values (p_trigger_type, p_triggered_by, v_search_ids, p_mode)
    returning id into v_run_id;
  exception when unique_violation then
    select id, started_at, triggered_by into v_running
      from public.screening_runs where status = 'running' limit 1;
    return jsonb_build_object('ok', false, 'error', 'run_in_progress',
                              'running_since', v_running.started_at,
                              'running_triggered_by', v_running.triggered_by);
  end;

  return jsonb_build_object('ok', true, 'run_id', v_run_id);
end;
$_$;


ALTER FUNCTION "public"."start_screening_run"("p_trigger_type" "text", "p_triggered_by" "text", "p_search_ids" "uuid"[], "p_mode" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."start_screening_run"("p_trigger_type" "text", "p_triggered_by" "text", "p_search_ids" "uuid"[], "p_mode" "text") IS 'Screening: abre uma execução (schedule = "system"; manual = e-mail de quem clicou), modo incremental ou full. search_ids vazio = todas as buscas ativas. Solta a execução parada há 5 min; com outra rodando, devolve run_in_progress.';



CREATE OR REPLACE FUNCTION "public"."toggle_backoffice_alert"("p_id" "uuid", "p_active" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;

  -- Uma alteração por vez, para duas pessoas não inativarem os dois últimos juntas
  lock table public.notification_alert_recipients in share row exclusive mode;
  if p_active is not true and not exists (
    select 1 from public.notification_alert_recipients where is_active and id <> p_id
  ) then
    raise exception 'last_active_recipient';
  end if;

  update public.notification_alert_recipients
     set is_active = coalesce(p_active, false), updated_by = lower(auth.email())
   where id = p_id;
end;
$$;


ALTER FUNCTION "public"."toggle_backoffice_alert"("p_id" "uuid", "p_active" boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."toggle_backoffice_alert"("p_id" "uuid", "p_active" boolean) IS 'Backoffice: Alertas — ativa ou inativa um destinatário (o último ativo continua ativo). Só admin.';


CREATE OR REPLACE FUNCTION "public"."toggle_backoffice_domain"("p_id" "uuid", "p_active" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$ 
DECLARE
  v_actor RECORD;
BEGIN 
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
      RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE allowed_email_domains SET is_active = p_active, updated_at = NOW(), updated_by = lower(auth.email()) WHERE id = p_id; 
END; 
$$;


ALTER FUNCTION "public"."toggle_backoffice_domain"("p_id" "uuid", "p_active" boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."toggle_backoffice_domain"("p_id" "uuid", "p_active" boolean) IS 'Backoffice: Domínios — ativa ou inativa um domínio. Só admin.';


CREATE OR REPLACE FUNCTION "public"."toggle_backoffice_financial_institution"(p_id integer, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  update public.financial_institutions set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$function$;


ALTER FUNCTION "public"."toggle_backoffice_financial_institution"(p_id integer, p_active boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."toggle_backoffice_financial_institution"(p_id integer, p_active boolean) IS 'Backoffice: Bancos — ativa ou inativa um banco. Só admin.';


CREATE OR REPLACE FUNCTION "public"."toggle_backoffice_financial_institution_partner"(p_id uuid, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  update public.financial_institution_partners set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$function$;


ALTER FUNCTION "public"."toggle_backoffice_financial_institution_partner"(p_id uuid, p_active boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."toggle_backoffice_financial_institution_partner"(p_id uuid, p_active boolean) IS 'Backoffice: Bancos — ativa ou inativa um de-para de banco. Só admin.';


CREATE OR REPLACE FUNCTION "public"."toggle_backoffice_profession_type"(p_id integer, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  update public.profession_types set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$function$;


ALTER FUNCTION "public"."toggle_backoffice_profession_type"(p_id integer, p_active boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."toggle_backoffice_profession_type"(p_id integer, p_active boolean) IS 'Backoffice: Profissões — ativa ou inativa uma profissão. Só admin.';


CREATE OR REPLACE FUNCTION "public"."toggle_backoffice_result_partner_type"(p_id character varying, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_status integer;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  select status_id into v_status from public.result_partner_types where id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_status is not null then
    raise exception 'has_status';
  end if;
  update public.result_partner_types
     set is_confirmed = not coalesce(p_active, false), updated_by = lower(auth.email())
   where id = p_id;
end;
$function$;


ALTER FUNCTION "public"."toggle_backoffice_result_partner_type"(p_id character varying, p_active boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."toggle_backoffice_result_partner_type"(p_id character varying, p_active boolean) IS 'Backoffice: Resultados — ativa ou inativa um de-para de resposta. Só admin.';


CREATE OR REPLACE FUNCTION "public"."update_backoffice_alert"("p_id" "uuid", "p_name" "text", "p_email" "text", "p_categories" "text"[]) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' or length(v_email) > 200 then
    raise exception 'invalid_email';
  end if;

  begin
    update public.notification_alert_recipients
       set name = v_name,
           email = v_email,
           alert_categories = array(select distinct c from unnest(p_categories) c order by c),
           updated_by = lower(auth.email())
     where id = p_id;
    if not found then
      raise exception 'not_found';
    end if;
  exception
    when unique_violation then raise exception 'email_in_use';
    when check_violation then raise exception 'invalid_categories';
  end;
end;
$_$;


ALTER FUNCTION "public"."update_backoffice_alert"("p_id" "uuid", "p_name" "text", "p_email" "text", "p_categories" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_backoffice_alert"("p_id" "uuid", "p_name" "text", "p_email" "text", "p_categories" "text"[]) IS 'Backoffice: Alertas — altera um destinatário dos alertas (nome, e-mail, grupos). Só admin.';


CREATE OR REPLACE FUNCTION "public"."update_backoffice_category_type"(p_id integer, p_name text, p_product_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'invalid_name';
  end if;
  if p_product_id is not null and not exists (select 1 from public.product_types where id = p_product_id) then
    raise exception 'invalid_product';
  end if;

  update public.category_types
     set name = v_name, product_id = p_product_id, updated_by = lower(auth.email())
   where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$function$;


ALTER FUNCTION "public"."update_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) IS 'Backoffice: Categorias — altera uma categoria (nome, produto). Só admin.';


CREATE OR REPLACE FUNCTION "public"."update_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  -- Logo só do nosso bucket: endereço do projeto no Supabase ou domínio próprio da API
  if v_logo is not null and v_logo !~ '^https://([a-z0-9-]+\.supabase\.co|[a-z0-9.-]+\.(sbxos\.com|superbid\.net))/storage/v1/object/public/logos/[a-z0-9_]+_400_400\.png$' then
    raise exception 'invalid_logo';
  end if;

  update public.financial_institutions set name = v_name, logo_url = v_logo, updated_by = lower(auth.email()) where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$function$;


ALTER FUNCTION "public"."update_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) IS 'Backoffice: Bancos — altera um banco (nome, logo), com logo só do bucket logos (supabase.co, sbxos.com ou superbid.net). Só admin.';


CREATE OR REPLACE FUNCTION "public"."update_backoffice_financial_institution_partner"(p_id uuid, p_partner_name text, p_financial_institution_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_old integer;
  v_partner_name text := nullif(btrim(coalesce(p_partner_name, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_partner_name) > 200 then
    raise exception 'invalid_partner_name';
  end if;

  select financial_institution_id into v_old
    from public.financial_institution_partners where id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;

  begin
    update public.financial_institution_partners
       set partner_name = v_partner_name, financial_institution_id = p_financial_institution_id,
           updated_by = lower(auth.email())
     where id = p_id;
  exception
    when foreign_key_violation then raise exception 'not_found';
  end;
  return public.apply_financial_institution_partner(p_id, v_old);
end;
$function$;


ALTER FUNCTION "public"."update_backoffice_financial_institution_partner"(p_id uuid, p_partner_name text, p_financial_institution_id integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_backoffice_financial_institution_partner"(p_id uuid, p_partner_name text, p_financial_institution_id integer) IS 'Backoffice: Bancos — altera um de-para de banco e corrige as simulações (apply_financial_institution_partner). Só admin.';


CREATE OR REPLACE FUNCTION "public"."update_backoffice_product_type"(p_id integer, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 1 and 100 then
    raise exception 'invalid_name';
  end if;

  begin
    update public.product_types set name = v_name, updated_by = lower(auth.email()) where id = p_id;
  exception
    when unique_violation then raise exception 'name_in_use';
  end;
  if not found then
    raise exception 'not_found';
  end if;
end;
$function$;


ALTER FUNCTION "public"."update_backoffice_product_type"(p_id integer, p_name text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_backoffice_product_type"(p_id integer, p_name text) IS 'Backoffice: Produtos — altera um produto. Só admin.';


CREATE OR REPLACE FUNCTION "public"."update_backoffice_profession_type"(p_id integer, p_name text, p_synonyms text[], p_is_featured boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_synonyms text[];
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if length(v_name) not between 2 and 200 then
    raise exception 'invalid_name';
  end if;
  -- Sinônimos: sem espaço sobrando, sem vazio e sem repetido, na ordem em que vieram
  select coalesce(array_agg(t.s order by t.n), '{}') into v_synonyms
    from (select btrim(x.s) as s, min(x.n) as n
            from unnest(coalesce(p_synonyms, '{}')) with ordinality as x(s, n)
           where btrim(coalesce(x.s, '')) <> '' group by 1) t;
  if cardinality(v_synonyms) > 200 or exists (select 1 from unnest(v_synonyms) s where length(s) > 200) then
    raise exception 'invalid_synonyms';
  end if;

  lock table public.profession_types in share row exclusive mode;
  if exists (select 1 from public.profession_types p
              where p.id <> p_id and public.normalize_partner_description(p.name) = public.normalize_partner_description(v_name)) then
    raise exception 'name_in_use';
  end if;

  update public.profession_types
     set name = v_name, synonyms = v_synonyms, is_featured = coalesce(p_is_featured, false), updated_by = lower(auth.email())
   where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$function$;


ALTER FUNCTION "public"."update_backoffice_profession_type"(p_id integer, p_name text, p_synonyms text[], p_is_featured boolean) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_backoffice_profession_type"(p_id integer, p_name text, p_synonyms text[], p_is_featured boolean) IS 'Backoffice: Profissões — altera o nome, os sinônimos e se aparece primeiro. Só admin.';


CREATE OR REPLACE FUNCTION "public"."update_backoffice_result_partner_type"(p_id character varying, p_status_id integer, p_alert_enabled boolean DEFAULT NULL::boolean, p_alert_group text DEFAULT NULL::text, p_alert_action text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor record;
  v_old record;
  v_alert_group text := nullif(btrim(coalesce(p_alert_group, '')), '');
  v_alert_action text := nullif(btrim(coalesce(p_alert_action, '')), '');
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    raise exception 'forbidden';
  end if;
  if p_status_id is null or not exists (select 1 from public.status_types where id = p_status_id) then
    raise exception 'invalid_status';
  end if;
  if v_alert_group not in ('INTEGRATION', 'OPERATION', 'SECURITY') or (v_alert_group is null and p_alert_enabled) then
    raise exception 'invalid_alert_group';
  end if;
  if length(v_alert_action) > 500 then
    raise exception 'invalid_alert_action';
  end if;

  select status_id, is_confirmed into v_old from public.result_partner_types where id = p_id for update;
  if not found then
    raise exception 'not_found';
  end if;

  update public.result_partner_types
     set status_id = p_status_id, is_confirmed = true,
         alert_enabled = coalesce(p_alert_enabled, alert_enabled),
         alert_group = case when p_alert_enabled is null then alert_group else v_alert_group end,
         alert_action = case when p_alert_enabled is null then alert_action else v_alert_action end,
         updated_by = lower(auth.email())
   where id = p_id;

  if v_old.is_confirmed then
    return 0;
  end if;
  return public.apply_result_partner_type(p_id, v_old.status_id);
end;
$function$;


ALTER FUNCTION "public"."update_backoffice_result_partner_type"(p_id character varying, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_backoffice_result_partner_type"(p_id character varying, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) IS 'Backoffice: Resultados — altera um de-para de resposta e corrige as simulações (apply_result_partner_type). Só admin.';


CREATE OR REPLACE FUNCTION "public"."visit_stats"("p_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_partner_ids" bigint[] DEFAULT NULL::bigint[], "p_product_ids" integer[] DEFAULT NULL::integer[], "p_search" "text" DEFAULT NULL::"text", "p_status" "text"[] DEFAULT NULL::"text"[]) RETURNS TABLE("total" bigint, "consultas" bigint, "sites_parceiros" bigint, "simulacoes" bigint)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_user  public.backoffice_users;
  v_parts text[];
  v_prods text[];
begin
  select * into v_user
  from public.backoffice_users
  where lower(email) = lower(coalesce(case when public.is_current_user_backoffice() then auth.jwt() ->> 'email' end,''))
    and is_active = true;

  if v_user.id is null then
    raise exception 'not authorized';
  end if;

  if v_user.role = 'viewer' then
    v_parts := array(select jsonb_array_elements_text(coalesce(v_user.allowed_partners, '[]'::jsonb)));
    v_prods := array(select jsonb_array_elements_text(coalesce(v_user.allowed_products, '[]'::jsonb)));
  end if;

  -- Conta as mesmas linhas da lista (get_backoffice_consults), com os mesmos filtros: uma por consulta, simulação ou ida a
  -- site parceiro. [FIX F4]: partner_id e product_id vivem em visit_updates, a tabela contada aqui.
  return query
  select
    count(*)::bigint,
    count(*) filter (where vu.action = 'CONSULT')::bigint,
    count(*) filter (where vu.action = 'REDIRECT')::bigint,
    count(*) filter (where vu.action = 'SIMULATE')::bigint
  from public.visit_updates vu
  where vu.action in ('SIMULATE', 'CONSULT', 'REDIRECT')
    and (p_from is null or vu.created_at >= p_from)
    and (p_to   is null or vu.created_at <= p_to)
    and (v_parts is null or '*' = any(v_parts) or vu.partner_id::text = any(v_parts))
    and (v_prods is null or '*' = any(v_prods) or vu.product_id::text = any(v_prods))
    and (p_partner_ids is null or vu.partner_id = any(p_partner_ids))
    and (p_product_ids is null or vu.product_id = any(p_product_ids))
    and (p_status is null or case vu.action when 'SIMULATE' then 'SIMULAÇÃO' when 'CONSULT' then 'CONSULTA' when 'REDIRECT' then 'PARCEIRO' end = any(p_status))
    and (p_search is null or btrim(p_search) = '' or exists (
          select 1 from public.visit_entities e
          where e.visit_id = vu.visit_id
            and (e.name ilike '%' || btrim(p_search) || '%'
                 or (regexp_replace(p_search, '\D', '', 'g') <> ''
                     and regexp_replace(coalesce(e.document, ''), '\D', '', 'g') like '%' || regexp_replace(p_search, '\D', '', 'g') || '%'))));
end;
$$;


ALTER FUNCTION "public"."visit_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."visit_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) IS 'Backoffice: Consultas — totais do período (visitas, consultas, simulações) para os cards da tela, no escopo do usuário.';


CREATE TABLE IF NOT EXISTS "public"."allowed_email_domains" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "domain" "text" NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "text",
    "updated_by" "text"
);


ALTER TABLE "public"."allowed_email_domains" OWNER TO "postgres";


COMMENT ON COLUMN "public"."allowed_email_domains"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';



COMMENT ON COLUMN "public"."allowed_email_domains"."updated_by" IS 'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';


CREATE TABLE IF NOT EXISTS "public"."backoffice_access_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "email" "text" NOT NULL,
    "name" "text",
    "partners" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "products" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "reason" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "rejected_reason" "text",
    "requested_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "decided_at" timestamp with time zone,
    "decided_by" "text",
    CONSTRAINT "backoffice_access_requests_reason_check" CHECK ((("length"("btrim"("reason")) >= 1) AND ("length"("btrim"("reason")) <= 500))),
    CONSTRAINT "backoffice_access_requests_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'approved'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."backoffice_access_requests" OWNER TO "postgres";


COMMENT ON TABLE "public"."backoffice_access_requests" IS 'Pedidos de acesso ao backoffice (quem entrou com o login da empresa e não está em backoffice_users). Lido e gravado só por função do banco, chamada pela Edge Function manage-backoffice-users.';



CREATE TABLE IF NOT EXISTS "public"."backoffice_user_details" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "backoffice_user_id" "uuid",
    "target_email" "text" NOT NULL,
    "action" "text" NOT NULL,
    "actor_email" "text" NOT NULL,
    "old_values" "jsonb",
    "new_values" "jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "backoffice_user_details_action_check" CHECK (("action" = ANY (ARRAY['CREATE'::"text", 'ACTIVATE'::"text", 'DEACTIVATE'::"text", 'ROLE_CHANGE'::"text", 'PERMISSIONS_CHANGE'::"text", 'SBX_LOGIN_CHANGE'::"text"])))
);


ALTER TABLE "public"."backoffice_user_details" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."backoffice_users" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text",
    "email" "text" NOT NULL,
    "sbx_login" "text",
    "role" "public"."backofficerole" DEFAULT 'viewer'::"public"."backofficerole" NOT NULL,
    "is_active" boolean DEFAULT true,
    "allowed_partners" "jsonb" DEFAULT '[]'::"jsonb",
    "allowed_products" "jsonb" DEFAULT '[]'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text"
);


ALTER TABLE "public"."backoffice_users" OWNER TO "postgres";


COMMENT ON COLUMN "public"."backoffice_users"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';


CREATE TABLE IF NOT EXISTS "public"."category_types" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "product_id" integer,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text"
);


ALTER TABLE "public"."category_types" OWNER TO "postgres";


COMMENT ON COLUMN "public"."category_types"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';



COMMENT ON COLUMN "public"."category_types"."updated_by" IS 'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';




CREATE TABLE IF NOT EXISTS "public"."edge_rate_limit_blocks" (
    "bucket_key" "text" NOT NULL,
    "window_start" timestamp with time zone NOT NULL,
    "blocked_count" integer DEFAULT 1 NOT NULL,
    "max_requests" integer NOT NULL,
    "window_seconds" integer NOT NULL,
    "last_blocked_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."edge_rate_limit_blocks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."edge_rate_limits" (
    "bucket_key" "text" NOT NULL,
    "window_start" timestamp with time zone DEFAULT "now"() NOT NULL,
    "request_count" integer DEFAULT 1 NOT NULL
);


ALTER TABLE "public"."edge_rate_limits" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."financial_institution_partners" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "partner_id" bigint NOT NULL,
    "financial_institution_id" integer,
    "description" "text" NOT NULL,
    "partner_name" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "financial_institution_partners_description_check" CHECK ((("length"("btrim"("description")) >= 1) AND ("length"("btrim"("description")) <= 200)))
);


ALTER TABLE "public"."financial_institution_partners" OWNER TO "postgres";


COMMENT ON TABLE "public"."financial_institution_partners" IS 'De-para dos bancos: como cada parceiro chama o banco e a qual financial_institutions ele corresponde.';



COMMENT ON COLUMN "public"."financial_institution_partners"."financial_institution_id" IS 'Banco nosso. Vazio = a associar (linha criada sozinha quando chega um banco novo).';



COMMENT ON COLUMN "public"."financial_institution_partners"."description" IS 'O que o parceiro mandou: o código, ou o nome quando só vem o nome.';



COMMENT ON COLUMN "public"."financial_institution_partners"."partner_name" IS 'Nome do banco no parceiro, quando vem junto com o código.';



COMMENT ON COLUMN "public"."financial_institution_partners"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial ou linha criada sozinha.';



COMMENT ON COLUMN "public"."financial_institution_partners"."updated_by" IS 'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';




CREATE TABLE IF NOT EXISTS "public"."financial_institutions" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "logo_url" "text",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text"
);


ALTER TABLE "public"."financial_institutions" OWNER TO "postgres";


COMMENT ON COLUMN "public"."financial_institutions"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial ou linha criada sozinha.';



COMMENT ON COLUMN "public"."financial_institutions"."updated_by" IS 'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';




CREATE TABLE IF NOT EXISTS "public"."login_history" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "email" "text",
    "origin_page" "text",
    "origin_function" "text",
    "event" "text",
    "success" boolean,
    "failure_reason" "text",
    "ip_address" "text",
    "country" "text",
    "state" "text",
    "city" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "origin_details" "jsonb",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."login_history" OWNER TO "postgres";


COMMENT ON TABLE "public"."login_history" IS 'Tabela de histórico de acesso com suporte a origem';



CREATE TABLE IF NOT EXISTS "public"."login_history_details" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "login_history_id" "uuid" NOT NULL,
    "actor_email" "text" NOT NULL,
    "record_type" "text" NOT NULL,
    "record_id" "uuid" NOT NULL,
    "subject_document_hash" "text",
    "ip_address" "text",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "login_history_details_record_type_check" CHECK (("record_type" = ANY (ARRAY['simulation'::"text", 'consult'::"text"])))
);


ALTER TABLE "public"."login_history_details" OWNER TO "postgres";


COMMENT ON TABLE "public"."login_history_details" IS 'Detalhe de eventos do login_history com acesso a dados pessoais (pii_view): quem abriu qual registro de qual cliente.';



COMMENT ON COLUMN "public"."login_history_details"."record_type" IS 'simulation = simulations.id | consult = visit_updates.id';



COMMENT ON COLUMN "public"."login_history_details"."subject_document_hash" IS 'sha256 do CPF/CNPJ (só dígitos) do cliente do registro, para busca "quem acessou o cliente X".';



CREATE TABLE IF NOT EXISTS "public"."notification_alert_recipients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "email" "text" NOT NULL,
    "alert_categories" "text"[] NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "notification_alert_recipients_categories_check" CHECK ((("cardinality"("alert_categories") > 0) AND ("alert_categories" <@ ARRAY['ACCESS'::"text", 'INTEGRATION'::"text", 'OPERATION'::"text", 'SECURITY'::"text"])))
);


ALTER TABLE "public"."notification_alert_recipients" OWNER TO "postgres";


COMMENT ON TABLE "public"."notification_alert_recipients" IS 'Destinatários dos alertas de sistema. alert_categories: grupos que a pessoa recebe (ACCESS, INTEGRATION, OPERATION, SECURITY).';


COMMENT ON COLUMN "public"."notification_alert_recipients"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';



COMMENT ON COLUMN "public"."notification_alert_recipients"."updated_by" IS 'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';



CREATE TABLE IF NOT EXISTS "public"."notification_outbox" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "context_type" "text" NOT NULL,
    "visit_id" "uuid",
    "visit_update_id" "uuid",
    "simulation_id" "uuid",
    "simulation_update_id" "uuid",
    "channel" "text" NOT NULL,
    "template_slug" "text" NOT NULL,
    "recipient_type" "text" NOT NULL,
    "recipient" "text" NOT NULL,
    "subject" "text",
    "rendered_content" "text",
    "attachments" "jsonb",
    "raw_payload" "jsonb",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "retry_count" integer DEFAULT 0,
    "max_retries" integer DEFAULT 3,
    "error_message" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "notification_outbox_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'whatsapp'::"text", 'sms'::"text", 'push'::"text", 'slack'::"text"]))),
    CONSTRAINT "notification_outbox_context_type_check" CHECK (("context_type" = ANY (ARRAY['SIMULATION'::"text", 'VISIT'::"text", 'SYSTEM_ERROR'::"text", 'BACKOFFICE_ACCESS'::"text", 'SCREENING'::"text"]))),
    CONSTRAINT "notification_outbox_recipient_type_check" CHECK (("recipient_type" = ANY (ARRAY['ENTITY'::"text", 'PARTNER'::"text", 'INTERNAL'::"text"]))),
    CONSTRAINT "notification_outbox_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'sending'::"text", 'dead_letter'::"text"])))
);


ALTER TABLE "public"."notification_outbox" OWNER TO "postgres";


COMMENT ON COLUMN "public"."notification_outbox"."status" IS 'pending (na fila) -> processing (dispatcher pegou) -> sending (gateway travou e está enviando). dead_letter: tentativas esgotadas. Enviada sai da fila e vai para notifications.';



CREATE TABLE IF NOT EXISTS "public"."notifications" (
    "id" "uuid" NOT NULL,
    "context_type" "text" NOT NULL,
    "visit_id" "uuid",
    "visit_update_id" "uuid",
    "simulation_id" "uuid",
    "simulation_update_id" "uuid",
    "channel" "text" NOT NULL,
    "template_slug" "text" NOT NULL,
    "recipient_type" "text" NOT NULL,
    "recipient" "text" NOT NULL,
    "subject" "text",
    "rendered_content" "text",
    "attachments" "jsonb",
    "raw_payload" "jsonb",
    "status" "text" DEFAULT 'sent'::"text" NOT NULL,
    "created_at" timestamp with time zone NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "notifications_channel_check" CHECK (("channel" = ANY (ARRAY['email'::"text", 'whatsapp'::"text", 'sms'::"text", 'push'::"text", 'slack'::"text"]))),
    CONSTRAINT "notifications_context_type_check" CHECK (("context_type" = ANY (ARRAY['SIMULATION'::"text", 'VISIT'::"text", 'SYSTEM_ERROR'::"text", 'BACKOFFICE_ACCESS'::"text", 'SCREENING'::"text"]))),
    CONSTRAINT "notifications_recipient_type_check" CHECK (("recipient_type" = ANY (ARRAY['ENTITY'::"text", 'PARTNER'::"text", 'INTERNAL'::"text"]))),
    CONSTRAINT "notifications_status_check" CHECK (("status" = 'sent'::"text"))
);


ALTER TABLE "public"."notifications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."orchestrator_configs" (
    "id" bigint NOT NULL,
    "partner_id" bigint,
    "config_type" "text" NOT NULL,
    "lookup_id" bigint NOT NULL,
    "page_url" "text",
    "is_active" boolean DEFAULT true,
    "home_key" "text",
    "home_status" "text" DEFAULT 'hidden'::"text" NOT NULL,
    "home_order" integer,
    "home_offer_filter" "text",
    "offer_query_keyword" "text",
    "is_integrated" boolean DEFAULT false,
    "integration_method" "text",
    "entity_type" "text" DEFAULT 'PF+PJ'::"text",
    "integration_details" "jsonb" DEFAULT '{}'::"jsonb",
    "rules" "jsonb" DEFAULT '{"allow_custom_value": true, "installment_options": [12, 24, 36, 48, 60], "default_installments": 48, "max_down_payment_percentage": 80, "min_down_payment_percentage": 20}'::"jsonb",
    "consent_configs" "jsonb" DEFAULT '[]'::"jsonb",
    "page_configs" "jsonb" DEFAULT '{"box_bg": "bg-white/80", "box_radius": "rounded-3xl", "primary_color": "#8B5CF6"}'::"jsonb",
    "page_faqs" "jsonb" DEFAULT '[]'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "orchestrator_configs_config_type_check" CHECK (("config_type" = ANY (ARRAY['EVENT'::"text", 'SELLER'::"text", 'PRODUCT'::"text", 'SUBCATEGORY'::"text", 'CATEGORY'::"text"]))),
    CONSTRAINT "orchestrator_configs_entity_type_check" CHECK (("entity_type" = ANY (ARRAY['PF'::"text", 'PJ'::"text", 'PF+PJ'::"text"]))),
    CONSTRAINT "orchestrator_configs_home_status_check" CHECK (("home_status" = ANY (ARRAY['visible'::"text", 'coming_soon'::"text", 'hidden'::"text"]))),
    CONSTRAINT "orchestrator_configs_integration_method_check" CHECK (("integration_method" = ANY (ARRAY['API'::"text", 'EMAIL'::"text", 'FILE'::"text", 'MANUAL'::"text"])))
);


ALTER TABLE "public"."orchestrator_configs" OWNER TO "postgres";


COMMENT ON COLUMN "public"."orchestrator_configs"."home_key" IS 'Botão da home que esta linha alimenta (chave do flowsConfig em produtos.index.lazy.tsx).';



COMMENT ON COLUMN "public"."orchestrator_configs"."home_status" IS 'Exibição na home: visible | coming_soon (Em breve, desabilitado) | hidden.';



COMMENT ON COLUMN "public"."orchestrator_configs"."home_order" IS 'Ordem do botão na home.';



COMMENT ON COLUMN "public"."orchestrator_configs"."home_offer_filter" IS 'Filtro da Superbid para contar lotes do botão da home (com keyword financiamentosuperbidpay). Vazio = não conta.';



COMMENT ON COLUMN "public"."orchestrator_configs"."offer_query_keyword" IS 'Palavra (keyword) da consulta de lotes na Superbid para o botão da home e a lista. Vazio = todos os lotes abertos.';


COMMENT ON COLUMN "public"."orchestrator_configs"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';



COMMENT ON COLUMN "public"."orchestrator_configs"."updated_by" IS 'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';



ALTER TABLE "public"."orchestrator_configs" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."orchestrator_configs_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."partners" (
    "id" bigint NOT NULL,
    "name" "text" NOT NULL,
    "document" "text",
    "business_model" "text",
    "phone" "text",
    "email" "text",
    "contact_type" "text",
    "logo_url" "text",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "partners_business_model_check" CHECK (("business_model" = ANY (ARRAY['bank'::"text", 'corban'::"text", 'seller'::"text"]))),
    CONSTRAINT "partners_contact_type_check" CHECK (("contact_type" = ANY (ARRAY['whatsapp'::"text", 'email'::"text"])))
);


ALTER TABLE "public"."partners" OWNER TO "postgres";


COMMENT ON COLUMN "public"."partners"."business_model" IS 'Define se o parceiro é um Banco Direto, um Correspondente (Fandi) ou o próprio Vendedor (Financiamento Próprio).';



ALTER TABLE "public"."partners" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."partners_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."product_types" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text"
);


ALTER TABLE "public"."product_types" OWNER TO "postgres";


COMMENT ON COLUMN "public"."product_types"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';



COMMENT ON COLUMN "public"."product_types"."updated_by" IS 'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';




CREATE SEQUENCE IF NOT EXISTS "public"."product_types_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."product_types_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."product_types_id_seq" OWNED BY "public"."product_types"."id";



CREATE TABLE IF NOT EXISTS "public"."profession_types" (
    "id" integer NOT NULL,
    "cbo_code" "text",
    "name" "text" NOT NULL,
    "synonyms" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "is_manual" boolean DEFAULT false NOT NULL,
    "is_featured" boolean DEFAULT false NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "cbo_version" "date",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "profession_types_cbo_code_check" CHECK (("cbo_code" ~ '^[0-9]{6}$'::"text"))
);


ALTER TABLE "public"."profession_types" OWNER TO "postgres";


COMMENT ON TABLE "public"."profession_types" IS 'Profissões sugeridas no Car Equity: a lista da CBO (Ministério do Trabalho) e as cadastradas à mão. Tela Profissões do backoffice.';



COMMENT ON COLUMN "public"."profession_types"."cbo_code" IS 'Código da CBO (6 números). Vazio = cadastrada à mão.';



COMMENT ON COLUMN "public"."profession_types"."synonyms" IS 'Outros nomes da mesma profissão: a busca do campo Profissão também procura neles.';



COMMENT ON COLUMN "public"."profession_types"."is_manual" IS 'Inserida por fora da lista da CBO: pela tela ou na carga inicial. Continua verdadeira se a profissão entrar na CBO depois.';



COMMENT ON COLUMN "public"."profession_types"."is_featured" IS 'Aparece primeiro nas sugestões do campo Profissão.';



COMMENT ON COLUMN "public"."profession_types"."cbo_version" IS 'Data do arquivo do Ministério na última importação em que a profissão estava. Vazio = cadastrada à mão ou saiu da CBO.';



COMMENT ON COLUMN "public"."profession_types"."created_by" IS 'E-mail de quem cadastrou no backoffice. seed = carga inicial.';



COMMENT ON COLUMN "public"."profession_types"."updated_by" IS 'E-mail de quem alterou por último no backoffice. seed = carga inicial, nunca alterada pela tela.';




ALTER TABLE "public"."profession_types" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."profession_types_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."result_partner_types" (
    "id" character varying NOT NULL,
    "partner_id" integer NOT NULL,
    "status_id" integer,
    "description" "text" NOT NULL,
    "is_confirmed" boolean DEFAULT false NOT NULL,
    "alert_enabled" boolean DEFAULT false NOT NULL,
    "alert_group" "text",
    "alert_action" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "result_partner_types_alert_group_check" CHECK (("alert_group" = ANY (ARRAY['INTEGRATION'::"text", 'OPERATION'::"text", 'SECURITY'::"text"]))),
    CONSTRAINT "result_partner_types_alert_group_required" CHECK (((NOT "alert_enabled") OR ("alert_group" IS NOT NULL))),
    CONSTRAINT "result_partner_types_id_check" CHECK (("length"(("id")::"text") = 8))
);


ALTER TABLE "public"."result_partner_types" OWNER TO "postgres";


COMMENT ON TABLE "public"."result_partner_types" IS 'De-para: resposta do parceiro (partner_id + description) para o nosso status (status_id).';



COMMENT ON COLUMN "public"."result_partner_types"."status_id" IS 'Status nosso (status_types). Vazio e não confirmado = pendente; vazio e confirmado = ignorado.';



COMMENT ON COLUMN "public"."result_partner_types"."is_confirmed" IS 'false = pendente: a resposta chegou do parceiro e ninguém confirmou o status ainda.';



COMMENT ON COLUMN "public"."result_partner_types"."alert_enabled" IS 'true = a equipe recebe um e-mail quando esta resposta chega. Quem recebe: alert_group.';



COMMENT ON COLUMN "public"."result_partner_types"."alert_group" IS 'Grupo que recebe o alerta (notification_alert_recipients.alert_categories): INTEGRATION, OPERATION ou SECURITY. Obrigatório com alert_enabled.';



COMMENT ON COLUMN "public"."result_partner_types"."alert_action" IS 'O que a equipe deve fazer. Vai no corpo do e-mail do alerta.';



COMMENT ON COLUMN "public"."result_partner_types"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial ou linha criada sozinha.';



COMMENT ON COLUMN "public"."result_partner_types"."updated_by" IS 'E-mail de quem alterou pela tela. Vazio = criado pelo sistema ou por migration.';


CREATE TABLE IF NOT EXISTS "public"."screening_blocked_sellers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "search_id" "uuid" NOT NULL,
    "seller_id" "text" NOT NULL,
    "seller_name" "text",
    "reason" "text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "screening_blocked_sellers_reason_check" CHECK ((("length"("btrim"("reason")) >= 1) AND ("length"("btrim"("reason")) <= 500)))
);


ALTER TABLE "public"."screening_blocked_sellers" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_blocked_sellers" IS 'Screening (pré-seleção): vendedores bloqueados em cada busca (lote de vendedor bloqueado ativo nunca entra), com o motivo.';



CREATE TABLE IF NOT EXISTS "public"."screening_managers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "search_id" "uuid" NOT NULL,
    "manager_id" bigint NOT NULL,
    "manager_name" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text"
);


ALTER TABLE "public"."screening_managers" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_managers" IS 'Screening (pré-seleção): agentes de vendas (manager do lote na Superbid) aceitos em cada busca. Só lotes de agente ativo da lista entram; busca sem agente ativo não pré-seleciona nada.';



CREATE TABLE IF NOT EXISTS "public"."screening_municipalities" (
    "ibge_code" integer NOT NULL,
    "name" "text" NOT NULL,
    "normalized_name" "text" NOT NULL,
    "state" "text" NOT NULL,
    "latitude" numeric(9,6) NOT NULL,
    "longitude" numeric(9,6) NOT NULL,
    "is_capital" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "screening_municipalities_state_check" CHECK (("state" ~ '^[A-Z]{2}$'::"text"))
);


ALTER TABLE "public"."screening_municipalities" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_municipalities" IS 'Screening (pré-seleção): cidades do IBGE com coordenadas e a marcação de capital, para o alerta de distância até a capital da UF (linha reta). normalized_name = nome em minúsculas, sem acento, para achar a cidade do lote. Carga em migração à parte.';



CREATE TABLE IF NOT EXISTS "public"."screening_offer_updates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "screening_offer_id" "uuid" NOT NULL,
    "operation" "text" NOT NULL,
    "previous_status" "text",
    "status" "text" NOT NULL,
    "actor" "text" NOT NULL,
    "reason" "text",
    "details" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "ip_address" "text",
    "country" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "screening_offer_updates_operation_check" CHECK (("operation" = ANY (ARRAY['PRESELECT'::"text", 'EXCLUDE'::"text", 'APPROVE'::"text", 'REJECT'::"text", 'ENABLE'::"text", 'DISABLE'::"text", 'REOPEN'::"text", 'HIDE'::"text", 'CLOSE'::"text"]))),
    CONSTRAINT "screening_offer_updates_previous_status_check" CHECK ((("previous_status" IS NULL) OR ("previous_status" = ANY (ARRAY['preselected'::"text", 'approved'::"text", 'enabled'::"text", 'enabled_error'::"text", 'disabled'::"text", 'rejected'::"text", 'excluded'::"text"])))),
    CONSTRAINT "screening_offer_updates_reason_check" CHECK ((("reason" IS NULL) OR ("length"("reason") <= 500))),
    CONSTRAINT "screening_offer_updates_status_check" CHECK (("status" = ANY (ARRAY['preselected'::"text", 'approved'::"text", 'enabled'::"text", 'enabled_error'::"text", 'disabled'::"text", 'rejected'::"text", 'excluded'::"text"])))
);


ALTER TABLE "public"."screening_offer_updates" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_offer_updates" IS 'Screening: histórico de cada mudança de situação de um lote (screening_offers guarda só a atual). operation: PRESELECT (busca diária pré-selecionou), EXCLUDE (ficou fora dos filtros), APPROVE / REJECT (avaliação), ENABLE (habilitado: achado com a palavra de financiamento ou, na fase 2, pelo Webdesk), DISABLE (financiamento desligado), REOPEN (voltou para Pré-selecionado), HIDE (encerrou sem avaliação). actor = e-mail de quem fez ou "system" (busca diária). details = dados da mudança (ex.: motivos de exclusão); raw_payload = resposta da Superbid/Webdesk na fase 2, sempre sem segredos (stripSecrets).';



CREATE TABLE IF NOT EXISTS "public"."screening_recipients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "email" "text" NOT NULL,
    "note" "text",
    "email_alerts" "jsonb" DEFAULT "public"."screening_default_email_alerts"() NOT NULL,
    "search_ids" "uuid"[] DEFAULT '{}'::"uuid"[] NOT NULL,
    "send_days" smallint[] DEFAULT '{1,2,3,4,5}'::smallint[] NOT NULL,
    "last_digest_sent_at" timestamp with time zone,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "screening_recipients_email_alerts_check" CHECK ("public"."screening_valid_email_alerts"("email_alerts")),
    CONSTRAINT "screening_recipients_email_check" CHECK (("email" ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'::"text")),
    CONSTRAINT "screening_recipients_name_check" CHECK ((("length"("btrim"("name")) >= 1) AND ("length"("btrim"("name")) <= 120))),
    CONSTRAINT "screening_recipients_note_check" CHECK ((("note" IS NULL) OR ("length"("note") <= 500))),
    CONSTRAINT "screening_recipients_send_days_check" CHECK (((("cardinality"("send_days") >= 1) AND ("cardinality"("send_days") <= 7)) AND ("send_days" <@ ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint, (7)::smallint])))
);


ALTER TABLE "public"."screening_recipients" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_recipients" IS 'Screening: quem recebe o e-mail diário, usuário do módulo ou não. É a única lista do envio. Cadastro na tela Backoffice › Screening › Alertas (só admin do backoffice). Sem exclusão: desativar com is_active = false. Inativar o usuário do Screening ou do backoffice inativa o destinatário com o mesmo e-mail (inactivate_user_alerts).';



COMMENT ON COLUMN "public"."screening_recipients"."name" IS 'Nome de quem recebe (1 a 120 caracteres).';



COMMENT ON COLUMN "public"."screening_recipients"."email" IS 'E-mail (único, sem diferenciar maiúsculas).';



COMMENT ON COLUMN "public"."screening_recipients"."note" IS 'Observação livre (até 500 caracteres).';



COMMENT ON COLUMN "public"."screening_recipients"."email_alerts" IS 'Alertas do e-mail diário (jsonb, validado por screening_valid_email_alerts). Chave ausente = desligado.';



COMMENT ON COLUMN "public"."screening_recipients"."search_ids" IS 'Buscas do e-mail diário (screening_searches.id). Vazio = todas. Sem FK (array): o save valida; o e-mail ignora id que não existe mais ou busca inativa.';



COMMENT ON COLUMN "public"."screening_recipients"."send_days" IS 'Dias de envio do resumo (ISO: 1 = seg … 7 = dom), no fuso de Brasília. O aviso de falha sai todo dia.';



COMMENT ON COLUMN "public"."screening_recipients"."last_digest_sent_at" IS 'Último resumo enviado (generated_at da digest). "Novos" contam a partir daqui; nulo = desde o início da execução.';



COMMENT ON COLUMN "public"."screening_recipients"."is_active" IS 'Recebe o e-mail diário (false = desativado, mantém a configuração).';




CREATE TABLE IF NOT EXISTS "public"."screening_runs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "trigger_type" "text" NOT NULL,
    "mode" "text" DEFAULT 'full'::"text" NOT NULL,
    "triggered_by" "text" NOT NULL,
    "search_ids" "uuid"[] DEFAULT '{}'::"uuid"[] NOT NULL,
    "status" "text" DEFAULT 'running'::"text" NOT NULL,
    "started_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "finished_at" timestamp with time zone,
    "progress" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "counts" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "error_message" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "screening_runs_error_message_check" CHECK ((("error_message" IS NULL) OR ("length"("error_message") <= 1000))),
    CONSTRAINT "screening_runs_mode_check" CHECK (("mode" = ANY (ARRAY['incremental'::"text", 'full'::"text"]))),
    CONSTRAINT "screening_runs_progress_check" CHECK (("jsonb_typeof"("progress") = 'object'::"text")),
    CONSTRAINT "screening_runs_status_check" CHECK (("status" = ANY (ARRAY['running'::"text", 'success'::"text", 'failed'::"text"]))),
    CONSTRAINT "screening_runs_trigger_type_check" CHECK (("trigger_type" = ANY (ARRAY['schedule'::"text", 'manual'::"text"])))
);


ALTER TABLE "public"."screening_runs" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_runs" IS 'Screening: cada execução da busca. trigger_type: schedule (cron diário) ou manual (botão "Atualizar agora" no menu do módulo); triggered_by = e-mail de quem clicou ou "system"; search_ids vazio = todas as buscas ativas; counts = {found, preselected, excluded, enabled, hidden, errors}. Só uma execução "running" por vez (índice único parcial); a que passa de 15 min rodando é marcada como failed por start_screening_run e libera a próxima. "Atualizar agora" só para admin e manager do Screening. A tela mostra a última.';



COMMENT ON COLUMN "public"."screening_runs"."progress" IS 'Screening: andamento da execução {search_index, searches_total, search_name, phase (keyword|list|closed), page, pages_total, keyword_ids[], chain}. Atualizado a cada página.';



COMMENT ON COLUMN "public"."screening_runs"."mode" IS 'Screening: incremental (diária: lotes novos, habilitados e vencidos) ou full (completa: relê todos os lotes).';



CREATE TABLE IF NOT EXISTS "public"."screening_searches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "search_key" "text" NOT NULL,
    "name" "text" NOT NULL,
    "offer_filter" "text" NOT NULL,
    "allowed_subcategory_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
    "allowed_channel_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
    "allow_no_channel" boolean DEFAULT true NOT NULL,
    "max_age_years" integer,
    "max_mileage_km" integer,
    "min_offer_value" numeric(14,2),
    "fipe_vehicle_type" "text",
    "min_fipe_percent" numeric(5,2),
    "max_damaged_items" integer,
    "exclude_bad_engine" boolean DEFAULT false NOT NULL,
    "alert_terms" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "exclusion_terms" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "max_capital_distance_km" integer,
    "is_active" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "screening_searches_distance_check" CHECK ((("max_capital_distance_km" IS NULL) OR ("max_capital_distance_km" > 0))),
    CONSTRAINT "screening_searches_fipe_vehicle_type_check" CHECK ((("fipe_vehicle_type" IS NULL) OR ("fipe_vehicle_type" = ANY (ARRAY['cars'::"text", 'trucks'::"text"])))),
    CONSTRAINT "screening_searches_max_age_years_check" CHECK ((("max_age_years" IS NULL) OR (("max_age_years" >= 1) AND ("max_age_years" <= 100)))),
    CONSTRAINT "screening_searches_max_damaged_items_check" CHECK ((("max_damaged_items" IS NULL) OR ("max_damaged_items" >= 0))),
    CONSTRAINT "screening_searches_max_mileage_km_check" CHECK ((("max_mileage_km" IS NULL) OR ("max_mileage_km" > 0))),
    CONSTRAINT "screening_searches_min_fipe_percent_check" CHECK ((("min_fipe_percent" IS NULL) OR (("min_fipe_percent" > (0)::numeric) AND ("min_fipe_percent" <= (100)::numeric)))),
    CONSTRAINT "screening_searches_min_offer_value_check" CHECK ((("min_offer_value" IS NULL) OR ("min_offer_value" > (0)::numeric))),
    CONSTRAINT "screening_searches_name_check" CHECK ((("length"("btrim"("name")) >= 1) AND ("length"("btrim"("name")) <= 80))),
    CONSTRAINT "screening_searches_offer_filter_check" CHECK ((("length"("btrim"("offer_filter")) >= 1) AND ("length"("btrim"("offer_filter")) <= 500))),
    CONSTRAINT "screening_searches_search_key_check" CHECK (("search_key" ~ '^[a-z0-9_]{1,40}$'::"text"))
);


ALTER TABLE "public"."screening_searches" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_searches" IS 'Screening (pré-seleção): buscas de lotes na Superbid e seus filtros. offer_filter = filtro da API de ofertas; palavra de financiamento = a da rota (orchestrator_configs.offer_query_keyword); allowed_subcategory_ids vazio = todas; max_age_years = idade máxima (fabricação); max_mileage_km = quilometragem máxima (pelo texto); min_offer_value = valor mínimo; fipe_vehicle_type = tabela FIPE da busca (cars/trucks; vazio = sem FIPE); min_fipe_percent = corte em % da FIPE; max_damaged_items = máximo de itens avariados no laudo; exclude_bad_engine = tira motor ruim; alert_terms = termos que só alertam; exclusion_terms = termos que tiram da lista; max_capital_distance_km = alerta acima dessa distância. Busca inativa não roda.';



COMMENT ON COLUMN "public"."screening_searches"."max_age_years" IS 'Idade máxima do veículo em anos, pelo ano de fabricação (ano corrente - ano de fabricação). Vazio = qualquer idade.';



COMMENT ON COLUMN "public"."screening_searches"."max_mileage_km" IS 'Quilometragem máxima (tirada do título/descrição); acima dela o lote sai da lista. Sem km informada não exclui. Vazio = sem limite.';



COMMENT ON COLUMN "public"."screening_searches"."min_offer_value" IS 'Valor mínimo (lance atual/valor de venda) para ficar na lista. Vazio = sem mínimo.';



COMMENT ON COLUMN "public"."screening_searches"."fipe_vehicle_type" IS 'Tabela FIPE da busca: cars (carros e utilitários) ou trucks (caminhões). Preenchida: o motor e o botão consultam a FIPE e o lote só é aprovado com FIPE encontrada (fipe_required). Vazio = busca sem FIPE.';



COMMENT ON COLUMN "public"."screening_searches"."min_fipe_percent" IS 'Valor mínimo do lote em % do valor FIPE (1 a 100). Abaixo disso o lote sai da lista (below_fipe): muito abaixo da FIPE costuma ser sinistro/destruído e não financiável. Sem FIPE encontrada não exclui. Vazio = sem corte.';



COMMENT ON COLUMN "public"."screening_searches"."max_damaged_items" IS 'Máximo de itens "avariado/a" no laudo da descrição; acima disso o lote sai da lista. Vazio = sem limite.';



COMMENT ON COLUMN "public"."screening_searches"."exclude_bad_engine" IS 'Tira da lista lote com motor desmontado, avariado, fundido, que não funciona ou não liga (laudo).';



COMMENT ON COLUMN "public"."screening_searches"."exclusion_terms" IS 'Termos no título ou na descrição do lote (sem acento/maiúscula) que tiram o lote da lista (Fora dos filtros).';


COMMENT ON COLUMN "public"."screening_searches"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';



CREATE TABLE IF NOT EXISTS "public"."screening_users" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "email" "text" NOT NULL,
    "name" "text",
    "sbx_login" "text",
    "role" "text" DEFAULT 'viewer'::"text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "granted_by" "text",
    "granted_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "text",
    "updated_by" "text",
    CONSTRAINT "screening_users_email_check" CHECK (("email" ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'::"text")),
    CONSTRAINT "screening_users_role_check" CHECK (("role" = ANY (ARRAY['viewer'::"text", 'manager'::"text", 'admin'::"text"])))
);


ALTER TABLE "public"."screening_users" OWNER TO "postgres";


COMMENT ON TABLE "public"."screening_users" IS 'Screening: quem acessa o módulo /backoffice/screening e com que perfil, pelo e-mail da conta do SSO do backoffice. viewer = vê lista, alertas e configuração; manager = também aprova e nega; admin = também edita buscas, agentes e vendedores bloqueados. O acesso exige estar ativo aqui e em backoffice_users. A liberação é dada pelo admin no backoffice. sbx_login (opcional) = login da Superbid da pessoa: mostra o link do Screening no menu do avatar do site (has_screening_access). O e-mail diário não é configurado aqui: fica em screening_recipients. Inativar aqui inativa também o destinatário com o mesmo e-mail (inactivate_user_alerts).';


COMMENT ON COLUMN "public"."screening_users"."created_by" IS 'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';




CREATE TABLE IF NOT EXISTS "public"."simulation_collateral_home" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "simulation_id" "uuid" NOT NULL,
    "real_estate_type" "text",
    "estimated_value" numeric,
    "is_debt_free" boolean,
    "debt_amount" numeric DEFAULT 0,
    "city" "text",
    "state" "text",
    "collateral_details" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."simulation_collateral_home" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."simulation_collateral_vehicle" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "simulation_id" "uuid" NOT NULL,
    "license_plate" "text",
    "licensing_state" "text",
    "brand" "text",
    "model" "text",
    "manufacture_year" integer,
    "model_year" integer,
    "doors" integer,
    "fipe_code" "text",
    "fipe_value" numeric,
    "declared_value" numeric,
    "is_debt_free" boolean,
    "debt_amount" numeric DEFAULT 0,
    "kinship_degree" "text",
    "collateral_details" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."simulation_collateral_vehicle" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."simulation_consents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "simulation_id" "uuid" NOT NULL,
    "consent_id" "text",
    "accepted" boolean DEFAULT true,
    "accepted_at" timestamp with time zone DEFAULT "now"(),
    "partner_id" bigint,
    "product_id" integer,
    "entity_id" "text",
    "document" "text",
    "name" "text",
    "phone" "text",
    "email" "text",
    "birth_date" "date",
    "gender" "text",
    "entity_details" "jsonb",
    "ip_address" "text",
    "country" "text",
    "state" "text",
    "city" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "origin_details" "jsonb",
    "manager_details" "jsonb",
    "seller_details" "jsonb",
    "event_details" "jsonb",
    "offer_details" "jsonb",
    "page_snapshot" "jsonb" DEFAULT '{}'::"jsonb",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."simulation_consents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."simulation_consults" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "simulation_id" "uuid" NOT NULL,
    "financial_institution_id" integer,
    "is_selected" boolean DEFAULT false,
    "amortization_type" "text",
    "installment_value" numeric,
    "last_installment_value" numeric,
    "requested_value" numeric,
    "down_payment_amount" numeric,
    "down_payment_percentage" numeric,
    "financed_amount" numeric,
    "installments" integer,
    "cet_rate" numeric,
    "external_operation_id" "text",
    "status_id" integer,
    "simulation_details" "jsonb",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."simulation_consults" OWNER TO "postgres";


COMMENT ON COLUMN "public"."simulation_consults"."is_selected" IS 'Condição exibida ao cliente (FlowCredi: uma por banco, com as parcelas)';



COMMENT ON COLUMN "public"."simulation_consults"."amortization_type" IS 'Tabela de amortização: SAC | PRICE';



COMMENT ON COLUMN "public"."simulation_consults"."installment_value" IS '1ª parcela (no PRICE, a parcela fixa)';



COMMENT ON COLUMN "public"."simulation_consults"."last_installment_value" IS 'Última parcela';



CREATE TABLE IF NOT EXISTS "public"."simulation_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "visit_id" "uuid",
    "visit_update_id" "uuid",
    "simulation_id" "uuid",
    "simulation_update_id" "uuid",
    "product_id" integer,
    "step" "text",
    "origin" "text" NOT NULL,
    "event" "text" NOT NULL,
    "status" "text" NOT NULL,
    "reason" "text",
    "error_message" "text",
    "ip_address" "text",
    "country" "text",
    "state" "text",
    "city" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "origin_details" "jsonb",
    "raw_payload" "jsonb",
    "processed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "simulation_events_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'success'::"text", 'failed'::"text", 'refused'::"text", 'ignored'::"text"])))
);


ALTER TABLE "public"."simulation_events" OWNER TO "postgres";


COMMENT ON TABLE "public"."simulation_events" IS 'Registro das simulações passo a passo: pedido, parceiro, gravação, webhooks e falhas, com a origem de cada um. Sem acesso direto: só pelas RPCs save_simulation_events, claim_pending_simulation_events e finish_simulation_event e, no relatório Falhas do backoffice, get_backoffice_report_failures. Os eventos são apagados junto com a simulação ou a visita (gatilhos trg_delete_events_simulations e trg_delete_events_visits).';


COMMENT ON COLUMN "public"."simulation_events"."visit_id" IS 'Visita da simulação. Sem chave estrangeira: o evento pode chegar antes de a simulação existir. Ao apagar a visita, o gatilho trg_delete_events_visits apaga os eventos dela.';


COMMENT ON COLUMN "public"."simulation_events"."visit_update_id" IS 'Atualização da visita no momento do evento. Ao salvar a simulação ela pode mudar: eventos anteriores ficam com o número antigo.';


COMMENT ON COLUMN "public"."simulation_events"."simulation_id" IS 'Número da simulação. Sem ligação obrigatória: ela pode ainda não existir (aviso adiantado) ou ser inventada (aviso falso).';


COMMENT ON COLUMN "public"."simulation_events"."simulation_update_id" IS 'Registro de simulation_updates criado no evento. Vazio antes de a simulação ser salva.';


COMMENT ON COLUMN "public"."simulation_events"."product_id" IS 'Produto (product_types). Sem ligação obrigatória. Vazio quando ainda não se sabe qual é: lista de lotes sem produto, entrada do cliente ou aviso recusado.';


COMMENT ON COLUMN "public"."simulation_events"."step" IS 'Tela em que o cliente estava: property (Seu imóvel), simulation, offers, personal_data (Seus dados), after_submit (aviso do parceiro), page_open (abertura da jornada), offer_page, event_page, offer_list, my_simulations ou sign_in.';


COMMENT ON COLUMN "public"."simulation_events"."origin" IS 'Quem fez o evento: wallet, fandi, flowcredi ou, numa consulta que falhou, viacep, ibge e sbx.';


COMMENT ON COLUMN "public"."simulation_events"."event" IS 'O que aconteceu: simulation_requested, partner_session, simulation_result, simulation_saved, condition_chosen, proposal_requested, terms_accepted, proposal_sent, proposal_saved, webhook_received ou email_queued. Consultas, gravadas só quando falham: address_lookup, cities_lookup, offer_lookup, event_lookup e customer_lookup.';


COMMENT ON COLUMN "public"."simulation_events"."status" IS 'Se a etapa funcionou: pending (aviso esperando a simulação), success, failed, refused (barrado por nós) ou ignored. Negado e sem ofertas são success: a resposta do crédito fica em simulation_updates.';


COMMENT ON COLUMN "public"."simulation_events"."reason" IS 'Categoria da falha, em texto fixo (ex.: partner_error, timeout, invalid_signature). Vazio quando deu certo.';


COMMENT ON COLUMN "public"."simulation_events"."error_message" IS 'Detalhe do erro, sem dados pessoais nem segredos. Vazio quando deu certo.';


COMMENT ON COLUMN "public"."simulation_events"."raw_payload" IS 'Conteúdo da etapa, sem segredos e com os dados pessoais mascarados. No aviso pendente vai inteiro, para poder ser aplicado.';


COMMENT ON COLUMN "public"."simulation_events"."processed_at" IS 'Quando o evento foi fechado. No pendente, quando alguém começou a aplicar.';



CREATE TABLE IF NOT EXISTS "public"."simulation_offers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "simulation_id" "uuid" NOT NULL,
    "manager_name" "text",
    "manager_details" "jsonb",
    "seller_id" "text",
    "legal_name" "text",
    "economic_group" "text",
    "trade_name" "text",
    "seller_details" "jsonb",
    "event_id" "text",
    "event_description" "text",
    "event_start_date" timestamp with time zone,
    "event_end_date" timestamp with time zone,
    "event_details" "jsonb",
    "offer_id" "text",
    "offer_description" "text",
    "offer_value" numeric,
    "offer_current_value" numeric,
    "offer_available" boolean,
    "offer_checked_at" timestamp with time zone,
    "category_id" integer,
    "subcategory_id" integer,
    "subcategory" "text",
    "offer_details" "jsonb",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."simulation_offers" OWNER TO "postgres";


COMMENT ON COLUMN "public"."simulation_offers"."offer_current_value" IS 'Valor atual do lote (o offer_value é o valor com que o cliente simulou e não muda). Só muda enquanto offer_available é true ou null.';


COMMENT ON COLUMN "public"."simulation_offers"."offer_available" IS 'Lote aberto para negócio: true; vendido, encerrado, removido ou fora da consulta: false; null = ainda não conferido. Só muda enquanto true ou null.';


COMMENT ON COLUMN "public"."simulation_offers"."offer_checked_at" IS 'Data e hora da última consulta do lote na Superbid.';


CREATE TABLE IF NOT EXISTS "public"."simulation_updates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "simulation_id" "uuid" NOT NULL,
    "operation" "text" NOT NULL,
    "stage_id" integer,
    "status_id" integer,
    "result_partner_id" character varying(8),
    "simulation_details" "jsonb",
    "ip_address" "text",
    "country" "text",
    "state" "text",
    "city" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "origin_details" "jsonb",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "check_operation_type" CHECK (("operation" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text"])))
);


ALTER TABLE "public"."simulation_updates" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."simulations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "visit_id" "uuid" NOT NULL,
    "is_integrated" boolean DEFAULT false,
    "integration_method" "text",
    "partner_id" bigint,
    "product_id" integer,
    "entity_id" "text",
    "entity_type" "text",
    "document" "text",
    "name" "text",
    "phone" "text",
    "email" "text",
    "birth_date" "date",
    "gender" "text",
    "entity_details" "jsonb",
    "financial_institution_id" integer,
    "amortization_type" "text",
    "installment_value" numeric,
    "last_installment_value" numeric,
    "requested_value" numeric,
    "down_payment_amount" numeric,
    "down_payment_percentage" numeric,
    "financed_amount" numeric,
    "installments" integer,
    "cet_rate" numeric,
    "simulation_details" "jsonb",
    "stage_id" integer,
    "status_id" integer,
    "result_partner_id" character varying,
    "external_operation_id" "text",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "simulations_entity_type_check" CHECK (("entity_type" = ANY (ARRAY['F'::"text", 'J'::"text"]))),
    CONSTRAINT "simulations_integration_method_check" CHECK (("integration_method" = ANY (ARRAY['API'::"text", 'EMAIL'::"text", 'FILE'::"text", 'MANUAL'::"text"])))
);


ALTER TABLE "public"."simulations" OWNER TO "postgres";


COMMENT ON COLUMN "public"."simulations"."amortization_type" IS 'Tabela de amortização: SAC | PRICE';



COMMENT ON COLUMN "public"."simulations"."installment_value" IS '1ª parcela (no PRICE, a parcela fixa)';



COMMENT ON COLUMN "public"."simulations"."last_installment_value" IS 'Última parcela';



CREATE TABLE IF NOT EXISTS "public"."stage_types" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "position" integer,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."stage_types" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."status_types" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "stage_id" integer,
    "position" integer,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."status_types" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."visit_consents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "visit_id" "uuid" NOT NULL,
    "visit_update_id" "uuid",
    "consent_id" "text",
    "accepted" boolean DEFAULT true,
    "accepted_at" timestamp with time zone DEFAULT "now"(),
    "target_url" "text",
    "entity_id" "text",
    "document" "text",
    "name" "text",
    "phone" "text",
    "email" "text",
    "birth_date" "date",
    "gender" "text",
    "entity_details" "jsonb",
    "ip_address" "text",
    "country" "text",
    "state" "text",
    "city" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "origin_details" "jsonb",
    "page_snapshot" "jsonb",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."visit_consents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."visit_entities" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "visit_id" "uuid" NOT NULL,
    "entity_id" "text",
    "entity_type" "text",
    "document" "text",
    "name" "text",
    "phone" "text",
    "email" "text",
    "birth_date" "date",
    "gender" "text",
    "entity_details" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "visit_entities_entity_type_check" CHECK (("entity_type" = ANY (ARRAY['F'::"text", 'J'::"text"])))
);


ALTER TABLE "public"."visit_entities" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."visit_offers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "visit_id" "uuid" NOT NULL,
    "visit_update_id" "uuid",
    "manager_name" "text",
    "manager_details" "jsonb",
    "seller_id" "text",
    "legal_name" "text",
    "economic_group" "text",
    "trade_name" "text",
    "seller_details" "jsonb",
    "event_id" "text",
    "event_description" "text",
    "event_start_date" timestamp with time zone,
    "event_end_date" timestamp with time zone,
    "event_details" "jsonb",
    "offer_id" "text",
    "offer_description" "text",
    "offer_value" numeric,
    "offer_available" boolean,
    "offer_checked_at" timestamp with time zone,
    "category_id" integer,
    "subcategory_id" integer,
    "subcategory" "text",
    "offer_details" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."visit_offers" OWNER TO "postgres";


COMMENT ON COLUMN "public"."visit_offers"."offer_available" IS 'Lote aberto para negócio: true; vendido, encerrado, removido ou fora da consulta: false; null = ainda não conferido. Só muda enquanto true ou null.';


COMMENT ON COLUMN "public"."visit_offers"."offer_checked_at" IS 'Data e hora da última consulta do lote na Superbid.';


CREATE TABLE IF NOT EXISTS "public"."visit_orchestrator_configs" (
    "visit_id" "uuid" NOT NULL,
    "visit_update_id" "uuid" NOT NULL,
    "orchestrator_config_id" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."visit_orchestrator_configs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."visit_updates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "visit_id" "uuid" NOT NULL,
    "partner_id" integer,
    "product_id" integer,
    "utm_source" "text",
    "utm_medium" "text",
    "utm_campaign" "text",
    "origin_url" "text",
    "target_url" "text",
    "action" "text" NOT NULL,
    "action_description" "text",
    "ip_address" "text",
    "country" "text",
    "state" "text",
    "city" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "origin_details" "jsonb",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."visit_updates" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."visits" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "utm_source" "text",
    "utm_medium" "text",
    "utm_campaign" "text",
    "origin_url" "text",
    "target_url" "text",
    "action" "text" NOT NULL,
    "action_description" "text",
    "ip_address" "text",
    "country" "text",
    "state" "text",
    "city" "text",
    "user_agent" "text",
    "device_type" "text",
    "operating_system" "text",
    "origin_details" "jsonb",
    "raw_payload" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."visits" OWNER TO "postgres";


ALTER TABLE ONLY "public"."allowed_email_domains"
    ADD CONSTRAINT "allowed_email_domains_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."backoffice_access_requests"
    ADD CONSTRAINT "backoffice_access_requests_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."backoffice_user_details"
    ADD CONSTRAINT "backoffice_user_details_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."backoffice_users"
    ADD CONSTRAINT "backoffice_users_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."backoffice_users"
    ADD CONSTRAINT "backoffice_users_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."category_types"
    ADD CONSTRAINT "category_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."edge_rate_limit_blocks"
    ADD CONSTRAINT "edge_rate_limit_blocks_pkey" PRIMARY KEY ("bucket_key", "window_start");



ALTER TABLE ONLY "public"."edge_rate_limits"
    ADD CONSTRAINT "edge_rate_limits_pkey" PRIMARY KEY ("bucket_key");



ALTER TABLE ONLY "public"."financial_institution_partners"
    ADD CONSTRAINT "financial_institution_partners_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."financial_institutions"
    ADD CONSTRAINT "financial_institutions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."login_history_details"
    ADD CONSTRAINT "login_history_details_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."login_history"
    ADD CONSTRAINT "login_history_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notification_alert_recipients"
    ADD CONSTRAINT "notification_alert_recipients_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."notification_alert_recipients"
    ADD CONSTRAINT "notification_alert_recipients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notification_outbox"
    ADD CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."orchestrator_configs"
    ADD CONSTRAINT "orchestrator_configs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."partners"
    ADD CONSTRAINT "partners_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."product_types"
    ADD CONSTRAINT "product_types_name_key" UNIQUE ("name");



ALTER TABLE ONLY "public"."product_types"
    ADD CONSTRAINT "product_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profession_types"
    ADD CONSTRAINT "profession_types_cbo_code_key" UNIQUE ("cbo_code");



ALTER TABLE ONLY "public"."profession_types"
    ADD CONSTRAINT "profession_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."result_partner_types"
    ADD CONSTRAINT "result_partner_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_blocked_sellers"
    ADD CONSTRAINT "screening_blocked_sellers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_blocked_sellers"
    ADD CONSTRAINT "screening_blocked_sellers_search_seller_key" UNIQUE ("search_id", "seller_id");



ALTER TABLE ONLY "public"."screening_managers"
    ADD CONSTRAINT "screening_managers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_managers"
    ADD CONSTRAINT "screening_managers_search_manager_key" UNIQUE ("search_id", "manager_id");



ALTER TABLE ONLY "public"."screening_municipalities"
    ADD CONSTRAINT "screening_municipalities_pkey" PRIMARY KEY ("ibge_code");



ALTER TABLE ONLY "public"."screening_offer_updates"
    ADD CONSTRAINT "screening_offer_updates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_offers"
    ADD CONSTRAINT "screening_offers_offer_id_key" UNIQUE ("offer_id");



ALTER TABLE ONLY "public"."screening_offers"
    ADD CONSTRAINT "screening_offers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_recipients"
    ADD CONSTRAINT "screening_recipients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_runs"
    ADD CONSTRAINT "screening_runs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_searches"
    ADD CONSTRAINT "screening_searches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."screening_searches"
    ADD CONSTRAINT "screening_searches_search_key_key" UNIQUE ("search_key");



ALTER TABLE ONLY "public"."screening_users"
    ADD CONSTRAINT "screening_users_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulation_collateral_home"
    ADD CONSTRAINT "simulation_collateral_home_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulation_collateral_vehicle"
    ADD CONSTRAINT "simulation_collateral_vehicle_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulation_consents"
    ADD CONSTRAINT "simulation_consents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulation_consults"
    ADD CONSTRAINT "simulation_consults_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulation_events"
    ADD CONSTRAINT "simulation_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulation_offers"
    ADD CONSTRAINT "simulation_offers_pkey1" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulation_updates"
    ADD CONSTRAINT "simulation_updates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stage_types"
    ADD CONSTRAINT "stage_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."status_types"
    ADD CONSTRAINT "status_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."result_partner_types"
    ADD CONSTRAINT "unique_partner_message" UNIQUE ("partner_id", "description");



ALTER TABLE ONLY "public"."visit_consents"
    ADD CONSTRAINT "visit_consents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."visit_consents"
    ADD CONSTRAINT "visit_consents_update_consent_unique" UNIQUE ("visit_update_id", "consent_id");



ALTER TABLE ONLY "public"."visit_entities"
    ADD CONSTRAINT "visit_entities_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."visit_offers"
    ADD CONSTRAINT "visit_offers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."visit_orchestrator_configs"
    ADD CONSTRAINT "visit_orchestrator_configs_pkey1" PRIMARY KEY ("visit_id", "visit_update_id", "orchestrator_config_id");



ALTER TABLE ONLY "public"."visit_updates"
    ADD CONSTRAINT "visit_updates_pkey1" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."visits"
    ADD CONSTRAINT "visits_pkey1" PRIMARY KEY ("id");



CREATE UNIQUE INDEX "allowed_email_domains_domain_key" ON "public"."allowed_email_domains" USING "btree" ("lower"("btrim"("domain")));



COMMENT ON INDEX "public"."allowed_email_domains_domain_key" IS 'Um domínio só uma vez (sem maiúsculas e espaços). create_backoffice_domain devolve domain_in_use.';



CREATE UNIQUE INDEX "backoffice_access_requests_pending_key" ON "public"."backoffice_access_requests" USING "btree" ("lower"("email")) WHERE ("status" = 'pending'::"text");



CREATE INDEX "backoffice_user_details_user_idx" ON "public"."backoffice_user_details" USING "btree" ("backoffice_user_id", "created_at" DESC);



CREATE UNIQUE INDEX "backoffice_users_sbx_login_key" ON "public"."backoffice_users" USING "btree" ("lower"("sbx_login")) WHERE ("sbx_login" IS NOT NULL);



CREATE INDEX "idx_backoffice_access_requests_email" ON "public"."backoffice_access_requests" USING "btree" ("lower"("email"), "requested_at" DESC);



CREATE INDEX "idx_backoffice_users_auth_lookup" ON "public"."backoffice_users" USING "btree" ("email", "is_active");



CREATE INDEX "idx_backoffice_users_created_desc" ON "public"."backoffice_users" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_backoffice_users_lower_email" ON "public"."backoffice_users" USING "btree" ("lower"("email"));



CREATE UNIQUE INDEX "financial_institution_partners_partner_description_key" ON "public"."financial_institution_partners" USING "btree" ("partner_id", "public"."normalize_partner_description"("description"));



CREATE INDEX "idx_category_types_product_id" ON "public"."category_types" USING "btree" ("product_id");



CREATE INDEX "idx_financial_institution_partners_financial_institution_id" ON "public"."financial_institution_partners" USING "btree" ("financial_institution_id");



CREATE INDEX "idx_login_history_city_null" ON "public"."login_history" USING "btree" ("created_at" DESC) WHERE ("city" IS NULL);



CREATE INDEX "idx_login_history_created_at" ON "public"."login_history" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_login_history_email" ON "public"."login_history" USING "btree" ("email");



CREATE INDEX "idx_login_history_email_date" ON "public"."login_history" USING "btree" ("email", "created_at" DESC);



CREATE INDEX "idx_login_history_email_trgm" ON "public"."login_history" USING "gin" ("email" "extensions"."gin_trgm_ops");



CREATE INDEX "idx_login_history_event_date" ON "public"."login_history" USING "btree" ("event", "created_at" DESC);



CREATE INDEX "idx_login_history_ip_trgm" ON "public"."login_history" USING "gin" ("ip_address" "extensions"."gin_trgm_ops");



CREATE INDEX "idx_login_history_success_date" ON "public"."login_history" USING "btree" ("success", "created_at" DESC);



CREATE INDEX "idx_login_history_success_failure" ON "public"."login_history" USING "btree" ("success", "failure_reason");



CREATE INDEX "idx_notification_alert_recipients_active" ON "public"."notification_alert_recipients" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_notification_outbox_status" ON "public"."notification_outbox" USING "btree" ("status");



CREATE INDEX "idx_notification_outbox_status_created" ON "public"."notification_outbox" USING "btree" ("status", "created_at") WHERE ("status" = 'pending'::"text");



CREATE INDEX "idx_orchestrator_configs_lookup_composite" ON "public"."orchestrator_configs" USING "btree" ("partner_id", "config_type", "lookup_id");



CREATE INDEX "idx_result_partner_types_status_id" ON "public"."result_partner_types" USING "btree" ("status_id");



CREATE INDEX "idx_screening_blocked_sellers_search_id" ON "public"."screening_blocked_sellers" USING "btree" ("search_id");



CREATE INDEX "idx_screening_managers_search_id" ON "public"."screening_managers" USING "btree" ("search_id");



CREATE INDEX "idx_screening_municipalities_lookup" ON "public"."screening_municipalities" USING "btree" ("state", "normalized_name");



CREATE INDEX "idx_screening_offer_updates_created_at_desc" ON "public"."screening_offer_updates" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_screening_offer_updates_screening_offer_id" ON "public"."screening_offer_updates" USING "btree" ("screening_offer_id", "created_at" DESC);



CREATE INDEX "idx_screening_offers_created_at_desc" ON "public"."screening_offers" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_screening_offers_end_date" ON "public"."screening_offers" USING "btree" ("end_date") WHERE (("hidden_at" IS NULL) AND ("status" = 'preselected'::"text"));



CREATE INDEX "idx_screening_offers_excluded_manager" ON "public"."screening_offers" USING "btree" ("search_id", "manager_id") WHERE ("status" = 'excluded'::"text");



CREATE INDEX "idx_screening_offers_excluded_seller" ON "public"."screening_offers" USING "btree" ("search_id", "seller_id") WHERE ("status" = 'excluded'::"text");



CREATE INDEX "idx_screening_offers_fipe_pending" ON "public"."screening_offers" USING "btree" ("first_seen_at" DESC) WHERE (("fipe_checked_at" IS NULL) AND ("status" = ANY (ARRAY['preselected'::"text", 'approved'::"text"])) AND ("hidden_at" IS NULL) AND ("closed_at" IS NULL));



CREATE INDEX "idx_screening_offers_manager_id" ON "public"."screening_offers" USING "btree" ("manager_id");



CREATE INDEX "idx_screening_offers_search_id" ON "public"."screening_offers" USING "btree" ("search_id");



CREATE INDEX "idx_screening_offers_search_last_seen" ON "public"."screening_offers" USING "btree" ("search_id", "last_seen_at") WHERE (("hidden_at" IS NULL) AND ("closed_at" IS NULL));



CREATE INDEX "idx_screening_offers_search_status" ON "public"."screening_offers" USING "btree" ("search_id", "status", "end_date") WHERE ("hidden_at" IS NULL);



CREATE INDEX "idx_screening_runs_created_at_desc" ON "public"."screening_runs" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_simulation_collateral_home_sim_id" ON "public"."simulation_collateral_home" USING "btree" ("simulation_id");



CREATE INDEX "idx_simulation_collateral_vehicle_sim_id" ON "public"."simulation_collateral_vehicle" USING "btree" ("simulation_id");



CREATE INDEX "idx_simulation_consents_partner_id" ON "public"."simulation_consents" USING "btree" ("partner_id");



CREATE INDEX "idx_simulation_consents_product_id" ON "public"."simulation_consents" USING "btree" ("product_id");



CREATE INDEX "idx_simulation_consents_simulation_id" ON "public"."simulation_consents" USING "btree" ("simulation_id");



CREATE INDEX "idx_simulation_consults_fi_id" ON "public"."simulation_consults" USING "btree" ("financial_institution_id");



CREATE INDEX "idx_simulation_consults_simulation_id" ON "public"."simulation_consults" USING "btree" ("simulation_id");



CREATE INDEX "idx_simulation_consults_status_id" ON "public"."simulation_consults" USING "btree" ("status_id");



CREATE INDEX "idx_simulation_events_created_at_desc" ON "public"."simulation_events" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_simulation_events_failures" ON "public"."simulation_events" USING "btree" ("created_at" DESC) WHERE ("status" = ANY (ARRAY['failed'::"text", 'refused'::"text", 'ignored'::"text"]));



CREATE INDEX "idx_simulation_events_pending" ON "public"."simulation_events" USING "btree" ("created_at") WHERE ("status" = 'pending'::"text");



CREATE INDEX "idx_simulation_events_simulation_id" ON "public"."simulation_events" USING "btree" ("simulation_id", "created_at" DESC);



CREATE INDEX "idx_simulation_events_visit_id" ON "public"."simulation_events" USING "btree" ("visit_id");



CREATE INDEX "idx_simulation_offers_category_id" ON "public"."simulation_offers" USING "btree" ("category_id");



CREATE INDEX "idx_simulation_offers_offer_pending" ON "public"."simulation_offers" USING "btree" ("offer_id") WHERE ("offer_available" IS NOT FALSE);



CREATE INDEX "idx_simulation_offers_simulation_id" ON "public"."simulation_offers" USING "btree" ("simulation_id");



CREATE UNIQUE INDEX "idx_simulation_offers_unique_composite" ON "public"."simulation_offers" USING "btree" ("simulation_id", "offer_id");



CREATE INDEX "idx_simulation_updates_created_at_desc" ON "public"."simulation_updates" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_simulation_updates_result_partner_id" ON "public"."simulation_updates" USING "btree" ("result_partner_id");



CREATE INDEX "idx_simulation_updates_simulation_id" ON "public"."simulation_updates" USING "btree" ("simulation_id");



CREATE INDEX "idx_simulation_updates_stage_id" ON "public"."simulation_updates" USING "btree" ("stage_id");



CREATE INDEX "idx_simulation_updates_status_id" ON "public"."simulation_updates" USING "btree" ("status_id");



CREATE INDEX "idx_simulations_created_at_desc" ON "public"."simulations" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_simulations_entity_product" ON "public"."simulations" USING "btree" ("entity_id", "product_id");



CREATE INDEX "idx_simulations_feed_composite" ON "public"."simulations" USING "btree" ("created_at" DESC, "partner_id", "product_id");



CREATE INDEX "idx_simulations_financial_institution_id" ON "public"."simulations" USING "btree" ("financial_institution_id");



CREATE INDEX "idx_simulations_partner_id" ON "public"."simulations" USING "btree" ("partner_id");



CREATE INDEX "idx_simulations_product_id" ON "public"."simulations" USING "btree" ("product_id");



CREATE INDEX "idx_simulations_result_partner_id" ON "public"."simulations" USING "btree" ("result_partner_id");



CREATE INDEX "idx_simulations_stage_id" ON "public"."simulations" USING "btree" ("stage_id");



CREATE INDEX "idx_simulations_status_id" ON "public"."simulations" USING "btree" ("status_id");



CREATE INDEX "idx_simulations_visit_id" ON "public"."simulations" USING "btree" ("visit_id");



CREATE INDEX "idx_status_types_stage_id" ON "public"."status_types" USING "btree" ("stage_id");



CREATE INDEX "idx_visit_consents_visit_id" ON "public"."visit_consents" USING "btree" ("visit_id");



CREATE INDEX "idx_visit_consents_visit_update_id" ON "public"."visit_consents" USING "btree" ("visit_update_id");



CREATE INDEX "idx_visit_entities_visit_id" ON "public"."visit_entities" USING "btree" ("visit_id");



CREATE INDEX "idx_visit_offers_category_id" ON "public"."visit_offers" USING "btree" ("category_id");



CREATE INDEX "idx_visit_offers_offer_pending" ON "public"."visit_offers" USING "btree" ("offer_id") WHERE ("offer_available" IS NOT FALSE);



CREATE UNIQUE INDEX "idx_visit_offers_unique_composite" ON "public"."visit_offers" USING "btree" ("visit_id", "visit_update_id", "offer_id");



CREATE INDEX "idx_visit_offers_visit_created" ON "public"."visit_offers" USING "btree" ("visit_id", "created_at" DESC);



CREATE INDEX "idx_visit_offers_visit_id" ON "public"."visit_offers" USING "btree" ("visit_id");



CREATE INDEX "idx_visit_offers_visit_offer" ON "public"."visit_offers" USING "btree" ("visit_id", "offer_id") WHERE ("offer_id" IS NOT NULL);



CREATE INDEX "idx_visit_orch_configs_config_id" ON "public"."visit_orchestrator_configs" USING "btree" ("orchestrator_config_id");



CREATE INDEX "idx_visit_orch_configs_visit_id" ON "public"."visit_orchestrator_configs" USING "btree" ("visit_id");



CREATE INDEX "idx_visit_orch_configs_visit_update_id" ON "public"."visit_orchestrator_configs" USING "btree" ("visit_update_id");



CREATE INDEX "idx_visit_updates_action" ON "public"."visit_updates" USING "btree" ("action");



CREATE INDEX "idx_visit_updates_partner_id" ON "public"."visit_updates" USING "btree" ("partner_id");



CREATE INDEX "idx_visit_updates_product_id" ON "public"."visit_updates" USING "btree" ("product_id");



CREATE INDEX "idx_visit_updates_visit_id" ON "public"."visit_updates" USING "btree" ("visit_id");



CREATE INDEX "idx_visits_created_at" ON "public"."visits" USING "btree" ("created_at" DESC);



CREATE INDEX "login_history_details_actor_idx" ON "public"."login_history_details" USING "btree" ("actor_email", "created_at" DESC);



CREATE INDEX "login_history_details_login_history_id_idx" ON "public"."login_history_details" USING "btree" ("login_history_id");



CREATE INDEX "login_history_details_record_idx" ON "public"."login_history_details" USING "btree" ("record_type", "record_id");



CREATE INDEX "login_history_details_subject_idx" ON "public"."login_history_details" USING "btree" ("subject_document_hash", "created_at" DESC);



CREATE UNIQUE INDEX "screening_municipalities_state_capital_key" ON "public"."screening_municipalities" USING "btree" ("state") WHERE "is_capital";



CREATE UNIQUE INDEX "screening_recipients_email_key" ON "public"."screening_recipients" USING "btree" ("lower"("email"));



CREATE UNIQUE INDEX "screening_runs_running_key" ON "public"."screening_runs" USING "btree" ((true)) WHERE ("status" = 'running'::"text");



CREATE UNIQUE INDEX "screening_users_email_key" ON "public"."screening_users" USING "btree" ("lower"("email"));



CREATE UNIQUE INDEX "screening_users_sbx_login_key" ON "public"."screening_users" USING "btree" ("lower"("sbx_login")) WHERE ("sbx_login" IS NOT NULL);



CREATE UNIQUE INDEX "visit_entities_visit_id_key" ON "public"."visit_entities" USING "btree" ("visit_id");



CREATE OR REPLACE TRIGGER "trg_backoffice_user_details" AFTER INSERT OR UPDATE ON "public"."backoffice_users" FOR EACH ROW EXECUTE FUNCTION "public"."log_backoffice_user_change"();



CREATE OR REPLACE TRIGGER "trg_delete_events_simulations" AFTER DELETE ON "public"."simulations" FOR EACH ROW EXECUTE FUNCTION "public"."delete_simulation_events"();



CREATE OR REPLACE TRIGGER "trg_delete_events_visits" AFTER DELETE ON "public"."visits" FOR EACH ROW EXECUTE FUNCTION "public"."delete_simulation_events"();



CREATE OR REPLACE TRIGGER "trg_inactivate_alerts_backoffice_users" AFTER UPDATE OF "is_active" ON "public"."backoffice_users" FOR EACH ROW WHEN (("old"."is_active" AND (NOT "new"."is_active"))) EXECUTE FUNCTION "public"."inactivate_user_alerts"();



CREATE OR REPLACE TRIGGER "trg_inactivate_alerts_screening_users" AFTER UPDATE OF "is_active" ON "public"."screening_users" FOR EACH ROW WHEN (("old"."is_active" AND (NOT "new"."is_active"))) EXECUTE FUNCTION "public"."inactivate_user_alerts"();



CREATE OR REPLACE TRIGGER "trg_updated_at_allowed_email_domains" BEFORE UPDATE ON "public"."allowed_email_domains" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_backoffice_users" BEFORE UPDATE ON "public"."backoffice_users" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_category_types" BEFORE UPDATE ON "public"."category_types" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_financial_institution_partners" BEFORE UPDATE ON "public"."financial_institution_partners" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_financial_institutions" BEFORE UPDATE ON "public"."financial_institutions" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_login_history" BEFORE UPDATE ON "public"."login_history" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_notification_alert_recipients" BEFORE UPDATE ON "public"."notification_alert_recipients" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_notifications" BEFORE UPDATE ON "public"."notifications" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_orchestrator_configs" BEFORE UPDATE ON "public"."orchestrator_configs" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_outbox" BEFORE UPDATE ON "public"."notification_outbox" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_partners" BEFORE UPDATE ON "public"."partners" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_product_types" BEFORE UPDATE ON "public"."product_types" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_profession_types" BEFORE UPDATE ON "public"."profession_types" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_result_partner_types" BEFORE UPDATE ON "public"."result_partner_types" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_blocked_sellers" BEFORE UPDATE ON "public"."screening_blocked_sellers" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_managers" BEFORE UPDATE ON "public"."screening_managers" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_municipalities" BEFORE UPDATE ON "public"."screening_municipalities" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_offer_updates" BEFORE UPDATE ON "public"."screening_offer_updates" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_offers" BEFORE UPDATE ON "public"."screening_offers" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_recipients" BEFORE UPDATE ON "public"."screening_recipients" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_runs" BEFORE UPDATE ON "public"."screening_runs" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_searches" BEFORE UPDATE ON "public"."screening_searches" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_screening_users" BEFORE UPDATE ON "public"."screening_users" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulation_collateral_home" BEFORE UPDATE ON "public"."simulation_collateral_home" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulation_collateral_vehicle" BEFORE UPDATE ON "public"."simulation_collateral_vehicle" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulation_consents" BEFORE UPDATE ON "public"."simulation_consents" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulation_consults" BEFORE UPDATE ON "public"."simulation_consults" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulation_events" BEFORE UPDATE ON "public"."simulation_events" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulation_offers" BEFORE UPDATE ON "public"."simulation_offers" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulation_updates" BEFORE UPDATE ON "public"."simulation_updates" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_simulations" BEFORE UPDATE ON "public"."simulations" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_stage_types" BEFORE UPDATE ON "public"."stage_types" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_status_types" BEFORE UPDATE ON "public"."status_types" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_visit_consents" BEFORE UPDATE ON "public"."visit_consents" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_visit_entities" BEFORE UPDATE ON "public"."visit_entities" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_visit_offers" BEFORE UPDATE ON "public"."visit_offers" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_visit_orchestrator_configs" BEFORE UPDATE ON "public"."visit_orchestrator_configs" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



CREATE OR REPLACE TRIGGER "trg_updated_at_visits" BEFORE UPDATE ON "public"."visits" FOR EACH ROW EXECUTE FUNCTION "public"."handle_updated_at"();



ALTER TABLE ONLY "public"."backoffice_user_details"
    ADD CONSTRAINT "backoffice_user_details_backoffice_user_id_fkey" FOREIGN KEY ("backoffice_user_id") REFERENCES "public"."backoffice_users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."category_types"
    ADD CONSTRAINT "category_types_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."product_types"("id");



ALTER TABLE ONLY "public"."login_history_details"
    ADD CONSTRAINT "login_history_details_login_history_id_fkey" FOREIGN KEY ("login_history_id") REFERENCES "public"."login_history"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."orchestrator_configs"
    ADD CONSTRAINT "orchestrator_configs_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id");



ALTER TABLE ONLY "public"."financial_institution_partners"
    ADD CONSTRAINT "financial_institution_partners_financial_institution_id_fkey" FOREIGN KEY ("financial_institution_id") REFERENCES "public"."financial_institutions"("id");



ALTER TABLE ONLY "public"."financial_institution_partners"
    ADD CONSTRAINT "financial_institution_partners_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id");



ALTER TABLE ONLY "public"."result_partner_types"
    ADD CONSTRAINT "result_partner_types_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id");



ALTER TABLE ONLY "public"."result_partner_types"
    ADD CONSTRAINT "result_partner_types_status_id_fkey" FOREIGN KEY ("status_id") REFERENCES "public"."status_types"("id");



ALTER TABLE ONLY "public"."screening_blocked_sellers"
    ADD CONSTRAINT "screening_blocked_sellers_search_id_fkey" FOREIGN KEY ("search_id") REFERENCES "public"."screening_searches"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."screening_managers"
    ADD CONSTRAINT "screening_managers_search_id_fkey" FOREIGN KEY ("search_id") REFERENCES "public"."screening_searches"("id") ON UPDATE CASCADE ON DELETE CASCADE;



ALTER TABLE ONLY "public"."screening_offer_updates"
    ADD CONSTRAINT "screening_offer_updates_screening_offer_id_fkey" FOREIGN KEY ("screening_offer_id") REFERENCES "public"."screening_offers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."screening_offers"
    ADD CONSTRAINT "screening_offers_search_id_fkey" FOREIGN KEY ("search_id") REFERENCES "public"."screening_searches"("id") ON UPDATE CASCADE ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."simulation_collateral_home"
    ADD CONSTRAINT "simulation_collateral_home_simulation_id_fkey" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."simulation_collateral_vehicle"
    ADD CONSTRAINT "simulation_collateral_vehicle_simulation_id_fkey" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."simulation_consents"
    ADD CONSTRAINT "simulation_consents_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."simulation_consents"
    ADD CONSTRAINT "simulation_consents_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."product_types"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."simulation_consents"
    ADD CONSTRAINT "simulation_consents_simulation_id_fkey" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."simulation_consults"
    ADD CONSTRAINT "simulation_consults_financial_institution_id_fkey" FOREIGN KEY ("financial_institution_id") REFERENCES "public"."financial_institutions"("id");



ALTER TABLE ONLY "public"."simulation_consults"
    ADD CONSTRAINT "simulation_consults_simulation_id_fkey" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."simulation_consults"
    ADD CONSTRAINT "simulation_consults_status_id_fkey" FOREIGN KEY ("status_id") REFERENCES "public"."status_types"("id");



ALTER TABLE ONLY "public"."simulation_offers"
    ADD CONSTRAINT "simulation_offers_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."category_types"("id");



ALTER TABLE ONLY "public"."simulation_offers"
    ADD CONSTRAINT "simulation_offers_simulation_id_fkey" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."simulation_updates"
    ADD CONSTRAINT "simulation_updates_result_partner_id_fkey" FOREIGN KEY ("result_partner_id") REFERENCES "public"."result_partner_types"("id");



ALTER TABLE ONLY "public"."simulation_updates"
    ADD CONSTRAINT "simulation_updates_simulation_id_fkey" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."simulation_updates"
    ADD CONSTRAINT "simulation_updates_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "public"."stage_types"("id");



ALTER TABLE ONLY "public"."simulation_updates"
    ADD CONSTRAINT "simulation_updates_status_id_fkey" FOREIGN KEY ("status_id") REFERENCES "public"."status_types"("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_financial_institution_id_fkey" FOREIGN KEY ("financial_institution_id") REFERENCES "public"."financial_institutions"("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."product_types"("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_result_partner_id_fkey" FOREIGN KEY ("result_partner_id") REFERENCES "public"."result_partner_types"("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "public"."stage_types"("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_status_id_fkey" FOREIGN KEY ("status_id") REFERENCES "public"."status_types"("id");



ALTER TABLE ONLY "public"."simulations"
    ADD CONSTRAINT "simulations_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."status_types"
    ADD CONSTRAINT "status_types_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "public"."stage_types"("id");



ALTER TABLE ONLY "public"."visit_consents"
    ADD CONSTRAINT "visit_consents_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."visit_consents"
    ADD CONSTRAINT "visit_consents_visit_update_id_fkey" FOREIGN KEY ("visit_update_id") REFERENCES "public"."visit_updates"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."visit_entities"
    ADD CONSTRAINT "visit_entities_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."visit_offers"
    ADD CONSTRAINT "visit_offers_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."category_types"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."visit_offers"
    ADD CONSTRAINT "visit_offers_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."visit_orchestrator_configs"
    ADD CONSTRAINT "visit_orch_configs_config_id_fkey" FOREIGN KEY ("orchestrator_config_id") REFERENCES "public"."orchestrator_configs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."visit_orchestrator_configs"
    ADD CONSTRAINT "visit_orch_configs_visit_update_id_fkey" FOREIGN KEY ("visit_update_id") REFERENCES "public"."visit_updates"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."visit_updates"
    ADD CONSTRAINT "visit_updates_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."visit_updates"
    ADD CONSTRAINT "visit_updates_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."product_types"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."visit_updates"
    ADD CONSTRAINT "visit_updates_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE CASCADE;



CREATE POLICY "Leitura_Staff" ON "public"."category_types" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."financial_institution_partners" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."financial_institutions" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."notification_alert_recipients" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."notifications" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."orchestrator_configs" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."partners" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."product_types" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."result_partner_types" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."simulation_collateral_home" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."simulation_collateral_vehicle" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."simulation_consents" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."simulation_consults" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."simulation_offers" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."simulation_updates" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."simulations" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."stage_types" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."status_types" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."visit_consents" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."visit_entities" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."visit_offers" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."visit_orchestrator_configs" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."visit_updates" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff" ON "public"."visits" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Leitura_Staff_Outbox" ON "public"."notification_outbox" FOR SELECT TO "authenticated" USING ("public"."check_user_role"(ARRAY['admin'::"text", 'manager'::"text", 'viewer'::"text"]));



CREATE POLICY "Sem_Acesso_Direto" ON "public"."allowed_email_domains" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."backoffice_access_requests" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."backoffice_user_details" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."backoffice_users" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."edge_rate_limit_blocks" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."edge_rate_limits" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."login_history" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."login_history_details" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."profession_types" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_blocked_sellers" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_managers" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_municipalities" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_offer_updates" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_offers" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_recipients" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_runs" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_searches" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."screening_users" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "Sem_Acesso_Direto" ON "public"."simulation_events" AS RESTRICTIVE TO "authenticated", "anon" USING (false) WITH CHECK (false);



ALTER TABLE "public"."allowed_email_domains" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backoffice_access_requests" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backoffice_user_details" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."backoffice_users" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."category_types" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."edge_rate_limit_blocks" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."edge_rate_limits" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."financial_institution_partners" ENABLE ROW LEVEL SECURITY;



ALTER TABLE "public"."financial_institutions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."login_history" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."login_history_details" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."notification_alert_recipients" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."notification_outbox" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."notifications" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."orchestrator_configs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."partners" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."product_types" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profession_types" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."result_partner_types" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_blocked_sellers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_managers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_municipalities" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_offer_updates" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_offers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_recipients" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_runs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_searches" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."screening_users" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulation_collateral_home" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulation_collateral_vehicle" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulation_consents" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulation_consults" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulation_events" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulation_offers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulation_updates" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."simulations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."stage_types" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."status_types" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."visit_consents" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."visit_entities" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."visit_offers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."visit_orchestrator_configs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."visit_updates" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."visits" ENABLE ROW LEVEL SECURITY;




ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";








REVOKE USAGE ON SCHEMA "public" FROM PUBLIC;
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";
GRANT USAGE ON SCHEMA "public" TO "db_edge_worker";











































































































































































REVOKE ALL ON FUNCTION "public"."apply_financial_institution_partner"(p_id uuid, p_old_id integer) FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."apply_result_partner_type"(p_id character varying, p_old_status_id integer) FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."audit_login_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."audit_login_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."can_write_bank_logo"(p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."can_write_bank_logo"(p_name text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."check_rate_limit"("p_bucket_key" "text", "p_max_requests" integer, "p_window_seconds" integer) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."check_rate_limit"("p_bucket_key" "text", "p_max_requests" integer, "p_window_seconds" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_screening_runner"() FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."check_screening_runner"() TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."check_user_role"("required_roles" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_user_role"("required_roles" "text"[]) TO "authenticated";



REVOKE ALL ON FUNCTION public.claim_pending_simulation_events(uuid, text) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION public.claim_pending_simulation_events(uuid, text) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."claim_rate_limit_alert"(p_bucket_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_rate_limit_alert"(p_bucket_key text) TO "service_role";
GRANT ALL ON FUNCTION "public"."claim_rate_limit_alert"(p_bucket_key text) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."close_screening_expired_offers"("p_run_id" "uuid", "p_search_id" "uuid") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."close_screening_expired_offers"("p_run_id" "uuid", "p_search_id" "uuid") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."count_rate_limit_blocks"("p_bucket_key" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."count_rate_limit_blocks"("p_bucket_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_backoffice_alert"("p_name" "text", "p_email" "text", "p_categories" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_alert"("p_name" "text", "p_email" "text", "p_categories" "text"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_backoffice_domain"("p_domain" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_domain"("p_domain" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_backoffice_financial_institution_partner"(p_partner_id bigint, p_description text, p_partner_name text, p_financial_institution_id integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_financial_institution_partner"(p_partner_id bigint, p_description text, p_partner_name text, p_financial_institution_id integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_backoffice_product_type"(p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_product_type"(p_name text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_backoffice_profession_type"(p_name text, p_synonyms text[], p_is_featured boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_profession_type"(p_name text, p_synonyms text[], p_is_featured boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."create_backoffice_result_partner_type"(p_partner_id integer, p_description text, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_backoffice_result_partner_type"(p_partner_id integer, p_description text, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."current_backoffice_actor"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."current_backoffice_actor"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."current_screening_actor"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."current_screening_actor"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."delete_backoffice_alert"("p_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."delete_backoffice_alert"("p_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION public.delete_simulation_events() FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."disable_screening_missing_keyword"("p_run_id" "uuid", "p_search_id" "uuid", "p_offer_ids" bigint[]) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."disable_screening_missing_keyword"("p_run_id" "uuid", "p_search_id" "uuid", "p_offer_ids" bigint[]) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."document_fingerprint"("p" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."document_sha256"("p" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."finish_screening_run"("p_run_id" "uuid", "p_status" "text", "p_counts" "jsonb", "p_error_message" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."finish_screening_run"("p_run_id" "uuid", "p_status" "text", "p_counts" "jsonb", "p_error_message" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION public.finish_simulation_event(uuid, text, text, text, uuid, uuid) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION public.finish_simulation_event(uuid, text, text, text, uuid, uuid) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."is_backoffice_admin"("p_email" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."is_backoffice_admin"("p_email" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_backoffice_access_state"("p_email" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_backoffice_access_state"("p_email" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."create_backoffice_access_request"("p_email" "text", "p_name" "text", "p_products" "jsonb", "p_reason" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."create_backoffice_access_request"("p_email" "text", "p_name" "text", "p_products" "jsonb", "p_reason" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_backoffice_access_requests"("p_actor" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_backoffice_access_requests"("p_actor" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."reject_backoffice_access_request"("p_actor" "text", "p_id" "uuid", "p_reason" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."reject_backoffice_access_request"("p_actor" "text", "p_id" "uuid", "p_reason" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_backoffice_user"("p_actor" "text", "p_payload" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."save_backoffice_user"("p_actor" "text", "p_payload" "jsonb") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_backoffice_access_summary"("p_detail_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_access_summary"("p_detail_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_alerts"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_alerts"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_audit"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_audit"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_status" "text", "p_event" "text", "p_search" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_category_types"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_category_types"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_consult_details"("p_visit_update_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_consult_details"("p_visit_update_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_consults"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_consults"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_domains"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_domains"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_filter_options"() FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_backoffice_filter_options"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_financial_institutions"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_financial_institutions"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_ip_transactions"("p_ip_address" "text", "p_limit" integer, "p_offset" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_ip_transactions"("p_ip_address" "text", "p_limit" integer, "p_offset" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_orchestrator_data"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_orchestrator_data"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_product_types"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_product_types"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_profession_types"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_profession_types"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_rate_limit_blocks"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_rate_limit_blocks"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_report_failures"(p_month date, p_period text, p_status text, p_product_id integer, p_step text, p_origin text, p_limit integer, p_offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_report_failures"(p_month date, p_period text, p_status text, p_product_id integer, p_step text, p_origin text, p_limit integer, p_offset integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_report_funnel"(p_month date, p_period text, p_origin text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_report_funnel"(p_month date, p_period text, p_origin text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_report_notifications"(p_month date, p_period text, p_alert_from date, p_alert_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_report_notifications"(p_month date, p_period text, p_alert_from date, p_alert_to date) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_report_publications"(p_month date, p_view text, p_category text, p_period text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_report_publications"(p_month date, p_view text, p_category text, p_period text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_result_partner_types"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_result_partner_types"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_result_statuses"("p_partner_id" bigint) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_backoffice_result_statuses"("p_partner_id" bigint) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_route_config"("p_event_id" "text", "p_seller_id" "text", "p_product_id" "text", "p_category_id" "text", "p_entity_type" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_route_config"("p_event_id" "text", "p_seller_id" "text", "p_product_id" "text", "p_category_id" "text", "p_entity_type" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_route_simulations_impact"("p_payload" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_backoffice_route_simulations_impact"("p_payload" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_rpc_catalog"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_rpc_catalog"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_session"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_session"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_simulation_details"("p_simulation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_simulation_details"("p_simulation_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_simulations"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text", "p_partner_ids" integer[], "p_product_ids" integer[], "p_status" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_simulations"("p_limit" integer, "p_offset" integer, "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_search" "text", "p_partner_ids" integer[], "p_product_ids" integer[], "p_status" "text"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_user_history"("p_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_user_history"("p_user_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_users_data"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_users_data"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date", "p_origin" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_backoffice_report_geolocation"("p_reference_month" "date", "p_origin" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_customer_simulations"("p_entity_id" "text", "p_products" integer[], "p_tab" "text", "p_page" integer, "p_page_size" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_customer_simulations"("p_entity_id" "text", "p_products" integer[], "p_tab" "text", "p_page" integer, "p_page_size" integer) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_dashboard_contact_count"("p_start" timestamp with time zone, "p_end" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_dashboard_contact_count"("p_start" timestamp with time zone, "p_end" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_dashboard_simulations_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_dashboard_simulations_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone, "p_partner_ids" integer[], "p_product_ids" integer[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_dashboard_visits_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_dashboard_visits_raw"("p_start" timestamp with time zone, "p_end" timestamp with time zone) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_profession_types"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_profession_types"() TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_config"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_config"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_screening_daily_digest"(p_run_id uuid) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_daily_digest"(p_run_id uuid) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_digest_sections"("p_run_id" "uuid", "p_since" timestamp with time zone, "p_search_ids" "uuid"[]) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_digest_sections"("p_run_id" "uuid", "p_since" timestamp with time zone, "p_search_ids" "uuid"[]) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_enabled_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_skip_ids" bigint[]) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_enabled_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_skip_ids" bigint[]) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_exclusion_reasons"("p_search_id" "uuid", "p_manager_id" bigint, "p_seller_id" "text", "p_manufacture_year" integer, "p_model_year" integer, "p_subcategory_id" integer, "p_text" "text", "p_offer_value" numeric, "p_fipe_value" numeric, "p_channel" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."get_screening_financing_target"("p_screening_offer_id" "uuid") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_financing_target"("p_screening_offer_id" "uuid") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_fipe_targets"("p_ids" "uuid"[], "p_limit" integer) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_fipe_targets"("p_ids" "uuid"[], "p_limit" integer) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_lost_opportunities"("p_search_id" "uuid", "p_days" integer, "p_expired" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_lost_opportunities"("p_search_id" "uuid", "p_days" integer, "p_expired" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_screening_missing_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_limit" integer) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_missing_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_limit" integer) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_offer_detail"("p_screening_offer_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_offer_detail"("p_screening_offer_id" "uuid") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_screening_offers"("p_search_id" "uuid", "p_status" "text", "p_expired" boolean, "p_page" integer, "p_page_size" integer, "p_order" "text", "p_terms" "text"[], "p_event_id" bigint, "p_manager_id" bigint, "p_seller_id" "text", "p_channel" "text", "p_origin" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_offers"("p_search_id" "uuid", "p_status" "text", "p_expired" boolean, "p_page" integer, "p_page_size" integer, "p_order" "text", "p_terms" "text"[], "p_event_id" bigint, "p_manager_id" bigint, "p_seller_id" "text", "p_channel" "text", "p_origin" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_screening_recipients"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_recipients"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_screening_run_config"("p_run_id" "uuid") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_run_config"("p_run_id" "uuid") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_runs"("p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_runs"("p_limit" integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_screening_session"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_session"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."get_screening_user_role"("p_email" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_screening_user_role"("p_email" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_screening_users"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_screening_users"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."handle_updated_at"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."has_active_backoffice_user"("p_email" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."has_backoffice_access"("p_login" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."has_backoffice_access"("p_login" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."has_screening_access"("p_login" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."has_screening_access"("p_login" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."import_backoffice_profession_types"(p_version date, p_items jsonb, p_save boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."import_backoffice_profession_types"(p_version date, p_items jsonb, p_save boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."inactivate_user_alerts"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."is_current_user_backoffice"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_current_user_backoffice"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."is_current_user_backoffice_admin"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_current_user_backoffice_admin"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."locate_screening_city"("p_city" "text", "p_state" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."log_access_event"(p_event text, p_success boolean, p_origin_page text, p_origin_function text, p_failure_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."log_access_event"(p_event text, p_success boolean, p_origin_page text, p_origin_function text, p_failure_reason text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."log_backoffice_user_change"() FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."log_pii_view"("p_record_type" "text", "p_record_id" "uuid") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."mark_screening_digest_sent"(p_targets jsonb, p_sent_at timestamp with time zone) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."mark_screening_digest_sent"(p_targets jsonb, p_sent_at timestamp with time zone) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."mask_document"("p" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."mask_email"("p" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."mask_phone"("p" "text") FROM PUBLIC;



REVOKE ALL ON FUNCTION "public"."normalize_partner_description"(p_text text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."normalize_partner_description"(p_text text) TO "service_role";
GRANT ALL ON FUNCTION "public"."normalize_partner_description"(p_text text) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."normalize_screening_name"("p_name" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."normalize_screening_text"("p_text" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."recalculate_screening_search"("p_search_id" "uuid", "p_actor" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."archive_sent_notification"("p_id" "uuid") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."archive_sent_notification"("p_id" "uuid") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_active_alert_recipients"() FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_active_alert_recipients"() TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_active_route_partners"() FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_active_route_partners"() TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_home_routes"() FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_home_routes"() TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_journey_routes"("p_event_id" bigint, "p_seller_id" bigint, "p_product_id" bigint, "p_subcategory_id" bigint, "p_category_id" bigint, "p_entity_type" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_journey_routes"("p_event_id" bigint, "p_seller_id" bigint, "p_product_id" bigint, "p_subcategory_id" bigint, "p_category_id" bigint, "p_entity_type" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_offer_search_routes"("p_product_id" bigint) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_offer_search_routes"("p_product_id" bigint) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_partner_product_names"() FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_partner_product_names"() TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."get_pending_login_locations"("p_limit" integer) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."get_pending_login_locations"("p_limit" integer) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_login_location"("p_id" "uuid", "p_country" "text", "p_state" "text", "p_city" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."save_login_location"("p_id" "uuid", "p_country" "text", "p_state" "text", "p_city" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."register_access_log"("_email" "text", "_event" "text", "_success" boolean, "_failure_reason" "text", "_origin_details" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."route_simulations_to_update"("p_payload" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."save_backoffice_orchestrator_config"("p_payload" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_backoffice_orchestrator_config"("p_payload" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_offer_statuses"("p_items" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_offer_statuses"("p_items" "jsonb") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_screening_blocked_seller"("p_search_id" "uuid", "p_seller_id" "text", "p_seller_name" "text", "p_reason" "text", "p_is_active" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_screening_blocked_seller"("p_search_id" "uuid", "p_seller_id" "text", "p_seller_name" "text", "p_reason" "text", "p_is_active" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_screening_event_review"("p_event_id" bigint, "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_screening_event_review"("p_event_id" bigint, "p_reason" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_screening_financing"("p_screening_offer_id" "uuid", "p_actor" "text", "p_payload" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."save_screening_financing"("p_screening_offer_id" "uuid", "p_actor" "text", "p_payload" "jsonb") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_screening_manager"("p_search_id" "uuid", "p_manager_id" bigint, "p_manager_name" "text", "p_is_active" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_screening_manager"("p_search_id" "uuid", "p_manager_id" bigint, "p_manager_name" "text", "p_is_active" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_screening_offer"(p_run_id uuid, p_search_id uuid, p_offer jsonb) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."save_screening_offer"(p_run_id uuid, p_search_id uuid, p_offer jsonb) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_screening_offer_fipe"("p_screening_offer_id" "uuid", "p_result" "jsonb", "p_actor" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."save_screening_offer_fipe"("p_screening_offer_id" "uuid", "p_result" "jsonb", "p_actor" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_screening_offer_review"("p_screening_offer_id" "uuid", "p_action" "text", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_screening_offer_review"("p_screening_offer_id" "uuid", "p_action" "text", "p_reason" "text") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_screening_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_offers" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."save_screening_offers"("p_run_id" "uuid", "p_search_id" "uuid", "p_offers" "jsonb") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_screening_progress"("p_run_id" "uuid", "p_progress" "jsonb", "p_counts" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."save_screening_progress"("p_run_id" "uuid", "p_progress" "jsonb", "p_counts" "jsonb") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."save_screening_recipient"("p_payload" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_screening_recipient"("p_payload" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_screening_search"("p_payload" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_screening_search"("p_payload" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."save_screening_user"(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_screening_user"(p_payload jsonb) TO "authenticated";



REVOKE ALL ON FUNCTION public.save_simulation_events(jsonb) FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION public.save_simulation_events(jsonb) TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."screening_default_email_alerts"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."screening_default_email_alerts"() TO "authenticated";



REVOKE ALL ON TABLE "public"."screening_offers" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."screening_digest_card"("o" "public"."screening_offers") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_laudo"("p_text" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_matched_terms"("p_alerts" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_mileage_from_text"("p_text" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_parse_search_ids"("p" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_parse_send_days"("p" "jsonb") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_search_options"() FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_term_matches"("p_terms" "text"[], "p_text" "text", "p_type" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."screening_valid_email_alerts"("p" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."screening_valid_email_alerts"("p" "jsonb") TO "authenticated";



REVOKE ALL ON FUNCTION "public"."screening_years_from_title"("p_title" "text") FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON FUNCTION "public"."simulation_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."simulation_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."start_screening_run"("p_trigger_type" "text", "p_triggered_by" "text", "p_search_ids" "uuid"[], "p_mode" "text") FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT ALL ON FUNCTION "public"."start_screening_run"("p_trigger_type" "text", "p_triggered_by" "text", "p_search_ids" "uuid"[], "p_mode" "text") TO "db_edge_worker";



REVOKE ALL ON FUNCTION "public"."toggle_backoffice_alert"("p_id" "uuid", "p_active" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."toggle_backoffice_alert"("p_id" "uuid", "p_active" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."toggle_backoffice_domain"("p_id" "uuid", "p_active" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."toggle_backoffice_domain"("p_id" "uuid", "p_active" boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."toggle_backoffice_financial_institution"(p_id integer, p_active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."toggle_backoffice_financial_institution"(p_id integer, p_active boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."toggle_backoffice_financial_institution_partner"(p_id uuid, p_active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."toggle_backoffice_financial_institution_partner"(p_id uuid, p_active boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."toggle_backoffice_profession_type"(p_id integer, p_active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."toggle_backoffice_profession_type"(p_id integer, p_active boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."toggle_backoffice_result_partner_type"(p_id character varying, p_active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."toggle_backoffice_result_partner_type"(p_id character varying, p_active boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."update_backoffice_alert"("p_id" "uuid", "p_name" "text", "p_email" "text", "p_categories" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_backoffice_alert"("p_id" "uuid", "p_name" "text", "p_email" "text", "p_categories" "text"[]) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."update_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_backoffice_category_type"(p_id integer, p_name text, p_product_id integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."update_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_backoffice_financial_institution"(p_id integer, p_name text, p_logo_url text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."update_backoffice_financial_institution_partner"(p_id uuid, p_partner_name text, p_financial_institution_id integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_backoffice_financial_institution_partner"(p_id uuid, p_partner_name text, p_financial_institution_id integer) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."update_backoffice_product_type"(p_id integer, p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_backoffice_product_type"(p_id integer, p_name text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."update_backoffice_profession_type"(p_id integer, p_name text, p_synonyms text[], p_is_featured boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_backoffice_profession_type"(p_id integer, p_name text, p_synonyms text[], p_is_featured boolean) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."update_backoffice_result_partner_type"(p_id character varying, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."update_backoffice_result_partner_type"(p_id character varying, p_status_id integer, p_alert_enabled boolean, p_alert_group text, p_alert_action text) TO "authenticated";



REVOKE ALL ON FUNCTION "public"."visit_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."visit_stats"("p_from" timestamp with time zone, "p_to" timestamp with time zone, "p_partner_ids" bigint[], "p_product_ids" integer[], "p_search" "text", "p_status" "text"[]) TO "authenticated";
























REVOKE ALL ON TABLE "public"."allowed_email_domains" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."backoffice_access_requests" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."backoffice_user_details" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."backoffice_users" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."category_types" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT ON TABLE "public"."category_types" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."edge_rate_limit_blocks" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."edge_rate_limits" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."financial_institution_partners" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT ON TABLE "public"."financial_institution_partners" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."financial_institutions" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT ON TABLE "public"."financial_institutions" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."login_history" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."login_history_details" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."notification_alert_recipients" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."notification_outbox" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."notification_outbox" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."notifications" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."orchestrator_configs" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."partners" FROM PUBLIC, "anon", "authenticated", "service_role";



GRANT USAGE ON SEQUENCE "public"."partners_id_seq" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."product_types" FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON SEQUENCE "public"."product_types_id_seq" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT USAGE ON SEQUENCE "public"."product_types_id_seq" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."result_partner_types" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."result_partner_types" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_blocked_sellers" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_managers" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_municipalities" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_offer_updates" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_recipients" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_runs" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_searches" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."screening_users" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulation_collateral_home" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."simulation_collateral_home" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulation_collateral_vehicle" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."simulation_collateral_vehicle" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulation_consents" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."simulation_consents" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulation_consults" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."simulation_consults" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulation_events" FROM PUBLIC, "anon", "authenticated", "service_role", "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulation_offers" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."simulation_offers" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulation_updates" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."simulation_updates" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."simulations" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."simulations" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."stage_types" FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON TABLE "public"."status_types" FROM PUBLIC, "anon", "authenticated", "service_role";



REVOKE ALL ON TABLE "public"."visit_consents" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."visit_consents" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."visit_entities" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."visit_entities" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."visit_offers" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."visit_offers" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."visit_orchestrator_configs" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."visit_orchestrator_configs" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."visit_updates" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."visit_updates" TO "db_edge_worker";



REVOKE ALL ON TABLE "public"."visits" FROM PUBLIC, "anon", "authenticated", "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."visits" TO "db_edge_worker";



-- Storage, bucket "logos" (criado pelo seed.sql): quem grava as logos dos bancos na tela Bancos. Só admin do
-- backoffice e só os arquivos que can_write_bank_logo aceita. A leitura é pública (bucket público).
CREATE POLICY "Logos_Banco_Leitura_Admin" ON "storage"."objects" FOR SELECT TO "authenticated" USING ((("bucket_id" = 'logos'::"text") AND "public"."can_write_bank_logo"("name")));


CREATE POLICY "Logos_Banco_Inserir_Admin" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK ((("bucket_id" = 'logos'::"text") AND "public"."can_write_bank_logo"("name")));


CREATE POLICY "Logos_Banco_Alterar_Admin" ON "storage"."objects" FOR UPDATE TO "authenticated" USING ((("bucket_id" = 'logos'::"text") AND "public"."can_write_bank_logo"("name"))) WITH CHECK ((("bucket_id" = 'logos'::"text") AND "public"."can_write_bank_logo"("name")));


-- =============================================================================
-- Cache de IPs (01/01/2027): parâmetros do app (app_settings) e cache da localização dos IPs (ip_geo_cache)
-- =============================================================================

-- ---------------------------------------------------------------------------------------------------------------------------
-- Parâmetros do app: uma linha por parâmetro. O valor de cada um é validado na função que salva.
-- ---------------------------------------------------------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  description text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text
);
comment on table public.app_settings is 'Parâmetros do app que não são de rota (os de rota ficam em orchestrator_configs). Uma linha por parâmetro; cada valor é validado na função que salva. Sem acesso direto: só por função.';
comment on column public.app_settings.key is 'Nome do parâmetro, com o assunto na frente (ex.: ip_geo_cache.validity_hours).';
comment on column public.app_settings.value is 'Valor do parâmetro.';
comment on column public.app_settings.description is 'Para que serve o parâmetro.';
alter table public.app_settings enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'app_settings' and policyname = 'Sem_Acesso_Direto') then
    create policy "Sem_Acesso_Direto" on public.app_settings as restrictive to authenticated, anon using (false) with check (false);
  end if;
end $$;
revoke all on table public.app_settings from public, anon, authenticated, service_role;
create or replace trigger trg_updated_at_app_settings before update on public.app_settings
  for each row execute function public.handle_updated_at();

-- O valor padrão (ip_geo_cache.validity_hours = 24) está em supabase/seed.sql; sem a linha, as funções usam 24.

-- ---------------------------------------------------------------------------------------------------------------------------
-- Cache de IPs: a localização de cada IP consultado no ipgeolocation.io, reaproveitada enquanto estiver na validade.
-- unlogged: se o banco reiniciar por falha, a tabela volta vazia, e cada IP é consultado de novo no serviço.
-- ---------------------------------------------------------------------------------------------------------------------------
create unlogged table if not exists public.ip_geo_cache (
  ip inet primary key,
  country text not null,
  state text not null,
  city text not null,
  resolved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text default 'sistema',
  updated_by text default 'sistema'
);
comment on table public.ip_geo_cache is 'Cache de IPs: país, estado e cidade de cada IP consultado no ipgeolocation.io, reaproveitados enquanto estiverem na validade (app_settings ip_geo_cache.validity_hours). Sem acesso direto: só por função. O job ip_geo_cache_cleanup apaga os vencidos.';
comment on column public.ip_geo_cache.created_by is 'Quem gravou: sempre o sistema (a Edge Function, pela save_ip_geo_cache).';
comment on column public.ip_geo_cache.updated_by is 'Quem atualizou: sempre o sistema (a Edge Function, pela save_ip_geo_cache).';
comment on column public.ip_geo_cache.ip is 'IP consultado.';
comment on column public.ip_geo_cache.resolved_at is 'Quando o ipgeolocation.io respondeu. A validade conta a partir daqui.';
alter table public.ip_geo_cache enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ip_geo_cache' and policyname = 'Sem_Acesso_Direto') then
    create policy "Sem_Acesso_Direto" on public.ip_geo_cache as restrictive to authenticated, anon using (false) with check (false);
  end if;
end $$;
revoke all on table public.ip_geo_cache from public, anon, authenticated, service_role;
create or replace trigger trg_updated_at_ip_geo_cache before update on public.ip_geo_cache
  for each row execute function public.handle_updated_at();

-- ---------------------------------------------------------------------------------------------------------------------------
-- Funções do sistema: só o db_edge_worker (resolveGeoFallback, _shared/infrastructure.ts)
-- ---------------------------------------------------------------------------------------------------------------------------
create or replace function public.get_ip_geo_cache(p_ip text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ip inet;
  v_hours integer;
  v_geo jsonb;
begin
  -- Texto que não é IP: sem cache, quem chamou consulta o serviço
  begin
    v_ip := btrim(p_ip)::inet;
  exception when others then
    return null;
  end;

  select coalesce(max((s.value #>> '{}')::integer), 24) into v_hours
    from public.app_settings s
   where s.key = 'ip_geo_cache.validity_hours';

  select jsonb_build_object('country', c.country, 'state', c.state, 'city', c.city) into v_geo
    from public.ip_geo_cache c
   where c.ip = v_ip
     and c.resolved_at > now() - make_interval(hours => v_hours);
  return v_geo;
end;
$function$;
revoke execute on function public.get_ip_geo_cache(text) from public, anon, authenticated, service_role;
grant execute on function public.get_ip_geo_cache(text) to db_edge_worker;
comment on function public.get_ip_geo_cache(text) is 'Sistema: país, estado e cidade de um IP no cache de IPs (ip_geo_cache), só se a consulta estiver na validade (app_settings ip_geo_cache.validity_hours). Sem cache ou vencido: null. Só db_edge_worker.';

create or replace function public.save_ip_geo_cache(p_ip text, p_country text, p_state text, p_city text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ip inet;
begin
  begin
    v_ip := btrim(p_ip)::inet;
  exception when others then
    return;
  end;
  -- Só resposta boa do serviço: país com duas letras
  if coalesce(p_country, '') !~ '^[A-Z]{2}$' then
    return;
  end if;

  insert into public.ip_geo_cache (ip, country, state, city, resolved_at)
  values (v_ip, p_country, left(coalesce(nullif(btrim(p_state), ''), 'N/A'), 120), left(coalesce(nullif(btrim(p_city), ''), 'N/A'), 120), now())
  on conflict (ip) do update set
    country = excluded.country,
    state = excluded.state,
    city = excluded.city,
    resolved_at = excluded.resolved_at;
end;
$function$;
revoke execute on function public.save_ip_geo_cache(text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.save_ip_geo_cache(text, text, text, text) to db_edge_worker;
comment on function public.save_ip_geo_cache(text, text, text, text) is 'Sistema: grava no cache de IPs (ip_geo_cache) a localização que o ipgeolocation.io devolveu, ou atualiza a do mesmo IP. Só com país de duas letras; IP inválido é ignorado. Só db_edge_worker.';

-- ---------------------------------------------------------------------------------------------------------------------------
-- Funções da tela Cache de IPs (/backoffice/ip-cache): só admin
-- ---------------------------------------------------------------------------------------------------------------------------
create or replace function public.get_backoffice_ip_geo_cache()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
  v_hours integer;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return null;
  end if;

  select coalesce(max((s.value #>> '{}')::integer), 24) into v_hours
    from public.app_settings s
   where s.key = 'ip_geo_cache.validity_hours';

  return jsonb_build_object(
    'validity_hours', v_hours,
    'validity_updated_at', (select s.updated_at from public.app_settings s where s.key = 'ip_geo_cache.validity_hours'),
    'validity_updated_by', (select s.updated_by from public.app_settings s where s.key = 'ip_geo_cache.validity_hours'),
    'last_cleared', (select s.value from public.app_settings s where s.key = 'ip_geo_cache.last_cleared'),
    -- Última execução da tarefa ip_geo_cache_cleanup (pg_cron): quando, se deu certo e quantos IPs vencidos apagou
    'last_cleanup_job', (
      select jsonb_build_object(
               'at', d.start_time,
               'status', d.status,
               'deleted', case when d.return_message ~ '^DELETE [0-9]+$'
                               then substring(d.return_message from '[0-9]+')::integer end)
        from cron.job_run_details d
        join cron.job j on j.jobid = d.jobid
       where j.jobname = 'ip_geo_cache_cleanup'
       order by d.start_time desc
       limit 1),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ip', host(c.ip), 'country', c.country, 'state', c.state, 'city', c.city,
               'resolved_at', c.resolved_at, 'expires_at', c.resolved_at + make_interval(hours => v_hours))
             order by c.resolved_at desc)
        from public.ip_geo_cache c
       where c.resolved_at > now() - make_interval(hours => v_hours)), '[]'::jsonb)
  );
end;
$function$;
revoke execute on function public.get_backoffice_ip_geo_cache() from public, anon, authenticated, service_role;
grant execute on function public.get_backoffice_ip_geo_cache() to authenticated;
comment on function public.get_backoffice_ip_geo_cache() is 'Backoffice: Cache de IPs — IPs guardados e ainda na validade, do mais novo para o mais antigo, com a validade em horas, a última limpeza pela tela e a última execução da tarefa de limpeza. Só admin.';

create or replace function public.delete_backoffice_ip_geo_cache()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
  v_deleted integer;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('error', 'forbidden');
  end if;

  -- "where true": o Supabase recusa delete sem where nas sessões da Data API
  delete from public.ip_geo_cache where true;
  get diagnostics v_deleted = row_count;

  -- Quem limpou e quando, para a tela mostrar
  insert into public.app_settings (key, value, description, created_by, updated_by)
  values ('ip_geo_cache.last_cleared', jsonb_build_object('at', now(), 'by', lower(auth.email()), 'deleted', v_deleted),
          'Cache de IPs: última limpeza feita pela tela (quando, quem e quantos IPs). Só registro: não é lido pelo cache.',
          lower(auth.email()), lower(auth.email()))
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
  return jsonb_build_object('deleted', v_deleted);
end;
$function$;
revoke execute on function public.delete_backoffice_ip_geo_cache() from public, anon, authenticated, service_role;
grant execute on function public.delete_backoffice_ip_geo_cache() to authenticated;
comment on function public.delete_backoffice_ip_geo_cache() is 'Backoffice: Cache de IPs — apaga todo o cache de IPs (ip_geo_cache) e registra quem limpou, quando e quantos. Os IPs voltam a ser consultados no ipgeolocation.io na próxima vez. Só admin.';


-- =============================================================================
-- Tela Parâmetros (01/01/2027): os parâmetros do app (app_settings) num lugar só, com as chaves aceitas em app_setting_rules
-- =============================================================================
create or replace function public.app_setting_rules()
 returns table(key text, subject text, label text, value_type text, min_value numeric, max_value numeric, default_value jsonb)
 language sql
 immutable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  values
    ('ip_geo_cache.validity_hours', 'Cache de IPs', 'Validade do cache (horas)', 'integer', 1::numeric, 72::numeric, '24'::jsonb),
    -- Lista de nomes: mínimo e máximo são a quantidade de UTMs; cada nome tem até 60 caracteres (save_backoffice_app_setting)
    ('utm.source_names', 'Origem do acesso', 'Nome de cada UTM (utm_source) nos gráficos', 'map', 0::numeric, 100::numeric,
     '{"produtos_direct": "Home na Wallet", "sbxpay_direct": "SBX Pay na Wallet", "direct": "Direto (sem UTM)", "sbx-auth-login": "Login (sem origem)", "produtos_logo": "Logo do cabeçalho", "superbid": "Superbid", "wallet": "E-mail da Wallet", "simulations": "Minhas simulações", "offer_list": "Lista de ofertas", "sandbox": "Sandbox (teste)", "sandbox_error_simulation": "Sandbox (teste de erro)"}'::jsonb),
    ('rate_limit.address-query', 'Rate limit', 'address-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb),
    ('rate_limit.financial-gateway', 'Rate limit', 'financial-gateway (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.financial-gateway-gate', 'Rate limit', 'financial-gateway-gate (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.financial-gateway-webhook', 'Rate limit', 'financial-gateway-webhook (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '60'::jsonb),
    ('rate_limit.fipe-lookup', 'Rate limit', 'fipe-lookup (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb),
    ('rate_limit.log-access', 'Rate limit', 'log-access (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.manage-backoffice-users', 'Rate limit', 'manage-backoffice-users (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.notification-dispatcher', 'Rate limit', 'notification-dispatcher (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.notification-gateway', 'Rate limit', 'notification-gateway (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '60'::jsonb),
    ('rate_limit.notification-system-message', 'Rate limit', 'notification-system-message (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.orchestrator', 'Rate limit', 'orchestrator (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.orchestrator-configs', 'Rate limit', 'orchestrator-configs (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.profession-query', 'Rate limit', 'profession-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.public-gateway', 'Rate limit', 'public-gateway (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb),
    ('rate_limit.sbx-auth', 'Rate limit', 'sbx-auth (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.sbx-auth-exchange', 'Rate limit', 'sbx-auth-exchange (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.sbx-event', 'Rate limit', 'sbx-event (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.sbx-offer', 'Rate limit', 'sbx-offer (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.sbx-offer-query', 'Rate limit', 'sbx-offer-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.sbx-simulation-query', 'Rate limit', 'sbx-simulation-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '60'::jsonb),
    ('rate_limit.screening-daily', 'Rate limit', 'screening-daily (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
    ('rate_limit.screening-financing', 'Rate limit', 'screening-financing (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '20'::jsonb),
    ('rate_limit.screening-run', 'Rate limit', 'screening-run (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '5'::jsonb),
    ('rate_limit.wallet-session', 'Rate limit', 'wallet-session (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb)
$function$;
revoke execute on function public.app_setting_rules() from public, anon, authenticated, service_role;
comment on function public.app_setting_rules() is 'Sistema: chaves aceitas na tela Parâmetros (app_settings), com assunto, nome, tipo (integer ou map), mínimo, máximo e valor padrão. O padrão do rate limit é o mesmo do registry.ts das Edge Functions. Só as funções do banco leem.';
create or replace function public.rate_limit_max(p_function text, p_default integer)
 returns integer
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  -- O da tela Parâmetros, se for número inteiro dentro dos limites da regra; senão, o do código (p_default)
  select coalesce((
    select (s.value #>> '{}')::integer
      from public.app_settings s
      join public.app_setting_rules() r on r.key = s.key
     where s.key = 'rate_limit.' || p_function
       and jsonb_typeof(s.value) = 'number'
       and (s.value #>> '{}')::numeric between r.min_value and r.max_value
       and (s.value #>> '{}')::numeric = trunc((s.value #>> '{}')::numeric)), p_default)
$function$;
revoke execute on function public.rate_limit_max(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.rate_limit_max(text, integer) to service_role;
comment on function public.rate_limit_max(text, integer) is 'Sistema: chamadas por minuto por IP que valem para uma Edge Function: o valor da tela Parâmetros (app_settings rate_limit.<função>) ou, sem ele, o do código. Usada pela check_rate_limit e pelo alerta de limite. Só service_role.';

create or replace function public.get_backoffice_app_settings()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return null;
  end if;

  return jsonb_build_object('rows', coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', r.key, 'subject', r.subject, 'label', r.label, 'description', s.description,
             'type', r.value_type, 'min', r.min_value, 'max', r.max_value,
             'value', coalesce(s.value, r.default_value), 'default', r.default_value,
             'updated_at', s.updated_at, 'updated_by', s.updated_by)
           -- Nomes das UTMs: também as UTMs que já apareceram nas visitas, para dar nome às novas
           || case when r.key = 'utm.source_names' then jsonb_build_object('options', coalesce((
                select jsonb_agg(x.utm order by x.utm)
                  from (select distinct btrim(v.utm_source) as utm from public.visits v
                         where nullif(btrim(v.utm_source), '') is not null) x), '[]'::jsonb))
              else '{}'::jsonb end
           order by r.subject, r.label)
      from public.app_setting_rules() r
      left join public.app_settings s on s.key = r.key), '[]'::jsonb));
end;
$function$;
revoke execute on function public.get_backoffice_app_settings() from public, anon, authenticated, service_role;
grant execute on function public.get_backoffice_app_settings() to authenticated;
comment on function public.get_backoffice_app_settings() is 'Backoffice: Parâmetros — parâmetros do app (app_settings) aceitos na tela, por assunto, com valor, limites, padrão e quem mudou; nos nomes das UTMs, também as UTMs que já apareceram nas visitas. Só admin.';

create or replace function public.save_backoffice_app_setting(p_key text, p_value jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
  v_rule record;
  v_number numeric;
  v_map jsonb;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null or v_actor.role != 'admin' then
    return jsonb_build_object('error', 'forbidden');
  end if;

  -- Só chave conhecida, com o tipo e os limites dela
  select * into v_rule from public.app_setting_rules() r where r.key = p_key;
  if not found then
    return jsonb_build_object('error', 'unknown_setting');
  end if;
  if v_rule.value_type = 'integer' then
    if p_value is null or jsonb_typeof(p_value) != 'number' then
      return jsonb_build_object('error', 'invalid_value');
    end if;
    v_number := (p_value #>> '{}')::numeric;
    if v_number != trunc(v_number) or v_number < v_rule.min_value or v_number > v_rule.max_value then
      return jsonb_build_object('error', 'invalid_value');
    end if;
    p_value := to_jsonb(v_number::integer);
  elsif v_rule.value_type = 'map' then
    -- Lista de nomes: objeto com a UTM gravada e o nome, só texto; nome vazio sai da lista
    if p_value is null or jsonb_typeof(p_value) != 'object' then
      return jsonb_build_object('error', 'invalid_value');
    end if;
    if exists (select 1 from jsonb_each(p_value) e
                where jsonb_typeof(e.value) != 'string' or length(btrim(e.key)) = 0 or length(e.key) > 100
                   or length(btrim(e.value #>> '{}')) > 60) then
      return jsonb_build_object('error', 'invalid_value');
    end if;
    select coalesce(jsonb_object_agg(btrim(e.key), btrim(e.value #>> '{}')), '{}'::jsonb) into v_map
      from jsonb_each(p_value) e
     where length(btrim(e.value #>> '{}')) > 0;
    if (select count(*) from jsonb_object_keys(v_map)) > v_rule.max_value then
      return jsonb_build_object('error', 'invalid_value');
    end if;
    p_value := v_map;
  else
    return jsonb_build_object('error', 'invalid_value');
  end if;

  insert into public.app_settings (key, value, description, created_by, updated_by)
  values (p_key, p_value, v_rule.subject || ': ' || v_rule.label || '.', lower(auth.email()), lower(auth.email()))
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
  return jsonb_build_object('key', p_key, 'value', p_value);
end;
$function$;
revoke execute on function public.save_backoffice_app_setting(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_backoffice_app_setting(text, jsonb) to authenticated;
comment on function public.save_backoffice_app_setting(text, jsonb) is 'Backoffice: Parâmetros — salva um parâmetro do app (app_settings), com quem mudou. Só chave da app_setting_rules, no tipo e nos limites dela (número inteiro ou lista de nomes): chave desconhecida, unknown_setting; valor fora, invalid_value. Vale na hora. Só admin.';

create or replace function public.get_backoffice_utm_names()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    return null;
  end if;
  -- O da tela Parâmetros ou, sem ele, o padrão da app_setting_rules
  return (select coalesce(s.value, r.default_value)
            from public.app_setting_rules() r
            left join public.app_settings s on s.key = r.key
           where r.key = 'utm.source_names');
end;
$function$;
revoke execute on function public.get_backoffice_utm_names() from public, anon, authenticated, service_role;
grant execute on function public.get_backoffice_utm_names() to authenticated;
comment on function public.get_backoffice_utm_names() is 'Backoffice: Origem do acesso — nome de cada UTM (utm_source) nos gráficos do Funil e do Dashboard (tela Parâmetros ou o padrão). Qualquer perfil do backoffice.';


-- =============================================================================
-- Painel Passos (01/01/2027): passos das simulações, para o backoffice
-- =============================================================================
create or replace function public.get_backoffice_simulation_events(p_simulation_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor record;
  v_allowed_partners jsonb;
  v_allowed_products jsonb;
  v_sim record;
begin
  select * into v_actor from public.current_backoffice_actor();
  if v_actor.role is null then
    return jsonb_build_object('error', 'forbidden');
  end if;

  -- Mesmo escopo do detalhe da simulação (get_backoffice_simulation_details)
  v_allowed_partners := v_actor.allowed_partners;
  v_allowed_products := v_actor.allowed_products;
  if v_actor.role in ('admin', 'manager') then
    v_allowed_partners := '["*"]'::jsonb;
    v_allowed_products := '["*"]'::jsonb;
  end if;

  select s.id, s.visit_id, s.raw_payload->>'visit_update_id' as visit_update_id into v_sim
    from public.simulations s
   where s.id = p_simulation_id
     and (v_allowed_partners is null or v_allowed_partners ? '*' or v_allowed_partners ? s.partner_id::text)
     and (v_allowed_products is null or v_allowed_products ? '*' or v_allowed_products ? s.product_id::text);
  if v_sim.id is null then
    return jsonb_build_object('error', 'not_found');
  end if;

  -- Os passos da simulação e, da mesma visita e da mesma atualização, os que vieram antes de ela existir (ex.: falha do IBGE)
  return jsonb_build_object('rows', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'created_at', e.created_at, 'processed_at', e.processed_at,
             'origin', e.origin, 'event', e.event, 'step', e.step, 'status', e.status, 'reason', e.reason,
             'error_message', e.error_message, 'http_status', e.raw_payload->'http_status', 'product_id', e.product_id,
             'country', e.country, 'state', e.state, 'city', e.city, 'device_type', e.device_type, 'operating_system', e.operating_system,
             'raw_payload', case when v_actor.role = 'admin' then e.raw_payload end)
           order by e.created_at, e.id)
      from public.simulation_events e
     where e.simulation_id = v_sim.id
        or (e.simulation_id is null and e.visit_id = v_sim.visit_id and e.visit_update_id::text = v_sim.visit_update_id)), '[]'::jsonb));
end;
$function$;
revoke execute on function public.get_backoffice_simulation_events(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_backoffice_simulation_events(uuid) to authenticated;
comment on function public.get_backoffice_simulation_events(uuid) is 'Backoffice: Simulações — passos de uma simulação (simulation_events), do primeiro ao último, com os da mesma visita e atualização que vieram antes de ela existir. Mesmo escopo do detalhe; o conteúdo do passo (raw_payload, mascarado) só para admin.';
