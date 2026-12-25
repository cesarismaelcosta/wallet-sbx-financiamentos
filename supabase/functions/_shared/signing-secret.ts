/**
 * @fileoverview Chave de assinatura — lê o secret `SIGNING_SECRET`, usado nas assinaturas internas
 * @path supabase/functions/_shared/signing-secret.ts
 *
 * @description Chave única das assinaturas internas das Edge Functions.
 *
 * Uma chave só, com um prefixo (domínio) diferente para cada uso, para uma assinatura nunca valer
 * como outra:
 * - token de sessão do cliente (`jwt.ts`, HS256);
 * - destino do login e perfil entre funções (`s2s.ts`, HS256);
 * - visita anônima (`visit-signature.ts`, prefixo `visit:`);
 * - IP do usuário entre funções (`client-ip.ts`, prefixo `client-ip:v1`).
 *
 * O `SIGNING_SECRET` precisa estar cadastrado nos secrets das Edge Functions de cada ambiente
 * ANTES de publicar as funções: sem ele, `s2s.ts` derruba a função no boot (fail-closed).
 * Trocar o valor desloga todo mundo e invalida as visitas anônimas em andamento.
 * Nunca registrar o valor em log.
 *
 * Histórico:
 * - 25/12/2026: descrição e caminho do arquivo no cabeçalho (v111). Nada muda no funcionamento.
 */

/** Nome do secret das assinaturas internas. */
export const SIGNING_SECRET_NAME = "SIGNING_SECRET";

/** Valor da chave de assinatura (`SIGNING_SECRET`); ausente ou vazio vira `null`. */
export function getSigningSecret(): string | null {
  const value = Deno.env.get(SIGNING_SECRET_NAME);
  return value && value.trim().length > 0 ? value : null;
}
