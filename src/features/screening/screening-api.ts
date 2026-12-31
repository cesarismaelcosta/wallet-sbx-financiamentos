/**
 * @fileoverview Screening — chamadas ao banco e à Edge Function, tipos e utilitários das telas
 * @path src/features/screening/screening-api.ts
 *
 * Tudo por RPC (`security definer`, migração 20261205160000): as tabelas screening_* não têm
 * acesso direto. Erros voltam como código (`{ ok: false, error }`) e viram mensagem aqui
 * (`screeningErrorMessage`); a mensagem do Postgres nunca vai para a tela.
 * "Busca na Superbid": Edge Function `screening-run` (login SAML + perfil admin/manager).
 *
 * -------------------------------------------------------------------------
 * [BANCO] funções usadas — migração 20261205160000 (SQL completo no arquivo da migração)
 * -------------------------------------------------------------------------
 * get_screening_session() (versão 2, no baseline)       -> { email, name, role } | { error }
 * get_screening_offers(p_search_id uuid, p_status text, p_expired bool, p_page int, p_page_size int, p_order text)
 *                                                          -> { ok, total, counts {open, expired}, offers[] }
 *   (migração 20261205190000: vencido = closed_at ou data de fim passada, na hora da consulta;
 *    migração 20261205210000: p_order value_desc | value_asc | visits | end_date | offer_id e `visits`;
 *    migração 20261205220000: `matched_terms` e `term_counts`; 20261205270000: p_terms (qualquer um))
 * save_screening_offer_review: Aprovar também em lote Fora dos filtros (migração 20261205220000)
 * get_screening_offers p_event_id, get_screening_offer_detail(p_screening_offer_id uuid) e
 *   save_screening_event_review(p_event_id bigint, p_reason text) (migração 20261205250000)
 * get_screening_offers p_manager_id / p_seller_id (migração 20261205260000); p_channel (20261208100000); p_origin e origin_counts por motivo (20261208110000)
 * get_screening_lost_opportunities p_expired (Abertos/Vencidos, migração 20261205310000)
 * get_screening_config / save_screening_search: `exclusion_terms` (termos que tiram da lista, 20261205220000)
 * get_screening_config / save_screening_search: `max_age_years` (idade máxima pelo ano de fabricação,
 *   migração 20261205210000)
 * save_screening_offer_review(p_screening_offer_id uuid, p_action text, p_reason text)
 *                                                          -> { ok, status } (manager/admin)
 * get_screening_runs(p_limit int)                          -> { ok, runs[] }
 * get_screening_config()                                   -> { ok, role, searches[] }
 * save_screening_search(p_payload jsonb)                   -> { ok, id } (admin)
 * save_screening_manager(p_search_id uuid, p_manager_id bigint, p_manager_name text, p_is_active bool)
 * save_screening_blocked_seller(p_search_id uuid, p_seller_id text, p_seller_name text, p_reason text, p_is_active bool)
 * get_screening_lost_opportunities(p_search_id uuid, p_days int)
 *                                                          -> { ok, by_reason, by_manager[], by_seller[] }
 * Usuários e e-mail diário (só admin do backoffice, is_current_user_backoffice_admin):
 *   get_screening_recipients()                -> { ok, recipients[], searches[] }
 *   save_screening_recipient(p_payload jsonb) -> { ok, id }
 *   get_screening_users()                     -> { ok, users[] } (versão 2, 25/12/2026: sem o e-mail diário)
 *   save_screening_user(p_payload jsonb)      -> { ok, id } (versão 4, 25/12/2026: grava created_by; ativo só com
 *   cadastro ativo no backoffice, senão backoffice_user_required; SQL na tela backoffice.screening-users.lazy.tsx)
 * Todas: `security definer`, search_path fixo, sessão SAML + ativo em screening_users e em backoffice_users
 * (current_screening_actor, versão 2; SQL em ScreeningAuthContext.tsx); execute só para authenticated.
 *
 * -------------------------------------------------------------------------
 * [BANCO] tabela screening_searches (buscas e filtros)
 * -------------------------------------------------------------------------
 * create table public.screening_searches (
 *   id uuid not null default gen_random_uuid(),
 *   search_key text not null,
 *   name text not null,
 *   offer_filter text not null,
 *   allowed_subcategory_ids integer[] not null default '{}'::integer[],
 *   allowed_channel_ids integer[] not null default '{}'::integer[],
 *   allow_no_channel boolean not null default true,
 *   max_age_years integer,
 *   max_mileage_km integer,
 *   min_offer_value numeric(14,2),
 *   fipe_vehicle_type text,
 *   min_fipe_percent numeric(5,2),
 *   max_damaged_items integer,
 *   exclude_bad_engine boolean not null default false,
 *   alert_terms text[] not null default '{}'::text[],
 *   exclusion_terms text[] not null default '{}'::text[],
 *   max_capital_distance_km integer,
 *   is_active boolean not null default false,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,  -- e-mail de quem cadastrou no backoffice; vazio = dado inicial
 *   updated_by text,  -- e-mail de quem alterou por último no backoffice
 *   constraint screening_searches_pkey PRIMARY KEY (id),
 *   constraint screening_searches_search_key_key UNIQUE (search_key),
 *   constraint screening_searches_distance_check CHECK (((max_capital_distance_km IS NULL) OR (max_capital_distance_km > 0))),
 *   constraint screening_searches_fipe_vehicle_type_check CHECK (((fipe_vehicle_type IS NULL) OR (fipe_vehicle_type = ANY (ARRAY['cars'::text, 'trucks'::text])))),
 *   constraint screening_searches_max_age_years_check CHECK (((max_age_years IS NULL) OR ((max_age_years >= 1) AND (max_age_years <= 100)))),
 *   constraint screening_searches_max_damaged_items_check CHECK (((max_damaged_items IS NULL) OR (max_damaged_items >= 0))),
 *   constraint screening_searches_max_mileage_km_check CHECK (((max_mileage_km IS NULL) OR (max_mileage_km > 0))),
 *   constraint screening_searches_min_fipe_percent_check CHECK (((min_fipe_percent IS NULL) OR ((min_fipe_percent > (0)::numeric) AND (min_fipe_percent <= (100)::numeric)))),
 *   constraint screening_searches_min_offer_value_check CHECK (((min_offer_value IS NULL) OR (min_offer_value > (0)::numeric))),
 *   constraint screening_searches_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80))),
 *   constraint screening_searches_offer_filter_check CHECK (((length(btrim(offer_filter)) >= 1) AND (length(btrim(offer_filter)) <= 500))),
 *   constraint screening_searches_search_key_check CHECK ((search_key ~ '^[a-z0-9_]{1,40}$'::text))
 * );
 *
 * CREATE TRIGGER trg_updated_at_screening_searches BEFORE UPDATE ON public.screening_searches FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
 *
 * alter table public.screening_searches enable row level security;
 * create policy "Sem_Acesso_Direto" on public.screening_searches as restrictive for all to anon, authenticated
 *   using (false)
 *   with check (false);
 *
 * revoke all on table public.screening_searches from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_search — só admin do Screening; cria (sem id) ou edita (com id)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.save_screening_search(p_payload jsonb)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 *   v_id uuid;
 *   v_max_age integer;
 *   v_distance integer;
 *   v_subcats integer[];
 *   v_channels integer[];
 *   v_terms text[];
 *   v_excl text[];
 *   v_min_value numeric(14, 2);
 *   v_min_fipe numeric(5, 2);
 *   v_fipe_type text;
 *   v_max_damaged integer;
 *   v_max_km integer;
 * begin
 *   select * into v_actor from public.current_screening_actor();
 *   if v_actor.role is distinct from 'admin' then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   begin
 *     v_max_age := nullif(p_payload->>'max_age_years', '')::integer;
 *     v_min_value := nullif(p_payload->>'min_offer_value', '')::numeric(14, 2);
 *     v_min_fipe := nullif(p_payload->>'min_fipe_percent', '')::numeric(5, 2);
 *     v_fipe_type := nullif(btrim(coalesce(p_payload->>'fipe_vehicle_type', '')), '');
 *     v_max_damaged := nullif(p_payload->>'max_damaged_items', '')::integer;
 *     v_max_km := nullif(p_payload->>'max_mileage_km', '')::integer;
 *     v_distance := nullif(p_payload->>'max_capital_distance_km', '')::integer;
 *     v_subcats := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
 *                    coalesce(p_payload->'allowed_subcategory_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
 *     v_channels := coalesce((select array_agg(distinct x::integer) from jsonb_array_elements_text(
 *                      coalesce(p_payload->'allowed_channel_ids', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
 *     v_terms := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
 *                  coalesce(p_payload->'alert_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
 *     v_excl := coalesce((select array_agg(distinct btrim(x)) from jsonb_array_elements_text(
 *                 coalesce(p_payload->'exclusion_terms', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
 *   exception when others then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end;
 *   if exists (select 1 from unnest(v_terms || v_excl) t where length(t) > 100)
 *      or cardinality(v_terms) > 100 or cardinality(v_excl) > 100 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_alert_terms');
 *   end if;
 *
 *   begin
 *     if p_payload ? 'id' then
 *       update public.screening_searches set
 *         name = btrim(p_payload->>'name'),
 *         offer_filter = btrim(p_payload->>'offer_filter'),
 *         max_age_years = v_max_age,
 *         min_offer_value = v_min_value,
 *         fipe_vehicle_type = case when p_payload ? 'fipe_vehicle_type' then v_fipe_type else fipe_vehicle_type end,
 *         min_fipe_percent = v_min_fipe,
 *         max_damaged_items = v_max_damaged,
 *         max_mileage_km = v_max_km,
 *         exclude_bad_engine = coalesce((p_payload->>'exclude_bad_engine')::boolean, exclude_bad_engine),
 *         allowed_subcategory_ids = v_subcats,
 *         allowed_channel_ids = case when p_payload ? 'allowed_channel_ids' then v_channels else allowed_channel_ids end,
 *         allow_no_channel = coalesce((p_payload->>'allow_no_channel')::boolean, allow_no_channel),
 *         alert_terms = v_terms,
 *         exclusion_terms = v_excl,
 *         max_capital_distance_km = v_distance,
 *         is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
 *         updated_by = v_actor.email
 *       where id = (p_payload->>'id')::uuid
 *       returning id into v_id;
 *       if v_id is null then
 *         return jsonb_build_object('ok', false, 'error', 'not_found');
 *       end if;
 *     else
 *       insert into public.screening_searches (search_key, name, offer_filter, max_age_years, max_mileage_km, min_offer_value,
 *         fipe_vehicle_type, min_fipe_percent, max_damaged_items, exclude_bad_engine, allowed_subcategory_ids, alert_terms, exclusion_terms,
 *         max_capital_distance_km, is_active, created_by, updated_by, allowed_channel_ids, allow_no_channel)
 *       values (lower(btrim(p_payload->>'search_key')), btrim(p_payload->>'name'), btrim(p_payload->>'offer_filter'),
 *               v_max_age, v_max_km, v_min_value, v_fipe_type, v_min_fipe, v_max_damaged,
 *               coalesce((p_payload->>'exclude_bad_engine')::boolean, false), v_subcats, v_terms, v_excl, v_distance,
 *               coalesce((p_payload->>'is_active')::boolean, false), v_actor.email, v_actor.email,
 *               v_channels, coalesce((p_payload->>'allow_no_channel')::boolean, true))
 *       returning id into v_id;
 *     end if;
 *   exception
 *     when unique_violation then
 *       return jsonb_build_object('ok', false, 'error', 'search_key_in_use');
 *     when check_violation or not_null_violation or invalid_text_representation then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end;
 *
 *   -- Recalcula os lotes já gravados da busca (agente, vendedor, idade, subcategoria, termos, FIPE)
 *   perform public.recalculate_screening_search(v_id, v_actor.email);
 *   return jsonb_build_object('ok', true, 'id', v_id);
 * end;
 * $function$;
 *
 * Histórico:
 * - 31/12/2026: a chave secreta (`service_role`) não acessa mais as tabelas do Screening (v219).
 * - 25/12/2026: screening_searches com allowed_channel_ids e allow_no_channel depois das subcategorias e com created_by;
 *   save_screening_search e save_screening_user gravam created_by (v103).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { supabase } from "@/integrations/supabase/client";
import type { RpcArgs } from "@/integrations/supabase/client";
import type { CardOfferItem } from "@/features/financial-hub/components/shared/renderes/CardOfferV";

// =========================================================================
// [1] TIPOS
// =========================================================================

export type ScreeningRole = "viewer" | "manager" | "admin";
/** enabled_error = Habilitado com erro: financiamento ligado na Superbid, faltando item (migração 20261206170000). */
export type ScreeningStatus = "preselected" | "approved" | "enabled" | "enabled_error" | "disabled" | "rejected" | "excluded";
/** Situação da lista (aba). Aberto ou vencido é um filtro à parte (`expired`). */
export type ScreeningListStatus = ScreeningStatus;

