/**
 * @fileoverview Busca de um lote pelo id na API de ofertas da Superbid (offer-query)
 * @path supabase/functions/_shared/upstream-offer.ts
 *
 * Usada por `sbx-offer`, `hydrate-data.ts` (fetchOfferUpstream), `screening-run.ts` e `offer-status.ts`.
 *
 * - 1ª tentativa: a mesma consulta de sempre, com `searchType=opened` (lotes abertos de eventos
 *   públicos).
 * - 2ª tentativa, só se a 1ª não achar o lote: sem `searchType`. Com `searchType=opened` a API não
 *   devolve lote de evento privado (`auction.permissionTypeId = 2`) nem lote com o leilão terminado e ainda sem
 *   venda (ex.: Oroch 5141528 em 01/01/2027: `statusId` 1, `closed`/`sold` false, `giveYourBid` false, data vencida).
 *   Aceita o lote de qualquer evento com `statusId = 1`, o mesmo recorte da lista de ofertas (`offer-query.ts`): se o lote
 *   aparece na lista, a simulação segue, como na página do lote na Superbid, também vendido (o card mostra o selo). Qualquer outro
 *   resultado = lote não encontrado (null, OFFER_NOT_FOUND).
 * - Se a rota aceita lote de evento privado é decidido depois, com a regra da rota
 *   (`rules.allow_private_events`, ver `isPrivateEventBlocked` em `orchestrator-configs.ts`).
 *
 * Erro HTTP da Superbid: lança `UpstreamOfferHttpError` (quem chama decide a mensagem).
 *
 * Vários lotes de uma vez (`fetchOffersByIdsRaw`): filtro `id:[...]` em grupos de 60, sem `searchType`, devolvendo
 * também os lotes não abertos. `classifyOfferAvailable` diz se o lote está aberto para negócio (campo
 * `offer_available` de `visit_offers` e `simulation_offers`). Teste da API de 26/12/2026: lote em leilão vem com
 * `available` = false e `giveYourBid` = true, e lote com a data de fim vencida vem com `statusId` 1 e `closed` = false;
 * por isso a regra junta os três campos de negócio e a data de fim.
 *
 * Data de fim: as consultas pedem `timeZoneId=America/Sao_Paulo` e a Superbid devolve a hora de São Paulo sem dizer o fuso
 * ("2026-12-31 10:59:00"). `upstreamDateMs` lê esse texto como hora de São Paulo; lido direto, o servidor (em UTC) entenderia
 * 3 horas antes.
 *
 * Histórico:
 * - 01/01/2027: 2ª tentativa aceita lote de evento público também (leilão terminado e ainda sem venda, que a Superbid
 *   mostra com o botão de simular), com o mesmo recorte da lista (`statusId` 1); antes, só de evento privado aberto, e o
 *   cliente que vinha da Superbid caía na tela de erro.
 * - 27/12/2026: `upstreamDateMs`: a data de fim é lida como hora de São Paulo (antes, o lote contava como encerrado 3 horas
 *   antes do fim). `fetchOffersByIdsRaw` para no limite de tempo de quem chama, também durante a leitura da resposta.
 * - 26/12/2026: `fetchOffersByIdsRaw`, `classifyOfferAvailable` e os campos de negócio em
 *   `UpstreamOfferStatusFields` (tela Simulações e status dos lotes).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

/** `auction.permissionTypeId` de evento privado na API de ofertas (público = 1). */
export const PRIVATE_EVENT_PERMISSION_TYPE_ID = 2;

/** Campos do lote usados aqui (o restante do objeto segue para quem chamou). */
export interface UpstreamOfferStatusFields {
  statusId?: number | null;
  offerStatus?: {
    closed?: boolean;
    removed?: boolean;
    sold?: boolean;
    available?: boolean;
    giveYourBid?: boolean;
    makeYourProposal?: boolean;
  } | string | null;
  /** Data de fim do lote: hora de São Paulo, sem fuso ("AAAA-MM-DD HH:MM:SS"). Ler com `upstreamDateMs`. */
  endDate?: string | null;
  auction?: { permissionTypeId?: number | null } | null;
}

/** Resposta HTTP de erro da API de ofertas. */
export class UpstreamOfferHttpError extends Error {
  constructor(public readonly status: number) {
    super(`UPSTREAM_HTTP_${status}`);
    this.name = "UpstreamOfferHttpError";
  }
}

/** O lote é de evento privado. */
export function isPrivateEventOffer(offer: UpstreamOfferStatusFields | null | undefined): boolean {
  return Number(offer?.auction?.permissionTypeId) === PRIVATE_EVENT_PERMISSION_TYPE_ID;
}

/** O lote está aberto: `statusId = 1` e não encerrado nem removido. */
export function isOpenOffer(offer: UpstreamOfferStatusFields | null | undefined): boolean {
  if (!offer || Number(offer.statusId) !== 1) return false;
  const status = typeof offer.offerStatus === "object" && offer.offerStatus ? offer.offerStatus : {};
  return status.closed !== true && status.removed !== true;
}

/** Parâmetros da consulta de um lote pelo id (iguais aos de antes, menos o `searchType` na 2ª). */
function offerParams(offerId: string, onlyOpened: boolean): string {
  const params = new URLSearchParams({
    portalId: "[2,15]",
    locale: "pt_BR",
    timeZoneId: "America/Sao_Paulo",
    filter: `id:[${offerId}]`,
    pageNumber: "1",
    pageSize: "15",
    orderBy: "price:desc",
    requestOrigin: "marketplace",
  });
  if (onlyOpened) {
    params.set("searchType", "opened");
    params.set("preOrderBy", "orderByFirstOpenedOffersAndSecondHasPhoto");
  }
  return params.toString();
}

