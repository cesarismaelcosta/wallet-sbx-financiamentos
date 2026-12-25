/**
 * @fileoverview FIPE — busca do Código Fipe pelo título do lote (marca, modelo e ano)
 * @path supabase/functions/_shared/fipe.ts
 *
 * Usada pela Edge Function `fipe-lookup` (e, depois, pelo motor do Screening). Sem secret.
 * Fontes, nesta ordem:
 *   1. `fipe.parallelum.com.br` (API gratuita que espelha a tabela FIPE; 500 consultas/dia por IP,
 *      sem token). Marcas e modelos ficam em memória por 24 h (cada lote gasta só anos + valores).
 *   2. Site oficial da FIPE (`veiculos.fipe.org.br`, chamadas internas da página de consulta), se a
 *      primeira falhar ou estourar o limite. Pode mudar sem aviso; por isso é só reserva.
 * Como acha: marca pelo título (lista de apelidos), modelo pelas palavras logo depois da marca
 * (sem pontuação; "2730CE" também tenta "2730"; sem a 1ª palavra no nome da FIPE, tenta pelo número
 * do modelo: "DELIVERY 11.180" → "11-180"), mais palavras do título como desempate (4X2, GS,
 * LTZ…), tração (4x2 ≠ 4x4: sai a versão com outra tração), palavras da descrição como desempate
 * fino, e o ano do modelo. Não achou na tabela da busca: tenta a outra (caminhões ↔ carros).
 * Consulta manual pelo código: `lookupFipeByCode`. Resultado:
 *   found     = um candidato com o ano → código certo;
 *   options   = 2 a 5 candidatos → a pessoa escolhe;
 *   not_found = sem marca/modelo/ano na FIPE (ex.: semirreboque, que a FIPE não cobre).
 * Não lança: erro de rede vira `not_found` com o motivo `source_unavailable`.
 *
 * Histórico:
 * - 25/12/2026: nome da marca com todos os caracteres especiais tratados antes da busca (v118).
 * - 25/12/2026: comentários nas funções que não tinham (v111). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { debugLog } from "./logger.ts";

// =========================================================================
// [1] TIPOS E CONSTANTES
// =========================================================================

export type FipeVehicleType = "cars" | "trucks";

export type FipeCandidate = {
  brand: string;
  model: string;
  model_year: number;
  fipe_code: string;
  price: string | null;
  reference_month: string | null;
};

export type FipeLookup = {
  status: "found" | "options" | "not_found";
  reason: string | null;
  source: "parallelum" | "fipe" | "superbid_code" | null;
  brand: string | null;
  search: string | null;
  candidates: FipeCandidate[];
};

const PARALLELUM = "https://fipe.parallelum.com.br/api/v2";
const FIPE_SITE = "https://veiculos.fipe.org.br/api/veiculos";
const TIMEOUT_MS = 8000;
const CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_MODELS_CHECKED = 8;
const MAX_CANDIDATES = 5;

/** Marca no título → nomes possíveis na FIPE. */
const BRAND_ALIASES: Record<string, string[]> = {
  "MERCEDES-BENZ": ["MERCEDES"], "MERCEDES": ["MERCEDES"],
  "VOLKSWAGEN": ["VW", "VOLKSWAGEN"], "VW": ["VW", "VOLKSWAGEN"],
  "CHEVROLET": ["CHEVROLET", "GM"], "GM": ["CHEVROLET", "GM"],
  "TOYOTA": ["TOYOTA"], "FORD": ["FORD"], "FIAT": ["FIAT"], "RENAULT": ["RENAULT"], "HONDA": ["HONDA"],
  "HYUNDAI": ["HYUNDAI"], "NISSAN": ["NISSAN"], "JEEP": ["JEEP"], "MITSUBISHI": ["MITSUBISHI"],
  "PEUGEOT": ["PEUGEOT"], "CITROEN": ["CITROEN"], "KIA": ["KIA"], "VOLVO": ["VOLVO"], "BMW": ["BMW"],
  "AUDI": ["AUDI"], "BYD": ["BYD"], "CAOA CHERY": ["CHERY"], "CHERY": ["CHERY"], "RAM": ["RAM"],
  "IVECO": ["IVECO"], "SCANIA": ["SCANIA"], "DAF": ["DAF"], "MAN": ["MAN"], "AGRALE": ["AGRALE"],
  "INTERNATIONAL": ["INTERNATIONAL"], "SHACMAN": ["SHACMAN"], "SINOTRUK": ["SINOTRUK"], "JAC": ["JAC"],
};

