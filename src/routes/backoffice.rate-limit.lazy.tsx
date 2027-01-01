/**
 * ============================================================================
 * @fileoverview Wallet SBX Financiamentos — Rate limit (Backoffice)
 * @module Backoffice/RateLimit
 * @route /backoffice/rate-limit
 * @path src/routes/backoffice.rate-limit.lazy.tsx
 *
 * @description
 * Lista os estouros do limite de chamadas de todas as Edge Functions, do site e do
 * backoffice (tabela `edge_rate_limit_blocks`, gravada pela `check_rate_limit`; ver
 * `supabase/functions/_shared/rate-limit.ts`). Mesmo formato da tela Auditoria.
 *
 * Regras:
 * 1. Uma linha por função + IP + janela estourada, do bloqueio mais novo para o mais antigo.
 * 2. Filtros: período (pelo último bloqueio) e busca por função ou IP. Valem também para os
 *    cartões de totais.
 * 3. Clique na linha: painel lateral com todas as transações do IP, numa lista só, por data:
 *    visitas ao site (`visits`) e acessos ao backoffice (`login_history`), com a origem de cada
 *    uma. Sem nenhuma: "Nenhuma transação deste IP".
 * 4. Os bloqueios ficam 90 dias no banco (job `edge_rate_limits_cleanup`).
 * 5. Limite de cada função (chamadas por minuto por IP): só mostrado aqui, num quadro, com o link para mudar em
 *    Configuração › Parâmetros. Vem da `get_backoffice_app_settings` (assunto "Rate limit"); o padrão é o do `registry.ts`.
 *
 * =========================================================================
 * ⚙️ DEPENDÊNCIA DE INFRAESTRUTURA (POSTGRESQL RPCs)
 * =========================================================================
 * Para que esta tela funcione, estas 3 Stored Procedures DEVEM existir (a 3ª é a da tela Parâmetros, só lida aqui):
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 1: Lista de bloqueios
 * -------------------------------------------------------------------------
 * RPC:       get_backoffice_rate_limit_blocks(p_limit, p_offset, p_date_from, p_date_to, p_search)
 * Versão:    1 (23/12/2026)
 * Migration: 20261217210000_baseline.sql (incorporou a 20261223150000)
 *
 * O que faz, na ordem:
 *   a) confere quem chama (current_backoffice_actor); quem não é admin recebe null;
 *   b) limita a página a 200 linhas e trata % e _ da busca como texto comum;
 *   c) separa a chave "função:IP" no primeiro ":" (o IPv6 também tem ":");
 *   d) devolve os totais dos cartões, já com os filtros (`total`, `blocked_calls`,
 *      `unique_functions`, `unique_ips`), e `rows` (a página pedida).
 *
 * CREATE OR REPLACE FUNCTION public.get_backoffice_rate_limit_blocks(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_search text DEFAULT NULL::text)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *   v_actor RECORD;
 *   v_pattern TEXT;
 *   v_result JSONB;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *     RETURN NULL;
 *   END IF;
 *
 *   p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
 *   p_offset := GREATEST(COALESCE(p_offset, 0), 0);
 *   -- % e _ digitados na busca valem como texto, não como curinga.
 *   v_pattern := '%' || replace(replace(replace(NULLIF(btrim(p_search), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
 *
 *   WITH blocks AS (
 *     -- bucket_key = "função:IP". Corta só no primeiro ":", porque IPv6 também tem ":".
 *     SELECT
 *       split_part(b.bucket_key, ':', 1) AS function_name,
 *       substr(b.bucket_key, strpos(b.bucket_key, ':') + 1) AS ip_address,
 *       b.window_start, b.blocked_count, b.max_requests, b.window_seconds, b.last_blocked_at
 *     FROM edge_rate_limit_blocks b
 *     WHERE (p_date_from IS NULL OR b.last_blocked_at >= p_date_from)
 *       AND (p_date_to IS NULL OR b.last_blocked_at <= p_date_to)
 *   ), filtered AS (
 *     SELECT * FROM blocks k
 *     WHERE v_pattern IS NULL OR k.function_name ILIKE v_pattern OR k.ip_address ILIKE v_pattern
 *   ), paged AS (
 *     SELECT * FROM filtered f
 *     ORDER BY f.last_blocked_at DESC, f.function_name, f.ip_address
 *     LIMIT p_limit OFFSET p_offset
 *   )
 *   SELECT jsonb_build_object(
 *     'total', (SELECT count(*) FROM filtered),
 *     'blocked_calls', (SELECT COALESCE(sum(f.blocked_count), 0) FROM filtered f),
 *     'unique_functions', (SELECT count(DISTINCT f.function_name) FROM filtered f),
 *     'unique_ips', (SELECT count(DISTINCT f.ip_address) FROM filtered f),
 *     'rows', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.last_blocked_at DESC, p.function_name, p.ip_address) FROM paged p), '[]'::jsonb)
 *   ) INTO v_result;
 *
 *   RETURN v_result;
 * END;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 2: Transações de um IP (painel lateral)
 * -------------------------------------------------------------------------
 * RPC:       get_backoffice_ip_transactions(p_ip_address, p_limit, p_offset)
 * Versão:    1 (23/12/2026)
 * Migration: 20261217210000_baseline.sql (incorporou a 20261223150000)
 *
 * O que faz, na ordem:
 *   a) confere quem chama, como na Procedure 1;
 *   b) junta `visits` (source = visit) e `login_history` (source = backoffice) do IP;
 *   c) corta do endereço o que vem depois de "?" (pode ter identificadores da sessão);
 *   d) devolve `total` e `rows`, da transação mais nova para a mais antiga.
 * Não devolve dado pessoal de cliente, só o e-mail do usuário do backoffice (como a
 * Auditoria): não precisa de log_pii_view.
 *
 * CREATE OR REPLACE FUNCTION public.get_backoffice_ip_transactions(p_ip_address text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *   v_actor RECORD;
 *   v_result JSONB;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *     RETURN NULL;
 *   END IF;
 *
 *   p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
 *   p_offset := GREATEST(COALESCE(p_offset, 0), 0);
 *
 *   WITH transactions AS (
 *     -- Endereço sem o que vem depois de "?" (pode ter identificadores da sessão).
 *     SELECT v.id, 'visit' AS source, v.created_at, v.action AS event, NULL::boolean AS success,
 *       split_part(v.target_url, '?', 1) AS page, NULL::text AS email,
 *       v.country, v.state, v.city, v.device_type, v.operating_system
 *     FROM visits v
 *     WHERE v.ip_address = p_ip_address
 *     UNION ALL
 *     SELECT lh.id, 'backoffice', lh.created_at, lh.event, lh.success,
 *       split_part(lh.origin_page, '?', 1), lh.email,
 *       lh.country, lh.state, lh.city, lh.device_type, lh.operating_system
 *     FROM login_history lh
 *     WHERE lh.ip_address = p_ip_address
 *   ), paged AS (
 *     SELECT * FROM transactions t
 *     ORDER BY t.created_at DESC, t.id
 *     LIMIT p_limit OFFSET p_offset
 *   )
 *   SELECT jsonb_build_object(
 *     'total', (SELECT count(*) FROM transactions),
 *     'rows', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC, p.id) FROM paged p), '[]'::jsonb)
 *   ) INTO v_result;
 *
 *   RETURN v_result;
 * END;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * PROCEDURE 3: Limite de cada função (leitura)
 * -------------------------------------------------------------------------
 * RPC:       get_backoffice_app_settings() -> jsonb { rows } (a tela usa as do assunto "Rate limit"). Só admin.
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
 * Permissões:
 * REVOKE ALL ON FUNCTION public.get_backoffice_rate_limit_blocks(integer, integer, timestamp with time zone, timestamp with time zone, text) FROM PUBLIC, anon;
 * GRANT EXECUTE ON FUNCTION public.get_backoffice_rate_limit_blocks(integer, integer, timestamp with time zone, timestamp with time zone, text) TO authenticated;
 * REVOKE ALL ON FUNCTION public.get_backoffice_ip_transactions(text, integer, integer) FROM PUBLIC, anon;
 * GRANT EXECUTE ON FUNCTION public.get_backoffice_ip_transactions(text, integer, integer) TO authenticated;
 *
 * Versões das RPCs:
 * - 1 (23/12/2026): criação das duas.
 *
 * Ao mudar uma RPC: migration nova, SQL e versão atualizados aqui.
 *
 * Histórico da tela:
 * - 01/01/2027: quadro com o limite de cada função (só mostrado; muda na tela Parâmetros).
 * - 25/12/2026: comentários nas funções que não tinham (v107). Nada muda na tela.
 * - 23/12/2026: criada.
 * ============================================================================
 */

