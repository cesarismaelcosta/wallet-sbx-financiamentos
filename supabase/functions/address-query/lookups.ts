/**
 * @fileoverview Consultas ao ViaCEP e ao IBGE, feitas pelo servidor
 * @path supabase/functions/address-query/lookups.ts
 *
 * - `locationByCep`: GET https://viacep.com.br/ws/{CEP}/json/ — CEP que não existe volta com HTTP 200 e `erro`: `null`.
 * - `cepsByAddress`: GET https://viacep.com.br/ws/{UF}/{Cidade}/{Rua}/json/ — até 50 CEPs. Sem resultado, tenta de novo sem a
 *   primeira palavra ("Rua Alfredo Gomes" → "Alfredo Gomes"), até 2 vezes.
 * - `citiesByUf`: GET https://servicodados.ibge.gov.br/api/v1/localidades/estados/{UF}/municipios?orderBy=nome
 * Serviços públicos, sem chave. Só vão o CEP, ou o estado, a cidade e a rua: nada que identifique o cliente.
 * As respostas ficam um dia na memória da função, para não repetir a mesma consulta. Falha não fica guardada.
 * Falha, demora (5 segundos no ViaCEP, 6 no IBGE) ou resposta fora do esperado: lança o erro, e quem chama registra.
 *
 * Histórico:
 * - 01/01/2027: resposta de sucesso sem JSON vira erro com o código HTTP, e não "Unexpected token".
 * - 31/12/2026: criação, com as consultas que o site fazia direto em `src/services/viacep.ts` e `ibge.ts` (v216).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

const VIACEP_URL = "https://viacep.com.br/ws";
const IBGE_URL = "https://servicodados.ibge.gov.br/api/v1/localidades/estados";

/** Espera máxima do ViaCEP. No endereço, vale para as tentativas somadas. */
const VIACEP_TIMEOUT_MS = 5000;
/** Espera máxima do IBGE. */
const IBGE_TIMEOUT_MS = 6000;

/** Por quanto tempo a resposta fica guardada. */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** Quantas respostas cabem na memória. */
const CACHE_MAX = 500;

/** Os 27 estados. */
const UFS = new Set("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" "));

/** Estado e cidade de um CEP. */
export interface CepLocation { uf: string; city: string }

/** CEP de um endereço. `complement`: faixa de numeração, ex.: "de 699 a 1679 - lado ímpar". */
export interface CepAddress extends CepLocation { cep: string; street: string; complement: string; district: string }

/** Pedido já conferido. */
export type AddressRequest =
  | { action: "cep"; cep: string }
  | { action: "address"; uf: string; city: string; street: string }
  | { action: "cities"; uf: string };

/** Só letras, números, espaço, hífen e apóstrofo: o texto vai no caminho do endereço consultado. */
const cleanText = (value: unknown): string =>
  typeof value === "string" ? value.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim() : "";

/** Texto limpo, de 3 a 100 letras; fora disso, `null`. */
const readText = (value: unknown): string | null => {
  const text = cleanText(value);
  return text.length >= 3 && text.length <= 100 ? text : null;
};

/** Sigla do estado; o que não for um dos 27, `null`. */
const readUf = (value: unknown): string | null => {
  const uf = String(value ?? "").trim().toUpperCase();
  return UFS.has(uf) ? uf : null;
};

/** Confere o corpo da chamada. Qualquer coisa fora do combinado: `null`. */
export function parseRequest(rawBody: string | undefined): AddressRequest | null {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody ?? "");
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (body.action === "cep") return typeof body.cep === "string" && /^\d{8}$/.test(body.cep) ? { action: "cep", cep: body.cep } : null;
  const uf = readUf(body.uf);
  if (!uf) return null;
  if (body.action === "cities") return { action: "cities", uf };
  if (body.action !== "address") return null;
  const city = readText(body.city);
  const street = readText(body.street);
  return city && street ? { action: "address", uf, city, street } : null;
}

/** Respostas guardadas, com a hora em que vencem. */
const cache = new Map<string, { value: unknown; expiresAt: number }>();

/** Esvazia a memória (testes). */
export const clearCache = () => cache.clear();

/** Devolve a resposta guardada ou consulta e guarda. Falha não é guardada. */
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value as T;
  const value = await load();
  cache.delete(key);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string); // sai a mais antiga
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

/** Consulta um serviço e devolve o JSON. Resposta de erro leva o código HTTP em `status`. */
async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw Object.assign(new Error("LOOKUP_HTTP_ERROR"), { status: response.status });
  // Sucesso sem JSON (ex.: página HTML): erro com o código, para o evento dizer o que veio
  try {
    return await response.json();
  } catch {
    throw Object.assign(new Error("LOOKUP_INVALID_JSON"), { status: response.status });
  }
}

/** Campo de texto da resposta. */
const text = (value: unknown): string => String(value ?? "").trim();

/** Estado e cidade do CEP; `null` se ele não existe. */
export const locationByCep = (cep: string): Promise<CepLocation | null> =>
  cached(`cep:${cep}`, async () => {
    const row = (await getJson(`${VIACEP_URL}/${cep}/json/`, AbortSignal.timeout(VIACEP_TIMEOUT_MS))) as Record<string, unknown> | null;
    if (String(row?.erro) === "true") return null;
    const uf = text(row?.uf).toUpperCase();
    const city = text(row?.localidade);
    if (!UFS.has(uf) || !city) throw new Error("LOOKUP_INVALID_RESPONSE");
    return { uf, city };
  });

/** Nome completo e, se não achar, sem a primeira palavra (até 2 vezes): tipo ou título diferente da base. */
const streetAttempts = (street: string): string[] => {
  const words = street.split(" ");
  return [0, 1, 2].map((n) => words.slice(n).join(" ")).filter((attempt) => attempt.length >= 3);
};

/** CEPs do endereço. Nada encontrado: lista vazia. */
export const cepsByAddress = (uf: string, city: string, street: string): Promise<CepAddress[]> =>
  cached(`address:${uf}:${city}:${street}`.toLowerCase(), async () => {
    const signal = AbortSignal.timeout(VIACEP_TIMEOUT_MS);
    let rows: Record<string, unknown>[] = [];
    for (const attempt of streetAttempts(street)) {
      const body = await getJson(`${VIACEP_URL}/${[uf, city, attempt].map(encodeURIComponent).join("/")}/json/`, signal);
      if (!Array.isArray(body)) throw new Error("LOOKUP_INVALID_RESPONSE");
      rows = body;
      if (rows.length) break;
    }
    return rows
      .map((row) => ({
        cep: text(row?.cep).replace(/\D/g, ""), street: text(row?.logradouro), complement: text(row?.complemento),
        district: text(row?.bairro), uf: text(row?.uf).toUpperCase(), city: text(row?.localidade),
      }))
      .filter((address) => address.cep.length === 8 && UFS.has(address.uf) && address.city);
  });

/** Cidades do estado, em ordem alfabética. */
export const citiesByUf = (uf: string): Promise<string[]> =>
  cached(`cities:${uf}`, async () => {
    const rows = await getJson(`${IBGE_URL}/${uf}/municipios?orderBy=nome`, AbortSignal.timeout(IBGE_TIMEOUT_MS));
    const names = Array.isArray(rows) ? rows.map((row) => text(row?.nome)).filter(Boolean) : [];
    if (names.length === 0) throw new Error("LOOKUP_INVALID_RESPONSE"); // todo estado tem cidade
    return names;
  });
