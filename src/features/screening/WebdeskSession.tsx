/**
 * @fileoverview Screening — sessão do Webdesk nas janelas de financiamento (individual e em lote)
 * @path src/features/screening/WebdeskSession.tsx
 *
 * `useWebdeskSession`: ambiente (produção/staging, lembrado nesta aba), sessão da Superbid desta aba,
 * login na página toda (`superbid-login.ts`) e, quando a janela reabre na volta do login, a troca do
 * código pelo token ("Entrando no Webdesk…" dentro da janela).
 * `WebdeskBlock`: "Ambiente do Webdesk" (só sem VITE_SBX_ENVIRONMENT; com ela, o ambiente é fixo,
 * como no login do cliente) e, no fim separado por uma linha,
 * "WEBDESK e-mail Sair" — ou "Entrar no Webdesk".
 * Pendência do login (FINANCING_PENDING_KEY): o que reabrir na volta — janela individual (lote,
 * ação, motivo) ou em lote (só os ids; a tela monta os lotes quando a aba carrega) — e se a ação
 * já tinha sido pedida (resume: continua sozinha).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useRef, useState } from "react";
import { Loader2, LogIn, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScreeningError, screeningErrorMessage, type FinancingAction, type ScreeningOffer } from "@/features/screening/screening-api";
import { getDefaultSbxEnvironment, isEnvironmentLocked } from "@/services/session";
import {
  completeLoginReturn, ensureSuperbidToken, getSuperbidSession, hasLoginReturn, startSuperbidLogin, superbidLogout,
  type SuperbidEnv,
} from "@/features/screening/superbid-login";

const ENV_KEY = "screening.superbid.env";
export const FINANCING_PENDING_KEY = "screening.financing.pending";

/** O que reabrir na volta do login da Superbid. */
export type FinancingPending =
  | { kind: "single"; offer: ScreeningOffer; action: FinancingAction; reason: string; resume: boolean }
  // Em lote: só os ids (a lista com fotos/descrição pode passar do limite do navegador)
  | { kind: "batch"; ids: string[]; resume: boolean };

export function saveFinancingPending(p: FinancingPending) {
  try { sessionStorage.setItem(FINANCING_PENDING_KEY, JSON.stringify(p)); } catch { /* aba sem storage */ }
}
/** Lê (sem apagar) o que ficou pendente do login. */
export function readFinancingPending(): FinancingPending | null {
  try {
    const raw = sessionStorage.getItem(FINANCING_PENDING_KEY);
    const p = raw ? (JSON.parse(raw) as FinancingPending) : null;
    return p && (p.kind === "single" || p.kind === "batch") ? p : null;
  } catch {
    return null;
  }
}
export function clearFinancingPending() {
  try { sessionStorage.removeItem(FINANCING_PENDING_KEY); } catch { /* aba sem storage */ }
}

const returnTo = () => window.location.pathname + window.location.search;

/**
 * Sessão do Webdesk da janela. `open` = janela aberta; `onLoggedIn(resume)` roda depois da troca do
 * código na volta do login (resume = a ação já tinha sido pedida).
 */
