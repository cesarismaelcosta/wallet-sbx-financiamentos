/**
 * @fileoverview Screening — lote em linha (exibição em lista, padrão da tela Lotes)
 * @path src/features/screening/ScreeningOfferRow.tsx
 *
 * Inspirado na lista da Superbid, no padrão visual do app. Uma linha por lote, 220 px de altura
 * (todas alinhadas), em 3 partes:
 * 1. Foto (340 px, sem distorcer: object-cover) com setas entre as fotos e os selos (termo, Vencido,
 *    Evento privado);
 * 2. Lote: modalidade e encerramento, link da Superbid, nº do lote, título (2 linhas), cidade/UF,
 *    vendedor e, embaixo, o valor (lance atual, valor de venda…);
 * 3. Pré-seleção: agente, busca · subcategoria · ano, distância da capital e visitas; avisos
 *    (motivo de Fora dos filtros, avaliação, alertas: até 2, depois "+N"); Aprovar/Retirar/Voltar.
 * No celular os blocos ficam um embaixo do outro.
 * Usa os auxiliares de `ScreeningOfferCard.tsx` (link, data, modalidade); o card da vitrine não muda.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, ExternalLink, Filter, Loader2, Lock, MapPin, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatEventDate,
  getOfferCategory,
  getSuperbidUrl,
  ModalityTag,
  type CardEventData,
  type CardOfferData,
} from "@/features/screening/ScreeningOfferCard";
import { alertLabel, capitalDistanceLabel, EXCLUSION_LABELS, mileageLabel, formatDateTime, type ScreeningOffer } from "@/features/screening/screening-api";

type Note = { text: string; title?: string; tone: "info" | "alert" };

/** Botão do evento no card: filtra a tela pelos lotes do evento (ícone azul à esquerda). */
export function EventChip({ offer, onFilterEvent }: { offer: ScreeningOffer; onFilterEvent?: (eventId: number, name: string | null) => void }) {
  if (!offer.event_id || !onFilterEvent) return null;
  const name = offer.event_description;
  return (
    <button
      type="button"
      title="Ver todos os lotes deste evento"
      onClick={(e) => { e.stopPropagation(); onFilterEvent(offer.event_id as number, name); }}
      className="flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 text-left text-[11px] text-neutral-600 transition-colors hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-neutral-100"
    >
      <Filter size={12} className="shrink-0 text-brand-accent" />
      <span className="truncate">Evento {offer.event_id}{name ? ` · ${name}` : ""}</span>
    </button>
  );
}

/** Tag azul na foto com a quilometragem (só nos pré-selecionados). */
export function MileageTag({ offer }: { offer: ScreeningOffer }) {
  if (offer.status !== "preselected" || !offer.mileage_km) return null;
  return (
    <span className="rounded-none bg-[#2246A7] px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">
      {mileageLabel(offer.mileage_km)}
    </span>
  );
}

/** Tag azul na foto: termo que tirou o lote da lista, em maiúsculas (com mais de um: o primeiro e "+N"). */
export function TermTag({ terms }: { terms?: string[] | null }) {
  if (!terms || terms.length === 0) return null;
  return (
    <span title={terms.join(", ")} className="rounded-none bg-[#2246A7] px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">
      {terms[0]}{terms.length > 1 ? ` +${terms.length - 1}` : ""}
    </span>
  );
}

/** Linhas de carregamento (padrão: skeleton, mesmo estilo do CardOfferVSkeleton). */
export function SkeletonLines({ lines = 3 }: { lines?: number }) {
  return (
    <div className="animate-pulse space-y-2">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className={`h-3 rounded-none bg-neutral-200 dark:bg-neutral-800 ${i === lines - 1 ? "w-2/3" : "w-full"}`} />
      ))}
    </div>
  );
}

