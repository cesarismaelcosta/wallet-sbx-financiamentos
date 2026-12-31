/**
 * ============================================================================
 * @fileoverview Destinatários dos alertas de sistema, por grupo (Backoffice)
 * @path src/routes/backoffice.alerts.lazy.tsx
 *
 * Quem recebe por e-mail os alertas do sistema e de quais grupos: Acesso, Integração, Operação e
 * Segurança. Só admin do backoffice.
 * - Cadastro e edição no painel lateral: nome, e-mail e um ou mais grupos.
 * - "Ver grupos": painel com os alertas de cada grupo (nome, arquivo de origem e quando dispara).
 * - O último destinatário ativo não pode ser inativado nem excluído (o banco também barra).
 *
 * [CATÁLOGO]: grupos e alertas vêm de `supabase/functions/_shared/alert-catalog.ts`, o mesmo arquivo
 * que o envio usa (`_shared/alert.ts`). Alerta novo entra lá e aparece aqui sozinho.
 * [ENVIO]: cada alerta vai para os destinatários ativos do grupo dele; grupo sem ninguém ativo manda
 * para todos os ativos, com um aviso no e-mail.
 *
 * [QUEM CRIOU E ALTEROU] created_by e updated_by guardam o e-mail de quem salvou pela tela. Alerta inativado junto com o
 * usuário (inactivate_user_alerts, SQL em backoffice.users.lazy.tsx) fica com quem inativou o usuário.
 *
 * [HISTÓRICO]
 * - 31/12/2026: a tabela não aceita mais a chave secreta; o envio lê os destinatários por RPC (v224). Nada muda na tela.
 * - 2026-12-25: comentários nas funções que não tinham e volta dos comentários antigos que tinham saído (v107). Nada muda na tela.
 * - 2026-12-25: created_by e updated_by na tabela e nas RPCs de gravação (v103).
 * - 2026-12-23: alertas por grupo (coluna alert_categories), edição e painel dos grupos. Antes, a
 *   coluna alert_category era sempre 'ALL' e todos recebiam tudo.
 *
 * =========================================================================
 * [BANCO] nenhuma tabela é lida direto pela tela; só as RPCs abaixo
 * Migration: 20261217210000_baseline.sql (incorporou a 20261223170000)
 * =========================================================================
 * create table public.notification_alert_recipients (
 *   id uuid not null default gen_random_uuid(),
 *   name text not null,
 *   email text not null,
 *   alert_categories text[] not null,
 *   is_active boolean not null default true,
 *   created_at timestamptz not null default timezone('utc'::text, now()),
 *   updated_at timestamptz not null default timezone('utc'::text, now()),
 *   created_by text,  -- e-mail de quem cadastrou no backoffice; vazio = dado inicial
 *   updated_by text,  -- e-mail de quem alterou por último no backoffice
 *   constraint notification_alert_recipients_pkey PRIMARY KEY (id),
 *   constraint notification_alert_recipients_email_key UNIQUE (email),
 *   constraint notification_alert_recipients_categories_check CHECK (((cardinality(alert_categories) > 0) AND (alert_categories <@ ARRAY['ACCESS'::text, 'INTEGRATION'::text, 'OPERATION'::text, 'SECURITY'::text])))
 * );
 *
 * CREATE INDEX idx_notification_alert_recipients_active ON public.notification_alert_recipients USING btree (is_active) WHERE (is_active = true);
 * CREATE TRIGGER trg_updated_at_notification_alert_recipients BEFORE UPDATE ON public.notification_alert_recipients FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
 *
 * alter table public.notification_alert_recipients enable row level security;
 * create policy "Leitura_Staff" on public.notification_alert_recipients for select to authenticated
 *   using (public.check_user_role(ARRAY['admin'::text, 'manager'::text, 'viewer'::text]));
 *
 * revoke all on table public.notification_alert_recipients from public, anon, authenticated, service_role, db_edge_worker;
 * Ninguém acessa direto, nem a chave secreta. O envio lê os ativos pela RPC get_active_alert_recipients (SQL em
 * supabase/functions/_shared/notification-hydrate-data.ts).
 *
 * Grupos: ACCESS = Acesso, INTEGRATION = Integração, OPERATION = Operação, SECURITY = Segurança.
 *
 * -------------------------------------------------------------------------
 * RPC 1: get_backoffice_alerts — versão 1 (não mudou; as colunas novas saem no resultado)
 * Lista os destinatários, do mais novo ao mais antigo. Quem não é admin recebe [].
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_backoffice_alerts() RETURNS jsonb
 *     LANGUAGE plpgsql SECURITY DEFINER
 *     SET search_path TO 'public', 'pg_temp'
 *     AS $$
 * DECLARE
 *     v_actor RECORD;
 * BEGIN
 *     SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *     IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *         RETURN '[]'::jsonb;
 *     END IF;
 *
 *     RETURN COALESCE((SELECT jsonb_agg(row_to_json(a)) FROM (SELECT * FROM notification_alert_recipients ORDER BY created_at DESC) a), '[]'::jsonb);
 * END;
 * $$;
 *
 * -------------------------------------------------------------------------
 * RPC 2: create_backoffice_alert — versão 3 (25/12/2026: grava created_by e updated_by)
 * Confere o admin, valida nome, e-mail (um só) e grupos e cadastra ativo.
 * Erros: forbidden, invalid_name, invalid_email, invalid_categories, email_in_use.
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.create_backoffice_alert(p_name text, p_email text, p_categories text[])
 *  RETURNS void
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 *   v_name text := btrim(coalesce(p_name, ''));
 *   v_email text := lower(btrim(coalesce(p_email, '')));
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 1 and 120 then
 *     raise exception 'invalid_name';
 *   end if;
 *   if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' or length(v_email) > 200 then
 *     raise exception 'invalid_email';
 *   end if;
 *
 *   begin
 *     insert into public.notification_alert_recipients (name, email, alert_categories, is_active, created_by, updated_by)
 *     values (v_name, v_email, array(select distinct c from unnest(p_categories) c order by c), true,
 *             lower(auth.email()), lower(auth.email()));
 *   exception
 *     when unique_violation then raise exception 'email_in_use';
 *     when check_violation then raise exception 'invalid_categories';
 *   end;
 * end;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * RPC 3: update_backoffice_alert — versão 2 (25/12/2026: grava updated_by)
 * Edita nome, e-mail e grupos, com as mesmas regras do cadastro. Erro a mais: not_found.
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.update_backoffice_alert(p_id uuid, p_name text, p_email text, p_categories text[])
 *  RETURNS void
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 *   v_name text := btrim(coalesce(p_name, ''));
 *   v_email text := lower(btrim(coalesce(p_email, '')));
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 1 and 120 then
 *     raise exception 'invalid_name';
 *   end if;
 *   if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' or length(v_email) > 200 then
 *     raise exception 'invalid_email';
 *   end if;
 *
 *   begin
 *     update public.notification_alert_recipients
 *        set name = v_name,
 *            email = v_email,
 *            alert_categories = array(select distinct c from unnest(p_categories) c order by c),
 *            updated_by = lower(auth.email())
 *      where id = p_id;
 *     if not found then
 *       raise exception 'not_found';
 *     end if;
 *   exception
 *     when unique_violation then raise exception 'email_in_use';
 *     when check_violation then raise exception 'invalid_categories';
 *   end;
 * end;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * RPC 4: toggle_backoffice_alert — versão 3 (25/12/2026: grava updated_by; não inativa o último ativo)
 * Erros: forbidden, last_active_recipient.
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.toggle_backoffice_alert(p_id uuid, p_active boolean)
 *  RETURNS void
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *
 *   -- Uma alteração por vez, para duas pessoas não inativarem os dois últimos juntas
 *   lock table public.notification_alert_recipients in share row exclusive mode;
 *   if p_active is not true and not exists (
 *     select 1 from public.notification_alert_recipients where is_active and id <> p_id
 *   ) then
 *     raise exception 'last_active_recipient';
 *   end if;
 *
 *   update public.notification_alert_recipients
 *      set is_active = coalesce(p_active, false), updated_by = lower(auth.email())
 *    where id = p_id;
 * end;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * RPC 5: delete_backoffice_alert — versão 2 (23/12/2026: não exclui o último ativo)
 * Erros: forbidden, last_active_recipient.
 * -------------------------------------------------------------------------
 * create or replace function public.delete_backoffice_alert(p_id uuid)
 * returns void
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *
 *   lock table public.notification_alert_recipients in share row exclusive mode;
 *   if not exists (
 *     select 1 from public.notification_alert_recipients where is_active and id <> p_id
 *   ) then
 *     raise exception 'last_active_recipient';
 *   end if;
 *
 *   delete from public.notification_alert_recipients where id = p_id;
 * end;
 * $$;
 *
 * Permissão das RPCs: EXECUTE só para authenticated (sem public e sem anon).
 * ============================================================================
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bell, ListChecks, Pencil, Plus, RefreshCw, ToggleLeft, ToggleRight, Trash2, UserCheck, UserRound, UserX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/integrations/auth/AuthContext";
import { ALERT_GROUP_CODES, ALERT_GROUPS, alertsOfGroup, type AlertGroup } from "../../supabase/functions/_shared/alert-catalog";

export const Route = createLazyFileRoute("/backoffice/alerts")({ 
  component: AlertsPage 
});

type AlertRecipientRow = {
  id: string;
  name: string;
  email: string;
  alert_categories: string[];
  is_active: boolean;
  created_at: string;
};

/** Formulário do painel. Com id = edição. */
type Draft = { id?: string; name: string; email: string; categories: AlertGroup[] };

