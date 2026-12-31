/**
 * @fileoverview Edge Function: ADDRESS-QUERY — estado e cidade pelo CEP, CEP pelo endereço e cidades de um estado
 * @path supabase/functions/address-query/index.ts
 *
 * Usada no endereço do imóvel do Home Equity. O navegador não fala com o ViaCEP nem com o IBGE: só com esta função, que
 * consulta (`lookups.ts`) e registra a falha em simulation_events (`_shared/lookup-failures.ts`).
 *
 * Segurança: sessão validada pelo wrapper (`withSecurity`, `authMode: session`, cabeçalhos obrigatórios) e 30 chamadas por
 * minuto por IP (`registry.ts`). É POST, e não GET, para o CEP e a rua não ficarem no endereço da chamada nem no log. O pedido
 * é conferido antes de qualquer consulta: ação da lista, CEP com 8 números, estado entre os 27 e textos limpos, de 3 a 100
 * letras.
 *
 * Pedido (JSON) e resposta 200:
 * - `{ action: "cep", cep }` → `{ success, location: { uf, city } }`, ou `location: null` se o CEP não existe;
 * - `{ action: "address", uf, city, street }` → `{ success, addresses: [{ cep, street, complement, district, uf, city }] }`;
 * - `{ action: "cities", uf }` → `{ success, cities: [nome] }`.
 * Outras respostas: 400 `INVALID_REQUEST` · 401 `UNAUTHORIZED` · 502 `LOOKUP_FAILED` (a tela libera o preenchimento à mão).
 *
 * O que é gravado na falha: serviço, motivo e estado, quando há. Nunca o CEP, a cidade nem a rua.
 *
 * [BANCO] save_simulation_events: SQL completo no cabeçalho de `_shared/simulation-events.ts`.
 *
 * Histórico:
 * - 31/12/2026: criação (v216).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { serve } from "../_shared/deps/http.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { logError } from "../_shared/logger.ts";
import { lookupReason, recordLookupFailure } from "../_shared/lookup-failures.ts";
import { type AddressRequest, cepsByAddress, citiesByUf, locationByCep, parseRequest } from "./lookups.ts";

/** Faz a consulta pedida. */
async function lookup(request: AddressRequest): Promise<Record<string, unknown>> {
  if (request.action === "cep") return { location: await locationByCep(request.cep) };
  if (request.action === "cities") return { cities: await citiesByUf(request.uf) };
  return { addresses: await cepsByAddress(request.uf, request.city, request.street) };
}

serve(
  withSecurity("address-query", async (req: Request, ctx?: RequestContext) => {
    const userId = ctx?.auth?.user_id;
    if (!userId) return { status: 401, data: { success: false, code: "UNAUTHORIZED" } };
    const request = parseRequest(ctx?.rawBody);
    if (!request) return { status: 400, data: { success: false, code: "INVALID_REQUEST" } };
    try {
      return { status: 200, data: { success: true, ...(await lookup(request)) } };
    } catch (error: unknown) {
      const cities = request.action === "cities";
      // Só o motivo no log: a mensagem do erro pode trazer o endereço consultado
      logError("address-query", new Error(lookupReason(error)), { action: request.action });
      recordLookupFailure(sql, req, {
        origin: cities ? "ibge" : "viacep", event: cities ? "cities_lookup" : "address_lookup", step: "property", error, userId,
        raw: { action: request.action, uf: request.action === "cep" ? null : request.uf },
      });
      return { status: 502, data: { success: false, code: "LOOKUP_FAILED" } };
    }
  }),
);
