/**
 * @fileoverview Screening — habilitar financiamento em lote (aba Aprovados), em painel lateral
 * @path src/features/screening/FinancingBatchDialog.tsx
 *
 * Botão "Habilitar todos (N)" da aba Aprovados: todos os aprovados abertos da busca. Painel lateral
 * no padrão da "Busca na Superbid" (SearchPanel): só o andamento — situação, lote atual, barra,
 * contagem (total, habilitados, com erro, faltam) e, quando houver, os erros (oferta + resposta).
 * Não lista todas as ofertas. Um login no Webdesk para todos (`WebdeskSession.tsx`); roda um por um
 * (Edge Function screening-financing, action enable). Os com erro continuam em Aprovados.
 * Sessão vencida no meio: para e pede para entrar de novo (continua com os que faltam).
 * Sem sessão: botão desabilitado até entrar no Webdesk.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Landmark, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ScreeningError, setOfferFinancing, type ScreeningOffer } from "@/features/screening/screening-api";
import { forceRefreshSuperbidToken, validSuperbidToken } from "@/features/screening/superbid-login";
import { clearFinancingPending, DialogError, saveFinancingPending, useWebdeskSession, WebdeskBlock } from "@/features/screening/WebdeskSession";

type Failure = { offerId: number; message: string };

const cardClass = "space-y-3 rounded-none border border-border bg-card p-4 shadow-xs";
const cardTitleClass = "flex items-center gap-1.5 border-b border-border pb-2 text-[11px] font-semibold uppercase tracking-wider text-foreground";

export function FinancingBatchDialog({ offers, resume, onClose, onFinished }: {
  /** Aprovados abertos da busca (null = fechado). */
  offers: ScreeningOffer[] | null;
  /** Volta do login com a ação já pedida: continua sozinha. */
  resume?: boolean;
  onClose: () => void;
  /** Terminou (algum lote mudou): a lista recarrega. */
  onFinished: () => void;
}) {
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());
  const [failures, setFailures] = useState<Failure[]>([]);
  const [current, setCurrent] = useState<ScreeningOffer | null>(null);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const ws = useWebdeskSession(!!offers, () => { if (resume) void run(); });

  useEffect(() => {
    setDoneIds(new Set());
    setFailures([]);
    setCurrent(null);
    setFinished(false);
  }, [offers]);

  const total = offers?.length ?? 0;
  const ok = doneIds.size;
  const pending = (offers ?? []).filter((o) => !doneIds.has(o.id));
  const processed = ok + failures.length;
  const left = Math.max(total - processed, 0);
  const percent = total ? Math.round((processed / total) * 100) : 0;
  const savePending = (again: boolean) => { if (offers) saveFinancingPending({ kind: "batch", ids: pending.map((o) => o.id), resume: again }); };

  const run = async () => {
    if (!pending.length) return;
    ws.setError(null);
    setFailures([]);
    setFinished(false);
    setRunning(true);
    try {
      let token = await ws.getToken(() => savePending(true));
      if (!token) return;
      clearFinancingPending();
      for (const o of pending) {
        setCurrent(o);
        // Renova antes de cada lote (o token da Superbid vale ~5 min)
        token = (await validSuperbidToken()) ?? token;
        try {
          try {
            await setOfferFinancing(o.id, "enable", token);
          } catch (err) {
            if (!(err instanceof ScreeningError && err.code === "superbid_session_expired")) throw err;
            // Webdesk 401: renova e tenta este lote uma vez; sem renovar, para e pede login
            const fresh = await forceRefreshSuperbidToken();
            if (!fresh) {
              ws.setSession(null);
              ws.setError("Sua sessão do Webdesk expirou. Entre de novo e confirme para continuar os que faltam.");
              break;
            }
            token = fresh;
            try {
              await setOfferFinancing(o.id, "enable", token);
            } catch (again) {
              // 401 de novo com token novo: erro deste lote (resposta como veio); segue para o próximo
              if (again instanceof ScreeningError && again.code === "superbid_session_expired") {
                throw new ScreeningError("webdesk_error", again.raw ?? "Superbid respondeu HTTP 401 (sem texto na resposta)");
              }
              throw again;
            }
          }
          setDoneIds((prev) => new Set(prev).add(o.id));
        } catch (err) {
          const e = err as ScreeningError;
          setFailures((prev) => [...prev, { offerId: o.offer_id, message: e instanceof ScreeningError ? e.message : "Não foi possível concluir." }]);
        }
      }
      setFinished(true);
    } finally {
      setCurrent(null);
      setRunning(false);
    }
  };

  const close = () => {
    if (running) return;
    if (finished) onFinished();
    onClose();
  };

  return (
    <Sheet open={!!offers} onOpenChange={(open) => { if (!open) close(); }}>
      <SheetContent side="right" className="flex w-full flex-col rounded-none border-l border-border bg-card p-0 sm:max-w-xl">
        <div className="shrink-0 border-b border-border bg-card p-6">
          <SheetHeader className="space-y-1 text-left">
            <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">Screening</span>
            <SheetTitle className="page-header-title text-left text-[1.875rem] font-medium text-transparent">Habilitar financiamento</SheetTitle>
            <SheetDescription className="text-xs">
              Grava em cada produto do Webdesk a palavra de financiamento na descrição, o Código Fipe e "Aceita financiamento" = Sim.
            </SheetDescription>
          </SheetHeader>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">
          {/* Andamento */}
          <div className={cardClass}>
            <h4 className={cardTitleClass}><Landmark className="h-3.5 w-3.5" /> Andamento</h4>
            <div className="flex items-center gap-2 font-semibold text-foreground">
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : finished ? (failures.length ? <AlertCircle className="h-4 w-4 text-destructive" /> : <CheckCircle2 className="h-4 w-4 text-success" />) : null}
              {running ? "Em andamento" : finished ? (failures.length ? "Concluída com erros" : "Concluída") : `${total} aprovado(s) para habilitar`}
            </div>
            {running && current && <div className="truncate text-foreground">Oferta {current.offer_id} · {String(current.offer_data?.offer?.offer_description ?? "")}</div>}
            {(running || finished) && (
              <div className="h-1 w-full bg-accent">
                <div className="h-1 fill-gradient transition-all duration-500" style={{ width: `${Math.max(percent, 3)}%` }} />
              </div>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Total</dt><dd className="text-right">{total}</dd>
              <dt className="text-muted-foreground">Habilitados</dt><dd className="text-right">{ok}</dd>
              <dt className="text-muted-foreground">Com erro</dt><dd className="text-right">{failures.length}</dd>
              <dt className="text-muted-foreground">Faltam</dt><dd className="text-right">{left}</dd>
            </dl>
          </div>

          {/* Erros: só os lotes que falharam (continuam em Aprovados) */}
          {failures.length > 0 && (
            <div className={cardClass}>
              <h4 className={cardTitleClass}><AlertCircle className="h-3.5 w-3.5" /> Com erro (continuam em Aprovados)</h4>
              <ul className="divide-y divide-border">
                {failures.map((f) => (
                  <li key={f.offerId} className="py-2">
                    <span className="text-foreground">Oferta {f.offerId}</span>
                    <span className="block text-red-700 dark:text-red-300">{f.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={cardClass}>
            <WebdeskBlock ws={ws} onLogin={() => ws.login(() => savePending(false))} />
          </div>
          <DialogError message={ws.error} />
        </div>

        <div className="shrink-0 flex items-center gap-3 border-t border-border bg-card p-4 shadow-xs">
          <Button variant="outline" className="h-10 flex-1 rounded-none text-xs font-bold" onClick={close} disabled={running}>{finished ? "Fechar" : "Cancelar"}</Button>
          <Button
            className="cta-gradient h-10 flex-1 rounded-none border-0 text-xs font-bold text-white"
            disabled={running || ws.loggingIn || !ws.loggedHere || pending.length === 0}
            title={ws.loggedHere ? undefined : "Entre no Webdesk primeiro"}
            onClick={() => void run()}
          >
            {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Habilitar {pending.length} lote(s)
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
