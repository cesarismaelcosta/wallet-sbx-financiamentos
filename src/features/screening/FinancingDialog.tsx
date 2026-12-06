/**
 * @fileoverview Screening — janela de financiamento na Superbid (Habilitar, Voltar para aprovado, Retirar)
 * @path src/features/screening/FinancingDialog.tsx
 *
 * Ações (Edge Function screening-financing, gravação no produto do Webdesk em nome da pessoa):
 * - enable (aba Aprovados): palavra da rota na descrição e "Aceita financiamento" = Sim → Habilitado;
 * - back_to_approved (aba Habilitados): tira a palavra e "Aceita financiamento" = Não → Aprovado;
 * - reject (aba Habilitados): idem, com motivo obrigatório → Retirado.
 * - Habilitado com erro (item F): Corrigir = enable (completa palavra, Sim e Código Fipe → Habilitado);
 *   Retirar = reject (→ Retirado, motivo obrigatório). Sem FIPE encontrada, a tela abre a FIPE antes.
 * FIPE (gravada no Screening; o código vai para o Webdesk ao habilitar): mostra a gravada e o % do valor do lote; sem
 * consulta, "Consultar FIPE"; com mais de uma versão, a pessoa escolhe (Edge Function fipe-lookup).
 * Login do Webdesk (`WebdeskSession.tsx`): na página toda; antes guarda lote, ação e motivo
 * (FINANCING_PENDING_KEY) e, na volta, a tela reabre esta janela por cima da lista, que faz a troca
 * ("Entrando no Webdesk…") e, se a ação já tinha sido pedida, continua sozinha.
 * Erro da Superbid/Webdesk: dentro da janela, em vermelho, até a próxima ação.
 * Os lotes do Screening são de produção; staging serve para teste (aviso na janela).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  chooseOfferFipe, fipePercent, formatMoney, lookupOffersFipe, ScreeningError, setOfferFinancing,
  type FinancingAction, type ScreeningFipe, type ScreeningOffer, type ScreeningStatus,
} from "@/features/screening/screening-api";
import { forceRefreshSuperbidToken } from "@/features/screening/superbid-login";
import { clearFinancingPending, DialogError, saveFinancingPending, useWebdeskSession, WebdeskBlock } from "@/features/screening/WebdeskSession";

/** Janela pedida: lote e ação; reason/resume vêm da volta do login. */
export type FinancingRequest = { offer: ScreeningOffer; action: FinancingAction; reason?: string; resume?: boolean };

const TEXTS: Record<FinancingAction, { title: string; description: string; button: string; done: string }> = {
  enable: {
    title: "Habilitar financiamento",
    description: 'Grava no produto do Webdesk a palavra de financiamento na descrição, o Código Fipe e "Aceita financiamento" = Sim. O lote passa a Habilitado.',
    button: "Habilitar financiamento",
    done: "Financiamento habilitado na Superbid.",
  },
  back_to_approved: {
    title: "Voltar para aprovado",
    description: 'Tira a palavra de financiamento da descrição e grava "Aceita financiamento" = Não no produto da Superbid. O lote volta para Aprovados.',
    button: "Voltar para aprovado",
    done: "Financiamento desligado; lote de volta em Aprovados.",
  },
  reject: {
    title: "Retirar",
    description: 'Tira a palavra de financiamento da descrição e grava "Aceita financiamento" = Não no produto da Superbid. O lote vai para Retirados.',
    button: "Retirar",
    done: "Financiamento desligado; lote retirado.",
  },
};

/** Corrigir (Habilitado com erro): mesma gravação do Habilitar, outros textos. */
const FIX_TEXTS = {
  title: "Corrigir financiamento",
  description: 'Completa no produto do Webdesk o que falta: a palavra de financiamento na descrição, "Aceita financiamento" = Sim e o Código Fipe (FIPE encontrada no Screening). O lote passa a Habilitado.',
  button: "Corrigir financiamento",
  done: "Financiamento corrigido na Superbid.",
};

const FIPE_REASONS: Record<string, string> = {
  brand_not_identified: "marca não identificada no título",
  brand_not_in_fipe: "marca sem tabela FIPE",
  model_not_in_fipe: "modelo não encontrado",
  year_not_in_fipe: "ano não encontrado para o modelo",
  year_missing: "lote sem ano do modelo",
  source_unavailable: "FIPE indisponível agora",
};

