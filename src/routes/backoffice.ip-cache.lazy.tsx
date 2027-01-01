/**
 * ============================================================================
 * @fileoverview Wallet SBX Financiamentos — Cache de IPs (Backoffice)
 * @module Backoffice/IpCache
 * @route /backoffice/ip-cache
 * @path src/routes/backoffice.ip-cache.lazy.tsx
 *
 * @description
 * Mostra os IPs guardados no cache de IPs (tabela `ip_geo_cache`): a localização que o ipgeolocation.io devolveu, reaproveitada
 * pelas Edge Functions sem consultar o serviço de novo enquanto estiver na validade (`resolveGeoFallback`,
 * `supabase/functions/_shared/infrastructure.ts`, item 3). O cache é do site e do backoffice juntos.
 *
 * Regras:
 * 1. Só admin (menu Segurança). A tabela não tem acesso direto: tudo pelas três RPCs abaixo.
 * 2. Lista: só os IPs ainda na validade, do mais novo para o mais antigo. Sem busca e sem edição.
 * 3. Validade do cache, em horas, de 1 a 72 (parâmetro `ip_geo_cache.validity_hours` da `app_settings`). Vale na hora, para
 *    a leitura do cache e para o job `ip_geo_cache_cleanup` (de hora em hora), sem limpar o cache.
 * 4. "Limpar cache" (botão `destructive` do design system, porque apaga tudo): apaga todos os IPs, depois de confirmar. Não perde nada: cada IP volta a ser consultado no serviço na
 *    próxima vez. A tela mostra a última limpeza (quando, quem e quantos).
 *
 * =========================================================================
 * [BANCO] RPCs da tela (só admin; fora disso, null ou { error: "forbidden" })
 * =========================================================================
 *   get_backoffice_ip_geo_cache() -> jsonb { validity_hours, validity_updated_at, validity_updated_by, last_cleared, last_cleanup_job, rows }
 *   save_backoffice_ip_geo_cache_config(p_validity_hours integer) -> jsonb { validity_hours } ou { error: "invalid_validity" }
 *   delete_backoffice_ip_geo_cache() -> jsonb { deleted }
 *
 * create or replace function public.get_backoffice_ip_geo_cache()
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 *   v_hours integer;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return null;
 *   end if;
 *
 *   select coalesce(max((s.value #>> '{}')::integer), 24) into v_hours
 *     from public.app_settings s
 *    where s.key = 'ip_geo_cache.validity_hours';
 *
 *   return jsonb_build_object(
 *     'validity_hours', v_hours,
 *     'validity_updated_at', (select s.updated_at from public.app_settings s where s.key = 'ip_geo_cache.validity_hours'),
 *     'validity_updated_by', (select s.updated_by from public.app_settings s where s.key = 'ip_geo_cache.validity_hours'),
 *     'last_cleared', (select s.value from public.app_settings s where s.key = 'ip_geo_cache.last_cleared'),
 *     -- Última execução da tarefa ip_geo_cache_cleanup (pg_cron): quando, se deu certo e quantos IPs vencidos apagou
 *     'last_cleanup_job', (
 *       select jsonb_build_object(
 *                'at', d.start_time,
 *                'status', d.status,
 *                'deleted', case when d.return_message ~ '^DELETE [0-9]+$'
 *                                then substring(d.return_message from '[0-9]+')::integer end)
 *         from cron.job_run_details d
 *         join cron.job j on j.jobid = d.jobid
 *        where j.jobname = 'ip_geo_cache_cleanup'
 *        order by d.start_time desc
 *        limit 1),
 *     'rows', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *                'ip', host(c.ip), 'country', c.country, 'state', c.state, 'city', c.city,
 *                'resolved_at', c.resolved_at, 'expires_at', c.resolved_at + make_interval(hours => v_hours))
 *              order by c.resolved_at desc)
 *         from public.ip_geo_cache c
 *        where c.resolved_at > now() - make_interval(hours => v_hours)), '[]'::jsonb)
 *   );
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_ip_geo_cache() from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_ip_geo_cache() to authenticated;
 * comment on function public.get_backoffice_ip_geo_cache() is 'Backoffice: Cache de IPs — IPs guardados e ainda na validade, do mais novo para o mais antigo, com a validade em horas, a última limpeza pela tela e a última execução da tarefa de limpeza. Só admin.';
 *
 * create or replace function public.save_backoffice_ip_geo_cache_config(p_validity_hours integer)
 *  returns jsonb
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return jsonb_build_object('error', 'forbidden');
 *   end if;
 *   if p_validity_hours is null or p_validity_hours < 1 or p_validity_hours > 72 then
 *     return jsonb_build_object('error', 'invalid_validity');
 *   end if;
 *
 *   insert into public.app_settings (key, value, description, created_by, updated_by)
 *   values ('ip_geo_cache.validity_hours', to_jsonb(p_validity_hours),
 *           'Cache de IPs: horas em que a localização de um IP é reaproveitada sem consultar o ipgeolocation.io (de 1 a 72).',
 *           lower(auth.email()), lower(auth.email()))
 *   on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
 *   return jsonb_build_object('validity_hours', p_validity_hours);
 * end;
 * $function$;
 * revoke execute on function public.save_backoffice_ip_geo_cache_config(integer) from public, anon, authenticated, service_role;
 * grant execute on function public.save_backoffice_ip_geo_cache_config(integer) to authenticated;
 * comment on function public.save_backoffice_ip_geo_cache_config(integer) is 'Backoffice: Cache de IPs — salva a validade do cache em horas (de 1 a 72) em app_settings, com quem mudou. Vale na hora, sem limpar o cache. Fora do intervalo: invalid_validity. Só admin.';
 *
 * create or replace function public.delete_backoffice_ip_geo_cache()
 *  returns jsonb
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 *   v_deleted integer;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return jsonb_build_object('error', 'forbidden');
 *   end if;
 *
 *   -- "where true": o Supabase recusa delete sem where nas sessões da Data API
 *   delete from public.ip_geo_cache where true;
 *   get diagnostics v_deleted = row_count;
 *
 *   -- Quem limpou e quando, para a tela mostrar
 *   insert into public.app_settings (key, value, description, created_by, updated_by)
 *   values ('ip_geo_cache.last_cleared', jsonb_build_object('at', now(), 'by', lower(auth.email()), 'deleted', v_deleted),
 *           'Cache de IPs: última limpeza feita pela tela (quando, quem e quantos IPs). Só registro: não é lido pelo cache.',
 *           lower(auth.email()), lower(auth.email()))
 *   on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
 *   return jsonb_build_object('deleted', v_deleted);
 * end;
 * $function$;
 * revoke execute on function public.delete_backoffice_ip_geo_cache() from public, anon, authenticated, service_role;
 * grant execute on function public.delete_backoffice_ip_geo_cache() to authenticated;
 * comment on function public.delete_backoffice_ip_geo_cache() is 'Backoffice: Cache de IPs — apaga todo o cache de IPs (ip_geo_cache) e registra quem limpou, quando e quantos. Os IPs voltam a ser consultados no ipgeolocation.io na próxima vez. Só admin.';
 *
 * Histórico da tela:
 * - 01/01/2027: linha com a última execução da tarefa de limpeza (ip_geo_cache_cleanup): quando, se deu certo e quantos
 *   IPs vencidos apagou.
 * - 01/01/2027: criada.
 * ============================================================================
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";

export const Route = createLazyFileRoute("/backoffice/ip-cache")({ component: IpCachePage });

// ============================================================================
// TIPOS E CONSTANTES
// ============================================================================

type CacheRow = {
  ip: string;
  country: string;
  state: string;
  city: string;
  resolved_at: string;
  expires_at: string;
};

type CacheResult = {
  validity_hours: number;
  validity_updated_at: string | null;
  validity_updated_by: string | null;
  last_cleared: { at: string; by: string | null; deleted: number } | null;
  /** Última execução da tarefa de limpeza dos vencidos (pg_cron); `deleted` nulo se o retorno não trouxer o número. */
  last_cleanup_job: { at: string; status: string; deleted: number | null } | null;
  rows: CacheRow[];
};

