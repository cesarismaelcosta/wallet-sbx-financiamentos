/**
 * @fileoverview Estado e cidade pelo CEP, e CEP pelo endereço (API pública ViaCEP, sem chave)
 * @path src/services/viacep.ts
 *
 * GET https://viacep.com.br/ws/{CEP}/json/ (só o CEP vai na chamada, nenhum outro dado do cliente)
 * CEP inexistente volta com HTTP 200 e `erro`: resolve `null`.
 * Falha, demora (> 5 s) ou resposta sem UF/cidade: rejeita, e a tela libera a escolha manual.
 * Respostas guardadas em memória por CEP (na sessão).
 *
 * GET https://viacep.com.br/ws/{UF}/{Cidade}/{Rua}/json/ (até 50 CEPs; cidade e rua com 3 letras ou mais)
 * A busca só acha o trecho como está na base: `cleanStreet` completa abreviações (Av. → Avenida,
 * Prof. → Professor) e tira o número do imóvel. Sem resultado, tenta de novo sem a primeira palavra
 * ("Rua Alfredo Gomes" → "Alfredo Gomes"). O número não vai na chamada: `filterByNumber` compara com a
 * faixa que vem em cada CEP. Cidade de CEP único volta sem o nome da rua.
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v110). Nada muda na tela.
 */

const VIACEP_URL = "https://viacep.com.br/ws";
const cache = new Map<string, Promise<CepLocation | null>>();

export interface CepLocation {
  uf: string;
  city: string;
}

/**
 * Estado e cidade de um CEP, com ou sem traço. Se não tiver 8 dígitos, devolve `null` sem chamar a API.
 * `null` também quando o CEP não existe. Falha na consulta rejeita e sai da memória, para poder tentar de novo.
 */
export function fetchLocationByCep(cep: string): Promise<CepLocation | null> {
  const key = String(cep || "").replace(/\D/g, "");
  if (key.length !== 8) return Promise.resolve(null);
  const hit = cache.get(key);
  if (hit) return hit;

  const req = fetch(`${VIACEP_URL}/${key}/json/`, { signal: AbortSignal.timeout(5000) })
    .then((r) => {
      if (!r.ok) throw new Error(`ViaCEP ${r.status}`);
      return r.json();
    })
    .then((row: { erro?: boolean | string; uf?: string; localidade?: string } | null) => {
      if (String(row?.erro) === "true") return null; // CEP não existe na base
      const uf = String(row?.uf ?? "").trim().toUpperCase();
      const city = String(row?.localidade ?? "").trim();
      if (!/^[A-Z]{2}$/.test(uf) || !city) throw new Error("ViaCEP: resposta sem UF ou cidade");
      return { uf, city };
    })
    .catch((err) => {
      cache.delete(key); // permite tentar de novo depois
      throw err;
    });
  cache.set(key, req);
  return req;
}

export interface CepAddress extends CepLocation {
  cep: string; // só dígitos (8)
  street: string; // vazio em cidade de CEP único
  complement: string; // faixa de numeração, ex.: "de 699 a 1679 - lado ímpar"
  district: string;
}

/** Limite de resultados da API por busca. */
export const CEP_SEARCH_LIMIT = 50;

const STREET_ABBREVIATIONS: Record<string, string> = {
  al: "Alameda",
  av: "Avenida",
  est: "Estrada",
  estr: "Estrada",
  pc: "Praça",
  pca: "Praça",
  pç: "Praça",
  pça: "Praça",
  r: "Rua",
  rod: "Rodovia",
  tv: "Travessa",
};

const TITLE_ABBREVIATIONS: Record<string, string> = {
  alm: "Almirante",
  brig: "Brigadeiro",
  cap: "Capitão",
  cel: "Coronel",
  dep: "Deputado",
  des: "Desembargador",
  dr: "Doutor",
  dra: "Doutora",
  eng: "Engenheiro",
  gal: "General",
  gen: "General",
  gov: "Governador",
  maj: "Major",
  mal: "Marechal",
  pe: "Padre",
  pref: "Prefeito",
  pres: "Presidente",
  prof: "Professor",
  profa: "Professora",
  s: "São",
  sen: "Senador",
  sgt: "Sargento",
  sra: "Senhora",
  sta: "Santa",
  sto: "Santo",
  ten: "Tenente",
  ver: "Vereador",
};

/** Só letras, números, espaço, hífen e apóstrofo (o texto vai no caminho da URL). */
const cleanText = (s: string) =>
  String(s || "")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * "Av. Paulista, 1000" → "Avenida Paulista"; "R. Prof. Alfredo Gomes" → "Rua Professor Alfredo Gomes".
 * "Rua 15" fica como está (o número é o nome). A última palavra nunca é abreviação ("Rua S").
 */
