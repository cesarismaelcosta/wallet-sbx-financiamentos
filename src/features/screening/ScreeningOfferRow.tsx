/**
 * @fileoverview Screening — lote em linha (exibição em lista, padrão da tela Lotes)
 * @path src/features/screening/ScreeningOfferRow.tsx
 *
 * Inspirado na lista da Superbid, no padrão visual do app. Uma linha por lote, 220 px de altura
 * (todas alinhadas), em 3 partes:
 * 1. Foto (340 px, sem distorcer: object-cover) com setas entre as fotos e os selos (termo, Vencido,
 *    Evento privado);
 * 2. Lote: modalidade e encerramento, link da Superbid, nº do lote e da oferta, título (2 linhas), cidade/UF,
 *    vendedor e, embaixo, o valor (lance atual, valor de venda…);
 * 3. Pré-seleção: agente, busca · subcategoria · ano, distância da capital e visitas; avisos
 *    (motivo de Fora dos filtros, avaliação, alertas: até 2, depois "+N"), FIPE (veículos);
 *    Aprovar/Retirar; Habilitar (Aprovado); Voltar/Retirar (Habilitado aberto, desliga na Superbid).
 * No celular os blocos ficam um embaixo do outro.
 * Usa os auxiliares de `ScreeningOfferCard.tsx` (link, data, modalidade); o card da vitrine não muda.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, ExternalLink, Filter, Landmark, Loader2, Lock, MapPin, TriangleAlert, Undo2, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatEventDate,
  getOfferCategory,
  getSuperbidUrl,
  ModalityTag,
  type CardEventData,
  type CardOfferData,
} from "@/features/screening/ScreeningOfferCard";
import { alertLabel, capitalDistanceLabel, EXCLUSION_LABELS, FINANCING_MISSING_LABELS, financingMissing, fipePercent, formatMoney, mileageLabel, formatDateTime, offerChannel, type FinancingAction, type ScreeningOffer } from "@/features/screening/screening-api";

/** Tipo do aviso: define cor e ícone. av, seller e term são clicáveis (filtram a tela). */
export type NoteKind = "av" | "seller" | "channel" | "term" | "rule" | "review" | "alert";
/** sub = 2ª linha da tag (ex.: data embaixo de "Aprovado por …"); ocupa o lugar de 2 tags. */
export type Note = { text: string; sub?: string; title?: string; tone: "info" | "alert"; kind: NoteKind; filterValue?: string };
/** Filtro pedido pelo clique numa tag de motivo. */
export type NoteFilter = { kind: "av" | "seller" | "channel" | "term"; value: string; label: string };

const NOTE_CLASS: Record<NoteKind, string> = {
  av: "bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200",
  seller: "bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200",
  channel: "bg-violet-50 text-violet-900 dark:bg-violet-950/40 dark:text-violet-200",
  term: "bg-blue-50 text-[#2246A7] dark:bg-blue-950/40 dark:text-blue-200",
  rule: "bg-orange-50 text-orange-700 dark:bg-orange-950/30 dark:text-orange-200",
  review: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  alert: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
};

/**
 * Avisos do lote em tags de 24 px. AV (cinza), Vendedor (rosa) e Termo (azul) têm o funil e filtram a
 * tela no clique; regra (idade, subcategoria) em contorno; alertas em amarelo.
 * @param max Limite de linhas (o resto vira "+N", com a lista no title); sem max mostra tudo.
 */
