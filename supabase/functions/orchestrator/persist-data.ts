/**
 * @fileoverview Camada de Persistência Transacional (Visitas e Originação)
 * @path supabase/functions/orchestrator/persist-data.ts
 * @version 7.8.2
 *
 * ============================================================================
 * PRINCÍPIOS DA CAMADA DE PERSISTÊNCIA (EXECUTOR BURRO)
 * ============================================================================
 * 1. {Contrato Estrito (Zero Adivinhação)}:
 *    Esta função NÃO deduz estado e NÃO faz consultas prévias (SELECT). 
 *    Toda a decisão (INSERT vs UPDATE, se a entidade já existe) é injetada 
 *    explicitamente pelo Orquestrador através das flags booleanas.
 *
 * 2. {Travas de Consistência (ACID)}:
 *    Uso de `RETURNING id`. Se um UPDATE falhar (retornar 0 linhas), a 
 *    transação aborta com erro [FATAL], impedindo o surgimento de registros "zumbis".
 * 
 * 3. {Bulk Parallelism & Pipelining}: 
 *    Agrupamento dinâmico das queries filhas (ofertas, entidades, configurações)
 *    em um único `Promise.all`, reduzindo drasticamente a latência de escrita.
 *
 * 4. {Um dono por visita}:
 *    `visit_entities` aceita um único cliente por visita. A visita aberta sem login
 *    (`public-gateway`) recebe o dono no login (`sbx-auth`); se já tiver dono, o INSERT não
 *    faz nada (`ON CONFLICT (visit_id) DO NOTHING`) e o dono original é mantido.
 *
 * 5. {Categoria da oferta}:
 *    Código da Superbid que não está em `category_types` não derruba a gravação
 *    (`_shared/category-types.ts`): a oferta entra sem categoria e sai um alerta para cadastrar.
 *
 * -------------------------------------------------------------------------
 * [BANCO] visit_entities — índice único (um dono por visita) — migração 20261128220000
 * -------------------------------------------------------------------------
 * CREATE UNIQUE INDEX IF NOT EXISTS visit_entities_visit_id_key
 *   ON public.visit_entities (visit_id);
 *
 * Histórico:
 * - 27/12/2026: situação do lote (item abaixo) aplicada em homologação; sai a citação da migração, já no baseline.
 * - 26/12/2026: `visit_offers.offer_available` e `offer_checked_at` gravados com o lote lido na Superbid (visita e
 *   GET); linha com `offer_available` = false não muda mais.
 * - 25/12/2026: lint sem erro: tipo do banco no lugar de `any` (v124). Nada muda no funcionamento.
 * - 25/12/2026: volta de comentário antigo que tinha saído, com a regra atual (v112). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { debugLog } from "../_shared/logger.ts";
import { stripSecrets } from "../_shared/strip-secrets.ts";
import { resolveCategoryId } from "../_shared/category-types.ts";
import type { OrchestratorPayload, OriginDetails } from "../_shared/types.ts";
import type { HydratedContext } from "../_shared/hydrate-data.ts";
import type { sql as Database } from "../_shared/db.ts";
import { offerAvailableOf } from "../_shared/offer-status.ts";

/**
 * Função: persistVisitData
 * @description Realiza a persistência atômica da jornada sbX.
 * Utiliza transações nativas do PostgreSQL para garantir que, em caso de falha,
 * nenhum dado parcial (zumbi) seja gravado no banco de dados.
 * Os ids da visita e do registro já chegam prontos do Orquestrador, que também diz se são novos (INSERT) ou
 * existentes (UPDATE). O cliente só é ligado à visita quando a identidade dele veio assinada (`hasSignedEntity`).
 */
