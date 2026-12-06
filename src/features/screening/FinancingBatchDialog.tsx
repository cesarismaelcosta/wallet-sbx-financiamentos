/**
 * @fileoverview Screening — habilitar financiamento em lote (aba Aprovados)
 * @path src/features/screening/FinancingBatchDialog.tsx
 *
 * Botão "Habilitar todos (N)" da aba Aprovados: os lotes aprovados abertos da página. Um login no
 * Webdesk para todos (`WebdeskSession.tsx`); confirma e roda um por um (Edge Function
 * screening-financing, action enable): palavra na descrição, Código Fipe e "Aceita financiamento" = Sim.
 * Cada linha mostra ✓ ou o erro do lote; o contador desce. Os que deram certo vão para Habilitados;
 * os com erro ficam em Aprovados. Sessão vencida no meio: para e pede para entrar de novo (os que
 * faltam continuam na lista). Sem sessão ao confirmar: login na página toda e, na volta, a janela
 * reabre com os mesmos lotes e continua sozinha.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatMoney, ScreeningError, setOfferFinancing, type ScreeningOffer } from "@/features/screening/screening-api";
import { clearSuperbidSession, validSuperbidToken } from "@/features/screening/superbid-login";
import { clearFinancingPending, DialogError, saveFinancingPending, useWebdeskSession, WebdeskBlock } from "@/features/screening/WebdeskSession";

type LineState = { status: "waiting" | "running" | "done" | "error"; message?: string };

export function FinancingBatchDialog({ offers, resume, onClose, onFinished }: {
  /** Lotes aprovados abertos (null = fechada). */
  offers: ScreeningOffer[] | null;
  /** Volta do login com a ação já pedida: continua sozinha. */
  resume?: boolean;
  onClose: () => void;
  /** Terminou (algum lote mudou): a lista recarrega. */
  onFinished: () => void;
}) {
  const [lines, setLines] = useState<Record<string, LineState>>({});
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const ws = useWebdeskSession(!!offers, () => { if (resume) void run(); });

  useEffect(() => {
    setLines({});
    setFinished(false);
  }, [offers]);

  const pendingOffers = (offers ?? []).filter((o) => lines[o.id]?.status !== "done");
  const left = pendingOffers.length;
  const ok = (offers ?? []).filter((o) => lines[o.id]?.status === "done").length;
  const failed = (offers ?? []).filter((o) => lines[o.id]?.status === "error").length;
  const savePending = (again: boolean) => { if (offers) saveFinancingPending({ kind: "batch", offers: pendingOffers, resume: again }); };

  const run = async () => {
    if (!offers?.length) return;
    ws.setError(null);
    setRunning(true);
    try {
      let token = await ws.getToken(() => savePending(true));
      if (!token) return;
      clearFinancingPending();
      for (const o of pendingOffers) {
        setLines((prev) => ({ ...prev, [o.id]: { status: "running" } }));
        // Renova antes de cada lote (o token da Superbid vale ~5 min)
        token = (await validSuperbidToken()) ?? token;
        try {
          await setOfferFinancing(o.id, "enable", token);
          setLines((prev) => ({ ...prev, [o.id]: { status: "done" } }));
        } catch (err) {
          const e = err as ScreeningError;
          setLines((prev) => ({ ...prev, [o.id]: { status: "error", message: e instanceof ScreeningError ? e.message : "Não foi possível concluir." } }));
          if (e instanceof ScreeningError && (e.code === "superbid_session_expired" || e.code === "superbid_login_required")) {
            clearSuperbidSession();
            ws.setSession(null);
            ws.setError("Sua sessão do Webdesk expirou. Entre de novo e confirme para continuar os que faltam.");
            break;
          }
        }
      }
      setFinished(true);
    } finally {
      setRunning(false);
    }
  };

  const close = () => {
    if (running) return;
    if (finished) onFinished();
    onClose();
  };

  return (
    <Dialog open={!!offers} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="rounded-none border-border bg-card shadow-lg sm:max-w-2xl sm:rounded-none">
        <DialogHeader>
          <DialogTitle className="text-base text-foreground">Habilitar financiamento em lote</DialogTitle>
          <DialogDescription className="text-xs">
            Grava em cada produto do Webdesk a palavra de financiamento na descrição, o Código Fipe e "Aceita financiamento" = Sim. Os lotes passam a Habilitados.
          </DialogDescription>
        </DialogHeader>

        {/* min-w-0: o conteúdo da grade do Dialog não pode passar da largura da janela */}
        <div className="min-w-0 space-y-4 text-xs">
          <div className="max-h-72 min-w-0 space-y-1 overflow-y-auto">
            {(offers ?? []).map((o) => {
              const line = lines[o.id];
              return (
                <div key={o.id} className="flex min-w-0 items-center justify-between gap-3 border border-border px-3 py-2">
                  <span className="min-w-0 flex-1" title={String(o.offer_data?.offer?.offer_description ?? "")}>
                    <span className="block truncate uppercase text-foreground">{String(o.offer_data?.offer?.offer_description ?? "")}</span>
                    <span className={`block truncate ${line?.status === "error" ? "text-red-700 dark:text-red-300" : "text-muted-foreground"}`}>
                      {line?.status === "error" ? line.message : `Oferta ${o.offer_id} · FIPE ${o.fipe?.code ?? "—"} · ${formatMoney(o.offer_value)}`}
                    </span>
                  </span>
                  <span className="shrink-0">
                    {line?.status === "running" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                    {line?.status === "done" && <Check className="h-4 w-4 text-green-600" />}
                    {line?.status === "error" && <X className="h-4 w-4 text-red-600" />}
                  </span>
                </div>
              );
            })}
          </div>

          {finished && <div className="text-foreground">{ok} habilitado(s){failed ? ` · ${failed} com erro (continuam em Aprovados)` : ""}.</div>}

          <WebdeskBlock ws={ws} onLogin={() => ws.login(() => savePending(false))} />
          <DialogError message={ws.error} />
        </div>

        <DialogFooter>
          <Button variant="outline" className="rounded-none text-xs" onClick={close} disabled={running}>{finished ? "Fechar" : "Cancelar"}</Button>
          <Button className="cta-gradient rounded-none border-0 text-xs text-white" disabled={running || ws.loggingIn || !ws.loggedHere || left === 0} title={ws.loggedHere ? undefined : "Entre no Webdesk primeiro"} onClick={() => void run()}>
            {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Habilitar {left} lote(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
