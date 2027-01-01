/**
 * @fileoverview Backoffice — usuários do Screening
 * @path src/routes/backoffice.screening-users.lazy.tsx
 *
 * Só pode ficar ativo aqui quem tem cadastro ativo em Usuários do backoffice [23/12/2026].
 * Ao digitar o e-mail, a tela procura a pessoa nos usuários do backoffice (RPC get_backoffice_users_data, a
 * mesma da tela Usuários) e mostra o nome. O campo Nome é bloqueado: vem sempre do backoffice e fica vazio
 * para quem não tem cadastro ativo lá. Nesse caso, ao sair do campo E-mail e ao salvar, avisa por toast. O
 * banco confere de novo (save_screening_user). Se a lista não carregar, não cadastra: pede para atualizar.
 * Quem entra no módulo /backoffice/screening (mesmo login Google do backoffice; em homol, SAML) e com qual perfil:
 * Visualizador (viewer: só consulta), Gerente (manager: aprova, retira, busca) e Administrador (admin:
 * também altera buscas e filtros). Admin do backoffice lista, cadastra, edita e ativa/inativa.
 * O e-mail diário não é configurado aqui: fica só na tela Alertas do Screening. Inativar o usuário inativa
 * também os alertas do Screening com o mesmo e-mail (gatilho inactivate_user_alerts); ativar não os ativa.
 * Tabela copiada da tela Usuários do backoffice (backoffice.users.lazy.tsx): mesmas colunas (Usuário com nome e
 * e-mail, Cargo trocado na própria linha, Status, Ações), classes e textos. Mudou lá, mudar aqui.
 *
 * O cadastro e a edição mostram o aviso do grupo Wallet Produtos (AccessGroupNotice) [23/12/2026].
 *
 * [HISTÓRICO]
 * - 2026-12-31: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 2026-12-31: a chave secreta (`service_role`) perde o acesso à tabela; o alerta lê pela RPC get_screening_users (v219).
 * - 2026-12-25: created_by na tabela; save_screening_user grava quem cadastrou (v103).
 * - 2026-12-25: sai o e-mail diário (liga/desliga, dias, buscas, alertas e a coluna Alertas), que passa a ser
 *   só da tela Alertas; inativar o usuário inativa os alertas dele.
 * - 2026-12-23: só fica ativo quem tem cadastro ativo no backoffice; gravação pela Edge Function.
 *
 * Banco (só admin do backoffice, is_current_user_backoffice_admin; execute só para authenticated):
 *   get_screening_users()            -> { ok, users[] }
 *   save_screening_user(p_payload)   -> { ok, id }  payload: { id?, email, name?, role, is_active }
 *                                       (sem sbx_login: o banco mantém o atual)
 * A gravação passa pela Edge Function `manage-backoffice-users` (action save_screening_user), que chama a RPC
 * com a sessão do admin e manda o alerta do grupo Acesso [23/12/2026]; a leitura segue direto na RPC.
 * Erros voltam como código (`{ ok: false, error }`), nunca a mensagem do Postgres.
 *
 * -------------------------------------------------------------------------
 * Tabela screening_users
 * -------------------------------------------------------------------------
 * create table public.screening_users (
 *   id uuid not null default gen_random_uuid(),
 *   email text not null,
 *   name text,
 *   sbx_login text,
 *   role text not null default 'viewer'::text,
 *   is_active boolean not null default true,
 *   granted_by text,
 *   granted_at timestamptz not null default now(),
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,  -- e-mail de quem cadastrou no backoffice; vazio = dado inicial
 *   updated_by text,  -- e-mail de quem alterou por último no backoffice
 *   constraint screening_users_pkey PRIMARY KEY (id),
 *   constraint screening_users_email_check CHECK ((email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text)),
 *   constraint screening_users_role_check CHECK ((role = ANY (ARRAY['viewer'::text, 'manager'::text, 'admin'::text])))
 * );
 *
 * CREATE UNIQUE INDEX screening_users_email_key ON public.screening_users USING btree (lower(email));
 * CREATE UNIQUE INDEX screening_users_sbx_login_key ON public.screening_users USING btree (lower(sbx_login)) WHERE (sbx_login IS NOT NULL);
 * CREATE TRIGGER trg_inactivate_alerts_screening_users AFTER UPDATE OF is_active ON public.screening_users FOR EACH ROW WHEN ((old.is_active AND (NOT new.is_active))) EXECUTE FUNCTION public.inactivate_user_alerts();
 * CREATE TRIGGER trg_updated_at_screening_users BEFORE UPDATE ON public.screening_users FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
 *
 * alter table public.screening_users enable row level security;
 * create policy "Sem_Acesso_Direto" on public.screening_users as restrictive for all to anon, authenticated
 *   using (false)
 *   with check (false);
 *
 * revoke all on table public.screening_users from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * RPC save_screening_user — versão 4 (25/12/2026: grava created_by no cadastro)
 * -------------------------------------------------------------------------
 * O que faz, na ordem:
 *   a) confere se quem chama é admin do backoffice;
 *   b) valida e-mail, perfil e login da Superbid;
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
 *         is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
 *         updated_by = v_admin
 *       where id = (p_payload->>'id')::uuid
 *       returning id into v_id;
 *       if v_id is null then
 *         return jsonb_build_object('ok', false, 'error', 'not_found');
 *       end if;
 *     else
 *       insert into public.screening_users (email, name, sbx_login, role, is_active, granted_by, created_by, updated_by)
 *       values (v_email, nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''), v_login, v_role,
 *               coalesce((p_payload->>'is_active')::boolean, true), v_admin, v_admin, v_admin)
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
 * -------------------------------------------------------------------------
 * RPC get_screening_users — versão 2 (25/12/2026: sem os campos do e-mail diário e sem as buscas)
 * -------------------------------------------------------------------------
 * create or replace function public.get_screening_users()
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * begin
 *   if not public.is_current_user_backoffice_admin() then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   return jsonb_build_object('ok', true, 'users', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *       'id', u.id, 'email', u.email, 'name', u.name, 'sbx_login', u.sbx_login, 'role', u.role,
 *       'is_active', u.is_active, 'granted_by', u.granted_by, 'granted_at', u.granted_at,
 *       'updated_at', u.updated_at, 'updated_by', u.updated_by) order by lower(u.email))
 *     from public.screening_users u), '[]'::jsonb));
 * end;
 * $function$;
 *
 * Gatilho trg_inactivate_alerts_screening_users (inactivate_user_alerts): SQL em backoffice.users.lazy.tsx.
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_backoffice_users_data (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_backoffice_users_data()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *   v_result JSONB;
 *   v_actor RECORD;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *       RETURN jsonb_build_object('error', 'forbidden');
 *   END IF;
 *
 *   SELECT jsonb_build_object(
 *     'users', (
 *       SELECT COALESCE(jsonb_agg(row_to_json(bu)), '[]'::jsonb)
 *       FROM (SELECT * FROM backoffice_users ORDER BY created_at DESC) bu
 *     ),
 *     'domains', (
 *       SELECT COALESCE(jsonb_agg(d.domain), '[]'::jsonb)
 *       FROM allowed_email_domains d WHERE d.is_active = true
 *     ),
 *     'partners', (
 *       SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)), '[]'::jsonb)
 *       FROM partners p
 *     ),
 *     'products', (
 *       SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name)), '[]'::jsonb)
 *       FROM product_types pt
 *     )
 *   ) INTO v_result;
 *
 *   RETURN v_result;
 * END;
 * $function$;
 * revoke execute on function public.get_backoffice_users_data() from public, anon, service_role;
 * grant execute on function public.get_backoffice_users_data() to authenticated;
 * comment on function public.get_backoffice_users_data() is 'Backoffice: Usuários — usuários do backoffice e listas de apoio (parceiros, produtos). Só admin.';
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, RefreshCw, ShieldCheck, ToggleLeft, ToggleRight, UserRound, UserX } from "lucide-react";
import { toast } from "sonner";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccessGroupNotice } from "@/components/backoffice/AccessGroupNotice";
import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  getScreeningUsers,
  ROLE_LABELS,
  saveScreeningUser,
  type ScreeningRole,
  type ScreeningUser,
} from "@/features/screening/screening-api";

export const Route = createLazyFileRoute("/backoffice/screening-users")({
  component: ScreeningUsersPage,
});

// =========================================================================
// [1] TIPOS
// =========================================================================

type Draft = {
  id?: string;
  email: string;
  name: string;
  role: ScreeningRole;
  is_active: boolean;
};

const toDraft = (u: ScreeningUser): Draft => ({
  id: u.id, email: u.email, name: u.name ?? "", role: u.role, is_active: u.is_active,
});

/** Usuário do backoffice, só com o que esta tela usa (o e-mail em minúsculas). */
type BackofficePerson = { email: string; name: string; is_active: boolean };

