/**
 * @fileoverview Chaves da Supabase — lê a chave secreta e a pública (formato novo) nas Edge Functions
 * @path supabase/functions/_shared/supabase-keys.ts
 *
 * @description Chaves de API da Supabase usadas pelas Edge Functions (formato novo) [2026-12-17].
 *
 * A Supabase coloca sozinha, em toda Edge Function, dois secrets com as chaves novas:
 * - `SUPABASE_SECRET_KEYS`: JSON com as chaves secretas (`sb_secret_...`). Acesso total ao
 *   banco pela API (ignora o RLS). Substitui a antiga `SUPABASE_SERVICE_ROLE_KEY`.
 * - `SUPABASE_PUBLISHABLE_KEYS`: JSON com as chaves públicas (`sb_publishable_...`). Usada só
 *   para conferir o login do Supabase Auth (`auth.getUser`) e como `apikey` nas chamadas entre
 *   funções. Substitui a antiga `SUPABASE_ANON_KEY`.
 * Em cada JSON usamos a chave `"default"` (a que a Supabase cria em todo projeto).
 * As antigas (`SUPABASE_SERVICE_ROLE_KEY` e `SUPABASE_ANON_KEY`) foram descontinuadas pela
 * Supabase (desligamento previsto para o início de 2027) e não são lidas aqui: sem a chave nova,
 * a função falha com erro claro (sem cair na antiga).
 *
 * Não precisa cadastrar nada: os dois secrets já existem em todo projeto. As chaves ficam no
 * painel em Settings → API Keys.
 * Nunca registrar o valor em log nem enviar ao navegador (a secreta ignora o RLS).
 * A chave nova não é JWT: entre funções vai no cabeçalho `apikey`, nunca como `Authorization: Bearer`.
 *
 * Histórico:
 * - 25/12/2026: descrição e caminho do arquivo no cabeçalho (v111). Nada muda no funcionamento.
 */

/** Nome do secret com as chaves secretas (JSON). */
export const SUPABASE_SECRET_KEYS_NAME = "SUPABASE_SECRET_KEYS";
/** Nome do secret com as chaves públicas (JSON). */
export const SUPABASE_PUBLISHABLE_KEYS_NAME = "SUPABASE_PUBLISHABLE_KEYS";

/** Lê a chave `"default"` do JSON do secret `name` e confere o prefixo. Erro nunca leva o valor. */
function readDefaultKey(name: string, prefix: string): string {
  const raw = Deno.env.get(name);
  if (!raw || raw.trim().length === 0) throw new Error(`Secret ${name} ausente.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Secret ${name} não é um JSON válido.`);
  }
  const value = (parsed as Record<string, unknown> | null)?.["default"];
  if (typeof value !== "string" || !value.startsWith(prefix)) {
    throw new Error(`Secret ${name} sem a chave "default" no formato ${prefix}.`);
  }
  return value;
}

/** Chave secreta (`sb_secret_...`): acesso total pela API. Lança erro se faltar. */
export function getSupabaseSecretKey(): string {
  return readDefaultKey(SUPABASE_SECRET_KEYS_NAME, "sb_secret_");
}

/** Chave pública (`sb_publishable_...`): conferir login e `apikey` entre funções. Lança erro se faltar. */
export function getSupabasePublishableKey(): string {
  return readDefaultKey(SUPABASE_PUBLISHABLE_KEYS_NAME, "sb_publishable_");
}
