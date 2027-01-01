/**
 * @fileoverview Backoffice — painel "Passos": o caminho de uma simulação ou de uma consulta, passo a passo
 * @path src/components/backoffice/StepsPanel.tsx
 *
 * Abre por cima do painel lateral das telas Simulações e Consultas (botão "Passos", no meio do rodapé). Lista os eventos
 * gravados em `simulation_events`, do primeiro ao último:
 * - linha compacta: data e hora, etapa (ação), quem fez (origem), tela e situação, com ícone e texto (nunca só cor);
 * - a seta no fim da linha abre o resto: motivo, mensagem, código HTTP, quando foi fechado, local, aparelho e, só para
 *   admin, o conteúdo do passo (`raw_payload`, já mascarado no banco).
 * Nomes em português de `src/features/reports/event-names.ts`, os mesmos do relatório Falhas.
 * Simulação: os passos dela e, da mesma visita e atualização, os que vieram antes de ela existir (ex.: falha do IBGE).
 * Consulta: todos os passos da visita.
 *
 * [BANCO] RPCs (mesmo escopo do detalhe de cada tela; fora dele, { error })
 *   get_backoffice_simulation_events(p_simulation_id uuid) -> jsonb { rows } ou { error: "forbidden" | "not_found" }
 *   get_backoffice_consult_events(p_visit_update_id uuid) -> jsonb { rows } ou { error: "forbidden" | "not_found" }
 *
 * create or replace function public.get_backoffice_simulation_events(p_simulation_id uuid)
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 *   v_allowed_partners jsonb;
 *   v_allowed_products jsonb;
 *   v_sim record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     return jsonb_build_object('error', 'forbidden');
 *   end if;
 *
 *   -- Mesmo escopo do detalhe da simulação (get_backoffice_simulation_details)
 *   v_allowed_partners := v_actor.allowed_partners;
 *   v_allowed_products := v_actor.allowed_products;
 *   if v_actor.role in ('admin', 'manager') then
 *     v_allowed_partners := '["*"]'::jsonb;
 *     v_allowed_products := '["*"]'::jsonb;
 *   end if;
 *
 *   select s.id, s.visit_id, s.raw_payload->>'visit_update_id' as visit_update_id into v_sim
 *     from public.simulations s
 *    where s.id = p_simulation_id
 *      and (v_allowed_partners is null or v_allowed_partners ? '*' or v_allowed_partners ? s.partner_id::text)
 *      and (v_allowed_products is null or v_allowed_products ? '*' or v_allowed_products ? s.product_id::text);
 *   if v_sim.id is null then
 *     return jsonb_build_object('error', 'not_found');
 *   end if;
 *
 *   -- Os passos da simulação e, da mesma visita e da mesma atualização, os que vieram antes de ela existir (ex.: falha do IBGE)
 *   return jsonb_build_object('rows', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *              'id', e.id, 'created_at', e.created_at, 'processed_at', e.processed_at,
 *              'origin', e.origin, 'event', e.event, 'step', e.step, 'status', e.status, 'reason', e.reason,
 *              'error_message', e.error_message, 'http_status', e.raw_payload->'http_status', 'product_id', e.product_id,
 *              'country', e.country, 'state', e.state, 'city', e.city, 'device_type', e.device_type, 'operating_system', e.operating_system,
 *              'raw_payload', case when v_actor.role = 'admin' then e.raw_payload end)
 *            order by e.created_at, e.id)
 *       from public.simulation_events e
 *      where e.simulation_id = v_sim.id
 *         or (e.simulation_id is null and e.visit_id = v_sim.visit_id and e.visit_update_id::text = v_sim.visit_update_id)), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_simulation_events(uuid) from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_simulation_events(uuid) to authenticated;
 * comment on function public.get_backoffice_simulation_events(uuid) is 'Backoffice: Simulações — passos de uma simulação (simulation_events), do primeiro ao último, com os da mesma visita e atualização que vieram antes de ela existir. Mesmo escopo do detalhe; o conteúdo do passo (raw_payload, mascarado) só para admin.';
 *
 * create or replace function public.get_backoffice_consult_events(p_visit_update_id uuid)
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor record;
 *   v_allowed_partners jsonb;
 *   v_allowed_products jsonb;
 *   v_visit_id uuid;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null then
 *     return jsonb_build_object('error', 'forbidden');
 *   end if;
 *
 *   -- Mesmo escopo do detalhe da consulta (get_backoffice_consult_details)
 *   v_allowed_partners := v_actor.allowed_partners;
 *   v_allowed_products := v_actor.allowed_products;
 *   if v_actor.role in ('admin', 'manager') then
 *     v_allowed_partners := '["*"]'::jsonb;
 *     v_allowed_products := '["*"]'::jsonb;
 *   end if;
 *
 *   select vu.visit_id into v_visit_id
 *     from public.visit_updates vu
 *    where vu.id = p_visit_update_id
 *      and (v_allowed_partners is null or v_allowed_partners ? '*' or v_allowed_partners ? vu.partner_id::text)
 *      and (v_allowed_products is null or v_allowed_products ? '*' or v_allowed_products ? vu.product_id::text);
 *   if v_visit_id is null then
 *     return jsonb_build_object('error', 'not_found');
 *   end if;
 *
 *   -- Todos os passos da visita, do primeiro ao último (inclusive as consultas que falharam)
 *   return jsonb_build_object('rows', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *              'id', e.id, 'created_at', e.created_at, 'processed_at', e.processed_at,
 *              'origin', e.origin, 'event', e.event, 'step', e.step, 'status', e.status, 'reason', e.reason,
 *              'error_message', e.error_message, 'http_status', e.raw_payload->'http_status', 'product_id', e.product_id,
 *              'country', e.country, 'state', e.state, 'city', e.city, 'device_type', e.device_type, 'operating_system', e.operating_system,
 *              'raw_payload', case when v_actor.role = 'admin' then e.raw_payload end)
 *            order by e.created_at, e.id)
 *       from public.simulation_events e
 *      where e.visit_id = v_visit_id), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_consult_events(uuid) from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_consult_events(uuid) to authenticated;
 * comment on function public.get_backoffice_consult_events(uuid) is 'Backoffice: Consultas — passos da visita da consulta (simulation_events), do primeiro ao último, inclusive as consultas que falharam. Mesmo escopo do detalhe; o conteúdo do passo (raw_payload, mascarado) só para admin.';
 *
 * Histórico:
 * - 01/01/2027: sai o texto de ajuda do cabeçalho; fica só o que identifica a simulação ou a consulta.
 * - 01/01/2027: criação, nas telas Simulações e Consultas.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  CircleX,
  Clock,
  EyeOff,
  Loader2,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { ACTIONS, ORIGINS, REASONS, STATUSES, STEPS, nameOf } from "@/features/reports/event-names";

/** Um passo, como a RPC devolve. */
export type StepRow = {
  id: string;
  created_at: string;
  processed_at: string | null;
  origin: string;
  event: string;
  step: string | null;
  status: string;
  reason: string | null;
  error_message: string | null;
  http_status: number | string | null;
  product_id: number | null;
  country: string | null;
  state: string | null;
  city: string | null;
  device_type: string | null;
  operating_system: string | null;
  /** Só para admin; para os outros perfis vem vazio. */
  raw_payload: unknown;
};

