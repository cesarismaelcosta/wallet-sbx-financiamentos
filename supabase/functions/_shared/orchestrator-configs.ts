/**
 * @fileoverview Resolvedor Compartilhado de Configurações de Jornada
 * @path supabase/functions/_shared/orchestrator-configs.ts
 *
 * =========================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: SINGLE SOURCE OF BUSINESS RULES
 * =========================================================================
 * Antes da refatoração Zero-Trust, `rules` / `page_configs` / `consent_configs`
 * chegavam ao Financial Gateway DENTRO do payload do cliente. Com o `pickThin`
 * essas chaves passaram a ser (corretamente) descartadas — e o gateway ficaria
 * cego às regras de negócio.
 *
 * Este módulo extrai a lógica de prioridade que vivia duplicada dentro de
 * `orchestrator/index.ts` (`resolveDestination` e `resolveOrchestratorConfigs`)
 * e a expõe para QUALQUER edge function reconstruir a config server-side.
 *
 * [PRIORIDADE DE MATCH] (mais específico -> mais genérico):
 *   EVENT > SELLER > PRODUCT > SUBCATEGORY > CATEGORY
 * O perfil (PF/PJ) é derivado do `entity_type` confiável da hidratação.
 *
 * =========================================================================
 * 🚀 OTIMIZAÇÃO (v2.0.0): RESOLUÇÃO EM CONSULTA ÚNICA
 * =========================================================================
 * Versão anterior (1.0.0) percorria os 5 eixos de prioridade em um `for` que
 * fazia UM `.maybeSingle()` por eixo, sequencialmente — cada consulta esperava
 * a resposta da anterior antes de seguir para a próxima. Medido em produção
 * (logs reais de `orchestrator`/`financial-gateway`), esse custo chegava a
 * ~1.7s-2.3s no pior caso (quando o match só acontecia em CATEGORY).
 *
 * Nesta versão, os eixos com id válido são combinados em um único filtro OR
 * (`config_type.eq.X AND lookup_id.eq.Y`, um bloco por eixo) e o banco é
 * consultado UMA ÚNICA VEZ, trazendo todas as linhas candidatas de uma vez.
 * A ordem de prioridade EVENT > SELLER > PRODUCT > SUBCATEGORY > CATEGORY
 * continua sendo respeitada à risca — só que a escolha da linha vencedora
 * passa a ser feita em memória sobre o resultado já recebido, sem nova
 * ida ao banco. Nenhuma mudança de assinatura, contrato de retorno ou nos
 * chamadores desta função.
 *
 * Tabela `orchestrator_configs`: ninguém acessa direto, nem a chave secreta do Supabase; só por função do banco:
 *   revoke all on table public.orchestrator_configs from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [RPC] get_journey_routes: rotas ativas dos eixos pedidos, para o perfil PF ou PJ
 * -------------------------------------------------------------------------
 * create or replace function public.get_journey_routes(p_event_id bigint, p_seller_id bigint, p_product_id bigint, p_subcategory_id bigint, p_category_id bigint, p_entity_type text)
 *  returns jsonb
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select coalesce(jsonb_agg(jsonb_build_object(
 *            'id', c.id, 'config_type', c.config_type, 'lookup_id', c.lookup_id, 'page_url', c.page_url,
 *            'partner_id', c.partner_id, 'is_integrated', c.is_integrated, 'integration_method', c.integration_method,
 *            'integration_details', c.integration_details, 'rules', c.rules, 'consent_configs', c.consent_configs,
 *            'page_configs', c.page_configs, 'page_faqs', c.page_faqs) order by c.id), '[]'::jsonb)
 *     from public.orchestrator_configs c
 *    where c.is_active
 *      and c.entity_type in (p_entity_type, 'PF+PJ')
 *      and ((c.config_type = 'EVENT' and c.lookup_id = p_event_id)
 *        or (c.config_type = 'SELLER' and c.lookup_id = p_seller_id)
 *        or (c.config_type = 'PRODUCT' and c.lookup_id = p_product_id)
 *        or (c.config_type = 'SUBCATEGORY' and c.lookup_id = p_subcategory_id)
 *        or (c.config_type = 'CATEGORY' and c.lookup_id = p_category_id));
 * $function$;
 * revoke execute on function public.get_journey_routes(bigint, bigint, bigint, bigint, bigint, text) from public, anon, authenticated, service_role;
 * grant execute on function public.get_journey_routes(bigint, bigint, bigint, bigint, bigint, text) to db_edge_worker;
 *
 * Histórico:
 * - 31/12/2026: rotas lidas pela RPC `get_journey_routes`, com a conexão direta, e não mais na tabela com a chave secreta; quem chama não
 *   passa mais o cliente do Supabase. A escolha da rota não muda (v226).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: volta de comentário antigo que tinha saído, com a regra atual (v111). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @version 2.0.0
 */