/** Lote em linha carregando (mesmas medidas do ScreeningOfferRow). */
export function ScreeningOfferRowSkeleton() {
  return (
    <div className="flex animate-pulse flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900 md:h-[220px] md:flex-row">
      <div className="h-52 shrink-0 bg-neutral-100 dark:bg-neutral-800 md:h-full md:w-[340px]" />
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="h-6 w-28 bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-3 w-16 bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-4 w-3/4 bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-3 w-1/2 bg-neutral-200 dark:bg-neutral-800" />
        <div className="mt-auto h-6 w-40 bg-neutral-200 dark:bg-neutral-800" />
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-neutral-200 p-5 dark:border-neutral-800 md:w-[320px] md:border-l md:border-t-0">
        <div className="h-3 w-3/4 bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-3 w-2/3 bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-6 w-full bg-neutral-100 dark:bg-neutral-800" />
        <div className="mt-auto h-9 w-full bg-neutral-100 dark:bg-neutral-800" />
      </div>
    </div>
  );
}

/**
 * Avisos do lote, na ordem em que aparecem (faixa de 2 linhas; o resto em "+N" com a lista no title):
 * 1. Motivos de Fora dos filtros, um por linha: "Agente de vendas rejeitado: NOME", "Vendedor
 *    rejeitado: NOME", "Termo: sucata, não liga" (trecho no title), "Idade acima do limite",
 *    "Subcategoria fora da lista";
 * 2. Avaliação/habilitação (negado por, aprovado por, habilitado em);
 * 3. Alertas que não tiram da lista (termo de alerta, distância, cidade, ano não informado). O termo
 *    que tirou da lista não se repete aqui (já está no motivo e na tag azul da foto).
 */
export function offerNotes(offer: ScreeningOffer): Note[] {
  const notes: Note[] = [];
  const termAlerts = offer.alerts.filter((a) => a.type === "excluded_term");
  if (offer.status === "excluded") {
    for (const reason of offer.exclusion_reasons) {
      if (reason === "manager_not_allowed") notes.push({ text: `Agente de vendas rejeitado: ${offer.manager_name || offer.manager_id || "—"}`, tone: "info" });
      else if (reason === "seller_blocked") notes.push({ text: `Vendedor rejeitado: ${offer.seller_name || offer.seller_id || "—"}`, tone: "info" });
      else if (reason === "term_found") {
        notes.push({
          text: `Termo: ${termAlerts.map((t) => t.term).join(", ") || "—"}`,
          title: termAlerts.map((t) => `${t.term}: ${t.excerpt ?? ""}`).join("\n"),
          tone: "info",
        });
      } else notes.push({ text: EXCLUSION_LABELS[reason] ?? reason, tone: "info" });
    }
  }
  if (offer.status === "rejected" && offer.review_reason) notes.push({ text: `Retirado por ${offer.reviewed_by}: ${offer.review_reason}`, tone: "info" });
  if (offer.status === "approved" && offer.reviewed_by) notes.push({ text: `Aprovado por ${offer.reviewed_by} em ${formatDateTime(offer.reviewed_at)}`, tone: "info" });
  if (offer.status === "enabled") {
    notes.push({ text: `Habilitado em ${formatDateTime(offer.enabled_at)}${offer.closed_at ? ` · encerrado em ${formatDateTime(offer.closed_at)}` : ""}`, tone: "info" });
  }
  offer.alerts
    .filter((a) => a.type !== "private_event" && a.type !== "excluded_term")
    .forEach((a) => notes.push({ text: alertLabel(a), title: a.excerpt ? `${alertLabel(a)}: ${a.excerpt}` : undefined, tone: "alert" }));
  return notes;
}

/**
 * Lote em linha.
 * @param canReview Perfil manager/admin (mostra Aprovar/Retirar/Voltar em lote aberto).
 */
