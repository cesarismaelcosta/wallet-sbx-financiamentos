/**
 * @fileoverview Busca de um lote pelo id na API de ofertas da Superbid (offer-query)
 * @path supabase/functions/_shared/upstream-offer.ts
 *
 * Usada por `sbx-offer` e por `hydrate-data.ts` (fetchOfferUpstream).
 *
 * - 1ª tentativa: a mesma consulta de sempre, com `searchType=opened` (lotes abertos de eventos
 *   públicos).
 * - 2ª tentativa, só se a 1ª não achar o lote: sem `searchType`. Com `searchType=opened` a API não
 *   devolve lote de evento privado (`auction.permissionTypeId = 2`). Sem ele, devolve também lote
 *   encerrado, então só aceita lote de evento privado que esteja aberto (`statusId = 1`, sem
 *   `offerStatus.closed`/`removed`). Qualquer outro resultado = lote não encontrado (null).
 * - Se a rota aceita lote de evento privado é decidido depois, com a regra da rota
 *   (`rules.allow_private_events`, ver `isPrivateEventBlocked` em `orchestrator-configs.ts`).
 *
 * Erro HTTP da Superbid: lança `UpstreamOfferHttpError` (quem chama decide a mensagem).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

/** `auction.permissionTypeId` de evento privado na API de ofertas (público = 1). */
export const PRIVATE_EVENT_PERMISSION_TYPE_ID = 2;

/** Campos do lote usados aqui (o restante do objeto segue para quem chamou). */
export interface UpstreamOfferStatusFields {
  statusId?: number | null;
  offerStatus?: { closed?: boolean; removed?: boolean } | string | null;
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
 * Busca o lote pelo id: aberto de evento público ou, na falta dele, aberto de evento privado.
 * @returns O lote cru da Superbid ou null (inexistente, encerrado ou fora da API).
 */
export async function findUpstreamOffer<T extends UpstreamOfferStatusFields>(
  baseUrl: string,
  offerId: string,
  init: RequestInit,
): Promise<T | null> {
  const opened = await fetchFirstOffer<T>(baseUrl, offerId, true, init);
  if (opened) return opened;

  const any = await fetchFirstOffer<T>(baseUrl, offerId, false, init);
  return any && isPrivateEventOffer(any) && isOpenOffer(any) ? any : null;
}
