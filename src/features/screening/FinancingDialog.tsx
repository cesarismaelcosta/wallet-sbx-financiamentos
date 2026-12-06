/**
 * @fileoverview Screening — janela de financiamento na Superbid (Habilitar, Voltar para aprovado, Retirar)
 * @path src/features/screening/FinancingDialog.tsx
 *
 * Ações (Edge Function screening-financing, gravação no produto do Webdesk em nome da pessoa):
 * - enable (aba Aprovados): palavra da rota na descrição e "Aceita financiamento" = Sim → Habilitado;
 * - back_to_approved (aba Habilitados): tira a palavra e "Aceita financiamento" = Não → Aprovado;
 * - reject (aba Habilitados): idem, com motivo obrigatório → Retirado.
 * FIPE (gravada no Screening; o código vai para o Webdesk ao habilitar): mostra a gravada e o % do valor do lote; sem
 * consulta, "Consultar FIPE"; com mais de uma versão, a pessoa escolhe (Edge Function fipe-lookup).
 * Login do Webdesk (`superbid-login.ts`) no ambiente escolhido, numa janela pequena (popup): esta
 * janela fica aberta e, na ação sem sessão (ou vencida), o login abre e a ação continua sozinha.
 * Os lotes do Screening são de produção; staging serve para teste. Popup bloqueado: login na
 * página inteira; antes, guarda lote, ação, aba e motivo em FINANCING_PENDING_KEY para reabrir.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import { Loader2, LogIn, LogOut, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  chooseOfferFipe, fipePercent, formatMoney, lookupOffersFipe, ScreeningError, setOfferFinancing,
  type FinancingAction, type ScreeningFipe, type ScreeningOffer, type ScreeningStatus,
} from "@/features/screening/screening-api";
import { clearSuperbidSession, ensureSuperbidToken, getSuperbidSession, superbidLogout, type SuperbidEnv } from "@/features/screening/superbid-login";

export const FINANCING_PENDING_KEY = "screening.financing.pending";
const ENV_KEY = "screening.superbid.env";

/** O que reabrir na volta do login da Superbid. */
export type FinancingPending = { id: string; action: FinancingAction; status: ScreeningStatus; reason: string };
export type FinancingRequest = { offer: ScreeningOffer; action: FinancingAction; reason?: string };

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

const FIPE_REASONS: Record<string, string> = {
  brand_not_identified: "marca não identificada no título",
  brand_not_in_fipe: "marca sem tabela FIPE",
  model_not_in_fipe: "modelo não encontrado",
  year_not_in_fipe: "ano não encontrado para o modelo",
  year_missing: "lote sem ano do modelo",
  source_unavailable: "FIPE indisponível agora",
};