/** Códigos de erro das RPCs → texto. */
const ALERT_ERRORS: Record<string, string> = {
  forbidden: "Só administradores podem alterar os destinatários.",
  invalid_name: "Preencha o nome.",
  invalid_email: "Insira um e-mail válido.",
  invalid_categories: "Escolha pelo menos um grupo.",
  email_in_use: "Este e-mail já está cadastrado.",
  not_found: "Este destinatário não existe mais. Atualize a lista.",
  last_active_recipient: "Este é o último destinatário ativo. Ative ou cadastre outro antes.",
};

/** RPC da tela; lança com o texto do erro (a mensagem do banco não aparece). */
async function callRpc(name: string, args: Record<string, unknown>, fallback: string): Promise<void> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ error: { message: string } | null }>;
  const { error } = await rpc(name, args);
  if (error) throw new Error(ALERT_ERRORS[error.message] || fallback);
}

/** Alertas de um grupo: nome, quando dispara e arquivo. */
function GroupAlerts({ group }: { group: AlertGroup }) {
  return (
    <ul className="divide-y divide-border border border-border">
      {alertsOfGroup(group).map((a) => (
        <li key={a.key} className="space-y-1 p-3">
          <p className="text-xs font-medium text-foreground">{a.name}</p>
          <p className="text-[11px] text-muted-foreground">{a.when}</p>
          <p className="break-all font-mono text-[10px] text-muted-foreground">{a.source}</p>
        </li>
      ))}
    </ul>
  );
}