// =========================================================================
// [2] TEXTO
// =========================================================================

// "×" (sinal de vezes, usado na FIPE em "4×2") vira "X"
/** Texto sem acento e em maiúsculas, para comparar o título do lote com os nomes da FIPE. */
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/×/g, "x").toUpperCase();

/** Tração (4X2, 4X4, 6X2, 6X4, 8X2…) do texto, ou null. */
const traction = (s: string): string | null => {
  const m = /(^|[^0-9])([2-8])\s*X\s*([2-8])(?![0-9])/.exec(norm(s));
  return m ? `${m[2]}X${m[3]}` : null;
};
/** Só letras e números, sem espaço nem pontuação: "11-180", "11.180" e "11180" ficam iguais. */
const flat = (s: string) => norm(s).replace(/[^A-Z0-9]/g, "");

/** Marca do título e as palavras do modelo logo depois dela. */
function parseTitle(title: string): { brandKey: string; tokens: string[] } | null {
  const t = norm(title.split(",")[0]).replace(/\(.*?\)/g, " ");
  const keys = Object.keys(BRAND_ALIASES).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const re = new RegExp(`(^|[^A-Z])${key.replace(/[\\^$.*+?()[\]{}|-]/g, "\\$&")}([^A-Z]|$)`);
    const m = re.exec(t);
    if (!m) continue;
    const after = t.slice(m.index + m[0].length - (m[2] ? 1 : 0)).trim();
    const tokens = after.split(/\s+/).map(flat).filter(Boolean);
    return { brandKey: key, tokens };
  }
  return null;
}

// =========================================================================
// [3] HTTP E CACHE
// =========================================================================

const cache = new Map<string, { at: number; value: unknown }>();

/**
 * Chama a fonte e devolve o JSON, com espera de até 8 s. Resposta com erro HTTP vira exceção.
 * `cacheable`: guarda a resposta por 24 h na memória da função, para gastar menos do limite diário da API.
 */
