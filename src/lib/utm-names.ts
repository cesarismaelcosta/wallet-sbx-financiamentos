/**
 * @fileoverview Nomes das UTMs (utm_source) nos gráficos do backoffice
 * @path src/lib/utm-names.ts
 *
 * O nome de cada UTM vem do parâmetro `utm.source_names` da tela Parâmetros (Configuração), ou do padrão da
 * `app_setting_rules` se ninguém mudou. O valor gravado nas visitas não muda: só o nome mostrado. UTM sem nome aparece como
 * está gravada; visita sem UTM aparece como "Orgânico". Usado pelo gráfico Origem do acesso do Funil e do Dashboard.
 * A lista é buscada uma vez por página aberta e guardada na memória.
 *
 * [BANCO] get_backoffice_utm_names() -> jsonb { "<utm gravada>": "<nome>" } (qualquer perfil do backoffice; fora dele, null)
 *
 * create or replace function public.get_backoffice_utm_names()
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
 *     return null;
 *   end if;
 *   -- O da tela Parâmetros ou, sem ele, o padrão da app_setting_rules
 *   return (select coalesce(s.value, r.default_value)
 *             from public.app_setting_rules() r
 *             left join public.app_settings s on s.key = r.key
 *            where r.key = 'utm.source_names');
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_utm_names() from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_utm_names() to authenticated;
 * comment on function public.get_backoffice_utm_names() is 'Backoffice: Origem do acesso — nome de cada UTM (utm_source) nos gráficos do Funil e do Dashboard (tela Parâmetros ou o padrão). Qualquer perfil do backoffice.';
 *
 * Histórico:
 * - 01/01/2027: criado.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** UTM gravada → nome mostrado. */
export type UtmNames = Record<string, string>;

/** Nome de quem chegou sem UTM (o mesmo do Dashboard). */
export const NO_UTM_LABEL = "Orgânico";

let cached: Promise<UtmNames> | null = null;

/** Busca os nomes uma vez; falha vira lista vazia (o gráfico mostra a UTM como está gravada). */
function loadUtmNames(): Promise<UtmNames> {
  if (!cached) {
    const rpc = supabase.rpc.bind(supabase) as unknown as (
      fn: string,
      args: object,
    ) => Promise<{ data: unknown; error: { message?: string } | null }>;
    cached = rpc("get_backoffice_utm_names", {})
      .then(({ data, error }) =>
        error || !data || typeof data !== "object" ? {} : (data as UtmNames),
      )
      .catch(() => ({}));
  }
  return cached;
}

/** Só para os testes: esquece a lista guardada. */
export function resetUtmNames() {
  cached = null;
}

/** Nome da UTM para a tela: o da lista, ou a própria UTM; sem UTM, "Orgânico". */
export function utmLabel(names: UtmNames, source: string | null | undefined): string {
  const key = (source ?? "").trim();
  if (!key) return NO_UTM_LABEL;
  return names[key] ?? key;
}

/** Nomes das UTMs para os gráficos; começa vazio e atualiza quando a lista chega. */
export function useUtmNames(): UtmNames {
  const [names, setNames] = useState<UtmNames>({});
  useEffect(() => {
    let active = true;
    loadUtmNames().then((loaded) => active && setNames(loaded));
    return () => {
      active = false;
    };
  }, []);
  return names;
}
