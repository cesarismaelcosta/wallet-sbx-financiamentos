/**
 * @fileoverview Backoffice — usuários do Screening
 * @path src/routes/backoffice.screening-users.lazy.tsx
 *
 * Só pode ficar ativo aqui quem tem cadastro ativo em Usuários do backoffice [23/12/2026].
 * Quem entra no módulo /backoffice/screening (mesmo login Google do backoffice; em homol, SAML) e com qual perfil:
 * Visualizador (viewer: só consulta), Gerente (manager: aprova, retira, busca) e Administrador (admin:
 * também altera buscas e filtros). Admin do backoffice lista, cadastra, edita e ativa/inativa, e configura
 * o e-mail diário de cada pessoa: "Recebe o e-mail diário" (email_enabled; desligado mantém a
 * configuração) e dias, buscas e alertas no AlertSettingsEditor (o mesmo da tela Alertas).
 * Mesmo padrão visual da tela Domínios (cabeçalho, tabela em cartão, painel lateral de cadastro (FormSheet)).
 *
 * O cadastro e a edição mostram o aviso do grupo Wallet Produtos (AccessGroupNotice) [23/12/2026].
 *
 * Banco (migrações 20261205160000 e 20261207100000; só admin do backoffice, is_current_user_backoffice_admin):
 *   get_screening_users()            -> { ok, users[], searches[] }
 *   save_screening_user(p_payload)   -> { ok, id }  payload: { id?, email, name?, role, email_enabled, email_alerts,
 *                                       search_ids, send_days, is_active } (sem sbx_login: o banco mantém o atual)
 * A gravação passa pela Edge Function `manage-backoffice-users` (action save_screening_user), que chama a RPC
 * com a sessão do admin e manda o alerta do grupo Acesso [23/12/2026]; a leitura segue direto na RPC.
 * Erros voltam como código (`{ ok: false, error }`), nunca a mensagem do Postgres.
 *
 * -------------------------------------------------------------------------
 * RPC save_screening_user — versão 2 (23/12/2026: exige cadastro ativo no backoffice)
 * Migration: 20261217210000_baseline.sql (incorporou a 20261223190000)
 * -------------------------------------------------------------------------
 * O que faz, na ordem:
 *   a) confere se quem chama é admin do backoffice;
 *   b) valida e-mail, perfil, login da Superbid, alertas, dias e buscas;
 *   c) recusa com backoffice_user_required quem ficaria ativo sem cadastro ativo em backoffice_users
 *      (inativar continua permitido);
 *   d) edita (com id) ou cadastra (sem id) e devolve o id.
 *
 * CREATE OR REPLACE FUNCTION public.save_screening_user(p_payload jsonb)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_admin text := lower(auth.jwt() ->> 'email');
 *   v_id uuid;
 *   v_email text;
 *   v_role text;
 *   v_login text;
 *   v_alerts jsonb;
 *   v_days smallint[];
 *   v_searches uuid[];
 * begin
 *   if not public.is_current_user_backoffice_admin() then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   v_email := lower(btrim(coalesce(p_payload->>'email', '')));
 *   v_role := coalesce(nullif(p_payload->>'role', ''), 'viewer');
 *   v_login := nullif(btrim(coalesce(p_payload->>'sbx_login', '')), '');
 *   if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_email');
 *   end if;
 *   if v_role not in ('viewer', 'manager', 'admin') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_role');
 *   end if;
 *   if v_login is not null and v_login !~ '^\S{2,100}$' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_sbx_login');
 *   end if;
 *   -- Campos de envio: sem a chave, mantém (edição) ou usa o padrão (cadastro)
 *   if p_payload ? 'email_alerts' then
 *     v_alerts := p_payload->'email_alerts';
 *     if not public.screening_valid_email_alerts(v_alerts) then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_alerts');
 *     end if;
 *   end if;
 *   if p_payload ? 'send_days' then
 *     v_days := public.screening_parse_send_days(p_payload->'send_days');
 *     if v_days is null then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_days');
 *     end if;
 *   end if;
 *   if p_payload ? 'search_ids' then
 *     v_searches := public.screening_parse_search_ids(p_payload->'search_ids');
 *     if v_searches is null then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_searches');
 *     end if;
 *   end if;
 *
 *   begin
 *     -- Fica ativo no Screening só quem tem cadastro ativo no backoffice (inativar continua permitido)
 *     if coalesce(
 *          (p_payload->>'is_active')::boolean,
 *          (select u.is_active from public.screening_users u where u.id = (p_payload->>'id')::uuid),
 *          true
 *        ) and not public.has_active_backoffice_user(v_email) then
 *       return jsonb_build_object('ok', false, 'error', 'backoffice_user_required');
 *     end if;
 *
 *     if p_payload ? 'id' then
 *       update public.screening_users set
 *         email = v_email,
 *         name = nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''),
 *         -- sem a chave, mantém o login da Superbid (a tela não mostra o campo)
 *         sbx_login = case when p_payload ? 'sbx_login' then v_login else sbx_login end,
 *         role = v_role,
 *         email_enabled = coalesce((p_payload->>'email_enabled')::boolean, email_enabled),
 *         email_alerts = coalesce(v_alerts, email_alerts),
 *         search_ids = coalesce(v_searches, search_ids),
 *         send_days = coalesce(v_days, send_days),
 *         is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
 *         updated_by = v_admin
 *       where id = (p_payload->>'id')::uuid
 *       returning id into v_id;
 *       if v_id is null then
 *         return jsonb_build_object('ok', false, 'error', 'not_found');
 *       end if;
 *     else
 *       insert into public.screening_users
 *         (email, name, sbx_login, role, email_enabled, email_alerts, search_ids, send_days, is_active, granted_by, updated_by)
 *       values (v_email, nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''), v_login, v_role,
 *               coalesce((p_payload->>'email_enabled')::boolean, true),
 *               coalesce(v_alerts, public.screening_default_email_alerts()),
 *               coalesce(v_searches, '{}'), coalesce(v_days, '{1,2,3,4,5,6,7}'),
 *               coalesce((p_payload->>'is_active')::boolean, true), v_admin, v_admin)
 *       returning id into v_id;
 *     end if;
 *   exception
 *     when unique_violation then
 *       if sqlerrm like '%sbx_login%' then
 *         return jsonb_build_object('ok', false, 'error', 'sbx_login_in_use');
 *       end if;
 *       return jsonb_build_object('ok', false, 'error', 'email_in_use');
 *     when invalid_text_representation or check_violation then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end;
 *   return jsonb_build_object('ok', true, 'id', v_id);
 * end;
 * $function$;
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Mail, Pencil, Plus, RefreshCw, ToggleLeft, ToggleRight, UserCheck, UserRound, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AccessGroupNotice } from "@/components/backoffice/AccessGroupNotice";
import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertSettingsEditor, sendSettingsError } from "@/features/screening/AlertSettingsEditor";
import {
  alertsSummary,
  defaultEmailAlerts,
  getScreeningUsers,
  ROLE_LABELS,
  saveScreeningUser,
  type ScreeningRole,
  type ScreeningSearchOption,
  type ScreeningSendSettings,
  type ScreeningUser,
} from "@/features/screening/screening-api";

export const Route = createLazyFileRoute("/backoffice/screening-users")({
  component: ScreeningUsersPage,
});

// =========================================================================
// [1] TIPOS
// =========================================================================

type Draft = ScreeningSendSettings & {
  id?: string;
  email: string;
  name: string;
  role: ScreeningRole;
  email_enabled: boolean;
  is_active: boolean;
  last_digest_sent_at?: string | null;
};

const toDraft = (u: ScreeningUser): Draft => ({
  id: u.id, email: u.email, name: u.name ?? "", role: u.role, email_enabled: u.email_enabled, is_active: u.is_active,
  email_alerts: u.email_alerts ?? {}, search_ids: u.search_ids ?? [], send_days: u.send_days ?? [],
  last_digest_sent_at: u.last_digest_sent_at,
});

/** Payload do save (sem os campos só de leitura; sem sbx_login, que o banco mantém). */
const toPayload = (d: Draft): Partial<ScreeningUser> => ({
  ...(d.id ? { id: d.id } : {}),
  email: d.email, name: d.name, role: d.role, email_enabled: d.email_enabled, is_active: d.is_active,
  email_alerts: d.email_alerts, search_ids: d.search_ids, send_days: d.send_days,
});