async function getJson(url: string, init?: RequestInit, cacheable = false): Promise<unknown> {
  if (cacheable) {
    const hit = cache.get(url + (init?.body ?? ""));
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  }
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url.split("?")[0]}`);
  const value = await res.json();
  if (cacheable) cache.set(url + (init?.body ?? ""), { at: Date.now(), value });
  return value;
}

/** Fonte de dados: as duas expõem o mesmo formato para a busca. */
type Source = {
  name: "parallelum" | "fipe";
  brands(type: FipeVehicleType): Promise<{ code: string; name: string }[]>;
  models(type: FipeVehicleType, brand: string): Promise<{ code: string; name: string }[]>;
  years(type: FipeVehicleType, brand: string, model: string): Promise<{ code: string; name: string }[]>;
  value(type: FipeVehicleType, brand: string, model: string, year: string): Promise<FipeCandidate>;
};

const parallelum: Source = {
  name: "parallelum",
  brands: async (type) => (await getJson(`${PARALLELUM}/${type}/brands`, undefined, true)) as { code: string; name: string }[],
  models: async (type, b) => (await getJson(`${PARALLELUM}/${type}/brands/${b}/models`, undefined, true)) as { code: string; name: string }[],
  years: async (type, b, m) => (await getJson(`${PARALLELUM}/${type}/brands/${b}/models/${m}/years`, undefined, true)) as { code: string; name: string }[],
  value: async (type, b, m, y) => {
    const d = (await getJson(`${PARALLELUM}/${type}/brands/${b}/models/${m}/years/${y}`)) as Record<string, unknown>;
    return {
      brand: String(d.brand ?? ""), model: String(d.model ?? ""), model_year: Number(d.modelYear ?? 0),
      fipe_code: String(d.codeFipe ?? ""), price: d.price ? String(d.price) : null,
      reference_month: d.referenceMonth ? String(d.referenceMonth).trim() : null,
    };
  },
};

/** Site oficial: POST de formulário; precisa do código da tabela do mês. */
const FIPE_TYPE: Record<FipeVehicleType, string> = { cars: "1", trucks: "3" };
const FIPE_TYPE_NAME: Record<FipeVehicleType, string> = { cars: "carro", trucks: "caminhao" };
/** Consulta do site oficial da FIPE, no formato que a página dele envia. Fica em memória, salvo `cacheable` = false. */
async function fipePost(path: string, body: Record<string, string>, cacheable = true): Promise<unknown> {
  return await getJson(`${FIPE_SITE}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" },
    body: new URLSearchParams(body).toString(),
  }, cacheable);
}
/** Código da tabela mais recente, a primeira da lista do site. Todas as consultas do site pedem esse código. */
async function fipeTable(): Promise<string> {
  const list = (await fipePost("ConsultarTabelaDeReferencia", {})) as { Codigo: number }[];
  return String(list[0].Codigo);
}
const fipeSite: Source = {
  name: "fipe",
  brands: async (type) => {
    const ref = await fipeTable();
    const list = (await fipePost("ConsultarMarcas", { codigoTabelaReferencia: ref, codigoTipoVeiculo: FIPE_TYPE[type] })) as { Label: string; Value: string }[];
    return list.map((x) => ({ code: x.Value, name: x.Label }));
  },
  models: async (type, b) => {
    const ref = await fipeTable();
    const r = (await fipePost("ConsultarModelos", { codigoTabelaReferencia: ref, codigoTipoVeiculo: FIPE_TYPE[type], codigoMarca: b })) as { Modelos: { Label: string; Value: number }[] };
    return r.Modelos.map((x) => ({ code: String(x.Value), name: x.Label }));
  },
  years: async (type, b, m) => {
    const ref = await fipeTable();
    const list = (await fipePost("ConsultarAnoModelo", { codigoTabelaReferencia: ref, codigoTipoVeiculo: FIPE_TYPE[type], codigoMarca: b, codigoModelo: m })) as { Label: string; Value: string }[];
    return list.map((x) => ({ code: x.Value, name: x.Label }));
  },
  value: async (type, b, m, y) => {
    const ref = await fipeTable();
    const [ano, comb] = y.split("-");
    const d = (await fipePost("ConsultarValorComTodosParametros", {
      codigoTabelaReferencia: ref, codigoTipoVeiculo: FIPE_TYPE[type], codigoMarca: b, codigoModelo: m,
      anoModelo: ano, codigoTipoCombustivel: comb ?? "1", tipoVeiculo: FIPE_TYPE_NAME[type], modeloCodigoExterno: "", tipoConsulta: "tradicional",
    }, false)) as Record<string, unknown>;
    return {
      brand: String(d.Marca ?? ""), model: String(d.Modelo ?? ""), model_year: Number(d.AnoModelo ?? 0),
      fipe_code: String(d.CodigoFipe ?? ""), price: d.Valor ? String(d.Valor) : null,
      reference_month: d.MesReferencia ? String(d.MesReferencia).trim() : null,
    };
  },
};

// =========================================================================
// [4] BUSCA
// =========================================================================

/**
 * Busca o lote pelo título em uma fonte: acha a marca, os modelos com o nome parecido e, entre eles, os do ano.
 * Um candidato = `found`; vários = `options`; nenhum = `not_found`, com o motivo (marca, modelo ou ano).
 * Os modelos são testados do mais parecido para o menos (até 8), porque o mais parecido pode não ter o ano do lote.
 * Erro de rede não é tratado aqui: sobe para `lookupFipe`, que tenta a outra fonte.
 */
