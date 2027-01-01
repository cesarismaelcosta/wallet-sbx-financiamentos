/**
 * ============================================================================
 * @fileoverview Produtos: os nossos produtos (Backoffice)
 * @path src/routes/backoffice.products.lazy.tsx
 *
 * Só admin do backoffice (menu Configuração › Produtos). Grava em product_types: `id` é o nosso código do produto e
 * `name` é o nome que aparece no backoffice (Dashboard, Consultas, Simulações, Usuários, Rotas e Categorias).
 *
 * [REGRAS] O código é dado pelo sistema (próximo número), não muda e o produto não é apagado: simulações, categorias
 * e o código do site apontam para ele. O nome não se repete. Cadastrar aqui não cria a jornada no site.
 *
 * [QUEM CRIOU E ALTEROU] created_by e updated_by guardam o e-mail de quem salvou pela tela; o da última alteração
 * aparece na edição. Vazio = dado inicial.
 *
 * =========================================================================
 * [BANCO] nenhuma tabela é lida direto pela tela; só as RPCs abaixo
 * Estrutura em supabase/migrations/20261217210000_baseline.sql. Abaixo, o resultado final.
 * =========================================================================
 * -- Tabela
 * create table public.product_types (
 *   id integer not null,
 *   name text not null,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,
 *   updated_by text,
 *   constraint product_types_pkey primary key (id),
 *   constraint product_types_name_key unique (name)
 * );
 *
 * -- Apontam para ela: category_types, simulations, simulation_consents e visit_updates (product_id)
 *
 * create trigger trg_updated_at_product_types before update on public.product_types
 *   for each row execute function public.handle_updated_at();
 *
 * comment on column public.product_types.created_by is
 *   'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';
 * comment on column public.product_types.updated_by is
 *   'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';
 *
 * alter table public.product_types enable row level security;
 * create policy "Leitura_Staff" on public.product_types
 *   for select to authenticated using (check_user_role(array['admin'::text, 'manager'::text, 'viewer'::text]));
 *
 * -- Permissões: ninguém acessa direto, nem a chave secreta do Supabase. Leitura e gravação só por função do banco.
 * revoke all on table public.product_types from public, anon, authenticated, service_role;
 *
 * -- 2.1 Leitura da tela (só admin; os demais recebem lista vazia)
 * create or replace function public.get_backoffice_product_types()
 * returns jsonb
 * language plpgsql stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return '[]'::jsonb;
 *   end if;
 *
 *   return coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *       'id', p.id, 'name', p.name, 'created_at', p.created_at, 'updated_at', p.updated_at,
 *       'created_by', p.created_by, 'updated_by', p.updated_by
 *     ) order by p.id)
 *       from public.product_types p), '[]'::jsonb);
 * end;
 * $$;
 *
 * -- 2.2 Cadastro. O código é o próximo número. Devolve o código
 * create or replace function public.create_backoffice_product_type(p_name text)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_id integer;
 *   v_name text := btrim(coalesce(p_name, ''));
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 1 and 100 then
 *     raise exception 'invalid_name';
 *   end if;
 *
 *   -- Um cadastro por vez
 *   lock table public.product_types in share row exclusive mode;
 *   select coalesce(max(id), 0) + 1 into v_id from public.product_types;
 *
 *   begin
 *     insert into public.product_types (id, name, created_by, updated_by)
 *     values (v_id, v_name, lower(auth.email()), lower(auth.email()));
 *   exception
 *     when unique_violation then raise exception 'name_in_use';
 *   end;
 *   return v_id;
 * end;
 * $$;
 *
 * -- 2.3 Edição do nome. O código não muda: simulações, categorias e o código do site apontam para ele
 * create or replace function public.update_backoffice_product_type(p_id integer, p_name text)
 * returns void
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_name text := btrim(coalesce(p_name, ''));
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 1 and 100 then
 *     raise exception 'invalid_name';
 *   end if;
 *
 *   begin
 *     update public.product_types set name = v_name, updated_by = lower(auth.email()) where id = p_id;
 *   exception
 *     when unique_violation then raise exception 'name_in_use';
 *   end;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 * end;
 * $$;
 *
 * revoke all on function public.get_backoffice_product_types() from public, anon;
 * revoke all on function public.create_backoffice_product_type(text) from public, anon;
 * revoke all on function public.update_backoffice_product_type(integer, text) from public, anon;
 * grant execute on function public.get_backoffice_product_types() to authenticated;
 * grant execute on function public.create_backoffice_product_type(text) to authenticated;
 * grant execute on function public.update_backoffice_product_type(integer, text) to authenticated;
 * ============================================================================
 *
 * Histórico:
 * - 31/12/2026: product_types sem acesso direto, nem do funcionário logado nem da chave secreta (v227). Nada muda na tela.
 * - 25/12/2026: o visitante (anon) perde a leitura de product_types e da sequência dela, que a política já não deixava
 *   usar (v113). Nada muda na tela.
 * - 25/12/2026: comentários nas funções que não tinham (v107). Nada muda na tela.
 * - 25/12/2026: comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no lugar das migrations apagadas (v95).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ListChecks, Package, Pencil, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/integrations/auth/AuthContext";
import { supabase } from "@/integrations/supabase/client";

export const Route = createLazyFileRoute("/backoffice/products")({
  component: ProductsPage,
});

type Product = {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

/** Painel de cadastro e edição. `product` = edição. */
type Draft = { product?: Product; name: string };

const FIELD = "rounded-none border-border text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-1 focus-visible:ring-foreground";
const OUTLINE = "rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary";
const ROW_BUTTON = "h-8 px-2 text-xs rounded-none hover:bg-accent text-foreground font-medium";

