/**
 * @fileoverview Screening — lote em linha (exibição em lista, padrão da tela Lotes)
 * @path src/features/screening/ScreeningOfferRow.tsx
 *
 * Uma linha por lote, altura fixa (todas alinhadas), em 5 blocos:
 * 1. Foto (sem distorcer: object-cover), nº do lote e selos (Vencido, Evento privado);
 * 2. Lote: modalidade e encerramento, título (2 linhas), vendedor, cidade/UF, link da Superbid;
 * 3. Dados: agente, busca · subcategoria, ano fab./modelo, distância da capital, visitas;
 * 4. Valor: rótulo (lance atual, valor de venda…) e preço;
 * 5. Avisos (motivo de Fora dos filtros, avaliação, alertas: até 2, depois "+N") e Aprovar/Negar/Voltar.
 * No celular os blocos ficam um embaixo do outro.
 * Usa os auxiliares de `ScreeningOfferCard.tsx` (link, data, modalidade); o card da vitrine não muda.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { Check, ExternalLink, Loader2, Lock, MapPin, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatEventDate,
  getOfferCategory,
  getSuperbidUrl,
  ModalityTag,
  type CardEventData,
  type CardOfferData,
} from "@/features/screening/ScreeningOfferCard";
import { alertLabel, EXCLUSION_LABELS, formatDateTime, type ScreeningOffer } from "@/features/screening/screening-api";

type Note = { text: string; tone: "info" | "alert" };

/** Avisos do lote: motivo de Fora dos filtros, avaliação, habilitação e alertas. */
function offerNotes(offer: ScreeningOffer): Note[] {
  const notes: Note[] = [];
  if (offer.status === "excluded" && offer.exclusion_reasons.length > 0) {
    notes.push({ text: `Fora dos filtros: ${offer.exclusion_reasons.map((r) => EXCLUSION_LABELS[r] ?? r).join(", ")}`, tone: "info" });
  }
  if (offer.status === "rejected" && offer.review_reason) notes.push({ text: `Negado por ${offer.reviewed_by}: ${offer.review_reason}`, tone: "info" });
  if (offer.status === "approved" && offer.reviewed_by) notes.push({ text: `Aprovado por ${offer.reviewed_by} em ${formatDateTime(offer.reviewed_at)}`, tone: "info" });
  if (offer.status === "enabled") {
    notes.push({ text: `Habilitado em ${formatDateTime(offer.enabled_at)}${offer.closed_at ? ` · encerrado em ${formatDateTime(offer.closed_at)}` : ""}`, tone: "info" });
  }
  offer.alerts
    .filter((a) => a.type !== "private_event")
    .forEach((a) => notes.push({ text: alertLabel(a) + (a.excerpt ? `: ${a.excerpt}` : ""), tone: "alert" }));
  return notes;
}

/**
 * Lote em linha.
 * @param canReview Perfil manager/admin (mostra Aprovar/Negar/Voltar em lote aberto).
 */
