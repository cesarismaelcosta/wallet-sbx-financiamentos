/**
 * @fileoverview SimulationCard — card da tela Simulações do cliente (/produtos/simulacoes)
 * @path src/features/financial-hub/components/shared/simulations/SimulationCard.tsx
 *
 * Mesmo padrão visual do card de ofertas (`renderes/CardOfferV.tsx`), reaproveitando os helpers dele
 * (`PhotoCarousel`, `ModalityTag`, `getOfferCategory`, `getSuperbidUrl`, `formatEventDate`): carrossel de
 * fotos e placeholder "Foto Indisponível", selos azuis sobre a foto (Encerrada/Expirada), faixa de
 * modalidade + link para o Superbid, linha "Lote # · Oferta", título em maiúscula e o painel de valor.
 * Os ajustes da simulação: "Simulado em", status, aviso de valor alterado e o botão "Simular novamente".
 * Cada produto (`products/<tipo>/<produto>/simulations/`) escolhe as linhas; regras em
 * `simulations/simulation-rules.ts`. Sem lote (seguro), o card não mostra foto nem bloco de oferta.
 *
 * Layout: no desktop o card é horizontal (foto à esquerda, dados no meio, valores/ações à direita, no
 * padrão do `ScreeningOfferRow`); no celular inverte e fica vertical (foto no topo, dados, valores).
 * O skeleton espelho é `SimulationCardSkeleton` (mesmas medidas, horizontal/vertical).
 *
 * Aviso de valor alterado (texto aprovado em 26/12/2026): "Valor atual: R$ X em DD/MM/AAAA HH:MM. O valor pode
 * mudar até o fim do evento."
 *
 * Histórico:
 * - 26/12/2026: valor simulado no rodapé do meio; painel lateral abre só pelo nome (como em ofertas), não pela foto.
 * - 26/12/2026: card horizontal no desktop / vertical no celular (base ScreeningOfferRow); botão WhatsApp simples
 *   ("Continuar pelo WhatsApp / Falar agora com um especialista") nas válidas/expiradas quando há número.
 * - 26/12/2026: slot `extra` no painel de valor (grade de parcelas do cartão); logo do banco centralizado na vertical com o bloco título+valor; mais respiro antes do botão.
 * - 26/12/2026: status vira tag azul na foto (Pré-aprovado/Sem ofertas/Expirada/Encerrada); data na tag preta; expirada/encerrada mostra o valor do lote; logo do banco no topo direito (sem a linha Banco).
 * - 26/12/2026: expirada/encerrada mostra só o botão (sem valores nem status); "Sem ofertas" esconde só os valores; aviso de valor vira link sutil que abre o painel; selos EXPIRADA/ENCERRADA no feminino (Expirada em preto).
 * - 26/12/2026: sem vendedor/local (menos importante aqui); VALOR alinhado entre cards; botão no rodapé.
 * - 26/12/2026: "Simulado em" vira tag azul sobre a foto (hora em fonte menor); sem foto, fica no corpo.
 * - 26/12/2026: refeito no padrão visual do card de ofertas (foto/carrossel, selos, modalidade, vendedor,
 *   local, painel de valor, botão igual). Antes era um card próprio fora do padrão.
 * - 26/12/2026: criação.
 */

