/**
 * @fileoverview Situação dos lotes nas ofertas da visita e da simulação (offer_available)
 * @path supabase/functions/_shared/offer-status.ts
 *
 * Consulta na Superbid os lotes que ainda podem mudar e grava a situação em `visit_offers` e `simulation_offers`
 * pela RPC `save_offer_statuses`. Usada pela `sbx-simulation-query` (tela Simulações) e pelo Screening;
 * `offerAvailableOf` é usada nas gravações da visita e da simulação (`orchestrator` e `financial-gateway`).
 *
 * - Só lote com `offer_available` true ou null é consultado e atualizado (a RPC confere de novo). Depois de false,
 *   nada muda: um lote republicado pode ter outro preço e outras características.
 * - Tela Simulações: lote que a Superbid não devolve fica como está. O banco não guarda de qual ambiente da Superbid veio
 *   o lote, e o de produção não existe na consulta de homologação (e vice-versa): marcar como fora de negócio seria um
 *   erro sem volta. No Screening a consulta é sempre em produção e só de lotes dele: o que não volta aberto = false.
 * - Valor: em `visit_offers` vai para `offer_value`; em `simulation_offers`, para `offer_current_value` (o
 *   `offer_value` de lá é o valor simulado e não muda). Só com o lote aberto.
 * - Log da tela Simulações: `debugLog` com quantos lotes foram pedidos e devolvidos; se nenhum voltou, `logError` (sai sempre).
 *   Leva o endereço consultado, que diz o ambiente da Superbid, e nenhum dado do cliente.
 * - Tela Simulações: a consulta, com todos os grupos de 60, tem no máximo 5 segundos (`REFRESH_TIMEOUT_MS`). Passou, é falha da
 *   Superbid: nada é gravado e a tela mostra o que está no banco.
 * - Falha da Superbid ou do banco só vai para o log: nunca derruba quem chamou (AGENTS.md §7, dado de exibição).
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_offer_statuses
 * -------------------------------------------------------------------------
 * create or replace function public.save_offer_statuses(p_items jsonb)
 * returns jsonb
 * language plpgsql
 * security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_visit integer := 0;
 *   v_simulation integer := 0;
 * begin
 *   if p_items is null or jsonb_typeof(p_items) <> 'array' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_items');
 *   end if;
 *   if jsonb_array_length(p_items) > 500 then
 *     return jsonb_build_object('ok', false, 'error', 'too_many_items');
 *   end if;
 *
 *   with items as (
 *     select distinct on (x->>'offer_id')
 *            x->>'offer_id' as offer_id,
 *            (x->>'offer_available')::boolean as available,
 *            case when jsonb_typeof(x->'offer_value') = 'number' then (x->>'offer_value')::numeric end as value
 *       from jsonb_array_elements(p_items) x
 *      where nullif(x->>'offer_id', '') is not null
 *        and jsonb_typeof(x->'offer_available') = 'boolean'
 *   )
 *   update public.visit_offers vo
 *      set offer_available = i.available,
 *          offer_checked_at = now(),
 *          offer_value = case when i.available and i.value is not null then i.value else vo.offer_value end
 *     from items i
 *    where vo.offer_id = i.offer_id
 *      and vo.offer_available is not false;
 *   get diagnostics v_visit = row_count;
 *
 *   with items as (
 *     select distinct on (x->>'offer_id')
 *            x->>'offer_id' as offer_id,
 *            (x->>'offer_available')::boolean as available,
 *            case when jsonb_typeof(x->'offer_value') = 'number' then (x->>'offer_value')::numeric end as value
 *       from jsonb_array_elements(p_items) x
 *      where nullif(x->>'offer_id', '') is not null
 *        and jsonb_typeof(x->'offer_available') = 'boolean'
 *   )
 *   update public.simulation_offers so
 *      set offer_available = i.available,
 *          offer_checked_at = now(),
 *          offer_current_value = case when i.available and i.value is not null then i.value else so.offer_current_value end
 *     from items i
 *    where so.offer_id = i.offer_id
 *      and so.offer_available is not false;
 *   get diagnostics v_simulation = row_count;
 *
 *   return jsonb_build_object('ok', true, 'visit_offers', v_visit, 'simulation_offers', v_simulation);
 * exception when others then
 *   return jsonb_build_object('ok', false, 'error', 'database_error');
 * end;
 * $$;
 *
 * revoke execute on function public.save_offer_statuses(jsonb) from public, anon, authenticated, service_role, db_edge_worker;
 * grant execute on function public.save_offer_statuses(jsonb) to db_edge_worker;
 *
 * Colunas: visit_offers.offer_available, offer_checked_at;
 * simulation_offers.offer_current_value, offer_available, offer_checked_at. Índice parcial
 * `(offer_id) where offer_available is not false` nas duas.
 *
 * Histórico:
 * - 31/12/2026: `refreshOfferStatuses` avisa a falha a quem chamou (`onFailure`) (v216).
 * - 27/12/2026: limite de 5 segundos na consulta da tela Simulações.
 * - 27/12/2026: log de quantos lotes foram pedidos e devolvidos na tela Simulações.
 * - 27/12/2026: `refreshOfferStatuses` não muda lote que a Superbid não devolveu (antes gravava false).
 * - 27/12/2026: corpo completo da função no cabeçalho.
 * - 26/12/2026: criação (tela Simulações e status dos lotes).
 */

