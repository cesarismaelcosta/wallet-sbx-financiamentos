/**
 * ============================================================================
 * @fileoverview Wallet SBX Financiamentos — Parâmetros do app (Backoffice)
 * @module Backoffice/Settings
 * @route /backoffice/settings
 * @path src/routes/backoffice.settings.lazy.tsx
 *
 * @description
 * Um lugar só para os parâmetros do app que não são de rota (tabela `app_settings`). As telas de cada assunto (ex.: Cache de
 * IPs) só mostram o valor; mudar é aqui.
 *
 * Regras:
 * 1. Só admin (menu Configuração). A tabela não tem acesso direto: tudo pelas duas RPCs abaixo.
 * 2. A lista vem do banco (`app_setting_rules`): cada parâmetro com assunto, nome, tipo, mínimo, máximo e valor padrão. A tela
 *    não tem lista própria: parâmetro novo entra só na função do banco.
 * 3. Um "Salvar" por parâmetro. O banco confere o tipo e os limites de novo (`invalid_value`) e grava quem mudou. Vale na hora.
 * 4. Dois tipos: número inteiro (`integer`, um campo) e lista de nomes (`map`, uma tabela UTM gravada → nome). Na lista, as
 *    UTMs que já apareceram nas visitas (`options`) entram sozinhas; as sem nome ficam marcadas. Nome vazio sai da lista.
 *
 * =========================================================================
 * [BANCO] RPCs da tela (só admin; fora disso, null ou { error: "forbidden" })
 * =========================================================================
 *   get_backoffice_app_settings() -> jsonb { rows: [{ key, subject, label, description, type, min, max, value, default,
 *     updated_at, updated_by, options? }] }
 *   save_backoffice_app_setting(p_key text, p_value jsonb) -> jsonb { key, value } ou { error: "unknown_setting" | "invalid_value" }
 *
 * create or replace function public.app_setting_rules()
 *  returns table(key text, subject text, label text, value_type text, min_value numeric, max_value numeric, default_value jsonb)
 *  language sql
 *  immutable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   values
 *     ('ip_geo_cache.validity_hours', 'Cache de IPs', 'Validade do cache (horas)', 'integer', 1::numeric, 72::numeric, '24'::jsonb),
 *     -- Lista de nomes: mínimo e máximo são a quantidade de UTMs; cada nome tem até 60 caracteres (save_backoffice_app_setting)
 *     ('utm.source_names', 'Origem do acesso', 'Nome de cada UTM (utm_source) nos gráficos', 'map', 0::numeric, 100::numeric,
 *      '{"produtos_direct": "Home na Wallet", "sbxpay_direct": "SBX Pay na Wallet", "direct": "Direto (sem UTM)", "sbx-auth-login": "Login (sem origem)", "produtos_logo": "Logo do cabeçalho", "superbid": "Superbid", "wallet": "E-mail da Wallet", "simulations": "Minhas simulações", "offer_list": "Lista de ofertas", "sandbox": "Sandbox (teste)", "sandbox_error_simulation": "Sandbox (teste de erro)"}'::jsonb),
 *     ('rate_limit.address-query', 'Rate limit', 'address-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb),
 *     ('rate_limit.financial-gateway', 'Rate limit', 'financial-gateway (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.financial-gateway-gate', 'Rate limit', 'financial-gateway-gate (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.financial-gateway-webhook', 'Rate limit', 'financial-gateway-webhook (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '60'::jsonb),
 *     ('rate_limit.fipe-lookup', 'Rate limit', 'fipe-lookup (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb),
 *     ('rate_limit.log-access', 'Rate limit', 'log-access (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.manage-backoffice-users', 'Rate limit', 'manage-backoffice-users (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.notification-dispatcher', 'Rate limit', 'notification-dispatcher (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.notification-gateway', 'Rate limit', 'notification-gateway (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '60'::jsonb),
 *     ('rate_limit.notification-system-message', 'Rate limit', 'notification-system-message (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.orchestrator', 'Rate limit', 'orchestrator (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.orchestrator-configs', 'Rate limit', 'orchestrator-configs (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.profession-query', 'Rate limit', 'profession-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.public-gateway', 'Rate limit', 'public-gateway (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb),
 *     ('rate_limit.sbx-auth', 'Rate limit', 'sbx-auth (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.sbx-auth-exchange', 'Rate limit', 'sbx-auth-exchange (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.sbx-event', 'Rate limit', 'sbx-event (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.sbx-offer', 'Rate limit', 'sbx-offer (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.sbx-offer-query', 'Rate limit', 'sbx-offer-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.sbx-simulation-query', 'Rate limit', 'sbx-simulation-query (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '60'::jsonb),
 *     ('rate_limit.screening-daily', 'Rate limit', 'screening-daily (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '10'::jsonb),
 *     ('rate_limit.screening-financing', 'Rate limit', 'screening-financing (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '20'::jsonb),
 *     ('rate_limit.screening-run', 'Rate limit', 'screening-run (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '5'::jsonb),
 *     ('rate_limit.wallet-session', 'Rate limit', 'wallet-session (chamadas por minuto por IP)', 'integer', 1::numeric, 300::numeric, '30'::jsonb)
 * $function$;
 * revoke execute on function public.app_setting_rules() from public, anon, authenticated, service_role;
 * comment on function public.app_setting_rules() is 'Sistema: chaves aceitas na tela Parâmetros (app_settings), com assunto, nome, tipo (integer ou map), mínimo, máximo e valor padrão. O padrão do rate limit é o mesmo do registry.ts das Edge Functions. Só as funções do banco leem.';
 *
 * create or replace function public.get_backoffice_app_settings()
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return null;
 *   end if;
 *
 *   return jsonb_build_object('rows', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *              'key', r.key, 'subject', r.subject, 'label', r.label, 'description', s.description,
 *              'type', r.value_type, 'min', r.min_value, 'max', r.max_value,
 *              'value', coalesce(s.value, r.default_value), 'default', r.default_value,
 *              'updated_at', s.updated_at, 'updated_by', s.updated_by)
 *            -- Nomes das UTMs: também as UTMs que já apareceram nas visitas, para dar nome às novas
 *            || case when r.key = 'utm.source_names' then jsonb_build_object('options', coalesce((
 *                 select jsonb_agg(x.utm order by x.utm)
 *                   from (select distinct btrim(v.utm_source) as utm from public.visits v
 *                          where nullif(btrim(v.utm_source), '') is not null) x), '[]'::jsonb))
 *               else '{}'::jsonb end
 *            order by r.subject, r.label)
 *       from public.app_setting_rules() r
 *       left join public.app_settings s on s.key = r.key), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_app_settings() from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_app_settings() to authenticated;
 * comment on function public.get_backoffice_app_settings() is 'Backoffice: Parâmetros — parâmetros do app (app_settings) aceitos na tela, por assunto, com valor, limites, padrão e quem mudou; nos nomes das UTMs, também as UTMs que já apareceram nas visitas. Só admin.';
 *
 * create or replace function public.save_backoffice_app_setting(p_key text, p_value jsonb)
 *  returns jsonb
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 *   v_rule record;
 *   v_number numeric;
 *   v_map jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return jsonb_build_object('error', 'forbidden');
 *   end if;
 *
 *   -- Só chave conhecida, com o tipo e os limites dela
 *   select * into v_rule from public.app_setting_rules() r where r.key = p_key;
 *   if not found then
 *     return jsonb_build_object('error', 'unknown_setting');
 *   end if;
 *   if v_rule.value_type = 'integer' then
 *     if p_value is null or jsonb_typeof(p_value) != 'number' then
 *       return jsonb_build_object('error', 'invalid_value');
 *     end if;
 *     v_number := (p_value #>> '{}')::numeric;
 *     if v_number != trunc(v_number) or v_number < v_rule.min_value or v_number > v_rule.max_value then
 *       return jsonb_build_object('error', 'invalid_value');
 *     end if;
 *     p_value := to_jsonb(v_number::integer);
 *   elsif v_rule.value_type = 'map' then
 *     -- Lista de nomes: objeto com a UTM gravada e o nome, só texto; nome vazio sai da lista
 *     if p_value is null or jsonb_typeof(p_value) != 'object' then
 *       return jsonb_build_object('error', 'invalid_value');
 *     end if;
 *     if exists (select 1 from jsonb_each(p_value) e
 *                 where jsonb_typeof(e.value) != 'string' or length(btrim(e.key)) = 0 or length(e.key) > 100
 *                    or length(btrim(e.value #>> '{}')) > 60) then
 *       return jsonb_build_object('error', 'invalid_value');
 *     end if;
 *     select coalesce(jsonb_object_agg(btrim(e.key), btrim(e.value #>> '{}')), '{}'::jsonb) into v_map
 *       from jsonb_each(p_value) e
 *      where length(btrim(e.value #>> '{}')) > 0;
 *     if (select count(*) from jsonb_object_keys(v_map)) > v_rule.max_value then
 *       return jsonb_build_object('error', 'invalid_value');
 *     end if;
 *     p_value := v_map;
 *   else
 *     return jsonb_build_object('error', 'invalid_value');
 *   end if;
 *
 *   insert into public.app_settings (key, value, description, created_by, updated_by)
 *   values (p_key, p_value, v_rule.subject || ': ' || v_rule.label || '.', lower(auth.email()), lower(auth.email()))
 *   on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
 *   return jsonb_build_object('key', p_key, 'value', p_value);
 * end;
 * $function$;
 * revoke execute on function public.save_backoffice_app_setting(text, jsonb) from public, anon, authenticated, service_role;
 * grant execute on function public.save_backoffice_app_setting(text, jsonb) to authenticated;
 * comment on function public.save_backoffice_app_setting(text, jsonb) is 'Backoffice: Parâmetros — salva um parâmetro do app (app_settings), com quem mudou. Só chave da app_setting_rules, no tipo e nos limites dela (número inteiro ou lista de nomes): chave desconhecida, unknown_setting; valor fora, invalid_value. Vale na hora. Só admin.';
 *
 * Histórico da tela:
 * - 01/01/2027: quadro Origem do acesso, com o nome de cada UTM nos gráficos do Funil e do Dashboard (tipo lista).
 * - 01/01/2027: quadro Rate limit, com o limite de cada Edge Function (chamadas por minuto por IP), de 1 a 300; o padrão é o do
 *   registry.ts. A tela Rate limit só mostra.
 * - 01/01/2027: criada, com a validade do cache de IPs (saiu da tela Cache de IPs).
 * ============================================================================
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, RefreshCw, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";

export const Route = createLazyFileRoute("/backoffice/settings")({ component: SettingsPage });

// ============================================================================
// TIPOS
// ============================================================================

/** Campos comuns de um parâmetro, como a `get_backoffice_app_settings` devolve. */
type SettingBase = {
  key: string;
  subject: string;
  label: string;
  description: string | null;
  min: number;
  max: number;
  updated_at: string | null;
  updated_by: string | null;
};
/** Parâmetro de número inteiro (ex.: validade do cache, rate limit). */
export type NumberSetting = SettingBase & { type: "integer"; value: number; default: number };
/** Lista de nomes (ex.: nome de cada UTM): `max` é a quantidade de itens; `options` são os valores já vistos. */
export type MapSetting = SettingBase & {
  type: "map";
  value: Record<string, string>;
  default: Record<string, string>;
  options?: string[];
};
export type AppSetting = NumberSetting | MapSetting;

