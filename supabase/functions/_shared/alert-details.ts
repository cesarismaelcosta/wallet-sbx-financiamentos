/**
 * @fileoverview Dados do e-mail de alerta: quem, onde, qual oferta e de onde veio a chamada
 * @path supabase/functions/_shared/alert-details.ts
 *
 * Usado por `_shared/alert.ts` em todo alerta e por quem precisa contar quem fez a chamada (`_shared/alert-request.ts`).
 *
 * [REGRAS]
 * 1. O que não existe não vai no e-mail: nada de `null`, linha vazia ou "N/A" (`filled`, `prune`).
 * 2. E-mail e login sempre mascarados (`maskEmail`, `maskLogin`). CPF, CNPJ, nome, telefone e endereço nunca são lidos
 *    aqui; se vierem dentro de um texto livre (mensagem de parceiro, erro), `maskText` esconde.
 * 3. O código do usuário na Superbid vai inteiro: é ele que aponta o cadastro certo.
 * 4. Falha ao buscar um dado nunca impede o alerta: ele sai com o que houver.
 * 5. Visita ou simulação informada por quem chama de fora (`untrustedIds`) só vale se existir e, com sessão, se for da
 *    mesma pessoa; senão, um id inventado colocaria outra pessoa no e-mail.
 *
 * [BANCO] Só leitura. Pela conexão direta (`_shared/db.ts`): visits, visit_entities, visit_updates, visit_offers, simulations e
 *   simulation_offers. Com o cliente de serviço de quem chama: partners e product_types. Nenhuma função nova no banco.
 *
 * Histórico:
 * - 31/12/2026: visita e simulação lidas pela conexão direta (`db_edge_worker`), e não mais pela Data API com a chave secreta (v223).
 *   O e-mail não muda.
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: criação (v190). Antes o e-mail mostrava quatro ids, `null` quando não havia, e não dizia quem foi.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import type { SupabaseClient } from "./deps/supabase.ts";
import { sql } from "./db.ts";
import { captureInfrastructure } from "./infrastructure.ts";

/** Pessoa do alerta. Os valores chegam inteiros e só saem mascarados (`personText`). */
export interface AlertPerson {
  email?: string | null;
  login?: string | null;
  /** Código do usuário na Superbid. */
  userId?: string | null;
}

/** De onde veio a chamada. */
export interface AlertOrigin {
  ip?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  browser?: string | null;
  system?: string | null;
}

/** Oferta do alerta. */
export interface AlertOffer {
  id?: unknown;
  description?: unknown;
  eventId?: unknown;
  eventDescription?: unknown;
  sellerId?: unknown;
  sellerName?: unknown;
}

/** Linha do e-mail: nome e valor. Valor vazio não aparece. */
export type AlertRow = [label: string, value: unknown];

/** O que quem dispara o alerta já sabe. Tudo opcional: o resto é buscado pela visita ou pela simulação. */
export interface AlertDetails {
  /** Pessoa com a sessão conferida (assinatura do nosso token). */
  who?: AlertPerson | null;
  /** O que foi digitado no login, sem confirmação de que é a pessoa. */
  typedLogin?: string | null;
  /** O que a pessoa fazia (ex.: "Enviando a proposta"). */
  doing?: string | null;
  /** Página de origem, sem parâmetros que possam ter segredo (`cleanUrl`). */
  page?: string | null;
  productId?: unknown;
  partnerId?: unknown;
  offer?: AlertOffer | null;
  origin?: AlertOrigin | null;
  /** Contas que usaram o IP nas últimas 24 h, já mascaradas (`recentAccounts`). */
  ipAccounts?: string[];
  /** Linhas próprias do alerta. */
  rows?: AlertRow[];
  /** Mostra as condições da simulação gravada (valor, entrada e parcelas). */
  showConditions?: boolean;
  /** true quando a visita e a simulação foram informadas por quem chama de fora (regra 5). */
  untrustedIds?: boolean;
}