export function ScreeningOfferRow({ offer, canReview, busy, onApprove, onReject, onReopen }: {
  offer: ScreeningOffer;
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
  const photo = photos[0]?.link;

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
  const showButtons = canReview && !offer.is_expired && (offer.status === "preselected" || offer.status === "approved" || offer.status === "rejected");
  const buttonClass = "h-9 flex-1 rounded-none text-xs";
  const label = "text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400";

  return (
    <div className="grid grid-cols-1 overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900 lg:h-[150px] lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,230px)_180px_280px]">
      {/* 1. Foto */}
      <div className="relative h-48 bg-neutral-100 dark:bg-neutral-800 lg:h-full">
        {photo ? (
          <img src={photo} alt="" loading="lazy" className={`h-full w-full object-cover ${offer.is_expired ? "grayscale" : ""}`} />
        ) : (
          <div className="flex h-full items-center justify-center text-[11px] text-neutral-400">Sem foto</div>
        )}
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {offer.is_expired && (
            <span className="rounded-none bg-neutral-900/80 px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">Vencido</span>
          )}
          {offer.is_private_event && (
            <span className="flex items-center gap-1 rounded-none bg-[#2246A7] px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">
              <Lock size={10} /> Evento privado
            </span>
          )}
        </div>
        <span className="absolute bottom-2 left-2 rounded-none bg-neutral-900/80 px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">
          Lote #{data.lot_number || data.offer_id}
        </span>
      </div>

      {/* 2. Lote */}
      <div className="flex min-w-0 flex-col gap-1.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <ModalityTag category={category} formattedDate={formattedDate} />
          <a href={getSuperbidUrl(data)} target="_blank" rel="noopener noreferrer" title="Ver na Superbid" className="text-neutral-400 transition-colors hover:text-neutral-900 dark:hover:text-neutral-100">
            <ExternalLink size={16} />
          </a>
        </div>
        <div className="line-clamp-2 text-sm font-medium uppercase leading-snug text-neutral-900 dark:text-neutral-100" title={data.offer_description}>
          {data.offer_description || "Produto sem descrição"}
        </div>
        <div className="mt-auto flex min-w-0 items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
          {sellerName && <span className="truncate uppercase">{sellerName}</span>}
          {locationDisplay && (
            <span className="flex shrink-0 items-center gap-1"><MapPin size={12} /> {locationDisplay}</span>
          )}
        </div>
      </div>

      {/* 3. Dados */}
      <div className="flex min-w-0 flex-col justify-center gap-1 border-t border-neutral-200 p-4 text-[11px] text-neutral-600 dark:border-neutral-800 dark:text-neutral-300 lg:border-l lg:border-t-0">
        <div className="truncate"><span className={label}>Agente </span>{offer.manager_name || "—"}</div>
        <div className="truncate">{offer.search_name}{offer.subcategory_name ? ` · ${offer.subcategory_name}` : ""}</div>
        <div className="truncate">
          {year ? `${year}` : "Ano não informado"}
          {offer.capital_distance_km !== null ? ` · ${Number(offer.capital_distance_km).toLocaleString("pt-BR")} km da capital` : ""}
        </div>
        <div className="truncate">{offer.visits !== null ? `${offer.visits.toLocaleString("pt-BR")} visitas` : "Visitas: —"}</div>
      </div>

      {/* 4. Valor */}
      <div className="flex flex-col justify-center border-t border-neutral-200 p-4 dark:border-neutral-800 lg:border-l lg:border-t-0">
        <div className={`${label} mb-1`}>{priceLabel}</div>
        <div className="text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-100">{price}</div>
      </div>

      {/* 5. Avisos e avaliação */}
      <div className="flex flex-col justify-between gap-2 border-t border-neutral-200 p-4 dark:border-neutral-800 lg:border-l lg:border-t-0">
        <ul className="space-y-1">
          {shown.map((note, i) => (
            <li
              key={i}
              title={note.text}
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
            <li title={hidden.map((n) => n.text).join("\n")} className="flex h-6 cursor-help items-center rounded-none bg-amber-50 px-2 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <TriangleAlert size={12} className="mr-1.5 shrink-0" /> +{hidden.length} {hidden.length === 1 ? "aviso" : "avisos"}
            </li>
          )}
        </ul>
        {showButtons && (
          <div className="flex gap-2">
            {offer.status === "preselected" && (
              <Button variant="outline" className={`${buttonClass} hover:border-neutral-900 hover:bg-neutral-900 hover:text-white`} onClick={onApprove} disabled={busy}>
                {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />} Aprovar
              </Button>
            )}
            {(offer.status === "preselected" || offer.status === "approved") && (
              <Button variant="outline" className={buttonClass} onClick={onReject} disabled={busy}>
                <X className="mr-1 h-4 w-4" /> Negar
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
