/**
 * @fileoverview Edge Function: SBX-SIMULATION-QUERY — simulações do cliente logado (tela /produtos/simulacoes)
 * @path supabase/functions/sbx-simulation-query/index.ts
 *
 * Devolve as simulações do cliente da sessão sbX e as idas ao site do parceiro (seguro), com as regras da rota
 * (validade e vigência dos fatores do cartão). Mesma segurança da `sbx-offer-query`: GET, sessão validada pelo
 * wrapper (`withSecurity`, `authMode: session`, cabeçalhos obrigatórios e 10 chamadas por minuto por IP no
 * `registry.ts`). O cliente é sempre o `user_id` do token, nunca um parâmetro do navegador.
 *
 * Modos (query string `mode`):
 * - `full` (padrão, tela Simulações): antes de responder, consulta na Superbid, de uma vez, os lotes das
 *   simulações com `offer_available` true ou null e grava a situação (`_shared/offer-status.ts`). Falha da
 *   Superbid: responde com o que está no banco e `offers_refreshed` = false.
 * - `light` (botão "Minhas simulações" da home): só o banco, sem consultar a Superbid.
 *
 * Leitura pela RPC `get_customer_simulations` (o `db_edge_worker` não lê `status_types`, `product_types`,
 * `partners` nem `orchestrator_configs`; AGENTS.md §7, padrão 2). Sem CPF, e-mail nem telefone na resposta.
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_customer_simulations — migração 20261226120100
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_customer_simulations(p_entity_id text) RETURNS jsonb
 *   LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
 * AS $$
 * -- simulations (entity_id = p_entity_id) + simulation_offers + product_types + partners + status_types +
 * -- financial_institutions; o lote ('offer') vem no mesmo formato do card de ofertas (CardOfferV): fotos, local,
 * -- lote, modalidade (event: modality_id/desc), vendedor (trade_name), tipo e valor, + a situação (offer_available,
 * -- offer_current_value, offer_checked_at); regras da rota (orchestrator_configs ativa do parceiro: PRODUCT pelo product_id vence
 * -- CATEGORY pelo category_id do lote): simulation_validity_days e payment_factors_valid_from.
 * -- partner_redirects: visit_updates com action_description = 'REDIRECT_PARTNER_PAGE', dono em visit_entities,
 * -- feitas na página da rota PRODUCT do produto (origin_url = page_url), com simulation_validity_days da rota.
 * -- Devolve { ok, simulations[], partner_redirects[] } ou { ok: false, error: 'invalid_entity' | 'database_error' }.
 * $$;  (corpo completo em Claude outputs/20261226120100_offer_available_rpcs.sql e na aba RPCs do banco da Ajuda)
 * REVOKE EXECUTE ON FUNCTION public.get_customer_simulations(text) FROM public, anon, authenticated, service_role;
 * GRANT EXECUTE ON FUNCTION public.get_customer_simulations(text) TO db_edge_worker;
 *
 * Histórico:
 * - 26/12/2026: o lote da RPC passou a trazer os campos do card de ofertas (fotos, local, modalidade, vendedor).
 * - 26/12/2026: criação.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { logError } from "../_shared/logger.ts";
import { OFFER_BASE_URLS } from "../_shared/offer-query.ts";
import { refreshOfferStatuses } from "../_shared/offer-status.ts";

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

serve(
  withSecurity("sbx-simulation-query", async (req: Request, ctx?: RequestContext) => {
    const entityId = ctx?.auth?.user_id ?? "";
    const environment = ctx?.auth?.environment === "production" ? "production" : "staging";
    const mode = new URL(req.url).searchParams.get("mode") === "light" ? "light" : "full";

    try {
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
