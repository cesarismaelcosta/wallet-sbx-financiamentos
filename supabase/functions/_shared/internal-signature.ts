/**
 * @fileoverview Assinatura interna — assina e confere chamadas de uma Edge Function para outra
 * @path supabase/functions/_shared/internal-signature.ts
 *
 * @description Assinatura de chamadas internas entre Edge Functions (function -> function).
 *
 * Usa a mesma chave das outras assinaturas internas (`SIGNING_SECRET`, ver `signing-secret.ts`),
 * com um prefixo por uso (escopo) para uma assinatura nunca valer como outra:
 * - `notify:` — `notification-dispatcher` -> `notification-gateway` [2026-12-17].
 *
 * Mensagem assinada (HMAC-SHA256): `<escopo>:v1|<timestamp>|<sha256 do corpo>`.
 * - O corpo entra na assinatura: uma chamada capturada não serve com outro conteúdo.
 * - Validade de 60 s (mesma folga do IP assinado em `client-ip.ts`).
 * Cabeçalhos: `x-internal-ts` e `x-internal-sig`. Nenhum segredo trafega.
 * Nunca registrar a assinatura nem a chave em log.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho completo e comentários nas funções que não tinham (v111). Nada muda no funcionamento.
 */

import { getSigningSecret } from "./signing-secret.ts";

/** Usos permitidos. Cada um vira o prefixo da mensagem assinada. */
export type InternalScope = "notify";

const VERSION = "v1";
const TOLERANCE_SECONDS = 60;

/** Bytes em texto hexadecimal, o formato em que a assinatura vai no cabeçalho. */
function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Resumo SHA-256 do corpo. É ele que entra na mensagem assinada, no lugar do corpo inteiro. */
async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/**
 * Assina a mensagem com o `SIGNING_SECRET` (HMAC-SHA256).
 * Sem o secret, devolve `null`: quem envia para com erro e quem recebe recusa a chamada.
 */
async function hmacHex(message: string): Promise<string | null> {
  const secret = getSigningSecret();
  if (!secret) return null;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

/**
 * Compara as duas assinaturas até o fim, sem parar na primeira diferença: o tempo de resposta
 * não ajuda ninguém a adivinhar a assinatura certa.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Monta a mensagem assinada. Quem envia e quem recebe usam esta mesma função, para o formato nunca divergir. */
async function messageFor(scope: InternalScope, ts: string, body: string): Promise<string> {
  return `${scope}:${VERSION}|${ts}|${await sha256Hex(body)}`;
}

/**
 * Cabeçalhos a anexar na chamada interna. `body` deve ser exatamente o texto enviado.
 * @throws se o `SIGNING_SECRET` não estiver configurado (nunca chama sem assinatura).
 */
export async function signInternalCall(scope: InternalScope, body: string): Promise<Record<string, string>> {
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = await hmacHex(await messageFor(scope, ts, body));
  if (!sig) throw new Error("MISSING_SIGNING_SECRET: a chamada interna exige o secret SIGNING_SECRET.");
  return { "x-internal-ts": ts, "x-internal-sig": sig };
}

/** `true` só se a assinatura for deste escopo, do corpo recebido (`rawBody`) e recente. */
export async function verifyInternalCall(req: Request, scope: InternalScope, rawBody: string): Promise<boolean> {
  const ts = req.headers.get("x-internal-ts");
  const sig = req.headers.get("x-internal-sig");
  if (!ts || !sig || !/^\d+$/.test(ts)) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(ts)) > TOLERANCE_SECONDS) return false;

  const expected = await hmacHex(await messageFor(scope, ts, rawBody));
  return Boolean(expected) && timingSafeEqual(expected as string, sig);
}