/** Limites da validade, os mesmos da RPC `save_backoffice_ip_geo_cache_config`. */
const MIN_HOURS = 1;
const MAX_HOURS = 72;

// ============================================================================
// HELPERS
// ============================================================================

/** Separa a data (dd/mm/aa) da hora (com segundos), porque a tela mostra uma em cada linha. */
function formatDateTime(iso: string) {
  const date = new Date(iso);
  return {
    date: date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }),
    time: date.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  };
}

/** Data e hora numa linha só, para os textos da tela. */
function formatInline(iso: string) {
  const { date, time } = formatDateTime(iso);
  return `${date} ${time}`;
}

/** RPCs ainda fora do types.ts gerado: chamadas pelo nome, como na tela Rate limit. */
async function callRpc<T>(name: string, args: object = {}): Promise<T> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
    rpcArgs: object,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
  const { data, error } = await rpc(name, args);
  if (error || !data) throw new Error("Não foi possível carregar as informações.");
  const result = data as T & { error?: string };
  if (result.error === "invalid_validity")
    throw new Error(`A validade vai de ${MIN_HOURS} a ${MAX_HOURS} horas.`);
  if (result.error) throw new Error("Você não tem permissão para esta ação.");
  return result;
}

// ============================================================================
// PÁGINA
// ============================================================================

