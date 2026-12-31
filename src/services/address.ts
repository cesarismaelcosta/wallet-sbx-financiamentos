/**
 * @fileoverview Chamada à Edge Function `address-query` (CEP, endereço e cidades)
 * @path src/services/address.ts
 *
 * O navegador não fala com o ViaCEP nem com o IBGE: a função consulta, protege com a sessão e registra a falha. Usado por
 * `viacep.ts` e `ibge.ts`, que continuam sendo o que as telas chamam.
 * É POST para o CEP e a rua não ficarem no endereço da chamada. Falha, sessão vencida ou mais de 8 segundos: rejeita, e a tela
 * libera o preenchimento à mão. Não dispara `session_expired`: é só uma ajuda e não pode tirar o cliente da tela.
 *
 * Histórico:
 * - 31/12/2026: criação (v216).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { authHeaders, fetchOptions } from "@/services/session";
import { publicKeyHeaders } from "@/lib/supabase-public-key";

/** Espera da tela. A função desiste antes (5 segundos no ViaCEP, 6 no IBGE) e responde a falha. */
const TIMEOUT_MS = 8000;

/** Pedido à função: a ação e os dados dela. */
export type AddressRequest =
  | { action: "cep"; cep: string }
  | { action: "address"; uf: string; city: string; street: string }
  | { action: "cities"; uf: string };

/** Faz o pedido e devolve a resposta. */
export async function requestAddress<T>(request: AddressRequest): Promise<T> {
  const currentUrl = window.location.href;
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/address-query`, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...fetchOptions,
    headers: {
      ...publicKeyHeaders(),
      "Content-Type": "application/json",
      Accept: "application/json",
      ...authHeaders(),
      "x-original-url": currentUrl,
      "x-auth-fallback-url": `/accounts/signin?redirect_uri=${encodeURIComponent(currentUrl)}`,
    },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}