/** Tamanho máximo de cada nome da lista (o mesmo da `save_backoffice_app_setting`). */
const MAX_NAME = 60;

// ============================================================================
// HELPERS
// ============================================================================

/** Data e hora numa linha só (dd/mm/aa hh:mm:ss). */
function formatInline(iso: string) {
  const date = new Date(iso);
  return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" })} ${date.toLocaleTimeString("pt-BR")}`;
}

/** RPCs ainda fora do types.ts gerado: chamadas pelo nome, como na tela Cache de IPs. */
async function callRpc<T>(name: string, args: object = {}): Promise<T> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
    rpcArgs: object,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
  const { data, error } = await rpc(name, args);
  if (error || !data) throw new Error("Não foi possível carregar as informações.");
  const result = data as T & { error?: string };
  if (result.error === "invalid_value") throw new Error("Valor fora dos limites do parâmetro.");
  if (result.error) throw new Error("Você não tem permissão para esta ação.");
  return result;
}

/** Agrupa por assunto, na ordem em que o banco devolve (assunto e nome). */
function bySubject(rows: AppSetting[]) {
  const groups = new Map<string, AppSetting[]>();
  for (const row of rows) groups.set(row.subject, [...(groups.get(row.subject) ?? []), row]);
  return [...groups];
}

