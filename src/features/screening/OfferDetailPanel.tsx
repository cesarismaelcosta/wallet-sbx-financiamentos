/**
 * @fileoverview Screening — painel lateral com o detalhe do lote
 * @path src/features/screening/OfferDetailPanel.tsx
 *
 * Abre pelo clique na foto ou no título do lote (lista e colunas). Mesmo padrão do painel "Busca na
 * Superbid" (cabeçalho com etiqueta e título azul, blocos em cartão, ações no rodapé fixo):
 * 1. Foto grande no alto (preenche o quadro, como na Superbid), setas, contador e faixa de miniaturas
 *    sem barra de rolagem (a atual fica sempre visível); selos (termo, km);
 * 2. Modalidade e encerramento, lote, título, cidade/UF, vendedor, valor e link da Superbid;
 * 3. Dados: agente, busca, subcategoria, ano, km, visitas, distância da capital e o evento (botão que
 *    filtra a tela pelos lotes do evento);
 * 4. Avisos completos (motivos, termos com o trecho, alertas);
 * 5. Descrição completa (texto, sem executar o HTML da Superbid);
 * 6. Histórico do lote (screening_offer_updates).
 * Rodapé (manager/admin, lote aberto): Aprovar, Retirar (motivo) e Retirar evento (motivo; todos os
 * lotes abertos do evento, com a quantidade antes de confirmar).
 * Banco: get_screening_offer_detail, save_screening_offer_review, save_screening_event_review.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, ExternalLink, FileText, History, Info, Loader2, MapPin, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatEventDate, getOfferCategory, getSuperbidUrl, ModalityTag, type CardEventData, type CardOfferData } from "@/features/screening/ScreeningOfferCard";
import { EventChip, MileageTag, NoteList, offerNotes, SkeletonLines, TermTag, type NoteFilter } from "@/features/screening/ScreeningOfferRow";
import {
  capitalDistanceLabel,
  fetchScreeningOfferDetail,
  formatDateTime,
  HISTORY_LABELS,
  mileageLabel,
  rejectScreeningEvent,
  ScreeningError,
  STATUS_LABEL_ONE,
  type ScreeningOffer,
  type ScreeningOfferDetail,
} from "@/features/screening/screening-api";

/** Descrição da Superbid (HTML) como texto com quebras de linha. */
function descriptionText(html: string | null | undefined): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n"), "text/html");
  return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

const cardClass = "space-y-3 rounded-none border border-border bg-card p-4 shadow-xs";
const cardTitleClass = "flex items-center gap-1.5 border-b border-border pb-2 text-[11px] font-semibold uppercase tracking-wider text-foreground";

/**
 * Painel de detalhe do lote.
 * @param onReviewed Avaliação feita (recarrega a lista).
 */
