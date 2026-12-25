/**
 * @fileoverview Cliente do Supabase no navegador — login do backoffice e chamada das RPCs
 * @path src/integrations/supabase/client.ts
 *
 * Usa só a chave pública (lib/supabase-public-key.ts): quem limita o acesso são as permissões e as RPCs do banco.
 * Guarda e renova a sessão do Supabase Auth, que é a do backoffice e do Screening. O cliente da Superbid não usa esta
 * sessão: as jornadas falam com as Edge Functions (core/services/gateway.ts).
 * Traz também os tipos `RpcArgs` e `NullableRpcArgs`, usados nas chamadas das RPCs.
 *
 * Usado por: AuthContext, ScreeningAuthContext, telas do backoffice, relatórios e Screening.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { SUPABASE_PUBLIC_KEY } from "@/lib/supabase-public-key";

// O Vite injeta variáveis que começam com VITE_
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublicKey = SUPABASE_PUBLIC_KEY;

if (!supabaseUrl || !supabasePublicKey) {
  throw new Error("Variáveis de ambiente do Supabase não encontradas. Verifique seu arquivo .env");
}

export const supabase = createClient<Database>(supabaseUrl, supabasePublicKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});
/**
 * Argumentos de uma função do banco. Os filtros opcionais são enviados como null
 * (o Postgres trata null como "sem filtro"); o tipo gerado só aceita "sem valor",
 * por isso as chamadas convertem o objeto para este tipo.
 */
export type RpcArgs<F extends keyof Database["public"]["Functions"]> = Database["public"]["Functions"][F]["Args"];

/** Os mesmos argumentos aceitando null (usado com `satisfies` para conferir os nomes antes da conversão). */
export type NullableRpcArgs<F extends keyof Database["public"]["Functions"]> = {
  [K in keyof RpcArgs<F>]?: RpcArgs<F>[K] | null;
};