import { ArrowLeft, ArrowRight, ExternalLink, Loader2, MapPin, MessageCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import {
  ModalityTag,
  getOfferCategory,
  getSuperbidUrl,
  formatEventDate,
  type CardOfferData,
  type CardEventData,
} from "@/features/financial-hub/components/shared/renderes/CardOfferV";
import { BRL, formatDate } from "@/features/financial-hub/components/shared/formatters";
import {
  offerValueChanged,
  type CustomerOffer,
} from "@/features/financial-hub/simulations/simulation-rules";

/** Uma linha do card: rótulo e valor. Linha sem valor não aparece. A primeira vira o valor em destaque. */
export interface SimulationCardRow {
  label: string;
  value: ReactNode | null | undefined;
}

/** Propriedades do card base. */
export interface SimulationCardProps {
  /** Título de reserva (usado quando não há lote, ex.: seguro). Com lote, vale a descrição da oferta. */
  title: string;
  /** Data e hora da simulação ou da ida ao parceiro. */
  createdAt: string;
  /** Status da simulação (`status_types`). */
  statusName?: string | null;
  /** Selo "Encerrada" (lote fora de negócio). */
  closed?: boolean;
  /** Selo "Expirada" (passou a validade). */
  expired?: boolean;
  rows: SimulationCardRow[];
  /** Lote da simulação (campos do card de ofertas + situação). Sem ele, card simples (seguro). */
  offer?: CustomerOffer | null;
  /** Texto curto acima do botão (ex.: tabela de fatores nova no cartão). */
  note?: string | null;
  /** Mostra "Simular novamente". */
  onSimulateAgain?: () => void;
  simulating?: boolean;
  /** Erro da última tentativa, mostrado dentro do card. */
  error?: string | null;
  /** Abre o painel lateral do lote (foto e título viram clicáveis). Só nas publicadas, com lote. */
  onOpenDetail?: () => void;
  /** Esconde os valores da simulação (sem alterar o status): ex.: "Sem ofertas". Mostra só status + botão. */
  noValues?: boolean;
  /** Logo do banco (financial_institution.logo_url), no canto superior direito do painel de valor. */
  bankLogoUrl?: string | null;
  bankName?: string | null;
  /** Conteúdo extra no painel de valor, abaixo das linhas (ex.: grade de parcelas do cartão). Some na expirada/encerrada. */
  extra?: ReactNode;
  /** Contato de WhatsApp do parceiro (integration_details). Com ele, nas válidas/expiradas aparece o botão. */
  whatsappContact?: string | null;
  /** Selo de parceria do config (financiamento): box "Parceria com: <nome>" no topo da coluna, à direita. Cartão não usa. */
  partnership?: { label: string | null; name: string | null } | null;
  /** Esconde o sufixo de métrica (/UN, /PC) no valor em destaque. Usado no financiamento, cujo destaque é a parcela/mês. */
  hideValueMetric?: boolean;
  /** Alinhamento da coluna de valores à direita: "center" (padrão) ou "left" (ex.: cartão). */
  valueAlign?: "center" | "left";
  /** Conteúdo no meio do card para produtos sem lote (ex.: crédito): o que o cliente informou. */
  middleInfo?: ReactNode;
}

/** Placeholder da foto, igual ao card de ofertas. */
const PHOTO_UNAVAILABLE = (
  <div className="absolute inset-0 flex items-center justify-center bg-neutral-100 text-xs font-bold uppercase tracking-wider text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
    Foto Indisponível
  </div>
);

/** Selo sobre a foto (mesmo padrão dos selos do card de ofertas): azul por padrão, preto para "Expirada". */
function PhotoBadge({ children, tone = "blue" }: { children: ReactNode; tone?: "blue" | "black" }) {
  return (
    <span
      className={`${tone === "black" ? "bg-neutral-900" : "bg-[#2246A7]"} text-white font-mono text-[9px] font-light uppercase tracking-[0.18em] px-2 py-1 rounded-none`}
    >
      {children}
    </span>
  );
}

/** Monta o link do WhatsApp a partir do contato (URL pronta ou número) + mensagem institucional. */
function whatsappUrl(contact: string, productName: string): string {
  const msg = `Olá! Estou na Superbid e gostaria de mais informações sobre ${productName}.`;
  if (contact.startsWith("http")) return `${contact}?text=${encodeURIComponent(msg)}`;
  const digits = contact.replace(/[^0-9]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/**
 * Card de uma simulação, no padrão visual do card de ofertas.
 * Horizontal no desktop (foto · dados · valores) e vertical no celular.
 */
export function SimulationCard({
  title,
  createdAt,
  statusName,
  closed,
  expired,
  rows,
  offer,
  note,
  onSimulateAgain,
  simulating,
  error,
  onOpenDetail,
  noValues,
  bankLogoUrl,
  bankName,
  extra,
  whatsappContact,
  partnership,
  hideValueMetric,
  valueAlign = "center",
  middleInfo,
}: SimulationCardProps) {
  const created = formatDate(createdAt);
  const visibleRows = rows.filter(
    (row) => row.value !== null && row.value !== undefined && row.value !== "",
  );
  const hasOffer = Boolean(offer);
  // Expirada/encerrada esconde os valores da simulação (só o botão). "Sem ofertas" (noValues) esconde só os valores.
  const hideRows = Boolean(closed || expired || noValues);
  // Status na tag azul da foto (chama atenção): Encerrada > Expirada > status da simulação. A data fica na tag preta.
  const displayStatus = closed ? "Encerrada" : expired ? "Expirada" : statusName || null;
  // WhatsApp: nas válidas (publicadas) e expiradas, não nas encerradas. Precisa do contato.
  const showWhatsapp = Boolean(whatsappContact) && !closed;
  // Coluna da direita só aparece quando tem algo (valores, parcelas, aviso, erro ou botões). Na encerrada
  // fica vazia, então some junto com a linha divisória — o meio e a foto ocupam o espaço direto.
  const hasRightColumn =
    Boolean(bankLogoUrl) ||
    (!hideRows && visibleRows.length > 0) ||
    (!hideRows && Boolean(extra)) ||
    (!hideRows && Boolean(note)) ||
    Boolean(error) ||
    Boolean(partnership?.name) ||
    Boolean(onSimulateAgain) ||
    showWhatsapp;

  // Dados do lote no formato do card de ofertas (mesmos helpers de modalidade, preço e link).
  const offerData: CardOfferData = {
    offer_id: offer?.offer_id ?? undefined,
    offer_description: offer?.offer_description ?? undefined,
    offer_value: offer?.offer_value ?? undefined,
    offer_type_id: offer?.offer_type_id ?? undefined,
    is_shopping: offer?.is_shopping ?? undefined,
    lot_number: offer?.lot_number ?? undefined,
    price_formatted: offer?.price_formatted ?? undefined,
    system_metric: offer?.system_metric ?? undefined,
    photos: offer?.photos ?? undefined,
    location: offer?.location
      ? { city: offer.location.city ?? undefined, state: offer.location.state ?? undefined }
      : undefined,
    offer_status_sold: offer?.offer_status_sold ?? undefined,
  };
  const eventData: CardEventData = offer?.event
    ? {
        event_end_date: offer.event.event_end_date ?? undefined,
        modality_id: offer.event.modality_id ?? undefined,
        modality_desc: offer.event.modality_desc ?? undefined,
      }
    : {};
  const sortedPhotos = [...(offer?.photos ?? [])]
    .sort((a, b) => (a.highlight === b.highlight ? 0 : a.highlight ? -1 : 1))
    .map((p) => p.link)
    .filter((l): l is string => !!l);

  const offerDesc = offerData.offer_description || title || "Produto sem descrição";

  const formattedDate = formatEventDate(eventData.event_end_date);
  const offerCategory = getOfferCategory(offerData, eventData, formattedDate);
  const isLeilao = offerCategory === "leilao_tradicional";
  const isTomadaDePreco = offerCategory === "tomada_de_preco";
  const showMetric = !isLeilao && !isTomadaDePreco && !!offerData.system_metric;

  return (
    <article className="group flex flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900 md:min-h-[200px] md:flex-row">
      {/* FOTO — topo no celular, esquerda no desktop */}
      {hasOffer && (
        <div
          className={`relative h-44 w-full shrink-0 overflow-hidden md:h-auto md:w-72 ${sortedPhotos.length ? "bg-neutral-900" : "bg-neutral-100 dark:bg-neutral-800"}`}
        >
          <PhotoCarousel
            photos={sortedPhotos}
            alt={offerDesc}
            noUpscale
            imgClassName={`object-cover ${expired || closed ? "grayscale" : ""}`}
            emptyContent={PHOTO_UNAVAILABLE}
            errorContent={PHOTO_UNAVAILABLE}
            prevIcon={<ArrowLeft size={16} strokeWidth={1.5} />}
            nextIcon={<ArrowRight size={16} strokeWidth={1.5} />}
            buttonClassName="bg-neutral-900/40 hover:bg-neutral-900/60 backdrop-blur-sm text-white p-1.5 transition-all opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
          />
          {/* Status na tag azul (chama atenção): Pré-aprovado / Sem ofertas / Expirada / Encerrada */}
          {displayStatus && (
            <span className="absolute top-2 left-2 z-10">
              <PhotoBadge>{displayStatus}</PhotoBadge>
            </span>
          )}
          {/* Data da simulação na tag preta (hora em fonte menor) */}
          <span className="absolute bottom-2 left-2 z-10 bg-neutral-900 text-white font-mono text-[9px] font-light uppercase tracking-[0.18em] px-2 py-1 rounded-none">
            Simulado em {created.d} <span className="text-[8px] opacity-90">{created.h}</span>
          </span>
        </div>
      )}

      {/* MEIO — modalidade, lote/oferta, título */}
      <div className="flex min-w-0 flex-1 flex-col px-4 py-4 md:px-5">
        {hasOffer && (
          <div className="flex shrink-0 items-center justify-between gap-2">
            <ModalityTag category={offerCategory} formattedDate={formattedDate} />
            <a
              href={getSuperbidUrl(offerData)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ver oferta no Superbid"
              className="ml-auto p-1 text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            >
              <ExternalLink size={18} strokeWidth={1.5} />
            </a>
          </div>
        )}

        <div className="mt-2 space-y-1">
          {/* Lote · Oferta · Encerra numa linha só (como no card do screening). */}
          {hasOffer && (offer?.lot_number || offer?.offer_id) && (
            <div className="truncate text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {offer?.lot_number ? `Lote #${offer.lot_number}` : ""}
              {offer?.offer_id ? `${offer?.lot_number ? " · " : ""}Oferta ${offer.offer_id}` : ""}
              {!isLeilao && formattedDate !== "—" ? ` · Encerra ${formattedDate}` : ""}
            </div>
          )}
          <h3
            onClick={onOpenDetail}
            className={`line-clamp-2 text-[13px] font-normal uppercase leading-snug text-neutral-900 dark:text-neutral-100 md:text-sm ${onOpenDetail ? "cursor-pointer hover:underline" : ""}`}
          >
            {offerDesc}
          </h3>
          {/* Infos do lote (como no card do screening): categoria·subcategoria, local, vendedor, evento. */}
          {hasOffer && (
            <div className="space-y-0.5 pt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
              {(offer?.category || offer?.subcategory) && (
                <div className="truncate">
                  {[offer?.category, offer?.subcategory].filter(Boolean).join(" · ")}
                </div>
              )}
              {(offer?.location?.city || offer?.location?.state) && (
                <div className="flex items-center gap-1">
                  <MapPin size={12} className="shrink-0" />
                  <span className="truncate">
                    {[offer?.location?.city, offer?.location?.state].filter(Boolean).join(" - ")}
                  </span>
                </div>
              )}
              {offer?.seller?.trade_name && (
                <div className="truncate">
                  Vendedor: <span className="uppercase">{offer.seller.trade_name}</span>
                </div>
              )}
              {offer?.event_description && (
                <div className="truncate">Evento: {offer.event_description}</div>
              )}
            </div>
          )}
        </div>

        {/* Sem foto (seguro/crédito): a data e o status vão aqui (não há foto para as tags). */}
        {!hasOffer && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 pt-1 text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
            <span>
              Simulado em {created.d} <span className="text-[10px]">{created.h}</span>
            </span>
            {displayStatus && (
              <span className="uppercase text-neutral-400 dark:text-neutral-500">
                {displayStatus}
              </span>
            )}
          </div>
        )}

        {/* Infos informadas pelo cliente (ex.: crédito — valor do imóvel/veículo, prazo), para preencher o meio. */}
        {!hasOffer && middleInfo}

        {/* Valor do lote NO MOMENTO DA SIMULAÇÃO (offer_value), no rodapé do meio (como o "Valor de venda" do screening). */}
        {hasOffer && offer?.offer_value != null && (
          <div className="mt-auto pt-3">
            <div className="text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">
              Valor simulado
            </div>
            <div className="text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-100 md:text-xl">
              {BRL(offer.offer_value)}
              {showMetric && (
                <span className="ml-1 text-[11px] font-medium uppercase text-neutral-500 dark:text-neutral-400">
                  /{offerData.system_metric}
                </span>
              )}
            </div>
            {/* Valor do lote mudou desde a simulação: link sutil que abre o painel com o valor atual. */}
            {offerValueChanged(offer) && onOpenDetail && (
              <button
                type="button"
                onClick={onOpenDetail}
                className="mt-1 text-[11px] text-[#2246A7] hover:underline dark:text-[#64A1E7]"
              >
                O valor do lote mudou — ver atual
              </button>
            )}
          </div>
        )}
      </div>

      {/* DIREITA — valores e ações (embaixo no celular). Só aparece quando tem conteúdo (na encerrada some com a linha). */}
      {hasRightColumn && (
        <div
          className={`relative flex shrink-0 flex-col gap-2 border-t border-neutral-200 p-4 dark:border-neutral-800 md:w-[360px] md:border-l md:border-t-0 ${valueAlign === "left" ? "text-left" : "text-center"}`}
        >
          {/* Selo de parceria (financiamento): box no topo, à direita, numa linha só (formato da tela de consulta). */}
          {partnership?.name && (
            <div className="ml-auto flex items-center gap-1.5 whitespace-nowrap rounded-none border border-neutral-200 bg-neutral-50 px-3 py-1.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800">
              {partnership.label && (
                <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  {partnership.label}
                </span>
              )}
              <strong className="text-xs font-medium text-neutral-900 dark:text-neutral-100">
                {partnership.name}
              </strong>
            </div>
          )}
          {bankLogoUrl && (
            <span className="absolute right-4 top-4 h-8 w-8 overflow-hidden rounded-[6px] border border-neutral-200 dark:border-neutral-700">
              <img
                src={bankLogoUrl}
                alt={bankName || "Banco"}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </span>
          )}
          {/* O valor do lote agora fica no meio do card (rodapé). Aqui à direita vão só os valores da simulação. */}
          {!hideRows && visibleRows.length > 0 && (
            <div>
              {/* Valor em destaque, centralizado. */}
              <div className="mb-1 text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">
                {visibleRows[0].label}
              </div>
              <div className="text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-100 md:text-xl">
                {visibleRows[0].value}
                {showMetric && !hideValueMetric && (
                  <span className="ml-1 text-[11px] font-medium uppercase text-neutral-500 dark:text-neutral-400">
                    /{offerData.system_metric}
                  </span>
                )}
              </div>
              {visibleRows.length > 1 && (
                <dl className="mt-2 space-y-1 text-xs">
                  {visibleRows.slice(1).map((row) => (
                    <div key={row.label} className="flex items-baseline justify-between gap-3">
                      <dt className="text-neutral-500 dark:text-neutral-400">{row.label}</dt>
                      <dd className="text-right font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )}

          {/* Conteúdo extra (ex.: grade de parcelas do cartão). */}
          {!hideRows && extra}

          {note && !hideRows && (
            <p className="text-[11px] text-neutral-600 dark:text-neutral-400">{note}</p>
          )}

          {error && (
            <p className="border border-red-200 bg-red-50 p-2 text-[11px] text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}

          {/* Ações no rodapé da coluna (mt-auto): no cartão as parcelas crescem e preenchem acima; nos demais
              o botão alinha embaixo (na expirada ocupa o espaço que sobra). */}
          {(onSimulateAgain || showWhatsapp) && (
            <div className="mt-auto flex flex-col gap-2 pt-2">
              {onSimulateAgain && (
                <Button
                  onClick={onSimulateAgain}
                  disabled={simulating}
                  variant="outline"
                  className="group flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-none border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 shadow-xs transition-all duration-300 ease-out hover:border-neutral-900 hover:bg-neutral-900 hover:text-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-white dark:hover:bg-white dark:hover:text-neutral-900"
                >
                  {simulating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Aguarde...</span>
                    </>
                  ) : (
                    <>
                      <span>Simular novamente</span>
                      <ArrowRight
                        size={15}
                        strokeWidth={1.5}
                        className="transition-transform duration-300 group-hover:translate-x-1"
                      />
                    </>
                  )}
                </Button>
              )}
              {/* WhatsApp (simples, 1 linha, mesmo estilo do botão Simular novamente). */}
              {showWhatsapp && whatsappContact && (
                <a
                  href={whatsappUrl(whatsappContact, offerDesc)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-none border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 shadow-xs transition-colors hover:border-neutral-900 hover:bg-neutral-900 hover:text-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-white dark:hover:bg-white dark:hover:text-neutral-900"
                >
                  <MessageCircle size={16} strokeWidth={1.5} />
                  Continuar pelo WhatsApp
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
