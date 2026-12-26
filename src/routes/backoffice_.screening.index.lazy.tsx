/**
 * @fileoverview Screening — lista de lotes para avaliação
 * @path src/routes/backoffice_.screening.index.lazy.tsx
 *
 * Lotes por busca e situação, em lista (`ScreeningOfferRow`, padrão) ou colunas (`ScreeningOfferCard`,
 * cópia do card da vitrine só para o Screening), escolha em "Exibir" lembrada só na aba aberta (aba nova começa em lista); com a contagem de cada situação. Só lotes com a oferta completa.
 *
 * Cabeçalho: título à esquerda e ações da aba (link azul) à direita; filtros no padrão da tela de ofertas
 * (`ScreeningFilterBar` = `DesktopDropdown` da vitrine: Busca, Prazo, Ordenar); abas de situação; cards
 * na largura da tela; paginação no rodapé (padrão do backoffice).
 * - Situações: Pré-selecionados, Aprovados, Retirados, Habilitados, Desligados e Fora dos filtros
 *   (com o motivo em cada card: agente não liberado, vendedor bloqueado, idade, subcategoria).
 * - Ordem: Maior valor (padrão), Menor valor, Mais visitados, Data de encerramento, Código do produto.
 *
 * - Selo "Evento privado" sobre a foto.
 * - Alertas: termos na descrição (com o trecho), distância até a capital da UF, cidade não
 *   localizada. Só alertam, não excluem.
 * - Avaliação (manager e admin): Pré-selecionado → Aprovar / Retirar (motivo obrigatório);
 *   Aprovado → Retirar; Retirado → Aprovar (direto, sem passar por Pré-selecionado). Busca com
 *   tabela FIPE: sem FIPE encontrada, Aprovar fica desabilitado (fipe_required).
 * - Financiamento na Superbid (manager e admin; `FinancingDialog`, login da pessoa na Superbid):
 *   Aprovado → Habilitar; Habilitado aberto → Voltar (para Aprovados) ou Retirar (motivo). Os dois
 *   últimos gravam "Aceita financiamento" = Não e tiram a palavra da descrição no Webdesk.
 *   Na volta do login da Superbid, a tela abre a aba do lote e reabre a janela.
 * - Habilitar todos (aba Aprovados): `FinancingBatchDialog`, um login para todos os aprovados abertos
 *   da busca (não só a página), um por um, em painel lateral só com o andamento e os erros. Volta do login: a janela (individual ou em
 *   lote) reabre na hora, por cima da lista carregando, e continua a ação se já tinha sido pedida.
 * - FIPE (carros e caminhões; só no nosso banco): linha própria com código, valor e % do lote
 *   (`FipeLine`); "escolher versão (N)" e "FIPE não encontrada" abrem `FipeDialog`. "Consultar FIPE" (Pré-selecionados, Habilitados e Habilitado com erro; aprovado já tem FIPE)
 *   consulta todos os lotes da aba ainda sem FIPE, de 5 em 5 (o contador
 *   desce e o ícone gira; Edge Function fipe-lookup; a consulta gratuita aceita 500 por dia). Sem
 *   pendentes, vira "Reconsultar FIPE" (mais de uma versão ou não encontrada).
 * - Prazo Abertos / Vencidos em todas as situações (vencido = data de fim passada ou encerrado pela
 *   busca, calculado na hora da consulta): "Pré-selecionado vencido", "Habilitado vencido" etc.
 *   Nada some da tela. Lote vencido ganha o selo "Vencido" sobre a foto.
 * - Paginação no padrão do backoffice: 50 por página, "1 a 50" e Anterior / Próxima.
 * - CSV com todos os lotes da situação e busca escolhidas.
 * - "Busca na Superbid" (`SearchPanel.tsx`): painel com a última busca e as ações. A lista não
 *   recarrega sozinha; busca concluída depois do carregamento avisa e oferece "Recarregar lista".
 *
 * Banco: get_screening_offers, save_screening_offer_review, get_screening_config (ver
 * `src/features/screening/screening-api.ts`).
 *
 * Histórico:
 * - 26/12/2026: quantidade das abas no Badge (desenho da tela Bancos): azul em Pré-selecionados, Aprovados e
 *   Habilitado com erro, onde a pessoa precisa agir; cinza nas outras.
 * - 25/12/2026: a escolha Lista/Colunas passa a valer só na aba aberta (sessionStorage; o lint proíbe localStorage). Comentário
 *   nas funções que não tinham e o da consulta da FIPE de volta para junto dela (v120).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute, useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpDown, CalendarClock, Network, Tags, Check, ChevronLeft, ChevronRight, Columns3, Download, Landmark, List, Loader2, Lock, RefreshCw, Undo2, Wrench, X } from "lucide-react";
import { FipeDialog } from "@/features/screening/FipeDialog";
import { FinancingDialog, type FinancingRequest } from "@/features/screening/FinancingDialog";
import { FinancingBatchDialog } from "@/features/screening/FinancingBatchDialog";
import { clearFinancingPending, readFinancingPending } from "@/features/screening/WebdeskSession";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/design-system/sbx-design-system-9f1c03/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScreeningOfferCard } from "@/features/screening/ScreeningOfferCard";
import { EventChip, FipeLine, ManagerChip, SellerEnabledTag, FIPE_REQUIRED_TITLE, fipeBlocksApproval, isFipeSearch, MileageTag, NoteList, offerNotes, ScreeningOfferRow, ScreeningOfferRowSkeleton, TermTag, type NoteFilter } from "@/features/screening/ScreeningOfferRow";
import { CardOfferVSkeleton } from "@/features/financial-hub/components/shared/renderes/CardOfferVSkeleton";
import { OfferDetailPanel } from "@/features/screening/OfferDetailPanel";
import { useScreeningAuth } from "@/integrations/auth/ScreeningAuthContext";
import { useScreeningListSync } from "@/features/screening/list-sync";
import { ScreeningFilterBar, type ScreeningFilter } from "@/features/screening/ScreeningFilters";
import {
  alertLabel,
  capitalDistanceLabel,
  mileageLabel,
  downloadCsv,
  EXCLUSION_LABELS,
  fetchAllScreeningOffers,
  fetchScreeningConfig,
  fetchScreeningOffers,
  financingMissing,
  fipeFromResult,
  FIPE_LOOKUP_BATCH,
  formatDateTime,
  lookupOffersFipe,
  ORDER_LABELS,
  reviewScreeningOffer,
  ScreeningError,
  STATUS_LABEL_ONE,
  STATUS_LABELS,
  superbidOfferUrl,
  todayStamp,
  type FinancingAction,
  type ScreeningListStatus,
  type ScreeningOffer,
  type ScreeningStatus,
  type ScreeningOffersPage,
  type ScreeningOrder,
  type ScreeningSearch,
  ORIGIN_LABELS,
  type OriginReason,
} from "@/features/screening/screening-api";

export const Route = createLazyFileRoute("/backoffice_/screening/")({
  component: ScreeningOffersPage,
});

/** Situações da lista (abas). */
const LIST_STATUSES: ScreeningListStatus[] = ["preselected", "approved", "rejected", "enabled", "enabled_error", "disabled", "excluded"];

