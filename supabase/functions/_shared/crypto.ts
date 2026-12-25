/**
 * @fileoverview Assinatura HMAC SHA-256 dos avisos dos parceiros
 * @path supabase/functions/_shared/crypto.ts
 *
 * Com o mesmo texto e o mesmo segredo, a assinatura é sempre a mesma: quem recebe refaz a conta e compara.
 *
 * Usado por: financial-gateway/fandi-service.ts (assina o endereço de retorno enviado à Fandi) e
 * financial-gateway-webhook (confere a volta da Fandi e os avisos da FlowCredi). A comparação fica em quem chama.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

/**
 * Gera uma assinatura HMAC SHA-256 irreversível para validar webhooks.
 * Utiliza a API nativa Web Crypto (Zero dependências).
 */
export async function generateSignature(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  
  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );

  // Converte o buffer para uma string hexadecimal
  const hashArray = Array.from(new Uint8Array(signatureBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}