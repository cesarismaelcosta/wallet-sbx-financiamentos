/**
 * @fileoverview Assinatura dos jobs do cron (HMAC, sem segredo em texto)
 * @path supabase/functions/_shared/hmac.ts
 * @module _shared/hmac
 *
 * ============================================================================
 * [ARQUITETURA & MOTIVAÇÃO]
 * ============================================================================
 * Autentica chamadores que não têm sessão de usuário nem podem carregar um
 * segredo em texto no lugar de origem da chamada (ex: um job do `pg_cron`,
 * cujo comando SQL fica visível para qualquer um com acesso ao SQL Editor
 * via `select * from cron.job`).
 *
 * Uma chave só para todos os jobs [2026-12-17]: `CRON_SIGNING_SECRET` nos
 * Secrets das Edge Functions e o MESMO valor no Vault como
 * `cron_signing_secret` (Vault e Secrets são cofres separados; o cron lê o
 * Vault, a função lê o Secret). Fica separada do `SIGNING_SECRET` de
 * propósito: ela precisa estar no Vault, e o `SIGNING_SECRET` assina as
 * sessões dos clientes.
 *
 * O chamador assina `cron:v1|<nome-da-função>|<timestamp>` (HMAC-SHA256, hex)
 * e manda só `x-timestamp` e `x-signature`; o segredo nunca trafega. O nome
 * da função entra na assinatura para que a assinatura feita para um job não
 * sirva em outra função. A função recalcula, compara em tempo constante e
 * rejeita carimbos fora da janela de validade (proteção contra replay).
 * O corpo da chamada não é assinado.
 *
 * No SQL do cron (pgcrypto), com o segredo lido do Vault:
 *   encode(hmac('cron:v1|<nome-da-função>|' || p.ts, p.secret, 'sha256'), 'hex')
 *
 * Quem usa: `notification-dispatcher`, `log-access` e `screening-daily`
 * (pelo wrapper `withSecurity`, `requiresHmac` em `registry.ts`), e a
 * continuação do screening (`signCronCall` em `screening-run.ts`).
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo no cabeçalho (v111). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @version 2.0.0
 */

/** Nome do Secret das Edge Functions (no Vault: `cron_signing_secret`). */
export const CRON_SIGNING_SECRET_NAME = "CRON_SIGNING_SECRET";

/** Texto assinado: prefixo, versão, função de destino e hora. */
function cronMessage(functionName: string, timestamp: string): string {
  return `cron:v1|${functionName}|${timestamp}`;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * @function signCronCall
 * @description Headers `x-timestamp` e `x-signature` para uma função chamar outra
 * que exige `requiresHmac` (ex: a continuação do screening). `null` sem a chave.
 */
export async function signCronCall(functionName: string): Promise<Record<string, string> | null> {
  const secret = Deno.env.get(CRON_SIGNING_SECRET_NAME);
  if (!secret) return null;
  const timestamp = String(Math.floor(Date.now() / 1000));
  return { "x-timestamp": timestamp, "x-signature": await hmacHex(secret, cronMessage(functionName, timestamp)) };
}

/**
 * @function verifyHmacSignature
 * @description Valida os headers `x-timestamp` e `x-signature` de uma requisição
 * contra o segredo indicado por `secretEnvVar`, para a função `functionName`,
 * dentro de uma janela de validade.
 *
 * @param {Request} req - Requisição recebida pela Edge Function.
 * @param {string} secretEnvVar - Nome da variável de ambiente com o segredo HMAC.
 * @param {string} functionName - Nome da função que recebe a chamada (entra na assinatura).
 * @param {number} [toleranceSeconds=15] - Janela máxima de aceitação do timestamp,
 *   em segundos, para mitigar ataques de replay.
 * @returns {Promise<boolean>} `true` se a assinatura for válida e dentro da janela.
 */
export async function verifyHmacSignature(
  req: Request,
  secretEnvVar: string,
  functionName: string,
  toleranceSeconds = 15, // 15 s (2026-12-05): menos tempo para repetir uma chamada capturada
): Promise<boolean> {
  const timestamp = req.headers.get("x-timestamp");
  const signature = req.headers.get("x-signature");
  const secret = Deno.env.get(secretEnvVar);

  if (!timestamp || !signature || !secret) return false;

  // Janela de validade: rejeita timestamps velhos ou "do futuro" (clock drift suspeito)
  const now = Math.floor(Date.now() / 1000);
  if (!/^\d+$/.test(timestamp) || Math.abs(now - Number(timestamp)) > toleranceSeconds) return false;

  const expectedHex = await hmacHex(secret, cronMessage(functionName, timestamp));

  // Comparação em tempo constante (mesmo padrão do safeCompare em server.ts)
  if (expectedHex.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= expectedHex.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return diff === 0;
}
