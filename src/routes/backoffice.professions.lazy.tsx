/**
 * ============================================================================
 * @fileoverview Profissões: a lista da CBO e as cadastradas à mão, sugeridas no Car Equity (Backoffice)
 * @path src/routes/backoffice.professions.lazy.tsx
 *
 * Só admin do backoffice (menu Configuração › Profissões). Grava em profession_types. Mesmo desenho das telas Bancos e
 * Categorias.
 *
 * [PARA QUE SERVE] Sugestões do campo Profissão do passo "Sua renda" do Car Equity (`ProfessionInput.tsx`), lidas pela
 * Edge Function `profession-query`. O cliente pode escrever outra: o texto dele vai para a FlowCredi e não entra
 * aqui. O código da CBO fica só no nosso banco.
 *
 * [ORIGEM] CBO, a Classificação Brasileira de Ocupações, do Ministério do Trabalho: dois arquivos CSV (ocupações e
 * sinônimos), sem API. O que a CBO não tem (Do lar, Aposentado, Estudante…) é cadastrado à mão.
 * O botão "Sobre a lista" mostra a origem, a versão em uso e a frequência sugerida de atualização.
 *
 * [VERSÃO] cbo_version é a data do arquivo ("Atualizado em", no site do Ministério), informada por quem importa. A
 * versão em uso é a maior data da tabela.
 *
 * [ABAS] Ativas · Cadastradas à mão (ativas e inativas) · Inativas, com busca por nome, sinônimo ou código.
 *
 * [IMPORTAR CBO] Os arquivos são lidos no navegador (`src/lib/cbo-csv.ts`). "Conferir" chama a RPC sem gravar e mostra
 * o que muda; "Importar" chama de novo, gravando. Nada é apagado:
 * - ocupação nova: entra ativa; a que já existe recebe o nome e os sinônimos do arquivo;
 * - cadastrada à mão com o mesmo nome (ou com ele num sinônimo): vira a da CBO, em vez de repetir;
 * - saiu da CBO: fica inativa e sem cbo_version; se voltar num arquivo seguinte, volta ativa;
 * - inativada à mão: continua inativa.
 *
 * [QUEM CRIOU E ALTEROU] created_by e updated_by guardam o e-mail de quem salvou pela tela; o da última alteração
 * aparece na edição, com o do cadastro. seed = carga inicial (supabase/seed_professions.sql).
 * is_manual marca a que foi inserida por fora da CBO, e não muda se ela entrar na CBO depois.
 *
 * =========================================================================
 * [BANCO] nenhuma tabela é lida direto pela tela; só as RPCs abaixo
 * Estrutura em supabase/migrations/20261217210000_baseline.sql. Abaixo, o resultado final. A RPC da jornada
 * (get_profession_types) está em supabase/functions/profession-query/index.ts.
 * =========================================================================
 * -- Tabela
 * create table public.profession_types (
 *   id integer not null generated always as identity,
 *   cbo_code text,
 *   name text not null,
 *   synonyms text[] not null default '{}',
 *   is_manual boolean not null default false,
 *   is_featured boolean not null default false,
 *   is_active boolean not null default true,
 *   cbo_version date,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,
 *   updated_by text,
 *   constraint profession_types_pkey primary key (id),
 *   constraint profession_types_cbo_code_key unique (cbo_code),
 *   constraint profession_types_cbo_code_check check (cbo_code ~ '^[0-9]{6}$')
 * );
 *
 * create trigger trg_updated_at_profession_types before update on public.profession_types
 *   for each row execute function public.handle_updated_at();
 *
 * comment on column public.profession_types.cbo_code is
 *   'Código da CBO (6 números). Vazio = cadastrada à mão.';
 * comment on column public.profession_types.synonyms is
 *   'Outros nomes da mesma profissão: a busca do campo Profissão também procura neles.';
 * comment on column public.profession_types.is_manual is
 *   'Inserida por fora da lista da CBO: pela tela ou na carga inicial. Continua verdadeira se a profissão entrar na CBO depois.';
 * comment on column public.profession_types.is_featured is
 *   'Aparece primeiro nas sugestões do campo Profissão.';
 * comment on column public.profession_types.cbo_version is
 *   'Data do arquivo do Ministério na última importação em que a profissão estava. Vazio = cadastrada à mão ou saiu da CBO.';
 * comment on column public.profession_types.created_by is
 *   'E-mail de quem cadastrou no backoffice. seed = carga inicial.';
 * comment on column public.profession_types.updated_by is
 *   'E-mail de quem alterou por último no backoffice. seed = carga inicial, nunca alterada pela tela.';
 *
 * -- Ninguém lê nem grava direto: nem o site, nem o usuário das Edge Functions (db_edge_worker não tem permissão nela)
 * alter table public.profession_types enable row level security;
 * create policy "Sem_Acesso_Direto" on public.profession_types as restrictive
 *   for all to anon, authenticated using (false) with check (false);
 * revoke all on public.profession_types from anon, authenticated, service_role;
 *
 * create or replace function public.get_backoffice_profession_types()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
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
 *   -- cbo_version: a data do arquivo do Ministério na última importação
 *   return jsonb_build_object(
 *     'cbo_version', (select max(p.cbo_version) from public.profession_types p),
 *     'professions', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', p.id, 'cbo_code', p.cbo_code, 'name', p.name, 'synonyms', p.synonyms, 'is_manual', p.is_manual,
 *         'is_featured', p.is_featured, 'is_active', p.is_active, 'cbo_version', p.cbo_version, 'created_at', p.created_at, 'updated_at', p.updated_at,
 *         'created_by', p.created_by, 'updated_by', p.updated_by
 *       ) order by p.is_featured desc, p.name)
 *         from public.profession_types p), '[]'::jsonb));
 * end;
 * $function$;
 *
 * revoke execute on function public.get_backoffice_profession_types() from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_profession_types() to authenticated;
 *
 * create or replace function public.create_backoffice_profession_type(p_name text, p_synonyms text[], p_is_featured boolean)
 *  RETURNS integer
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 *   v_id integer;
 *   v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
 *   v_synonyms text[];
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 2 and 200 then
 *     raise exception 'invalid_name';
 *   end if;
 *   -- Sinônimos: sem espaço sobrando, sem vazio e sem repetido, na ordem em que vieram
 *   select coalesce(array_agg(t.s order by t.n), '{}') into v_synonyms
 *     from (select btrim(x.s) as s, min(x.n) as n
 *             from unnest(coalesce(p_synonyms, '{}')) with ordinality as x(s, n)
 *            where btrim(coalesce(x.s, '')) <> '' group by 1) t;
 *   if cardinality(v_synonyms) > 200 or exists (select 1 from unnest(v_synonyms) s where length(s) > 200) then
 *     raise exception 'invalid_synonyms';
 *   end if;
 *
 *   -- Um cadastro por vez; o nome não se repete, nem mudando acento ou maiúscula
 *   lock table public.profession_types in share row exclusive mode;
 *   if exists (select 1 from public.profession_types p
 *               where public.normalize_partner_description(p.name) = public.normalize_partner_description(v_name)) then
 *     raise exception 'name_in_use';
 *   end if;
 *
 *   insert into public.profession_types (name, synonyms, is_manual, is_featured, created_by, updated_by)
 *   values (v_name, v_synonyms, true, coalesce(p_is_featured, false), lower(auth.email()), lower(auth.email()))
 *   returning id into v_id;
 *   return v_id;
 * end;
 * $function$;
 *
 * revoke execute on function public.create_backoffice_profession_type(text, text[], boolean) from public, anon, authenticated, service_role;
 * grant execute on function public.create_backoffice_profession_type(text, text[], boolean) to authenticated;
 *
 * create or replace function public.update_backoffice_profession_type(p_id integer, p_name text, p_synonyms text[], p_is_featured boolean)
 *  RETURNS void
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 *   v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
 *   v_synonyms text[];
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 2 and 200 then
 *     raise exception 'invalid_name';
 *   end if;
 *   -- Sinônimos: sem espaço sobrando, sem vazio e sem repetido, na ordem em que vieram
 *   select coalesce(array_agg(t.s order by t.n), '{}') into v_synonyms
 *     from (select btrim(x.s) as s, min(x.n) as n
 *             from unnest(coalesce(p_synonyms, '{}')) with ordinality as x(s, n)
 *            where btrim(coalesce(x.s, '')) <> '' group by 1) t;
 *   if cardinality(v_synonyms) > 200 or exists (select 1 from unnest(v_synonyms) s where length(s) > 200) then
 *     raise exception 'invalid_synonyms';
 *   end if;
 *
 *   lock table public.profession_types in share row exclusive mode;
 *   if exists (select 1 from public.profession_types p
 *               where p.id <> p_id and public.normalize_partner_description(p.name) = public.normalize_partner_description(v_name)) then
 *     raise exception 'name_in_use';
 *   end if;
 *
 *   update public.profession_types
 *      set name = v_name, synonyms = v_synonyms, is_featured = coalesce(p_is_featured, false), updated_by = lower(auth.email())
 *    where id = p_id;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 * end;
 * $function$;
 *
 * revoke execute on function public.update_backoffice_profession_type(integer, text, text[], boolean) from public, anon, authenticated, service_role;
 * grant execute on function public.update_backoffice_profession_type(integer, text, text[], boolean) to authenticated;
 *
 * create or replace function public.toggle_backoffice_profession_type(p_id integer, p_active boolean)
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
 *   update public.profession_types set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 * end;
 * $function$;
 *
 * revoke execute on function public.toggle_backoffice_profession_type(integer, boolean) from public, anon, authenticated, service_role;
 * grant execute on function public.toggle_backoffice_profession_type(integer, boolean) to authenticated;
 *
 * create or replace function public.import_backoffice_profession_types(p_version date, p_items jsonb, p_save boolean)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_actor record;
 *   v_items jsonb;
 *   v_result jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if p_version is null or p_version > (now() at time zone 'America/Sao_Paulo')::date then
 *     raise exception 'invalid_version';
 *   end if;
 *   if p_items is null or jsonb_typeof(p_items) != 'array' or jsonb_array_length(p_items) not between 1 and 10000 then
 *     raise exception 'invalid_items';
 *   end if;
 *
 *   -- Uma importação por vez, e ninguém altera o cadastro entre a conta e a gravação
 *   lock table public.profession_types in share row exclusive mode;
 *   if p_version < (select max(p.cbo_version) from public.profession_types p) then
 *     raise exception 'old_version';
 *   end if;
 *
 *   -- Cada linha do arquivo: código de 6 números, nome e sinônimos (sem vazio e sem repetido)
 *   select jsonb_agg(jsonb_build_object('code', i.code, 'name', i.name, 'synonyms', i.synonyms)) into v_items
 *     from (select btrim(e.item ->> 'code') as code,
 *                  btrim(regexp_replace(coalesce(e.item ->> 'name', ''), '\s+', ' ', 'g')) as name,
 *                  coalesce((select jsonb_agg(t.s order by t.n)
 *                              from (select btrim(x.s) as s, min(x.n) as n
 *                                      from jsonb_array_elements_text(
 *                                        case when jsonb_typeof(e.item -> 'synonyms') = 'array' then e.item -> 'synonyms' else '[]'::jsonb end
 *                                      ) with ordinality as x(s, n)
 *                                     where btrim(x.s) <> '' group by 1) t), '[]'::jsonb) as synonyms
 *             from jsonb_array_elements(p_items) as e(item)) i;
 *   if exists (select 1 from jsonb_to_recordset(v_items) as i(code text, name text)
 *               where i.code is null or i.code !~ '^[0-9]{6}$' or length(i.name) not between 2 and 200)
 *      or (select count(*) <> count(distinct i.code) from jsonb_to_recordset(v_items) as i(code text)) then
 *     raise exception 'invalid_items';
 *   end if;
 *
 *   -- O que vai acontecer: a mesma conta serve para o resumo e para a gravação
 *   with items as (
 *     select i.code, i.name, i.synonyms from jsonb_to_recordset(v_items) as i(code text, name text, synonyms jsonb)
 *   ), pairs as (
 *     -- hand_made: cadastrada à mão com o mesmo nome, ou com ele num sinônimo; passa a ser a da CBO, em vez de repetir
 *     select i.*, c.id, c.name as old_name, c.synonyms as old_synonyms, c.cbo_version, h.id as hand_made
 *       from items i
 *       left join public.profession_types c on c.cbo_code = i.code
 *       left join public.profession_types h on c.id is null and h.cbo_code is null
 *             and exists (select 1 from unnest(h.synonyms || h.name) s
 *                          where public.normalize_partner_description(s) = public.normalize_partner_description(i.name))
 *   )
 *   select jsonb_build_object(
 *     'total', (select count(*) from items),
 *     'added', (select coalesce(jsonb_agg(name order by name), '[]') from pairs where id is null and hand_made is null),
 *     'linked', (select coalesce(jsonb_agg(name order by name), '[]') from pairs where hand_made is not null),
 *     'changed', (select coalesce(jsonb_agg(name order by name), '[]') from pairs
 *                  where id is not null and cbo_version is not null
 *                    and (old_name is distinct from name or to_jsonb(old_synonyms) is distinct from synonyms)),
 *     'returned', (select coalesce(jsonb_agg(name order by name), '[]') from pairs where id is not null and cbo_version is null),
 *     'removed', (select coalesce(jsonb_agg(p.name order by p.name), '[]') from public.profession_types p
 *                  where p.cbo_version is not null and not exists (select 1 from items i where i.code = p.cbo_code))
 *   ) into v_result;
 *
 *   if not coalesce(p_save, false) then
 *     return v_result;
 *   end if;
 *
 *   -- Saiu da CBO: fica inativa e sem versão (é assim que uma próxima importação sabe que ela voltou)
 *   update public.profession_types p
 *      set is_active = false, cbo_version = null, updated_by = lower(auth.email())
 *    where p.cbo_version is not null
 *      and not exists (select 1 from jsonb_to_recordset(v_items) as i(code text) where i.code = p.cbo_code);
 *
 *   -- Cadastrada à mão que entrou na CBO: ganha o código e continua como estava (primeira da lista, ativa ou inativa)
 *   update public.profession_types p
 *      set cbo_code = i.code, cbo_version = p_version, updated_by = lower(auth.email())
 *     from jsonb_to_recordset(v_items) as i(code text, name text)
 *    where p.cbo_code is null
 *      and exists (select 1 from unnest(p.synonyms || p.name) s
 *                   where public.normalize_partner_description(s) = public.normalize_partner_description(i.name))
 *      and not exists (select 1 from public.profession_types c where c.cbo_code = i.code);
 *
 *   -- As da CBO: nome e sinônimos do arquivo. Quem foi inativada à mão continua inativa; quem tinha saído volta ativa.
 *   insert into public.profession_types as p (cbo_code, name, synonyms, cbo_version, created_by, updated_by)
 *   select i.code, i.name, array(select jsonb_array_elements_text(i.synonyms)), p_version, lower(auth.email()), lower(auth.email())
 *     from jsonb_to_recordset(v_items) as i(code text, name text, synonyms jsonb)
 *   on conflict (cbo_code) do update
 *      set name = excluded.name, synonyms = excluded.synonyms, cbo_version = excluded.cbo_version,
 *          is_active = p.is_active or p.cbo_version is null, updated_by = excluded.updated_by;
 *
 *   return v_result;
 * end;
 * $function$;
 *
 * revoke execute on function public.import_backoffice_profession_types(date, jsonb, boolean) from public, anon, authenticated, service_role;
 * grant execute on function public.import_backoffice_profession_types(date, jsonb, boolean) to authenticated;
 * ============================================================================
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-profession-query` passa a se chamar `profession-query` (v214).
 * - 30/12/2026: criação (v209).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock, ChevronLeft, ChevronRight, CircleCheck, CircleX, Download, FileText, Info, ListChecks, Pencil, Plus, RefreshCw, Search, Star, ToggleLeft,
  ToggleRight, Upload, UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/integrations/auth/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { buildCboItems, decodeCboFile, normalizeText, parseCboCsv, type CboRow } from "@/lib/cbo-csv";

export const Route = createLazyFileRoute("/backoffice/professions")({
  component: ProfessionsPage,
});

type Profession = {
  id: number;
  /** Código da CBO; nulo = cadastrada à mão. */
  cbo_code: string | null;
  name: string;
  synonyms: string[];
  /** Inserida por fora da lista da CBO. */
  is_manual: boolean;
  is_featured: boolean;
  is_active: boolean;
  /** Data do arquivo do Ministério em que ela estava na última importação; nula com código = saiu da CBO. */
  cbo_version: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};