export function cleanStreet(raw: string): string {
  const words = cleanText(String(raw || "").split(",")[0].replace(/ª/g, "a")).split(" ");
  const full = STREET_ABBREVIATIONS[words[0].toLowerCase()];
  if (full && words.length > 1) words[0] = full;
  if (words.length > 2 && /^\d+$/.test(words[words.length - 1])) words.pop();
  return words
    .map((word, i) => {
      const next = words[i + 1]?.toLowerCase();
      if (!next) return word;
      if (word.toLowerCase() === "n" && (next === "sra" || next === "senhora")) return "Nossa";
      return TITLE_ABBREVIATIONS[word.toLowerCase()] ?? word;
    })
    .join(" ");
}

/** Número digitado junto com a rua: "Av. Paulista, 1000" ou "Av. Paulista 1000" → 1000. Sem número: null. */
export function numberInStreet(raw: string): number | null {
  const text = String(raw || "");
  const afterComma = text.includes(",") ? text.slice(text.indexOf(",") + 1).match(/\d+/) : null;
  if (afterComma) return Number(afterComma[0]);
  const words = cleanText(text.split(",")[0]).split(" ");
  const last = words[words.length - 1];
  return words.length > 2 && /^\d+$/.test(last) ? Number(last) : null; // mesma regra do cleanStreet
}

/**
 * O CEP atende o número? Lê a faixa do complemento: "de 699 a 1679 - lado ímpar", "até 610 - lado par",
 * "de 1867 ao fim", "até 26/27", "1294" (prédio). Sem faixa: null (não dá para saber).
 */
export function coversNumber(complement: string, n: number): boolean | null {
  const text = String(complement || "").toLowerCase().trim();
  const exact = text.match(/^(\d+)(?:\/(\d+))?/);
  if (exact) return n === Number(exact[1]) || n === Number(exact[2]);

  const odd = /lado [íi]mpar/.test(text);
  const even = /lado par/.test(text);
  if ((odd && n % 2 === 0) || (even && n % 2 === 1)) return false;

  const from = text.match(/^de (\d+)/);
  const to = text.match(/(?:^até| a) (?:\d+\/)?(\d+)/);
  if (!from && !to) return odd || even ? true : null;
  return n >= Number(from?.[1] ?? 0) && n <= Number(to?.[1] ?? Infinity);
}

/** Só os CEPs que podem atender o número (o do prédio primeiro, os sem faixa por último). */
export function filterByNumber(list: CepAddress[], n: number): CepAddress[] {
  const rank = (a: CepAddress) => (coversNumber(a.complement, n) === null ? 2 : /^\d/.test(a.complement) ? 0 : 1);
  return list.filter((a) => coversNumber(a.complement, n) !== false).sort((a, b) => rank(a) - rank(b));
}

/** Nome completo e, se não achar, sem a primeira palavra (até 2 vezes): tipo ou título diferente da base. */
const streetAttempts = (street: string): string[] => {
  const words = street.split(" ");
  return [0, 1, 2].map((n) => words.slice(n).join(" ")).filter((s) => s.length >= 3);
};

/** CEPs do endereço. Nada encontrado: lista vazia. Falha ou demora (> 5 s no total): rejeita. */
export async function searchCepByAddress(uf: string, city: string, street: string): Promise<CepAddress[]> {
  const state = String(uf || "").toUpperCase();
  const cityName = cleanText(city);
  const streetName = cleanStreet(street);
  if (!/^[A-Z]{2}$/.test(state) || cityName.length < 3 || streetName.length < 3) return [];

  const signal = AbortSignal.timeout(5000);
  let rows: Record<string, string | undefined>[] = [];
  for (const attempt of streetAttempts(streetName)) {
    const path = [state, cityName, attempt].map(encodeURIComponent).join("/");
    const r = await fetch(`${VIACEP_URL}/${path}/json/`, { signal });
    if (!r.ok) throw new Error(`ViaCEP ${r.status}`);
    rows = await r.json();
    if (!Array.isArray(rows)) throw new Error("ViaCEP: resposta inesperada");
    if (rows.length) break;
  }

  const list = rows
    .map((row) => ({
      cep: String(row?.cep ?? "").replace(/\D/g, ""),
      street: String(row?.logradouro ?? "").trim(),
      complement: String(row?.complemento ?? "").trim(),
      district: String(row?.bairro ?? "").trim(),
      uf: String(row?.uf ?? "").trim().toUpperCase(),
      city: String(row?.localidade ?? "").trim(),
    }))
    .filter((a) => a.cep.length === 8 && /^[A-Z]{2}$/.test(a.uf) && a.city);

  // O CEP escolhido já traz estado e cidade: evita outra consulta
  list.forEach((a) => cache.set(a.cep, Promise.resolve({ uf: a.uf, city: a.city })));

  // CEP de um número só (prédio ou empresa) vai para o fim: a maioria procura o da rua
  const single = (a: CepAddress) => (/^\d/.test(a.complement) ? 1 : 0);
  return list.sort((a, b) => single(a) - single(b));
}