async function lookupWith(src: Source, type: FipeVehicleType, title: string, year: number, description = ""): Promise<FipeLookup> {
  const base = { source: src.name, brand: null, search: null, candidates: [] as FipeCandidate[] };
  const parsed = parseTitle(title);
  if (!parsed) return { ...base, status: "not_found", reason: "brand_not_identified" };

  const brands = await src.brands(type);
  const aliases = BRAND_ALIASES[parsed.brandKey];
  const brand = brands.find((b) => aliases.some((a) => norm(b.name).includes(a)));
  if (!brand) return { ...base, status: "not_found", reason: "brand_not_in_fipe" };

  const [t1 = "", t2 = "", ...rest] = parsed.tokens;
  const search = [t1, t2].filter(Boolean).join(" ");
  const models = await src.models(type, brand.code);
  // 1ª palavra obrigatória; "2730CE" → tenta "2730" se não achar inteira
  let cands = models.filter((m) => flat(m.name).includes(t1));
  if (!cands.length && /^\d+[A-Z]+$/.test(t1)) cands = models.filter((m) => flat(m.name).includes(t1.replace(/[A-Z]+$/, "")));
  // Nome do modelo sem a 1ª palavra (ex.: "DELIVERY 11.180" na Superbid, "11-180 …" na FIPE):
  // tenta pelo número do modelo (3+ dígitos; "11180" bate com "11-180")
  if (!cands.length) {
    const nums = parsed.tokens.slice(1, 4).filter((w) => /^\d{3,}/.test(w) && !/^\d+X\d+$/.test(w)).map((w) => w.replace(/[A-Z]+$/, ""));
    if (nums.length) cands = models.filter((m) => nums.some((n) => flat(m.name).includes(n)));
  }
  if (!cands.length) return { ...base, brand: brand.name, search, status: "not_found", reason: "model_not_in_fipe" };
  // Tração do título (ou da descrição): sai versão com outra tração; versão sem tração no nome fica
  const drive = traction(title.split(",")[0]) ?? traction(description);
  if (drive) {
    const same = cands.filter((m) => { const t = traction(m.name); return !t || t === drive; });
    if (same.length) cands = same;
  }
  // Desempate: quantas palavras do título aparecem no nome do modelo
  // "2730CE" também vale como "2730" (letras grudadas no número)
  const hits = (name: string, w: string) => flat(name).includes(w) || (/^\d+[A-Z]+$/.test(w) && flat(name).includes(w.replace(/[A-Z]+$/, "")));
  const extra = [t1, t2, ...rest].filter((w) => w.length >= 2);
  // Palavras do nome da versão achadas na descrição (Tractor, 3-Eixos, E6…): desempate fino
  // (vale menos que uma palavra do título; nunca tira versão)
  const descWords = new Set(norm(description).split(/[^A-Z0-9]+/).filter((w) => w.length >= 2));
  const IGNORE = new Set(["DIESEL", "GASOLINA", "FLEX", "2P", "4P"]);
  const descHits = (name: string) => norm(name).split(/[^A-Z0-9]+/).filter((w) => w.length >= 2 && !IGNORE.has(w) && descWords.has(w)).length;
  const scored = cands
    .map((m) => ({ m, score: extra.filter((w) => hits(m.name, w)).length + Math.min(descHits(m.name), 9) / 10 }))
    .sort((a, b) => b.score - a.score);
  // Número do modelo no título (ex.: 11180): se algum candidato tem, fica só com esses
  const nums = parsed.tokens.slice(0, 4).filter((w) => /^\d{3,}/.test(w) && !/^\d+X\d+$/.test(w)).map((w) => w.replace(/[A-Z]+$/, ""));
  const withNum = nums.length ? scored.filter((x) => nums.some((n) => flat(x.m.name).includes(n))) : [];
  const ranked = withNum.length ? withNum : scored;

  // Do maior desempate para o menor: a versão com mais palavras pode não ter o ano do lote
  // (ex.: "11-180 Delivery 4x2 (E6)" só a partir de 2023; 2022 está em "11-180 Delivery (E5)").
  // Para no primeiro nível que tiver o ano; no máximo MAX_MODELS_CHECKED modelos.
  const out: FipeCandidate[] = [];
  let checked = 0;
  const levels = [...new Set(ranked.map((x) => x.score))];
  for (const level of levels) {
    for (const { m } of ranked.filter((x) => x.score === level)) {
      if (checked >= MAX_MODELS_CHECKED || out.length >= MAX_CANDIDATES) break;
      checked++;
      const ys = await src.years(type, brand.code, m.code);
      const y = ys.find((v) => String(v.code).startsWith(String(year)));
      if (y) out.push(await src.value(type, brand.code, m.code, String(y.code)));
    }
    if (out.length || checked >= MAX_MODELS_CHECKED) break;
  }
  if (!out.length) return { ...base, brand: brand.name, search, status: "not_found", reason: "year_not_in_fipe" };
  return { ...base, brand: brand.name, search, candidates: out, status: out.length === 1 ? "found" : "options", reason: null };
}