import { debugLog } from "./logger.ts";
import { sql } from "./db.ts";
import type { IntegrationDetails, JourneyRules, PageConfigs } from "./types.ts";

/** Linha de orchestrator_configs devolvida pela consulta combinada. */
export type OrchestratorConfigRow = {
  id: number | null;
  config_type: string;
  lookup_id: number | string;
  page_url: string | null;
  partner_id: number | null;
  is_integrated: boolean | null;
  integration_method: string | null;
  integration_details: IntegrationDetails | null;
  rules: JourneyRules | null;
  consent_configs: Record<string, unknown> | unknown[] | null;
  page_configs: PageConfigs | null;
  page_faqs: Record<string, unknown> | unknown[] | null;
};

/** Espelha as colunas reais de `public.orchestrator_configs`. */
export interface ResolvedConfig {
  orchestrator_config_id: number | null;
  page_url: string | null;
  partner_id: number | null;
  is_integrated: boolean;
  integration_method: string | null;
  integration_details: IntegrationDetails;
  rules: JourneyRules;
  consent_configs: Record<string, unknown> | unknown[];
  page_configs: PageConfigs;
  page_faqs: Record<string, unknown> | unknown[];
  /** Qual eixo casou. Útil para auditoria e debug de roteamento. */
  matched_by: "EVENT" | "SELLER" | "PRODUCT" | "SUBCATEGORY" | "CATEGORY" | null;
}

const EMPTY_CONFIG: ResolvedConfig = {
  orchestrator_config_id: null,
  page_url: null,
  partner_id: null,
  is_integrated: false,
  integration_method: null,
  integration_details: {},
  rules: {},
  consent_configs: {},
  page_configs: {},
  page_faqs: {},
  matched_by: null,
};

/** Id de cada eixo da rota; eixo sem id não é procurado. */
export type JourneyRouteIds = Partial<Record<NonNullable<ResolvedConfig["matched_by"]>, number>>;

/**
 * Rotas ativas dos eixos pedidos, para o perfil dado ou para os dois (PF+PJ), pela função do banco `get_journey_routes`
 * (cabeçalho). Não escolhe: devolve todas as que batem. Lança se o banco falhar.
 */
export async function getJourneyRoutes(ids: JourneyRouteIds, profile: "PF" | "PJ"): Promise<OrchestratorConfigRow[]> {
  const [row] = (await sql`
    SELECT public.get_journey_routes(
      ${ids.EVENT ?? null}::bigint, ${ids.SELLER ?? null}::bigint, ${ids.PRODUCT ?? null}::bigint,
      ${ids.SUBCATEGORY ?? null}::bigint, ${ids.CATEGORY ?? null}::bigint, ${profile}) AS result`) as unknown as { result: OrchestratorConfigRow[] | null }[];
  return row?.result ?? [];
}

/**
 * O lote é de evento privado e a rota não aceita (`rules.allow_private_events === false`).
 * Sem a chave na rota, aceita (padrão `true`). `isPrivateEvent` vem do lote hidratado
 * (`event.is_private_event`, de `_shared/upstream-offer.ts`). Quem chama recusa como
 * oferta indisponível.
 */
export function isPrivateEventBlocked(rules: JourneyRules | null | undefined, isPrivateEvent: unknown): boolean {
  return isPrivateEvent === true && rules?.allow_private_events === false;
}

/**
 * @description Resolve a configuração ativa da jornada por ordem de especificidade.
 * NUNCA lança: devolve `EMPTY_CONFIG` quando não há match ou a consulta falha, deixando a decisão
 * de "bloquear ou seguir" para o chamador.
 */
