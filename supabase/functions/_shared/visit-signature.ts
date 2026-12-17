/**
 * @fileoverview Assinatura da visita anônima (`visit_sig`)
 * @path supabase/functions/_shared/visit-signature.ts
 *
 * A visita aberta sem login (`public-gateway ?action=visit`) recebe uma assinatura curta do
 * `visit_id`, que vai na URL junto com os ids (`visit_sig`). Só quem tem essa assinatura (quem
 * abriu a visita) consegue:
 * - continuar a visita anônima pela `public-gateway` (visita e "Entrar");
 * - virar dono dela no login (`sbx-auth`, que lê a assinatura no destino do `handoff_token`).
 * Um link com só o `visit_id` não serve para continuar nem para adotar a visita de outra pessoa.
 *
 * Chave: `SIGNING_SECRET` (antes `JWT_SECRET`; a mesma do token de sessão e do handoff, ver
 * `signing-secret.ts`), com o prefixo fixo `visit:` na
 * mensagem, para a assinatura da visita nunca valer como outro tipo de assinatura.
 * Formato: HMAC-SHA256, primeiros 16 bytes em base64url (22 caracteres).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { getSigningSecret } from "./signing-secret.ts";

// ============================================================================
// CHAVE
// ============================================================================

/** Prefixo da mensagem assinada: separa a assinatura da visita das outras feitas com a mesma chave. */
const VISIT_SIGNATURE_PREFIX = "visit:";

/** Bytes do HMAC usados na assinatura (16 bytes = 22 caracteres em base64url). */
const SIGNATURE_BYTES = 16;

let signingKeyPromise: Promise<CryptoKey> | null = null;

/** Chave HMAC importada uma vez por instância, a partir da `SIGNING_SECRET`. */
function signingKey(): Promise<CryptoKey> {
  if (!signingKeyPromise) {
    const secret = getSigningSecret();
    if (!secret) {
      throw new Error("MISSING_SIGNING_SECRET: a assinatura da visita exige o secret SIGNING_SECRET.");
    }
    signingKeyPromise = crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
  }
  return signingKeyPromise;
}

/** Bytes em base64url, sem `=`. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ============================================================================
// ASSINAR E CONFERIR
// ============================================================================

/** Assinatura do `visit_id` (vai na URL como `visit_sig`). */
export async function signVisitId(visitId: string): Promise<string> {
  const mac = await crypto.subtle.sign(
    "HMAC",
    await signingKey(),
    new TextEncoder().encode(`${VISIT_SIGNATURE_PREFIX}${visitId}`),
  );
  return toBase64Url(new Uint8Array(mac).slice(0, SIGNATURE_BYTES));
}

/**
 * A assinatura confere com o `visit_id`. Comparação em tempo constante; qualquer valor ausente
 * ou malformado devolve `false`.
 */
export async function verifyVisitSignature(
  visitId: string | null | undefined,
  signature: string | null | undefined,
): Promise<boolean> {
  if (!visitId || !signature || typeof signature !== "string" || signature.length > 64) return false;
  const expected = await signVisitId(visitId);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
