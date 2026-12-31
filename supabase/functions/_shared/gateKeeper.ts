/**
 * @fileoverview Middleware de Autorização e Integridade de Jornada (Gatekeeper)
 * @path supabase/functions/_shared/gateKeeper.ts
 *
 * =========================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: IN-MEMORY ZERO-TRUST VALIDATION
 * =========================================================================
 * O Guardião das regras de negócio do Hub Financeiro.
 *
 * [MUDANÇAS ARQUITETURAIS - REFATORAÇÃO DE PERFORMANCE (Thin Payload)]:
 * 1. {I/O Free}: O Gatekeeper NÃO faz mais chamadas de rede (Fetch Upstream).
 * 2. {Strict Ownership}: A validação foca no cruzamento do JWT contra as
 *    entidades já materializadas pela hidratação no servidor.
 *
 * [CORREÇÕES v6.1.0]:
 * 1. {mode: "verify" | "link"}: `validateSimulationIntegrity` ganhou modo
 *    tolerante a consistência eventual para o primeiro vínculo da oferta.
 * 2. {Skip vazio}: Otimização Fast Path para requisições vazias.
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: volta de comentário antigo que tinha saído, com a regra atual (v111). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @version 6.1.0 (Stateless, I/O Free & Race-Aware Validations)
 */

import { SupabaseClient } from "./deps/supabase.ts";

/** visits com vínculos (select visit_entities(entity_id), visit_offers(offer_id)). */
type VisitLinks = {
  visit_entities?: { entity_id: string | number }[] | null;
  visit_offers?: { offer_id: string | number }[] | null;
};
/** simulations com vínculo de ofertas (select id, visit_id, entity_id, simulation_offers(offer_id)). */
type SimulationLinks = {
  entity_id: string | number | null;
  simulation_offers?: { offer_id: string | number }[] | null;
};
import { debugLog } from "./logger.ts";
import type { TrustedEntity, TrustedOffer } from "./hydrate-data.ts";

// =========================================================================
// [1] GATEKEEPER DE JORNADA: VISITA + OFERTA (OWNERSHIP DO BEM)
// =========================================================================

export function validateOfferAccess(args: {
  trustedEntity: TrustedEntity;
  trustedOffer: TrustedOffer | null;
  sessionUserId: string | null | undefined;
}): void {
  const { trustedEntity, trustedOffer, sessionUserId } = args;

  if (String(trustedEntity.entity_id) !== String(sessionUserId)) {
    debugLog(`🚨 [Gatekeeper][Security] SPOOFING DETECTADO: JWT(${sessionUserId}) != DB Entity(${trustedEntity.entity_id})`);
    throw new Error("FORBIDDEN_ACCESS");
  }

  if (!trustedOffer) {
    debugLog("[Gatekeeper] Contexto estéril (Home/Dashboard ou modo light). Nenhuma oferta para validar.");
    return;
  }

  const isSold = Boolean(trustedOffer.offer_status_sold);

  if (isSold) {
    debugLog(`🚨 [Gatekeeper] Oferta ${trustedOffer.offer_id} indisponível para negócio (Sold: ${isSold}).`);
    throw new Error("OFFER_NOT_AVAILABLE");
  }

  const ownerId = trustedOffer.winner_id ?? trustedOffer.buyer_id ?? null;

  if (ownerId && String(ownerId) !== String(sessionUserId)) {
    debugLog(`🚨 [Gatekeeper][Security] TENTATIVA DE SEQUESTRO DE LOTE: Oferta ${trustedOffer.offer_id} arrematada por ${ownerId}. Sessão ativa pertence a ${sessionUserId}.`);
    throw new Error("FORBIDDEN_OFFER_ACCESS");
  }

  debugLog(`✅ [Gatekeeper] Acesso concedido. Oferta ${trustedOffer.offer_id} validada e aberta para simulação.`);
}

// =========================================================================
// [2] GATEKEEPER DE SIMULAÇÃO: PROTEÇÃO CONTRA CROSS-TAMPERING
// =========================================================================

export type IntegrityMode = "verify" | "link";

