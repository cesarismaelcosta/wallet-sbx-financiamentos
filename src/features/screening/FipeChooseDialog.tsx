/**
 * @fileoverview Screening — escolha da versão FIPE do lote (quando a FIPE tem mais de uma)
 * @path src/features/screening/FipeChooseDialog.tsx
 *
 * Aberta pelo link "FIPE: escolher versão (N)" da linha/card (manager e admin). Lista as versões
 * gravadas na consulta (modelo, ano, código e valor) e grava a escolhida pela Edge Function
 * fipe-lookup (action "choose"). Pré-selecionado abaixo do % mínimo da FIPE vai para Fora dos filtros.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { chooseOfferFipe, formatMoney, ScreeningError, type ScreeningOffer } from "@/features/screening/screening-api";

export function FipeChooseDialog({ offer, onClose, onChosen }: {
  offer: ScreeningOffer | null;
  onClose: () => void;
  /** Versão gravada (a lista recarrega). */
  onChosen: () => void;
}) {
  const [saving, setSaving] = useState<string | null>(null);
  const candidates = offer?.fipe?.candidates ?? [];

  const choose = async (code: string) => {
    if (!offer) return;
    setSaving(code);
    try {
      const r = await chooseOfferFipe(offer.id, code);
      toast.success(r.below_fipe ? `FIPE ${code} gravada. Lote abaixo do mínimo: foi para Fora dos filtros.` : `FIPE ${code} gravada.`);
      onChosen();
    } catch (err) {
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível gravar a FIPE.", { duration: Infinity, closeButton: true });
    } finally {
      setSaving(null);
    }
  };

  return (
    <Dialog open={!!offer} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="rounded-none border-border bg-card shadow-lg sm:max-w-2xl sm:rounded-none">
        <DialogHeader>
          <DialogTitle className="text-base text-foreground">Escolher a versão FIPE</DialogTitle>
          <DialogDescription className="text-xs">
            {String(offer?.offer_data?.offer?.offer_description ?? "")} · {offer?.model_year ?? "ano não informado"} · lote {formatMoney(offer?.offer_value)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1 text-xs">
          {candidates.map((c) => {
            const price = c.price ? Number(c.price.replace(/[^0-9,]/g, "").replace(",", ".")) : NaN;
            const pct = offer?.offer_value && price > 0 ? Math.round((offer.offer_value / price) * 100) : null;
            return (
              <button
                key={c.fipe_code + c.model}
                type="button"
                disabled={!!saving}
                onClick={() => void choose(c.fipe_code)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 border border-border px-3 py-2 text-left transition-colors hover:bg-muted disabled:cursor-wait"
              >
                <span className="min-w-0 truncate whitespace-nowrap text-foreground" title={c.model}>{c.model}{c.model_year ? ` · ${c.model_year}` : ""}</span>
                <span className="flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-foreground">
                  {saving === c.fipe_code && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {c.fipe_code} · {c.price ?? "—"}{pct !== null ? ` · ${pct}%` : ""}
                </span>
              </button>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" className="rounded-none text-xs" onClick={onClose}>Cancelar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