export function OfferDetailPanel({ offer, canReview, onClose, onApprove, onReject, onReviewed, onFilterEvent, onFilter }: {
  offer: ScreeningOffer | null;
  onFilter: (f: NoteFilter) => void;
  canReview: boolean;
  onClose: () => void;
  onApprove: (offer: ScreeningOffer) => void;
  onReject: (offer: ScreeningOffer) => void;
  onReviewed: () => void;
  onFilterEvent: (eventId: number, name: string | null) => void;
}) {
  const [detail, setDetail] = useState<ScreeningOfferDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const thumbsRef = useRef<HTMLDivElement>(null);
  const [eventDialog, setEventDialog] = useState(false);
  const [eventReason, setEventReason] = useState("");
  const [savingEvent, setSavingEvent] = useState(false);

  useEffect(() => {
    setPhotoIndex(0);
    setDetail(null);
    if (!offer) return;
    setLoading(true);
    fetchScreeningOfferDetail(offer.id)
      .then(setDetail)
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, [offer]);

  // Miniatura da foto atual sempre visível (rola a faixa sem barra de rolagem)
  useEffect(() => {
    const thumb = thumbsRef.current?.children[photoIndex] as HTMLElement | undefined;
    thumb?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [photoIndex]);

  if (!offer) return null;

  const data: CardOfferData = (offer.offer_data?.offer || {}) as CardOfferData;
  const event: CardEventData = (offer.offer_data?.event || {}) as CardEventData;
  const sellerName = (offer.offer_data?.seller as { trade_name?: string } | undefined)?.trade_name;
  const photos = [...(data.photos || [])].sort((a, b) => (a.highlight === b.highlight ? 0 : a.highlight ? -1 : 1)).map((p) => p.link).filter(Boolean) as string[];
  const photo = photos[photoIndex % Math.max(photos.length, 1)];
  const formattedDate = formatEventDate(event.event_end_date);
  const category = getOfferCategory(data, event, formattedDate);
  const price = data.price_formatted || `R$ ${(data.offer_value || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`;
  const city = data.location?.city || "";
  const locationDisplay = city.includes(" - ") ? city : [city, data.location?.state].filter(Boolean).join(" - ");
  const year = [offer.manufacture_year, offer.model_year].filter(Boolean).join("/");
  const notes = offerNotes(offer);
  const isOpenStatus = ["preselected", "approved", "excluded"].includes(offer.status);
  const canAct = canReview && !offer.is_expired;
  const step = (n: number) => setPhotoIndex((i) => (i + n + photos.length) % photos.length);

  const confirmEvent = async () => {
    const reason = eventReason.trim();
    if (!reason) return toast.error("Informe o motivo.");
    if (!offer.event_id) return;
    setSavingEvent(true);
    try {
      const count = await rejectScreeningEvent(offer.event_id, reason);
      toast.success(`${count} ${count === 1 ? "lote retirado" : "lotes retirados"} do evento ${offer.event_id}.`);
      setEventDialog(false);
      setEventReason("");
      onReviewed();
      onClose();
    } catch (err) {
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível retirar o evento.");
    } finally {
      setSavingEvent(false);
    }
  };

  const field = (label: string, value: ReactNode) => (
    <div className="flex flex-col">
      <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className="mt-0.5 text-foreground">{value || "—"}</span>
    </div>
  );

  return (
    <Sheet open={!!offer} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col rounded-none border-l border-border bg-card p-0 sm:max-w-3xl">
        <div className="shrink-0 border-b border-border bg-card p-6">
          <SheetHeader className="space-y-1 text-left">
            <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">
              Lote {data.lot_number || data.offer_id} · {STATUS_LABEL_ONE[offer.status]}{offer.is_expired ? " vencido" : ""}
            </span>
            <SheetTitle className="page-header-title text-left text-[1.5rem] font-medium text-transparent">Detalhe do lote</SheetTitle>
            <SheetDescription className="sr-only">Fotos, dados, descrição, histórico e avaliação do lote.</SheetDescription>
          </SheetHeader>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">
          {/* Fotos */}
          <div className="space-y-2">
            <div className="group relative aspect-[4/3] w-full overflow-hidden bg-neutral-100 dark:bg-neutral-800">
              {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-muted-foreground">Sem foto</div>}
              <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
                <TermTag terms={offer.matched_terms} />
                <MileageTag offer={offer} />
              </div>
              {photos.length > 1 && (
                <>
                  <button type="button" onClick={() => step(-1)} aria-label="Foto anterior" className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-none border-none bg-neutral-900/40 p-2 text-white backdrop-blur-sm hover:bg-neutral-900/60">
                    <ArrowLeft size={18} strokeWidth={1.5} />
                  </button>
                  <button type="button" onClick={() => step(1)} aria-label="Próxima foto" className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-none border-none bg-neutral-900/40 p-2 text-white backdrop-blur-sm hover:bg-neutral-900/60">
                    <ArrowRight size={18} strokeWidth={1.5} />
                  </button>
                  <span className="absolute bottom-2 right-2 bg-neutral-900/80 px-2 py-1 font-mono text-[10px] text-white">{(photoIndex % photos.length) + 1} de {photos.length}</span>
                </>
              )}
            </div>
            {photos.length > 1 && (
              <div ref={thumbsRef} className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {photos.map((src, i) => (
                  <button key={src + i} type="button" onClick={() => setPhotoIndex(i)} className={`h-16 w-24 shrink-0 cursor-pointer border-2 ${i === photoIndex % photos.length ? "border-brand-accent" : "border-transparent opacity-60 hover:opacity-100"}`}>
                    <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Lote */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <ModalityTag category={category} formattedDate={formattedDate} />
              <a href={getSuperbidUrl(data)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-muted-foreground hover:text-foreground">
                Ver na Superbid <ExternalLink size={14} />
              </a>
            </div>
            <div className="text-base font-medium uppercase leading-snug text-foreground">{data.offer_description}</div>
            <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
              {locationDisplay && <span className="flex items-center gap-1"><MapPin size={12} /> {locationDisplay}</span>}
              {sellerName && <span className="uppercase">{sellerName}</span>}
            </div>
            <div className="text-2xl font-bold tracking-tight text-foreground">{price}</div>
          </div>

          {/* Dados */}
          <div className={cardClass}>
            <h4 className={cardTitleClass}><Info className="h-3.5 w-3.5" /> Dados da pré-seleção</h4>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {field("Agente de vendas", offer.manager_name)}
              {field("Vendedor", offer.seller_name)}
              {field("Busca", `${offer.search_name}${offer.subcategory_name ? ` · ${offer.subcategory_name}` : ""}`)}
              {field("Ano fab./modelo", year)}
              {field("Quilometragem", mileageLabel(offer.mileage_km))}
              {field("Visitas", offer.visits?.toLocaleString("pt-BR"))}
              {field("Distância", capitalDistanceLabel(offer.capital_distance_km))}
              {field("Encerramento", formatDateTime(offer.end_date))}
              {field("Primeira leitura", formatDateTime(offer.first_seen_at))}
            </div>
            {offer.event_id && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <EventChip offer={offer} onFilterEvent={(id, name) => { onFilterEvent(id, name); onClose(); }} />
                {detail && <span className="text-muted-foreground">{detail.event_total_count} lotes no Screening · {detail.event_open_count} abertos</span>}
              </div>
            )}
          </div>

          {/* Avisos */}
          {notes.length > 0 && (
            <div className={cardClass}>
              <h4 className={cardTitleClass}><TriangleAlert className="h-3.5 w-3.5" /> Avisos</h4>
              <NoteList notes={notes} wrap onFilter={(f) => { onFilter(f); onClose(); }} />
            </div>
          )}

          {/* Descrição */}
          <div className={cardClass}>
            <h4 className={cardTitleClass}><FileText className="h-3.5 w-3.5" /> Descrição</h4>
            {loading ? <SkeletonLines lines={6} /> : (
              <p className="whitespace-pre-line leading-relaxed text-foreground">{descriptionText(detail?.description) || "Sem descrição."}</p>
            )}
          </div>

          {/* Histórico */}
          <div className={cardClass}>
            <h4 className={cardTitleClass}><History className="h-3.5 w-3.5" /> Histórico</h4>
            {loading ? <SkeletonLines lines={3} /> : !detail?.history.length ? (
              <div className="text-muted-foreground">Sem histórico.</div>
            ) : (
              <ul className="divide-y divide-border">
                {detail.history.map((h, i) => (
                  <li key={i} className="flex flex-wrap items-start justify-between gap-2 py-2">
                    <span className="text-foreground">
                      {HISTORY_LABELS[h.operation] ?? h.operation}
                      {h.reason ? <span className="text-muted-foreground"> · {h.reason}</span> : null}
                      {(h.details as { scope?: string })?.scope === "event" ? <span className="text-muted-foreground"> · evento inteiro</span> : null}
                    </span>
                    <span className="text-muted-foreground">{h.actor === "system" ? "Busca" : h.actor} · {formatDateTime(h.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {canAct && (isOpenStatus || offer.status === "rejected") && (
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-border bg-card p-4 shadow-xs">
            {offer.event_id && (
              <Button variant="outline" onClick={() => setEventDialog(true)} className="h-10 flex-1 gap-2 rounded-none border-border text-xs font-bold text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground">
                <X className="h-4 w-4" /> Retirar evento
              </Button>
            )}
            {(offer.status === "preselected" || offer.status === "approved") && (
              <Button variant="outline" onClick={() => onReject(offer)} className="h-10 flex-1 gap-2 rounded-none border-border text-xs font-bold text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground">
                <X className="h-4 w-4" /> Retirar
              </Button>
            )}
            {(offer.status === "preselected" || offer.status === "excluded") && (
              <Button onClick={() => onApprove(offer)} className="cta-gradient h-10 flex-1 gap-2 rounded-none border-0 text-xs font-bold text-white">
                <Check className="h-4 w-4" /> Aprovar
              </Button>
            )}
          </div>
        )}

        {/* Retirar evento: motivo e confirmação com a quantidade */}
        <Sheet open={eventDialog} onOpenChange={setEventDialog}>
          <SheetContent side="bottom" className="rounded-none border-t border-border bg-card p-6">
            <SheetHeader className="mb-4 text-left">
              <SheetTitle className="text-lg font-bold text-foreground">Retirar evento {offer.event_id}</SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground">
                {detail ? `${detail.event_open_count} ${detail.event_open_count === 1 ? "lote aberto será retirado" : "lotes abertos serão retirados"} (pré-selecionados, aprovados e fora dos filtros).` : "Todos os lotes abertos do evento serão retirados."}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-2">
              <Label htmlFor="event-reason" className="text-xs text-foreground">Motivo *</Label>
              <Textarea id="event-reason" value={eventReason} maxLength={500} rows={3} onChange={(e) => setEventReason(e.target.value)} className="rounded-none border-border text-sm focus-visible:ring-1 focus-visible:ring-foreground" />
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" className="rounded-none" onClick={() => setEventDialog(false)}>Cancelar</Button>
                <Button className="cta-gradient rounded-none border-0 text-white" disabled={savingEvent} onClick={() => void confirmEvent()}>
                  {savingEvent && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Retirar evento
                </Button>
              </div>
            </div>
          </SheetContent>
        </Sheet>
      </SheetContent>
    </Sheet>
  );
}