const ROLE_BADGE: Record<ScreeningRole, string> = {
  admin: "bg-accent text-foreground font-medium",
  manager: "bg-accent text-foreground font-medium",
  viewer: "bg-accent text-muted-foreground font-normal",
};

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const isEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);

/** O mesmo motivo que o banco devolve em backoffice_user_required, separado em sem cadastro e inativo. */
const noBackofficeAccess = (person: BackofficePerson | undefined) =>
  person
    ? "Esta pessoa está inativa no backoffice. Ative-a primeiro em Usuários do backoffice."
    : "Esta pessoa não tem acesso ao backoffice. Cadastre-a primeiro em Usuários do backoffice.";

/** Payload do save (sem os campos só de leitura; sem sbx_login, que o banco mantém). */
const toPayload = (d: Draft): Partial<ScreeningUser> => ({
  ...(d.id ? { id: d.id } : {}),
  email: d.email, name: d.name, role: d.role, is_active: d.is_active,
});

// =========================================================================
// [2] TELA
// =========================================================================

function ScreeningUsersPage() {
  const [users, setUsers] = useState<ScreeningUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  /** Usuários do backoffice, para achar o nome pelo e-mail. null = não carregou (só o banco confere). */
  const [people, setPeople] = useState<BackofficePerson[] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setUsers(await getScreeningUsers());
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPeople = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_backoffice_users_data");
    const list = (data as { users?: BackofficePerson[] } | null)?.users;
    setPeople(error || !list ? null : list.map((u) => ({ email: normalizeEmail(u.email), name: u.name ?? "", is_active: u.is_active })));
  }, []);

  useEffect(() => {
    void load();
    void loadPeople();
  }, [load, loadPeople]);

  const findPerson = (email: string) => people?.find((p) => p.email === normalizeEmail(email));

  /** Nome mostrado (campo bloqueado): o do backoffice, só para quem tem cadastro ativo lá. */
  const shownName = (d: Draft) => {
    if (!people) return d.name;
    const person = findPerson(d.email);
    return person?.is_active ? person.name : "";
  };

  /** Motivo de não poder ficar ativo no Screening, ou null (inativo pode ser salvo sem cadastro). */
  const accessError = (d: Draft) => {
    if (!d.is_active || !isEmail(normalizeEmail(d.email))) return null;
    if (!people) return d.id ? null : "Não foi possível conferir o acesso ao backoffice. Clique em Atualizar e tente de novo.";
    const person = findPerson(d.email);
    return person?.is_active ? null : noBackofficeAccess(person);
  };

  /** Ao sair do campo E-mail. */
  const checkEmail = (d: Draft) => {
    const message = accessError(d);
    if (message) toast.error(message);
  };

  const open = (d: Draft) => setDraft(d);

  /** Cadastra ou edita (payload com id = edição). Erro: toast, e o painel não fecha. */
  const save = async (d: Draft, fromDialog: boolean) => {
    const invalid = accessError(d);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    setSaving(true);
    try {
      // Sem cadastro ativo no backoffice (só inativo passa aqui), mantém o nome já gravado
      await saveScreeningUser(toPayload({ ...d, name: shownName(d) || d.name }));
      toast.success(d.id ? "Usuário atualizado." : "Usuário cadastrado.");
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
          <h1 className="page-header-title">Usuários do Screening</h1>
          <p className="text-sm text-muted-foreground">Quem acessa a pré-seleção de lotes e com qual cargo.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => open({ email: "", name: "", role: "viewer", is_active: true })}
            className="rounded-none border-border text-xs text-foreground shadow-xs hover:border-primary hover:bg-primary hover:text-primary-foreground"
          >
            <Plus className="mr-2 h-4 w-4" /> Cadastrar Usuário
          </Button>
          <Button size="sm" className="cta-gradient rounded-none border-0 text-xs text-white" onClick={() => { void load(); void loadPeople(); }} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-none border border-border bg-card shadow-xs">
        <div className="overflow-x-auto w-full pb-2">
        <table className="w-full text-xs">
          <thead className="border-b border-border bg-accent text-left text-muted-foreground uppercase tracking-wider text-[10px]">
            <tr>
              <th className="px-3 py-2.5 font-semibold">Usuário</th>
              <th className="px-3 py-2.5 font-semibold">Cargo</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold">Liberado por</th>
              <th className="px-3 py-2.5 text-right font-semibold">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} className="p-6"><div className="animate-pulse space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-4 w-full bg-neutral-200 dark:bg-neutral-800" />)}</div></td></tr>
            ) : users.length === 0 ? (
              <tr><td colSpan={5} className="p-10 text-center text-xs text-muted-foreground">Nenhum usuário cadastrado.</td></tr>
            ) : (
              users.map((u) => {
                return (
                  <tr key={u.id} className="border-b border-border hover:bg-muted transition-colors group">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-medium text-foreground">{u.name || "—"}</div>
                      <div className="text-[11px] text-muted-foreground">{u.email}</div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Select value={u.role} onValueChange={(v) => void save({ ...toDraft(u), role: v as ScreeningRole }, false)} disabled={saving}>
                        <SelectTrigger className={`h-7 w-36 text-[10px] uppercase tracking-wider rounded-none border-none focus:ring-0 shadow-none ${ROLE_BADGE[u.role]}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="rounded-none border-border text-xs">
                          {(["admin", "manager", "viewer"] as const).map((role) => (
                            <SelectItem key={role} value={role} className="rounded-none cursor-pointer text-xs">{ROLE_LABELS[role]}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${u.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                        {u.is_active ? <ShieldCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                        {u.is_active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                      {u.granted_by || "—"}{u.granted_at ? ` · ${new Date(u.granted_at).toLocaleDateString("pt-BR")}` : ""}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" className="rounded-none hover:bg-accent text-foreground font-medium text-xs h-8" onClick={() => open(toDraft(u))}>
                        <GradientIcon icon={Pencil} size={12} className="mr-1" /> Editar
                      </Button>
                      <Button variant="ghost" size="sm" className="rounded-none hover:bg-accent text-foreground font-medium text-xs h-8" disabled={saving} onClick={() => void save({ ...toDraft(u), is_active: !u.is_active }, false)}>
                        {u.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar</>}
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
        title={draft?.id ? "Editar usuário" : "Cadastrar usuário"}
        description="Acesso ao módulo Screening."
        saving={saving}
        submitLabel={draft?.id ? "Salvar" : "Cadastrar"}
        submitDisabled={!draft}
        onSubmit={() => draft && void save(draft, true)}
      >
        {draft && (
          <>
            <AccessGroupNotice area="screening" />
            <FormSheetSection title="Acesso" icon={<UserRound className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label className="text-xs text-foreground">E-mail *</Label>
                <Input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value, name: "" })} onBlur={() => checkEmail(draft)} type="email" className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-foreground">Nome</Label>
                <Input value={shownName(draft)} disabled className="rounded-none border-border text-xs focus-visible:ring-1 focus-visible:ring-foreground" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-foreground">Cargo</Label>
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
          </>
        )}
      </FormSheet>
    </div>
  );
}