/** Alerta do lote (banco: private_event, capital_distance, city_not_found; Edge Function: term). */
export type ScreeningAlert = { type: string; term?: string; excerpt?: string; value?: number };

/** FIPE gravada no lote: found (código e valor), options (escolher entre candidates), not_found ou null (sem consulta). */
export type ScreeningFipe = {
  code: string | null;
  model: string | null;
  value: number | null;
  reference: string | null;
  status: "found" | "options" | "not_found" | null;
  candidates: FipeCandidate[];
  checked_at: string | null;
  min_percent: number | null;
  /** Tabela FIPE da busca (cars/trucks); null = busca sem FIPE (migração 20261206140000). */
  vehicle_type?: "cars" | "trucks" | null;
};

/** Lote na lista (get_screening_offers). */
export type ScreeningOffer = {
  id: string;
  offer_id: number;
  search_id: string;
  search_name: string;
  status: ScreeningStatus;
  /** Data de fim passada ou encerrado pela busca (calculado na consulta). */
  is_expired: boolean;
  offer_data: CardOfferItem;
  alerts: ScreeningAlert[];
  is_private_event: boolean;
  event_id: number | null;
  event_description: string | null;
  manager_id: number | null;
  manager_name: string | null;
  seller_id: string | null;
  seller_name: string | null;
  subcategory_name: string | null;
  manufacture_year: number | null;
  model_year: number | null;
  offer_value: number | null;
  /** Visitas do lote na Superbid na última leitura. */
  visits: number | null;
  /** Laudo da descrição (migração 20261205280000): itens avariados e motor. */
  laudo: { damaged_items: number; engine: string | null; engine_bad: boolean } | null;
  /** Limites da busca para o texto das tags ("Valor (< R$ 30 mil)", "Avarias (> 5)"). */
  min_offer_value: number | null;
  max_damaged_items: number | null;
  /** Quilometragem tirada do título/descrição (migração 20261205230000). */
  mileage_km: number | null;
  /** FIPE do lote (migração 20261206110000; só no nosso banco). min_percent = corte da busca. */
  fipe: ScreeningFipe;
  /** Termos que tiram da lista achados no título/descrição (tag na foto). */
  matched_terms: string[];
  city: string | null;
  state: string | null;
  capital_distance_km: number | null;
  end_date: string | null;
  exclusion_reasons: string[];
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  enabled_at: string | null;
  closed_at: string | null;
  first_seen_at: string;
  /** Pré-selecionados e Aprovados: outros lotes do vendedor que já ficaram Habilitados (migração 20261206210000). */
  seller_enabled_count?: number | null;
};

