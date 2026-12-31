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
 * `simulations/simulation-rules.ts`. Sem lote, o card não mostra foto nem bloco de oferta.
 * Empréstimos (home e car equity) têm card próprio, só vertical: `CreditSimulationCard`.
 *
 * Layout: no desktop o card é horizontal (foto à esquerda, dados no meio, valores/ações à direita, no
 * padrão do `ScreeningOfferRow`); no celular inverte e fica vertical (foto no topo, dados, valores).
 * O horizontal começa em `lg` (1024 px): abaixo disso, com o menu lateral, a foto e a coluna de valores não deixam espaço
 * para o meio. Entre `lg` e `xl` a foto é mais estreita, para o valor do lote caber inteiro.
 * O skeleton espelho é `SimulationCardSkeleton` (mesmas medidas, horizontal/vertical).
 *
 * Aviso de valor alterado (texto aprovado em 26/12/2026): "Valor atual: R$ X em DD/MM/AAAA HH:MM. O valor pode
 * mudar até o fim do evento."
 *
 * Valor atual no card (texto aprovado em 27/12/2026): "Valor atual: R$ X (em DD/MM/AAAA HH:MM)", numa linha embaixo do
 * valor simulado, só quando os dois são diferentes; sem ela, o espaço fica reservado e a altura não muda. O clique abre o painel do lote, com o aviso acima.
 *
 * Rótulo do valor simulado: muda com a modalidade do lote (`simulatedValueLabel`), igual ao do painel do lote.
 *
 * Painel do lote: com `onOpenDetail`, a linha "Lote # · Oferta" (`OfferLotLink`, com setinha) e o título abrem o painel.
 *
 * Histórico:
 * - 29/12/2026: a linha "Lote # · Oferta" também abre o painel do lote, com setinha (v192).
 * - 28/12/2026: `whatsappMessage`: texto pronto do WhatsApp (imóveis) (v165).
 * - 28/12/2026: rótulo do valor simulado por modalidade do lote (antes, "Valor simulado" em todas).
 * - 28/12/2026: comentários: o seguro tem card próprio (`SeguroAutoSimulationCard`) e não usa mais este.
 * - 28/12/2026: o selo de parceria só vem com selos diferentes na aba; com um só, fica no alto da tela.
 * - 28/12/2026: o selo de parceria aparece sempre que a simulação tem um, e não só com selos diferentes na seção.
 * - 28/12/2026: selo de parceria na foto, acima do "Simulado em", quando a seção tem selos diferentes (`partnership`).
 * - 28/12/2026: aviso de erro no padrão do painel da oferta (ícone e texto neutro), sem caixa vermelha.
 * - 27/12/2026: `showClosedValues` vale também para o cartão e traz o WhatsApp do parceiro na encerrada; `sideBySideActions`:
 *   os dois botões lado a lado no horizontal (imóveis).
 * - 27/12/2026: `showClosedValues`: lote encerrado com a simulação ainda na validade mostra os valores (imóveis e veículos).
 * - 27/12/2026: a linha do valor alterado mostra o valor atual e quando foi consultado (antes, "O valor do lote mudou — ver
 *   atual"); saiu a linha de categoria e subcategoria.
 * - 27/12/2026: vertical também no tablet; antes o horizontal cortava o valor simulado e o botão.
 * - 27/12/2026: os botões viraram o `SimulationActions`; saíram o logo do banco e o meio do crédito, que ganhou o
 *   `CreditSimulationCard`.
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

import { ArrowLeft, ArrowRight, MapPin, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import {
  ModalityTag,
  getOfferCategory,
  formatEventDate,
  type CardOfferData,
  type CardEventData,
} from "@/features/financial-hub/components/shared/renderes/CardOfferV";
import { BRL, formatDate } from "@/features/financial-hub/components/shared/formatters";
import { OfferLotLink } from "@/features/financial-hub/components/shared/renderes/OfferLotLink";
import { SimulationActions } from "@/features/financial-hub/components/shared/simulations/SimulationActions";
import {
  offerValueChanged,
  simulatedValueLabel,
  type CustomerOffer,
  type Partnership,
} from "@/features/financial-hub/simulations/simulation-rules";

/** Uma linha do card: rótulo e valor. Linha sem valor não aparece. A primeira vira o valor em destaque. */
export interface SimulationCardRow {
  label: string;
  value: ReactNode | null | undefined;
}

/** Propriedades do card base. */
export interface SimulationCardProps {
  /** Título de reserva (usado quando não há lote). Com lote, vale a descrição da oferta. */
  title: string;
  /** Data e hora da simulação. */
  createdAt: string;
  /** Status da simulação (`status_types`). */
  statusName?: string | null;
  /** Selo "Encerrada" (lote fora de negócio). */
  closed?: boolean;
  /** Selo "Expirada" (passou a validade). */
  expired?: boolean;
  rows: SimulationCardRow[];
  /** Lote da simulação (campos do card de ofertas + situação). Sem ele, card simples. */
  offer?: CustomerOffer | null;
  /** Texto curto acima do botão (ex.: tabela de tarifas nova no cartão). */
  note?: string | null;
  /** Mostra "Simular novamente". */
  onSimulateAgain?: () => void;
  simulating?: boolean;
  /** Erro da última tentativa, mostrado dentro do card. */
  error?: string | null;
  /** Abre o painel lateral do lote (linha do lote e título viram clicáveis; a foto, não). Só nas publicadas, com lote. */
  onOpenDetail?: () => void;
  /** Esconde os valores da simulação (sem alterar o status): ex.: "Sem ofertas". Mostra só status + botão. */
  noValues?: boolean;
  /**
   * Lote encerrado com a simulação ainda na validade: mostra os valores e o WhatsApp, quando há contato. Sem ela, a
   * encerrada mostra só o lote.
   */
  showClosedValues?: boolean;
  /** Conteúdo extra no painel de valor, abaixo das linhas (ex.: grade de parcelas do cartão). Some quando os valores somem. */
  extra?: ReactNode;
  /** Contato de WhatsApp do parceiro (integration_details). Com ele, aparece o botão; na encerrada, só com `showClosedValues`. */
  whatsappContact?: string | null;
  /** Mensagem pronta do WhatsApp; sem ela, pede informações do lote. */
  whatsappMessage?: string | null;
  /** No horizontal, "Simular" e "WhatsApp" lado a lado quando há os dois. */
  sideBySideActions?: boolean;
  /** Esconde o sufixo de métrica (/UN, /PC) no valor em destaque. Usado no financiamento, cujo destaque é a parcela/mês. */
  hideValueMetric?: boolean;
  /** Alinhamento da coluna de valores à direita: "center" (padrão) ou "left" (ex.: cartão). */
  valueAlign?: "center" | "left";
  /** Selo de parceria na foto, em cima da data: não muda a altura do card. Nulo: está no alto da tela ou não há (cartão). */
  partnership?: Partnership | null;
}

/** Placeholder da foto, igual ao card de ofertas. */
const PHOTO_UNAVAILABLE = (
  <div className="absolute inset-0 flex items-center justify-center bg-neutral-100 text-xs font-bold uppercase tracking-wider text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
    Foto Indisponível
  </div>
);

/** Selo sobre a foto (mesmo padrão dos selos do card de ofertas): azul por padrão, preto para "Expirada". */
export function PhotoBadge({ children, tone = "blue" }: { children: ReactNode; tone?: "blue" | "black" }) {
  return (
    <span
      className={`${tone === "black" ? "bg-neutral-900" : "bg-[#2246A7]"} text-white font-mono text-[9px] font-light uppercase tracking-[0.18em] px-2 py-1 rounded-none`}
    >
      {children}
    </span>
  );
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
  showClosedValues,
  extra,
  whatsappContact,
  whatsappMessage,
  sideBySideActions,
  hideValueMetric,
  valueAlign = "center",
  partnership,
}: SimulationCardProps) {
  const created = formatDate(createdAt);
  // Quando o valor atual foi lido na Superbid; sem o registro, a linha sai só com o valor
  const checked = offer?.offer_checked_at ? formatDate(offer.offer_checked_at) : null;
  const visibleRows = rows.filter(
    (row) => row.value !== null && row.value !== undefined && row.value !== "",
  );
  const hasOffer = Boolean(offer);
  // Expirada esconde os valores da simulação (só o botão); encerrada também, a não ser com `showClosedValues`.
  // "Sem ofertas" (noValues) esconde só os valores.
  const hideRows = Boolean((closed && !showClosedValues) || expired || noValues);
  // Status na tag azul da foto (chama atenção): Encerrada > Expirada > status da simulação. A data fica na tag preta.
  const displayStatus = closed ? "Encerrada" : expired ? "Expirada" : statusName || null;
  // WhatsApp: nas válidas (publicadas), nas expiradas e nas encerradas ainda na validade. Precisa do contato.
  const showWhatsapp = Boolean(whatsappContact) && (!closed || Boolean(showClosedValues));
  // Coluna da direita só aparece quando tem algo (valores, parcelas, aviso, erro ou botões). Na encerrada sem
  // valores fica vazia, então some junto com a linha divisória — o meio e a foto ocupam o espaço direto.
  const hasRightColumn =
    (!hideRows && visibleRows.length > 0) ||
    (!hideRows && Boolean(extra)) ||
    (!hideRows && Boolean(note)) ||
    Boolean(error) ||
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
    <article className="group flex flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900 lg:min-h-[200px] lg:flex-row">
      {/* FOTO — topo no celular e no tablet, esquerda no desktop */}
      {hasOffer && (
        <div
          className={`relative h-44 w-full shrink-0 overflow-hidden lg:h-auto lg:w-56 xl:w-72 ${sortedPhotos.length ? "bg-neutral-900" : "bg-neutral-100 dark:bg-neutral-800"}`}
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
          {/* Selo de parceria: o nome inteiro, quebrando a linha se não couber na foto */}
          {partnership?.name && (
            <div className="absolute bottom-[34px] left-2 z-10 max-w-[calc(100%-1rem)] bg-neutral-900 px-2 py-1 text-white">
              {partnership.label && <div className="text-[9px] leading-[12px] text-white/75">{partnership.label}</div>}
              <div className="text-[10px] font-medium leading-[13px]">{partnership.name}</div>
            </div>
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
          <div className="flex shrink-0 items-center gap-2">
            <ModalityTag category={offerCategory} formattedDate={formattedDate} />
          </div>
        )}

        <div className="mt-2 space-y-1">
          {/* Lote · Oferta · Encerra numa linha só (como no card do screening). */}
          {hasOffer && (offer?.lot_number || offer?.offer_id) && (
            <OfferLotLink onOpen={onOpenDetail}>
              {offer?.lot_number ? `Lote #${offer.lot_number}` : ""}
              {offer?.offer_id ? `${offer?.lot_number ? " · " : ""}Oferta ${offer.offer_id}` : ""}
              {!isLeilao && formattedDate !== "—" ? ` · Encerra ${formattedDate}` : ""}
            </OfferLotLink>
          )}
          <h3
            onClick={onOpenDetail}
            className={`line-clamp-2 text-[13px] font-normal uppercase leading-snug text-neutral-900 dark:text-neutral-100 md:text-sm ${onOpenDetail ? "cursor-pointer hover:underline" : ""}`}
          >
            {offerDesc}
          </h3>
          {/* Infos do lote (como no card do screening): local, vendedor, evento. */}
          {hasOffer && (
            <div className="space-y-0.5 pt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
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

        {/* Sem foto: a data e o status vão aqui (não há foto para as tags). */}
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

        {/* Valor do lote NO MOMENTO DA SIMULAÇÃO (offer_value), no rodapé do meio (como o "Valor de venda" do screening). */}
        {hasOffer && offer?.offer_value != null && (
          <div className="mt-auto pt-3">
            <div className="text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">
              {simulatedValueLabel(offerCategory)}
            </div>
            <div className="text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-100 md:text-xl">
              {BRL(offer.offer_value)}
              {showMetric && (
                <span className="ml-1 text-[11px] font-medium uppercase text-neutral-500 dark:text-neutral-400">
                  /{offerData.system_metric}
                </span>
              )}
            </div>
            {/* Valor do lote mudou desde a simulação: o valor atual e quando foi consultado; o clique abre o painel do lote.
                Sem espaço na linha, o parêntese desce inteiro. O espaço da linha fica sempre reservado: com ou sem ela, o card
                tem a mesma altura. */}
            <div className="mt-1 min-h-[1lh] text-[11px]">
              {offerValueChanged(offer) && offer?.offer_current_value != null && onOpenDetail && (
                <button
                  type="button"
                  onClick={onOpenDetail}
                  className="block text-left text-[#2246A7] hover:underline dark:text-[#64A1E7]"
                >
                  Valor atual: <span className="font-semibold">{BRL(offer.offer_current_value)}</span>
                  {checked && (
                    <>
                      {" "}
                      <span className="whitespace-nowrap text-[10px]">
                        (em {checked.d} {checked.h})
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* DIREITA — valores e ações (embaixo no celular e no tablet). Só aparece quando tem conteúdo (na encerrada sem valores some com a linha). */}
      {hasRightColumn && (
        <div
          className={`relative flex shrink-0 flex-col gap-2 border-t border-neutral-200 p-4 dark:border-neutral-800 lg:w-[360px] lg:border-l lg:border-t-0 ${valueAlign === "left" ? "text-left" : "text-center"}`}
        >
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
            <p role="alert" className="flex items-center gap-1.5 text-[12px] text-neutral-600 dark:text-neutral-300">
              <TriangleAlert size={14} strokeWidth={1.5} className="shrink-0" /> {error}
            </p>
          )}

          {/* Ações no rodapé da coluna (mt-auto): no cartão as parcelas crescem e preenchem acima; nos demais
              o botão alinha embaixo (na expirada ocupa o espaço que sobra). */}
          <SimulationActions
            productName={offerDesc}
            whatsappContact={showWhatsapp ? whatsappContact : null}
            message={whatsappMessage}
            onSimulateAgain={onSimulateAgain}
            simulating={simulating}
            sideBySide={sideBySideActions}
          />
        </div>
      )}
    </article>
  );
}
