/**
 * @fileoverview Trava do ambiente da Superbid no servidor (secret `ENVIRONMENT`)
 * @path supabase/functions/_shared/sbx-environment.ts
 *
 * @description Diz se este servidor aceita login de produção, de staging ou dos dois:
 * - `ENVIRONMENT` não criada (dev e homologação): vale o ambiente que o site pede;
 * - `ENVIRONMENT=production` (produção): só produção, não importa o que o site pede;
 * - `ENVIRONMENT=staging`: só staging.
 *
 * Maiúsculas e espaços não fazem diferença. Valor desconhecido (`prod`, `stage`) vale `production`, para um erro de digitação
 * não abrir o staging.
 *
 * Quem usa: `jwt.ts` (cria e lê o login do cliente, então vale para toda função com sessão), `public-gateway` (home e
 * ofertas sem login) e `screening-financing` (Webdesk). Não vale para os parceiros: o ambiente deles vem da rota.
 *
 * Histórico:
 * - 30/12/2026: criado (v212).
 */

/** Ambiente da Superbid. */
export type SbxEnvironment = "production" | "staging";

/** Nome da secret que fixa o ambiente. */
export const ENVIRONMENT_SECRET_NAME = "ENVIRONMENT";

/** Ambiente fixado pela secret, ou `null` quando ela não existe (aceita os dois). */
export function fixedEnvironment(): SbxEnvironment | null {
  const value = (Deno.env.get(ENVIRONMENT_SECRET_NAME) ?? "").trim().toLowerCase();
  if (!value) return null;
  return value === "staging" ? "staging" : "production";
}

/** Este servidor aceita o ambiente informado? Sem a secret, aceita os dois. */
export function isEnvironmentAllowed(environment: SbxEnvironment): boolean {
  const fixed = fixedEnvironment();
  return fixed === null || fixed === environment;
}
