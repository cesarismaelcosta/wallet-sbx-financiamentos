/**
 * @fileoverview Número do lote e da oferta em texto, igual nos e-mails e nas mensagens do WhatsApp
 * @path supabase/functions/_shared/lot-text.ts
 *
 * O lote (`lot_number`) é o número que o cliente vê no leilão e na tela; a oferta (`offer_id`) é o número da Superbid, o do
 * endereço da página. Os dois aparecem com o próprio nome: "Lote 123 · Oferta 5146871", como em Minhas simulações.
 *
 * Quem usa: os e-mails de simulação e as mensagens do WhatsApp da `financial-gateway` e, no site, `ButtonWhatsApp` e
 * `flowcredi/whatsapp-message.ts`. Fica em `_shared` porque o site também lê daqui (como `allowed-domains.ts`): nada de `Deno`.
 *
 * Histórico:
 * - 28/12/2026: criado; antes o número da oferta aparecia com o nome de lote (v171).
 */

/** Números da oferta; o que não veio fica fora do texto. */
export type LotNumbers = { lot_number?: string | number | null; offer_id?: string | number | null } | null | undefined;

/** "Lote 123 · Oferta 5146871"; sem o lote, "Oferta 5146871"; sem nenhum dos dois, vazio. */
export function lotText(offer: LotNumbers): string {
  return [offer?.lot_number ? `Lote ${offer.lot_number}` : "", offer?.offer_id ? `Oferta ${offer.offer_id}` : ""].filter(Boolean).join(" · ");
}

/** Linha "Lote:" do e-mail, sem repetir a palavra: "123 · Oferta 5146871 | Apartamento". Sem número nem descrição, vazio. */
export function lotLine(offer: (LotNumbers & { offer_description?: string | null }) | null | undefined, separator = " | "): string {
  return [lotText(offer).replace(/^Lote /, ""), offer?.offer_description || ""].filter(Boolean).join(separator);
}