// ============================================================================
// COMPONENTES
// ============================================================================

/** Quem mudou por último, ou que ainda vale o padrão. */
function ChangedBy({ setting }: { setting: SettingBase }) {
  return (
    <span className="text-xs text-muted-foreground">
      {setting.updated_at
        ? `Alterado em ${formatInline(setting.updated_at)}${setting.updated_by ? ` por ${setting.updated_by}` : ""}.`
        : "Nunca alterado: vale o padrão."}
    </span>
  );
}

/**
 * Lista de nomes: uma linha por valor gravado (os da lista e os já vistos nas visitas), com o nome mostrado. Sem nome: marcado
 * "sem nome" e aparece nos gráficos como está gravado. Um "Salvar" para a lista toda.
 */
function MapSettingRow({ setting, onSaved }: { setting: MapSetting; onSaved: () => void }) {
  const keys = [...new Set([...Object.keys(setting.value), ...(setting.options ?? [])])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const [draft, setDraft] = useState<Record<string, string>>(setting.value);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(setting.value), [setting.value]);

  const cleaned = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  const tooLong = Object.values(draft).some((v) => v.trim().length > MAX_NAME);
  const changed = JSON.stringify(cleaned) !== JSON.stringify(Object.fromEntries(Object.entries(setting.value)));
  const valid = !tooLong && Object.keys(cleaned).length <= setting.max;

  /** Salva a lista toda. Vale na hora. */
  async function save() {
    if (!changed || !valid) return;
    setSaving(true);
    try {
      await callRpc("save_backoffice_app_setting", { p_key: setting.key, p_value: cleaned });
      toast.success(`${setting.label}: salvo.`);
      onSaved();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-foreground">{setting.label}</span>
          {setting.description && <span className="text-xs text-muted-foreground">{setting.description}</span>}
          <span className="text-xs text-muted-foreground">
            Nome de até {MAX_NAME} caracteres. Sem nome, a UTM aparece como está gravada; sem UTM, aparece "Orgânico".
          </span>
        </div>
        <div className="flex flex-col gap-1 lg:items-end">
          <Button onClick={save} disabled={!changed || !valid || saving} className="cta-gradient border-0 rounded-none text-white h-10">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Salvar
          </Button>
          {tooLong && <span className="text-xs text-destructive">Cada nome vai até {MAX_NAME} caracteres.</span>}
          <ChangedBy setting={setting} />
        </div>
      </div>
      <div className="overflow-x-auto border border-border">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2.5">UTM gravada</th>
              <th className="px-3 py-2.5">Nome nos gráficos</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => (
              <tr key={key} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2 font-mono text-foreground whitespace-nowrap">
                  {key}
                  {!(draft[key] ?? "").trim() && <span className="ml-2 font-sans text-[10px] uppercase text-status-pending">sem nome</span>}
                </td>
                <td className="px-3 py-1.5">
                  <Input
                    aria-label={`Nome de ${key}`}
                    value={draft[key] ?? ""}
                    maxLength={MAX_NAME + 20}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    disabled={saving}
                    className="h-8 rounded-none bg-card border border-border text-[13px]"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Uma linha: número, descrição, valor com "Salvar", limites e quem mudou; a lista de nomes tem a linha dela. */
function SettingRow({ setting, onSaved }: { setting: AppSetting; onSaved: () => void }) {
  if (setting.type === "map") return <MapSettingRow setting={setting} onSaved={onSaved} />;
  return <NumberSettingRow setting={setting} onSaved={onSaved} />;
}

/** Linha de número inteiro: nome, descrição, valor com "Salvar", limites e quem mudou. */
function NumberSettingRow({ setting, onSaved }: { setting: NumberSetting; onSaved: () => void }) {
  const [input, setInput] = useState(String(setting.value));
  const [saving, setSaving] = useState(false);

  useEffect(() => setInput(String(setting.value)), [setting.value]);

  const value = Number(input);
  const valid = Number.isInteger(value) && value >= setting.min && value <= setting.max;
  const changed = valid && value !== setting.value;

  /** Salva o valor novo. Vale na hora. */
  async function save() {
    if (!changed) return;
    setSaving(true);
    try {
      await callRpc("save_backoffice_app_setting", { p_key: setting.key, p_value: value });
      toast.success(`${setting.label}: ${value}.`);
      onSaved();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-foreground">{setting.label}</span>
        {setting.description && (
          <span className="text-xs text-muted-foreground">{setting.description}</span>
        )}
        <span className="text-xs text-muted-foreground">
          De {setting.min} a {setting.max}. Padrão: {setting.default}.
        </span>
      </div>
      <div className="flex flex-col gap-1 lg:items-end">
        <div className="flex items-end gap-2">
          <Input
            type="number"
            inputMode="numeric"
            aria-label={setting.label}
            min={setting.min}
            max={setting.max}
            step={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={saving}
            className="h-10 w-28 rounded-none bg-card border border-border text-[13px]"
          />
          <Button
            onClick={save}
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
        {!valid && input !== "" && (
          <span className="text-xs text-destructive">
            O valor vai de {setting.min} a {setting.max}.
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {setting.updated_at
            ? `Alterado em ${formatInline(setting.updated_at)}${setting.updated_by ? ` por ${setting.updated_by}` : ""}.`
            : "Nunca alterado: vale o padrão."}
        </span>
      </div>
    </div>
  );
}

// ============================================================================
// PÁGINA
// ============================================================================

/** Tela Parâmetros: os parâmetros do app, por assunto, cada um com o seu "Salvar". */
function SettingsPage() {
  const [rows, setRows] = useState<AppSetting[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true; // ignora a resposta de uma busca já trocada
    setLoading(true);
    setError(null);
    callRpc<{ rows: AppSetting[] }>("get_backoffice_app_settings")
      .then((data) => active && setRows(data.rows))
      .catch((caught: Error) => {
        if (!active) return;
        setRows(null);
        setError(caught.message);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  return (
    <div className="font-sans space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Parâmetros</h1>
          <p className="text-sm text-muted-foreground">
            Parâmetros do app que não são de rota. As telas de cada assunto só mostram o valor.
          </p>
        </div>
        <Button
          onClick={reload}
          disabled={loading}
          className="cta-gradient border-0 rounded-none text-white"
        >
          <RefreshCw className={`mr-2 h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      {error && (
        <div className="rounded-none border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <strong>Erro:</strong> {error}
        </div>
      )}

      {loading && !rows ? (
        <div className="rounded-none border border-border bg-card p-10 text-center text-sm text-muted-foreground shadow-xs">
          <div className="flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-brand-accent" /> Carregando informações...
          </div>
        </div>
      ) : (
        bySubject(rows ?? []).map(([subject, settings]) => (
          <div
            key={subject}
            className="rounded-none border border-border bg-card flex flex-col overflow-hidden shadow-xs"
          >
            <div className="border-b border-border px-4 py-3 bg-muted/50 text-xs font-medium text-muted-foreground">
              {subject}
            </div>
            <div className="divide-y divide-border">
              {settings.map((setting) => (
                <SettingRow key={setting.key} setting={setting} onSaved={reload} />
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
