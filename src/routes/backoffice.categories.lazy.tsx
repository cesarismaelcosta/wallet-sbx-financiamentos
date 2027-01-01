/**
 * ============================================================================
 * @fileoverview Categorias: as categorias da Superbid e o nosso produto (Backoffice)
 * @path src/routes/backoffice.categories.lazy.tsx
 *
 * Só admin do backoffice (menu Configuração › Categorias). Grava em category_types: `id` é o código da categoria na
 * Superbid, que vem na oferta, e `product_id` é o nosso produto (product_types). Mesmo desenho da tela Resultados.
 *
 * [PARA QUE SERVE]
 * - Nome: aparece nas listas e nos detalhes de Consultas e Simulações e na tela Rotas (CATEGORY).
 * - Produto: a lista de lotes usa a palavra-chave das rotas das categorias do produto (_shared/offer-query.ts), e a
 *   liberação de usuários marca os parceiros do produto (manage-backoffice-users). Vazio = sem produto.
 *
 * [CATEGORIA NOVA] supabase/functions/_shared/category-types.ts
 * Oferta com código sem cadastro: a visita e a simulação são gravadas sem categoria e sai um alerta
 * (category_unmapped). O código aparece em Pendentes. Ao cadastrar o código aqui, a RPC corrige as que já chegaram; a tela mostra quantas.
 *
 * [ABAS] Cadastrados · Pendentes (códigos que chegaram em ofertas e não estão cadastrados, com o nome que veio e a data
 * em que chegaram). O contador fica azul só quando há pendente. "Nova categoria" só em Cadastrados. Em Pendentes,
 * "Cadastrar" abre o painel com o código e o nome preenchidos. O botão de instruções segue a aba.
 *
 * [QUEM CRIOU E ALTEROU] created_by e updated_by guardam o e-mail de quem salvou pela tela; o da última alteração
 * aparece na edição. Vazio = dado inicial.
 *
 * [REGRAS] O código não muda depois de cadastrado e a categoria não é apagada: visitas, simulações e rotas apontam
 * para ela. `is_active` não é usada por nenhuma tela nem função; por isso não aparece aqui.
 *
 * =========================================================================
 * [BANCO] nenhuma tabela é lida direto pela tela; só as RPCs abaixo
 * Estrutura em supabase/migrations/20261217210000_baseline.sql. Abaixo, o resultado final.
 * =========================================================================
 * -- Tabela
 * create table public.category_types (
 *   id integer not null,
 *   name text not null,
 *   product_id integer,
 *   is_active boolean default true,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,
 *   updated_by text,
 *   constraint category_types_pkey primary key (id),
 *   constraint category_types_product_id_fkey foreign key (product_id) references public.product_types (id)
 * );
 * create index idx_category_types_product_id on public.category_types (product_id);
 *
 * -- Apontam para ela: visit_offers.category_id (on delete set null) e simulation_offers.category_id
 *
 * create trigger trg_updated_at_category_types before update on public.category_types
 *   for each row execute function public.handle_updated_at();
 *
 * comment on column public.category_types.created_by is
 *   'E-mail de quem cadastrou no backoffice. Vazio = dado inicial.';
 * comment on column public.category_types.updated_by is
 *   'E-mail de quem alterou por último no backoffice. Vazio = nunca alterado pela tela.';
 *
 * alter table public.category_types enable row level security;
 * create policy "Leitura_Staff" on public.category_types
 *   for select to authenticated using (check_user_role(array['admin'::text, 'manager'::text, 'viewer'::text]));
 *
 * -- Permissões: só o db_edge_worker lê direto (usada por _shared/category-types.ts), nem a chave secreta do Supabase. A tela lê e
 * -- grava só pelas RPCs.
 * revoke all on table public.category_types from public, anon, authenticated, service_role;
 * grant select on table public.category_types to db_edge_worker;
 *
 * -- 2.1 Leitura da tela (só admin; os demais recebem listas vazias)
 * create or replace function public.get_backoffice_category_types()
 * returns jsonb
 * language plpgsql stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return jsonb_build_object('categories', '[]'::jsonb, 'pending', '[]'::jsonb, 'products', '[]'::jsonb);
 *   end if;
 *
 *   return jsonb_build_object(
 *     'categories', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', c.id, 'name', c.name, 'product_id', c.product_id,
 *         'created_at', c.created_at, 'updated_at', c.updated_at,
 *         'created_by', c.created_by, 'updated_by', c.updated_by
 *       ) order by c.name)
 *         from public.category_types c), '[]'::jsonb),
 *     -- Pendentes: códigos que chegaram em ofertas e não estão cadastrados, com o nome e a data da primeira
 *     'pending', coalesce((
 *       select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'created_at', p.created_at) order by p.created_at desc)
 *         from (
 *           select o.id, coalesce((array_agg(o.name order by o.created_at desc) filter (where o.name <> ''))[1], '') as name,
 *                  min(o.created_at) as created_at
 *             from (
 *               select offer_details ->> 'category_id' as id, left(btrim(coalesce(offer_details ->> 'category', '')), 100) as name, created_at
 *                 from public.visit_offers where category_id is null
 *               union all
 *               select offer_details ->> 'category_id', left(btrim(coalesce(offer_details ->> 'category', '')), 100), created_at
 *                 from public.simulation_offers where category_id is null
 *             ) o
 *            where o.id ~ '^[1-9][0-9]{0,8}$'
 *              and not exists (select 1 from public.category_types c where c.id::text = o.id)
 *            group by o.id
 *         ) p), '[]'::jsonb),
 *     'products', coalesce((
 *       select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
 *         from public.product_types p), '[]'::jsonb)
 *   );
 * end;
 * $$;
 *
 * -- 2.2 Cadastro. p_id = código da categoria na Superbid. Devolve quantas visitas e simulações foram corrigidas:
 * -- as que chegaram com este código e foram gravadas sem categoria (o código fica em offer_details)
 * create or replace function public.create_backoffice_category_type(p_id integer, p_name text, p_product_id integer)
 * returns jsonb
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_name text := btrim(coalesce(p_name, ''));
 *   v_visits integer;
 *   v_simulations integer;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if p_id is null or p_id < 1 then
 *     raise exception 'invalid_id';
 *   end if;
 *   if length(v_name) not between 1 and 100 then
 *     raise exception 'invalid_name';
 *   end if;
 *   if p_product_id is not null and not exists (select 1 from public.product_types where id = p_product_id) then
 *     raise exception 'invalid_product';
 *   end if;
 *
 *   begin
 *     insert into public.category_types (id, name, product_id, created_by, updated_by)
 *     values (p_id, v_name, p_product_id, lower(auth.email()), lower(auth.email()));
 *   exception
 *     when unique_violation then raise exception 'id_in_use';
 *   end;
 *
 *   with changed as (
 *     update public.visit_offers set category_id = p_id
 *      where category_id is null and offer_details ->> 'category_id' = p_id::text
 *     returning visit_id
 *   )
 *   select count(distinct visit_id) into v_visits from changed;
 *   with changed as (
 *     update public.simulation_offers set category_id = p_id
 *      where category_id is null and offer_details ->> 'category_id' = p_id::text
 *     returning simulation_id
 *   )
 *   select count(distinct simulation_id) into v_simulations from changed;
 *
 *   return jsonb_build_object('visits', v_visits, 'simulations', v_simulations);
 * end;
 * $$;
 *
 * -- 2.3 Edição do nome e do produto. O código não muda: visitas, simulações e rotas apontam para ele
 * create or replace function public.update_backoffice_category_type(p_id integer, p_name text, p_product_id integer)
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
 *   if p_product_id is not null and not exists (select 1 from public.product_types where id = p_product_id) then
 *     raise exception 'invalid_product';
 *   end if;
 *
 *   update public.category_types
 *      set name = v_name, product_id = p_product_id, updated_by = lower(auth.email())
 *    where id = p_id;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 * end;
 * $$;
 *
 * revoke all on function public.get_backoffice_category_types() from public, anon;
 * revoke all on function public.create_backoffice_category_type(integer, text, integer) from public, anon;
 * revoke all on function public.update_backoffice_category_type(integer, text, integer) from public, anon;
 * grant execute on function public.get_backoffice_category_types() to authenticated;
 * grant execute on function public.create_backoffice_category_type(integer, text, integer) to authenticated;
 * grant execute on function public.update_backoffice_category_type(integer, text, integer) to authenticated;
 * ============================================================================
 *
 * Histórico:
 * - 31/12/2026: category_types sem acesso direto, nem do funcionário logado nem da chave secreta; o db_edge_worker segue lendo (v227).
 *   Nada muda na tela.
 * - 25/12/2026: o visitante (anon) perde a leitura de category_types, que a política já não deixava usar (v113).
 *   Nada muda na tela.
 * - 25/12/2026: comentários nas funções que não tinham (v107). Nada muda na tela.
 * - 25/12/2026: SQL do cabeçalho mostra o grant select de category_types para o db_edge_worker (v92); comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no lugar das migrations apagadas (v95).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ListChecks, Package, Pencil, Plus, RefreshCw, Tags } from "lucide-react";
import { toast } from "sonner";

import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/integrations/auth/AuthContext";
import { supabase } from "@/integrations/supabase/client";

export const Route = createLazyFileRoute("/backoffice/categories")({
  component: CategoriesPage,
});

type Category = {
  /** Código da categoria na Superbid. */
  id: number;
  name: string;
  product_id: number | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};