/**
 * @function validateSimulationIntegrity
 * @description Gatekeeper Financeiro (Autônomo).
 *               Garante que a simulação manipulada no payload pertence à jornada.
 *               - Cenário A (Simulação Nova): Cruza payload contra a Visita (visits).
 *               - Cenário B (Reuso): Cruza payload contra a Simulação (simulation_offers).
 *               Sem simulação, cliente nem oferta no payload, não há o que cruzar e a validação é dispensada.
 *
 * @param {SupabaseClient} supabase - Cliente do Supabase (Service Role).
 * @param {string} visitId - ID obrigatório da visita atual.
 * @param {Object} payload - Objeto com { simulation_id, entity_id, offer_id }.
 * @param {IntegrityMode} mode - "verify" recusa oferta que não está ligada à visita ou à simulação; "link" aceita,
 *        porque a oferta pode ainda estar sendo gravada.
 * @throws {Error} - Lança INVALID_RELATIONSHIP em caso de fraude, ou VISIT_NOT_FOUND se a visita não existir.
 */
export async function validateSimulationIntegrity(
  supabase: SupabaseClient,
  visitId: string,
  payload: {
    simulation_id?: string | null;
    entity_id: string;
    offer_id?: string | null;
  },
  mode: IntegrityMode = "verify",
): Promise<void> {
  const { simulation_id, entity_id, offer_id } = payload;

  if (!simulation_id && !entity_id && !offer_id) {
    debugLog("[Gatekeeper] Nenhum vínculo a cruzar. Validação dispensada.");
    return;
  }

  if (!simulation_id) {
    debugLog(`[Gatekeeper] Simulação Nova detectada (mode=${mode}). Validando integridade relacional.`);

    const { data: visit, error: visitError } = await supabase
      .from('visits')
      .select('visit_entities(entity_id), visit_offers(offer_id)')
      .eq('id', visitId)
      .single();

    if (visitError || !visit) throw new Error("VISIT_NOT_FOUND");

    const visitLinks = visit as unknown as VisitLinks;
    const dbEntityId = visitLinks.visit_entities?.[0]?.entity_id;
    if (entity_id && String(dbEntityId) !== String(entity_id)) {
      debugLog(`🚨 [Security] Entidade Trusted (${entity_id}) diverge do DB Base da Visita (${dbEntityId})`);
      throw new Error("INVALID_RELATIONSHIP: Inconsistência severa de identidade.");
    }

    if (offer_id) {
      const isOfferLinked = visitLinks.visit_offers?.some((o) => String(o.offer_id) === String(offer_id));

      if (!isOfferLinked) {
        if (mode === "link") {
          debugLog(`⏳ [Gatekeeper][link] Oferta ${offer_id} ainda não materializada em visit_offers (${visitId}). Prosseguindo (consistência eventual).`);
        } else {
          debugLog(`🚨 [Security] Oferta (${offer_id}) injetada NÃO foi visitada neste carrinho (visit_id: ${visitId}).`);
          throw new Error("INVALID_RELATIONSHIP: Oferta não autorizada para este carrinho.");
        }
      }
    }
    return;
  }

  debugLog(`[Gatekeeper] Simulação Existente [${simulation_id}] (mode=${mode}). Validando escudo Cross-Tampering.`);

  const { data: sim, error: simError } = await supabase
    .from('simulations')
    .select('id, visit_id, entity_id, simulation_offers(offer_id)')
    .eq('id', simulation_id)
    .eq('visit_id', visitId)
    .single();

  if (simError || !sim) {
    debugLog(`🚨 [Security] Simulação ${simulation_id} NÃO pertence à Visita ${visitId}`);
    throw new Error("INVALID_RELATIONSHIP: Você não tem permissão para acessar esta simulação.");
  }

  const simLinks = sim as unknown as SimulationLinks;
  if (entity_id && String(simLinks.entity_id) !== String(entity_id)) {
    debugLog(`🚨 [Security] CROSS-TAMPERING: Simulação é da Entidade ${simLinks.entity_id}, Payload injetou ${entity_id}`);
    throw new Error("INVALID_RELATIONSHIP: Inconsistência de identidade entre Proponente e Simulação original.");
  }

  if (offer_id) {
    const isOfferLinked = simLinks.simulation_offers?.some((so) => String(so.offer_id) === String(offer_id));
    if (!isOfferLinked) {
      if (mode === "link") {
        debugLog(`⏳ [Gatekeeper][link] Oferta ${offer_id} sendo anexada à simulação ${simulation_id}. Vínculo pendente aceito.`);
      } else {
        debugLog(`🚨 [Security] CROSS-TAMPERING: Simulação tenta injetar Oferta externa (${offer_id}) no UPDATE.`);
        throw new Error("INVALID_RELATIONSHIP: Inconsistência grave (Cross-Tampering de Ofertas).");
      }
    }
  }

  debugLog(`✅ [Gatekeeper] Escudo Cross-Tampering validado com sucesso. Update autorizado.`);
}