export async function persistVisitData(
  sql: typeof Database,
  // ============================================================================
  // CONTRATO EXPLÍCITO: Parâmetros ditados pelo Orquestrador (Fonte da Verdade)
  // ============================================================================
  action: 'VISIT' | 'CONSULT' | 'REDIRECT' | 'SIMULATE' | 'CONTACT',
  visitId: string,
  visitUpdateId: string,
  isNewVisit: boolean,
  isNewUpdate: boolean,
  hasSignedEntity: boolean, // Orquestrador avisa se a entidade já existe vinculada à visita
  // ============================================================================
  payload: OrchestratorPayload,
  origin: OriginDetails,
  originUrl?: string,
  targetUrl?: string,
  orchestratorConfigId?: number | null
): Promise<{ visitId: string; visitUpdateId: string }> {

  try {
    // Fora da transação: só lê (e avisa, quando a categoria não está cadastrada)
    const categoryId = payload.offer?.offer_id ? await resolveCategoryId(payload.offer, { visitId: isNewVisit ? null : visitId }) : null;

    // Início da transação atômica: Tudo é gravado ou nada é gravado.
    return await sql.begin(async (t: typeof Database) => {
      
      // =========================================================================
      // 1. TABELA PRINCIPAL (visits) - O "Cabeçalho" da Jornada
      // =========================================================================
      if (isNewVisit) {
        // Primeiro acesso: Cria a âncora principal do visitante
        await t`
          INSERT INTO visits (
            id, action, action_description, origin_url, target_url, raw_payload, utm_source, utm_medium, utm_campaign,
            ip_address, country, state, city, user_agent, device_type, operating_system, origin_details
          ) VALUES (
            ${visitId}, ${action}, ${payload.action_description ?? null}, ${originUrl ?? null}, ${(targetUrl || "").split('?')[0]}, ${stripSecrets(payload)}::jsonb,
            ${payload.interaction_context?.utm_source ?? null}, ${payload.interaction_context?.utm_medium ?? null}, ${payload.interaction_context?.utm_campaign ?? null},
            ${origin.ip_address ?? null}, ${origin.country ?? null}, ${origin.state ?? null}, ${origin.city ?? null}, 
            ${origin.user_agent ?? null}, ${origin.device_type ?? null}, ${origin.operating_system ?? null}, ${origin ?? null}::jsonb
          )
        `;
      } else {
        // Evolução de Jornada (Conversão): Atualiza o estado da âncora.
        const updatedVisit = await t`
          UPDATE visits SET 
            action = ${action},
            action_description = ${payload.action_description ?? null},
            target_url = ${(targetUrl || "").split('?')[0]}
            ${action === 'SIMULATE' ? t`, raw_payload = ${stripSecrets(payload)}::jsonb` : t``}
          WHERE id = ${visitId}
          RETURNING id
        `;

        // 🔒 TRAVA ESTRITA ACID: Prevenção contra Sessões Fantasmas.
        // Se o banco não encontrar o visitId para atualizar, abortamos a transação inteira.
        // Isso impede falhas silenciosas ou violações de Foreign Key nas tabelas filhas.
        if (updatedVisit.length === 0) {
           throw new Error(`[FATAL] Inconsistência de Estado: A visita âncora ${visitId} não foi encontrada.`);
        }
      }

      // =========================================================================
      // 2. TABELA DE LOG TEMPORAL (visit_updates) - O Rastro da Interação
      // =========================================================================
      if (isNewUpdate) {
        // Ações de Topo de Funil (Navegação) exigem a criação de um novo registro temporal
        await t`
          INSERT INTO visit_updates (
            id, visit_id, action, action_description, origin_url, target_url, raw_payload,
            partner_id, product_id, utm_source, utm_medium, utm_campaign,
            ip_address, country, state, city, user_agent, device_type, operating_system, origin_details
          ) VALUES (
            ${visitUpdateId}, ${visitId}, ${action}, ${payload.action_description ?? null}, ${originUrl ?? null}, ${(targetUrl || "").split('?')[0]}, ${stripSecrets(payload)}::jsonb,
            ${payload.partner_id ?? null}, ${payload.product_id ?? null}, ${payload.interaction_context?.utm_source || 'direct'}, ${payload.interaction_context?.utm_medium ?? null}, ${payload.interaction_context?.utm_campaign ?? null},
            ${origin.ip_address ?? null}, ${origin.country ?? null}, ${origin.state ?? null}, ${origin.city ?? null}, 
            ${origin.user_agent ?? null}, ${origin.device_type ?? null}, ${origin.operating_system ?? null}, ${origin ?? null}::jsonb
          )
        `;
      } else {
        // Ações de Fundo de Funil (Conversão) evoluem o snapshot temporal da página atual
        const updatedLog = await t`
          UPDATE visit_updates SET 
            action = ${action}, 
            action_description = ${payload.action_description ?? null},
            raw_payload = ${stripSecrets(payload)}::jsonb
          WHERE id = ${visitUpdateId} 
            AND visit_id = ${visitId}
          RETURNING id
        `;
        
        // 🔒 TRAVA ESTRITA ACID: Impede mutações em updates inexistentes (dessincronização de Front).
        if (updatedLog.length === 0) {
          throw new Error(`[FATAL] Inconsistência de Estado: O update_id ${visitUpdateId} não foi encontrado para atualização da ação ${action}.`);
        }
      }

      // =========================================================================
      // 🚀 3. BULK PARALLELISM: Execução simultânea de dependências filhas
      // =========================================================================
      // Agrupamos todas as instruções secundárias em um array para executá-las 
      // em paralelo, reduzindo drasticamente o tempo total da transação.
      const pendingWrites: Promise<unknown>[] = [];

      // 3.1. Vínculo de Auditoria das Configurações do Orquestrador
      // Grava o vínculo APENAS na criação de um novo log temporal, economizando I/O.
      if (isNewUpdate && orchestratorConfigId) {
        pendingWrites.push(t`
          INSERT INTO visit_orchestrator_configs (visit_id, visit_update_id, orchestrator_config_id) 
          VALUES (${visitId}, ${visitUpdateId}, ${orchestratorConfigId})
          ON CONFLICT (visit_id, visit_update_id, orchestrator_config_id) DO NOTHING
        `);
      }

      // 3.2. Persistência de Dados de Negócio (Entidades)
      // ✨ REGRA DE NEGÓCIO: O Orquestrador hidrata a entidade em todos os requests,
      // mas nós SÓ inserimos no banco no exato request em que a identidade S2S foi chancelada.
      if (hasSignedEntity && payload.entity?.entity_id) {
        pendingWrites.push(t`
          INSERT INTO visit_entities (visit_id, entity_id, entity_type, document, name, phone, email, birth_date, gender, entity_details) 
          VALUES (${visitId}, ${payload.entity.entity_id.toString()}, ${payload.entity.entity_type}, ${payload.entity.document}, ${payload.entity.name}, ${payload.entity.phone}, ${payload.entity.email}, ${payload.entity.birth_date}, ${payload.entity.gender}, ${payload.entity}::jsonb)
          ON CONFLICT (visit_id) DO NOTHING
        `);
      }

      // 3.3. Integridade OLAP e Escudo de Concorrência (Ofertas)
      // O 'ON CONFLICT DO UPDATE' previne quebras caso duas requisições Fast Path 
      // disputem o mesmo milissegundo, garantindo sempre o registro da última mutação de preço/detalhes.
      if (payload.offer?.offer_id) {
        pendingWrites.push(t`
          INSERT INTO visit_offers (
                visit_id, visit_update_id, category_id, subcategory_id, subcategory, manager_name, manager_details, 
                seller_id, legal_name, trade_name, economic_group, seller_details, 
                event_id, event_description, event_start_date, event_end_date, event_details, 
                offer_id, offer_description, offer_value, offer_available, offer_checked_at, offer_details
              ) 
              VALUES (
                ${visitId}, ${visitUpdateId}, ${categoryId}, ${payload.offer.subcategory_id ? Number(payload.offer.subcategory_id) : null}, 
                ${payload.offer.subcategory || null}, ${payload.manager?.manager_name || null}, ${payload.manager ?? null}::jsonb, 
                ${payload.seller?.seller_id || null}, ${payload.seller?.legal_name || null}, ${payload.seller?.trade_name || null}, 
                ${payload.seller?.economic_group || null}, ${payload.seller ?? null}::jsonb, ${payload.event?.event_id || null}, 
                ${payload.event?.event_description || null}, ${payload.event?.event_start_date || null}, ${payload.event?.event_end_date || null}, 
                ${payload.event ?? null}::jsonb, ${payload.offer.offer_id}, ${payload.offer.offer_description}, 
                ${payload.offer.offer_value}, ${offerAvailableOf(payload.offer)}, ${offerAvailableOf(payload.offer) === null ? null : new Date()},
                ${payload.offer ?? null}::jsonb
              )
              ON CONFLICT (visit_id, visit_update_id, offer_id) DO UPDATE SET
                offer_value = EXCLUDED.offer_value,
                offer_available = coalesce(EXCLUDED.offer_available, visit_offers.offer_available),
                offer_checked_at = coalesce(EXCLUDED.offer_checked_at, visit_offers.offer_checked_at),
                offer_description = EXCLUDED.offer_description,
                offer_details = EXCLUDED.offer_details,
                event_details = EXCLUDED.event_details,
                manager_details = EXCLUDED.manager_details,
                seller_details = EXCLUDED.seller_details
              WHERE visit_offers.offer_available IS NOT FALSE
        `);
      }

      // 3.4. Determinismo Temporal LGPD (Consentimentos)
      if (payload.consents && payload.consents.length > 0) {
        for (const c of payload.consents) {
          const acceptedValue = c.accepted === true || c.acceptedConsents === true;
          const acceptedAt = c.accepted_at || c.acceptedConsents_at || new Date().toISOString();

          pendingWrites.push(t`
            INSERT INTO visit_consents (
              visit_id, visit_update_id, consent_id, accepted, accepted_at, target_url, entity_id, 
              name, email, document, phone, birth_date, gender, entity_details, 
              ip_address, country, state, city, user_agent, device_type, 
              operating_system, origin_details, page_snapshot, raw_payload
            ) VALUES (
              ${visitId}, ${visitUpdateId}, ${c.consent_id}, ${acceptedValue}, ${acceptedAt}, 
              ${(targetUrl || "").split('?')[0]}, ${payload.entity?.entity_id || null}, 
              ${payload.entity?.name || null}, ${payload.entity?.email || null}, ${payload.entity?.document || null}, 
              ${payload.entity?.phone || null}, ${payload.entity?.birth_date || null}, ${payload.entity?.gender || null}, 
              ${payload.entity ?? null}::jsonb, ${origin?.ip_address || null}, ${origin?.country || null}, 
              ${origin?.state || null}, ${origin?.city || null}, ${origin?.user_agent || null}, ${origin?.device_type || null}, 
              ${origin?.operating_system || null}, ${origin ?? null}::jsonb, 
              ${{ branding: payload.page_configs, consents_rendered: payload.consent_configs, legal_text: c.legal_text_snapshot }}::jsonb, 
              ${stripSecrets(payload)}::jsonb
            )
            ON CONFLICT ON CONSTRAINT visit_consents_update_consent_unique DO UPDATE SET
              accepted = EXCLUDED.accepted,
              accepted_at = EXCLUDED.accepted_at,
              page_snapshot = EXCLUDED.page_snapshot,
              raw_payload = EXCLUDED.raw_payload,
              updated_at = EXCLUDED.created_at
          `);
        }
      }

      // ✨ Dispara todas as escritas filhas SIMULTANEAMENTE (Pipelining)
      if (pendingWrites.length > 0) {
        await Promise.all(pendingWrites);
      }

      return { visitId, visitUpdateId };
    });
  } catch (error) {
    debugLog("[FATAL] Erro na persistência atômica da visita:", error);
    throw error; // Repassa o erro para o Orquestrador lidar com o HTTP Status
  }
}

