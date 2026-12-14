/**
 * @fileoverview Screening — botão e painel "Busca na Superbid"
 * @path src/features/screening/SearchPanel.tsx
 *
 * Item "Atualizar ofertas" no menu lateral do Screening (grupo Avaliação), que abre o painel lateral no padrão do detalhe de Simulações do backoffice (cabeçalho com etiqueta e
 * título, blocos em cartão, ações no rodapé fixo) com:
 * - a última busca (quando, diária ou completa, quem disparou, duração, lotes lidos, novos,
 *   pré-selecionados, fora dos filtros, encerrados, ou o motivo da falha) e as anteriores;
 * - o andamento enquanto a busca roda ("Carros · página 3 de 17" e barra);
 * - o aviso "Novos dados desde que você abriu esta tela" quando uma busca terminou depois do último
 *   carregamento da tela, com "Recarregar lista" (a lista não muda sozinha enquanto se avalia). O
 *   item do menu ganha um ponto de aviso nesse caso. A tela avisa que carregou e ouve o pedido de
 *   recarregar por eventos da janela (`list-sync.ts`);
 * - as ações "Busca incremental" (diária: lotes novos, habilitados e encerrados; admin e manager)
 *   e "Busca completa" (relê todos os lotes; só admin), pela Edge Function `screening-run`.
 * Consulta as execuções (`get_screening_runs`) a cada 5 s enquanto uma roda e a cada 30 s fora disso.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Bell, CheckCircle2, Clock, History, ListRestart, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useScreeningAuth } from "@/integrations/auth/ScreeningAuthContext";
import { SkeletonLines } from "@/features/screening/ScreeningOfferRow";
import { LIST_LOADED_EVENT, LIST_RELOAD_EVENT } from "@/features/screening/list-sync";
import {
  elapsedLabel,
  fetchScreeningRuns,
  formatDateTime,
  runProgressFraction,
  runProgressLabel,
  ScreeningError,
  startManualScreeningRun,
  type ScreeningRun,
} from "@/features/screening/screening-api";

/** Sem avançar por este tempo, a execução é tida como parada (mesma regra de start_screening_run). */
const STALL_MS = 5 * 60 * 1000;
const RUN_MODE: Record<ScreeningRun["mode"], string> = { incremental: "Diária", full: "Completa" };

/** Execução rodando e avançando (não parada). */
const isRunning = (run: ScreeningRun | null | undefined) =>
  run?.status === "running" && Date.now() - new Date(run.updated_at).getTime() <= STALL_MS;

/**
 * Item "Atualizar ofertas" do menu e o painel lateral. Quando a tela (re)carrega a lista, o painel
 * guarda a última busca concluída (horário do servidor); uma busca concluída depois dela = aviso (sem
 * usar o relógio do computador).
 * @param className Classes do item (mesmo visual dos itens do menu).
 * @param onOpen Ao abrir o painel (ex.: fechar o menu no celular).
 */