import type { sql as Database } from "./db.ts";
import { debugLog, logError } from "./logger.ts";
import { classifyOfferAvailable, fetchOffersByIdsRaw, upstreamOfferValue, type UpstreamOfferWithId } from "./upstream-offer.ts";

/**
 * `offer_available` do lote lido na Superbid pela `hydrate-data` (gravado com a visita e a simulação); sem a
 * leitura, null, para não mudar o que já está gravado.
 */
export function offerAvailableOf(offer: unknown): boolean | null {
  const value = (offer as { offer_available?: unknown } | null | undefined)?.offer_available;
  return typeof value === "boolean" ? value : null;
}

/** Uma linha para a RPC: o lote, se está aberto para negócio e o valor atual. */
export interface OfferStatusItem {
  offer_id: string;
  offer_available: boolean;
  offer_value: number | null;
}

/** Itens da RPC a partir dos lotes pedidos e dos que voltaram da Superbid (o que não voltou = false). */
export function buildOfferStatusItems(offerIds: string[], offers: UpstreamOfferWithId[], now: Date = new Date()): OfferStatusItem[] {
  const byId = new Map(offers.map((offer) => [String(offer.id), offer]));
  return [...new Set(offerIds)].map((offerId) => {
    const offer = byId.get(offerId) ?? null;
    const available = classifyOfferAvailable(offer, now);
    return { offer_id: offerId, offer_available: available, offer_value: available ? upstreamOfferValue(offer) : null };
  });
}

/** Grava a situação dos lotes (RPC `save_offer_statuses`). Falha só vai para o log. */
export async function saveOfferStatuses(sql: typeof Database, items: OfferStatusItem[]): Promise<void> {
  if (items.length === 0) return;
  try {
    for (let i = 0; i < items.length; i += 500) {
      const [row] = await sql`select public.save_offer_statuses(${items.slice(i, i + 500)}::jsonb) as r`;
      const result = row?.r as { ok?: boolean; error?: string } | undefined;
      if (result?.ok !== true) logError("offer-status.save", new Error(result?.error ?? "save_failed"));
    }
  } catch (err) {
    logError("offer-status.save", err);
  }
}

/** Tempo máximo da consulta da tela Simulações, somando todos os grupos de 60: o cliente está esperando a página. */
const REFRESH_TIMEOUT_MS = 5000;

/**
 * Consulta na Superbid os lotes pedidos (todos de uma vez, em grupos de 60) e grava a situação. Devolve os itens
 * gravados, ou `null` se a Superbid falhou ou passou do tempo (aí nada é gravado e a tela mostra o que está no banco). Lote que não voltou
 * pode ser do outro ambiente: não é gravado. Lista vazia com lotes pedidos = nenhum voltou. `onFailure`: avisa quem chamou, para
 * registrar a falha.
 */
export async function refreshOfferStatuses(
  sql: typeof Database, baseUrl: string, offerIds: string[], onFailure?: (error: unknown) => void,
): Promise<OfferStatusItem[] | null> {
  const ids = [...new Set(offerIds.filter(Boolean))];
  if (ids.length === 0) return [];
  let offers: UpstreamOfferWithId[];
  try {
    offers = await fetchOffersByIdsRaw(baseUrl, ids, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
    });
  } catch (err) {
    logError("offer-status.fetch", err, { offers: ids.length });
    onFailure?.(err);
    return null;
  }
  const returned = new Set(offers.map((offer) => String(offer.id)));
  const summary = `${ids.length} pedidos, ${ids.filter((id) => returned.has(id)).length} devolvidos (${new URL(baseUrl).hostname})`;
  if (ids.some((id) => returned.has(id))) debugLog(`[offer-status] ${summary}`);
  else logError("offer-status.none_returned", new Error(summary));
  const items = buildOfferStatusItems(ids.filter((id) => returned.has(id)), offers);
  await saveOfferStatuses(sql, items);
  return items;
}