export function ScreeningOfferRow({ offer, canReview, busy, onApprove, onReject, onReopen, onOpen, onFilterEvent }: {
  offer: ScreeningOffer;
  /** Abre o detalhe do lote (clique na foto ou no título). */
  onOpen?: () => void;
  /** Filtra a tela pelo evento do lote. */
  onFilterEvent?: (eventId: number, name: string | null) => void;
  canReview: boolean;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onReopen: () => void;
}) {
  const data: CardOfferData = (offer.offer_data?.offer || {}) as CardOfferData;
  const event: CardEventData = (offer.offer_data?.event || {}) as CardEventData;
  const sellerName = (offer.offer_data?.seller as { trade_name?: string } | undefined)?.trade_name;

  // Foto em destaque primeiro (mesma regra do card)
  const photos = [...(data.photos || [])].sort((a, b) => (a.highlight === b.highlight ? 0 : a.highlight ? -1 : 1));
  const [photoIndex, setPhotoIndex] = useState(0);
  const photo = photos.length > 0 ? photos[photoIndex % photos.length]?.link : undefined;
  const stepPhoto = (step: number) => setPhotoIndex((i) => (i + step + photos.length) % photos.length);

  const formattedDate = formatEventDate(event.event_end_date);
  const category = getOfferCategory(data, event, formattedDate);
  let priceLabel = "Valor de venda";
  if (category === "leilao_tradicional") priceLabel = "Lance atual";
  else if (category === "tomada_de_preco") priceLabel = "Valor de referência";
  else if (data.is_shopping === true) priceLabel = "Valor de venda por unidade";
  const price = data.price_formatted || `R$ ${(data.offer_value || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`;

  const city = data.location?.city || "";
  const locationDisplay = city.includes(" - ") ? city : [city, data.location?.state].filter(Boolean).join(" - ");
  const year = [offer.manufacture_year, offer.model_year].filter(Boolean).join("/");

  const notes = offerNotes(offer);
  const shown = notes.length > 2 ? notes.slice(0, 1) : notes;
  const hidden = notes.slice(shown.length);
  const showButtons = canReview && !offer.is_expired && ["preselected", "approved", "rejected", "excluded"].includes(offer.status);
  const buttonClass = "h-9 flex-1 rounded-none text-xs";

  return (
    <div className="flex flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900 md:h-[220px] md:flex-row">
      {/* Foto */}
      <div className="group relative h-52 shrink-0 cursor-pointer bg-neutral-100 dark:bg-neutral-800 md:h-full md:w-[340px]" onClick={onOpen}>
        {photo ? (
          <img src={photo} alt="" loading="lazy" className={`h-full w-full object-cover ${offer.is_expired ? "grayscale" : ""}`} />
        ) : (
          <div className="flex h-full items-center justify-center text-[11px] text-neutral-400">Sem foto</div>
        )}
        {/* Navegação entre as fotos (mesmas setas do card) */}
        {photos.length > 1 && (
          <>
            <button type="button" onClick={(e) => { e.stopPropagation(); stepPhoto(-1); }} aria-label="Foto anterior" className="absolute left-2 top-1/2 z-20 -translate-y-1/2 cursor-pointer rounded-none border-none bg-neutral-900/40 p-1.5 text-white opacity-100 backdrop-blur-sm transition-all hover:bg-neutral-900/60 sm:opacity-0 sm:group-hover:opacity-100">
              <ArrowLeft size={16} strokeWidth={1.5} />
            </button>
            <button type="button" onClick={(e) => { e.stopPropagation(); stepPhoto(1); }} aria-label="Próxima foto" className="absolute right-2 top-1/2 z-20 -translate-y-1/2 cursor-pointer rounded-none border-none bg-neutral-900/40 p-1.5 text-white opacity-100 backdrop-blur-sm transition-all hover:bg-neutral-900/60 sm:opacity-0 sm:group-hover:opacity-100">
              <ArrowRight size={16} strokeWidth={1.5} />
            </button>
          </>
        )}
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          <TermTag terms={offer.matched_terms} />
          <MileageTag offer={offer} />
          {offer.is_expired && (
            <span className="rounded-none bg-neutral-900/80 px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">Vencido</span>
          )}
          {offer.is_private_event && (
            <span className="flex items-center gap-1 rounded-none bg-[#2246A7] px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">
              <Lock size={10} /> Evento privado
            </span>
          )}
        </div>
      </div>

      {/* Dados do lote (como a lista da Superbid) */}
      <div className="flex min-w-0 flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <ModalityTag category={category} formattedDate={formattedDate} />
          <a href={getSuperbidUrl(data)} target="_blank" rel="noopener noreferrer" title="Ver na Superbid" className="text-neutral-400 transition-colors hover:text-neutral-900 dark:hover:text-neutral-100">
            <ExternalLink size={16} />
          </a>
        </div>
        <div className="mt-2 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">Lote {data.lot_number || data.offer_id}</div>
        <div onClick={onOpen} className="line-clamp-2 cursor-pointer text-sm font-medium uppercase leading-snug text-neutral-900 hover:underline dark:text-neutral-100" title={data.offer_description}>
          {data.offer_description || "Produto sem descrição"}
        </div>
        <div className="mt-1 flex min-w-0 items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
          {locationDisplay && <span className="flex shrink-0 items-center gap-1"><MapPin size={12} /> {locationDisplay}</span>}
          {sellerName && <span className="truncate uppercase">{sellerName}</span>}
        </div>
        <div className="mt-1"><EventChip offer={offer} onFilterEvent={onFilterEvent} /></div>
        <div className="mt-auto pt-3">
          <div className="text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">{priceLabel}</div>
          <div className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">{price}</div>
        </div>
      </div>

      {/* Pré-seleção: dados, avisos e avaliação */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-neutral-200 p-5 dark:border-neutral-800 md:w-[320px] md:border-l md:border-t-0">
        <div className="space-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          <div className="truncate">Agente: {offer.manager_name || "—"}</div>
          <div className="truncate">
            {offer.search_name}{offer.subcategory_name ? ` · ${offer.subcategory_name}` : ""}{year ? ` · ${year}` : ""}
            {offer.status !== "preselected" && offer.mileage_km ? ` · ${mileageLabel(offer.mileage_km)}` : ""}
          </div>
          <div className="truncate">
            {capitalDistanceLabel(offer.capital_distance_km) || "Distância da capital: —"}
            {offer.visits !== null ? ` · ${offer.visits.toLocaleString("pt-BR")} visitas` : ""}
          </div>
        </div>
        <ul className="space-y-1">
          {shown.map((note, i) => (
            <li
              key={i}
              title={note.title ?? note.text}
              className={`flex h-6 items-center gap-1.5 rounded-none px-2 text-[11px] ${
                note.tone === "alert"
                  ? "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                  : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
              }`}
            >
              {note.tone === "alert" && <TriangleAlert size={12} className="shrink-0" />}
              <span className="truncate">{note.text}</span>
            </li>
          ))}
          {hidden.length > 0 && (
            <li title={hidden.map((n) => n.title ?? n.text).join("\n")} className="flex h-6 cursor-help items-center rounded-none bg-amber-50 px-2 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <TriangleAlert size={12} className="mr-1.5 shrink-0" /> +{hidden.length} {hidden.length === 1 ? "aviso" : "avisos"}
            </li>
          )}
        </ul>
        {showButtons && (
          <div className="mt-auto flex gap-2">
            {(offer.status === "preselected" || offer.status === "excluded") && (
              <Button variant="outline" className={`${buttonClass} hover:border-neutral-900 hover:bg-neutral-900 hover:text-white`} onClick={onApprove} disabled={busy}>
                {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />} Aprovar
              </Button>
            )}
            {(offer.status === "preselected" || offer.status === "approved") && (
              <Button variant="outline" className={buttonClass} onClick={onReject} disabled={busy}>
                <X className="mr-1 h-4 w-4" /> Retirar
              </Button>
            )}
            {(offer.status === "approved" || offer.status === "rejected") && (
              <Button variant="outline" className={buttonClass} onClick={onReopen} disabled={busy}>
                {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-1 h-4 w-4" />} Voltar
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