export function NoteList({ notes, max, onFilter, wrap }: { notes: Note[]; max?: number; onFilter?: (f: NoteFilter) => void; wrap?: boolean }) {
  // Com limite: mostra as primeiras `max` tags (motivos vêm antes dos alertas) e o excedente vira um
  // "+N" discreto dentro da última tag visível, com a lista no title (não troca a tag por um aviso amarelo)
  // Tag com 2ª linha (sub) conta como 2 no limite
  const shown: Note[] = [];
  let lines = 0;
  for (const n of notes) {
    const size = n.sub && !wrap ? 2 : 1;
    if (max && lines + size > max && shown.length) break;
    shown.push(n);
    lines += size;
  }
  const hidden = notes.slice(shown.length);
  const hiddenTitle = hidden.map((n) => n.title ?? n.text).join("\n");
  // Sem aviso: não reserva espaço (o card vertical ficava com um vazio grande antes dos botões)
  if (notes.length === 0) return null;
  return (
    <ul className={max ? `space-y-1 overflow-hidden ${max === 2 ? "h-13" : ""}` : "space-y-1"}>
      {shown.map((note, i) => {
        const clickable = !!onFilter && !!note.filterValue && (note.kind === "av" || note.kind === "seller" || note.kind === "channel" || note.kind === "term");
        return (
          <li
            key={i}
            title={note.title ?? note.text}
            onClick={clickable ? (e) => { e.stopPropagation(); onFilter!({ kind: note.kind as NoteFilter["kind"], value: note.filterValue!, label: note.text }); } : undefined}
            className={`flex items-center gap-1.5 rounded-none px-2 text-[11px] ${wrap ? "py-1.5" : note.sub ? "h-13" : "h-6"} ${NOTE_CLASS[note.kind]} ${clickable ? "cursor-pointer hover:opacity-80" : ""}`}
          >
            {clickable && <Filter size={12} className="shrink-0 text-brand-accent" />}
            {note.kind === "alert" && <TriangleAlert size={12} className="shrink-0" />}
            {note.sub && !wrap ? (
              <span className="min-w-0 flex-1">
                <span className="block truncate">{note.text}</span>
                <span className="block truncate">{note.sub}</span>
              </span>
            ) : (
              <span className={`min-w-0 flex-1 ${wrap ? "" : "truncate"}`}>{wrap ? note.title ?? note.text : note.text}</span>
            )}
            {hidden.length > 0 && i === shown.length - 1 && (
              <span title={hiddenTitle} onClick={(e) => e.stopPropagation()} className="ml-1 shrink-0 cursor-help rounded-none bg-white/70 px-1.5 text-[10px] font-semibold text-neutral-600 dark:bg-neutral-900/60 dark:text-neutral-300">
                +{hidden.length}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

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

/** "Agente: NOME" com funil: clique filtra os lotes desse agente de vendas (como o do evento). */
export function ManagerChip({ offer, onFilter }: { offer: ScreeningOffer; onFilter?: (f: NoteFilter) => void }) {
  const name = offer.manager_name || "—";
  // Agente não liberado (motivo do filtro): a própria linha vira a faixa cinza do motivo (sem repetir abaixo)
  const reason = offer.exclusion_reasons.includes("manager_not_allowed");
  if (!offer.manager_id || !onFilter) return <div className={`truncate ${reason ? `-mx-1.5 px-1.5 ${NOTE_CLASS.av}` : ""}`}>Agente: {name}</div>;
  return (
    <button
      type="button"
      title={reason ? `Agente de vendas não liberado: ${name}. Clique para ver todos os lotes dele.` : "Ver todos os lotes deste agente de vendas"}
      onClick={(e) => { e.stopPropagation(); onFilter({ kind: "av", value: String(offer.manager_id), label: name }); }}
      className={`flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 text-left transition-colors hover:text-neutral-900 dark:hover:text-neutral-100 ${reason ? `-mx-1.5 px-1.5 ${NOTE_CLASS.av}` : ""}`}
    >
      <Filter size={12} className="shrink-0 text-brand-accent" />
      <span className="truncate">Agente: {name}</span>
    </button>
  );
}

/** Tag azul na foto com a quilometragem (só nos pré-selecionados). */
export function MileageTag({ offer }: { offer: ScreeningOffer }) {
  // Pré-selecionados, Habilitados e Habilitado com erro
  if (!["preselected", "approved", "enabled", "enabled_error"].includes(offer.status) || !offer.mileage_km) return null;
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
    <div className="flex animate-pulse flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900 md:min-h-60 md:flex-row">
      <div className="h-52 shrink-0 bg-neutral-100 dark:bg-neutral-800 md:h-auto md:w-85" />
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
 * 1. Motivos de Fora dos filtros, um por linha (cinza = motivo): "AV: NOME" (agente de vendas não
 *    liberado), "Vendedor: NOME" (vendedor
 *    rejeitado), "Termo: sucata, não liga" (trecho no title), "Idade acima do limite",
 *    "Subcategoria fora da lista", "Canal: GOV" (canal do evento não permitido; "sem canal" se vazio);
 *    Nos Habilitados e Habilitados com erro (item H), os mesmos motivos aparecem como alerta;
 *    no Habilitado com erro, antes de tudo, "Falta: ..." (palavra, Aceita financiamento, Código Fipe);
 * 2. Avaliação/habilitação (negado por, aprovado por, habilitado em);
 * 3. Alertas que não tiram da lista (termo de alerta, distância, cidade, ano não informado). O termo
 *    que tirou da lista não se repete aqui (já está no motivo e na tag azul da foto).
 */
export function offerNotes(offer: ScreeningOffer): Note[] {
  const notes: Note[] = [];
  const termAlerts = offer.alerts.filter((a) => a.type === "excluded_term");
  if (offer.status === "enabled_error") {
    const missing = financingMissing(offer);
    const text = `Falta: ${missing.map((m) => FINANCING_MISSING_LABELS[m] ?? m).join(", ") || "—"}`;
    notes.push({ text, title: `Financiamento ligado na Superbid, mas incompleto. ${text}`, tone: "alert", kind: "alert" });
  }
  // Fora dos filtros: motivo (cinza); Habilitado e com erro: o mesmo motivo como alerta
  const reasonTone: Note["tone"] = offer.status === "excluded" ? "info" : "alert";
  if (offer.status === "excluded" || offer.status === "enabled" || offer.status === "enabled_error") {
    for (const reason of offer.exclusion_reasons) {
      if (reason === "manager_not_allowed") {
        // Mostrado na linha "Agente" (faixa cinza com funil), não repete aqui
        if (offer.manager_id) continue;
        notes.push({ text: `${offer.manager_name || offer.manager_id || "—"}`, title: `Agente de vendas não liberado: ${offer.manager_name || offer.manager_id || "—"}`, tone: reasonTone, kind: "av", filterValue: offer.manager_id ? String(offer.manager_id) : undefined });
      } else if (reason === "seller_blocked") {
        notes.push({ text: `${offer.seller_name || offer.seller_id || "—"}`, title: `Vendedor rejeitado: ${offer.seller_name || offer.seller_id || "—"}`, tone: reasonTone, kind: "seller", filterValue: offer.seller_id ?? undefined });
      }
      else if (reason === "term_found") {
        notes.push({
          text: termAlerts.map((t) => t.term).join(", ") || "—",
          title: termAlerts.map((t) => `Termo "${t.term}": ${t.excerpt ?? ""}`).join("\n"),
          tone: reasonTone,
          kind: "term",
          // todos os termos do lote (filtro múltiplo no alto)
          filterValue: termAlerts.map((t) => t.term).filter(Boolean).join("|") || undefined,
        });
      } else if (reason === "below_min_value") {
        const min = offer.min_offer_value ? `R$ ${Math.round(Number(offer.min_offer_value) / 1000)} mil` : "mínimo";
        notes.push({ text: `Valor (< ${min})`, title: `Valor abaixo do mínimo da busca (${min})`, tone: reasonTone, kind: "rule" });
      } else if (reason === "above_max_mileage") {
        notes.push({ text: `Km (${mileageLabel(offer.mileage_km) || "acima do máximo"})`, title: `Quilometragem acima do máximo da busca: ${mileageLabel(offer.mileage_km) || "—"}`, tone: reasonTone, kind: "rule" });
      } else if (reason === "damaged_items") {
        notes.push({ text: `Avarias (> ${offer.max_damaged_items ?? "limite"})`, title: `${offer.laudo?.damaged_items ?? "?"} itens avariados no laudo (máximo ${offer.max_damaged_items ?? "—"})`, tone: reasonTone, kind: "rule" });
      } else if (reason === "below_fipe") {
        const pct = fipePercent(offer);
        notes.push({ text: `FIPE (${pct ?? "?"}% < ${offer.fipe?.min_percent ?? "mín."}%)`, title: `Valor do lote abaixo de ${offer.fipe?.min_percent ?? "—"}% da FIPE (${offer.fipe?.code ?? "—"}, ${offer.fipe?.model ?? ""})`, tone: reasonTone, kind: "rule" });
      } else if (reason === "channel_not_allowed") {
        // Qual canal retirou o lote (offer_data.channel); vazio = evento sem canal
        const channel = offerChannel(offer);
        const name = channel && channel.ids.length ? channel.names.join(", ") || channel.ids.join(", ") : "sem canal";
        // Clique filtra a tela pelo canal (o primeiro, se o evento tiver mais de um; "none" = sem canal)
        notes.push({ text: `Canal: ${name}`, title: `Canal do evento não permitido na busca: ${name}`, tone: reasonTone, kind: "channel", filterValue: channel ? (channel.ids[0] !== undefined ? String(channel.ids[0]) : "none") : undefined });
      } else if (reason === "bad_engine") {
        notes.push({ text: `Motor: ${offer.laudo?.engine ?? "ruim"}`, title: `Laudo do motor: ${offer.laudo?.engine ?? "—"}`, tone: reasonTone, kind: "rule" });
      } else notes.push({ text: EXCLUSION_LABELS[reason] ?? reason, tone: reasonTone, kind: "rule" });
    }
  }
  if (offer.status === "rejected" && offer.review_reason) notes.push({ text: `Retirado por ${offer.reviewed_by}: ${offer.review_reason}`, tone: "info", kind: "review" });
  if (offer.status === "approved" && offer.reviewed_by) notes.push({ text: `Aprovado por ${offer.reviewed_by}`, sub: `em ${formatDateTime(offer.reviewed_at)}`, title: `Aprovado por ${offer.reviewed_by} em ${formatDateTime(offer.reviewed_at)}`, tone: "info", kind: "review" });
  if (offer.status === "enabled" || offer.status === "enabled_error") {
    notes.push({ text: `Habilitado em ${formatDateTime(offer.enabled_at)}${offer.closed_at ? ` · encerrado em ${formatDateTime(offer.closed_at)}` : ""}`, tone: "info", kind: "review" });
  }
  offer.alerts
    .filter((a) => a.type !== "private_event" && a.type !== "excluded_term")
    .forEach((a) => notes.push({ text: alertLabel(a), title: a.excerpt ? `${alertLabel(a)}: ${a.excerpt}` : undefined, tone: "alert", kind: "alert" }));
  return notes;
}

/**
 * Tag "JÁ HABILITOU · N" (Pré-selecionados, Aprovados, Habilitados e Habilitado com erro; preta, como
 * "Vencido"): o vendedor já teve N outros lotes Habilitados (ou Habilitado com erro), inclusive encerrados.
 */
export function SellerEnabledTag({ offer }: { offer: ScreeningOffer }) {
  const n = Number(offer.seller_enabled_count ?? 0);
  if (!n || !["preselected", "approved", "enabled", "enabled_error"].includes(offer.status)) return null;
  return (
    <span
      className="shrink-0 rounded-none bg-neutral-900/80 px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white"
      title={`Este vendedor (${offer.seller_name || offer.seller_id || "—"}) já teve ${n} ${n === 1 ? "lote habilitado" : "lotes habilitados"} no Screening (financiamento ligado na Superbid).`}
    >
      JÁ HABILITOU · {n}
    </span>
  );
}

/** Busca com FIPE = "Tabela FIPE" definida na configuração da busca (migração 20261206140000). */
export const isFipeSearch = (offer: ScreeningOffer) => !!offer.fipe?.vehicle_type;

/** Busca com FIPE e lote sem FIPE encontrada: não aprova (o banco recusa com fipe_required). */
export const fipeBlocksApproval = (offer: ScreeningOffer) => isFipeSearch(offer) && offer.fipe?.status !== "found";
export const FIPE_REQUIRED_TITLE = "Sem FIPE não aprova: consulte, escolha a versão ou informe o Código Fipe.";

/**
 * Linha da FIPE (carros e caminhões): código, valor e % do lote (vermelho abaixo do mínimo da
 * busca); "escolher versão (N)" e "FIPE não encontrada" abrem a janela da FIPE (onOpen: escolha,
 * nova consulta ou código manual; sem onOpen, só texto); "FIPE pendente".
 * Habilitados e Habilitado com erro: a linha inteira abre a janela (FIPE gravada ou pendente), para
 * consultar e conferir o valor.
 */
export function FipeLine({ offer, onOpen }: { offer: ScreeningOffer; onOpen?: () => void }) {
  if (!isFipeSearch(offer)) return null;
  const f = offer.fipe;
  const openAll = !!onOpen && (offer.status === "enabled" || offer.status === "enabled_error");
  const asButton = (text: string, className: string, title?: string) => (
    <button type="button" onClick={onOpen} title={title} className={`block max-w-full cursor-pointer truncate text-left underline underline-offset-2 hover:text-foreground ${className}`}>{text}</button>
  );
  if (f?.status === "found") {
    const pct = fipePercent(offer);
    const below = pct !== null && f.min_percent ? pct < Number(f.min_percent) : false;
    const text = `FIPE ${f.code}${f.value ? ` · ${formatMoney(f.value)}` : ""}${pct !== null ? ` · lote a ${pct}%` : ""}`;
    const title = `${f.model ?? ""}${f.reference ? ` · tabela ${f.reference}` : ""}${below ? ` · abaixo do mínimo de ${f.min_percent}%` : ""}`;
    if (openAll) return asButton(text, below ? "text-red-600 dark:text-red-400" : "", title);
    return (
      <div className={`truncate ${below ? "text-red-600 dark:text-red-400" : ""}`} title={title}>
        {text}
      </div>
    );
  }
  if (f?.status === "options" || f?.status === "not_found") {
    const text = f.status === "options" ? `FIPE: escolher versão (${f.candidates.length})` : "FIPE não encontrada";
    const title = f.status === "not_found" ? "Marca, modelo ou ano não encontrado na tabela FIPE. Clique para consultar de novo ou informar o código." : undefined;
    return onOpen
      ? <button type="button" onClick={onOpen} title={title} className="block max-w-full cursor-pointer truncate text-left underline underline-offset-2 hover:text-foreground">{text}</button>
      : <div className="truncate" title={title}>{text}</div>;
  }
  return openAll ? asButton("FIPE pendente", "", "Clique para consultar a FIPE") : <div className="truncate">FIPE pendente</div>;
}

/**
 * Lote em linha.
 * @param canReview Perfil manager/admin (mostra Aprovar/Retirar em lote aberto).
 */
export function ScreeningOfferRow({ offer, canReview, busy, onApprove, onReject, onReopen, onOpen, onFilterEvent, onFilter, onFinancing, onChooseFipe }: {
  offer: ScreeningOffer;
  /** Clique na tag de motivo (AV, Vendedor, Termo): filtra a tela. */
  onFilter?: (f: NoteFilter) => void;
  /** Abre o detalhe do lote (clique na foto ou no título). */
  onOpen?: () => void;
  /** Filtra a tela pelo evento do lote. */
  onFilterEvent?: (eventId: number, name: string | null) => void;
  canReview: boolean;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onReopen: () => void;
  /** Financiamento na Superbid (FinancingDialog): Aprovado → Habilitar; Habilitado → Voltar / Retirar. */
  onFinancing?: (action: FinancingAction) => void;
  /** FIPE com mais de uma versão ou não encontrada: abre a janela da FIPE (FipeDialog; manager/admin). */
  onChooseFipe?: () => void;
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
  // Habilitado (e com erro): só aberto (sem encerramento) e com a janela de financiamento
  const showButtons = canReview && !offer.is_expired && (["preselected", "approved", "rejected", "excluded"].includes(offer.status)
    || ((offer.status === "enabled" || offer.status === "enabled_error") && !offer.closed_at && !!onFinancing));
  const buttonClass = "h-9 flex-1 rounded-none text-xs";

  return (
    <div className="flex flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900 md:min-h-60 md:flex-row">
      {/* Foto */}
      <div className="group relative h-52 shrink-0 cursor-pointer bg-neutral-100 dark:bg-neutral-800 md:h-auto md:w-85" onClick={onOpen}>
        {photo ? (
          <img src={photo} alt="" loading="lazy" className={`absolute inset-0 h-full w-full object-cover ${offer.is_expired ? "grayscale" : ""}`} />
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
        {/* JÁ HABILITOU · N no canto superior direito da foto */}
        <div className="absolute right-2 top-2 z-10 flex flex-col items-end"><SellerEnabledTag offer={offer} /></div>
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
      {/* Altura mínima de 240 px: cresce só quando o título quebra em 2 linhas (tela estreita); linhas com shrink-0 */}
      <div className="flex min-w-0 flex-1 flex-col px-5 py-3">
        <div className="flex shrink-0 items-start justify-between gap-3">
          <ModalityTag category={category} formattedDate={formattedDate} />
          <a href={getSuperbidUrl(data)} target="_blank" rel="noopener noreferrer" title="Ver na Superbid" className="text-neutral-400 transition-colors hover:text-neutral-900 dark:hover:text-neutral-100">
            <ExternalLink size={16} />
          </a>
        </div>
        <div className="mt-2 shrink-0 truncate text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
          Lote {data.lot_number || 1} · Oferta {data.offer_id}
          {/* Fora do leilão (Mercado Balcão etc.) a data não aparece na tag de modalidade: encerramento aqui */}
          {category !== "leilao_tradicional" && formattedDate !== "—" ? ` · Encerra ${formattedDate}` : ""}
        </div>
        {/* shrink-0: na coluna flex o título com line-clamp encolhia e cortava a 3ª linha pela metade; assim fica em 2 linhas com "..." */}
        <div onClick={onOpen} className="line-clamp-2 shrink-0 cursor-pointer text-xs font-medium uppercase leading-snug text-neutral-900 hover:underline dark:text-neutral-100" title={data.offer_description}>
          {data.offer_description || "Produto sem descrição"}
        </div>
        {/* Categoria entre o título e a localização (sai da coluna da direita) */}
        <div className="mt-0.5 shrink-0 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
          {offer.search_name}{offer.subcategory_name ? ` · ${offer.subcategory_name}` : ""}{year ? ` · ${year}` : ""}
          {offer.visits !== null ? ` · ${offer.visits.toLocaleString("pt-BR")} visitas` : ""}
        </div>
        <div className="mt-1 flex min-w-0 shrink-0 items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
          {locationDisplay && (
            <span className="flex shrink-0 items-center gap-1">
              <MapPin size={12} /> {locationDisplay}
              {capitalDistanceLabel(offer.capital_distance_km) ? ` · ${capitalDistanceLabel(offer.capital_distance_km)}` : ""}
            </span>
          )}
        </div>
        {/* Vendedor numa linha só, entre a localização e o evento */}
        {sellerName && <div className="mt-1 shrink-0 truncate text-[11px] text-neutral-500 dark:text-neutral-400">Vendedor: <span className="uppercase">{sellerName}</span></div>}
        <div className="mt-1 shrink-0"><EventChip offer={offer} onFilterEvent={onFilterEvent} /></div>
        <div className="mt-auto shrink-0 pt-2">
          <div className="text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">{priceLabel}</div>
          <div className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">{price}</div>
        </div>
      </div>

      {/* Pré-seleção: dados, avisos e avaliação */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-neutral-200 p-5 dark:border-neutral-800 md:w-[320px] md:border-l md:border-t-0">
        <div className="space-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          <ManagerChip offer={offer} onFilter={onFilter} />
          {/* FIPE (carros e caminhões): código, valor e % do lote; versão no title */}
          <FipeLine offer={offer} onOpen={canReview ? onChooseFipe : undefined} />
          {/* Ano, categoria, visitas e distância ficam na coluna do meio; aqui só o km quando não há a tag na foto */}
          {!["preselected", "approved", "enabled", "enabled_error"].includes(offer.status) && offer.mileage_km ? (
            <div className="truncate">{mileageLabel(offer.mileage_km)}</div>
          ) : null}
        </div>
        <NoteList notes={notes} max={2} onFilter={onFilter} />
        {showButtons && (
          <div className="mt-auto flex gap-2">
            {(offer.status === "preselected" || offer.status === "excluded" || offer.status === "rejected") && (
              <span className="flex flex-1" title={fipeBlocksApproval(offer) ? FIPE_REQUIRED_TITLE : undefined}>
                <Button variant="outline" className={`${buttonClass} w-full hover:border-neutral-900 hover:bg-neutral-900 hover:text-white`} onClick={onApprove} disabled={busy || fipeBlocksApproval(offer)}>
                  {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />} Aprovar
                </Button>
              </span>
            )}
            {(offer.status === "preselected" || offer.status === "approved") && (
              <Button variant="outline" className={buttonClass} onClick={onReject} disabled={busy}>
                <X className="mr-1 h-4 w-4" /> Retirar
              </Button>
            )}
            {offer.status === "approved" && onFinancing && (
              <Button variant="outline" title="Habilitar financiamento na Superbid" className={`${buttonClass} hover:border-neutral-900 hover:bg-neutral-900 hover:text-white`} onClick={() => onFinancing("enable")} disabled={busy}>
                <Landmark className="mr-1 h-4 w-4" /> Habilitar
              </Button>
            )}
            {offer.status === "enabled" && onFinancing && (
              <>
                <Button variant="outline" title="Desligar o financiamento na Superbid e voltar para Aprovados" className={`${buttonClass} hover:border-neutral-900 hover:bg-neutral-900 hover:text-white`} onClick={() => onFinancing("back_to_approved")} disabled={busy}>
                  <Undo2 className="mr-1 h-4 w-4" /> Voltar
                </Button>
                <Button variant="outline" title="Desligar o financiamento na Superbid e retirar o lote" className={buttonClass} onClick={() => onFinancing("reject")} disabled={busy}>
                  <X className="mr-1 h-4 w-4" /> Retirar
                </Button>
              </>
            )}
            {offer.status === "enabled_error" && onFinancing && (
              <>
                <Button variant="outline" title="Completar no Webdesk a palavra, Aceita financiamento = Sim e o Código Fipe" className={`${buttonClass} hover:border-neutral-900 hover:bg-neutral-900 hover:text-white`} onClick={() => onFinancing("enable")} disabled={busy}>
                  <Wrench className="mr-1 h-4 w-4" /> Corrigir
                </Button>
                <Button variant="outline" title="Desligar o financiamento na Superbid e retirar o lote" className={buttonClass} onClick={() => onFinancing("reject")} disabled={busy}>
                  <X className="mr-1 h-4 w-4" /> Retirar
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
