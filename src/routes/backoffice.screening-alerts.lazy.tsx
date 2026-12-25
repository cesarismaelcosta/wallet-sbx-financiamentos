/**
 * @fileoverview Backoffice › Screening › Alertas: quem recebe o e-mail diário do Screening
 * @path src/routes/backoffice.screening-alerts.lazy.tsx
 *
 * Única lista do e-mail diário: usuários do Screening, gestores, listas de e-mail. Cadastrar alguém em
 * Usuários não o põe aqui. Inativar o usuário, no Screening ou no backoffice, inativa o destinatário com o
 * mesmo e-mail (gatilho inactivate_user_alerts; SQL em backoffice.users.lazy.tsx). Só admin do backoffice lista, cadastra, edita e
 * ativa/inativa (sem exclusão). Cada destinatário escolhe dias, buscas e alertas (AlertSettingsEditor).
 * Regras de envio (screening-daily): só nos dias marcados (o aviso de falha sai todo dia); "novos"
 * desde o último envio da pessoa.
 * Tabela copiada da tela Usuários do backoffice (nome e e-mail numa coluna só, Status, Ações); textos do
 * cadastro iguais aos da tela Alertas do Sistema. Cadastro e edição no painel lateral
 * do backoffice (FormSheet, padrão dos painéis do Screening).
 *
 * [HISTÓRICO]
 * - 2026-12-25: comentários nas funções que não tinham (v107). Nada muda na tela.
 * - 2026-12-25: passa a ser a única lista; quem recebia pelo cadastro de usuário foi cadastrado aqui.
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
import { Mail, Pencil, Plus, RefreshCw, ShieldCheck, ToggleLeft, ToggleRight, UserRound, UserX } from "lucide-react";
import { toast } from "sonner";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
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

/**
 * Valores iniciais de "novo destinatário": ativo, envio de segunda a sexta, alertas padrão (defaultEmailAlerts) e
 * nenhuma busca marcada, que vale como todas.
 */
const emptyDraft = (): Draft => ({
  name: "", email: "", note: "", is_active: true,
  email_alerts: defaultEmailAlerts(), search_ids: [], send_days: [1, 2, 3, 4, 5],
});

/**
 * Destinatário salvo → campos do painel, trocando o que está vazio no banco por valor vazio de tela.
 * `last_digest_sent_at` (último envio) é só para mostrar: toPayload não o manda de volta.
 */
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

/**
 * Tela Alertas do Screening: quem recebe o e-mail diário. Os ativos vêm primeiro e, dentro de cada grupo, por nome.
 * Cadastro e edição são no painel lateral; "Ativar" e "Inativar" gravam direto da lista. Não há exclusão.
 */
function ScreeningAlertsPage() {
  const [recipients, setRecipients] = useState<ScreeningRecipient[]>([]);
  const [searches, setSearches] = useState<ScreeningSearchOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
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

  const open = (d: Draft) => setDraft(d);

  /** Cadastra ou edita. Erro: toast, e o painel não fecha. */
  const save = async (d: Draft, fromDialog: boolean) => {
    const invalid = sendSettingsError(d);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    setSaving(true);
    try {
      await saveScreeningRecipient(toPayload(d));
      toast.success(d.id ? "Destinatário atualizado." : "Destinatário cadastrado.");
      if (fromDialog) setDraft(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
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
            <Plus className="mr-2 h-4 w-4" /> Cadastrar E-mail
          </Button>
          <Button size="sm" className="cta-gradient rounded-none border-0 text-xs text-white" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-none border border-border bg-card shadow-xs">
        <div className="overflow-x-auto w-full pb-2">
        <table className="w-full text-xs">
          <thead className="border-b border-border bg-accent text-left text-muted-foreground uppercase tracking-wider text-[10px]">
            <tr>
              <th className="px-3 py-2.5 font-semibold">Destinatário</th>
              <th className="px-3 py-2.5 font-semibold">Buscas</th>
              <th className="px-3 py-2.5 font-semibold">Dias</th>
              <th className="px-3 py-2.5 font-semibold">Alertas</th>
              <th className="px-3 py-2.5 font-semibold">Último envio</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 text-right font-semibold">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="p-6"><div className="animate-pulse space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-4 w-full bg-neutral-200 dark:bg-neutral-800" />)}</div></td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="p-10 text-center text-xs text-muted-foreground">Nenhum destinatário cadastrado.</td></tr>
            ) : (
              rows.map((r) => {
                const summary = alertsSummary(r.email_alerts);
                return (
                  <tr key={r.id} className="border-b border-border hover:bg-muted transition-colors group">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="whitespace-nowrap font-medium text-foreground">{r.name}</div>
                      <div className="whitespace-nowrap text-[11px] text-muted-foreground">{r.email}</div>
                      {r.note && <div className="max-w-56 truncate text-[11px] text-muted-foreground" title={r.note}>{r.note}</div>}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{searchIdsLabel(r.search_ids, searches)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{sendDaysLabel(r.send_days)}</td>
                    <td className="cursor-help px-3 py-2.5 whitespace-nowrap text-muted-foreground" title={summary.detail}>{summary.short}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{r.last_digest_sent_at ? formatDateTime(r.last_digest_sent_at) : "—"}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${r.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                        {r.is_active ? <ShieldCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                        {r.is_active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" className="rounded-none hover:bg-accent text-foreground font-medium text-xs h-8" onClick={() => open(toDraft(r))}>
                        <GradientIcon icon={Pencil} size={12} className="mr-1" /> Editar
                      </Button>
                      <Button variant="ghost" size="sm" className="rounded-none hover:bg-accent text-foreground font-medium text-xs h-8" disabled={saving} onClick={() => void save({ ...toDraft(r), is_active: !r.is_active }, false)}>
                        {r.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar</>}
                      </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        </div>
      </div>

      {/* Cadastro / edição */}
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Screening"
        title={draft?.id ? "Editar destinatário" : "Novo destinatário"}
        description="Recebe o e-mail diário do Screening sem ter acesso ao módulo."
        saving={saving}
        submitLabel={draft?.id ? "Salvar" : "Cadastrar"}
        submitDisabled={!draft}
        onSubmit={() => draft && void save(draft, true)}
      >
        {draft && (
          <>
            <FormSheetSection title="Dados" icon={<UserRound className="h-3.5 w-3.5" />}>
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
            </FormSheetSection>
            <FormSheetSection title="Envio" icon={<Mail className="h-3.5 w-3.5" />}>
              <AlertSettingsEditor
                value={draft}
                searches={searches}
                disabled={saving}
                lastSentAt={draft.id ? draft.last_digest_sent_at ?? null : undefined}
                onChange={(next) => setDraft({ ...draft, ...next })}
              />
            </FormSheetSection>
          </>
        )}
      </FormSheet>
    </div>
  );
}
