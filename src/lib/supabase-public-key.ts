/**
 * @fileoverview Chave pública do Supabase — ponto único de leitura no front
 * @path src/lib/supabase-public-key.ts
 *
 * Lê a chave publishable do projeto (`sb_publishable_...`) de `VITE_SUPABASE_SB_PUBLISHABLE_KEY`.
 * Nome próprio porque o Lovable injeta `VITE_SUPABASE_PUBLISHABLE_KEY` e `VITE_SUPABASE_ANON_KEY`
 * com a chave anon antiga (JWT, descontinuada pelo Supabase) por cima do `.env`.
 * A chave é pública e não é sessão: a sessão do hub vai em `x-session-token`/cookie e a do
 * backoffice no token do Supabase Auth.
 */

/** Chave publishable do projeto (vazia se o `.env` não tiver a variável). */
export const SUPABASE_PUBLIC_KEY: string = import.meta.env.VITE_SUPABASE_SB_PUBLISHABLE_KEY ?? "";

/**
 * Cabeçalhos com a chave pública para as chamadas às Edge Functions.
 * `apikey` é o cabeçalho padrão do Supabase para a chave. O `Authorization: Bearer` continua
 * porque as funções do hub têm a conferência de JWT da plataforma ligada, que exige algo nele;
 * o `_shared/auth.ts` ignora a chave pública nesse cabeçalho (não é sessão).
 */
export function publicKeyHeaders(): Record<string, string> {
  return { apikey: SUPABASE_PUBLIC_KEY, Authorization: `Bearer ${SUPABASE_PUBLIC_KEY}` };
}