export function FinancingDialog({ request, onClose, onDone, onFipeChanged }: {
  request: FinancingRequest | null;
  onClose: () => void;
  /** Ação concluída (o lote mudou de situação). */
  onDone: (offer: ScreeningOffer, status: ScreeningStatus) => void;
  /** FIPE consultada/escolhida aqui (a lista recarrega). */
  onFipeChanged: () => void;
}) {
  const offer = request?.offer ?? null;
  const action = request?.action ?? "enable";
  const texts = action === "enable" && offer?.status === "enabled_error" ? FIX_TEXTS : TEXTS[action];
  const [fipe, setFipe] = useState<ScreeningFipe | null>(null);
  const [fipeBusy, setFipeBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  // Volta do login: depois da troca, continua a ação se ela já tinha sido pedida
  const ws = useWebdeskSession(!!offer, () => { if (request?.resume) void confirm(); });

  const title = String(offer?.offer_data?.offer?.offer_description ?? "");

  useEffect(() => {
    setFipe(offer?.fipe ?? null);
    setReason(request?.reason ?? "");
  }, [request]);

  /** Guarda o que reabrir na volta do login (resume = continuar a ação sozinha). */
  const savePending = (resume: boolean) => {
    if (offer) saveFinancingPending({ kind: "single", offer, action, reason, resume });
  };

  const consultFipe = async () => {
    if (!offer) return;
    setFipeBusy(true);
    ws.setError(null);
    try {
      const [r] = await lookupOffersFipe([offer.id]);
      // Erros dentro da janela (o aviso flutuante fica atrás dela)
      if (!r) ws.setError("Lote fora da consulta da FIPE (só Pré-selecionados, Aprovados e Habilitados com erro abertos).");
      else if (r.reason === "source_unavailable") ws.setError("FIPE indisponível agora. Tente mais tarde.");
      else {
        const found = r.status === "found" ? r.candidates[0] : null;
        setFipe({
          code: found?.fipe_code ?? null, model: found?.model ?? null, value: found?.price ? parsePrice(found.price) : null,
          reference: found?.reference_month ?? null, status: r.status, candidates: r.status === "options" ? r.candidates : [],
          checked_at: new Date().toISOString(), min_percent: fipe?.min_percent ?? null,
        });
        onFipeChanged();
      }
    } catch (err) {
      ws.setError(err instanceof ScreeningError ? err.message : "Não foi possível consultar a FIPE.");
    } finally {
      setFipeBusy(false);
    }
  };

  const choose = async (code: string) => {
    if (!offer || !fipe) return;
    setFipeBusy(true);
    ws.setError(null);
    try {
      await chooseOfferFipe(offer.id, code);
      const c = fipe.candidates.find((x) => x.fipe_code === code);
      setFipe({ ...fipe, code, model: c?.model ?? null, value: c?.price ? parsePrice(c.price) : null, reference: c?.reference_month ?? null, status: "found", candidates: [] });
      onFipeChanged();
    } catch (err) {
      ws.setError(err instanceof ScreeningError ? err.message : "Não foi possível gravar a FIPE.");
    } finally {
      setFipeBusy(false);
    }
  };

  const confirm = async () => {
    if (!offer) return;
    ws.setError(null);
    if (action === "reject" && !reason.trim()) {
      ws.setError("Informe o motivo.");
      return;
    }
    setSaving(true);
    try {
      // Sem sessão ou vencida: login na página toda; na volta a janela reabre e continua sozinha
      const token = await ws.getToken(() => savePending(true));
      if (!token) return;
      clearFinancingPending();
      const send = (t: string) => setOfferFinancing(offer.id, action, t, action === "reject" ? reason.trim() : undefined);
      let r;
      try {
        r = await send(token);
      } catch (err) {
        if (!(err instanceof ScreeningError && err.code === "superbid_session_expired")) throw err;
        // Webdesk 401: renova o token e tenta uma vez; sem renovar, entra de novo (continua na volta)
        const fresh = await forceRefreshSuperbidToken();
        if (!fresh) {
          ws.setSession(null);
          ws.login(() => savePending(true));
          return;
        }
        try {
          r = await send(fresh);
        } catch (again) {
          // 401 de novo com token novo: não é sessão vencida; mostra a resposta como veio
          if (again instanceof ScreeningError && again.code === "superbid_session_expired") {
            ws.setError(again.raw ?? "Superbid respondeu HTTP 401 (sem texto na resposta)");
            return;
          }
          throw again;
        }
      }
      toast.success(texts.done);
      onDone(offer, r.status);
    } catch (err) {
      const e = err as ScreeningError;
      if (e instanceof ScreeningError && e.code === "superbid_login_required") {
        ws.login(() => savePending(true));
        return;
      }
      ws.setError(e instanceof ScreeningError ? e.message : "Não foi possível concluir. Tente novamente.");
    } finally {
      setSaving(false);
    }
  };

  const labelClass = "text-[10px] font-semibold uppercase tracking-wider text-muted-foreground";
  const percent = offer && fipe?.value ? fipePercent({ ...offer, fipe }) : null;
  const below = percent !== null && fipe?.min_percent ? percent < fipe.min_percent : false;

  return (
    <Dialog open={!!offer} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="rounded-none border-border bg-card shadow-lg sm:max-w-lg sm:rounded-none">
        <DialogHeader>
          <DialogTitle className="text-base text-foreground">{texts.title}</DialogTitle>
          <DialogDescription className="text-xs">{texts.description}</DialogDescription>
        </DialogHeader>

        {offer && (
          <div className="space-y-4 text-xs">
            <div className="border border-border bg-muted/40 p-3">
              <div className="font-medium uppercase text-foreground">{title || "Lote sem título"}</div>
              <div className="mt-1 text-muted-foreground">Oferta {offer.offer_id} · {offer.search_name} · {offer.model_year ?? "ano não informado"} · {formatMoney(offer.offer_value)}</div>
            </div>

            {/* FIPE (só no nosso banco) */}
            {action === "enable" && (
              <div className="space-y-2">
                <div className={labelClass}>FIPE</div>
                {fipe?.status === "found" ? (
                  <div className={below ? "text-destructive" : "text-foreground"}>
                    <span className="font-mono">{fipe.code}</span> · {fipe.model} · {formatMoney(fipe.value)}
                    {percent !== null && <> · lote a {percent}% da FIPE</>}
                    {below && <> (abaixo do mínimo de {fipe.min_percent}%)</>}
                  </div>
                ) : fipe?.status === "options" ? (
                  <div className="space-y-1">
                    <div className="text-muted-foreground">Mais de uma versão na FIPE: escolha a do lote.</div>
                    {fipe.candidates.map((c) => (
                      <button
                        key={c.fipe_code + c.model}
                        type="button"
                        disabled={fipeBusy}
                        onClick={() => void choose(c.fipe_code)}
                        className="flex w-full items-center justify-between gap-2 border border-border px-3 py-2 text-left transition-colors hover:bg-muted"
                      >
                        <span className="text-foreground">{c.model} {c.model_year ? `· ${c.model_year}` : ""}</span>
                        <span className="shrink-0 font-mono text-foreground">{c.fipe_code}{c.price ? ` · ${c.price}` : ""}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="text-muted-foreground">{fipe?.status === "not_found" ? "Não encontrado na FIPE." : "FIPE ainda não consultada."}</span>
                    <Button variant="outline" className="h-8 rounded-none text-xs" disabled={fipeBusy} onClick={() => void consultFipe()}>
                      {fipeBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />} Consultar FIPE
                    </Button>
                  </div>
                )}
              </div>
            )}

            {action === "reject" && (
              <div className="space-y-2">
                <div className={labelClass}>Motivo *</div>
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className="rounded-none text-xs" />
              </div>
            )}

            <WebdeskBlock ws={ws} onLogin={() => ws.login(() => savePending(false))} />

            <DialogError message={ws.error} />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="rounded-none text-xs" onClick={onClose}>Cancelar</Button>
          <Button
            className="cta-gradient rounded-none border-0 text-xs text-white"
            disabled={saving || ws.loggingIn || !ws.loggedHere || (action === "reject" && !reason.trim())}
            title={ws.loggedHere ? undefined : "Entre no Webdesk primeiro"}
            onClick={() => void confirm()}
          >
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {texts.button}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "R$ 478.440,00" → 478440 */
function parsePrice(price: string): number | null {
  const n = Number(price.replace(/[^0-9,]/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}