import { Link, createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import type { DateRange } from "react-day-picker";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
import { useIsMobile } from "@/hooks/use-mobile";
import { supabase } from "@/integrations/supabase/client";

export const Route = createLazyFileRoute("/backoffice/rate-limit")({ component: RateLimitPage });

// ============================================================================
// TIPOS E CONSTANTES
// ============================================================================

type BlockRow = {
  function_name: string;
  ip_address: string;
  window_start: string;
  blocked_count: number;
  max_requests: number;
  window_seconds: number;
  last_blocked_at: string;
};

type TransactionRow = {
  id: string;
  source: "visit" | "backoffice";
  created_at: string;
  event: string | null;
  success: boolean | null;
  page: string | null;
  email: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  device_type: string | null;
  operating_system: string | null;
};

type PagedResult<T> = { total: number; rows: T[] };

/** Página da lista, com os totais dos cartões. */
type BlocksResult = PagedResult<BlockRow> & {
  blocked_calls: number;
  unique_functions: number;
  unique_ips: number;
};

const PAGE_SIZE = 50;

const PERIOD_OPTIONS = [
  { id: "1", label: "Último 1 dia" },
  { id: "7", label: "Últimos 7 dias" },
  { id: "30", label: "Últimos 30 dias" },
  { id: "90", label: "Últimos 90 dias" },
  { id: "all", label: "Todo o período" },
];

const SOURCE_LABEL: Record<TransactionRow["source"], string> = {
  visit: "Visita",
  backoffice: "Backoffice",
};

/** Ações da visita (nomes da tela Consultas) e eventos do backoffice (nomes da Auditoria). */
const EVENT_LABEL: Record<string, string> = {
  VISIT: "Página aberta",
  CONSULT: "Consulta",
  SIMULATE: "Simulação",
  REDIRECT: "Parceiro",
  CONTACT: "Contato",
  login: "Login",
  logout: "Logout",
  failed_attempt: "Falha na autenticação",
  blocked: "Acesso bloqueado",
  refresh: "Atualização de Sessão",
  page_view: "Página visitada",
  pii_view: "Acesso a dados pessoais",
};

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

/** Início e fim do filtro; no personalizado, o último dia entra inteiro. */
function getPeriodDates(period: string, customRange?: DateRange) {
  if (period === "custom" && customRange?.from) {
    const end = new Date(customRange.to ?? customRange.from);
    end.setHours(23, 59, 59, 999);
    return { from: customRange.from.toISOString(), to: end.toISOString() };
  }
  if (period === "custom" || period === "all") return { from: null, to: null };
  const start = new Date();
  start.setDate(start.getDate() - Number(period));
  return { from: start.toISOString(), to: null };
}

/** RPCs ainda fora do types.ts gerado: chamadas pelo nome, como na tela do Sandbox. */
async function callRpc<T>(name: string, args: object): Promise<T> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
    rpcArgs: object,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
  const { data, error } = await rpc(name, args);
  if (error || !data) throw new Error("Não foi possível carregar as informações.");
  return data as T;
}