/** Tabela FIPE pelo Código Fipe e ano (consulta manual: a pessoa informa o código). */
async function byCodeWith(src: "parallelum" | "fipe", type: FipeVehicleType, code: string, year: number): Promise<FipeCandidate | null> {
  if (src === "parallelum") {
    const ys = (await getJson(`${PARALLELUM}/${type}/${code}/years`)) as { code: string }[];
    const y = Array.isArray(ys) ? ys.find((v) => String(v.code).startsWith(String(year))) : undefined;
    if (!y) return null;
    const d = (await getJson(`${PARALLELUM}/${type}/${code}/years/${y.code}`)) as Record<string, unknown>;
    return {
      brand: String(d.brand ?? ""), model: String(d.model ?? ""), model_year: Number(d.modelYear ?? 0),
      fipe_code: String(d.codeFipe ?? code), price: d.price ? String(d.price) : null,
      reference_month: d.referenceMonth ? String(d.referenceMonth).trim() : null,
    };
  }
  const ref = await fipeTable();
  for (const comb of ["3", "1", "2"]) {
    const d = (await fipePost("ConsultarValorComTodosParametros", {
      codigoTabelaReferencia: ref, codigoTipoVeiculo: FIPE_TYPE[type], codigoMarca: "", codigoModelo: "",
      anoModelo: String(year), codigoTipoCombustivel: comb, tipoVeiculo: FIPE_TYPE_NAME[type], modeloCodigoExterno: code, tipoConsulta: "codigo",
    }, false)) as Record<string, unknown>;
    if (d && d.CodigoFipe) {
      return {
        brand: String(d.Marca ?? ""), model: String(d.Modelo ?? ""), model_year: Number(d.AnoModelo ?? year),
        fipe_code: String(d.CodigoFipe), price: d.Valor ? String(d.Valor) : null,
        reference_month: d.MesReferencia ? String(d.MesReferencia).trim() : null,
      };
    }
  }
  return null;
}

/**
 * Valor FIPE pelo código informado e o ano do lote, na tabela do tipo e, se não achar, na outra
 * (caminhões ↔ carros). null = código/ano não existe; lança se as duas fontes estiverem fora do ar.
 */
export async function lookupFipeByCode(type: FipeVehicleType, code: string, year: number): Promise<FipeCandidate | null> {
  let reached = false;
  for (const src of ["parallelum", "fipe"] as const) {
    try {
      for (const t of [type, otherType(type)]) {
        const c = await byCodeWith(src, t, code, year).catch((err) => {
          // 404/400 da fonte = código não existe nesta tabela; outro erro sobe
          if (/HTTP 40[04]/.test((err as Error).message)) return null;
          throw err;
        });
        if (c) return c;
      }
      reached = true;
      break;
    } catch (err) {
      debugLog(`[fipe] ${src} indisponível (código): ${(err as Error).message}`);
    }
  }
  if (!reached) throw new Error("source_unavailable");
  return null;
}

