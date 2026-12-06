/**
 * @fileoverview Screening — janela da FIPE do lote (escolher versão, consultar de novo, código manual)
 * @path src/features/screening/FipeDialog.tsx
 *
 * Aberta pelos links "FIPE: escolher versão (N)" e "FIPE não encontrada" da linha/card (manager e
 * admin), Edge Function fipe-lookup:
 * - versões: lista as gravadas na consulta (modelo, ano, código, valor, % do lote) → "choose";
 * - Consultar de novo: nova busca pelo título e ano do lote → "lookup";
 * - Código Fipe manual: "Buscar código" só consulta ("code" sem save) e põe a versão no topo da
 *   lista, marcada "pelo código"; clicar nela grava ("code" com save: a Edge Function consulta o
 *   código de novo e grava o valor da FIPE). Código inválido: erro dentro da janela.
 * Habilitados (06/12): abre também com a FIPE gravada ou pendente; mostra a gravada no topo e o campo do
 *   código já vem com o Código Fipe da Superbid (ou o gravado), para consultar e conferir o valor.
 * Embaixo, a descrição do lote (get_screening_offer_detail, como o painel de detalhe), com tração,
 * norma de emissão (E5/E6/Euro), eixos e cabine em negrito, para ajudar a escolher a versão.
 * Pré-selecionado abaixo do % mínimo da FIPE vai para Fora dos filtros (aviso no toast).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState, type ReactNode } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  chooseOfferFipe, fetchScreeningOfferDetail, formatMoney, lookupOfferFipeByCode, lookupOffersFipe, ScreeningError,
  type FipeCandidate, type ScreeningOffer,
} from "@/features/screening/screening-api";
import { DialogError } from "@/features/screening/WebdeskSession";
import { descriptionText } from "@/features/screening/OfferDetailPanel";

/** Palavras que ajudam a escolher a versão FIPE (negrito na descrição). */
const HINT_RE = /(\b[2-8]\s*[x×]\s*[2-8]\b|\bE[56]\b|\bEuro\s*[56V]+\b|\b(?:\d|dois|tr[eê]s|quatro)\s*eixos?\b|\beixos?\b|\bcabine\s+\w+|\btractor\b|\btra[cç][aã]o\b)/gi;

function highlight(text: string): ReactNode[] {
  return text.split(HINT_RE).map((part, i) => (i % 2 === 1 ? <b key={i} className="font-semibold text-foreground">{part}</b> : part));
}

const FIPE_RE = /^\d{6}-\d$/;
const BELOW = "Lote abaixo do mínimo da FIPE: foi para Fora dos filtros.";