// ============================================================================
// COMPONENTES
// ============================================================================

/** Cartão de total, igual ao da Auditoria. */
function StatCard({
  label,
  value,
  tone = "default",
  highlight = false,
}: {
  label: string;
  value: number;
  tone?: "default" | "danger";
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-none border border-border p-4 flex flex-col justify-between shadow-xs ${highlight ? "bg-accent" : "bg-card"}`}
    >
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground whitespace-nowrap">
        {label}
      </div>
      <div
        className={`mt-2 text-xl font-semibold tracking-tight whitespace-nowrap ${tone === "danger" ? "text-destructive" : "text-foreground"}`}
      >
        {value.toLocaleString("pt-BR")}
      </div>
    </div>
  );
}

/** Filtro de período, no mesmo formato da Auditoria. */
function PeriodFilter({
  period,
  customRange,
  onPeriod,
  onCustomRange,
  className,
}: {
  period: string;
  customRange: DateRange | undefined;
  onPeriod: (period: string) => void;
  onCustomRange: (range: DateRange | undefined) => void;
  className: string;
}) {
  const isMobile = useIsMobile();
  return (
    <Popover modal={isMobile}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={`rounded-none gap-2 bg-card border-border text-foreground justify-between shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary ${className}`}
        >
          <span className="truncate">
            Período:{" "}
            {period === "custom"
              ? "Personalizado"
              : PERIOD_OPTIONS.find((option) => option.id === period)?.label}
          </span>
          <ChevronDown className="h-3 w-3 opacity-40 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[calc(100vw-3rem)] sm:w-auto p-0 rounded-none border-border shadow-xs"
        align="start"
      >
        <Command className="bg-card">
          <CommandList
            className="max-h-56 overflow-y-auto overscroll-contain touch-pan-y"
            style={{ WebkitOverflowScrolling: "touch" }}
            onWheelCapture={(e) => e.stopPropagation()}
          >
            <CommandGroup>
              {PERIOD_OPTIONS.map((option) => (
                <CommandItem
                  key={option.id}
                  onSelect={() => onPeriod(option.id)}
                  className="rounded-none text-foreground cursor-pointer hover:bg-accent"
                >
                  {option.label}
                </CommandItem>
              ))}
            </CommandGroup>
            <div className="p-2 border-t border-border">
              <p className="text-xs font-bold px-2 mb-2 text-muted-foreground">Personalizado:</p>
              <Calendar
                mode="range"
                selected={customRange}
                onSelect={(range) => {
                  onCustomRange(range);
                  onPeriod("custom");
                }}
                numberOfMonths={1}
              />
            </div>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Anterior / Próxima, com a faixa mostrada. */
function Pager({
  page,
  total,
  count,
  loading,
  onPage,
}: {
  page: number;
  total: number;
  count: number;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  if (total <= PAGE_SIZE) return null;
  const buttonClass =
    "h-8 text-xs rounded-none border-border text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary";
  return (
    <div className="flex shrink-0 items-center justify-between px-4 py-3 border-t border-border bg-muted">
      <div className="text-xs text-muted-foreground font-medium">
        {count === 0
          ? "Nenhum resultado"
          : `${page * PAGE_SIZE + 1} a ${page * PAGE_SIZE + count} de ${total.toLocaleString("pt-BR")}`}
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPage(page - 1)}
          disabled={page === 0 || loading}
          className={buttonClass}
        >
          <ChevronLeft className="mr-1 h-3.5 w-3.5" />
          Anterior
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPage(page + 1)}
          disabled={(page + 1) * PAGE_SIZE >= total || loading}
          className={buttonClass}
        >
          Próxima
          <ChevronRight className="ml-1 h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

/** Painel lateral: todas as transações do IP da linha clicada (regra 3). */
function IpTransactionsPanel({ block, onClose }: { block: BlockRow | null; onClose: () => void }) {
  const ipAddress = block?.ip_address ?? null;
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<PagedResult<TransactionRow> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(0);
    setResult(null);
  }, [ipAddress]);

  useEffect(() => {
    if (!ipAddress) return;
    let active = true; // ignora a resposta de um IP ou página já trocados
    setLoading(true);
    setError(null);
    callRpc<PagedResult<TransactionRow>>("get_backoffice_ip_transactions", {
      p_ip_address: ipAddress,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    })
      .then((data) => active && setResult(data))
      .catch((caught: Error) => active && setError(caught.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [ipAddress, page]);

  return (
    <Sheet open={!!block} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl p-0 flex flex-col rounded-none bg-card border-l border-border"
      >
        {block && (
          <>
            <div className="p-6 border-b border-border bg-card shrink-0">
              <SheetHeader className="space-y-1 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-foreground uppercase tracking-wider">
                    Transações do IP
                  </span>
                  {loading && <Loader2 className="h-3 w-3 animate-spin text-brand-accent" />}
                </div>
                <SheetTitle className="text-lg sm:text-xl font-bold text-foreground break-all text-left w-full">
                  {block.ip_address}
                </SheetTitle>
                {result && result.total > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {result.total.toLocaleString("pt-BR")}{" "}
                    {result.total === 1 ? "transação" : "transações"}, entre visitas ao site e
                    acessos ao backoffice.
                  </p>
                )}
              </SheetHeader>
            </div>

            <div className="flex-1 overflow-y-auto">
              {error ? (
                <div className="p-6 text-xs font-medium text-destructive">{error}</div>
              ) : !result ? (
                <div className="flex items-center justify-center gap-2 p-10 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-brand-accent" /> Carregando
                  informações...
                </div>
              ) : result.rows.length === 0 ? (
                <p className="p-10 text-center text-xs text-muted-foreground">
                  Nenhuma transação deste IP
                </p>
              ) : (
                <ul>
                  {result.rows.map((row) => {
                    const when = formatDateTime(row.created_at);
                    const place = [row.city, row.state, row.country]
                      .filter((value) => value && value !== "N/A")
                      .join(" · ");
                    return (
                      <li
                        key={`${row.source}-${row.id}`}
                        className="flex gap-4 border-b border-border px-6 py-3 text-xs"
                      >
                        <div className="w-[70px] shrink-0 text-muted-foreground">
                          <div className="font-bold text-foreground">{when.date}</div>
                          <div>{when.time}</div>
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5 text-muted-foreground">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-accent text-foreground">
                              {SOURCE_LABEL[row.source]}
                            </span>
                            <span className="font-medium text-foreground">
                              {EVENT_LABEL[row.event ?? ""] ?? row.event ?? "—"}
                            </span>
                            {row.success === false && (
                              <span className="font-bold text-destructive">Falha</span>
                            )}
                          </div>
                          <div className="break-all text-foreground">{row.page || "—"}</div>
                          {row.email && <div className="break-all">{row.email}</div>}
                          <div className="text-[11px]">
                            {place || "—"} · {row.device_type || "—"} ·{" "}
                            {row.operating_system || "—"}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <Pager
              page={page}
              total={result?.total ?? 0}
              count={result?.rows.length ?? 0}
              loading={loading}
              onPage={setPage}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ============================================================================
// TELA
// ============================================================================
/** Limite de uma função, como a tela Parâmetros devolve (assunto "Rate limit"). */
type FunctionLimit = { key: string; value: number; default: number };

/** Quadro só de leitura: o limite de cada função, com o link para mudar em Parâmetros. */
function LimitsPanel() {
  const [limits, setLimits] = useState<FunctionLimit[] | null>(null);

  useEffect(() => {
    let active = true;
    callRpc<{ rows: (FunctionLimit & { subject: string })[] }>("get_backoffice_app_settings", {})
      .then((data) => active && setLimits(data.rows.filter((row) => row.subject === "Rate limit")))
      .catch(() => active && setLimits([]));
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="rounded-none border border-border bg-card shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 bg-muted/50">
        <span className="text-xs font-medium text-muted-foreground">
          Limite de cada função (chamadas por minuto por IP)
        </span>
        <Link
          to="/backoffice/settings"
          className="text-xs text-primary underline-offset-2 hover:underline"
        >
          Mudar em Configuração › Parâmetros
        </Link>
      </div>
      {limits === null ? (
        <div className="p-4 text-xs text-muted-foreground">Carregando...</div>
      ) : limits.length === 0 ? (
        <div className="p-4 text-xs text-muted-foreground">Não foi possível carregar os limites.</div>
      ) : (
        <div className="grid gap-x-6 gap-y-1 p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          {limits.map((limit) => (
            <div key={limit.key} className="flex justify-between gap-2">
              <span className="text-muted-foreground">{limit.key.replace("rate_limit.", "")}</span>
              <span className="font-medium text-foreground">
                {limit.value}
                {limit.value !== limit.default ? ` (padrão ${limit.default})` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Tela Rate limit: lista as chamadas barradas por passar do limite. Período, busca e página são resolvidos no banco
 * (RPC get_backoffice_rate_limit_blocks); trocar o período ou a busca volta para a primeira página.
 * `reloadKey` só existe para o botão "Atualizar": mudar o número refaz a busca com os mesmos filtros.
 */
function RateLimitPage() {
  const [result, setResult] = useState<BlocksResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("7");
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [selectedBlock, setSelectedBlock] = useState<BlockRow | null>(null);

  // A busca só vai ao banco quando a pessoa para de digitar.
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setPage(0);
      setSearch(searchInput.trim());
    }, 400);
    return () => clearTimeout(timeoutId);
  }, [searchInput]);

  useEffect(() => {
    let active = true; // ignora a resposta de um filtro já trocado
    const { from, to } = getPeriodDates(period, customRange);
    setLoading(true);
    setError(null);
    callRpc<BlocksResult>("get_backoffice_rate_limit_blocks", {
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
      p_date_from: from,
      p_date_to: to,
      p_search: search || null,
    })
      .then((data) => active && setResult(data))
      .catch((caught: Error) => {
        if (!active) return;
        setResult(null);
        setError(caught.message);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [page, period, customRange, search, reloadKey]);

  const changePeriod = useCallback((value: string) => {
    setPage(0);
    setPeriod(value);
  }, []);

  const rows = result?.rows ?? [];
  const renderPeriodFilter = (className: string) => (
    <PeriodFilter
      period={period}
      customRange={customRange}
      onPeriod={changePeriod}
      onCustomRange={setCustomRange}
      className={className}
    />
  );

  return (
    <div className="font-sans space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Rate limit</h1>
          <p className="text-sm text-muted-foreground">
            Chamadas barradas por passar do limite de cada função, do site e do backoffice.
          </p>
        </div>
        <Button
          onClick={() => setReloadKey((key) => key + 1)}
          disabled={loading}
          className="cta-gradient border-0 rounded-none text-white"
        >
          <RefreshCw className={`mr-2 h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total de bloqueios (filtro)" value={result?.total ?? 0} />
        <StatCard label="Chamadas barradas" value={result?.blocked_calls ?? 0} tone="danger" />
        <StatCard label="Funções atingidas" value={result?.unique_functions ?? 0} />
        <StatCard label="IPs únicos" value={result?.unique_ips ?? 0} highlight />
      </div>

      <LimitsPanel />

      {error && (
        <div className="rounded-none border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <strong>Erro:</strong> {error}
        </div>
      )}

      <div className="rounded-none border border-border bg-card flex flex-col overflow-hidden shadow-xs">
        <div className="flex flex-col gap-3 border-b border-border p-4 bg-muted/50">
          <div className="lg:hidden">
            <Button
              variant="outline"
              onClick={() => setMobileFilterOpen(true)}
              className="w-full h-11 rounded-none gap-2 justify-start bg-card border-border text-foreground shadow-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"
            >
              <GradientIcon icon={Filter} size={16} /> Filtros
            </Button>
          </div>
          <div className="flex flex-col lg:flex-row lg:items-center gap-4">
            <div className="relative w-full lg:flex-1 lg:max-w-md">
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                maxLength={100}
                placeholder="Buscar por função ou IP..."
                className="h-11 w-full rounded-none bg-card border border-border pl-5 pr-12 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-foreground focus-visible:border-foreground transition-all shadow-none"
              />
              <Search className="absolute right-4 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-muted-foreground" />
            </div>
            <div className="hidden lg:flex lg:items-center lg:gap-2 lg:ml-auto">
              {renderPeriodFilter("h-10 w-[160px]")}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto w-full pb-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                <th className="px-3 py-2.5">Função</th>
                <th className="px-3 py-2.5">IP</th>
                <th className="px-3 py-2.5">Início da janela</th>
                <th className="px-3 py-2.5 text-right">Chamadas barradas</th>
                <th className="px-3 py-2.5">Limite e janela</th>
                <th className="px-3 py-2.5">Último bloqueio</th>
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
                    Nenhum registro encontrado.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const start = formatDateTime(row.window_start);
                  const last = formatDateTime(row.last_blocked_at);
                  return (
                    <tr
                      key={`${row.function_name}:${row.ip_address}:${row.window_start}`}
                      onClick={() => setSelectedBlock(row)}
                      title="Ver as transações deste IP"
                      className="border-b border-border hover:bg-muted transition-colors cursor-pointer"
                    >
                      <td className="px-3 py-2.5 font-medium text-foreground whitespace-nowrap">
                        {row.function_name}
                      </td>
                      <td className="px-3 py-2.5 text-foreground whitespace-nowrap">
                        {row.ip_address}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                        <div className="font-bold text-foreground">{start.date}</div>
                        <div>{start.time}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-foreground tabular-nums">
                        {row.blocked_count.toLocaleString("pt-BR")}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                        {row.max_requests.toLocaleString("pt-BR")} em{" "}
                        {row.window_seconds.toLocaleString("pt-BR")} s
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                        <div className="font-bold text-foreground">{last.date}</div>
                        <div>{last.time}</div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pager
          page={page}
          total={result?.total ?? 0}
          count={rows.length}
          loading={loading}
          onPage={setPage}
        />
      </div>

      {/* FILTRO NO CELULAR, no mesmo painel da Auditoria */}
      <Sheet open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
        <SheetContent
          side="bottom"
          className="rounded-none max-h-[85vh] overflow-y-auto p-6 bg-card z-50 border-t border-border"
        >
          <SheetHeader className="mb-4 text-left">
            <SheetTitle className="text-lg font-bold text-foreground">Filtros</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-4 w-full">
            <div className="w-full">
              <span className="text-xs font-medium text-muted-foreground mb-1 block">Período</span>
              {renderPeriodFilter("h-11 w-full")}
            </div>
            <Button
              onClick={() => setMobileFilterOpen(false)}
              className="cta-gradient border-0 w-full h-11 rounded-none text-white font-bold mt-2 cursor-pointer"
            >
              Aplicar Filtros
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <IpTransactionsPanel block={selectedBlock} onClose={() => setSelectedBlock(null)} />
    </div>
  );
}
