/**
 * ============================================================================
 * @fileoverview Gerenciamento de Domínios Permitidos (Backoffice)
 * @path src/routes/backoffice.domains.lazy.tsx
 * 
 * ============================================================================
 * [ARQUITETURA & CLEAN ARCHITECTURE]
 * ============================================================================
 * Tela responsável pelo gerenciamento da Whitelist corporativa (SSO). Define 
 * quais domínios de e-mail (ex: @superbid.net) estão autorizados a realizar 
 * handshake com o Backoffice.
 * 
 * @architecture
 * - Data Fetching: 100% ofuscado via RPCs (Zero-Trust).
 * - Access Control: Apenas usuários com role 'admin' conseguem inserir/alterar.
 * - Segurança de Borda: A validação em si ocorre na `AuthContext` e na Edge Function.
 * 
 * [ENTERPRISE ZERO-TRUST - OBFUSCATION V3]:
 * - Para evitar que invasores mapeiem as regras da Whitelist através do Network Tab (F12),
 *   todas as operações de CRUD da tabela `allowed_email_domains` foram encapsuladas em 
 *   Procedures (RPCs). O frontend atua como um mensageiro cego.
 * 
 * =========================================================================
 * ⚙️ DEPENDÊNCIA DE INFRAESTRUTURA (POSTGRESQL RPCs)
 * =========================================================================
 * Para ofuscar este CRUD, as seguintes Procedures DEVEM existir:
 * 
 * -------------------------------------------------------------------------
 * Tabela allowed_email_domains
 * -------------------------------------------------------------------------
 * create table public.allowed_email_domains (
 *   id uuid not null default gen_random_uuid(),
 *   domain text not null,
 *   is_active boolean default true,
 *   created_at timestamptz not null default timezone('utc'::text, now()),
 *   updated_at timestamptz not null default timezone('utc'::text, now()),
 *   created_by text,  -- e-mail de quem cadastrou no backoffice; vazio = dado inicial
 *   updated_by text,  -- e-mail de quem alterou por último no backoffice
 *   constraint allowed_email_domains_pkey PRIMARY KEY (id)
 * );
 *
 * CREATE UNIQUE INDEX allowed_email_domains_domain_key ON public.allowed_email_domains USING btree (lower(btrim(domain)));
 * CREATE TRIGGER trg_updated_at_allowed_email_domains BEFORE UPDATE ON public.allowed_email_domains FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
 *
 * alter table public.allowed_email_domains enable row level security;
 * create policy "Sem_Acesso_Direto" on public.allowed_email_domains as restrictive for all to anon, authenticated using (false) with check (false);
 *
 * revoke all on table public.allowed_email_domains from public, anon, authenticated, service_role, db_edge_worker;
 * -- ninguém acessa direto, nem a chave secreta: a tela usa as RPCs abaixo, e a Edge Function manage-backoffice-users
 * -- confere o domínio de quem pede acesso pela RPC get_backoffice_access_state (SQL no cabeçalho dela)
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 1: Listagem (só admin)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_backoffice_domains()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *     v_actor RECORD;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *       RETURN '[]'::jsonb;
 *   END IF;
 *
 *   RETURN COALESCE(
 *     (SELECT jsonb_agg(row_to_json(d))
 *      FROM (SELECT id, domain, is_active, created_at, updated_at FROM allowed_email_domains ORDER BY created_at DESC) d),
 *     '[]'::jsonb
 *   );
 * END;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 2: Criação — grava created_by e updated_by. Erros: forbidden, domain_in_use (domínio repetido).
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.create_backoffice_domain(p_domain text)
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
 *   begin
 *     insert into public.allowed_email_domains (domain, is_active, created_by, updated_by)
 *     values (p_domain, true, lower(auth.email()), lower(auth.email()));
 *   exception when unique_violation then
 *     raise exception 'domain_in_use';
 *   end;
 * end;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 3: Ativação/Desativação — grava updated_by. Erro: forbidden.
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.toggle_backoffice_domain(p_id uuid, p_active boolean)
 *  RETURNS void
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public'
 * AS $function$
 * DECLARE
 *   v_actor RECORD;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *       RAISE EXCEPTION 'forbidden';
 *   END IF;
 *
 *   UPDATE allowed_email_domains SET is_active = p_active, updated_at = NOW(), updated_by = lower(auth.email()) WHERE id = p_id;
 * END;
 * $function$;
 *
 * Permissão das RPCs: EXECUTE só para authenticated (sem public, anon e service_role).
 *
 * Histórico:
 * - 31/12/2026: permissões da tabela: ninguém acessa direto, só por RPC (v221). Nada muda na tela.
 * - 25/12/2026: caminho do arquivo corrigido no cabeçalho (v114). Nada muda no funcionamento.
 * - 25/12/2026: created_by e updated_by na tabela e nas RPCs de gravação; SQL das três RPCs igual ao do banco (v103).
 * ============================================================================
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Globe, Loader2, Plus, RefreshCw, UserCheck, UserX, ToggleLeft, ToggleRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/integrations/auth/AuthContext";

export const Route = createLazyFileRoute("/backoffice/domains")({
  component: DominiosPage,
});

type DomainRow = { id: string; domain: string; is_active: boolean; created_at: string; updated_at: string | null; };

function DominiosPage() {
  const { backofficeUser } = useAuth();
  const isAdmin = backofficeUser?.role === 'admin';
  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newDomain, setNewDomain] = useState("");
  const [adding, setAdding] = useState(false);

  async function load() {
    setLoading(true);
    // ✨ [ZERO-TRUST]: Leitura via RPC
    const { data, error } = await supabase.rpc('get_backoffice_domains');

    if (error) {
      console.error("Erro Supabase:", error);
      toast.error(`Erro: ${error.message}`);
    } else {
      setDomains((data as DomainRow[]) || []);
    }
    setLoading(false);
  }

  function openAdd() {
    setNewDomain("");
    setDialogOpen(true);
  }

  async function handleAdd() {
    if (!newDomain.trim()) {
      toast.error("Informe o domínio.");
      return;
    }
    setAdding(true);

    // ✨ [ZERO-TRUST]: Criação via RPC
    const { error } = await supabase.rpc('create_backoffice_domain', {
      p_domain: newDomain.toLowerCase().trim()
    });
    setAdding(false);

    if (error) {
      // Só mensagem amigável (nunca o texto do banco); o painel não fecha
      toast.error(error.message === "domain_in_use" ? "Este domínio já está cadastrado." : "Erro ao adicionar domínio.");
    } else {
      toast.success("Domínio adicionado!");
      setNewDomain("");
      setDialogOpen(false);
      load();
    }
  }

  async function toggleStatus(d: DomainRow) {
    // ✨ [ZERO-TRUST]: Atualização via RPC
    const { error } = await supabase.rpc('toggle_backoffice_domain', {
      p_id: d.id,
      p_active: !d.is_active
    });
      
    if (error) {
      toast.error("Erro ao atualizar status: " + error.message);
    } else {
      toast.success(`Domínio ${!d.is_active ? 'ativado' : 'inativado'} com sucesso.`);
      load();
    }
  }

  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Domínios permitidos</h1>
          <p className="text-sm text-muted-foreground">Gerencie quais domínios de e-mail podem acessar o backoffice.</p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <Button variant="outline" size="sm" onClick={openAdd} className="rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary">
              <Plus className="mr-2 h-4 w-4" /> Adicionar domínio
            </Button>
          )}
          <Button size="sm" className="cta-gradient border-0 rounded-none text-white text-xs" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-none border border-border bg-card shadow-xs">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2.5">Domínio</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Adicionado em</th>
              <th className="w-32 px-3 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} className="p-10 text-center"><Loader2 className="animate-spin mx-auto text-foreground h-5 w-5"/></td></tr>
            ) : domains.length === 0 ? (
              <tr><td colSpan={4} className="p-10 text-center text-muted-foreground text-xs">Nenhum domínio encontrado.</td></tr>
            ) : (
              domains.map((d) => (
                <tr key={d.id} className="border-b border-border hover:bg-muted transition-colors">
                  <td className="px-3 py-2.5 font-medium text-foreground">{d.domain}</td>
                  <td className="px-3 py-2.5">
                    <span className={`inline-flex items-center gap-1.5 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${d.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                      {d.is_active ? <UserCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                      {d.is_active ? "Ativo" : "Inativo"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">{new Date(d.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="px-3 py-2.5 text-right">
                    {isAdmin && (
                      <Button variant="ghost" size="sm" className="h-7 text-xs px-2 rounded-none hover:bg-accent text-foreground font-medium" onClick={() => toggleStatus(d)}>
                        {d.is_active ? (
                          <>
                            <ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar
                          </>
                        ) : (
                          <>
                            <ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar
                          </>
                        )}
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {/* Cadastro: painel lateral do backoffice (FormSheet) */}
      <FormSheet
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        section="Configuração"
        title="Adicionar domínio"
        description="Domínio de e-mail que pode pedir acesso ao backoffice."
        saving={adding}
        submitLabel="Adicionar"
        onSubmit={() => void handleAdd()}
      >
        <FormSheetSection title="Domínio" icon={<Globe className="h-3.5 w-3.5" />}>
          <div className="space-y-1">
            <Label className="text-foreground text-xs">Domínio *</Label>
            <Input
              placeholder="exemplo.com"
              value={newDomain}
              maxLength={253}
              onChange={e => setNewDomain(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !adding) void handleAdd(); }}
              className="rounded-none border-border focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground text-foreground placeholder:text-muted-foreground text-xs"
            />
          </div>
        </FormSheetSection>
      </FormSheet>
    </div>
  );
}