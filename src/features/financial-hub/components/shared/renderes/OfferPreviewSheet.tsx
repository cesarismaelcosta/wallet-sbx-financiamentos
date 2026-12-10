/**
 * @fileoverview Vitrine — painel lateral com o detalhe da oferta (lista de ofertas)
 * @path src/features/financial-hub/components/shared/renderes/OfferPreviewSheet.tsx
 *
 * Abre pelo clique no título do card (`CardOfferV` com `onOpenDetail`). A foto do card
 * continua só com as setas e o arraste. Mesmo formato dos painéis do backoffice (cabeçalho fixo, corpo
 * com rolagem, ação no rodapé fixo), mas só com o que o cliente pode ver: nada de dados internos.
 * 1. Cabeçalho: Lote · Oferta e o título;
 * 2. Galeria 16:10 (até 45% da altura da tela) com a foto inteira (object-contain, fundo escuro, como na Superbid): fotos em pé ou
 *    deitadas não são cortadas nem ampliadas; setas, arraste e contador;
 * 3. Modalidade e encerramento, link da Superbid, cidade/UF, vendedor e valor;
 * 4. Dados: categoria, evento e encerramento;
 * 5. Descrição completa da Superbid (como texto: o HTML não é executado).
 * Rodapé: "Voltar" (seta para a esquerda, fecha o painel) e "Simular financiamento" (o mesmo `onSimulate` do card; cadeado sem login). Oferta vendida
 * ou fora da faixa: sem o botão, como no card.
 * Os dados vêm da própria lista (sbx-offer-query já traz a descrição completa): não faz consulta nova.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, FileText, Info, Loader2, Lock, MapPin, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  formatEventDate,
  getOfferCategory,
  getSuperbidUrl,
  ModalityTag,
  type CardEventData,
  type CardOfferData,
  type CardOfferItem,
} from "@/features/financial-hub/components/shared/renderes/CardOfferV";

/** Descrição da Superbid (HTML) como texto com quebras de linha. DOMParser não executa nem carrega nada. */
function descriptionText(html: unknown): string {
  if (typeof html !== "string" || !html) return "";
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n"), "text/html");
  return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

const blockClass = "space-y-3 rounded-none border border-neutral-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900";
const blockTitleClass =
  "flex items-center gap-1.5 border-b border-neutral-200 pb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-900 dark:border-neutral-800 dark:text-neutral-100";

/**
 * Painel de detalhe da oferta na vitrine.
 * @param item Oferta aberta (null = fechado).
 * @param idx Posição do card na lista (para o `onSimulate` e o carregando do botão).
 */
export function OfferPreviewSheet({ item, idx, isCartao, loading, disabled, hasError, onSimulate, onClose, valueRange, requiresLogin }: {
  item: CardOfferItem | null;
  idx: number;
  isCartao: boolean;
  loading: boolean;
  disabled?: boolean;
  hasError?: boolean;
  onSimulate: (item: CardOfferItem, idx: number) => void;
  onClose: () => void;
  valueRange?: { min?: number; max?: number };
  requiresLogin?: boolean;
}) {
  const offerData: CardOfferData = item?.offer || {};
  const eventData: CardEventData = item?.event || {};
  const sellerName = item?.seller?.trade_name;

  const [photoIndex, setPhotoIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  // Outra oferta: volta para a primeira foto
  useEffect(() => setPhotoIndex(0), [offerData.offer_id]);

  const photos = useMemo(
    () =>
      [...(offerData.photos || [])]
        .sort((a, b) => (a.highlight === b.highlight ? 0 : a.highlight ? -1 : 1))
        .map((p) => p.link)
        .filter((l): l is string => !!l),
    [offerData.photos],
  );
  const photo = photos.length ? photos[photoIndex % photos.length] : null;
  const step = (d: number) => photos.length > 1 && setPhotoIndex((i) => (i + d + photos.length) % photos.length);
  const onTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const distance = touchStartX.current - touchEndX.current;
    if (distance > 40) step(1);
    else if (distance < -40) step(-1);
  };

  const formattedDate = formatEventDate(eventData.event_end_date);
  const category = getOfferCategory(offerData, eventData, formattedDate);
  const isLeilao = category === "leilao_tradicional";
  const isTomadaDePreco = category === "tomada_de_preco";
  let priceLabel = "Valor de venda";
  if (isLeilao) priceLabel = "Lance atual";
  else if (isTomadaDePreco) priceLabel = "Valor de referência";
  else if (offerData.is_shopping === true) priceLabel = "Valor de venda por unidade";
  const price = offerData.price_formatted || `R$ ${(offerData.offer_value || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`;
  const showMetric = !isLeilao && !isTomadaDePreco && !!offerData.system_metric;

  const isSold = Boolean(offerData.offer_status?.sold ?? offerData.offer_status_sold);
  const offerValue = Number(offerData.offer_value ?? 0);
  const isOutOfRange =
    !isSold && !!valueRange && offerValue > 0 &&
    ((!!valueRange.min && offerValue < valueRange.min) || (!!valueRange.max && offerValue > valueRange.max));

  const city = offerData.location?.city || "";
  const state = offerData.location?.state || "";
  const locationDisplay = city.includes(" - ") ? city : [city, state].filter((v) => v && v !== "Não informado").join(" - ");
  const subcategory = typeof offerData.subcategory === "string" ? offerData.subcategory : "";
  const productType = typeof offerData.category === "string" ? offerData.category : "";
  const eventDesc = typeof eventData.event_description === "string" ? eventData.event_description : "";
  const description = useMemo(() => descriptionText(offerData.offer_detailed_description), [offerData.offer_detailed_description]);

  const field = (label: string, value: ReactNode) => (
    <div className="flex flex-col">
      <span className="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">{label}</span>
      <span className="mt-0.5 text-neutral-900 dark:text-neutral-100">{value || "—"}</span>
    </div>
  );

  const simulateLabel = item?.is_simulated ? "Refazer simulação" : isCartao ? "Simular parcelamento" : "Simular financiamento";

  return (
    <Sheet open={!!item} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col rounded-none border-l border-neutral-200 bg-white p-0 dark:border-neutral-800 dark:bg-neutral-900 sm:max-w-2xl">
        {/* Cabeçalho fixo */}
        <div className="shrink-0 border-b border-neutral-200 p-6 dark:border-neutral-800">
          <SheetHeader className="space-y-1 text-left">
            <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              {offerData.lot_number ? `Lote #${offerData.lot_number} · ` : ""}Oferta {offerData.offer_id}
            </span>
            <SheetTitle className="text-left text-base font-medium uppercase leading-snug text-neutral-900 dark:text-neutral-100">
              {offerData.offer_description || "Produto sem descrição"}
            </SheetTitle>
            <SheetDescription className="sr-only">Fotos, valor, dados e descrição completa da oferta.</SheetDescription>
          </SheetHeader>
        </div>

        {/* Corpo com rolagem */}
        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">
          {/* Galeria: foto inteira sobre fundo escuro (sem cortar nem ampliar); 16:10, no máximo 45% da altura da tela (notebook menor) */}
          <div
            className="relative aspect-[16/10] max-h-[45vh] w-full touch-pan-y overflow-hidden bg-neutral-900"
            onTouchStart={(e) => { touchEndX.current = null; touchStartX.current = e.targetTouches[0].clientX; }}
            onTouchMove={(e) => { touchEndX.current = e.targetTouches[0].clientX; }}
            onTouchEnd={onTouchEnd}
          >
            {photo ? (
              <img src={photo} alt={offerData.offer_description || ""} className={`h-full w-full object-contain ${isSold ? "grayscale opacity-70" : ""}`} />
            ) : (
              <div className="flex h-full items-center justify-center text-[11px] font-bold uppercase tracking-wider text-neutral-500">Foto indisponível</div>
            )}
            {isSold && (
              <span className="absolute right-2 top-2 rounded-none bg-[#2246A7] px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">Vendido</span>
            )}
            {photos.length > 1 && (
              <>
                <button type="button" onClick={() => step(-1)} aria-label="Foto anterior" className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-none border-none bg-neutral-900/40 p-2 text-white backdrop-blur-sm hover:bg-neutral-900/60">
                  <ArrowLeft size={18} strokeWidth={1.5} />
                </button>
                <button type="button" onClick={() => step(1)} aria-label="Próxima foto" className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-none border-none bg-neutral-900/40 p-2 text-white backdrop-blur-sm hover:bg-neutral-900/60">
                  <ArrowRight size={18} strokeWidth={1.5} />
                </button>
                <span className="absolute bottom-2 right-2 bg-neutral-900/80 px-2 py-1 font-mono text-[10px] text-white">
                  {(photoIndex % photos.length) + 1} de {photos.length}
                </span>
              </>
            )}
          </div>

          {/* Oferta */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              {/* A tag não define a altura da linha: herda a do card (base), não a do corpo do painel (text-xs) */}
              <div className="text-base leading-normal">
                <ModalityTag category={category} formattedDate={formattedDate} />
              </div>
              <a href={getSuperbidUrl(offerData)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100">
                Ver na Superbid <ExternalLink size={14} />
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-neutral-500 dark:text-neutral-400">
              {locationDisplay && <span className="flex items-center gap-1"><MapPin size={12} /> {locationDisplay}</span>}
              {sellerName && sellerName !== "N/A" && <span className="uppercase">{sellerName}</span>}
            </div>
            <div>
              <div className="text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">{priceLabel}</div>
              <div className={`text-2xl font-bold tracking-tight ${isSold ? "text-neutral-400 line-through" : "text-neutral-900 dark:text-neutral-100"}`}>
                {price}
                {showMetric && <span className="ml-1 text-[11px] font-medium uppercase text-neutral-500">/{offerData.system_metric}</span>}
              </div>
            </div>
          </div>

          {/* Dados */}
          <div className={blockClass}>
            <h4 className={blockTitleClass}><Info className="h-3.5 w-3.5" /> Dados da oferta</h4>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {field("Categoria", [productType, subcategory].filter(Boolean).join(" · "))}
              {field("Encerramento", formattedDate !== "—" ? formattedDate : null)}
              {field("Evento", eventDesc)}
            </div>
          </div>

          {/* Descrição completa */}
          <div className={blockClass}>
            <h4 className={blockTitleClass}><FileText className="h-3.5 w-3.5" /> Descrição</h4>
            {description ? (
              <p className="whitespace-pre-line leading-relaxed text-neutral-700 dark:text-neutral-300">{description}</p>
            ) : (
              <p className="text-neutral-500">A Superbid não enviou a descrição desta oferta.</p>
            )}
          </div>
        </div>

        {/* Rodapé fixo: a mesma simulação do card */}
        <div className="shrink-0 space-y-2 border-t border-neutral-200 p-4 dark:border-neutral-800">
          {hasError && (
            <p className="flex items-center gap-1.5 text-[12px] text-neutral-600 dark:text-neutral-300">
              <TriangleAlert size={14} strokeWidth={1.5} className="shrink-0" /> Não foi possível simular agora. Tente novamente.
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} className="group h-11 gap-2 rounded-none text-[13px]">
              <ArrowLeft size={15} strokeWidth={1.5} className="transition-transform group-hover:-translate-x-1" /> Voltar
            </Button>
            {!isSold && !isOutOfRange && item && (
              <Button
                onClick={() => onSimulate(item, idx)}
                disabled={loading || disabled}
                className="group h-11 flex-1 gap-2 rounded-none border-0 text-[13px] font-medium text-white cta-gradient disabled:opacity-50"
              >
                {loading ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Aguarde...</>
                ) : (
                  <>
                    {simulateLabel}
                    {requiresLogin ? <Lock size={15} strokeWidth={1.5} aria-label="Exige login" /> : <ArrowRight size={15} strokeWidth={1.5} className="transition-transform group-hover:translate-x-1" />}
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
