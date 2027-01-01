/**
 * @fileoverview Opções dos filtros do backoffice: parceiros, produtos e status
 * @path src/lib/backoffice-filter-options.ts
 *
 * Usado por Dashboard, Simulações e Consultas. As tabelas `partners`, `product_types` e `status_types` não têm acesso direto pelo
 * navegador: as opções vêm da função do banco, que já devolve só os parceiros e produtos liberados para o usuário.
 *
 * -------------------------------------------------------------------------
 * [RPC] get_backoffice_filter_options (também em supabase/migrations/20261217210000_baseline.sql)
 * -------------------------------------------------------------------------
 * create or replace function public.get_backoffice_filter_options()
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     return jsonb_build_object('partners', '[]'::jsonb, 'products', '[]'::jsonb, 'statuses', '[]'::jsonb);
 *   end if;
 *
 *   -- Viewer só recebe os parceiros e produtos liberados para ele; sem nada liberado, lista vazia
 *   return jsonb_build_object(
 *     'partners', coalesce((
 *       select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
 *         from public.partners p
 *        where p.is_active
 *          and (v_actor.role <> 'viewer' or coalesce(v_actor.allowed_partners ? '*' or v_actor.allowed_partners ? p.id::text, false))), '[]'::jsonb),
 *     'products', coalesce((
 *       select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name)
 *         from public.product_types t
 *        where v_actor.role <> 'viewer' or coalesce(v_actor.allowed_products ? '*' or v_actor.allowed_products ? t.id::text, false)), '[]'::jsonb),
 *     -- Sem ordem definida: a tela mostra os status na ordem da tabela, como sempre mostrou
 *     'statuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name)) from public.status_types s), '[]'::jsonb)
 *   );
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_filter_options() from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_filter_options() to authenticated;
 *
 * Histórico:
 * - 31/12/2026: criação, no lugar da leitura direta das tabelas em cada tela (v227).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { supabase } from "@/integrations/supabase/client";

/** Opção de um filtro. */
export type FilterOption = { id: number; name: string };
/** Opções das três telas. Parceiros ativos e produtos em ordem de nome. */
export type FilterOptions = { partners: FilterOption[]; products: FilterOption[]; statuses: FilterOption[] };

/** Busca as opções. Com erro, devolve as listas vazias: o filtro fica sem opção e o resto da tela segue. */
export async function fetchFilterOptions(): Promise<FilterOptions> {
  const { data, error } = await supabase.rpc("get_backoffice_filter_options" as never);
  const options = error ? null : (data as Partial<FilterOptions> | null);
  return { partners: options?.partners ?? [], products: options?.products ?? [], statuses: options?.statuses ?? [] };
}