/** Ids da jornada. */
export interface AlertIds {
  visitId?: string | null;
  visitUpdateId?: string | null;
  simulationId?: string | null;
  simulationUpdateId?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O id, se tiver o formato de um id nosso; senão, nada (um texto qualquer derrubaria a gravação do alerta). */
export const validId = (value: unknown): string | null => {
  const text = String(value ?? "").trim();
  return UUID.test(text) ? text : null;
};

/** Texto do valor, ou vazio quando não há o que mostrar. */
export function filled(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  return ["", "N/A", "null", "undefined", "NaN"].includes(text) ? "" : text;
}

/** Cópia sem `null`, texto vazio, lista vazia nem objeto vazio. `undefined` quando não sobra nada. */
export function prune(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(prune).filter((item) => item !== undefined);
    return items.length > 0 ? items : undefined;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).map(([key, item]) => [key, prune(item)] as const).filter(([, item]) => item !== undefined);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }
  return filled(value) === "" ? undefined : value;
}

// ---------------------------------------------------------------------------
// MÁSCARAS
// ---------------------------------------------------------------------------

/** Começo do texto e "***": dois caracteres, ou um quando o texto é curto. */
const maskStart = (text: string, max: number): string => `${text.slice(0, text.length > max ? max : 1)}***`;

/**
 * E-mail mascarado: jo***@dominio.com. O caractere invisível antes do ponto evita que o Gmail vire o domínio em link
 * (mesmo cuidado do alerta de usuários do backoffice).
 */
export function maskEmail(email: unknown): string {
  const text = filled(email);
  const at = text.lastIndexOf("@");
  if (at < 1 || at === text.length - 1) return "";
  return `${maskStart(text.slice(0, at), 2)}@${text.slice(at + 1).replaceAll(".", "\u200B.")}`;
}

/** true para um texto que é CPF ou CNPJ (11 ou 14 números, com ou sem pontuação). */
const isDocument = (text: string): boolean => /^[\d.\-/\s]+$/.test(text) && [11, 14].includes(text.replace(/\D/g, "").length);

/** Login mascarado: joa***. A Superbid aceita e-mail, login, CPF ou CNPJ: e-mail segue a regra dele; documento não vai. */
export function maskLogin(login: unknown): string {
  const text = filled(login);
  if (!text || isDocument(text)) return "";
  return text.includes("@") ? maskEmail(text) : maskStart(text, 3);
}

/** Confere os dígitos do CPF, para não esconder um código de 11 números que não é CPF. */
function isCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  const check = (size: number) => {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(digits[i]) * (size + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

/** Esconde e-mail, CPF, CNPJ e telefone que venham dentro de um texto livre. */
export function maskText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (email) => maskEmail(email))
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/g, "**.***.***/****-**")
    .replace(/\b\d{3}\.\d{3}\.\d{3}-?\d{2}\b/g, "***.***.***-**")
    .replace(/(?:\+55\s?)?\(\d{2}\)\s?9?\d{4}[-\s]?\d{4}\b/g, "(**) *****-****")
    .replace(/\b\d{11}\b/g, (digits) => (isCpf(digits) || /^[1-9]{2}9\d{8}$/.test(digits) ? "***********" : digits));
}

/** `maskText` em todos os textos de um valor (objeto, lista ou texto). */
export function maskDeep(value: unknown): unknown {
  if (typeof value === "string") return maskText(value);
  if (Array.isArray(value)) return value.map(maskDeep);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, maskDeep(item)]));
  }
  return value;
}

/** Parâmetros de endereço que podem ir no e-mail. Os demais (token, assinatura, destino do login) saem. */
const SAFE_PARAMS = ["flow", "action", "offer_id", "product_id", "visit_id", "visit_update_id", "utm_source", "utm_medium", "utm_campaign"];