/** Códigos de erro das RPCs → texto. */
const RPC_ERRORS: Record<string, string> = {
  forbidden: "Só administradores podem alterar os produtos.",
  invalid_name: "Preencha o nome, com até 100 letras.",
  name_in_use: "Já existe um produto com este nome.",
  not_found: "O registro não existe mais. Atualize a lista.",
};

/** RPC da tela; lança com o texto do erro (a mensagem do banco não aparece). */
async function callRpc<T = void>(name: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc(name, args);
  if (error) throw new Error(RPC_ERRORS[error.message] || fallback);
  return data as T;
}
/** Busca os produtos na RPC get_backoffice_product_types. Se o banco não devolver nada, a lista fica vazia. */
const fetchProducts = async () =>
  (await callRpc<Product[] | null>("get_backoffice_product_types", {}, "Não foi possível carregar os produtos.")) ?? [];

/** Data e hora no padrão do Brasil (dd/mm/aaaa hh:mm), usada em "Alterado em", no painel de edição. */
const formatDateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/**
 * Tela Produtos: cadastra um produto ou muda o nome de um que já existe. O código é dado pelo sistema.
 * Os botões só aparecem para admin; a RPC confere a permissão de novo.
 */
function ProductsPage() {
  const { backofficeUser } = useAuth();
  const isAdmin = backofficeUser?.role?.toLowerCase() === "admin";

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProducts(await fetchProducts());
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function handleSave(d: Draft) {
    const name = d.name.trim();
    if (!name) return void toast.error(RPC_ERRORS.invalid_name);
    setSaving(true);
    try {
      if (d.product) {
        await callRpc("update_backoffice_product_type", { p_id: d.product.id, p_name: name }, "Erro ao salvar o produto.");
        toast.success("Produto atualizado.");
      } else {
        await callRpc("create_backoffice_product_type", { p_name: name }, "Erro ao cadastrar o produto.");
        toast.success("Produto cadastrado.");
      }
      setDraft(null);
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Produtos</h1>
          <p className="text-sm text-muted-foreground">Os nossos produtos.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setGuideOpen(true)} className={OUTLINE}>
            <ListChecks className="mr-2 h-4 w-4" /> Como cadastrar
          </Button>
          {isAdmin && (
            <Button variant="outline" size="sm" onClick={() => setDraft({ name: "" })} className={OUTLINE}>
              <Plus className="mr-2 h-4 w-4" /> Novo produto
            </Button>
          )}
          <Button size="sm" onClick={() => void load()} disabled={loading} className="cta-gradient border-0 rounded-none text-white text-xs">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
        <div className="w-full overflow-x-auto pb-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2.5">Código</th>
                <th className="min-w-[240px] px-4 py-2.5">Produto</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {products.length === 0 && !loading && (
                <tr><td colSpan={3} className="p-8 text-center text-xs text-muted-foreground">Nenhum produto cadastrado.</td></tr>
              )}
              {products.map((p) => (
                <tr key={p.id} className="border-b border-border transition-colors hover:bg-muted">
                  <td className="px-4 py-2.5 text-foreground">{p.id}</td>
                  <td className="px-4 py-2.5 font-medium text-foreground [overflow-wrap:anywhere]">{p.name}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    {isAdmin && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className={ROW_BUTTON}
                        onClick={() => setDraft({ product: p, name: p.name })}
                      >
                        <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Instruções (só leitura) */}
      <FormSheet open={guideOpen} onClose={() => setGuideOpen(false)} section="Configuração" title="Como cadastrar" description="Passo a passo desta tela.">
        <FormSheetSection title="1. Cadastrar" icon={<Plus className="h-3.5 w-3.5" />}>
          <p className="text-muted-foreground">Clique em "Novo produto" e preencha o nome. O código é dado pelo sistema e não muda depois.</p>
        </FormSheetSection>
        <FormSheetSection title="2. Alterar" icon={<Pencil className="h-3.5 w-3.5" />}>
          <p className="text-muted-foreground">Clique em "Editar" para trocar o nome. O nome novo aparece também nas simulações antigas.</p>
        </FormSheetSection>
        <FormSheetSection title="3. Depois do cadastro" icon={<Package className="h-3.5 w-3.5" />}>
          <p className="text-muted-foreground">Ligue o produto às categorias em Configuração › Categorias. O cadastro não cria a jornada no site.</p>
        </FormSheetSection>
      </FormSheet>

      {/* Cadastro e edição */}
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Configuração"
        title={draft?.product ? "Editar produto" : "Novo produto"}
        description="O nosso produto."
        saving={saving}
        submitLabel={draft?.product ? "Salvar" : "Cadastrar"}
        onSubmit={() => draft && void handleSave(draft)}
      >
        {draft && (
          <FormSheetSection title="Produto" icon={<Package className="h-3.5 w-3.5" />}>
            {draft.product && (
              <div className="space-y-1">
                <Label htmlFor="product-id" className="text-xs text-foreground">Código</Label>
                <Input id="product-id" value={draft.product.id} disabled className={FIELD} />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="product-name" className="text-xs text-foreground">Nome *</Label>
              <Input
                id="product-name"
                maxLength={100}
                value={draft.name}
                placeholder="Ex.: Fin. Carros"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className={FIELD}
              />
            </div>
            {draft.product && (
              <p className="text-[11px] text-muted-foreground">Alterado em {formatDateTime(draft.product.updated_at)}{draft.product.updated_by ? ` por ${draft.product.updated_by}` : ""}</p>
            )}
          </FormSheetSection>
        )}
      </FormSheet>
    </div>
  );
}