/**
 * Tela Cache de IPs: lista os IPs na validade, a validade em horas (com "Salvar") e o botão "Limpar cache".
 * `reloadKey` refaz a busca depois de salvar, limpar ou "Atualizar".
 */
function IpCachePage() {
  const [result, setResult] = useState<CacheResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [hoursInput, setHoursInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    let active = true; // ignora a resposta de uma busca já trocada
    setLoading(true);
    setError(null);
    callRpc<CacheResult>("get_backoffice_ip_geo_cache")
      .then((data) => {
        if (!active) return;
        setResult(data);
        setHoursInput(String(data.validity_hours));
      })
      .catch((caught: Error) => {
        if (!active) return;
        setResult(null);
        setError(caught.message);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const hours = Number(hoursInput);
  const validHours = Number.isInteger(hours) && hours >= MIN_HOURS && hours <= MAX_HOURS;
  const changed = result !== null && validHours && hours !== result.validity_hours;

  /** Salva a validade nova. Vale na hora, sem limpar o cache. */
  const saveValidity = useCallback(async () => {
    if (!validHours) return;
    setSaving(true);
    try {
      await callRpc("save_backoffice_ip_geo_cache_config", { p_validity_hours: hours });
      toast.success(`Validade do cache: ${hours} ${hours === 1 ? "hora" : "horas"}.`);
      setReloadKey((key) => key + 1);
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }, [hours, validHours]);

  /** Apaga todo o cache, depois de confirmar. */
  const clearCache = useCallback(async () => {
    if (
      !confirm(
        "Limpar o cache de IPs? Cada IP volta a ser consultado no ipgeolocation.io na próxima vez.",
      )
    )
      return;
    setClearing(true);
    try {
      const { deleted } = await callRpc<{ deleted: number }>("delete_backoffice_ip_geo_cache");
      toast.success(
        `Cache limpo: ${deleted.toLocaleString("pt-BR")} ${deleted === 1 ? "IP apagado" : "IPs apagados"}.`,
      );
      setReloadKey((key) => key + 1);
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setClearing(false);
    }
  }, []);

  const rows = result?.rows ?? [];

  return (
    <div className="font-sans space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Cache de IPs</h1>
          <p className="text-sm text-muted-foreground">
            Localização dos IPs já consultados no ipgeolocation.io, reaproveitada pelo site e pelo
            backoffice enquanto estiver na validade.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="destructive"
            onClick={clearCache}
            disabled={loading || clearing}
            className="rounded-none"
          >
            {clearing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Limpar cache
          </Button>
          <Button
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={loading}
            className="cta-gradient border-0 rounded-none text-white"
          >
            <RefreshCw className={`mr-2 h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-none border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <strong>Erro:</strong> {error}
        </div>
      )}

      <div className="rounded-none border border-border bg-card p-4 shadow-xs flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              Validade do cache (horas)
            </span>
            <Input
              type="number"
              inputMode="numeric"
              min={MIN_HOURS}
              max={MAX_HOURS}
              step={1}
              value={hoursInput}
              onChange={(e) => setHoursInput(e.target.value)}
              disabled={loading || saving}
              className="h-10 w-28 rounded-none bg-card border border-border text-[13px]"
            />
          </label>
          <Button
            onClick={saveValidity}
            disabled={!changed || saving}
            className="cta-gradient border-0 rounded-none text-white h-10"
          >
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            Salvar
          </Button>
        </div>
        <div className="text-xs text-muted-foreground space-y-1 lg:text-right">
          {!validHours && hoursInput !== "" && (
            <div className="text-destructive">
              A validade vai de {MIN_HOURS} a {MAX_HOURS} horas.
            </div>
          )}
          {result?.validity_updated_at && (
            <div>
              Validade alterada em {formatInline(result.validity_updated_at)}
              {result.validity_updated_by ? ` por ${result.validity_updated_by}` : ""}.
            </div>
          )}
          <div>
            {result?.last_cleared
              ? `Última limpeza: ${formatInline(result.last_cleared.at)}${result.last_cleared.by ? ` por ${result.last_cleared.by}` : ""} (${result.last_cleared.deleted.toLocaleString("pt-BR")} IPs).`
              : "Nenhuma limpeza pela tela."}
          </div>
          <div>
            {result?.last_cleanup_job
              ? result.last_cleanup_job.status === "succeeded"
                ? `Última tarefa de limpeza: ${formatInline(result.last_cleanup_job.at)}${result.last_cleanup_job.deleted !== null ? ` (${result.last_cleanup_job.deleted.toLocaleString("pt-BR")} IPs vencidos)` : ""}.`
                : `Última tarefa de limpeza: ${formatInline(result.last_cleanup_job.at)}, sem sucesso.`
              : "A tarefa de limpeza ainda não rodou."}
          </div>
        </div>
      </div>

      <div className="rounded-none border border-border bg-card flex flex-col overflow-hidden shadow-xs">
        <div className="border-b border-border px-4 py-3 bg-muted/50 text-xs text-muted-foreground">
          {rows.length.toLocaleString("pt-BR")}{" "}
          {rows.length === 1 ? "IP na validade" : "IPs na validade"}
        </div>
        <div className="overflow-x-auto w-full pb-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                <th className="px-3 py-2.5">IP</th>
                <th className="px-3 py-2.5">País</th>
                <th className="px-3 py-2.5">Estado</th>
                <th className="px-3 py-2.5">Cidade</th>
                <th className="px-3 py-2.5">Consultado em</th>
                <th className="px-3 py-2.5">Vence em</th>
              </tr>
            </thead>
            <tbody>
              {loading && !result ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-muted-foreground">
                    <div className="flex items-center justify-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-brand-accent" /> Carregando
                      informações...
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-muted-foreground">
                    Nenhum IP no cache.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const resolved = formatDateTime(row.resolved_at);
                  const expires = formatDateTime(row.expires_at);
                  return (
                    <tr
                      key={row.ip}
                      className="border-b border-border hover:bg-muted transition-colors"
                    >
                      <td className="px-3 py-2.5 font-medium text-foreground whitespace-nowrap">
                        {row.ip}
                      </td>
                      <td className="px-3 py-2.5 text-foreground whitespace-nowrap">
                        {row.country}
                      </td>
                      <td className="px-3 py-2.5 text-foreground whitespace-nowrap">{row.state}</td>
                      <td className="px-3 py-2.5 text-foreground whitespace-nowrap">{row.city}</td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                        <div className="font-bold text-foreground">{resolved.date}</div>
                        <div>{resolved.time}</div>
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                        <div className="font-bold text-foreground">{expires.date}</div>
                        <div>{expires.time}</div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