export type ScreeningOffersPage = {
  total: number;
  page: number;
  page_size: number;
  expired: boolean;
  /** Quantos lotes em cada situação, abertos e vencidos (para as abas). */
  counts: { open: Partial<Record<ScreeningStatus, number>>; expired: Partial<Record<ScreeningStatus, number>> };
  /** Lotes por termo (mesma busca, situação e prazo), para o filtro "Termo". */
  term_counts: Record<string, number>;
  /** Lotes retirados por regra de origem (mesma busca, situação e prazo), para o filtro "Origem" (20261208110000). */
  origin_counts?: Partial<Record<OriginReason, number>> | null;
  offers: ScreeningOffer[];
};

/** Filtro "Origem": regra que retirou o lote (AV não liberado, canal não aceito, vendedor bloqueado). */
export type OriginReason = "manager_not_allowed" | "channel_not_allowed" | "seller_blocked";
export const ORIGIN_LABELS: Record<OriginReason, string> = { manager_not_allowed: "AV", channel_not_allowed: "Canal", seller_blocked: "Vendedor" };

export type ScreeningManager = { id: string; manager_id: number; manager_name: string | null; is_active: boolean; updated_at: string; updated_by: string | null };
export type ScreeningBlockedSeller = { id: string; seller_id: string; seller_name: string | null; reason: string; is_active: boolean; updated_at: string; updated_by: string | null };

export type ScreeningSearch = {
  id: string;
  search_key: string;
  name: string;
  offer_filter: string;
  /** Palavra de financiamento da rota (orchestrator_configs.offer_query_keyword, só consulta; 20261205300000). */
  financing_keyword: string | null;
  /** Idade máxima do veículo em anos, pelo ano de fabricação (vazio = qualquer idade). */
  max_age_years: number | null;
  /** Quilometragem máxima (pelo texto; 20261205320000). Vazio = sem limite. */
  max_mileage_km: number | null;
  /** Valor mínimo (lance/venda), máximo de itens avariados no laudo e se motor ruim sai (20261205280000). */
  min_offer_value: number | null;
  /** Tabela FIPE da busca (20261206140000): cars/trucks; null = sem FIPE (não consulta nem exige). */
  fipe_vehicle_type: "cars" | "trucks" | null;
  /** Valor mínimo em % da FIPE (20261206110000): abaixo disso, Fora dos filtros (below_fipe). Vazio = sem corte. */
  min_fipe_percent: number | null;
  max_damaged_items: number | null;
  exclude_bad_engine: boolean;
  allowed_subcategory_ids: number[];
  /** Canais do evento aceitos (20261208100000; 1 Corporativo, 3 Judicial, 4 PME, 5 GOV). Vazio = qualquer canal. */
  allowed_channel_ids: number[];
  /** Evento sem canal passa (padrão: sim). */
  allow_no_channel: boolean;
  alert_terms: string[];
  /** Termos no título/descrição que tiram o lote da lista. */
  exclusion_terms: string[];
  max_capital_distance_km: number | null;
  is_active: boolean;
  updated_at: string;
  updated_by: string | null;
  managers: ScreeningManager[];
  blocked_sellers: ScreeningBlockedSeller[];
};

export type ScreeningConfig = { role: ScreeningRole; searches: ScreeningSearch[] };

export type ScreeningRun = {
  id: string;
  trigger_type: "schedule" | "manual";
  /** incremental = diária (só o que mudou); full = completa (relê todos os lotes). */
  mode: "incremental" | "full";
  triggered_by: string;
  status: "running" | "success" | "failed";
  started_at: string;
  finished_at: string | null;
  counts: Partial<Record<string, number>>;
  /** Andamento (busca em etapas): busca, fase, página e total de páginas. */
  progress: Partial<{ search_index: number; searches_total: number; search_name: string; phase: "keyword" | "list" | "closed" | "expire"; page: number; pages_total: number | null }>;
  error_message: string | null;
  search_names: string[];
  updated_at: string;
};