/** Endereço só com os parâmetros de `SAFE_PARAMS`. O que não é endereço volta vazio. */
export function cleanUrl(value: unknown): string {
  const text = filled(value);
  if (!text) return "";
  try {
    const url = new URL(text, "https://app.local");
    for (const name of [...url.searchParams.keys()]) if (!SAFE_PARAMS.includes(name)) url.searchParams.delete(name);
    const path = `${url.pathname}${url.search}`;
    return maskText(url.origin === "https://app.local" ? path : `${url.origin}${path}`).slice(0, 300);
  } catch {
    return "";
  }
}

/** Pessoa em uma linha: e-mail e login mascarados e o código do usuário. Vazio quando não há nenhum. */
export function personText(person: AlertPerson | null | undefined): string {
  if (!person) return "";
  const email = maskEmail(person.email);
  const login = filled(person.login).toLowerCase() === filled(person.email).toLowerCase() ? "" : maskLogin(person.login);
  const userId = filled(person.userId);
  return [email, login && (login.includes("@") ? login : `login ${login}`), userId && `usuário ${userId}`].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------------------
// ORIGEM DA CHAMADA
// ---------------------------------------------------------------------------

/** Nome do navegador. Chamada de servidor (parceiro, rotina) não tem: volta vazio. */
function browserOf(userAgent: string): string {
  if (/Edg\//.test(userAgent)) return "Edge";
  if (/OPR\//.test(userAgent)) return "Opera";
  if (/Firefox\/|FxiOS\//.test(userAgent)) return "Firefox";
  if (/Chrome\/|CriOS\//.test(userAgent)) return "Chrome";
  if (/Safari\//.test(userAgent)) return "Safari";
  return "";
}

/** IP, cidade, navegador e sistema da chamada. `ip`: o IP já resolvido por quem chama. Nunca lança. */
export async function originFromRequest(req: Request, ip?: string): Promise<AlertOrigin> {
  try {
    const infra = await captureInfrastructure(req);
    const browser = browserOf(infra.user_agent ?? "");
    return {
      ip: ip || infra.ip_address, city: infra.city, state: infra.state, country: infra.country,
      browser, system: browser ? infra.operating_system : null,
    };
  } catch {
    return { ip };
  }
}

/** Origem em uma linha: "IP 200.0.0.1, São Paulo/SP, Chrome no Windows". */
export function originText(origin: AlertOrigin | null | undefined): string {
  if (!origin) return "";
  const ip = filled(origin.ip) === "0.0.0.0" ? "" : filled(origin.ip);
  const place = [filled(origin.city), filled(origin.state)].filter(Boolean).join("/") || filled(origin.country);
  const device = [filled(origin.browser), filled(origin.system)].filter(Boolean).join(" no ");
  return [ip && `IP ${ip}`, place, device].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------------------
// BUSCA NO BANCO
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

/** Resultado de uma consulta; erro ou nada encontrado vira `null` (regra 4). */
async function read<T = Row>(query: PromiseLike<{ data: unknown }>): Promise<T | null> {
  try {
    return ((await query).data as T | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * Espera uma consulta feita pela conexão direta (`sql`) e devolve as linhas dela.
 *
 * Com erro (banco fora, id fora do formato), devolve lista vazia em vez de lançar: é a regra 4 do topo, o alerta sai com
 * o que houver. Quem usa não distingue "não achei" de "não consegui ler", e nos dois casos a linha some do e-mail.
 */
async function rowsOf(query: PromiseLike<unknown>): Promise<Row[]> {
  try {
    return (await query) as Row[];
  } catch {
    return [];
  }
}

/** Tempo máximo da busca: o alerta é esperado por quem chama e não pode prender a resposta. */
const LOOKUP_TIMEOUT_MS = 5_000;

/** Espera `work` até `LOOKUP_TIMEOUT_MS`; depois disso, ou com erro, devolve `fallback`. */
async function withTimeout<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((done) => { timer = setTimeout(() => done(fallback), LOOKUP_TIMEOUT_MS); })]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

/** Quantas contas do IP aparecem no e-mail. */
const MAX_IP_ACCOUNTS = 5;

/**
 * Contas (mascaradas) das visitas abertas por um IP nas últimas 24 h, sem a pessoa `except`. Serve para a equipe ver se o
 * mesmo endereço está usando várias contas.
 *
 * Uma consulta só: as 100 visitas mais novas do IP (`visits`) e a dona de cada uma (`visit_entities`). Visita anônima não
 * tem dona e não entra. A mesma conta em várias visitas aparece uma vez, na ordem da visita mais nova. Mostra até
 * `MAX_IP_ACCOUNTS` contas e, passando disso, "e mais N". Nunca lança: com o banco fora, lista vazia.
 */
export function recentAccounts(ip: string, except?: string | null): Promise<string[]> {
  if (!filled(ip) || ip === "0.0.0.0") return Promise.resolve([]);
  const work = async (): Promise<string[]> => {
    const people = await rowsOf(sql`
      SELECT e.entity_id, e.email, e.entity_details->>'login' AS login
        FROM (SELECT id, created_at FROM visits
               WHERE ip_address = ${ip} AND created_at >= now() - interval '24 hours'
               ORDER BY created_at DESC LIMIT 100) v
        JOIN visit_entities e ON e.visit_id = v.id
       ORDER BY v.created_at DESC`);
    const byUser = new Map<string, string>();
    for (const person of people) {
      const userId = filled(person.entity_id);
      if (!userId || userId === filled(except) || byUser.has(userId)) continue;
      byUser.set(userId, personText({ email: person.email as string, login: person.login as string, userId }));
    }
    const list = [...byUser.values()];
    return list.length > MAX_IP_ACCOUNTS ? [...list.slice(0, MAX_IP_ACCOUNTS), `e mais ${list.length - MAX_IP_ACCOUNTS}`] : list;
  };
  return withTimeout(work(), []);
}

/** O que a visita e a simulação contam sobre o alerta. */
interface JourneyFacts {
  ids: AlertIds;
  person: AlertPerson | null;
  offer: AlertOffer | null;
  product: string;
  partner: string;
  conditions: string;
}

/** Oferta de uma linha de `visit_offers` ou `simulation_offers`. */
const offerOf = (row: Row | null | undefined): AlertOffer | null =>
  row
    ? {
      id: row.offer_id, description: row.offer_description, eventId: row.event_id, eventDescription: row.event_description,
      sellerId: row.seller_id, sellerName: filled(row.trade_name) || row.legal_name,
    }
    : null;

const money = (value: unknown): string =>
  filled(value) && Number.isFinite(Number(value)) ? Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "";

/** Condições simuladas em uma linha. Só o que existe. */
export function conditionsText(sim: Row | null | undefined): string {
  if (!sim) return "";
  const value = money(sim.requested_value);
  const entry = Number(sim.down_payment_amount) > 0 ? money(sim.down_payment_amount) : "";
  const financed = money(sim.financed_amount);
  const installment = Number(sim.installment_value) > 0 ? money(sim.installment_value) : "";
  const count = Number(sim.installments) > 0 ? String(sim.installments) : "";
  return [
    value && `valor ${value}`,
    entry && `entrada ${entry}`,
    financed && `financiado ${financed}`,
    count && (installment ? `${count} parcelas de ${installment}` : `${count} parcelas`),
  ].filter(Boolean).join(", ");
}

/**
 * Busca, pela visita e pela simulação, a pessoa, a oferta, o produto e o parceiro.
 *
 * Ordem das leituras:
 * 1. a simulação (`simulations`), que também diz de qual visita é, quando a chamada não disse;
 * 2. a visita e a dona dela (`visits` e `visit_entities`, numa consulta só);
 * 3. a conferência da regra 5: id que veio de fora só vale se existir e for da mesma pessoa;
 * 4. ao mesmo tempo, os 20 últimos passos da visita (`visit_updates`, de onde saem produto e parceiro) e a oferta, da
 *    simulação (`simulation_offers`) ou, sem ela, a última da visita (`visit_offers`);
 * 5. os nomes do produto e do parceiro (`product_types` e `partners`).
 *
 * Os passos 1 a 4 usam a conexão direta; o 5, o cliente de quem chama. Leitura que falha conta como não encontrada.
 */
async function loadJourney(client: SupabaseClient, given: AlertIds, details: AlertDetails): Promise<JourneyFacts> {
  let simulationId = validId(given.simulationId);
  let visitId = validId(given.visitId);
  let visitUpdateId = validId(given.visitUpdateId);
  const simulationUpdateId = validId(given.simulationUpdateId);

  // Simulação que ainda não foi gravada (alerta no meio da simulação) não tem linha: segue pela visita
  let sim = simulationId
    ? (await rowsOf(sql`
        SELECT visit_id, entity_id, email, entity_details->>'login' AS login, product_id, partner_id,
               requested_value, down_payment_amount, financed_amount, installments, installment_value
          FROM simulations WHERE id = ${simulationId}`))[0] ?? null
    : null;
  if (details.untrustedIds && simulationId && (!sim || (visitId && sim.visit_id !== visitId))) {
    sim = null;
    simulationId = null;
  }
  visitId ??= validId(sim?.visit_id);

  // Uma linha quando a visita existe; sem dono (visita anônima), as colunas da pessoa vêm vazias
  const [visit] = visitId
    ? await rowsOf(sql`
        SELECT v.id, e.entity_id, e.email, e.entity_details->>'login' AS login
          FROM visits v
          LEFT JOIN visit_entities e ON e.visit_id = v.id
         WHERE v.id = ${visitId}
         LIMIT 1`)
    : [];
  let entity: Row | null = visit && filled(visit.entity_id) ? visit : null;

  if (details.untrustedIds) {
    // Regra 5: visita que não existe, ou de outra pessoa, não entra no e-mail
    const owner = filled(entity?.entity_id) || filled(sim?.entity_id);
    const caller = filled(details.who?.userId);
    if ((visitId && !visit) || (owner && caller && owner !== caller)) {
      return { ids: {}, person: null, offer: null, product: "", partner: "", conditions: "" };
    }
    // Sem sessão não dá para dizer que quem chama é o dono da visita
    if (!caller) { entity = null; if (sim) sim = { ...sim, entity_id: null, email: null, login: null }; }
  }

  const [update, simOffer, visitOffer] = await Promise.all([
    visitId
      ? rowsOf(sql`
          SELECT id, product_id, partner_id FROM visit_updates
           WHERE visit_id = ${visitId} ORDER BY created_at DESC LIMIT 20`)
      : null,
    simulationId && sim
      ? rowsOf(sql`
          SELECT offer_id, offer_description, event_id, event_description, seller_id, trade_name, legal_name
            FROM simulation_offers WHERE simulation_id = ${simulationId} LIMIT 1`)
      : null,
    visitId
      ? rowsOf(sql`
          SELECT offer_id, offer_description, event_id, event_description, seller_id, trade_name, legal_name
            FROM visit_offers WHERE visit_id = ${visitId} ORDER BY created_at DESC LIMIT 1`)
      : null,
  ]);
  if (details.untrustedIds && visitUpdateId && !update?.some((u) => u.id === visitUpdateId)) visitUpdateId = null;

  const productId = filled(details.productId) || filled(sim?.product_id) || filled(update?.find((u) => filled(u.product_id))?.product_id);
  const partnerId = filled(details.partnerId) || filled(sim?.partner_id) || filled(update?.find((u) => filled(u.partner_id))?.partner_id);
  const [product, partner] = await Promise.all([
    /^\d+$/.test(productId) ? read(client.from("product_types").select("name").eq("id", Number(productId)).maybeSingle()) : null,
    /^\d+$/.test(partnerId) ? read(client.from("partners").select("name").eq("id", Number(partnerId)).maybeSingle()) : null,
  ]);

  const owner = entity ?? sim;
  return {
    ids: { visitId, visitUpdateId, simulationId, simulationUpdateId },
    person: owner ? { email: owner.email as string, login: owner.login as string, userId: owner.entity_id as string } : null,
    offer: offerOf(simOffer?.[0]) ?? offerOf(visitOffer?.[0]),
    product: filled(product?.name),
    partner: filled(partner?.name),
    conditions: conditionsText(sim),
  };
}

/** Número e descrição juntos: "987654 - Caminhão". */
const pair = (id: unknown, name: unknown): string => [filled(id), maskText(filled(name)).slice(0, 200)].filter(Boolean).join(" - ");

/** Hora do alerta, de Brasília. */
const nowInBrasilia = (): string =>
  new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" });

/**
 * Linhas do e-mail, na ordem em que aparecem e sem as vazias, e os ids que valem. Pessoa com sessão conferida aparece
 * como "Quem tentou"; a que vem da visita, como "Cliente".
 */
export async function buildAlertRows(client: SupabaseClient, given: AlertIds, details: AlertDetails = {}): Promise<{ rows: [string, string][]; ids: AlertIds }> {
  const ids: AlertIds = {
    visitId: validId(given.visitId), visitUpdateId: validId(given.visitUpdateId),
    simulationId: validId(given.simulationId), simulationUpdateId: validId(given.simulationUpdateId),
  };
  const nothing: JourneyFacts = { ids: details.untrustedIds ? {} : ids, person: null, offer: null, product: "", partner: "", conditions: "" };
  const journey = await withTimeout(loadJourney(client, given, details), nothing);

  // A sessão diz login e código; o e-mail vem do cadastro gravado na visita da mesma pessoa
  const sameUser = filled(details.who?.userId) !== "" && filled(details.who?.userId) === filled(journey.person?.userId);
  const who = details.who ? { ...details.who, email: details.who.email || (sameUser ? journey.person?.email : null) } : null;

  // A oferta que quem chama informou vale; a da visita só completa quando é a mesma, ou quando ninguém informou
  const known = details.offer && filled(details.offer.id) ? details.offer : null;
  const saved = journey.offer;
  const offer = known && filled(known.id) !== filled(saved?.id)
    ? known
    : saved && { ...saved, ...(prune(known ?? {}) as AlertOffer | undefined) };

  const all: AlertRow[] = [
    ["Quem tentou", personText(who)],
    ["Tentou entrar com", maskLogin(details.typedLogin) && `${maskLogin(details.typedLogin)} (login não confirmado)`],
    ["Cliente", who ? "" : personText(journey.person)],
    ["O que fazia", details.doing],
    ["Página", cleanUrl(details.page)],
    ["Visita", journey.ids.visitId],
    ["Simulação", journey.ids.simulationId],
    ["Produto", journey.product],
    ["Parceiro", journey.partner],
    ["Oferta", pair(offer?.id, offer?.description)],
    ["Evento", pair(offer?.eventId, offer?.eventDescription)],
    ["Vendedor", pair(offer?.sellerId, offer?.sellerName)],
    ["Condições", details.showConditions ? journey.conditions : ""],
    ...(details.rows ?? []),
    ["De onde", originText(details.origin)],
    ["Contas que usaram este IP em 24 h", (details.ipAccounts ?? []).join("; ")],
    ["Quando", nowInBrasilia()],
  ];
  // Linha própria do alerta com o mesmo nome (ex.: condições ainda não gravadas) vale no lugar da buscada
  const rows = new Map<string, string>();
  for (const [label, value] of all) if (filled(value)) rows.set(label, filled(value));
  return { rows: [...rows], ids: journey.ids };
}