/**
 * ✨ [ZERO-TRUST OLAP SYNC]
 * Sincroniza os dados hidratados da oferta no banco durante requisições GET (Background).
 * Garante que nosso Data Lake reflita eventuais mutações (como preço atualizado)
 * ocorridas no Upstream (Superbid) após a criação da visita, sem onerar o TTI do front.
 */
export async function syncHydratedOffer(
  sql: typeof Database, visitId: string, visitUpdateId: string,
  offer: HydratedContext["trustedOffer"], event: HydratedContext["trustedEvent"],
  manager: HydratedContext["trustedManager"], seller: HydratedContext["trustedSeller"],
): Promise<void> {
  if (!offer?.offer_id) return;
  try {
    await sql`
      UPDATE visit_offers 
      SET offer_value = ${offer.offer_value}, offer_description = ${offer.offer_description}, offer_details = ${offer}::jsonb,
          offer_available = coalesce(${offerAvailableOf(offer)}::boolean, offer_available),
          offer_checked_at = case when ${offerAvailableOf(offer)}::boolean is null then offer_checked_at else now() end,
          event_details = ${event ?? null}::jsonb, manager_details = ${manager ?? null}::jsonb, seller_details = ${seller ?? null}::jsonb
      WHERE visit_id = ${visitId} AND visit_update_id = ${visitUpdateId} AND offer_id = ${offer.offer_id}
        AND offer_available IS NOT FALSE
    `;
    debugLog(`[Persist] Oferta ${offer.offer_id} sincronizada via GET no background.`);
  } catch (error) {
    debugLog("[FATAL] Erro ao sincronizar oferta via GET:", error);
  }
}