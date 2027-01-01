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
 * - 01/01/2027: lote vendido não é mais barrado (antes, OFFER_NOT_AVAILABLE); o arrematado por outra pessoa continua.
 * - 31/12/2026: a visita e a simulação são lidas pela conexão direta (`db_edge_worker`), e não mais pela Data API com a chave
 *   secreta; `validateSimulationIntegrity` não recebe mais o cliente do Supabase. As regras e as mensagens não mudam (v223).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: volta de comentário antigo que tinha saído, com a regra atual (v111). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @version 6.1.0 (Stateless, I/O Free & Race-Aware Validations)
 */

import { sql } from "./db.ts";
import { debugLog, logError } from "./logger.ts";
import type { TrustedEntity, TrustedOffer } from "./hydrate-data.ts";

/**
 * O que o banco diz de uma visita ou de uma simulação, para cruzar com o que a chamada trouxe.
 * - `entity_id`: código, na Superbid, da pessoa dona. `null` quando ainda não tem dono (visita anônima).
 * - `offer_linked`: se a oferta da chamada está gravada nela (`visit_offers` ou `simulation_offers`).
 */
type JourneyLinks = { entity_id: string | null; offer_linked: boolean };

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

  // Vendido também simula (01/01/2027): se o lote aparece na lista e na Superbid, a simulação segue; o card mostra o
  // selo "Vendido". Só o lote não achado para (OFFER_NOT_FOUND, hydrate-data.ts). Arrematado por outra pessoa continua
  // barrado logo abaixo (FORBIDDEN_OFFER_ACCESS).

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
 * Lê a dona da visita e se a oferta está entre as que ela visitou. Usada quando a simulação ainda não existe (Cenário A).
 *
 * Tabelas: `visits`, `visit_entities` (a dona; uma por visita) e `visit_offers` (uma linha por oferta aberta na visita).
 * O `LEFT JOIN` faz a visita anônima voltar com `entity_id` vazio, em vez de sumir: assim ela é recusada como
 * "não é desta pessoa", e não como "não existe".
 *
 * Segurança: os ids vão como parâmetro, nunca colados no texto do SQL. Não decide nada, só lê; quem decide é
 * `validateSimulationIntegrity`. Na dúvida, devolve `null`, que é sempre recusa.
 *
 * @param visitId - Visita da chamada.
 * @param offerId - Oferta da chamada; vazia, `offer_linked` volta `false` e não é usado.
 * @returns O que o banco diz, ou `null`: visita que não existe, id fora do formato ou banco sem resposta (este vai para o log).
 */
async function loadVisitLinks(visitId: string, offerId: string | null | undefined): Promise<JourneyLinks | null> {
  try {
    const [row] = await sql`
      SELECT e.entity_id,
             EXISTS (SELECT 1 FROM visit_offers o WHERE o.visit_id = v.id AND o.offer_id = ${String(offerId ?? "")}) AS offer_linked
        FROM visits v
        LEFT JOIN visit_entities e ON e.visit_id = v.id
       WHERE v.id = ${visitId}
       LIMIT 1`;
    return (row as JourneyLinks | undefined) ?? null;
  } catch (err) {
    logError("gateKeeper/visita", err);
    return null;
  }
}

/**
 * Lê a dona da simulação e se a oferta está ligada a ela. Usada quando a simulação já existe (Cenário B).
 *
 * Tabelas: `simulations` e `simulation_offers`. A busca exige os dois ids juntos, o da simulação e o da visita: a
 * simulação de outra visita volta como se não existisse, e quem chama recusa sem dizer que ela existe.
 *
 * Segurança: igual à de `loadVisitLinks`, com ids como parâmetro e `null` (recusa) na dúvida.
 *
 * @param simulationId - Simulação da chamada.
 * @param visitId - Visita da chamada, que tem de ser a mesma da simulação.
 * @param offerId - Oferta da chamada; vazia, `offer_linked` volta `false` e não é usado.
 * @returns O que o banco diz, ou `null`: não existe, é de outra visita, id fora do formato ou banco sem resposta (este vai para o log).
 */
async function loadSimulationLinks(simulationId: string, visitId: string, offerId: string | null | undefined): Promise<JourneyLinks | null> {
  try {
    const [row] = await sql`
      SELECT s.entity_id,
             EXISTS (SELECT 1 FROM simulation_offers o WHERE o.simulation_id = s.id AND o.offer_id = ${String(offerId ?? "")}) AS offer_linked
        FROM simulations s
       WHERE s.id = ${simulationId} AND s.visit_id = ${visitId}
       LIMIT 1`;
    return (row as JourneyLinks | undefined) ?? null;
  } catch (err) {
    logError("gateKeeper/simulacao", err);
    return null;
  }
}

/**
 * @function validateSimulationIntegrity
 * @description Gatekeeper Financeiro (Autônomo).
 *               Garante que a simulação manipulada no payload pertence à jornada.
 *               - Cenário A (Simulação Nova): Cruza payload contra a Visita (visits).
 *               - Cenário B (Reuso): Cruza payload contra a Simulação (simulation_offers).
 *               Sem simulação, cliente nem oferta no payload, não há o que cruzar e a validação é dispensada.
 *
 * @param {string} visitId - ID obrigatório da visita atual.
 * @param {Object} payload - Objeto com { simulation_id, entity_id, offer_id }.
 * @param {IntegrityMode} mode - "verify" recusa oferta que não está ligada à visita ou à simulação; "link" aceita,
 *        porque a oferta pode ainda estar sendo gravada.
 * @throws {Error} - Lança INVALID_RELATIONSHIP em caso de fraude, ou VISIT_NOT_FOUND se a visita não existir ou não puder ser lida.
 */
export async function validateSimulationIntegrity(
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

    const visit = await loadVisitLinks(visitId, offer_id);
    if (!visit) throw new Error("VISIT_NOT_FOUND");

    const dbEntityId = visit.entity_id;
    if (entity_id && String(dbEntityId) !== String(entity_id)) {
      debugLog(`🚨 [Security] Entidade Trusted (${entity_id}) diverge do DB Base da Visita (${dbEntityId})`);
      throw new Error("INVALID_RELATIONSHIP: Inconsistência severa de identidade.");
    }

    if (offer_id) {
      if (!visit.offer_linked) {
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

  const sim = await loadSimulationLinks(simulation_id, visitId, offer_id);

  if (!sim) {
    debugLog(`🚨 [Security] Simulação ${simulation_id} NÃO pertence à Visita ${visitId}`);
    throw new Error("INVALID_RELATIONSHIP: Você não tem permissão para acessar esta simulação.");
  }

  if (entity_id && String(sim.entity_id) !== String(entity_id)) {
    debugLog(`🚨 [Security] CROSS-TAMPERING: Simulação é da Entidade ${sim.entity_id}, Payload injetou ${entity_id}`);
    throw new Error("INVALID_RELATIONSHIP: Inconsistência de identidade entre Proponente e Simulação original.");
  }

  if (offer_id) {
    if (!sim.offer_linked) {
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