export function FipeDialog({ offer, onClose, onChosen }: {
  offer: ScreeningOffer | null;
  /** Fechar; saved = a consulta gravou a FIPE com a janela aberta (a lista recarrega). */
  onClose: (saved: boolean) => void;
  /** FIPE gravada (a lista recarrega). */
  onChosen: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<FipeCandidate[]>([]);
  const [code, setCode] = useState("");
  // Versão achada pelo código (ainda não gravada): topo da lista, "pelo código"
  const [byCodeFound, setByCodeFound] = useState<FipeCandidate | null>(null);
  // Erro dentro da janela (o aviso flutuante fica atrás dela); some na próxima ação
  const [error, setError] = useState<string | null>(null);
  const keepError = (err: unknown, fallback: string) => setError(err instanceof ScreeningError ? err.message : fallback);
  const [description, setDescription] = useState<string | null>(null);
  // "Consultar de novo" que achou uma versão: já gravada; a janela fica aberta mostrando o resultado
  const [consulted, setConsulted] = useState<FipeCandidate | null>(null);

  useEffect(() => {
    setCandidates(offer?.fipe?.status === "options" ? offer.fipe.candidates : []);
    // Código já conhecido: o da Superbid (vehicle_details.fipe_code, "0055301" ou "005530-1") ou o gravado
    const sb = String((offer?.offer_data?.offer as { vehicle_details?: { fipe_code?: string } } | undefined)?.vehicle_details?.fipe_code ?? "").replace(/\D/g, "");
    setCode(sb.length === 7 ? `${sb.slice(0, 6)}-${sb.slice(6)}` : offer?.fipe?.status === "found" ? String(offer.fipe.code ?? "") : "");
    setByCodeFound(null);
    setConsulted(null);
    setError(null);
    setDescription(null);
    if (!offer) return;
    let alive = true;
    fetchScreeningOfferDetail(offer.id)
      .then((d) => { if (alive) setDescription(descriptionText(d.description) || "Sem descrição."); })
      .catch(() => { if (alive) setDescription("Não foi possível carregar a descrição."); });
    return () => { alive = false; };
  }, [offer]);

  const done = (message: string, below: boolean) => {
    toast.success(below ? `${message} ${BELOW}` : message);
    onChosen();
  };

  const choose = async (fipeCode: string) => {
    if (!offer) return;
    setBusy(fipeCode);
    setError(null);
    try {
      const r = await chooseOfferFipe(offer.id, fipeCode);
      done(`FIPE ${fipeCode} gravada.`, r.below_fipe);
    } catch (err) {
      keepError(err, "Não foi possível gravar a FIPE.");
    } finally {
      setBusy(null);
    }
  };

  const consultAgain = async () => {
    if (!offer) return;
    setBusy("lookup");
    setError(null);
    try {
      const [r] = await lookupOffersFipe([offer.id]);
      if (!r) setError("Lote fora da consulta da FIPE (só Pré-selecionados, Aprovados e Habilitados com erro abertos).");
      else if (r.reason === "source_unavailable") setError("FIPE indisponível agora. Tente mais tarde.");
      // Achou uma versão: fica gravada e a janela continua aberta, com o resultado no topo para conferir
      else if (r.status === "found") {
        setConsulted(r.candidates[0]);
        setCandidates([]);
        if (r.below_fipe) setError(BELOW);
      }
      else if (r.status === "options") {
        setCandidates(r.candidates);
        setError(null);
      } else setError("Não encontrada de novo. Informe o Código Fipe, se tiver.");
    } catch (err) {
      keepError(err, "Não foi possível consultar a FIPE.");
    } finally {
      setBusy(null);
    }
  };

  // Buscar código: só consulta e mostra a versão no topo da lista (não grava)
  const byCode = async () => {
    if (!offer || !FIPE_RE.test(code.trim())) return;
    setBusy("code");
    setError(null);
    setByCodeFound(null);
    try {
      const r = await lookupOfferFipeByCode(offer.id, code.trim());
      setByCodeFound(r.candidate);
    } catch (err) {
      keepError(err, "Não foi possível consultar o código.");
    } finally {
      setBusy(null);
    }
  };

  // Clique na versão "pelo código": a Edge Function consulta o código de novo e grava
  const saveByCode = async (fipeCode: string) => {
    if (!offer) return;
    setBusy(`code:${fipeCode}`);
    setError(null);
    try {
      const r = await lookupOfferFipeByCode(offer.id, fipeCode, true);
      done(`FIPE ${r.candidate.fipe_code} · ${r.candidate.model} · ${r.candidate.price ?? ""} gravada.`, r.below_fipe);
    } catch (err) {
      keepError(err, "Não foi possível gravar a FIPE.");
    } finally {
      setBusy(null);
    }
  };

  // Lista: a versão pelo código primeiro, depois as gravadas na consulta
  const rows: Array<FipeCandidate & { byCode?: boolean }> = [
    ...(byCodeFound ? [{ ...byCodeFound, byCode: true }] : []),
    ...candidates,
  ];

  return (
    <Dialog open={!!offer} onOpenChange={(open) => { if (!open) onClose(!!consulted); }}>
      <DialogContent className="rounded-none border-border bg-card shadow-lg sm:max-w-2xl sm:rounded-none">
        <DialogHeader>
          <DialogTitle className="text-base text-foreground">
            {rows.length ? "Escolher a versão FIPE" : offer?.fipe?.status === "found" ? "FIPE do lote" : offer?.fipe?.status ? "FIPE não encontrada" : "FIPE pendente"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {String(offer?.offer_data?.offer?.offer_description ?? "")} · {offer?.model_year ?? "ano não informado"} · lote {formatMoney(offer?.offer_value)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {/* FIPE gravada (para conferir o valor) */}
          {consulted && (
            <div className="border border-border bg-muted/40 px-3 py-2 text-foreground">
              Consultada e gravada agora: <span className="font-mono">{consulted.fipe_code}</span> · {consulted.model} · {consulted.price ?? "—"}
              {(() => {
                const price = consulted.price ? Number(consulted.price.replace(/[^0-9,]/g, "").replace(",", ".")) : NaN;
                return offer?.offer_value && price > 0 ? ` · lote a ${Math.round((offer.offer_value / price) * 100)}%` : "";
              })()}
              {consulted.reference_month ? ` · tabela ${consulted.reference_month}` : ""}
            </div>
          )}
          {!consulted && offer?.fipe?.status === "found" && (
            <div className="border border-border bg-muted/40 px-3 py-2 text-foreground">
              Gravada: <span className="font-mono">{offer.fipe.code}</span> · {offer.fipe.model ?? "—"} · {formatMoney(offer.fipe.value)}
              {offer.offer_value && offer.fipe.value ? ` · lote a ${Math.round((offer.offer_value / offer.fipe.value) * 100)}%` : ""}
              {offer.fipe.reference ? ` · tabela ${offer.fipe.reference}` : ""}
            </div>
          )}
          {rows.length > 0 && (
            <div className="space-y-1">
              {rows.map((c) => {
                const price = c.price ? Number(c.price.replace(/[^0-9,]/g, "").replace(",", ".")) : NaN;
                const pct = offer?.offer_value && price > 0 ? Math.round((offer.offer_value / price) * 100) : null;
                return (
                  <button
                    key={(c.byCode ? "code:" : "") + c.fipe_code + c.model}
                    type="button"
                    disabled={!!busy}
                    onClick={() => void (c.byCode ? saveByCode(c.fipe_code) : choose(c.fipe_code))}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 border border-border px-3 py-2 text-left transition-colors hover:bg-muted disabled:cursor-wait"
                  >
                    <span className="min-w-0 truncate whitespace-nowrap text-foreground" title={c.model}>
                      {c.byCode && <span className="mr-2 border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">pelo código</span>}
                      {c.model}{c.model_year ? ` · ${c.model_year}` : ""}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-foreground">
                      {busy === (c.byCode ? `code:${c.fipe_code}` : c.fipe_code) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {c.fipe_code} · {c.price ?? "—"}{pct !== null ? ` · ${pct}%` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Consulta manual: de novo pelo título, ou pelo Código Fipe */}
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Button variant="outline" className="h-9 rounded-none text-xs" disabled={!!busy} onClick={() => void consultAgain()}>
              <RefreshCw className={`mr-2 h-4 w-4 ${busy === "lookup" ? "animate-spin" : ""}`} /> {offer?.fipe?.status ? "Consultar de novo" : "Consultar"}
            </Button>
            <span className="text-muted-foreground">ou Código Fipe</span>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void byCode(); }}
              placeholder="000000-0"
              maxLength={8}
              className="h-9 w-32 rounded-none font-mono text-xs"
            />
            <Button variant="outline" className="h-9 rounded-none text-xs" disabled={!!busy || !FIPE_RE.test(code.trim())} onClick={() => void byCode()}>
              {busy === "code" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Buscar código
            </Button>
          </div>

          {/* Descrição do lote: ajuda a escolher a versão (tração, E5/E6, eixos, cabine em negrito) */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Descrição do lote</div>
            <div className="max-h-56 overflow-y-auto whitespace-pre-line border border-border bg-muted/40 p-3 leading-relaxed text-muted-foreground">
              {description === null ? <span className="flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando…</span> : highlight(description)}
            </div>
          </div>
        </div>

        <DialogError message={error} />

        <DialogFooter>
          <Button variant="outline" className="rounded-none text-xs" onClick={() => onClose(!!consulted)}>{consulted ? "Fechar" : "Cancelar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
