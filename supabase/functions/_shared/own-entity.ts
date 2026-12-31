/**
 * @fileoverview Cadastro da própria pessoa logada, lido da última visita dela
 * @path supabase/functions/_shared/own-entity.ts
 *
 * No login por cookie, a pessoa já está logada em qualquer aba nova, mas a aba nova não tem visita. O cadastro vem da
 * Superbid só no login; aqui ele é lido da visita mais recente da própria pessoa, para a visita nova nascer com dono.
 *
 * Usado por `orchestrator` (segunda aba, acima) e `orchestrator-configs` (se a pessoa é PF ou PJ, para os botões da home).
 *
 * Segurança: o código do usuário e o login saem do token assinado, nunca da tela, e os dois têm de bater com o cadastro
 * gravado. Só o código não basta: homologação e produção da Superbid podem repetir o mesmo número para pessoas diferentes.
 *
 * Banco: leitura de `visits` e `visit_entities` pelo `db_edge_worker`. A sessão dura 2 horas; a busca olha o último dia
 * (índice `idx_visits_created_at`). Sem visita nesse prazo, devolve null e a pessoa vai para o login.
 *
 * Histórico:
 * - 31/12/2026: sai de `orchestrator/` para `_shared/`; usado também pela `orchestrator-configs` (v221).
 * - 30/12/2026: criação (v211).
 */

import type { sql as Database } from "./db.ts";
import type { AuthContext } from "./auth.ts";
import type { S2SEntity } from "./s2s.ts";

/** Cadastro da pessoa da sessão, ou null. */
export async function findOwnEntity(sql: typeof Database, auth: AuthContext): Promise<S2SEntity | null> {
  if (!auth.user_id || !auth.login) return null;
  const [row] = await sql`
    SELECT e.entity_id, e.entity_type, e.name, e.document, e.phone, e.email, e.birth_date, e.gender, e.entity_details
      FROM visits v
      JOIN visit_entities e ON e.visit_id = v.id
     WHERE v.created_at > now() - interval '1 day'
       AND e.entity_id = ${auth.user_id}
       AND lower(e.entity_details->>'login') = lower(${auth.login})
     ORDER BY v.created_at DESC
     LIMIT 1`;
  if (!row) return null;
  const { entity_details, ...columns } = row;
  // `metadata` presente faz a hidratação levar o cadastro completo (endereço, filiação), e não só as colunas
  return { ...entity_details, ...columns, metadata: entity_details?.metadata ?? {} } as S2SEntity;
}
