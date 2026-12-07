/**
 * @fileoverview Backoffice › Screening › Alertas: quem recebe o e-mail diário do Screening
 * @path src/routes/backoffice.screening-alerts.lazy.tsx
 *
 * Destinatários do e-mail diário que NÃO acessam o módulo (gestores, listas de e-mail). Os usuários do
 * Screening configuram o envio na tela Usuários. Só admin do backoffice lista, cadastra, edita e
 * ativa/inativa (sem exclusão). Cada destinatário escolhe dias, buscas e alertas (AlertSettingsEditor).
 * Regras de envio (screening-daily): só nos dias marcados (o aviso de falha sai todo dia); "novos"
 * desde o último envio da pessoa; mesmo e-mail aqui e em Usuários = um e-mail só, com os alertas somados.
 * Mesmo padrão visual da tela Usuários (cabeçalho, tabela em cartão, diálogo de cadastro).
 *
 * Banco (migração 20261207100000; só admin do backoffice, is_current_user_backoffice_admin):
 *   get_screening_recipients()               -> { ok, recipients[], searches[] }
 *   save_screening_recipient(p_payload)      -> { ok, id }  payload: { id?, name, email, note?, email_alerts,
 *                                                search_ids, send_days, is_active }
 * Erros voltam como código (`{ ok: false, error }`) e viram texto em screeningErrorMessage.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw, ToggleLeft, ToggleRight, UserCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertSettingsEditor, sendSettingsError } from "@/features/screening/AlertSettingsEditor";
import {
  alertsSummary,
  defaultEmailAlerts,
  formatDateTime,
  getScreeningRecipients,
  saveScreeningRecipient,
  searchIdsLabel,
  sendDaysLabel,
  type ScreeningRecipient,
  type ScreeningSearchOption,
  type ScreeningSendSettings,
} from "@/features/screening/screening-api";

export const Route = createLazyFileRoute("/backoffice/screening-alerts")({
  component: ScreeningAlertsPage,
});

// =========================================================================
// [1] TIPOS
// =========================================================================

type Draft = ScreeningSendSettings & { id?: string; name: string; email: string; note: string; is_active: boolean; last_digest_sent_at?: string | null };

const emptyDraft = (): Draft => ({
  name: "", email: "", note: "", is_active: true,
  email_alerts: defaultEmailAlerts(), search_ids: [], send_days: [1, 2, 3, 4, 5],
});

const toDraft = (r: ScreeningRecipient): Draft => ({
  id: r.id, name: r.name, email: r.email, note: r.note ?? "", is_active: r.is_active,
  email_alerts: r.email_alerts ?? {}, search_ids: r.search_ids ?? [], send_days: r.send_days ?? [],
  last_digest_sent_at: r.last_digest_sent_at,
});

/** Payload do save (sem os campos só de leitura). */
const toPayload = (d: Draft): Partial<ScreeningRecipient> => ({
  ...(d.id ? { id: d.id } : {}),
  name: d.name, email: d.email, note: d.note || null, is_active: d.is_active,
  email_alerts: d.email_alerts, search_ids: d.search_ids, send_days: d.send_days,
});

// =========================================================================
// [2] TELA
// =========================================================================