/** Lê o que ficou pendente do login (e apaga). */
export function takeFinancingPending(): FinancingPending | null {
  try {
    const raw = sessionStorage.getItem(FINANCING_PENDING_KEY);
    return raw ? (JSON.parse(raw) as FinancingPending) : null;
  } catch {
    return null;
  }
}
export function clearFinancingPending() {
  try { sessionStorage.removeItem(FINANCING_PENDING_KEY); } catch { /* aba sem storage */ }
}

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
  const texts = TEXTS[action];
  const [env, setEnv] = useState<SuperbidEnv>(() => {
    try { return sessionStorage.getItem(ENV_KEY) === "staging" ? "staging" : "production"; } catch { return "production"; }
  });
  const [fipe, setFipe] = useState<ScreeningFipe | null>(null);
  const [fipeBusy, setFipeBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [session, setSession] = useState(getSuperbidSession);
  const loggedHere = !!session && session.environment === env;

  const title = String(offer?.offer_data?.offer?.offer_description ?? "");

  useEffect(() => {
    setFipe(offer?.fipe ?? null);
    setReason(request?.reason ?? "");
    setSession(getSuperbidSession());
  }, [request]);

  const chooseEnv = (value: SuperbidEnv) => {
    setEnv(value);
    try { sessionStorage.setItem(ENV_KEY, value); } catch { /* aba sem storage */ }
  };

  /** Guarda o que reabrir e vai para o login da Superbid. */
  const savePending = () => {
    if (!offer) return;
    const pending: FinancingPending = { id: offer.id, action, status: offer.status, reason };
    try { sessionStorage.setItem(FINANCING_PENDING_KEY, JSON.stringify(pending)); } catch { /* aba sem storage */ }
  };
  const returnTo = () => window.location.pathname + window.location.search;
  const [loggingIn, setLoggingIn] = useState(false);
  /** Token do Webdesk: login no popup se preciso (a janela fica aberta); popup bloqueado = página inteira. */
  const getToken = async (): Promise<string | null> => {
    setLoggingIn(true);
    try {
      const token = await ensureSuperbidToken(env, returnTo(), savePending);
      setSession(getSuperbidSession());
      return token;
    } catch (err) {
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível entrar no Webdesk. Tente de novo.");
      return null;
    } finally {
      setLoggingIn(false);
    }
  };
  const login = () => { void getToken(); };
  // Sai na hora na tela; o encerramento na Superbid segue em segundo plano
  const logout = () => {
    setSession(null);
    void superbidLogout();
    toast.success("Você saiu do Webdesk.");
  };

  const consultFipe = async () => {
    if (!offer) return;
    setFipeBusy(true);
    try {
      const [r] = await lookupOffersFipe([offer.id]);
      if (!r) toast.error("Lote fora da consulta da FIPE (só Pré-selecionados e Aprovados abertos).");
      else if (r.reason === "source_unavailable") toast.error("FIPE indisponível agora. Tente mais tarde.");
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
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível consultar a FIPE.");
    } finally {
      setFipeBusy(false);
    }
  };

  const choose = async (code: string) => {
    if (!offer || !fipe) return;
    setFipeBusy(true);
    try {
      await chooseOfferFipe(offer.id, code);
      const c = fipe.candidates.find((x) => x.fipe_code === code);
      setFipe({ ...fipe, code, model: c?.model ?? null, value: c?.price ? parsePrice(c.price) : null, reference: c?.reference_month ?? null, status: "found", candidates: [] });
      onFipeChanged();
    } catch (err) {
      toast.error(err instanceof ScreeningError ? err.message : "Não foi possível gravar a FIPE.");
    } finally {
      setFipeBusy(false);
    }
  };

  const confirm = async () => {
    if (!offer) return;
    if (action === "reject" && !reason.trim()) {
      toast.error("Informe o motivo.");
      return;
    }
    setSaving(true);
    try {
      // Sem sessão ou vencida: login no popup e continua (a pessoa não clica de novo)
      let token = await getToken();
      if (!token) return;
      const run = (t: string) => setOfferFinancing(offer.id, action, t, action === "reject" ? reason.trim() : undefined);
      let r;
      try {
        r = await run(token);
      } catch (err) {
        const e = err as ScreeningError;
        if (!(e instanceof ScreeningError && (e.code === "superbid_session_expired" || e.code === "superbid_login_required"))) throw err;
        // Sessão recusada pela Superbid: entra de novo (popup) e tenta uma vez mais
        clearSuperbidSession();
        token = await getToken();
        if (!token) return;
        r = await run(token);
      }
      clearFinancingPending();
      toast.success(r.verified ? texts.done : `${texts.done} A oferta pública ainda não mostrou a alteração.`);
      onDone(offer, r.status);
    } catch (err) {
      const e = err as ScreeningError;
      toast.error(e instanceof ScreeningError ? e.message : "Não foi possível concluir. Tente novamente.");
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

            {/* Login na Superbid */}
            <div className="space-y-2">
              <div className={labelClass}>Ambiente do Webdesk</div>
              <div className="flex gap-4">
                {(["production", "staging"] as const).map((value) => (
                  <Label key={value} className="flex cursor-pointer items-center gap-2 text-xs font-normal">
                    <input type="radio" name="superbid-env" checked={env === value} onChange={() => chooseEnv(value)} />
                    {value === "production" ? "Produção" : "Staging (teste)"}
                  </Label>
                ))}
              </div>
              {!loggedHere && (
                <Button variant="outline" className="rounded-none text-xs" onClick={login} disabled={loggingIn}>
                  {loggingIn ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogIn className="mr-2 h-4 w-4" />} Entrar no Webdesk ({env === "production" ? "produção" : "staging"})
                </Button>
              )}
            </div>

            {/* Sessão do Webdesk: no fim, separada por uma linha */}
            {loggedHere && (
              <div className="space-y-1 border-t border-border pt-3">
                <div className={labelClass}>Webdesk</div>
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-foreground" title="A alteração sai no seu nome">{session?.email || "usuário da Superbid"}</span>
                  <Button variant="ghost" className="h-7 shrink-0 rounded-none px-2 text-xs" onClick={logout}>
                    <LogOut className="mr-1 h-3.5 w-3.5" /> Sair
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="rounded-none text-xs" onClick={onClose}>Cancelar</Button>
          <Button
            className="cta-gradient rounded-none border-0 text-xs text-white"
            disabled={saving || loggingIn || (action === "reject" && !reason.trim())}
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