/** Abas em que a pessoa precisa agir: a quantidade fica no box azul (nas outras, cinza). */
const ACTION_STATUSES: ScreeningListStatus[] = ["preselected", "approved", "enabled_error"];
/** Lotes por página. */
const PAGE_SIZE = 50;
/** Sem busca escolhida: todas. */
const ALL_SEARCHES = "all";
/** Simular não se aplica no Screening: o card da vitrine pede a função. */
const noop = () => {};
/** Nome da preferência Lista/Colunas no sessionStorage. */
const VIEW_KEY = "screening:lotes:view";
/** Ações da aba no estilo link: ícone e nome no azul do botão Excel do Reports (`text-brand-accent`), sem caixa. */
const LINK_ACTION = "inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50";
type ViewMode = "list" | "grid";

/** Exibição lembrada nesta aba do navegador (lista é o padrão). */
function readView(): ViewMode {
  try {
    return sessionStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

/** Tela de lotes do Screening: filtros, abas de situação, lista ou colunas, avaliação, FIPE e financiamento. */
function ScreeningOffersPage() {
  const { screeningUser } = useScreeningAuth();
  const canReview = screeningUser?.role === "admin" || screeningUser?.role === "manager";

  const [searches, setSearches] = useState<ScreeningSearch[]>([]);
  // Busca vem do menu lateral (Carros, Caminhões, Imóveis): /backoffice/screening?busca=<search_key>
  const location = useLocation();
  const navigate = useNavigate();
  const searchKey = String((location.search as Record<string, unknown>)?.busca ?? "");
  const currentSearch = searches.find((s) => s.search_key === searchKey) ?? null;
  const searchId = currentSearch?.id ?? ALL_SEARCHES;
  // Volta do login da Superbid: abre na aba do lote que estava com a janela aberta
  const [status, setStatus] = useState<ScreeningListStatus>(() => {
    const p = readFinancingPending();
    return p?.kind === "single" ? (p.offer.status as ScreeningListStatus) : p?.kind === "batch" ? "approved" : "preselected";
  });
  const [expired, setExpired] = useState(false);
  const [order, setOrder] = useState<ScreeningOrder>("value_desc");
  const [terms, setTerms] = useState<string[]>([]);
  const [eventFilter, setEventFilter] = useState<{ id: number; name: string | null } | null>(null);
  const [detailOffer, setDetailOffer] = useState<ScreeningOffer | null>(null);
  // Financiamento na Superbid (Habilitar / Voltar / Retirar); reabre na volta do login da Superbid
  const [financing, setFinancing] = useState<FinancingRequest | null>(null);
  // Habilitar em lote (aba Aprovados)
  const [batch, setBatch] = useState<{ offers: ScreeningOffer[]; resume: boolean } | null>(null);
  // Volta do login do "Habilitar todos": ids guardados; o painel abre quando a aba Aprovados carrega
  const [pendingBatch, setPendingBatch] = useState<{ ids: string[]; resume: boolean } | null>(null);
  const [fipeBusy, setFipeBusy] = useState(false);
  // FIPE com mais de uma versão ou não encontrada: janela da FIPE (link na linha/card)
  const [fipeChoosing, setFipeChoosing] = useState<ScreeningOffer | null>(null);
  /** Clique no evento do lote: mostra só os lotes dele. */
  const filterEvent = (id: number, name: string | null) => setEventFilter({ id, name });
  const [managerFilter, setManagerFilter] = useState<{ id: number; name: string } | null>(null);
  const [sellerFilter, setSellerFilter] = useState<{ id: string; name: string } | null>(null);
  // Canal do evento: código ("5") ou "none" (evento sem canal)
  const [channelFilter, setChannelFilter] = useState<{ id: string; name: string } | null>(null);
  // Origem: regra que retirou o lote (AV, Canal, Vendedor)
  const [originFilter, setOriginFilter] = useState<OriginReason | null>(null);
  /** Clique na tag de motivo: AV, Vendedor, Canal ou Termo. */
  const applyNoteFilter = (f: NoteFilter) => {
    if (f.kind === "av") setManagerFilter({ id: Number(f.value), name: f.label });
    else if (f.kind === "seller") setSellerFilter({ id: f.value, name: f.label });
    else if (f.kind === "channel") setChannelFilter({ id: f.value, name: f.label.replace(/^Canal: /, "") });
    else setTerms(f.value.split("|"));
  };
  const [view, setView] = useState<ViewMode>(readView);
  /** Troca entre Lista e Colunas e lembra a escolha nesta aba do navegador. */
  const changeView = (mode: ViewMode) => {
    setView(mode);
    try {
      sessionStorage.setItem(VIEW_KEY, mode);
    } catch {
      // navegador sem armazenamento: vale só nesta visita
    }
  };
  const [data, setData] = useState<ScreeningOffersPage | null>(null);
  const [offers, setOffers] = useState<ScreeningOffer[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [exporting, setExporting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ScreeningOffer | null>(null);
  const [reason, setReason] = useState("");

  const selectedSearch = searchId === ALL_SEARCHES ? null : searchId;

  /** Carrega a página da lista com a busca, a situação e os filtros atuais. */
  const load = useCallback(async () => {
    // Espera a lista de buscas (a busca da tela vem do menu)
    if (searches.length === 0) return;
    setLoading(true);
    try {
      const result = await fetchScreeningOffers({ searchId: selectedSearch, status, expired, order, terms, eventId: eventFilter?.id ?? null, managerId: managerFilter?.id ?? null, sellerId: sellerFilter?.id ?? null, channel: channelFilter?.id ?? null, origin: originFilter, page, pageSize: PAGE_SIZE });
      setData(result);
      setOffers(result.offers);
      setLoadedAt(Date.now());
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [searches.length, selectedSearch, status, expired, order, terms, eventFilter, managerFilter, sellerFilter, channelFilter, originFilter, page]);
  // Item "Atualizar ofertas" do menu: aviso de novos dados e "Recarregar lista"
  useScreeningListSync(loadedAt, useCallback(() => void load(), [load]));

  // Troca de busca, situação, prazo ou ordem volta para a primeira página
  useEffect(() => {
    setPage(1);
  }, [selectedSearch, status, expired, order, terms, eventFilter, managerFilter, sellerFilter, channelFilter, originFilter]);

  // Troca de página: volta para o alto da lista (a rolagem é a da área de conteúdo do layout)
  useEffect(() => {
    document.querySelector("main")?.scrollTo({ top: 0 });
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  // Volta do login da Superbid: reabre na hora (por cima da lista carregando) a janela que estava
  // aberta, com o lote/ação/motivo (ou os lotes do lote em massa) guardados antes de sair
  useEffect(() => {
    const p = readFinancingPending();
    if (!p) return;
    clearFinancingPending();
    if (p.kind === "single") setFinancing({ offer: p.offer, action: p.action, reason: p.reason, resume: p.resume });
    else setPendingBatch({ ids: p.ids ?? [], resume: p.resume });
  }, []);

  /** Lote saiu desta aba (avaliação ou financiamento): tira da lista e acerta as contagens. */
  const moveOffer = (offer: ScreeningOffer, newStatus: ScreeningStatus) => {
    setOffers((prev) => prev.filter((o) => o.id !== offer.id));
    setData((prev) => {
      if (!prev) return prev;
      const group = offer.is_expired ? "expired" : "open";
      const counts = { ...prev.counts[group] };
      counts[offer.status] = Math.max((counts[offer.status] ?? 1) - 1, 0);
      counts[newStatus] = (counts[newStatus] ?? 0) + 1;
      return { ...prev, total: Math.max(prev.total - 1, 0), counts: { ...prev.counts, [group]: counts } };
    });
  };

  // Todos os lotes abertos da aba (não só a página), para "Consultar FIPE" e "Habilitar todos"
  const [tabAll, setTabAll] = useState<ScreeningOffer[]>([]);
  useEffect(() => {
    setTabAll([]);
    if (searches.length === 0 || expired || !["preselected", "approved", "enabled", "enabled_error"].includes(status)) return;
    let alive = true;
    fetchAllScreeningOffers(selectedSearch, status, false, order, terms, eventFilter?.id ?? null, managerFilter?.id ?? null, sellerFilter?.id ?? null, channelFilter?.id ?? null, originFilter)
      .then((all) => { if (alive) setTabAll(all); })
      .catch((err: Error) => toast.error(err.message));
    return () => { alive = false; };
  }, [loadedAt, searches.length, selectedSearch, status, expired, order, terms, eventFilter, managerFilter, sellerFilter, channelFilter, originFilter]);

  // Volta do login do "Habilitar todos": monta o painel com os lotes guardados (pelos ids)
  useEffect(() => {
    if (!pendingBatch || status !== "approved" || tabAll.length === 0) return;
    const ids = new Set(pendingBatch.ids);
    setBatch({ offers: tabAll.filter((o) => ids.has(o.id)), resume: pendingBatch.resume });
    setPendingBatch(null);
  }, [pendingBatch, status, tabAll]);

  // FIPE: todos os lotes da aba (carros e caminhões) ainda sem consulta.
  // Consulta em grupos de FIPE_LOOKUP_BATCH; cada grupo atualiza as linhas (o contador do botão desce).
  // Sem pendentes: o botão reconsulta todos os da aba com mais de uma versão ou não encontrados.
  // Consultar FIPE: Pré-selecionados, Habilitados e Habilitado com erro (06/12: os habilitados pela
  // Superbid entravam sem consulta; com Código Fipe na Superbid, a consulta é por ele)
  const fipeTab = ["preselected", "enabled", "enabled_error"].includes(status) && !expired;
  const fipeNew = fipeTab ? tabAll.filter((o) => isFipeSearch(o) && !o.fipe?.status) : [];
  const fipeRetry = fipeTab ? tabAll.filter((o) => isFipeSearch(o) && (o.fipe?.status === "options" || o.fipe?.status === "not_found")) : [];
  const fipePending = fipeNew.length ? fipeNew : fipeRetry;
  const fipeRetrying = fipeNew.length === 0 && fipeRetry.length > 0;
  // Na reconsulta, o lote sai do contador quando a resposta chega (mesmo continuando sem FIPE)
  const [fipeDone, setFipeDone] = useState<Set<string>>(new Set());
  const fipeLeft = fipePending.filter((o) => !fipeDone.has(o.id)).length;
  /** Consulta a FIPE dos lotes pendentes da aba, em grupos; para se a fonte ficar indisponível. No fim, recarrega a lista. */
  const consultFipe = async () => {
    setFipeBusy(true);
    setFipeDone(new Set());
    try {
      let found = 0, below = 0, options = 0, none = 0, unavailable = 0;
      const queue = [...fipePending];
      for (let i = 0; i < queue.length; i += FIPE_LOOKUP_BATCH) {
        const results = await lookupOffersFipe(queue.slice(i, i + FIPE_LOOKUP_BATCH).map((o) => o.id));
        const byId = new Map(results.filter((r) => r.reason !== "source_unavailable").map((r) => [r.id, r]));
        const apply = (list: ScreeningOffer[]) => list.map((o) => {
          const r = byId.get(o.id);
          return r ? { ...o, fipe: fipeFromResult(r, o.fipe?.min_percent ?? null, o.fipe?.vehicle_type ?? null) } : o;
        });
        setOffers(apply);
        setTabAll(apply);
        setFipeDone((prev) => new Set([...prev, ...byId.keys()]));
        for (const r of results) {
          if (r.reason === "source_unavailable") unavailable++;
          else if (r.status === "found") found++;
          else if (r.status === "options") options++;
          else none++;
          if (r.below_fipe) below++;
        }
        if (unavailable) break;
      }
      const parts = [`${found} com FIPE`, options ? `${options} com versão a escolher` : "", none ? `${none} sem FIPE` : "", below ? `${below} abaixo do mínimo (Fora dos filtros)` : ""].filter(Boolean);
      if (unavailable) toast.error(`FIPE indisponível agora. ${parts.join(", ")}.`, { duration: Infinity, closeButton: true });
      else toast.success(`FIPE consultada: ${parts.join(", ")}.`);
    } catch (err) {
      // Erro fica na tela até fechar (a lista recarrega e "pisca")
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível consultar a FIPE.", { duration: Infinity, closeButton: true });
    } finally {
      setFipeBusy(false);
      setFipeDone(new Set());
      void load();
    }
  };
  // Aprovados abertos da busca toda (para "Habilitar todos")
  const batchOffers = status === "approved" && !expired ? tabAll.filter((o) => o.status === "approved" && !o.closed_at && !o.is_expired) : [];
  // Corrigir (Habilitado com erro) faltando o Código Fipe e sem FIPE encontrada: abre a FIPE antes;
  // gravada a FIPE, a lista recarrega e a janela do Corrigir abre com o lote atualizado
  const [fixAfterFipe, setFixAfterFipe] = useState<string | null>(null);
  /** Abre a janela de financiamento do lote (ou a da FIPE antes, quando falta o código para corrigir). */
  const openFinancing = (offer: ScreeningOffer, action: FinancingAction) => {
    if (action === "enable" && offer.status === "enabled_error" && isFipeSearch(offer)
        && offer.fipe?.status !== "found" && financingMissing(offer).includes("fipe_code")) {
      setFixAfterFipe(offer.id);
      setFipeChoosing(offer);
      return;
    }
    setFinancing({ offer, action });
  };
  useEffect(() => {
    if (!fixAfterFipe || fipeChoosing) return;
    const updated = offers.find((o) => o.id === fixAfterFipe);
    if (updated?.fipe?.status === "found") {
      setFixAfterFipe(null);
      setFinancing({ offer: updated, action: "enable" });
    }
  }, [offers, fixAfterFipe, fipeChoosing]);

  useEffect(() => {
    fetchScreeningConfig()
      .then((config) => {
        if (!searchKey) {
          const first = config.searches.find((s) => s.is_active) ?? config.searches[0];
          if (first) navigate({ to: "/backoffice/screening", search: { busca: first.search_key } as never, replace: true });
        }
        return config;
      })
      .then((config) => setSearches(config.searches))
      .catch((err: Error) => toast.error(err.message));
  }, []);

  /** Aplica a avaliação e tira o lote da lista atual (ele mudou de situação). */
  const review = async (offer: ScreeningOffer, action: "approve" | "reject" | "reopen", rejectReason?: string) => {
    setBusyId(offer.id);
    try {
      const newStatus = await reviewScreeningOffer(offer.id, action, rejectReason);
      toast.success(`Lote ${offer.offer_id}: ${STATUS_LABEL_ONE[newStatus].toLowerCase()}.`);
      moveOffer(offer, newStatus);
      return true;
    } catch (err) {
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível salvar a avaliação.");
      if (err instanceof ScreeningError && err.code === "invalid_transition") void load();
      return false;
    } finally {
      setBusyId(null);
    }
  };

  /** Confirma o Retirar: exige o motivo e fecha a janela se gravou. */
  const confirmReject = async () => {
    if (!rejecting) return;
    const text = reason.trim();
    if (!text) return toast.error("Informe o motivo.");
    if (await review(rejecting, "reject", text)) {
      setRejecting(null);
      setReason("");
    }
  };

  /** Baixa o CSV com todos os lotes da situação e dos filtros atuais, não só os da página. */
  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllScreeningOffers(selectedSearch, status, expired, order, terms, eventFilter?.id ?? null, managerFilter?.id ?? null, sellerFilter?.id ?? null, channelFilter?.id ?? null, originFilter);
      downloadCsv(
        `screening_${STATUS_LABELS[status].toLowerCase().replace(/\s+/g, "-")}${expired ? "_vencidos" : ""}_${todayStamp()}.csv`,
        ["Lote", "Busca", "Situação", "Motivo fora dos filtros", "Descrição", "Valor", "Visitas", "Cidade", "UF", "Distância da capital (km)", "Agente", "Código do agente",
          "Vendedor", "Código do vendedor", "Subcategoria", "Ano de fabricação", "Ano do modelo", "Encerramento", "Evento privado",
          "Alertas", "Avaliado por", "Avaliado em", "Motivo", "Link"],
        all.map((o) => [
          o.offer_id, o.search_name, `${STATUS_LABEL_ONE[o.status]}${o.is_expired ? " vencido" : ""}`,
          o.exclusion_reasons.map((r) => EXCLUSION_LABELS[r] ?? r).join(" | "), String(o.offer_data?.offer?.offer_description ?? ""),
          o.offer_value ?? "", o.visits ?? "", o.city ?? "", o.state ?? "", o.capital_distance_km ?? "", o.manager_name ?? "", o.manager_id ?? "",
          o.seller_name ?? "", o.seller_id ?? "", o.subcategory_name ?? "", o.manufacture_year ?? "", o.model_year ?? "",
          formatDateTime(o.end_date), o.is_private_event ? "Sim" : "Não", o.alerts.map(alertLabel).join(" | "),
          o.reviewed_by ?? "", o.reviewed_at ? formatDateTime(o.reviewed_at) : "", o.review_reason ?? "", superbidOfferUrl(o),
        ]),
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const counts = (expired ? data?.counts?.expired : data?.counts?.open) ?? {};
  const totalPages = data ? Math.ceil(data.total / PAGE_SIZE) : 0;

  // Termo: só quando há lote com termo na situação atual (os termos tiram o lote da lista, então em
  // Pré-selecionados normalmente não há nenhum) ou quando um termo já está escolhido
  const showTermFilter = Object.keys(data?.term_counts ?? {}).length > 0 || terms.length > 0;
  // Origem (AV, Canal, Vendedor): contagens do banco; aparece se houver opção ou filtro ligado
  const originCounts = data?.origin_counts ?? {};
  const showOriginFilter = !!originFilter || Object.values(originCounts).some((n) => (n ?? 0) > 0);
  const filters: ScreeningFilter[] = [
    {
      key: "expired",
      icon: CalendarClock,
      label: "Prazo",
      value: expired ? "expired" : "open",
      options: [{ value: "open", label: "Abertos" }, { value: "expired", label: "Vencidos" }],
      onChange: (value) => setExpired(value === "expired"),
    },
    ...(showTermFilter ? [{
      key: "term",
      icon: Tags,
      // Vários termos: cada escolha liga/desliga o termo; "Todos os termos" limpa
      label: terms.length > 1 ? `${terms.length} termos` : "Termo",
      value: terms.length === 0 ? "" : terms.length === 1 ? terms[0] : "__multi",
      options: [
        { value: "", label: "Todos os termos" },
        ...Object.entries(data?.term_counts ?? {}).sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ value: t, label: `${terms.includes(t) ? "✓ " : ""}${t} (${n})` })),
        ...terms.filter((t) => !(data?.term_counts ?? {})[t]).map((t) => ({ value: t, label: `✓ ${t} (0)` })),
      ],
      onChange: (value: string) => setTerms((prev) => (!value ? [] : prev.includes(value) ? prev.filter((t) => t !== value) : [...prev, value])),
    }] : []),
    ...(showOriginFilter ? [{
      key: "origin",
      icon: Network,
      // Origem: lotes retirados por AV não liberado, canal não aceito ou vendedor bloqueado
      label: "Origem",
      value: originFilter ?? "",
      options: [
        { value: "", label: "Todas as origens" },
        ...(Object.keys(ORIGIN_LABELS) as OriginReason[]).map((r) => ({ value: r, label: `${ORIGIN_LABELS[r]} (${originCounts[r] ?? 0})` })),
      ],
      onChange: (value: string) => setOriginFilter((value || null) as OriginReason | null),
    }] : []),
    {
      key: "order",
      icon: ArrowUpDown,
      label: "Ordenar",
      value: order,
      options: (Object.keys(ORDER_LABELS) as ScreeningOrder[]).map((o) => ({ value: o, label: ORDER_LABELS[o] })),
      onChange: (value) => setOrder(value as ScreeningOrder),
    },
  ];

  return (
    <div className="space-y-4">
      {/* Título e abas fixos no alto ao rolar (cobrem o recuo da área de conteúdo, com fundo) */}
      <div className="sticky -top-4 z-20 -mx-4 -mt-4 space-y-3 bg-background px-4 pt-4 sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6 lg:-top-8 lg:-mx-8 lg:-mt-8 lg:px-8 lg:pt-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="page-header-title">{currentSearch?.name ?? "Lotes"}</h1>
          </div>
          {/* Ações da aba (ícone e nome em azul): à direita, alinhadas ao título */}
          <div className="flex min-h-[2.15rem] flex-wrap items-center gap-x-5 gap-y-2">
            {canReview && status === "approved" && !expired && (
              <button type="button" onClick={() => setBatch({ offers: batchOffers, resume: false })} disabled={loading || batchOffers.length === 0} title="Habilita o financiamento no Webdesk de todos os aprovados abertos desta busca" className={LINK_ACTION}>
                <Landmark className="h-4 w-4" />
                Habilitar todos{batchOffers.length ? ` (${batchOffers.length})` : ""}
              </button>
            )}
            {canReview && fipeTab && (
              <button type="button" onClick={() => void consultFipe()} disabled={fipeBusy || loading || fipePending.length === 0} title={fipeRetrying ? "Consulta de novo todos os lotes da aba com mais de uma versão ou FIPE não encontrada" : "Consulta a FIPE de todos os lotes da aba ainda sem FIPE (com Código Fipe na Superbid, por ele)"} className={LINK_ACTION}>
                <RefreshCw className={`h-4 w-4 ${fipeBusy ? "animate-spin" : ""}`} />
                {fipeBusy ? "Consultando FIPE…" : "Consultar FIPE"}{fipeLeft ? ` (${fipeLeft})` : ""}
              </button>
            )}
            <button type="button" onClick={exportCsv} disabled={exporting || loading || !data?.total} className={LINK_ACTION}>
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Exportar
            </button>
          </div>
        </div>

        {/* Situações */}
        {/* Abas: uma linha só, com rolagem lateral no celular */}
        <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {LIST_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-3 py-3 text-xs transition-colors ${
                status === s ? "border-brand-accent font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {/* Antes de carregar: só o nome (piscando), sem "0". Quantidade no Badge, como na tela Bancos */}
              <span className={data ? "" : "animate-pulse"}>{STATUS_LABELS[s]}</span>
              {data && (
                <Badge variant={ACTION_STATUSES.includes(s) ? "default" : "secondary"} className="min-w-6 justify-center px-2 text-[10px]">
                  {(counts[s] ?? 0).toLocaleString("pt-BR")}
                </Badge>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Filtros: abaixo das abas, com o mesmo espaço em cima e embaixo */}
      <ScreeningFilterBar
        filters={filters}
        start={eventFilter || managerFilter || sellerFilter || channelFilter || terms.length > 0 ? (
          <>
            {/* Filtros ativos vindos dos cards (evento, AV, vendedor), na altura dos dropdowns */}
            {eventFilter && (
              <span className="flex min-w-0 max-w-full items-center gap-2 rounded-none border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs font-medium text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
                <span className="truncate">Evento {eventFilter.id}{eventFilter.name ? ` · ${eventFilter.name}` : ""}</span>
                <button type="button" aria-label="Tirar este filtro" onClick={() => setEventFilter(null)} className="shrink-0 cursor-pointer text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
            {managerFilter && (
              <span className="flex min-w-0 max-w-full items-center gap-2 rounded-none border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs font-medium text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
                <span className="truncate">AV: {managerFilter.name}</span>
                <button type="button" aria-label="Tirar este filtro" onClick={() => setManagerFilter(null)} className="shrink-0 cursor-pointer text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
            {channelFilter && (
              <span className="flex min-w-0 max-w-full items-center gap-2 rounded-none border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs font-medium text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
                <span className="truncate">Canal: {channelFilter.name}</span>
                <button type="button" aria-label="Tirar este filtro" onClick={() => setChannelFilter(null)} className="shrink-0 cursor-pointer text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
            {sellerFilter && (
              <span className="flex min-w-0 max-w-full items-center gap-2 rounded-none border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs font-medium text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
                <span className="truncate">Vendedor: {sellerFilter.name}</span>
                <button type="button" aria-label="Tirar este filtro" onClick={() => setSellerFilter(null)} className="shrink-0 cursor-pointer text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
            {terms.map((t) => (
              <span key={t} className="flex min-w-0 max-w-full items-center gap-2 rounded-none border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs font-medium text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
                <span className="truncate">Termo: {t}</span>
                <button type="button" aria-label="Tirar este termo" onClick={() => setTerms((prev) => prev.filter((x) => x !== t))} className="shrink-0 cursor-pointer text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
            <button type="button" onClick={() => { setEventFilter(null); setManagerFilter(null); setSellerFilter(null); setChannelFilter(null); setOriginFilter(null); setTerms([]); }} className="cursor-pointer text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Limpar filtros
            </button>
          </>
        ) : undefined}
        extra={
          <div className="ml-2 flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-300">
            <span className="mr-1 select-none">Exibir</span>
            <button type="button" title="Colunas" aria-pressed={view === "grid"} onClick={() => changeView("grid")} className={`cursor-pointer p-0.5 transition-colors ${view === "grid" ? "text-brand-accent" : "text-neutral-300 hover:text-neutral-500 dark:text-neutral-600"}`}>
              <Columns3 size={18} />
            </button>
            <button type="button" title="Lista" aria-pressed={view === "list"} onClick={() => changeView("list")} className={`cursor-pointer p-0.5 transition-colors ${view === "list" ? "text-brand-accent" : "text-neutral-300 hover:text-neutral-500 dark:text-neutral-600"}`}>
              <List size={18} />
            </button>
          </div>
        }
      />

      <div className="space-y-4">
          {loading ? (
            view === "list" ? (
              <div className="space-y-3">{[1, 2, 3, 4].map((i) => <ScreeningOfferRowSkeleton key={i} />)}</div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <CardOfferVSkeleton key={i} />)}</div>
            )
          ) : offers.length === 0 ? (
            <div className="rounded-none border border-border bg-card p-10 text-center text-xs text-muted-foreground">
              {expired ? "Nenhum lote vencido nesta situação." : "Nenhum lote aberto nesta situação."}
            </div>
          ) : view === "list" ? (
            <div className="space-y-3">
              {offers.map((offer) => (
                <ScreeningOfferRow
                  key={offer.id}
                  offer={offer}
                  canReview={canReview}
                  busy={busyId === offer.id}
                  onApprove={() => void review(offer, "approve")}
                  onReject={() => { setReason(""); setRejecting(offer); }}
                  onReopen={() => void review(offer, "reopen")}
                  onOpen={() => setDetailOffer(offer)}
                  onFilterEvent={filterEvent}
                  onFilter={applyNoteFilter}
                  onFinancing={(action) => openFinancing(offer, action)}
                  onChooseFipe={() => setFipeChoosing(offer)}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {offers.map((offer, idx) => (
                <ScreeningOfferCard
                  key={offer.id}
                  item={offer.offer_data}
                  idx={idx}
                  isCartao={false}
                  loading={false}
                  onSimulate={noop}
                  onOpen={() => setDetailOffer(offer)}
                  photoBadge={offer.is_private_event || offer.is_expired || offer.matched_terms?.length || (["preselected", "approved", "enabled", "enabled_error"].includes(offer.status) && offer.mileage_km) ? (
                    <div className="flex flex-col items-start gap-1">
                      <TermTag terms={offer.matched_terms} />
                      <MileageTag offer={offer} />
                      {offer.is_expired && (
                        <span className="rounded-none bg-neutral-900/80 px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">
                          Vencido
                        </span>
                      )}
                      {offer.is_private_event && (
                        <span className="flex items-center gap-1 rounded-none bg-[#2246A7] px-2 py-1 font-mono text-[9px] font-light uppercase tracking-[0.18em] text-white">
                          <Lock size={10} /> Evento privado
                        </span>
                      )}
                    </div>
                  ) : undefined}
                  photoBadgeRight={<SellerEnabledTag offer={offer} />}
                  lotSuffix={[offer.manufacture_year, offer.model_year].filter(Boolean).join("/")}
                  locationExtra={offer.capital_distance_km !== null ? capitalDistanceLabel(offer.capital_distance_km) : undefined}
                  afterTitle={
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {/* FIPE logo abaixo do título; agente na linha de baixo (o ano fica ao lado do lote) */}
                      {isFipeSearch(offer) && <FipeLine offer={offer} onOpen={canReview ? () => setFipeChoosing(offer) : undefined} />}
                      <div className="mt-2"><ManagerChip offer={offer} onFilter={applyNoteFilter} /></div>
                    </div>
                  }
                  afterLocation={<div className="text-[11px]"><EventChip offer={offer} onFilterEvent={filterEvent} /></div>}
                  footer={
                    <OfferFooter
                      offer={offer}
                      canReview={canReview}
                      busy={busyId === offer.id}
                      onApprove={() => void review(offer, "approve")}
                      onReject={() => { setReason(""); setRejecting(offer); }}
                      onReopen={() => void review(offer, "reopen")}
                      onFilterEvent={filterEvent}
                      onFilter={applyNoteFilter}
                      onFinancing={(action) => openFinancing(offer, action)}
                      onChooseFipe={() => setFipeChoosing(offer)}
                    />
                  }
                />
              ))}
            </div>
          )}

        {/* Paginação (padrão do backoffice) */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border border-border bg-muted px-4 py-3">
            <div className="text-xs font-medium text-muted-foreground">
              {offers.length === 0 ? "Nenhum resultado" : `${(page - 1) * PAGE_SIZE + 1} a ${(page - 1) * PAGE_SIZE + offers.length}`}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1 || loading}
                className="h-8 rounded-none border-border text-xs text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground"
              >
                <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || loading}
                className="h-8 rounded-none border-border text-xs text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground"
              >
                Próxima
                <ChevronRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <FinancingDialog
        request={financing}
        onClose={() => setFinancing(null)}
        onDone={(offer, newStatus) => { setFinancing(null); moveOffer(offer, newStatus); void load(); }}
        onFipeChanged={() => void load()}
      />

      <FinancingBatchDialog
        offers={batch?.offers ?? null}
        resume={batch?.resume}
        onClose={() => setBatch(null)}
        onFinished={() => void load()}
      />

      <FipeDialog
        offer={fipeChoosing}
        onClose={(saved) => { setFipeChoosing(null); if (saved) void load(); else setFixAfterFipe(null); }}
        onChosen={() => { setFipeChoosing(null); void load(); }}
      />

      <OfferDetailPanel
        offer={detailOffer}
        canReview={canReview}
        onClose={() => setDetailOffer(null)}
        onApprove={(o) => { void review(o, "approve"); setDetailOffer(null); }}
        onReject={(o) => { setReason(""); setRejecting(o); setDetailOffer(null); }}
        onReviewed={() => void load()}
        onFilterEvent={filterEvent}
        onFilter={applyNoteFilter}
      />

      {/* Retirar: motivo obrigatório */}
      <Dialog open={!!rejecting} onOpenChange={(open) => { if (!open) setRejecting(null); }}>
        <DialogContent className="rounded-none border-border bg-card shadow-lg sm:max-w-md sm:rounded-none">
          <DialogHeader>
            <DialogTitle className="text-base text-foreground">Retirar o lote {rejecting?.offer_id}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 pt-2">
            <Label htmlFor="reject-reason" className="text-xs text-foreground">Motivo *</Label>
            <Textarea
              id="reject-reason"
              value={reason}
              maxLength={500}
              rows={3}
              onChange={(e) => setReason(e.target.value)}
              className="rounded-none border-border text-sm focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <p className="text-right text-[11px] text-muted-foreground">{reason.length}/500</p>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-none text-xs" onClick={() => setRejecting(null)}>Cancelar</Button>
            <Button className="cta-gradient rounded-none border-0 text-xs text-white" onClick={confirmReject} disabled={busyId === rejecting?.id}>
              {busyId === rejecting?.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Retirar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// =========================================================================
// RODAPÉ DO CARD: dados da pré-seleção, alertas e avaliação
// =========================================================================

/** Rodapé do card (exibição em colunas): busca, visitas, avisos e botões conforme a situação do lote e o perfil. */
function OfferFooter({ offer, canReview, busy, onApprove, onReject, onReopen, onFilterEvent, onFilter, onFinancing, onChooseFipe }: {
  offer: ScreeningOffer;
  onFilter: (f: NoteFilter) => void;
  onFilterEvent: (eventId: number, name: string | null) => void;
  canReview: boolean;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onReopen: () => void;
  onFinancing?: (action: FinancingAction) => void;
  onChooseFipe?: () => void;
}) {
  const year = [offer.manufacture_year, offer.model_year].filter(Boolean).join("/");
  const buttonClass = "h-9 flex-1 rounded-none text-xs";
  const notes = offerNotes(offer);

  // Rodapé de altura fixa (2 linhas de dados, faixa de avisos com 2 linhas, botões): todos os cards da
  // linha ficam com o preço e os botões na mesma altura
  return (
    <div className="space-y-3">
      <div className="space-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
        {/* Ano, agente e FIPE ficam abaixo do título (afterTitle) */}
        <div className="truncate">
          {offer.search_name}{offer.subcategory_name ? ` · ${offer.subcategory_name}` : ""}
        </div>
        {/* Ano na linha de baixo (não corta com subcategoria longa) */}
        <div className="truncate">
          {[["preselected", "approved", "enabled", "enabled_error"].includes(offer.status) ? "" : mileageLabel(offer.mileage_km), offer.visits !== null ? `${offer.visits.toLocaleString("pt-BR")} visitas` : ""].filter(Boolean).join(" · ") || "\u00a0"}
        </div>
      </div>

      <NoteList notes={notes} max={2} onFilter={onFilter} />

      {/* Lote vencido: só consulta (sem avaliação) */}
      {canReview && !offer.is_expired && (["preselected", "approved", "rejected", "excluded"].includes(offer.status) || ((offer.status === "enabled" || offer.status === "enabled_error") && !offer.closed_at && !!onFinancing)) ? (
        <div className="flex gap-2">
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
      ) : (
        <div className="h-9" aria-hidden="true" />
      )}
    </div>
  );
}
