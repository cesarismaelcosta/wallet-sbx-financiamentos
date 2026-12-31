/**
 * @fileoverview Cidades por UF (IBGE, pela Edge Function `address-query`)
 * @path src/services/ibge.ts
 *
 * Quem consulta o IBGE é a função (`supabase/functions/address-query`); a chamada está em `address.ts`.
 * Lista guardada em memória por UF (uma chamada por estado na sessão).
 * Falha ou demora: rejeita, e a tela libera o campo para digitar.
 *
 * Histórico:
 * - 31/12/2026: a consulta passa para a Edge Function `address-query` (v216). Nada muda na tela.
 */

import { requestAddress } from "@/services/address";

const cache = new Map<string, Promise<string[]>>();

/** Cidades do estado, em ordem alfabética. Sigla fora do formato: lista vazia, sem chamar. */
export function fetchCitiesByUf(uf: string): Promise<string[]> {
  const key = String(uf || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(key)) return Promise.resolve([]);
  const hit = cache.get(key);
  if (hit) return hit;

  const req = requestAddress<{ cities?: string[] }>({ action: "cities", uf: key })
    .then(({ cities }) => {
      if (!Array.isArray(cities)) throw new Error("IBGE: resposta inesperada");
      return cities;
    })
    .catch((err) => {
      cache.delete(key); // permite tentar de novo depois
      throw err;
    });
  cache.set(key, req);
  return req;
}

/** Comparação sem acento e sem diferenciar maiúsculas. */
export const normalizeCity = (s: string) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
