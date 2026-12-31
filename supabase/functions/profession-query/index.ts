/**
 * @fileoverview Edge Function: PROFESSION-QUERY — profissões sugeridas no Car Equity (campo Profissão do passo Sua renda)
 * @path supabase/functions/profession-query/index.ts
 *
 * Devolve a lista inteira das profissões ativas, com os sinônimos: a busca a cada letra é feita na tela, sem nova
 * chamada. A lista vem da CBO (Ministério do Trabalho) e do que foi cadastrado à mão na tela Profissões do backoffice.
 * O que o cliente escreve não chega aqui e não entra na lista.
 *
 * Mesma segurança da `sbx-offer-query`: GET, sessão validada pelo wrapper (`withSecurity`, `authMode: session`,
 * cabeçalhos obrigatórios) e 10 chamadas por minuto por IP (`registry.ts`). Não recebe parâmetro.
 *
 * Respostas: 200 `{ success, professions: [{ name, synonyms, is_featured }] }`, na ordem da RPC (as que aparecem
 * primeiro e depois por nome) · 401 `UNAUTHORIZED` · 500 `database_error`. Sem a lista, a tela aceita o texto do cliente.
 *
 * =========================================================================
 * [BANCO] a tabela profession_types não é lida direto: só pela RPC abaixo
 * A tabela e as RPCs do backoffice estão no topo de src/routes/backoffice.professions.lazy.tsx.
 * =========================================================================
 * create or replace function public.get_profession_types()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * begin
 *   return coalesce((
 *     select jsonb_agg(jsonb_build_object('name', p.name, 'synonyms', p.synonyms, 'is_featured', p.is_featured)
 *                      order by p.is_featured desc, p.name)
 *       from public.profession_types p
 *      where p.is_active), '[]'::jsonb);
 * end;
 * $function$;
 *
 * revoke execute on function public.get_profession_types() from public, anon, authenticated, service_role;
 * grant execute on function public.get_profession_types() to db_edge_worker;
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-profession-query` passa a se chamar `profession-query` (v214).
 * - 30/12/2026: criação (v209).
 */

import { serve } from "../_shared/deps/http.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { logError } from "../_shared/logger.ts";

serve(
  withSecurity("profession-query", async (_req: Request, ctx?: RequestContext) => {
    try {
      if (!ctx?.auth?.user_id) return { status: 401, data: { success: false, code: "UNAUTHORIZED" } };
      const [row] = await sql`select public.get_profession_types() as professions`;
      return { status: 200, data: { success: true, professions: row?.professions ?? [] } };
    } catch (err) {
      logError("profession-query", err);
      return { status: 500, data: { success: false, code: "database_error" } };
    }
  }),
);