function ScreeningAlertsPage() {
  const [recipients, setRecipients] = useState<ScreeningRecipient[]>([]);
  const [searches, setSearches] = useState<ScreeningSearchOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await getScreeningRecipients();
      setRecipients(r.recipients);
      setSearches(r.searches);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Ativos primeiro, depois por nome
  const rows = useMemo(
    () => [...recipients].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, "pt-BR")),
    [recipients],
  );

  const open = (d: Draft) => {
    setDialogError(null);
    setDraft(d);
  };

  /** Cadastra ou edita. No diálogo, o erro fica no topo e o diálogo não fecha. */
  const save = async (d: Draft, fromDialog: boolean) => {
    const invalid = sendSettingsError(d);
    if (invalid) {
      if (fromDialog) setDialogError(invalid);
      else toast.error(invalid);
      return;
    }
    setSaving(true);
    try {
      await saveScreeningRecipient(toPayload(d));
      toast.success(d.id ? "Destinatário atualizado." : "Destinatário cadastrado.");
      if (fromDialog) setDraft(null);
      await load();
    } catch (err) {
      if (fromDialog) setDialogError((err as Error).message);
      else toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Alertas</h1>
          <p className="text-sm text-muted-foreground">Quem recebe o e-mail diário do Screening sem ter acesso ao módulo. Os usuários do Screening configuram o envio na tela Usuários.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => open(emptyDraft())}
            className="rounded-none border-border text-xs text-foreground shadow-xs hover:border-primary hover:bg-primary hover:text-primary-foreground"
          >
            <Plus className="mr-2 h-4 w-4" /> Novo destinatário
          </Button>
          <Button size="sm" className="cta-gradient rounded-none border-0 text-xs text-white" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-none border border-border bg-card shadow-xs">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2.5">Nome</th>
              <th className="px-3 py-2.5">E-mail</th>
              <th className="px-3 py-2.5">Buscas</th>
              <th className="px-3 py-2.5">Dias</th>
              <th className="px-3 py-2.5">Alertas</th>
              <th className="px-3 py-2.5">Último envio</th>
              <th className="px-3 py-2.5">Situação</th>
              <th className="w-40 px-3 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="p-6"><div className="animate-pulse space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-4 w-full bg-neutral-200 dark:bg-neutral-800" />)}</div></td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={8} className="p-10 text-center text-xs text-muted-foreground">Nenhum destinatário cadastrado.</td></tr>
            ) : (
              rows.map((r) => {
                const summary = alertsSummary(r.email_alerts);
                return (
                  <tr key={r.id} className="border-b border-border transition-colors hover:bg-muted">
                    <td className="max-w-56 px-3 py-2.5">
                      <div className="font-medium text-foreground">{r.name}</div>
                      {r.note && <div className="truncate text-[11px] text-muted-foreground" title={r.note}>{r.note}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-foreground">{r.email}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{searchIdsLabel(r.search_ids, searches)}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{sendDaysLabel(r.send_days)}</td>
                    <td className="cursor-help px-3 py-2.5 text-muted-foreground" title={summary.detail}>{summary.short}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{r.last_digest_sent_at ? formatDateTime(r.last_digest_sent_at) : "—"}</td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center gap-1.5 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${r.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                        {r.is_active ? <UserCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                        {r.is_active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <Button variant="ghost" size="sm" className="h-7 rounded-none px-2 text-xs font-medium text-foreground hover:bg-accent" onClick={() => open(toDraft(r))}>
                        <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                      </Button>
                      <Button variant="ghost" size="sm" className="h-7 rounded-none px-2 text-xs font-medium text-foreground hover:bg-accent" disabled={saving} onClick={() => void save({ ...toDraft(r), is_active: !r.is_active }, false)}>
                        {r.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar</>}
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Cadastro / edição */}
      <Dialog open={!!draft} onOpenChange={(o) => { if (!o) setDraft(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-none border-border bg-card shadow-lg sm:max-w-xl sm:rounded-none">
          <DialogHeader>
            <DialogTitle className="text-base text-foreground">{draft?.id ? "Editar destinatário" : "Novo destinatário"}</DialogTitle>
          </DialogHeader>
          {dialogError && <div role="alert" className="rounded-none border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{dialogError}</div>}
          {draft && (
            <div className="space-y-5 pt-1 text-xs">
              <section className="space-y-3">
                <h2 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Dados</h2>
                <div className="space-y-1">
                  <Label className="text-xs text-foreground">Nome *</Label>
                  <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={120} className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-foreground">E-mail *</Label>
                  <Input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} type="email" maxLength={200} className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-foreground">Observação</Label>
                  <Textarea value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} maxLength={500} rows={2} className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
                </div>
                <Label className="flex cursor-pointer items-center gap-2 text-xs font-normal text-foreground">
                  <Switch checked={draft.is_active} onCheckedChange={(c) => setDraft({ ...draft, is_active: c })} />
                  Ativo
                </Label>
              </section>
              <section className="space-y-3">
                <h2 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Envio</h2>
                <AlertSettingsEditor
                  value={draft}
                  searches={searches}
                  disabled={saving}
                  lastSentAt={draft.id ? draft.last_digest_sent_at ?? null : undefined}
                  onChange={(next) => setDraft({ ...draft, ...next })}
                />
              </section>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="rounded-none border-border text-xs" disabled={saving} onClick={() => setDraft(null)}>Cancelar</Button>
            <Button className="cta-gradient rounded-none border-0 text-xs font-medium text-white" disabled={saving || !draft} onClick={() => draft && void save(draft, true)}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