type Product = { id: number; name: string };
/** Código que chegou em oferta e não está cadastrado. */
type Pending = { id: string; name: string; created_at: string };
type PageData = { categories: Category[]; pending: Pending[]; products: Product[] };

/** Painel de cadastro e edição. `category` = edição; `pending` = cadastro de uma pendente (código fixo). */
type Draft = { category?: Category; pending?: boolean; id: string; name: string; productId: string };

const TABS = [
  { key: "categories", label: "Cadastrados" },
  { key: "pending", label: "Pendentes" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const EMPTY: PageData = { categories: [], pending: [], products: [] };
const NONE = "none";
const FIELD = "rounded-none border-border text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-1 focus-visible:ring-foreground";
const TRIGGER = "rounded-none border-border text-xs focus:ring-1 focus:ring-foreground";
const OUTLINE = "rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary";
const ROW_BUTTON = "h-8 px-2 text-xs rounded-none hover:bg-accent text-foreground font-medium";

/** Códigos de erro das RPCs → texto. */
const RPC_ERRORS: Record<string, string> = {
  forbidden: "Só administradores podem alterar as categorias.",
  invalid_id: "Preencha o código da Superbid, só com números.",
  invalid_name: "Preencha o nome, com até 100 letras.",
  invalid_product: "Escolha um produto da lista.",
  id_in_use: "Já existe uma categoria com este código.",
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
/**
 * Busca tudo o que a tela mostra, em uma chamada só (RPC get_backoffice_category_types): categorias cadastradas,
 * pendentes e a lista de produtos. Se o banco não devolver nada, a tela abre com as listas vazias.
 */
const fetchPage = async () =>
  (await callRpc<PageData | null>("get_backoffice_category_types", {}, "Não foi possível carregar as categorias.")) ?? EMPTY;

/** Data e hora no padrão do Brasil (dd/mm/aaaa hh:mm), usada em "Chegou em" e em "Alterado em". */
const formatDateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
/** Número com a palavra no singular ou no plural (ex.: "1 visita", "3 visitas"). Usado no aviso de itens corrigidos. */
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
/** Visitas e simulações que tinham chegado com o código antes do cadastro. */
const fixedText = ({ visits, simulations }: { visits: number; simulations: number }) =>
  visits + simulations > 0 ? ` Corrigidas: ${plural(visits, "visita", "visitas")} e ${plural(simulations, "simulação", "simulações")}.` : "";

/**
 * Tela Categorias, com duas abas: "Cadastrados" e "Pendentes" (códigos que chegaram em ofertas e ainda não têm cadastro).
 * Os botões de cadastrar e editar só aparecem para admin; a RPC confere a permissão de novo.
 * Ao cadastrar, o banco corrige as visitas e simulações que já tinham chegado com o código; o aviso diz quantas foram.
 */
function CategoriesPage() {
  const { backofficeUser } = useAuth();
  const isAdmin = backofficeUser?.role?.toLowerCase() === "admin";

  const [data, setData] = useState<PageData>(EMPTY);
  const [tab, setTab] = useState<TabKey>("categories");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchPage());
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const productName = (id: number | null) => data.products.find((p) => p.id === id)?.name ?? "—";

  async function handleSave(d: Draft) {
    const id = d.id.trim();
    // Até 9 dígitos: cabe no integer do banco
    if (!/^[1-9]\d{0,8}$/.test(id)) return void toast.error(RPC_ERRORS.invalid_id);
    if (!d.name.trim()) return void toast.error(RPC_ERRORS.invalid_name);
    const args = { p_id: Number(id), p_name: d.name.trim(), p_product_id: d.productId === NONE ? null : Number(d.productId) };
    setSaving(true);
    try {
      if (d.category) {
        await callRpc("update_backoffice_category_type", args, "Erro ao salvar a categoria.");
        toast.success("Categoria atualizada.");
      } else {
        const fixed = await callRpc<{ visits: number; simulations: number }>("create_backoffice_category_type", args, "Erro ao cadastrar a categoria.");
        toast.success(`Categoria cadastrada.${fixedText(fixed)}`);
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
          <h1 className="page-header-title">Categorias</h1>
          <p className="text-sm text-muted-foreground">As categorias da Superbid e o nosso produto para cada uma.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setGuideOpen(true)} className={OUTLINE}>
            <ListChecks className="mr-2 h-4 w-4" /> Como cadastrar
          </Button>
          {isAdmin && tab === "categories" && (
            <Button variant="outline" size="sm" onClick={() => setDraft({ id: "", name: "", productId: NONE })} className={OUTLINE}>
              <Plus className="mr-2 h-4 w-4" /> Nova categoria
            </Button>
          )}
          <Button size="sm" onClick={() => void load()} disabled={loading} className="cta-gradient border-0 rounded-none text-white text-xs">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      {/* Abas: mesmo desenho de Bancos e Resultados; contador azul só quando há categoria pendente */}
      <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-3 py-3 text-xs transition-colors ${
              tab === t.key ? "border-brand-accent font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {/* Antes de carregar: só o nome (piscando), sem "0" */}
            <span className={data === EMPTY ? "animate-pulse" : ""}>{t.label}</span>
            {data !== EMPTY && (
              <Badge variant={t.key === "pending" && data.pending.length > 0 ? "default" : "secondary"} className="min-w-6 justify-center px-2 text-[10px]">
                {data[t.key].length.toLocaleString("pt-BR")}
              </Badge>
            )}
          </button>
        ))}
      </div>

      {/* Pendentes: códigos que chegaram em ofertas e ainda não estão cadastrados */}
      {tab === "pending" && (
        <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
          <div className="w-full overflow-x-auto pb-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Código</th>
                  <th className="min-w-[240px] px-4 py-2.5">Categoria</th>
                  <th className="px-4 py-2.5">Chegou em</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.pending.length === 0 && !loading && (
                  <tr><td colSpan={4} className="p-8 text-center text-xs text-muted-foreground">Nenhuma categoria pendente.</td></tr>
                )}
                {data.pending.map((p) => (
                  <tr key={p.id} className="border-b border-border transition-colors hover:bg-muted">
                    <td className="px-4 py-2.5 text-foreground">{p.id}</td>
                    <td className="px-4 py-2.5 font-medium text-foreground [overflow-wrap:anywhere]">{p.name || "—"}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{formatDateTime(p.created_at)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {isAdmin && (
                        <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => setDraft({ pending: true, id: p.id, name: p.name, productId: NONE })}>
                          <Plus className="mr-1 h-3.5 w-3.5" /> Cadastrar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "categories" && (
        <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
          <div className="w-full overflow-x-auto pb-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Código</th>
                  <th className="min-w-[240px] px-4 py-2.5">Categoria</th>
                  <th className="px-4 py-2.5">Produto</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.categories.length === 0 && !loading && (
                  <tr><td colSpan={4} className="p-8 text-center text-xs text-muted-foreground">Nenhuma categoria cadastrada.</td></tr>
                )}
                {data.categories.map((c) => (
                  <tr key={c.id} className="border-b border-border transition-colors hover:bg-muted">
                    <td className="px-4 py-2.5 text-foreground">{c.id}</td>
                    <td className="px-4 py-2.5 font-medium text-foreground [overflow-wrap:anywhere]">{c.name}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{productName(c.product_id)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className={ROW_BUTTON}
                          onClick={() => setDraft({ category: c, id: String(c.id), name: c.name, productId: c.product_id === null ? NONE : String(c.product_id) })}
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
      )}

      {/* Instruções da aba aberta (só leitura) */}
      <FormSheet open={guideOpen} onClose={() => setGuideOpen(false)} section="Configuração" title="Como cadastrar" description="Passo a passo desta aba.">
        {tab === "categories" && (
          <>
            <FormSheetSection title="1. Cadastrar" icon={<Plus className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Nova categoria" e preencha o código e o nome. O código tem que ser o mesmo da categoria na Superbid (sbX), que vem na oferta; com outro número, a categoria não é reconhecida. O código não muda depois.</p>
            </FormSheetSection>
            <FormSheetSection title="2. Produto" icon={<Package className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Escolha o nosso produto ou deixe "Sem produto". Ele vale para a busca de lotes do produto e para os parceiros marcados ao liberar um usuário.</p>
            </FormSheetSection>
            <FormSheetSection title="3. Alterar" icon={<Pencil className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Editar" para trocar o nome ou o produto. O nome novo aparece também nas visitas e simulações antigas.</p>
            </FormSheetSection>
          </>
        )}
        {tab === "pending" && (
          <>
            <FormSheetSection title="O que é uma pendente" icon={<ListChecks className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">É uma categoria da Superbid que chegou em uma oferta e ainda não está cadastrada. A visita e a simulação são gravadas sem categoria e sai um alerta por e-mail.</p>
            </FormSheetSection>
            <FormSheetSection title="Cadastrar" icon={<Plus className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Cadastrar" na linha. O código e o nome já vêm preenchidos; escolha o nosso produto e salve. As visitas e simulações que já chegaram com esse código são corrigidas na hora.</p>
            </FormSheetSection>
          </>
        )}
      </FormSheet>

      {/* Cadastro e edição */}
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Configuração"
        title={draft?.category ? "Editar categoria" : "Nova categoria"}
        description="A categoria da Superbid e o nosso produto para ela."
        saving={saving}
        submitLabel={draft?.category ? "Salvar" : "Cadastrar"}
        onSubmit={() => draft && void handleSave(draft)}
      >
        {draft && (
          <>
            <FormSheetSection title="1. Categoria da Superbid" icon={<Tags className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label htmlFor="category-id" className="text-xs text-foreground">Código *</Label>
                <Input
                  id="category-id"
                  inputMode="numeric"
                  maxLength={9}
                  value={draft.id}
                  disabled={!!draft.category || draft.pending}
                  placeholder="Ex.: 10"
                  onChange={(e) => setDraft({ ...draft, id: e.target.value })}
                  className={FIELD}
                />
                <p className="text-[11px] text-muted-foreground">
                  {draft.category
                    ? "O código não muda depois de cadastrado, porque as visitas, as simulações e as rotas apontam para ele."
                    : draft.pending
                      ? "É o código da Superbid (sbX), que veio na oferta."
                      : "O mesmo código da categoria na Superbid (sbX)."}
                </p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="category-name" className="text-xs text-foreground">Nome *</Label>
                <Input
                  id="category-name"
                  maxLength={100}
                  value={draft.name}
                  placeholder="Ex.: Carros & Motos"
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className={FIELD}
                />
              </div>
            </FormSheetSection>
            <FormSheetSection title="2. Nosso produto" icon={<Package className="h-3.5 w-3.5" />}>
              <Select value={draft.productId} onValueChange={(v) => setDraft({ ...draft, productId: v })}>
                <SelectTrigger aria-label="Nosso produto" className={TRIGGER}><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-none border-border">
                  <SelectItem value={NONE} className="rounded-none text-xs">Sem produto</SelectItem>
                  {data.products.map((p) => <SelectItem key={p.id} value={String(p.id)} className="rounded-none text-xs">{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                {draft.category
                  ? "Trocar o produto muda a busca de lotes do produto e os parceiros marcados ao liberar um usuário. As visitas e simulações antigas ficam como estão."
                  : "Vale para a busca de lotes do produto e para os parceiros marcados ao liberar um usuário."}
              </p>
              {draft.category && (
                <p className="text-[11px] text-muted-foreground">Alterado em {formatDateTime(draft.category.updated_at)}{draft.category.updated_by ? ` por ${draft.category.updated_by}` : ""}</p>
              )}
            </FormSheetSection>
          </>
        )}
      </FormSheet>
    </div>
  );
}