type PageData = { cbo_version: string | null; professions: Profession[] };
/** Painel de cadastro e edição. `profession` = edição. */
type Draft = { profession?: Profession; name: string; synonyms: string; featured: boolean };
/** Resultado da conferência e da importação: nomes que entram, passam a ser da CBO, mudam, voltam e saem. */
type ImportSummary = { total: number; added: string[]; linked: string[]; changed: string[]; returned: string[]; removed: string[] };
/** Painel de importação: os dois arquivos, a data deles e o resumo (nulo = ainda não conferido). */
type ImportDraft = { version: string; occupations: LoadedFile | null; synonyms: LoadedFile | null; summary: ImportSummary | null };
type LoadedFile = { name: string; rows: CboRow[] };

const TABS = [
  { key: "active", label: "Ativas" },
  { key: "manual", label: "Cadastradas à mão" },
  { key: "inactive", label: "Inativas" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const EMPTY: PageData = { cbo_version: null, professions: [] };
const PAGE_SIZE = 50;
/** Páginas do Ministério do Trabalho: os arquivos e a do arquivo de ocupações, que mostra a data ("Atualizado em"). */
const CBO_DOWNLOADS_URL = "https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/cbo/servicos/downloads";
const CBO_VERSION_URL = `${CBO_DOWNLOADS_URL}/cbo2002-ocupacao.csv/view`;
const OCCUPATIONS_FILE = "cbo2002-ocupacao.csv";
const SYNONYMS_FILE = "cbo2002-sinonimo.csv";
/** Tamanho máximo de cada arquivo: os do Ministério têm menos de 1 MB. */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const FIELD = "rounded-none border-border text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-1 focus-visible:ring-foreground";
const OUTLINE = "rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary";
const ROW_BUTTON = "h-8 px-2 text-xs rounded-none hover:bg-accent text-foreground font-medium";
const LINK = "font-medium text-foreground underline underline-offset-2";

/** Códigos de erro das RPCs → texto. */
const RPC_ERRORS: Record<string, string> = {
  forbidden: "Só administradores podem alterar as profissões.",
  invalid_name: "Preencha o nome, com 2 a 200 letras.",
  invalid_synonyms: "São até 200 sinônimos, com até 200 letras cada um.",
  name_in_use: "Já existe uma profissão com este nome.",
  not_found: "O registro não existe mais. Atualize a lista.",
  invalid_version: "Preencha a data do arquivo. Ela não pode ser no futuro.",
  old_version: "A data é anterior à da lista em uso. Importe um arquivo mais novo.",
  invalid_items: "O arquivo de ocupações tem linhas fora do padrão da CBO. Baixe de novo e tente outra vez.",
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

/** Busca a lista completa e a versão da CBO em uso, em uma chamada só. */
const fetchPage = async () =>
  (await callRpc<PageData | null>("get_backoffice_profession_types", {}, "Não foi possível carregar as profissões.")) ?? EMPTY;

/** Data e hora no padrão do Brasil (dd/mm/aaaa hh:mm), usada em "Alterado em". */
const formatDateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
/** Quem cadastrou ou alterou, para vir depois da data. "seed" é a carga inicial, e não um e-mail. */
const byWhom = (email: string | null) => (email === "seed" ? ", na carga inicial" : email ? ` por ${email}` : "");
/** Data do banco (aaaa-mm-dd) em dd/mm/aaaa, sem passar por fuso horário. */
const formatDate = (iso: string) => iso.split("-").reverse().join("/");
/** Sinônimos do campo de texto: um por linha. */
const splitSynonyms = (text: string) => text.split("\n").map((s) => s.trim()).filter(Boolean);

/** Linha do resumo da importação: o que acontece, quantas são e os nomes (abre ao clicar). Sem nenhuma, só o zero. */
function SummaryLine({ label, names }: { label: string; names: string[] }) {
  if (names.length === 0) {
    return <div className="flex justify-between border-b border-border py-2 text-muted-foreground"><span>{label}</span><span>0</span></div>;
  }
  return (
    <details className="border-b border-border py-2 text-foreground">
      <summary className="flex cursor-pointer justify-between"><span className="underline underline-offset-2">{label}</span><span className="font-semibold">{names.length.toLocaleString("pt-BR")}</span></summary>
      <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-muted-foreground">
        {names.map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}
      </ul>
    </details>
  );
}

/** Escolha de um dos arquivos da CBO: botão, nome do arquivo e quantas linhas ele tem. */
function CboFilePicker({ label, expected, file, onPick }: { label: string; expected: string; file: LoadedFile | null; onPick: (file: File) => void }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-foreground">{label} *</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className={OUTLINE}>
          <label className="cursor-pointer">
            <Upload className="mr-2 h-4 w-4" /> {file ? "Trocar arquivo" : "Escolher arquivo"}
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label={label}
              className="sr-only"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                e.target.value = "";
                if (picked) onPick(picked);
              }}
            />
          </label>
        </Button>
        <span className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
          {file ? `${file.name} · ${file.rows.length.toLocaleString("pt-BR")} linhas` : expected}
        </span>
      </div>
    </div>
  );
}