/** A outra tabela da FIPE (carros ↔ caminhões), tentada quando o lote não está na primeira. */
const otherType = (t: FipeVehicleType): FipeVehicleType => (t === "cars" ? "trucks" : "cars");

/**
 * Busca o Código Fipe do lote. Tenta o parallelum; se der erro de rede/limite, o site da FIPE.
 * @param type cars (carros, pickups, utilitários) ou trucks (caminhões)
 * @param title título do lote (ex.: "CAMINHÃO BASCULANTE MERCEDES-BENZ ATEGO 2730CE, 2023/2024")
 * @param year ano do modelo
 * @param description descrição do lote em texto (tração e desempate; opcional)
 */
export async function lookupFipe(type: FipeVehicleType, title: string, year: number, description = ""): Promise<FipeLookup> {
  for (const src of [parallelum, fipeSite]) {
    try {
      return await lookupWith(src, type, title, year, description);
    } catch (err) {
      debugLog(`[fipe] ${src.name} indisponível: ${(err as Error).message}`);
    }
  }
  return { status: "not_found", reason: "source_unavailable", source: null, brand: null, search: null, candidates: [] };
}

/** Lote vindo de get_screening_fipe_targets. */
export type FipeTarget = {
  id: string;
  offer_id: number;
  vehicle_type: FipeVehicleType;
  title: string;
  /** Descrição em texto (migração 20261206130000); tração e desempate. */
  description?: string | null;
  model_year: number | null;
  fipe_code: string | null;
};

/** Código Fipe como vem da Superbid ("005530-1" ou "0055301") → "005530-1"; inválido = null. */
export function normalizeFipeCode(code: string | null | undefined): string | null {
  const digits = String(code ?? "").replace(/\D/g, "");
  return digits.length === 7 ? `${digits.slice(0, 6)}-${digits.slice(6)}` : null;
}

/**
 * FIPE de um lote do Screening. Código Fipe preenchido na Superbid (06/12): consulta direto por ele
 * e o ano do lote; código que não existe na FIPE = volta para a busca pelo título. Sem código: busca
 * pelo título e ano. Sem ano no lote = not_found (year_missing).
 * `source_unavailable` não deve ser gravado (o lote fica pendente para a próxima tentativa).
 */
export async function resolveFipe(t: FipeTarget): Promise<FipeLookup> {
  if (!t.model_year || !t.title.trim()) {
    return { status: "not_found", reason: "year_missing", source: null, brand: null, search: null, candidates: [] };
  }
  const code = normalizeFipeCode(t.fipe_code);
  if (code) {
    try {
      const c = await lookupFipeByCode(t.vehicle_type, code, t.model_year);
      if (c) return { status: "found", reason: null, source: "superbid_code", brand: c.brand, search: code, candidates: [c] };
    } catch {
      return { status: "not_found", reason: "source_unavailable", source: null, brand: null, search: null, candidates: [] };
    }
  }
  let r = await lookupFipe(t.vehicle_type, t.title, t.model_year, t.description ?? "");
  // Não achou na tabela da busca: tenta a outra (ex.: Kia Bongo, utilitário, na busca Caminhões)
  if (r.status === "not_found" && r.reason !== "source_unavailable" && r.reason !== "brand_not_identified") {
    const other = await lookupFipe(otherType(t.vehicle_type), t.title, t.model_year, t.description ?? "");
    if (other.status !== "not_found") r = other;
  }
  const given = code;
  const match = given ? r.candidates.find((c) => c.fipe_code === given) : undefined;
  if (match) return { ...r, status: "found", reason: null, candidates: [match] };
  return r;
}