export async function resolveOrchestratorConfigs(args: {
  eventId?: string | number | null;
  sellerId?: string | number | null;
  productId?: string | number | null;
  subcategoryId?: string | number | null;
  categoryId?: string | number | null;
  entityType?: "F" | "J" | "PF" | "PJ" | string | null;
}): Promise<ResolvedConfig> {
  const { eventId, sellerId, productId, subcategoryId, categoryId, entityType } = args;

  const currentProfile = entityType === "J" || entityType === "PJ" ? "PJ" : "PF";

  // Lista de eixos na ordem de prioridade de negócio (mais específico -> mais genérico).
  // Isso NÃO muda: é a mesma ordem EVENT > SELLER > PRODUCT > SUBCATEGORY > CATEGORY de sempre.
  const priorities: Array<{ type: ResolvedConfig["matched_by"]; id: unknown }> = [
    { type: "EVENT", id: eventId },
    { type: "SELLER", id: sellerId },
    { type: "PRODUCT", id: productId },
    { type: "SUBCATEGORY", id: subcategoryId },
    { type: "CATEGORY", id: categoryId },
  ];

  // 🚀 Em vez de filtrar "na hora" dentro do loop de rede, filtramos ANTES, uma vez só, em memória.
  // Isso dá a lista dos eixos que realmente vale a pena perguntar ao banco (ex: só PRODUCT e CATEGORY,
  // se os outros vieram null/undefined/inválidos no payload).
  const validPriorities = priorities
    .map((p) => ({ type: p.type, id: Number(p.id) }))
    .filter((p): p is { type: NonNullable<typeof p.type>; id: number } => Number.isFinite(p.id) && p.id > 0);

  // Caso nenhum eixo tenha vindo válido, nem vale a pena consultar o banco — sai rápido.
  if (validPriorities.length === 0) {
    debugLog("[Configs] Nenhum eixo válido informado para resolução.");
    return { ...EMPTY_CONFIG };
  }

  // 🚀 Em vez de UMA consulta por eixo dentro do loop, mandamos TODOS os eixos válidos de uma vez.
  // Exemplo real (product_id=8, category_id=11): { PRODUCT: 8, CATEGORY: 11 }.
  // A função do banco interpreta como: (PRODUCT=8) OR (CATEGORY=11).
  const ids: JourneyRouteIds = Object.fromEntries(validPriorities.map((p) => [p.type, p.id]));

  // 🚀 MUMA ÚNICA ida ao banco, trazendo de uma vez
  // TODAS as linhas que baterem em qualquer um dos eixos válidos.
  // Antes: até 5 chamadas `.maybeSingle()` sequenciais, uma esperando a outra.
  // Agora: 1 chamada, que pode devolver 0, 1 ou várias linhas.
  let rows: OrchestratorConfigRow[];
  try {
    rows = await getJourneyRoutes(ids, currentProfile);
  } catch (error) {
    // Erro de rede/consulta: mesmo tratamento de sempre (loga e devolve vazio,
    // já que essa função nunca lança exceção — quem chama decide o que fazer).
    debugLog(`[Configs][AVISO] Falha na query combinada: ${(error as Error).message}`);
    return { ...EMPTY_CONFIG };
  }

  // Banco não achou NADA que bata com nenhum dos eixos perguntados.
  if (rows.length === 0) {
    debugLog("[Configs] Nenhuma configuração ativa encontrada para o contexto informado.");
    return { ...EMPTY_CONFIG };
  }

  // 🚀 MUDANÇA 4: a escolha de "qual eixo vale" que antes definia a ORDEM DAS CHAMADAS de rede,
  // agora define a ORDEM DE BUSCA dentro da lista `rows` que já está na memória (sem rede nenhuma aqui).
  // Percorre EVENT -> SELLER -> PRODUCT -> SUBCATEGORY -> CATEGORY e usa a primeira que encontrar,
  // exatamente a mesma regra de prioridade de antes.
  for (const priority of validPriorities) {
    const match = rows.find(
      (r) => r.config_type === priority.type && Number(r.lookup_id) === priority.id
    );
    if (match) {
      debugLog(`✅ [Configs] Match via ${priority.type}(${priority.id}) | Perfil: ${currentProfile}`);

      // Montagem do retorno é idêntica à versão anterior, só troca `data` por `match`
      // (o nome da variável que guarda a linha vencedora).
      return {
        orchestrator_config_id: match.id ?? null,
        page_url: match.page_url ?? null,
        partner_id: match.partner_id ?? null,
        is_integrated: match.is_integrated ?? false,
        integration_method: match.integration_method ?? null,
        integration_details: match.integration_details ?? {},
        rules: match.rules ?? {},
        consent_configs: match.consent_configs ?? {},
        page_configs: match.page_configs ?? {},
        page_faqs: match.page_faqs ?? {},
        matched_by: priority.type,
      };
    }
  }

  // Caso raro: o banco devolveu linhas (porque bateram no OR), mas nenhuma delas
  // corresponde exatamente a um eixo da lista de prioridade (não deveria acontecer
  // na prática, já que o OR foi montado a partir dos próprios eixos válidos — mas
  // mantemos esse guard por segurança, espelhando o comportamento "nunca lança" da função).
  debugLog("[Configs] Candidatos encontrados, mas nenhum bateu na ordem de prioridade esperada.");
  return { ...EMPTY_CONFIG };
}