/**
 * Tela Profissões, com três abas: "Ativas", "Cadastradas à mão" e "Inativas", busca e páginas de 50.
 * "Sobre a lista" explica de onde ela vem, a versão em uso e quando atualizar. "Importar CBO" confere os arquivos do
 * Ministério, mostra o que muda e só então grava. Os botões de alterar só aparecem para admin; a RPC confere de novo.
 */
function ProfessionsPage() {
  const { backofficeUser } = useAuth();
  const isAdmin = backofficeUser?.role?.toLowerCase() === "admin";

  const [data, setData] = useState<PageData>(EMPTY);
  const [tab, setTab] = useState<TabKey>("active");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importDraft, setImportDraft] = useState<ImportDraft | null>(null);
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

  // O resumo da importação nasce no fim do painel: leva a pessoa até ele, para ela ver o que muda antes de importar
  const summaryRef = useRef<HTMLDivElement>(null);
  const summary = importDraft?.summary;
  useEffect(() => { if (summary) summaryRef.current?.scrollIntoView?.({ block: "start" }); }, [summary]);

  const lists = useMemo<Record<TabKey, Profession[]>>(() => ({
    active: data.professions.filter((p) => p.is_active),
    manual: data.professions.filter((p) => p.is_manual),
    inactive: data.professions.filter((p) => !p.is_active),
  }), [data]);

  const filtered = useMemo(() => {
    const query = normalizeText(search);
    if (!query) return lists[tab];
    return lists[tab].filter((p) => p.cbo_code?.startsWith(query) || normalizeText(p.name).includes(query) || p.synonyms.some((s) => normalizeText(s).includes(query)));
  }, [lists, tab, search]);

  // A página pode passar do fim quando a lista encolhe (inativar o último item da última página)
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const rows = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const versionLabel = data.cbo_version ? formatDate(data.cbo_version) : null;
  const cboCount = data.professions.filter((p) => p.cbo_version !== null).length;

  async function handleSave(d: Draft) {
    const args = { p_name: d.name.trim(), p_synonyms: splitSynonyms(d.synonyms), p_is_featured: d.featured };
    if (args.p_name.length < 2) return void toast.error(RPC_ERRORS.invalid_name);
    setSaving(true);
    try {
      if (d.profession) {
        await callRpc("update_backoffice_profession_type", { p_id: d.profession.id, ...args }, "Erro ao salvar a profissão.");
        toast.success("Profissão atualizada.");
      } else {
        await callRpc("create_backoffice_profession_type", args, "Erro ao cadastrar a profissão.");
        toast.success("Profissão cadastrada.");
      }
      setDraft(null);
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(p: Profession) {
    try {
      await callRpc("toggle_backoffice_profession_type", { p_id: p.id, p_active: !p.is_active }, "Erro ao atualizar.");
      toast.success(`Profissão ${p.is_active ? "inativada" : "ativada"}: ${p.name}.`);
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    }
  }

  /** Lê um arquivo da CBO. Trocar um arquivo apaga o resumo: ele era do arquivo anterior. */
  async function pickFile(key: "occupations" | "synonyms", file: File) {
    if (file.size > MAX_FILE_BYTES) return void toast.error("O arquivo passa de 5 MB. Confira se é o da CBO.");
    try {
      const rows = parseCboCsv(decodeCboFile(await file.arrayBuffer()));
      setImportDraft((d) => d && { ...d, [key]: { name: file.name, rows }, summary: null });
    } catch {
      toast.error(`Este não é um arquivo da CBO. Escolha o ${key === "occupations" ? OCCUPATIONS_FILE : SYNONYMS_FILE}.`);
    }
  }

  /** Primeiro clique: confere e mostra o resumo, sem gravar. Segundo clique: grava o que foi conferido. */
  async function handleImport(d: ImportDraft) {
    if (!d.occupations || !d.synonyms) return void toast.error("Escolha os dois arquivos: ocupações e sinônimos.");
    if (!d.version) return void toast.error(RPC_ERRORS.invalid_version);
    let items;
    try {
      items = buildCboItems(d.occupations.rows, d.synonyms.rows);
    } catch (caught: unknown) {
      return void toast.error((caught as Error).message);
    }
    setSaving(true);
    try {
      const summary = await callRpc<ImportSummary>(
        "import_backoffice_profession_types", { p_version: d.version, p_items: items, p_save: d.summary !== null }, "Erro ao importar as profissões.",
      );
      if (d.summary === null) {
        setImportDraft({ ...d, summary });
      } else {
        toast.success(`Lista da CBO de ${formatDate(d.version)} importada.`);
        setImportDraft(null);
        void load();
      }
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
          <h1 className="page-header-title">Profissões</h1>
          <p className="text-sm text-muted-foreground">As profissões sugeridas ao cliente no Car Equity.{versionLabel && ` Lista da CBO de ${versionLabel}.`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setGuideOpen(true)} className={OUTLINE}>
            <Info className="mr-2 h-4 w-4" /> Sobre a lista
          </Button>
          {isAdmin && (
            <>
              <Button variant="outline" size="sm" onClick={() => setImportDraft({ version: "", occupations: null, synonyms: null, summary: null })} className={OUTLINE}>
                <Upload className="mr-2 h-4 w-4" /> Importar CBO
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDraft({ name: "", synonyms: "", featured: false })} className={OUTLINE}>
                <Plus className="mr-2 h-4 w-4" /> Nova profissão
              </Button>
            </>
          )}
          <Button size="sm" onClick={() => void load()} disabled={loading} className="cta-gradient border-0 rounded-none text-white text-xs">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      {/* Abas: mesmo desenho de Bancos, Categorias e Resultados */}
      <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => { setTab(t.key); setPage(0); }}
            className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-3 py-3 text-xs transition-colors ${
              tab === t.key ? "border-brand-accent font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {/* Antes de carregar: só o nome (piscando), sem "0" */}
            <span className={data === EMPTY ? "animate-pulse" : ""}>{t.label}</span>
            {data !== EMPTY && (
              <Badge variant="secondary" className="min-w-6 justify-center px-2 text-[10px]">{lists[t.key].length.toLocaleString("pt-BR")}</Badge>
            )}
          </button>
        ))}
      </div>

      <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
        <div className="border-b border-border bg-muted/50 p-4">
          <div className="relative w-full lg:max-w-md">
            <Input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
              placeholder="Buscar nome, sinônimo ou código..."
              aria-label="Buscar profissão"
              className="h-11 w-full rounded-none bg-card border border-border pl-5 pr-12 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground transition-all shadow-none"
            />
            <Search className="absolute right-4 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-muted-foreground" />
          </div>
        </div>
        <div className="w-full overflow-x-auto pb-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2.5">Código CBO</th>
                <th className="min-w-[240px] px-4 py-2.5">Profissão</th>
                <th className="min-w-[240px] px-4 py-2.5">Sinônimos</th>
                <th className="w-[100px] px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && !loading && (
                <tr><td colSpan={5} className="p-8 text-center text-xs text-muted-foreground">Nenhuma profissão encontrada.</td></tr>
              )}
              {rows.map((p) => (
                <tr key={p.id} className="border-b border-border transition-colors hover:bg-muted">
                  <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{p.cbo_code ?? "—"}</td>
                  <td className="px-4 py-2.5 [overflow-wrap:anywhere]">
                    <div className="font-medium text-foreground">{p.name}</div>
                    {p.is_manual && <span className="mt-1 mr-1 inline-flex items-center rounded-none bg-accent px-2 py-0.5 text-[10px] font-medium text-foreground">Cadastrada à mão</span>}
                    {p.is_featured && <span className="mt-1 inline-flex items-center rounded-none bg-accent px-2 py-0.5 text-[10px] font-medium text-foreground">Aparece primeiro</span>}
                    {p.cbo_code !== null && p.cbo_version === null && <div className="text-[11px] text-muted-foreground">Saiu da CBO</div>}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    <span className="line-clamp-2" title={p.synonyms.join(", ")}>{p.synonyms.join(", ") || "—"}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1.5 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${p.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                      {p.is_active ? <CircleCheck className="h-3 w-3" /> : <CircleX className="h-3 w-3" />}
                      {p.is_active ? "Ativa" : "Inativa"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    {isAdmin && (
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => setDraft({ profession: p, name: p.name, synonyms: p.synonyms.join("\n"), featured: p.is_featured })}>
                          <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                        </Button>
                        <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => void handleToggle(p)}>
                          {p.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar</>}
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border bg-muted px-4 py-3">
            <div className="text-xs font-medium text-muted-foreground">
              {`${currentPage * PAGE_SIZE + 1} a ${currentPage * PAGE_SIZE + rows.length} de ${filtered.length.toLocaleString("pt-BR")}`}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 0} className="h-8 text-xs rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary">
                <ChevronLeft className="mr-1 h-3.5 w-3.5" /> Anterior
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPage(currentPage + 1)} disabled={currentPage >= totalPages - 1} className="h-8 text-xs rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary">
                Próxima <ChevronRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Sobre a lista (só leitura) */}
      <FormSheet open={guideOpen} onClose={() => setGuideOpen(false)} section="Configuração" title="Sobre a lista" description="De onde vem, qual está em uso e quando atualizar.">
        <FormSheetSection title="Origem" icon={<FileText className="h-3.5 w-3.5" />}>
          <p className="text-muted-foreground">
            É a CBO, a Classificação Brasileira de Ocupações, do Ministério do Trabalho e Emprego. O Ministério publica a lista em arquivos, na{" "}
            <a href={CBO_DOWNLOADS_URL} target="_blank" rel="noopener noreferrer" className={LINK}>página de downloads da CBO</a>. Usamos dois: ocupações e sinônimos.
          </p>
          <p className="text-muted-foreground">A CBO não tem "Do lar", "Aposentado" ou "Estudante". Essas foram cadastradas à mão, e também as ocupações que o Ministério anunciou e ainda não estão no arquivo.</p>
        </FormSheetSection>
        <FormSheetSection title="Versão em uso" icon={<ListChecks className="h-3.5 w-3.5" />}>
          <p className="text-foreground">
            {versionLabel ? <>Arquivo do Ministério de <b>{versionLabel}</b>, com {cboCount.toLocaleString("pt-BR")} ocupações.</> : "Nenhuma lista da CBO importada."}
          </p>
          <p className="text-muted-foreground">
            Para saber se há uma mais nova, veja a data em "Atualizado em" na{" "}
            <a href={CBO_VERSION_URL} target="_blank" rel="noopener noreferrer" className={LINK}>página do arquivo de ocupações</a>.
          </p>
        </FormSheetSection>
        <FormSheetSection title="Frequência sugerida de atualização" icon={<CalendarClock className="h-3.5 w-3.5" />}>
          <p className="text-muted-foreground">Uma vez por ano, ou quando o Ministério anunciar ocupações novas. Ele não tem data fixa para atualizar, e o arquivo pode sair meses depois do anúncio.</p>
        </FormSheetSection>
        <FormSheetSection title="Como atualizar" icon={<Upload className="h-3.5 w-3.5" />}>
          <p className="text-muted-foreground">Clique em "Importar CBO" e siga os passos. Nada é gravado antes de você ver o que muda e confirmar.</p>
          <p className="text-muted-foreground">Nada é apagado: a ocupação que saiu da CBO fica inativa. As cadastradas à mão não mudam: se uma delas entrar na CBO, só recebe o código. As inativadas à mão continuam inativas.</p>
        </FormSheetSection>
        <FormSheetSection title="No Car Equity" icon={<UserRound className="h-3.5 w-3.5" />}>
          <p className="text-muted-foreground">O cliente digita e vê todas as que combinam, também pelos sinônimos. Quanto mais ele escreve, menor a lista. Quem não acha a sua continua com o que escreveu, e esse texto não entra nesta lista. A FlowCredi recebe o texto do campo; o código fica só aqui.</p>
        </FormSheetSection>
      </FormSheet>

      {/* Importação da CBO */}
      <FormSheet
        open={!!importDraft}
        onClose={() => setImportDraft(null)}
        section="Configuração"
        title="Importar CBO"
        description="Atualiza a lista com os arquivos do Ministério do Trabalho."
        saving={saving}
        submitLabel={importDraft?.summary ? "Importar" : "Conferir"}
        onSubmit={() => importDraft && void handleImport(importDraft)}
      >
        {importDraft && (
          <>
            <FormSheetSection title="1. Baixar os arquivos" icon={<Download className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">
                Na <a href={CBO_DOWNLOADS_URL} target="_blank" rel="noopener noreferrer" className={LINK}>página de downloads da CBO</a>, baixe os arquivos CSV de ocupação ({OCCUPATIONS_FILE}) e de sinônimo ({SYNONYMS_FILE}). Não precisa abrir nem mudar nada neles.
              </p>
            </FormSheetSection>
            <FormSheetSection title="2. Escolher os arquivos" icon={<Upload className="h-3.5 w-3.5" />}>
              <CboFilePicker label="Ocupações" expected={OCCUPATIONS_FILE} file={importDraft.occupations} onPick={(f) => void pickFile("occupations", f)} />
              <CboFilePicker label="Sinônimos" expected={SYNONYMS_FILE} file={importDraft.synonyms} onPick={(f) => void pickFile("synonyms", f)} />
            </FormSheetSection>
            <FormSheetSection title="3. Data do arquivo" icon={<CalendarClock className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label htmlFor="cbo-version" className="text-xs text-foreground">Atualizado em *</Label>
                <Input
                  id="cbo-version"
                  type="date"
                  value={importDraft.version}
                  onChange={(e) => setImportDraft({ ...importDraft, version: e.target.value, summary: null })}
                  className={FIELD}
                />
                <p className="text-[11px] text-muted-foreground">
                  É a data em "Atualizado em" na <a href={CBO_VERSION_URL} target="_blank" rel="noopener noreferrer" className={LINK}>página do arquivo de ocupações</a>.{versionLabel && ` A lista em uso é a de ${versionLabel}.`}
                </p>
              </div>
            </FormSheetSection>
            {importDraft.summary && (
              <div ref={summaryRef}>
                <FormSheetSection title="4. O que muda" icon={<ListChecks className="h-3.5 w-3.5" />}>
                  <p className="text-muted-foreground">O arquivo tem {importDraft.summary.total.toLocaleString("pt-BR")} ocupações. Nada foi gravado ainda: confira e clique em "Importar".</p>
                  <div>
                    <SummaryLine label="Entram na lista" names={importDraft.summary.added} />
                    <SummaryLine label="Cadastradas à mão que agora estão na CBO" names={importDraft.summary.linked} />
                    <SummaryLine label="Mudam de nome ou de sinônimos" names={importDraft.summary.changed} />
                    <SummaryLine label="Voltam a ficar ativas" names={importDraft.summary.returned} />
                    <SummaryLine label="Saíram da CBO e ficam inativas" names={importDraft.summary.removed} />
                  </div>
                </FormSheetSection>
              </div>
            )}
          </>
        )}
      </FormSheet>

      {/* Cadastro e edição */}
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Configuração"
        title={draft?.profession ? "Editar profissão" : "Nova profissão"}
        description="O nome que o cliente vê e os outros nomes da mesma profissão."
        saving={saving}
        submitLabel={draft?.profession ? "Salvar" : "Cadastrar"}
        onSubmit={() => draft && void handleSave(draft)}
      >
        {draft && (
          <>
            <FormSheetSection title="1. Profissão" icon={<UserRound className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label htmlFor="profession-name" className="text-xs text-foreground">Nome *</Label>
                <Input id="profession-name" maxLength={200} value={draft.name} placeholder="Ex.: Do lar" onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={FIELD} />
                {draft.profession?.cbo_code && (
                  <p className="text-[11px] text-muted-foreground">Código {draft.profession.cbo_code} da CBO. A próxima importação volta o nome e os sinônimos para os do Ministério.</p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="profession-synonyms" className="text-xs text-foreground">Sinônimos</Label>
                <Textarea id="profession-synonyms" rows={6} value={draft.synonyms} placeholder={"Um por linha. Ex.:\nDona de casa"} onChange={(e) => setDraft({ ...draft, synonyms: e.target.value })} className={FIELD} />
                <p className="text-[11px] text-muted-foreground">Quem digitar um deles recebe esta profissão como sugestão.</p>
              </div>
            </FormSheetSection>
            <FormSheetSection title="2. Ordem" icon={<Star className="h-3.5 w-3.5" />}>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <Checkbox checked={draft.featured} onCheckedChange={(v) => setDraft({ ...draft, featured: v === true })} className="rounded-none" /> Aparece primeiro
              </label>
              <p className="text-[11px] text-muted-foreground">É sugerida assim que o cliente clica no campo, antes de digitar.</p>
              {draft.profession && (
                <p className="text-[11px] text-muted-foreground">
                  Cadastrado em {formatDateTime(draft.profession.created_at)}{byWhom(draft.profession.created_by)}<br />
                  Alterado em {formatDateTime(draft.profession.updated_at)}{byWhom(draft.profession.updated_by)}
                </p>
              )}
            </FormSheetSection>
          </>
        )}
      </FormSheet>
    </div>
  );
}