/** [COMPONENTE PRINCIPAL] Tela Alertas do sistema: lista, cadastra, edita, ativa ou inativa e exclui os destinatários. */
function AlertsPage() {
  const { backofficeUser } = useAuth();
  
  const [recipients, setRecipients] = useState<AlertRecipientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  
  const [draft, setDraft] = useState<Draft | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);

  const isAdmin = backofficeUser?.role === "admin";

  /**
   * Busca os destinatários na RPC get_backoffice_alerts, dos mais recentes para os mais antigos.
   * Quem não é admin recebe a lista vazia do banco.
   */
  async function load() {
    setLoading(true);
    // ✨ [ZERO-TRUST]: Leitura via RPC
    const { data, error } = await supabase.rpc('get_backoffice_alerts');

    if (error) {
      console.error("Erro ao carregar destinatários:", error);
      toast.error("Não foi possível carregar a lista de alertas.");
    } else {
      setRecipients((data || []) as unknown as AlertRecipientRow[]);
    }
    setLoading(false);
  }

  function openDraft(next: Draft) {
    setDraft(next);
  }

  function toggleCategory(group: AlertGroup, checked: boolean) {
    setDraft((d) => d && { ...d, categories: ALERT_GROUP_CODES.filter((g) => (g === group ? checked : d.categories.includes(g))) });
  }

  /** Cadastra ou edita. Erro: toast, e o painel não fecha. */
  async function handleSave(d: Draft) {
    const name = d.name.trim();
    const email = d.email.toLowerCase().trim();
    if (!name || !email) return void toast.error("Preencha o nome e o e-mail.");
    if (!/^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/.test(email)) return void toast.error(ALERT_ERRORS.invalid_email);
    if (!d.categories.length) return void toast.error(ALERT_ERRORS.invalid_categories);

    setIsSaving(true);
    try {
      const args = { p_name: name, p_email: email, p_categories: d.categories };
      if (d.id) await callRpc("update_backoffice_alert", { p_id: d.id, ...args }, "Erro ao salvar destinatário.");
      else await callRpc("create_backoffice_alert", args, "Erro ao cadastrar destinatário.");
      toast.success(d.id ? "Destinatário atualizado." : "Destinatário cadastrado com sucesso!");
      setDraft(null);
      load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setIsSaving(false);
    }
  }

  /** Altera o status (is_active) de um destinatário, interrompendo ou retomando o recebimento dos e-mails de alerta. */
  async function toggleActive(r: AlertRecipientRow) {
    try {
      await callRpc("toggle_backoffice_alert", { p_id: r.id, p_active: !r.is_active }, "Erro ao atualizar status.");
      toast.success(`Destinatário ${!r.is_active ? 'ativado' : 'inativado'}: ${r.name}.`);
      load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    }
  }

  /** Exclui o destinatário de vez (Hard Delete), depois de pedir confirmação. Para só parar o envio, usar "Inativar". */
  async function handleDelete(id: string) {
    if (!confirm("Tem certeza que deseja excluir este destinatário?")) return;
    try {
      await callRpc("delete_backoffice_alert", { p_id: id }, "Erro ao remover destinatário.");
      toast.success("Destinatário removido com sucesso.");
      load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Alertas do Sistema</h1>
          <p className="text-sm text-muted-foreground">Quem recebe cada grupo de alertas por e-mail.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setGroupsOpen(true)} className="rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
            <ListChecks className="mr-2 h-4 w-4" /> Ver grupos
          </Button>
          {isAdmin && (
            <Button variant="outline" size="sm" onClick={() => openDraft({ name: "", email: "", categories: [] })} className="rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
              <Plus className="mr-2 h-4 w-4" /> Cadastrar E-mail
            </Button>
          )}

          <Button size="sm" onClick={load} disabled={loading} className="cta-gradient border-0 rounded-none text-white text-xs">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      <div className="rounded-none border border-border bg-card flex flex-col overflow-hidden shadow-xs">
        <div className="overflow-x-auto w-full pb-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                <th className="px-4 py-2.5 w-[300px]">Destinatário</th>
                <th className="px-4 py-2.5 w-[280px]">Grupos</th>
                <th className="px-4 py-2.5 w-[150px]">Status</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {recipients.length === 0 && !loading && (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-muted-foreground text-xs">
                    Nenhum destinatário de alerta configurado.
                  </td>
                </tr>
              )}
              
              {recipients.map((r) => {
                return (
                  <tr key={r.id} className="border-b border-border hover:bg-muted transition-colors">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-medium text-foreground">{r.name}</div>
                      <div className="text-[11px] text-muted-foreground">{r.email}</div>
                    </td>
                    
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="flex flex-wrap gap-1">
                        {ALERT_GROUP_CODES.filter((g) => r.alert_categories?.includes(g)).map((g) => (
                          <span key={g} className="inline-flex items-center rounded-none bg-accent px-2 py-0.5 text-[10px] font-medium text-foreground uppercase tracking-wider">
                            {ALERT_GROUPS[g].label}
                          </span>
                        ))}
                      </div>
                    </td>
                    
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                          r.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {r.is_active ? <UserCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                        {r.is_active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {isAdmin && (
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openDraft({ id: r.id, name: r.name, email: r.email, categories: ALERT_GROUP_CODES.filter((g) => r.alert_categories?.includes(g)) })} className="h-8 px-2 text-xs rounded-none hover:bg-accent text-foreground font-medium">
                            <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => toggleActive(r)} className="h-8 px-2 text-xs rounded-none hover:bg-accent text-foreground font-medium">
                            {r.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar</>}
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => handleDelete(r.id)} className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 rounded-none">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {/* Cadastro e edição: painel lateral do backoffice (FormSheet) */}
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Configuração"
        title={draft?.id ? "Editar destinatário" : "Novo destinatário"}
        description="Membro da equipe técnica que recebe os alertas dos grupos escolhidos."
        saving={isSaving}
        submitLabel={draft?.id ? "Salvar" : "Cadastrar"}
        submitDisabled={!draft}
        onSubmit={() => draft && void handleSave(draft)}
      >
        {draft && (
          <>
            <FormSheetSection title="Destinatário" icon={<UserRound className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label htmlFor="alert-name" className="text-foreground text-xs">Nome ou setor *</Label>
                <Input
                  id="alert-name"
                  value={draft.name}
                  placeholder="Ex.: Squad DevOps"
                  maxLength={120}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground text-foreground placeholder:text-muted-foreground text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="alert-email" className="text-foreground text-xs">E-mail *</Label>
                <Input
                  id="alert-email"
                  type="email"
                  placeholder="devops@suaempresa.com"
                  maxLength={200}
                  value={draft.email}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  className="rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground text-foreground placeholder:text-muted-foreground text-xs"
                />
              </div>
            </FormSheetSection>
            <FormSheetSection title="Grupos de alerta *" icon={<Bell className="h-3.5 w-3.5" />}>
              {ALERT_GROUP_CODES.map((g) => (
                <div key={g} className="space-y-2">
                  <div className="flex items-start gap-2.5">
                    <Checkbox
                      id={`alert-group-${g}`}
                      checked={draft.categories.includes(g)}
                      onCheckedChange={(checked) => toggleCategory(g, checked === true)}
                      className={`mt-0.5 rounded-none border ${draft.categories.includes(g) ? "border-transparent fill-gradient" : "border-neutral-300 dark:border-neutral-600"}`}
                    />
                    <Label htmlFor={`alert-group-${g}`} className="cursor-pointer space-y-0.5 text-xs font-normal">
                      <span className="block font-medium text-foreground">{ALERT_GROUPS[g].label}</span>
                      <span className="block text-[11px] text-muted-foreground">{ALERT_GROUPS[g].description}</span>
                    </Label>
                  </div>
                  <details className="pl-6">
                    <summary className="cursor-pointer text-[11px] text-foreground underline">Ver os {alertsOfGroup(g).length} alertas</summary>
                    <div className="pt-2"><GroupAlerts group={g} /></div>
                  </details>
                </div>
              ))}
            </FormSheetSection>
          </>
        )}
      </FormSheet>

      {/* O que cada grupo recebe (só leitura) */}
      <FormSheet
        open={groupsOpen}
        onClose={() => setGroupsOpen(false)}
        section="Configuração"
        title="Grupos de alerta"
        description="O que cada grupo recebe, de onde vem e quando dispara."
      >
        {ALERT_GROUP_CODES.map((g) => (
          <FormSheetSection key={g} title={ALERT_GROUPS[g].label} icon={<Bell className="h-3.5 w-3.5" />}>
            <p className="text-[11px] text-muted-foreground">{ALERT_GROUPS[g].description}</p>
            <GroupAlerts group={g} />
          </FormSheetSection>
        ))}
      </FormSheet>
    </div>
  );
}
