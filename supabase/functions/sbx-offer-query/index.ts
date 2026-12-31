/**
 * @fileoverview Edge Function: SBX-OFFER-QUERY (BFF - Stateless com Debug Exaustivo e Normalização)
 * @path supabase/functions/sbx-offer-query/index.ts
 *
 * ============================================================================
 * [ARQUITETURA & CLEAN ARCHITECTURE - DOCUMENTAÇÃO DE NEGÓCIO]
 * ============================================================================
 * BFF (Backend for Frontend) responsável por traduzir a intenção do usuário
 * (Produto + Ordenação + Categoria) para a taxonomia complexa da API da Superbid.
 *
 * DIRETRIZES DE ENGENHARIA E PRODUTO APLICADAS:
 *
 * 1. REGRA DE OURO DO FINANCIAMENTO:
 *    Para blindar nosso BFF contra inconsistências de roteamento da Superbid
 *    (urlSeo vs categoryId), nós SEMPRE forçamos a busca utilizando o parâmetro
 *    de filtro raiz (`product.subCategory.category.description`). Isso unifica
 *    o comportamento para Carros, Caminhões, Máquinas e Imóveis.
 *
 * 2. REGRA DO CARTÃO DE CRÉDITO:
 *    Mapeado como uma condição comercial. Ele zera a `keyword` e injeta a
 *    flag booleana direta no parâmetro `filter`
 *    (`commercialCondition.allowsCreditCard:true`).
 *
 * 3. FALLBACK DE ORDENAÇÃO:
 *    Focado em conversão. Se o front-end não enviar ordem, o sistema assume
 *    "encerramento_proximo" (endDate:asc) para gerar senso de urgência.
 *
 * 4. NORMALIZAÇÃO DE PAYLOAD (Contrato Oficial):
 *    Transforma a resposta de listagem da API (array de ofertas) para o contrato
 *    padrão de "Detalhe de Oferta" (sbx-offer), garantindo que a UI consuma
 *    exatamente os mesmos campos, independente da origem.
 *
 * 5. NÚCLEO COMPARTILHADO:
 *    A consulta fica em `_shared/offer-query.ts` (`queryOffers`), a mesma usada pela
 *    `public-gateway` (lista sem login). Aqui, com sessão, o ambiente vem do token e os
 *    lotes já simulados pelo cliente são marcados (`is_simulated`, `simulation_id`).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 *
 * Histórico:
 * - 31/12/2026: comentário do cliente do Supabase: as simulações da pessoa vêm pela conexão direta (v223). Nada muda no funcionamento.
 * - 31/12/2026: a falha da sbX é gravada em simulation_events (`_shared/lookup-failures.ts`). A resposta não muda (v216).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 */

import { serve } from "../_shared/deps/http.ts";
import { createClient } from "../_shared/deps/supabase.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { debugLog } from "../_shared/logger.ts";
import { sql } from "../_shared/db.ts";
import { recordLookupFailure } from "../_shared/lookup-failures.ts";
import {
  offerQueryErrorStatus,
  queryOffers,
  readOfferQueryParams,
  type OfferQueryError,
} from "../_shared/offer-query.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

serve(
  withSecurity("sbx-offer-query", async (req: Request, ctx?: RequestContext) => {
    // =========================================================================
    // FASE 1: SESSÃO JÁ VALIDADA PELO WRAPPER
    // Sessão validada centralmente pelo wrapper (registry.ts: authMode.type
    // === 'session', enforcement: 'wrapper') via `_shared/session-guard.ts`
    // — `ctx.auth` chega pronto aqui. SESSION_EXPIRED/UNAUTHORIZED (com
    // handoff token) são tratados lá; o handler nem chega a rodar se a
    // sessão for inválida. Rota GET: os filtros vêm da query string.
    // =========================================================================
    const auth = ctx?.auth;
    const environment = auth?.environment === "production" ? "production" : "staging";

    // Cliente com service role (leitura de orchestrator_configs e category_types; as simulações da pessoa vêm pela conexão direta, em `_shared/offer-query.ts`)
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), {
      auth: { persistSession: false },
    });

    try {
      const params = readOfferQueryParams(new URL(req.url).searchParams, environment, auth?.user_id ?? null);
      const data = await queryOffers(supabase, params);
      return { status: 200, data };
    } catch (caught: unknown) {
      const err = caught as OfferQueryError;
      debugLog(`[sbx-offer-query] Erro: ${err.message} | Code: ${err.errorCode || "UNKNOWN"}`);
      if (err.upstream) {
        recordLookupFailure(sql, req, {
          origin: "sbx", event: "offer_lookup", step: "offer_list", error: err, userId: auth?.user_id,
          productId: new URL(req.url).searchParams.get("productId"), raw: { list: true },
        });
      }
      return {
        status: offerQueryErrorStatus(err),
        data: {
          success: false,
          code: err.errorCode || "UNKNOWN_ERROR",
          message: err.message || "Erro interno ao processar a busca de ofertas.",
        },
      };
    }
  }),
);