export type LostByManager = { search_id: string; manager_id: number | null; manager_name: string | null; offers: number; total_value: number | null; is_allowed: boolean };
export type LostBySeller = { search_id: string; seller_id: string | null; seller_name: string | null; offers: number; total_value: number | null };
export type LostOpportunities = { since: string; by_reason: Record<string, number>; by_manager: LostByManager[]; by_seller: LostBySeller[] };


// -------------------------------------------------------------------------
// E-mail diário: alertas, dias e destinatários (só screening_recipients)
// -------------------------------------------------------------------------

export type ScreeningAlertKey =
  | "new_preselected" | "open_preselected" | "new_excluded"
  | "enabled_new" | "enabled_error" | "enabled_all"
  | "run_failed" | "run_no_changes";
export type ScreeningAlertFormat = "total" | "cards";
/** "all" = todos os lotes. */
export type ScreeningAlertLimit = 5 | 10 | 20 | 30 | "all";
/** Alerta ligado: lote = { format, limit? } ("cards" exige limit); aviso = {}. Chave ausente = desligado. */
export type ScreeningAlertSetting = { format?: ScreeningAlertFormat; limit?: ScreeningAlertLimit };
export type ScreeningEmailAlerts = Partial<Record<ScreeningAlertKey, ScreeningAlertSetting>>;
/** Dia de envio, ISO: 1 = seg … 7 = dom (fuso de Brasília). */
export type ScreeningWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Busca para o seletor de envio. */
export type ScreeningSearchOption = { id: string; search_key: string; name: string; is_active: boolean };

/** Campos de envio editados pelo AlertSettingsEditor (destinatário). */
export type ScreeningSendSettings = {
  email_alerts: ScreeningEmailAlerts;
  search_ids: string[];
  send_days: ScreeningWeekday[];
};