/** Uma consulta à API; devolve o primeiro lote ou null. */
async function fetchFirstOffer<T>(baseUrl: string, offerId: string, onlyOpened: boolean, init: RequestInit): Promise<T | null> {
  const response = await fetch(`${baseUrl}/offers/?${offerParams(offerId, onlyOpened)}`, init);
  if (!response.ok) throw new UpstreamOfferHttpError(response.status);
  const data = (await response.json().catch(() => ({}))) as { offers?: T[] };
  return data.offers?.[0] ?? null;
}

/**
 * Busca o lote pelo id: aberto (`searchType=opened`) ou, na falta dele, de qualquer evento com `statusId` 1, o recorte da
 * lista de ofertas (evento privado, ou leilão terminado e ainda sem venda).
 * @returns O lote cru da Superbid ou null (inexistente, fechado, removido ou fora da API).
 */
export async function findUpstreamOffer<T extends UpstreamOfferStatusFields>(
  baseUrl: string,
  offerId: string,
  init: RequestInit,
): Promise<T | null> {
  const opened = await fetchFirstOffer<T>(baseUrl, offerId, true, init);
  if (opened) return opened;

  const any = await fetchFirstOffer<T>(baseUrl, offerId, false, init);
  // Mesmo recorte da lista de ofertas (`statusId:1`, offer-query.ts): se o lote aparece na lista, a simulação segue
  return any && Number(any.statusId) === 1 ? any : null;
}

/** Tamanho do grupo na consulta de vários lotes pelo id (mesmo do Screening). */
export const OFFER_IDS_BATCH = 60;

/** Lote como volta na consulta pelo id: o id, o preço e os campos de situação. */
export interface UpstreamOfferWithId extends UpstreamOfferStatusFields {
  id?: number | string | null;
  price?: number | null;
  offerDetail?: { referenceValue?: number | null } | null;
}

/**
 * Busca vários lotes pelo id, em grupos de 60 (`filter=id:[...]`, sem `searchType`): devolve também os lotes
 * encerrados, vendidos e removidos que a API ainda tem. Lote que não volta não está na lista.
 * Com `init.signal`, o limite vale para todos os grupos juntos: passou, lança o erro do limite e nada é devolvido.
 */
export async function fetchOffersByIdsRaw(baseUrl: string, offerIds: string[], init: RequestInit): Promise<UpstreamOfferWithId[]> {
  const ids = [...new Set(offerIds.filter((id) => /^\d+$/.test(id)))];
  const offers: UpstreamOfferWithId[] = [];
  for (let i = 0; i < ids.length; i += OFFER_IDS_BATCH) {
    const batch = ids.slice(i, i + OFFER_IDS_BATCH);
    const params = new URLSearchParams({
      portalId: "[2,15]",
      locale: "pt_BR",
      timeZoneId: "America/Sao_Paulo",
      filter: `id:[${batch.join(",")}]`,
      pageNumber: "1",
      pageSize: String(batch.length),
      requestOrigin: "marketplace",
    });
    const response = await fetch(`${baseUrl}/offers/?${params.toString()}`, init);
    if (!response.ok) throw new UpstreamOfferHttpError(response.status);
    const data = (await response.json().catch(() => ({}))) as { offers?: UpstreamOfferWithId[] };
    // Limite estourado no meio da resposta: é falha, e não "nenhum lote"
    init.signal?.throwIfAborted();
    offers.push(...(Array.isArray(data.offers) ? data.offers : []));
  }
  return offers;
}

/** Data da Superbid em milissegundos. Sem fuso no texto, é hora de São Paulo (-03:00, sem horário de verão); inválida = NaN. */
export function upstreamDateMs(value: string): number {
  const text = value.trim().replace(" ", "T");
  return new Date(/T.*(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text.includes("T") ? text : `${text}T00:00:00`}-03:00`).getTime();
}

/**
 * O lote está aberto para negócio (`offer_available`): aberto (`isOpenOffer`), não vendido, com um dos campos de
 * negócio ligado (`available`, `giveYourBid` ou `makeYourProposal`) e com a data de fim no futuro (sem data = não
 * conta). Lote que não voltou na consulta (`null`) = false.
 */
export function classifyOfferAvailable(offer: UpstreamOfferStatusFields | null | undefined, now: Date = new Date()): boolean {
  if (!offer || !isOpenOffer(offer)) return false;
  const status = typeof offer.offerStatus === "object" && offer.offerStatus ? offer.offerStatus : {};
  if (status.sold === true) return false;
  if (!(status.available === true || status.giveYourBid === true || status.makeYourProposal === true)) return false;
  if (offer.endDate) {
    const end = upstreamDateMs(offer.endDate);
    if (!Number.isNaN(end) && end <= now.getTime()) return false;
  }
  return true;
}

/** Valor atual do lote, como na `hydrate-data`: o preço ou, sem ele, o valor de referência. */
export function upstreamOfferValue(offer: UpstreamOfferWithId | null | undefined): number | null {
  const value = offer?.price || offer?.offerDetail?.referenceValue || 0;
  return value > 0 ? value : null;
}