export function useWebdeskSession(open: boolean, onLoggedIn?: () => void) {
  // VITE_SBX_ENVIRONMENT preenchido (produção): ambiente fixo, sem escolha na tela
  const [env, setEnvState] = useState<SuperbidEnv>(() => {
    if (isEnvironmentLocked()) return getDefaultSbxEnvironment();
    try { return sessionStorage.getItem(ENV_KEY) === "staging" ? "staging" : "production"; } catch { return "production"; }
  });
  const [session, setSession] = useState(getSuperbidSession);
  const [loggingIn, setLoggingIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const loggedInCb = useRef(onLoggedIn);
  loggedInCb.current = onLoggedIn;

  useEffect(() => {
    if (!open) { done.current = false; return; }
    setSession(getSuperbidSession());
    setError(null);
    // Volta do login: troca o código aqui, com a janela aberta
    if (!hasLoginReturn() || done.current) return;
    done.current = true;
    setLoggingIn(true);
    completeLoginReturn()
      .then(() => {
        setSession(getSuperbidSession());
        loggedInCb.current?.();
      })
      // ScreeningError já traz o texto; Error simples traz o código (ex.: superbid_login_failed)
      .catch((err: Error) => setError(err instanceof ScreeningError ? err.message : screeningErrorMessage(err.message)))
      .finally(() => setLoggingIn(false));
  }, [open]);

  const setEnv = (value: SuperbidEnv) => {
    if (isEnvironmentLocked()) return;
    setEnvState(value);
    try { sessionStorage.setItem(ENV_KEY, value); } catch { /* aba sem storage */ }
  };
  /** Login na página toda; antes, `beforeRedirect` guarda o que reabrir. */
  const login = (beforeRedirect: () => void) => {
    setLoggingIn(true);
    beforeRedirect();
    void startSuperbidLogin(env, returnTo());
  };
  /** Token válido (sem sessão: login na página toda; devolve null e a página sai daqui). */
  const getToken = (beforeRedirect: () => void) => ensureSuperbidToken(env, returnTo(), () => { setLoggingIn(true); beforeRedirect(); });
  // Sai na hora na tela; o encerramento na Superbid segue em segundo plano
  const logout = () => {
    setSession(null);
    void superbidLogout().then((ok) => {
      if (ok) toast.success("Você saiu do Webdesk.");
      else toast.error("Saiu nesta tela, mas a Superbid não confirmou o fim da sessão.", { duration: Infinity, closeButton: true });
    });
  };
  const loggedHere = !!session && session.environment === env;
  return { env, setEnv, session, loggedHere, loggingIn, error, setError, login, getToken, logout, setSession };
}

const labelClass = "text-[10px] font-semibold uppercase tracking-wider text-muted-foreground";

/** Ambiente do Webdesk e, no fim (separado por linha), a sessão: e-mail e Sair — ou Entrar. */
export function WebdeskBlock({ ws, onLogin }: { ws: ReturnType<typeof useWebdeskSession>; onLogin: () => void }) {
  return (
    <>
      {/* Escolha do ambiente só sem VITE_SBX_ENVIRONMENT (dev e homologação) */}
      {!isEnvironmentLocked() && (
        <div className="space-y-2">
          <div className={labelClass}>Ambiente do Webdesk</div>
          <div className="flex gap-4">
            {(["production", "staging"] as const).map((value) => (
              <Label key={value} className="flex cursor-pointer items-center gap-2 text-xs font-normal">
                <input type="radio" name="superbid-env" checked={ws.env === value} onChange={() => ws.setEnv(value)} />
                {value === "production" ? "Produção" : "Staging (teste)"}
              </Label>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-1 border-t border-border pt-3">
        <div className={labelClass}>Webdesk</div>
        {ws.loggingIn ? (
          <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Entrando no Webdesk…</div>
        ) : ws.loggedHere ? (
          <div className="flex items-center justify-between gap-3">
            <span className="truncate text-foreground" title="A alteração sai no seu nome">{ws.session?.email || "usuário da Superbid"}</span>
            <Button variant="ghost" className="h-7 shrink-0 rounded-none px-2 text-xs" onClick={ws.logout}>
              <LogOut className="mr-1 h-3.5 w-3.5" /> Sair
            </Button>
          </div>
        ) : (
          <Button variant="outline" className="rounded-none text-xs" onClick={onLogin}>
            <LogIn className="mr-2 h-4 w-4" /> Entrar no Webdesk ({ws.env === "production" ? "produção" : "staging"})
          </Button>
        )}
      </div>
    </>
  );
}

/** Erro da ação dentro da janela (fica até a próxima ação). */
export function DialogError({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{message}</div>;
}
