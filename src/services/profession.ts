/**
 * @fileoverview Serviço: profissões sugeridas no Car Equity (Edge Function `profession-query`)
 * @path src/services/profession.ts
 *
 * - `fetchProfessions`: busca a lista inteira uma vez por visita e a guarda em memória. Mesma chamada GET dos outros
 *   serviços (sessão sbX e cabeçalhos do `registry.ts`). Falha, ou mais de 6 segundos: rejeita, e o campo aceita o
 *   texto do cliente. Não dispara `session_expired`: a sugestão é só uma ajuda e não pode tirar o cliente da tela.
 * - `suggestProfessions`: todas as que combinam com o que foi digitado, no nome e nos sinônimos, sem diferenciar acento
 *   nem maiúscula, e com o feminino ("advogada" acha "Advogado"). Tudo na tela, sem chamada a cada letra.
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-profession-query` passa a se chamar `profession-query` (v214).
 * - 30/12/2026: criação (v209).
 */

import { fetchOptions, authHeaders } from "@/services/session";
import { publicKeyHeaders } from "@/lib/supabase-public-key";

/** Profissão, como a `profession-query` devolve. */
export interface Profession {
  name: string;
  synonyms: string[];
  /** Aparece primeiro nas sugestões. */
  is_featured: boolean;
}

/** Profissão com os textos já prontos para a busca. */
export interface IndexedProfession extends Profession {
  search: string;
  searchSynonyms: string[];
}

/** Sugestão: a profissão e, quando a busca achou por um sinônimo, qual foi. */
export interface ProfessionSuggestion {
  name: string;
  synonym: string | null;
}

let cache: Promise<IndexedProfession[]> | null = null;

/** Texto para comparar: sem acento, sem maiúscula e com espaço no lugar de parênteses, hífen e vírgula. */
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Tira o "a" final das palavras com 5 letras ou mais: a CBO escreve no masculino, e "advogada" tem de achar "Advogado". */
const dropFeminine = (query: string) => query.replace(/([a-z0-9]{4,})a\b/g, "$1");

/** Prepara a lista para a busca: os textos são normalizados uma vez só, e não a cada letra. */
export const indexProfessions = (list: Profession[]): IndexedProfession[] =>
  list.map((p) => ({ ...p, search: normalize(p.name), searchSynonyms: p.synonyms.map(normalize) }));

/** Chama a `profession-query`. Item sem nome é descartado. */
async function requestProfessions(): Promise<IndexedProfession[]> {
  const currentUrl = window.location.href;
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/profession-query`, {
    method: "GET",
    signal: AbortSignal.timeout(6000),
    ...fetchOptions,
    headers: {
      ...publicKeyHeaders(),
      "Content-Type": "application/json",
      Accept: "application/json",
      ...authHeaders(),
      "x-original-url": currentUrl,
      "x-auth-fallback-url": `/accounts/signin?redirect_uri=${encodeURIComponent(currentUrl)}`,
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as { professions?: unknown; data?: { professions?: unknown } } | null;
  const list = body?.data?.professions ?? body?.professions;
  if (!Array.isArray(list)) throw new Error("invalid_response");
  return indexProfessions(
    (list as Partial<Profession>[])
      .filter((p) => typeof p?.name === "string" && p.name !== "")
      .map((p) => ({ name: p.name as string, synonyms: Array.isArray(p.synonyms) ? p.synonyms : [], is_featured: p.is_featured === true })),
  );
}

/** Lista de profissões, buscada uma vez por visita. Se falhar, a próxima abertura do passo tenta de novo. */
export function fetchProfessions(): Promise<IndexedProfession[]> {
  if (!cache) {
    cache = requestProfessions().catch((err) => {
      cache = null;
      throw err;
    });
  }
  return cache;
}

/**
 * O quanto o texto combina com a busca: 0 = começa com ela; 1 = ela aparece depois; 2 = tem todas as palavras dela, em
 * qualquer ordem; `null` = não combina. Vale só o começo de cada palavra: "uber" não acha "tubérculos".
 * No grau 2, "de", "em" e "e" não contam; e, se a última palavra ainda tem 1 ou 2 letras, ele não vale: "engenheiro e"
 * fica só com os que continuam com "e", sem os que têm um "e" no meio.
 */
function matchLevel(text: string, query: string, words: string[]): number | null {
  if (text.startsWith(query)) return 0;
  const padded = ` ${text}`;
  if (padded.includes(` ${query}`)) return 1;
  if (words[words.length - 1].length < 3) return null;
  return words.filter((w) => w.length > 2).every((w) => padded.includes(` ${w}`)) ? 2 : null;
}

/**
 * Todas as profissões que combinam com o que foi digitado. Campo vazio: só as marcadas para aparecer primeiro. Nome vem antes de
 * sinônimo; no mesmo grau, as marcadas vêm antes e o resto fica na ordem da lista.
 */
export function suggestProfessions(list: IndexedProfession[], typed: string): ProfessionSuggestion[] {
  const query = dropFeminine(normalize(typed));
  if (!query) return list.filter((p) => p.is_featured).map((p) => ({ name: p.name, synonym: null }));
  const words = query.split(" ");

  const found: (ProfessionSuggestion & { level: number; featured: boolean })[] = [];
  for (const p of list) {
    let level = matchLevel(p.search, query, words);
    let synonym: string | null = null;
    if (level === null) {
      p.searchSynonyms.forEach((s, i) => {
        const own = matchLevel(s, query, words);
        if (own !== null && (level === null || own + 3 < level)) {
          level = own + 3;
          synonym = p.synonyms[i];
        }
      });
    }
    if (level !== null) found.push({ name: p.name, synonym, level, featured: p.is_featured });
  }
  return found
    .sort((a, b) => a.level - b.level || Number(b.featured) - Number(a.featured))
    .map(({ name, synonym }) => ({ name, synonym }));
}