/** De onde vêm os passos: a simulação ou a consulta aberta no painel. */
export type StepsSource =
  { kind: "simulation"; simulationId: string } | { kind: "consult"; visitUpdateId: string };

/** Ícone e cor de cada situação. */
/** Cores dos tokens de situação do design system (`--status-*`, src/index.css), as mesmas da lista de Simulações. */
const STATUS_LOOK: Record<string, { icon: LucideIcon; className: string }> = {
  success: { icon: CheckCircle2, className: "text-status-approved" },
  failed: { icon: CircleX, className: "text-status-rejected" },
  refused: { icon: Ban, className: "text-status-pending" },
  ignored: { icon: EyeOff, className: "text-status-neutral" },
  pending: { icon: Clock, className: "text-status-neutral" },
};

/** Data (dd/mm/aa) e hora com segundos, de São Paulo. */
export function formatStepDate(iso: string): string {
  const date = new Date(iso);
  const options = { timeZone: "America/Sao_Paulo" } as const;
  return `${date.toLocaleDateString("pt-BR", { ...options, day: "2-digit", month: "2-digit", year: "2-digit" })} ${date.toLocaleTimeString("pt-BR", { ...options, hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
}

/** Busca os passos pela RPC da tela. Erro ou fora do escopo: mensagem para a tela. */
async function loadSteps(source: StepsSource): Promise<StepRow[]> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
    args: object,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
  const { data, error } =
    source.kind === "simulation"
      ? await rpc("get_backoffice_simulation_events", { p_simulation_id: source.simulationId })
      : await rpc("get_backoffice_consult_events", { p_visit_update_id: source.visitUpdateId });
  const result = data as { rows?: StepRow[]; error?: string } | null;
  if (error || !result || result.error || !Array.isArray(result.rows))
    throw new Error("Não foi possível carregar os passos.");
  return result.rows;
}

/** Um campo do detalhe aberto: nome em cima, valor embaixo. Vazio não aparece. */
function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="text-xs text-foreground break-words">{value}</div>
    </div>
  );
}

/** Uma linha da lista: compacta, com a seta para abrir o resto. */
function StepItem({ row, index }: { row: StepRow; index: number }) {
  const [open, setOpen] = useState(false);
  const look = STATUS_LOOK[row.status] ?? STATUS_LOOK.ignored;
  const Icon = look.icon;
  const place = [row.city, row.state, row.country]
    .filter((part) => part && part !== "N/A")
    .join(" / ");
  const device = [row.device_type, row.operating_system].filter(Boolean).join(" · ");
  return (
    <li className="border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="w-full text-left px-3 py-2.5 flex items-start gap-3 hover:bg-muted transition-colors"
      >
        <span className="mt-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums w-5 shrink-0">
          {index + 1}
        </span>
        <span className="flex-1 min-w-0 space-y-0.5">
          <span className="block text-xs font-bold text-foreground">
            {nameOf(ACTIONS, row.event)}
          </span>
          <span className="block text-[11px] text-muted-foreground">
            {formatStepDate(row.created_at)} · {nameOf(ORIGINS, row.origin)}
            {row.step ? ` · ${nameOf(STEPS, row.step)}` : ""}
          </span>
        </span>
        <span
          className={`flex items-center gap-1 text-[11px] font-semibold shrink-0 ${look.className}`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden /> {nameOf(STATUSES, row.status)}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          aria-label={open ? "Fechar detalhes" : "Abrir detalhes"}
        />
      </button>
      {open && (
        <div className="border-t border-border px-3 py-3 grid grid-cols-2 gap-3 bg-muted/30">
          <Detail label="Motivo" value={row.reason ? nameOf(REASONS, row.reason) : null} />
          <Detail label="HTTP" value={row.http_status != null ? String(row.http_status) : null} />
          <div className="col-span-2">
            <Detail label="Mensagem" value={row.error_message} />
          </div>
          <Detail
            label="Fechado em"
            value={row.processed_at ? formatStepDate(row.processed_at) : null}
          />
          <Detail label="Local" value={place || null} />
          <Detail label="Aparelho" value={device || null} />
          {row.raw_payload != null && (
            <details className="col-span-2">
              <summary className="cursor-pointer text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Conteúdo do passo
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto bg-card border border-border p-2 text-[10px] leading-relaxed text-foreground whitespace-pre-wrap break-all">
                {JSON.stringify(row.raw_payload, null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Painel "Passos", por cima do painel da tela. `source` vazio fecha o painel.
 * `subtitle`: o que identifica a simulação ou a consulta (ex.: produto e data).
 */
export function StepsPanel({
  source,
  subtitle,
  onClose,
}: {
  source: StepsSource | null;
  subtitle?: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<StepRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!source) return;
    let active = true; // ignora a resposta de um painel já trocado
    setRows(null);
    setError(null);
    loadSteps(source)
      .then((data) => active && setRows(data))
      .catch((caught: Error) => active && setError(caught.message));
    return () => {
      active = false;
    };
  }, [source]);

  const title = source?.kind === "consult" ? "Passos da consulta" : "Passos da simulação";
  return (
    <Sheet open={!!source} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full sm:max-w-lg flex flex-col h-full p-0 overflow-hidden bg-card rounded-none">
        <SheetHeader className="p-4 border-b border-border text-left space-y-1">
          <SheetTitle className="page-header-title">{title}</SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {subtitle ?? ""}
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4 bg-background">
          {error ? (
            <div className="rounded-none border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              {error}
            </div>
          ) : rows === null ? (
            <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-brand-accent" /> Carregando os passos...
            </div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted-foreground">
              Nenhum passo gravado.
            </div>
          ) : (
            <ol className="space-y-2">
              {rows.map((row, index) => (
                <StepItem key={row.id} row={row} index={index} />
              ))}
            </ol>
          )}
        </div>
        <div className="p-4 bg-card border-t border-border shrink-0">
          <Button
            onClick={onClose}
            className="cta-gradient border-0 w-full rounded-none text-xs text-white h-10 font-bold"
          >
            Voltar
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