export type ScreeningRecipient = ScreeningSendSettings & {
  id: string;
  name: string;
  email: string;
  note: string | null;
  last_digest_sent_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

/** Usuário do Screening (tela Usuários): só o acesso ao módulo. */
export type ScreeningUser = {
  id: string;
  email: string;
  name: string | null;
  sbx_login: string | null;
  role: ScreeningRole;
  is_active: boolean;
  granted_by: string | null;
  granted_at: string | null;
  updated_at: string;
  updated_by: string | null;
};

// =========================================================================
// [2] TEXTOS
// =========================================================================

export const STATUS_LABELS: Record<ScreeningListStatus, string> = {
  preselected: "Pré-selecionados",
  approved: "Aprovados",
  enabled: "Habilitados",
  enabled_error: "Habilitado com erro",
  disabled: "Desligados",
  rejected: "Retirados",
  excluded: "Fora dos filtros",
};

/** Situação no singular (CSV, histórico). */
export const STATUS_LABEL_ONE: Record<ScreeningListStatus, string> = {
  preselected: "Pré-selecionado",
  approved: "Aprovado",
  enabled: "Habilitado",
  enabled_error: "Habilitado com erro",
  disabled: "Desligado",
  rejected: "Retirado",
  excluded: "Fora dos filtros",
};

export const EXCLUSION_LABELS: Record<string, string> = {
  manager_not_allowed: "Agente não liberado",
  seller_blocked: "Vendedor bloqueado",
  above_max_age: "Idade acima do limite",
  term_found: "Termo no título/descrição",
  below_min_value: "Valor abaixo do mínimo",
  above_max_mileage: "Km acima do máximo",
  damaged_items: "Avarias acima do limite",
  bad_engine: "Motor ruim (laudo)",
  subcategory_not_allowed: "Subcategoria fora da lista",
  below_fipe: "Abaixo da FIPE",
  channel_not_allowed: "Canal não permitido",
};

/** Canal do evento gravado pelo motor (offer_data.channel; 20261208100000). null = lote lido antes do campo. */
export function offerChannel(offer: ScreeningOffer): { ids: number[]; names: string[] } | null {
  const channel = (offer.offer_data as unknown as { channel?: { ids?: unknown; names?: unknown } } | null)?.channel;
  if (!channel || !Array.isArray(channel.ids)) return null;
  return {
    ids: channel.ids.map(Number).filter((n) => Number.isFinite(n)),
    names: Array.isArray(channel.names) ? channel.names.map(String) : [],
  };
}

/** Ordem da lista de lotes (como a vitrine da Superbid, sem "Relevância"). */
export type ScreeningOrder = "value_desc" | "value_asc" | "visits" | "end_date" | "offer_id";
export const ORDER_LABELS: Record<ScreeningOrder, string> = {
  value_desc: "Maior Valor",
  value_asc: "Menor Valor",
  visits: "Mais Visitados",
  end_date: "Encerramento",
  offer_id: "Código do Produto",
};

export const ROLE_LABELS: Record<ScreeningRole, string> = { viewer: "Visualizador", manager: "Gerente", admin: "Administrador" };

/** Rótulos dos alertas, na ordem da tela e do e-mail. */
export const ALERT_LABELS: Record<ScreeningAlertKey, string> = {
  new_preselected: "Pré-selecionados novos",
  open_preselected: "Pré-selecionados que já existiam",
  new_excluded: "Novos fora dos filtros",
  enabled_new: "Habilitados novos",
  enabled_error: "Habilitados com erro",
  enabled_all: "Total de habilitados",
  run_failed: "Busca com falha",
  run_no_changes: "Busca sem alterações",
};
export const ALERT_KEYS = Object.keys(ALERT_LABELS) as ScreeningAlertKey[];
/** Avisos: sem formato (só liga/desliga). */
export const ALERT_NOTICE_KEYS: ScreeningAlertKey[] = ["run_failed", "run_no_changes"];
export const ALERT_LIMITS = [5, 10, 20, 30] as const;
export const WEEKDAY_LABELS: Record<ScreeningWeekday, string> = { 1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex", 6: "Sáb", 7: "Dom" };
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as ScreeningWeekday[];

/** Padrão de cadastro novo (igual ao do banco): os 8 alertas, os de lote com fotos (30). */
export function defaultEmailAlerts(): ScreeningEmailAlerts {
  return Object.fromEntries(ALERT_KEYS.map((k) => [k, ALERT_NOTICE_KEYS.includes(k) ? {} : { format: "cards", limit: 30 }])) as ScreeningEmailAlerts;
}

/** Dias em texto: "Todos os dias", "Seg a sex" ou "Seg · Qua · Sex". */
export function sendDaysLabel(days: ScreeningWeekday[]): string {
  const d = [...days].sort();
  if (d.length === 7) return "Todos os dias";
  if (d.join() === "1,2,3,4,5") return "Seg a sex";
  return d.map((x) => WEEKDAY_LABELS[x]).join(" · ");
}

/** Buscas em texto: "Todas" ou os nomes separados por " · ". */
export function searchIdsLabel(ids: string[], searches: ScreeningSearchOption[]): string {
  if (!ids.length) return "Todas";
  return searches.filter((s) => ids.includes(s.id)).map((s) => s.name).join(" · ") || "—";
}

/** Alertas em texto curto ("6 de 8") e a lista com o formato de cada um (para o title). */
export function alertsSummary(alerts: ScreeningEmailAlerts): { short: string; detail: string } {
  const on = ALERT_KEYS.filter((k) => alerts?.[k]);
  const detail = on.map((k) => {
    const a = alerts[k] as ScreeningAlertSetting;
    if (ALERT_NOTICE_KEYS.includes(k)) return ALERT_LABELS[k];
    return `${ALERT_LABELS[k]}: ${a.format === "cards" ? `com fotos (${a.limit === "all" ? "todos" : a.limit})` : "só a quantidade"}`;
  }).join("\n");
  return { short: on.length ? `${on.length} de ${ALERT_KEYS.length}` : "Nenhum", detail: detail || "Nenhum alerta ligado" };
}

const ERROR_MESSAGES: Record<string, string> = {
  // Habilitar financiamento (Edge Functions screening-financing e fipe-lookup)
  superbid_login_required: "Entre no Webdesk para gravar o financiamento.",
  superbid_login_failed: "Não foi possível entrar no Webdesk. Tente de novo.",
  superbid_session_expired: "Sua sessão do Webdesk expirou. Entre de novo.",
  search_without_fipe_table: "Busca sem Tabela FIPE: não habilita.",
  offer_not_found: "A API de ofertas da Superbid não devolveu esta oferta.",
  category_mismatch: "O produto está em outra categoria na Superbid. Ajuste no Webdesk.",
  keyword_not_configured: "A rota desta busca não tem palavra de financiamento.",
  superbid_unavailable: "A Superbid não respondeu. Tente de novo.",
  lookup_failed: "Não foi possível consultar a FIPE.",
  fipe_not_in_candidates: "Versão FIPE não encontrada. Consulte de novo.",
  fipe_code_not_found: "Código Fipe não encontrado para o ano do lote.",
  fipe_unavailable: "FIPE indisponível agora. Tente mais tarde.",
  year_missing: "Lote sem ano do modelo.",
  fipe_required: "Sem FIPE não aprova: consulte, escolha a versão ou informe o Código Fipe.",
  forbidden: "Você não tem permissão para esta ação.",
  invalid_status: "Situação inválida.",
  invalid_order: "Ordem inválida.",
  invalid_event: "Evento não informado.",
  invalid_action: "Ação inválida.",
  invalid_transition: "O lote mudou de situação. Atualize a lista.",
  reason_required: "Informe o motivo.",
  reason_too_long: "O motivo tem até 500 caracteres.",
  not_found: "Registro não encontrado. Atualize a tela.",
  invalid_payload: "Confira os campos preenchidos.",
  invalid_alert_terms: "Termos de alerta: até 100 termos de até 100 caracteres.",
  search_key_in_use: "Já existe uma busca com esse código.",
  search_not_found: "Busca não encontrada. Atualize a tela.",
  invalid_manager_id: "Informe o código do agente (número).",
  invalid_seller_id: "Informe o código do vendedor.",
  email_in_use: "Este e-mail já está cadastrado.",
  backoffice_user_required: "Esta pessoa não tem cadastro ativo no backoffice. Cadastre-a primeiro em Usuários do backoffice.",
  invalid_email: "Informe um e-mail válido.",
  invalid_role: "Cargo inválido.",
  invalid_sbx_login: "Login da Superbid inválido (2 a 100 caracteres, sem espaço).",
  sbx_login_in_use: "Este login da Superbid já está em outro usuário.",
  invalid_name: "Informe o nome (até 120 caracteres).",
  invalid_note: "A observação tem até 500 caracteres.",
  invalid_alerts: "Alertas inválidos.",
  invalid_days: "Escolha pelo menos um dia de envio.",
  invalid_searches: "Escolha pelo menos uma busca (ou Todas).",
  run_in_progress: "Já existe uma busca em andamento. Aguarde terminar.",
  no_active_search: "Nenhuma busca ativa. Ative uma busca na configuração.",
  search_not_active: "A busca escolhida está inativa.",
  unauthenticated: "Sua sessão expirou. Entre de novo.",
  saml_only: "Entre com o login corporativo (SSO Superbid).",
  start_failed: "Não foi possível iniciar a busca. Tente novamente.",
};

/** Código de erro → mensagem da tela (nunca a mensagem do banco). */
export function screeningErrorMessage(code: string | null | undefined): string {
  return (code && ERROR_MESSAGES[code]) || "Não foi possível concluir. Tente novamente.";
}

/** Erro com o código devolvido pelo banco ou pela Edge Function. */
export class ScreeningError extends Error {
  /** message: texto pronto (ex.: resposta da Superbid como veio); sem ele, o texto do código.
   *  raw: "Superbid respondeu HTTP …: texto", quando o erro veio de uma resposta da Superbid. */
  constructor(public readonly code: string, message?: string, public readonly raw: string | null = null) {
    super(message ?? screeningErrorMessage(code));
    this.name = "ScreeningError";
  }
}

// =========================================================================
// [3] CHAMADAS
// =========================================================================

type RpcResult = { ok?: boolean; error?: string; [key: string]: unknown };

/** Resposta de RPC do Screening: erro de rede/banco ou `{ ok: false }` viram ScreeningError. */
function unwrap<T>(data: unknown, error: { message?: string } | null): T {
  if (error) {
    console.error("[screening] Erro na chamada:", error.message);
    throw new ScreeningError("request_failed");
  }
  const result = (data ?? {}) as RpcResult;
  if (result.ok !== true) throw new ScreeningError(String(result.error || "request_failed"));
  return result as unknown as T;
}

/** Lotes por busca e situação. */
export async function fetchScreeningOffers(params: { searchId: string | null; status: ScreeningListStatus; expired: boolean; order: ScreeningOrder; terms?: string[]; eventId?: number | null; managerId?: number | null; sellerId?: string | null; channel?: string | null; origin?: OriginReason | null; page: number; pageSize: number }): Promise<ScreeningOffersPage> {
  const args = {
    ...(params.managerId ? { p_manager_id: params.managerId } : {}),
    ...(params.sellerId ? { p_seller_id: params.sellerId } : {}),
    ...(params.channel ? { p_channel: params.channel } : {}),
    ...(params.origin ? { p_origin: params.origin } : {}),
    ...(params.eventId ? { p_event_id: params.eventId } : {}),
    ...(params.terms && params.terms.length > 0 ? { p_terms: params.terms } : {}),
    p_status: params.status,
    p_order: params.order,
    p_expired: params.expired,
    p_page: params.page,
    p_page_size: params.pageSize,
    ...(params.searchId ? { p_search_id: params.searchId } : {}),
  };
  const { data, error } = await supabase.rpc("get_screening_offers", args as RpcArgs<"get_screening_offers">);
  return unwrap<ScreeningOffersPage>(data, error);
}

/** Todos os lotes da situação (CSV), de 500 em 500. */
export async function fetchAllScreeningOffers(searchId: string | null, status: ScreeningListStatus, expired: boolean, order: ScreeningOrder, terms: string[] = [], eventId: number | null = null, managerId: number | null = null, sellerId: string | null = null, channel: string | null = null, origin: OriginReason | null = null): Promise<ScreeningOffer[]> {
  const all: ScreeningOffer[] = [];
  for (let page = 1; page <= 40; page++) {
    const result = await fetchScreeningOffers({ searchId, status, expired, order, terms, eventId, managerId, sellerId, channel, origin, page, pageSize: 500 });
    all.push(...result.offers);
    if (all.length >= result.total || result.offers.length < 500) break;
  }
  return all;
}

/** Aprovar, negar (motivo) ou voltar para pré-selecionado. */
export async function reviewScreeningOffer(screeningOfferId: string, action: "approve" | "reject" | "reopen", reason?: string): Promise<ScreeningStatus> {
  const args = { p_screening_offer_id: screeningOfferId, p_action: action, ...(reason ? { p_reason: reason } : {}) };
  const { data, error } = await supabase.rpc("save_screening_offer_review", args as RpcArgs<"save_screening_offer_review">);
  return unwrap<{ status: ScreeningStatus }>(data, error).status;
}

/** Histórico de um lote (screening_offer_updates). */
export type ScreeningOfferHistory = {
  operation: string;
  previous_status: string | null;
  status: string;
  actor: string;
  reason: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

/** Detalhe do lote para o painel lateral (get_screening_offer_detail). */
export type ScreeningOfferDetail = { description: string | null; event_open_count: number; event_total_count: number; history: ScreeningOfferHistory[] };

export async function fetchScreeningOfferDetail(screeningOfferId: string): Promise<ScreeningOfferDetail> {
  const { data, error } = await supabase.rpc("get_screening_offer_detail", { p_screening_offer_id: screeningOfferId } as RpcArgs<"get_screening_offer_detail">);
  return unwrap<ScreeningOfferDetail>(data, error);
}

/** Retirar evento: retira (com motivo) todos os lotes abertos do evento. Devolve quantos. */
export async function rejectScreeningEvent(eventId: number, reason: string): Promise<number> {
  const { data, error } = await supabase.rpc("save_screening_event_review", { p_event_id: eventId, p_reason: reason } as RpcArgs<"save_screening_event_review">);
  return unwrap<{ count: number }>(data, error).count;
}

/** Ação do histórico → texto. */
export const HISTORY_LABELS: Record<string, string> = {
  PRESELECT: "Pré-selecionado pela busca",
  EXCLUDE: "Fora dos filtros",
  APPROVE: "Aprovado",
  REJECT: "Retirado",
  REOPEN: "Voltou para pré-selecionado",
  ENABLE: "Habilitado",
  DISABLE: "Desligado",
  HIDE: "Encerrado sem avaliação",
  CLOSE: "Encerrado",
};

/** Texto da linha do histórico: encerrado por ter saído da listagem completa = "Encerrado: saiu do site". */
export function historyLabel(operation: string, details: unknown): string {
  const reason = (details as { reason?: string } | null)?.reason;
  if ((operation === "CLOSE" || operation === "HIDE") && reason === "not_listed") return "Encerrado: saiu do site";
  return HISTORY_LABELS[operation] ?? operation;
}

/** O que falta no Habilitado com erro (offer_data.financing.missing; tag "Falta:"). */
export const FINANCING_MISSING_LABELS: Record<string, string> = {
  keyword: "palavra de financiamento",
  accepts: "Aceita financiamento = Sim",
  fipe_code: "Código Fipe",
};

/** Itens que faltam no financiamento do lote (só Habilitado com erro). */
export function financingMissing(offer: ScreeningOffer): string[] {
  const missing = (offer.offer_data as unknown as { financing?: { missing?: unknown } } | null)?.financing?.missing;
  return Array.isArray(missing) ? missing.map(String) : [];
}

/** Últimas execuções da busca. */
export async function fetchScreeningRuns(limit = 5): Promise<ScreeningRun[]> {
  const { data, error } = await supabase.rpc("get_screening_runs", { p_limit: limit } as RpcArgs<"get_screening_runs">);
  return unwrap<{ runs: ScreeningRun[] }>(data, error).runs;
}

/** Buscas, agentes, vendedores bloqueados e destinatários. */
export async function fetchScreeningConfig(): Promise<ScreeningConfig> {
  const { data, error } = await supabase.rpc("get_screening_config");
  return unwrap<ScreeningConfig>(data, error);
}

/** Cria ou edita uma busca (admin). */
export async function saveScreeningSearch(payload: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.rpc("save_screening_search", { p_payload: payload } as unknown as RpcArgs<"save_screening_search">);
  return unwrap<{ id: string }>(data, error).id;
}

/** Agente aceito na busca: cadastra, liga ou desliga (admin). */
export async function saveScreeningManager(searchId: string, managerId: number, managerName: string | null, isActive: boolean): Promise<void> {
  const args = { p_search_id: searchId, p_manager_id: managerId, p_is_active: isActive, ...(managerName ? { p_manager_name: managerName } : {}) };
  const { data, error } = await supabase.rpc("save_screening_manager", args as RpcArgs<"save_screening_manager">);
  unwrap(data, error);
}

/** Vendedor bloqueado na busca: bloqueia (motivo), religa ou desbloqueia (admin). */
export async function saveScreeningBlockedSeller(searchId: string, sellerId: string, sellerName: string | null, reason: string | null, isActive: boolean): Promise<void> {
  const args = {
    p_search_id: searchId,
    p_seller_id: sellerId,
    p_is_active: isActive,
    ...(sellerName ? { p_seller_name: sellerName } : {}),
    ...(reason ? { p_reason: reason } : {}),
  };
  const { data, error } = await supabase.rpc("save_screening_blocked_seller", args as RpcArgs<"save_screening_blocked_seller">);
  unwrap(data, error);
}

/** Oportunidades perdidas nos últimos `days` dias. */
export async function fetchLostOpportunities(searchId: string | null, days: number, expired = false): Promise<LostOpportunities> {
  const args = { p_days: days, p_expired: expired, ...(searchId ? { p_search_id: searchId } : {}) };
  const { data, error } = await supabase.rpc("get_screening_lost_opportunities", args as RpcArgs<"get_screening_lost_opportunities">);
  return unwrap<LostOpportunities>(data, error);
}

/**
 * Busca manual na Superbid (todas as buscas ativas ou uma): `incremental` ("Buscar na Superbid", só
 * o que mudou) ou `full` ("Busca completa", relê todos os lotes; só admin). Devolve o id da execução.
 */
export async function startManualScreeningRun(searchId: string | null, mode: "incremental" | "full" = "incremental"): Promise<string> {
  const { data, error } = await supabase.functions.invoke("screening-run", { body: { mode, ...(searchId ? { search_id: searchId } : {}) } });
  if (error) {
    const payload = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new ScreeningError(typeof payload?.error === "string" ? payload.error : "start_failed");
  }
  return String((data as { run_id?: string })?.run_id ?? "");
}

/** Lê o código de erro devolvido por uma Edge Function. */
async function edgeError(error: unknown, fallback: string): Promise<ScreeningError> {
  const payload = await (error as { context?: Response }).context?.json?.().catch(() => null);
  const code = typeof payload?.error === "string" ? payload.error : fallback;
  // Resposta da Superbid/Webdesk: status e texto como vieram (sem interpretar)
  const raw = typeof payload?.http_status === "number"
    ? `Superbid respondeu HTTP ${payload.http_status}${typeof payload?.detail === "string" && payload.detail ? `: ${payload.detail}` : " (sem texto na resposta)"}`
    : null;
  if (code === "webdesk_error") return new ScreeningError(code, raw ?? undefined, raw);
  return new ScreeningError(code, undefined, raw);
}

export type FipeCandidate = { brand: string; model: string; model_year: number; fipe_code: string; price: string | null; reference_month: string | null };
export type FipeResult = { id: string; offer_id: number; status: "found" | "options" | "not_found"; reason: string | null; below_fipe: boolean; candidates: FipeCandidate[] };

/** Lotes por chamada da consulta manual da FIPE (a Edge Function aceita até 25; 5 para o contador andar). */
export const FIPE_LOOKUP_BATCH = 5;

/** Consulta e grava a FIPE dos lotes (Pré-selecionados e Aprovados; Edge Function fipe-lookup). */
export async function lookupOffersFipe(screeningOfferIds: string[]): Promise<FipeResult[]> {
  const { data, error } = await supabase.functions.invoke("fipe-lookup", { body: { action: "lookup", screening_offer_ids: screeningOfferIds } });
  if (error) throw await edgeError(error, "lookup_failed");
  return ((data as { results?: FipeResult[] })?.results ?? []);
}

/** Consulta manual: valor FIPE pelo código informado e o ano do lote; grava como encontrada. */
export async function lookupOfferFipeByCode(screeningOfferId: string, fipeCode: string, save = false): Promise<{ below_fipe: boolean; candidate: FipeCandidate }> {
  // Sem save: só consulta (a janela mostra a versão); com save: consulta de novo e grava
  const { data, error } = await supabase.functions.invoke("fipe-lookup", { body: { action: "code", screening_offer_id: screeningOfferId, fipe_code: fipeCode, save } });
  if (error) throw await edgeError(error, "lookup_failed");
  const d = data as { below_fipe?: boolean; candidate: FipeCandidate };
  return { below_fipe: d.below_fipe === true, candidate: d.candidate };
}

/** Grava a versão FIPE escolhida (lote com mais de uma versão). */
export async function chooseOfferFipe(screeningOfferId: string, fipeCode: string): Promise<{ below_fipe: boolean }> {
  const { data, error } = await supabase.functions.invoke("fipe-lookup", { body: { action: "choose", screening_offer_id: screeningOfferId, fipe_code: fipeCode } });
  if (error) throw await edgeError(error, "lookup_failed");
  return { below_fipe: (data as { below_fipe?: boolean })?.below_fipe === true };
}

/** Login da Superbid: troca o código (PKCE), renova ou encerra (Edge Function screening-financing). */
export async function superbidToken(body: Record<string, unknown>): Promise<{ access_token: string; refresh_token: string | null; expires_in: number; environment: "staging" | "production"; email: string | null }> {
  const { data, error } = await supabase.functions.invoke("screening-financing", { body });
  if (error) throw await edgeError(error, "superbid_login_failed");
  return data as never;
}

/** Ação de financiamento: enable (Aprovados) · back_to_approved / reject (Habilitados). */
export type FinancingAction = "enable" | "back_to_approved" | "reject";

/** Liga/desliga o financiamento do lote no Webdesk e muda a situação no Screening. */
export async function setOfferFinancing(screeningOfferId: string, action: FinancingAction, superbidToken: string, reason?: string): Promise<{ status: ScreeningStatus; product_id: number; environment: string; keyword_changed: boolean }> {
  const { data, error } = await supabase.functions.invoke("screening-financing", {
    body: { action, screening_offer_id: screeningOfferId, superbid_token: superbidToken, ...(reason ? { reason } : {}) },
  });
  if (error) throw await edgeError(error, "superbid_unavailable");
  return data as never;
}

/** FIPE do lote a partir do resultado da consulta (para atualizar a linha sem recarregar). */
export function fipeFromResult(r: FipeResult, minPercent: number | null, vehicleType: ScreeningFipe["vehicle_type"] = null): ScreeningFipe {
  const c = r.status === "found" ? r.candidates[0] : null;
  const price = c?.price ? Number(c.price.replace(/[^0-9,]/g, "").replace(",", ".")) : NaN;
  return {
    code: c?.fipe_code ?? null, model: c?.model ?? null, value: Number.isFinite(price) && price > 0 ? price : null,
    reference: c?.reference_month ?? null, status: r.status, candidates: r.status === "options" ? r.candidates : [],
    checked_at: new Date().toISOString(), min_percent: minPercent, vehicle_type: vehicleType,
  };
}

/** % do valor do lote sobre a FIPE (null sem valor). */
export function fipePercent(offer: ScreeningOffer): number | null {
  const v = offer.fipe?.value;
  return v && offer.offer_value ? Math.round((offer.offer_value / v) * 100) : null;
}

/** RPC ainda fora dos tipos gerados (types.ts não é editado à mão): mesma chamada, sem o tipo do nome. */
const untypedRpc = (fn: string, args?: Record<string, unknown>) =>
  (supabase.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>).call(supabase, fn, args);

/** Destinatários do e-mail diário e as buscas (só admin do backoffice). */
export async function getScreeningRecipients(): Promise<{ recipients: ScreeningRecipient[]; searches: ScreeningSearchOption[] }> {
  const { data, error } = await untypedRpc("get_screening_recipients");
  const r = unwrap<{ recipients: ScreeningRecipient[]; searches: ScreeningSearchOption[] }>(data, error);
  return { recipients: r.recipients ?? [], searches: r.searches ?? [] };
}

/** Cadastra (sem id) ou edita um destinatário; devolve o id. */
export async function saveScreeningRecipient(payload: Partial<ScreeningRecipient>): Promise<string> {
  const { data, error } = await untypedRpc("save_screening_recipient", { p_payload: payload });
  return unwrap<{ id: string }>(data, error).id;
}

/** Usuários do Screening (só admin do backoffice). */
export async function getScreeningUsers(): Promise<ScreeningUser[]> {
  const { data, error } = await untypedRpc("get_screening_users");
  return unwrap<{ users: ScreeningUser[] }>(data, error).users ?? [];
}

/**
 * Cadastra (sem id) ou edita um usuário do Screening; devolve o id. Vai pela Edge Function
 * `manage-backoffice-users`, que grava pela RPC `save_screening_user` e avisa o grupo Acesso.
 */
export async function saveScreeningUser(payload: Partial<ScreeningUser>): Promise<string> {
  const { data, error } = await supabase.functions.invoke("manage-backoffice-users", {
    body: { action: "save_screening_user", user: payload },
  });
  return unwrap<{ id: string }>(data, error).id;
}

// =========================================================================
// [4] FORMATAÇÃO E CSV
// =========================================================================

export const formatMoney = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const formatDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

/** Link do lote na Superbid (mesmo formato do CardOfferV). */
export function superbidOfferUrl(offer: ScreeningOffer): string {
  const description = String(offer.offer_data?.offer?.offer_description ?? "");
  const slug = description.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `https://www.superbid.net/oferta/${slug}-${offer.offer_id}`;
}

/** Texto do alerta (card e CSV). */
export function alertLabel(alert: ScreeningAlert): string {
  switch (alert.type) {
    case "term": return `Termo "${alert.term ?? ""}" na descrição`;
    case "capital_distance": return `${Number(alert.value ?? 0).toLocaleString("pt-BR")} km da capital`;
    case "city_not_found": return "Cidade não localizada";
    case "private_event": return "Evento privado";
    case "year_missing": return "Ano de fabricação não informado";
    case "excluded_term": return `Termo "${alert.term ?? ""}"`;
    default: return alert.type;
  }
}

/**
 * Gera e baixa um CSV (separador ";" e BOM, para abrir certo no Excel).
 * Texto que começa com = + - @ (ou tab/CR) ganha um ' na frente: títulos e nomes vêm da Superbid e
 * poderiam virar fórmula ao abrir no Excel. Números (ex.: valores negativos) não mudam.
 */
export function downloadCsv(fileName: string, header: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const escape = (value: string | number | null | undefined) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const content = [header, ...rows].map((row) => row.map(escape).join(";")).join("\r\n");
  const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Andamento da execução em texto ("Carros · página 3 de 17"). */
export function runProgressLabel(run: ScreeningRun): string {
  const p = run.progress || {};
  if (!p.phase) return "Iniciando…";
  const search = p.search_name || "";
  if (p.phase === "keyword") return `${search} · lotes habilitados · página ${p.page ?? 1}`;
  if (p.phase === "closed" || p.phase === "expire") return `${search} · conferindo lotes encerrados`;
  return `${search} · página ${p.page ?? 1}${p.pages_total ? ` de ${p.pages_total}` : ""}`;
}

/** Fração concluída da busca atual (0 a 1), para a barra de andamento. */
export function runProgressFraction(run: ScreeningRun): number {
  const p = run.progress || {};
  const searches = Math.max(p.searches_total ?? 1, 1);
  const index = p.search_index ?? 0;
  const inSearch = p.phase === "closed" || p.phase === "expire" ? 0.95 : p.phase === "list" && p.pages_total ? Math.min((p.page ?? 1) / p.pages_total, 1) * 0.9 : 0.05;
  return Math.min((index + inSearch) / searches, 1);
}

/** Tempo desde `iso` ("2 min", "35 s"). */
export function elapsedLabel(iso: string, until?: string | null): string {
  const seconds = Math.max(0, Math.round(((until ? new Date(until).getTime() : Date.now()) - new Date(iso).getTime()) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

/** Duas letras do nome (primeiro e último), padrão do avatar do backoffice e do Screening. */
export function nameInitials(name: string | null | undefined, fallback: string): string {
  const parts = (name || fallback).trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return (parts[0] || "?").slice(0, 2).toUpperCase();
}

/** Data de hoje para nome de arquivo (AAAA-MM-DD). */
/** Distância até a capital da UF: "Capital" quando é a própria capital (menos de 1 km). */
export const capitalDistanceLabel = (km: number | null | undefined) =>
  km === null || km === undefined ? "" : Number(km) < 1 ? "Capital" : `${Number(km).toLocaleString("pt-BR")} km da capital`;

/** Quilometragem formatada ("158.188 km"). */
export const mileageLabel = (km: number | null | undefined) => (km ? `${Number(km).toLocaleString("pt-BR")} km` : "");

export const todayStamp = () => new Date().toISOString().slice(0, 10);