// =========================================================================
// [2] TELA
// =========================================================================

function ScreeningUsersPage() {
  const [users, setUsers] = useState<ScreeningUser[]>([]);
  const [searches, setSearches] = useState<ScreeningSearchOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await getScreeningUsers();
      setUsers(r.users);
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

  const open = (d: Draft) => {
    setDialogError(null);
    setDraft(d);
  };

  /** Cadastra ou edita (payload com id = edição). No painel, o erro fica acima do rodapé e o painel não fecha. */
  const save = async (d: Draft, fromDialog: boolean) => {
    const invalid = sendSettingsError(d);
    if (invalid) {
      if (fromDialog) setDialogError(invalid);
      else toast.error(invalid);
      return;
    }
    setSaving(true);
    try {
      await saveScreeningUser(toPayload(d));
      toast.success(d.id ? "Usuário atualizado." : "Usuário cadastrado.");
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
          <h1 className="page-header-title">Usuários do Screening</h1>
          <p className="text-sm text-muted-foreground">Quem acessa a pré-seleção de lotes, com qual perfil, e o e-mail diário de cada um.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => open({ email: "", name: "", role: "viewer", email_enabled: true, is_active: true, email_alerts: defaultEmailAlerts(), search_ids: [], send_days: [1, 2, 3, 4, 5, 6, 7] })}
            className="rounded-none border-border text-xs text-foreground shadow-xs hover:border-primary hover:bg-primary hover:text-primary-foreground"
          >
            <Plus className="mr-2 h-4 w-4" /> Adicionar usuário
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
              <th className="px-3 py-2.5">Perfil</th>
              <th className="px-3 py-2.5">Alertas</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Liberado por</th>
              <th className="w-40 px-3 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="p-6"><div className="animate-pulse space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-4 w-full bg-neutral-200 dark:bg-neutral-800" />)}</div></td></tr>
            ) : users.length === 0 ? (
              <tr><td colSpan={7} className="p-10 text-center text-xs text-muted-foreground">Nenhum usuário cadastrado.</td></tr>
            ) : (
              users.map((u) => {
                const summary = alertsSummary(u.email_alerts);
                return (
                  <tr key={u.id} className="border-b border-border transition-colors hover:bg-muted">
                    <td className="px-3 py-2.5 font-medium text-foreground">{u.name || "—"}</td>
                    <td className="px-3 py-2.5 text-foreground">{u.email}</td>
                    <td className="px-3 py-2.5 text-foreground">{ROLE_LABELS[u.role]}</td>
                    <td className="cursor-help px-3 py-2.5 text-muted-foreground" title={u.email_enabled ? summary.detail : "E-mail diário desligado (a configuração fica guardada)."}>
                      {u.email_enabled ? summary.short : <span>Não recebe <span className="text-[10px]">({summary.short})</span></span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center gap-1.5 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${u.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                        {u.is_active ? <UserCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                        {u.is_active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {u.granted_by || "—"}{u.granted_at ? ` · ${new Date(u.granted_at).toLocaleDateString("pt-BR")}` : ""}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <Button variant="ghost" size="sm" className="h-7 rounded-none px-2 text-xs font-medium text-foreground hover:bg-accent" onClick={() => open(toDraft(u))}>
                        <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                      </Button>
                      <Button variant="ghost" size="sm" className="h-7 rounded-none px-2 text-xs font-medium text-foreground hover:bg-accent" disabled={saving} onClick={() => void save({ ...toDraft(u), is_active: !u.is_active }, false)}>
                        {u.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar</>}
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
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Screening"
        title={draft?.id ? "Editar usuário" : "Adicionar usuário"}
        description="Acesso ao módulo Screening e configuração do e-mail diário."
        error={dialogError}
        saving={saving}
        submitDisabled={!draft}
        onSubmit={() => draft && void save(draft, true)}
      >
        {draft && (
          <>
            <AccessGroupNotice area="screening" />
            <FormSheetSection title="Acesso" icon={<UserRound className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label className="text-xs text-foreground">E-mail *</Label>
                <Input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} type="email" className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-foreground">Nome</Label>
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={200} className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-foreground">Perfil</Label>
                <Select value={draft.role} onValueChange={(v) => setDraft({ ...draft, role: v as ScreeningRole })}>
                  <SelectTrigger className="h-10 rounded-none border-border text-xs focus:ring-1 focus:ring-foreground"><SelectValue /></SelectTrigger>
                  <SelectContent className="rounded-none">
                    <SelectItem value="viewer" className="text-xs">Visualizador — só consulta</SelectItem>
                    <SelectItem value="manager" className="text-xs">Gerente — aprova, retira e busca na Superbid</SelectItem>
                    <SelectItem value="admin" className="text-xs">Administrador — também altera buscas e filtros</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </FormSheetSection>
            <FormSheetSection title="E-mail diário" icon={<Mail className="h-3.5 w-3.5" />}>
              <Label className="flex cursor-pointer items-center gap-2 text-xs font-normal text-foreground">
                <Switch checked={draft.email_enabled} onCheckedChange={(c) => setDraft({ ...draft, email_enabled: c })} />
                Recebe o e-mail diário
              </Label>
              {!draft.email_enabled && <p className="text-[11px] text-muted-foreground">Desligado: não recebe nada. A configuração abaixo fica guardada.</p>}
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