export function ScreeningSearchNavItem({ className, onOpen }: { className: string; onOpen?: () => void }) {
  const { screeningUser } = useScreeningAuth();
  const canRun = screeningUser?.role === "admin" || screeningUser?.role === "manager";
  const canRunFull = screeningUser?.role === "admin";
  const [open, setOpen] = useState(false);
  // Muda quando a tela aberta (re)carrega a lista
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  useEffect(() => {
    const onLoaded = () => setLoadedAt(Date.now());
    window.addEventListener(LIST_LOADED_EVENT, onLoaded);
    return () => window.removeEventListener(LIST_LOADED_EVENT, onLoaded);
  }, []);
  const [runs, setRuns] = useState<ScreeningRun[]>([]);
  const [loading, setLoading] = useState(true);
  // Botão clicado (gira só o ícone dele enquanto a busca começa)
  const [starting, setStarting] = useState<"incremental" | "full" | null>(null);

  const load = useCallback(async () => {
    try {
      setRuns(await fetchScreeningRuns(5));
    } catch (err) {
      console.error("[screening] Falha ao ler as buscas:", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const last = runs[0] ?? null;
  const running = isRunning(last);
  // Modo que gira: o clicado (ao iniciar) ou o da busca em andamento
  const spinning: "incremental" | "full" | null = starting ?? (running ? last?.mode ?? null : null);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => void load(), running ? 5000 : 30000);
    return () => clearInterval(timer);
  }, [running, load]);

  // Busca terminou: relê na hora (Última busca e Buscas anteriores), sem esperar a próxima leitura
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) void load();
    wasRunning.current = running;
  }, [running, load]);

  // Painel aberto: relê as buscas na hora
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // Busca concluída depois do último carregamento da tela
  // Última busca concluída quando a lista foi (re)carregada; undefined = ainda não lida
  const [seenFinishedAt, setSeenFinishedAt] = useState<string | null | undefined>(undefined);
  const latestFinished = (list: ScreeningRun[]) =>
    list.filter((r) => r.status === "success" && r.finished_at).map((r) => r.finished_at as string).sort().pop() ?? null;
  useEffect(() => {
    // Lista (re)carregada: relê as buscas e guarda a última concluída como já vista
    let alive = true;
    fetchScreeningRuns(5)
      .then((list) => { if (alive) { setRuns(list); setSeenFinishedAt(latestFinished(list)); } })
      .catch(() => { /* sem aviso nesta leitura */ });
    return () => { alive = false; };
  }, [loadedAt]);
  const lastFinished = latestFinished(runs);
  const hasNewData = seenFinishedAt !== undefined && !!lastFinished && (seenFinishedAt === null || new Date(lastFinished).getTime() > new Date(seenFinishedAt).getTime());

  const start = async (mode: "incremental" | "full") => {
    setStarting(mode);
    try {
      await startManualScreeningRun(null, mode);
      toast.success(mode === "full" ? "Busca completa iniciada." : "Busca incremental iniciada.");
    } catch (err) {
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível iniciar a busca.");
    } finally {
      await load();
      setStarting(null);
    }
  };

  const cardClass = "space-y-3 rounded-none border border-border bg-card p-4 shadow-xs";
  const cardTitleClass = "flex items-center gap-1.5 border-b border-border pb-2 text-[11px] font-semibold uppercase tracking-wider text-foreground";

  return (
    <>
      <button type="button" onClick={() => { onOpen?.(); setOpen(true); }} className={`w-full cursor-pointer text-left ${className}`}>
        <RefreshCw className={`h-3.5 w-3.5 text-[#a7b5db] ${running ? "animate-spin" : ""}`} />
        {running ? "Atualizando…" : "Atualizar ofertas"}
        {hasNewData && <span className="ml-auto h-2 w-2 rounded-full bg-destructive" aria-label="Novos dados" />}
      </button>

      {/* Painel lateral no padrão do detalhe de Simulações do backoffice */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="flex w-full flex-col rounded-none border-l border-border bg-card p-0 sm:max-w-xl">
          <div className="shrink-0 border-b border-border bg-card p-6">
            <SheetHeader className="space-y-1 text-left">
              <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">Screening</span>
              <SheetTitle className="page-header-title text-left text-[1.875rem] font-medium text-transparent">Busca na Superbid</SheetTitle>
              <SheetDescription className="sr-only">Última busca, andamento e novas buscas na Superbid.</SheetDescription>
            </SheetHeader>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto p-6 text-xs">
            {hasNewData && (
              <div className={cardClass}>
                <h4 className={cardTitleClass}><Bell className="h-3.5 w-3.5" /> Novos dados</h4>
                <p className="text-foreground">A busca de {formatDateTime(last?.finished_at)} terminou depois que você abriu esta tela.</p>
                <Button className="cta-gradient h-10 w-full rounded-none border-0 text-xs font-bold text-white" onClick={() => { window.dispatchEvent(new Event(LIST_RELOAD_EVENT)); setOpen(false); }}>
                  Recarregar lista
                </Button>
              </div>
            )}

            <div className={cardClass}>
              <h4 className={cardTitleClass}><Clock className="h-3.5 w-3.5" /> Última busca</h4>
              {loading ? (
                <SkeletonLines lines={4} />
              ) : !last ? (
                <div className="text-muted-foreground">Nenhuma busca feita ainda.</div>
              ) : (
                <RunDetails run={last} />
              )}
            </div>

            {runs.length > 1 && (
              <div className={cardClass}>
                <h4 className={cardTitleClass}><History className="h-3.5 w-3.5" /> Buscas anteriores</h4>
                <ul className="divide-y divide-border">
                  {runs.slice(1).map((run) => (
                    <li key={run.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="flex items-center gap-2 text-foreground">
                        {run.status === "success" ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <AlertCircle className="h-3.5 w-3.5 text-destructive" />}
                        {formatDateTime(run.started_at)} · {RUN_MODE[run.mode] ?? ""}
                      </span>
                      <span className="text-muted-foreground">{run.status === "success" ? `${run.counts.found ?? 0} lotes` : "com falha"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {(canRun || canRunFull) && (
            <div className="shrink-0 space-y-2 border-t border-border bg-card p-4 shadow-xs">
              {running && <div className="text-xs text-muted-foreground">Uma busca está em andamento. Aguarde terminar para buscar de novo.</div>}
              <div className="flex items-center justify-between gap-3">
                {canRunFull && (
                  <Button
                    variant="outline"
                    title="Relê todos os lotes (preço, agente, prazo). Cerca de 1 minuto."
                    disabled={!!starting || running}
                    onClick={() => void start("full")}
                    className="h-10 flex-1 gap-2 rounded-none border-border text-xs font-bold text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground"
                  >
                    {spinning === "full" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListRestart className="h-4 w-4" />} Busca completa
                  </Button>
                )}
                {canRun && (
                  <Button
                    title="Lotes novos, habilitados e encerrados. Alguns segundos."
                    disabled={!!starting || running}
                    onClick={() => void start("incremental")}
                    className="cta-gradient h-10 flex-1 gap-2 rounded-none border-0 text-xs font-bold text-white"
                  >
                    <RefreshCw className={`h-4 w-4 ${spinning === "incremental" ? "animate-spin" : ""}`} /> Busca incremental
                  </Button>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

/** Detalhes de uma execução: andamento (rodando), resumo (concluída) ou motivo (falha/parada). */
function RunDetails({ run }: { run: ScreeningRun }) {
  const counts = run.counts ?? {};
  const running = isRunning(run);
  const stalled = run.status === "running" && !running;
  const percent = Math.round(runProgressFraction(run) * 100);
  const who = run.trigger_type === "manual" ? `manual, por ${run.triggered_by}` : "agendada";

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 font-semibold text-foreground">
        {running ? <Loader2 className="h-4 w-4 animate-spin" /> : run.status === "success" ? <CheckCircle2 className="h-4 w-4 text-success" /> : <AlertCircle className="h-4 w-4 text-destructive" />}
        {running ? "Em andamento" : stalled ? "Parada" : run.status === "success" ? "Concluída" : "Com falha"}
      </div>
      <div className="text-muted-foreground">
        {RUN_MODE[run.mode] ?? ""} ({who}) · {formatDateTime(run.started_at)}
        {run.status === "success" ? ` · ${elapsedLabel(run.started_at, run.finished_at)}` : running ? ` · ${elapsedLabel(run.started_at)}` : ""}
      </div>
      {running && (
        <>
          <div className="text-foreground">{runProgressLabel(run)}</div>
          <div className="h-1 w-full bg-accent">
            <div className="h-1 fill-gradient transition-all duration-500" style={{ width: `${Math.max(percent, 3)}%` }} />
          </div>
        </>
      )}
      {(counts.found ?? 0) > 0 && (
        <>
        <div className="pt-1 text-[10px] text-muted-foreground">Contagem no momento da busca (filtros alterados depois recalculam os lotes, não este resumo).</div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Lotes lidos</dt><dd className="text-right">{counts.found}</dd>
          <dt className="text-muted-foreground">Novos</dt><dd className="text-right">{counts.new_offers ?? 0}</dd>
          <dt className="text-muted-foreground">Pré-selecionados</dt><dd className="text-right">{counts.preselected ?? 0}</dd>
          <dt className="text-muted-foreground">Fora dos filtros</dt><dd className="text-right">{counts.excluded ?? 0}</dd>
          <dt className="text-muted-foreground">Habilitados</dt><dd className="text-right">{counts.enabled ?? 0}</dd>
          <dt className="text-muted-foreground">Encerrados</dt><dd className="text-right">{counts.expired ?? 0}</dd>
        </dl>
        </>
      )}
      {run.status === "failed" && run.error_message && <div className="text-destructive">{run.error_message}</div>}
      {stalled && <div className="text-destructive">Ficou 5 minutos sem avançar desde {formatDateTime(run.updated_at)}. Uma nova busca a encerra.</div>}
    </div>
  );
}
