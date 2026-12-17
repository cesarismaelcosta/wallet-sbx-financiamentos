/**
 * @file _shared/signing-secret.ts
 * @description Chave única das assinaturas internas das Edge Functions.
 *
 * Uma chave só, com um prefixo (domínio) diferente para cada uso, para uma assinatura nunca valer
 * como outra:
 * - token de sessão do cliente (`jwt.ts`, HS256);
 * - destino do login e perfil entre funções (`s2s.ts`, HS256);
 * - visita anônima (`visit-signature.ts`, prefixo `visit:`);
 * - IP do usuário entre funções (`client-ip.ts`, prefixo `client-ip:v1`).
 *
 * Nome: `SIGNING_SECRET` [2026-12-17]. Antes se chamava `JWT_SECRET` (nome ruim: não assina só
 * JWT). Troca direta, sem ler o nome antigo: o `SIGNING_SECRET` precisa estar cadastrado em cada
 * ambiente ANTES de publicar as funções, com o MESMO valor do antigo `JWT_SECRET` (valor diferente
 * desloga todo mundo e invalida as visitas anônimas em andamento). Sem ele, `s2s.ts` derruba a
 * função no boot (fail-closed). Depois de publicado e conferido, apagar o `JWT_SECRET`.
 * Nunca registrar o valor em log.
 */

/** Nome do secret das assinaturas internas. */
export const SIGNING_SECRET_NAME = "SIGNING_SECRET";

/** Valor da chave de assinatura (`SIGNING_SECRET`); ausente ou vazio vira `null`. */
export function getSigningSecret(): string | null {
  const value = Deno.env.get(SIGNING_SECRET_NAME);
  return value && value.trim().length > 0 ? value : null;
}
