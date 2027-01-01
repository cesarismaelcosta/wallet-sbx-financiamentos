/**
 * @fileoverview Registro das simulações passo a passo — tabela simulation_events
 * @path supabase/functions/_shared/simulation-events.ts
 *
 * Cada etapa de uma simulação vira uma linha: o pedido, a sessão no parceiro, a resposta, a gravação, os termos, o envio da
 * proposta, os e-mails e os avisos (webhooks) dos parceiros. Serve para ver onde uma simulação parou, contar as falhas por
 * categoria e guardar o aviso que chegou antes de a simulação ser salva.
 *
 * - Usado por `financial-gateway` (etapas da simulação) e `financial-gateway-webhook` (avisos).
 * - As falhas de consulta ao ViaCEP, ao IBGE e à sbX entram aqui por `_shared/lookup-failures.ts`.
 * - O evento diz se a ETAPA funcionou. Negado e sem ofertas são respostas normais (`success`): o resultado do crédito fica em
 *   `simulation_updates`, e não aqui.
 * - Gravação separada da transação da simulação: se ela falha, a transação é desfeita e o evento da falha fica.
 * - Nunca atrapalha o cliente: grava em segundo plano, e erro aqui só vai para o log.
 * - `raw_payload` sem segredos e com os dados pessoais mascarados. Só o aviso pendente fica inteiro, para poder ser aplicado.
 * - Acesso: a tabela não tem permissão para ninguém (navegador, `service_role` e `db_edge_worker` inclusive). Só as três
 *   funções abaixo, com `execute` só para o `db_edge_worker`, e o relatório Falhas do backoffice, que lê por
 *   `get_backoffice_report_failures` (src/features/reports/FailuresReport.tsx).
 * - Sem limpeza automática. Apagar uma simulação ou uma visita apaga os eventos dela, pelos gatilhos
 *   `trg_delete_events_simulations` e `trg_delete_events_visits` (função `delete_simulation_events`, abaixo).
 * - Evento, status ou motivo novo: atualizar aqui, o comentário da coluna no banco e a aba Falhas da Ajuda do Sandbox
 *   e o nome no relatório (FailuresReport.tsx).
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_simulation_events
 * -------------------------------------------------------------------------
 * create or replace function public.save_simulation_events(p_events jsonb)
 * returns jsonb
 * language plpgsql
 * security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   -- Formato de um id nosso: o que vier diferente (webhook com número inventado) é gravado vazio
 *   c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
 *   v_saved integer := 0;
 * begin
 *   if p_events is null or jsonb_typeof(p_events) <> 'array' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_events');
 *   end if;
 *   if jsonb_array_length(p_events) > 50 then
 *     return jsonb_build_object('ok', false, 'error', 'too_many_events');
 *   end if;
 *
 *   with items as (
 *     select x,
 *            case when x->>'visit_id' ~ c_uuid then (x->>'visit_id')::uuid end as visit_id,
 *            case when x->>'visit_update_id' ~ c_uuid then (x->>'visit_update_id')::uuid end as visit_update_id,
 *            case when x->>'simulation_id' ~ c_uuid then (x->>'simulation_id')::uuid end as simulation_id,
 *            case when x->>'simulation_update_id' ~ c_uuid then (x->>'simulation_update_id')::uuid end as simulation_update_id,
 *            case when x->>'product_id' ~ '^[0-9]{1,6}$' then (x->>'product_id')::integer end as product_id
 *       from jsonb_array_elements(p_events) x
 *   )
 *   insert into public.simulation_events (
 *     visit_id, visit_update_id, simulation_id, simulation_update_id, product_id, step, origin, event, status, reason,
 *     error_message, ip_address, country, state, city, user_agent, device_type, operating_system, origin_details, raw_payload,
 *     processed_at, created_at
 *   )
 *   select coalesce(i.visit_id, s.visit_id),
 *          -- O webhook não traz a visita: a atualização da visita vem do último evento gravado desta simulação
 *          coalesce(i.visit_update_id, (select e.visit_update_id
 *                                         from public.simulation_events e
 *                                        where e.simulation_id = i.simulation_id
 *                                          and e.visit_update_id is not null
 *                                        order by e.created_at desc limit 1)),
 *          i.simulation_id, i.simulation_update_id,
 *          -- Produto que não existe no cadastro não é gravado: vale o da simulação e, sem ela, o da visita
 *          coalesce(p.id, s.product_id, u.product_id), left(nullif(i.x->>'step', ''), 40),
 *          left(i.x->>'origin', 40), left(i.x->>'event', 60), i.x->>'status',
 *          left(nullif(i.x->>'reason', ''), 60), left(nullif(i.x->>'error_message', ''), 1000),
 *          left(i.x->>'ip_address', 60), left(i.x->>'country', 100), left(i.x->>'state', 100), left(i.x->>'city', 200),
 *          left(i.x->>'user_agent', 500), left(i.x->>'device_type', 60), left(i.x->>'operating_system', 60),
 *          nullif(i.x->'origin_details', 'null'::jsonb),
 *          -- Conteúdo acima de 100 KB não é gravado: fica só o tamanho
 *          case when octet_length((i.x->'raw_payload')::text) > 102400
 *               then jsonb_build_object('truncated', true, 'size', octet_length((i.x->'raw_payload')::text))
 *               else nullif(i.x->'raw_payload', 'null'::jsonb) end,
 *          case when i.x->>'status' <> 'pending' then now() end,
 *          coalesce((i.x->>'created_at')::timestamptz, now())
 *     from items i
 *     left join public.simulations s on s.id = i.simulation_id
 *     left join public.product_types p on p.id = i.product_id
 *     left join public.visit_updates u on u.id = i.visit_update_id;
 *   get diagnostics v_saved = row_count;
 *
 *   return jsonb_build_object('ok', true, 'saved', v_saved);
 * exception when others then
 *   return jsonb_build_object('ok', false, 'error', 'database_error');
 * end;
 * $$;
 *
 * revoke execute on function public.save_simulation_events(jsonb) from public, anon, authenticated, service_role;
 * grant execute on function public.save_simulation_events(jsonb) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] claim_pending_simulation_events
 * -------------------------------------------------------------------------
 * create or replace function public.claim_pending_simulation_events(p_simulation_id uuid, p_external_operation_id text)
 * returns jsonb
 * language sql
 * security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 *   -- processed_at é a marca de "alguém está aplicando". Se quem marcou parou no meio, volta a valer depois de 5 minutos
 *   with claimed as (
 *     update public.simulation_events e
 *        set processed_at = now()
 *      where e.id in (
 *        -- skip locked: aviso que outro processo está reservando ou apagando é pulado, sem esperar por ele (evita deadlock)
 *        select p.id
 *          from public.simulation_events p
 *         where p.status = 'pending'
 *           and p.event = 'webhook_received'
 *           and (p.processed_at is null or p.processed_at < now() - interval '5 minutes')
 *           and (p.simulation_id = p_simulation_id
 *             or (p.simulation_id is null and p.raw_payload->>'external_operation_id' = nullif(p_external_operation_id, '')))
 *           for update skip locked)
 *     returning e.id, e.origin, e.simulation_update_id, e.origin_details, e.raw_payload, e.created_at
 *   )
 *   select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb) from claimed c;
 * $$;
 *
 * revoke execute on function public.claim_pending_simulation_events(uuid, text) from public, anon, authenticated, service_role;
 * grant execute on function public.claim_pending_simulation_events(uuid, text) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] finish_simulation_event
 * -------------------------------------------------------------------------
 * create or replace function public.finish_simulation_event(p_id uuid, p_status text, p_reason text, p_error_message text, p_simulation_id uuid, p_simulation_update_id uuid)
 * returns boolean
 * language plpgsql
 * security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * begin
 *   if p_status is null or p_status = 'pending' then
 *     return false;
 *   end if;
 *
 *   update public.simulation_events e
 *      set status = p_status,
 *          -- Sem motivo novo, fica o que o aviso já tinha: aplicado com simulation_not_found é o que chegou antes da simulação
 *          reason = coalesce(left(nullif(p_reason, ''), 60), e.reason),
 *          error_message = left(nullif(p_error_message, ''), 1000),
 *          simulation_id = coalesce(p_simulation_id, e.simulation_id),
 *          simulation_update_id = coalesce(p_simulation_update_id, e.simulation_update_id),
 *          visit_id = coalesce(e.visit_id, (select s.visit_id from public.simulations s
 *                                            where s.id = coalesce(p_simulation_id, e.simulation_id))),
 *          visit_update_id = coalesce(e.visit_update_id, (select o.visit_update_id
 *                                                           from public.simulation_events o
 *                                                          where o.simulation_id = coalesce(p_simulation_id, e.simulation_id)
 *                                                            and o.visit_update_id is not null
 *                                                          order by o.created_at desc limit 1)),
 *          product_id = coalesce(e.product_id, (select s.product_id from public.simulations s
 *                                                where s.id = coalesce(p_simulation_id, e.simulation_id))),
 *          processed_at = now()
 *    where e.id = p_id
 *      and e.status = 'pending';
 *   return found;
 * end;
 * $$;
 *
 * revoke execute on function public.finish_simulation_event(uuid, text, text, text, uuid, uuid) from public, anon, authenticated, service_role;
 * grant execute on function public.finish_simulation_event(uuid, text, text, text, uuid, uuid) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] delete_simulation_events (gatilhos trg_delete_events_simulations e trg_delete_events_visits)
 * -------------------------------------------------------------------------
 * create or replace function public.delete_simulation_events()
 * returns trigger
 * language plpgsql
 * security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * begin
 *   -- A mesma função atende aos dois gatilhos: old.id é a visita ou a simulação que acabou de ser apagada
 *   if tg_table_name = 'visits' then
 *     delete from public.simulation_events where visit_id = old.id;
 *   else
 *     delete from public.simulation_events where simulation_id = old.id;
 *   end if;
 *   return null;
 * end;
 * $$;
 *
 * revoke execute on function public.delete_simulation_events() from public, anon, authenticated, service_role;
 *
 * create or replace trigger trg_delete_events_simulations after delete on public.simulations
 *   for each row execute function public.delete_simulation_events();
 * create or replace trigger trg_delete_events_visits after delete on public.visits
 *   for each row execute function public.delete_simulation_events();
 *
 * Colunas: visit_id, visit_update_id, simulation_id, simulation_update_id, product_id (sem ligação obrigatória), step (tela),
 * origin, event, status, reason, error_message, ip_address, country, state, city, user_agent, device_type, operating_system, origin_details,
 * raw_payload, processed_at, created_at, updated_at.
 *
 * Índices, um para cada consulta que existe:
 * - `idx_simulation_events_simulation_id` (simulation_id, created_at desc): uma simulação passo a passo e a visita do aviso;
 * - `idx_simulation_events_visit_id` (visit_id): pedido recusado antes de existir simulação;
 * - `idx_simulation_events_created_at_desc` (created_at desc): eventos de um período;
 * - `idx_simulation_events_failures` (created_at desc, só failed, refused e ignored): relatório Falhas do backoffice;
 * - `idx_simulation_events_pending` (created_at, só pending): aviso guardado, na hora de aplicar.
 *
 * Histórico:
 * - 01/01/2027: toda falha guarda o código HTTP em `raw_payload.http_status`, no mesmo lugar para todos os parceiros (`withHttpStatus`):
 *   o que quem chamou pôs fica; sem ele, vem do erro (`status`, causa ou detalhe da FlowCredi).
 * - 31/12/2026: relatório Falhas do backoffice lê a tabela; o índice das falhas cobre os ignorados (v217). Só o comentário muda.
 * - 31/12/2026: origens `viacep`, `ibge` e `sbx`, com as etapas de consulta; colunas `product_id` e `step` (v216).
 * - 31/12/2026: o envio do lead tem pedido e gravação próprios (`proposal_requested` e `proposal_saved`); o aviso que chegou
 *   antes mantém o motivo depois de aplicado; aviso guardado que falha é tentado até 3 vezes (v215).
 * - 31/12/2026: criação (v215).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import type { sql as Database } from "./db.ts";
import { maskDeep, maskText } from "./alert-details.ts";
import { debugLog, logError } from "./logger.ts";
import { normalizeKey, SECRET_MASK, stripSecrets } from "./strip-secrets.ts";
import type { OriginDetails } from "./types.ts";

// ---------------------------------------------------------------------------
// TIPOS
// ---------------------------------------------------------------------------

/** Quem fez o evento. */
export type SimulationEventOrigin = "wallet" | "fandi" | "flowcredi" | "viacep" | "ibge" | "sbx";

/** Etapa da simulação (coluna `event`). */
export type SimulationEventName =
  | "simulation_requested" | "partner_session" | "simulation_result" | "simulation_saved" | "condition_chosen"
  | "proposal_requested" | "terms_accepted" | "proposal_sent" | "proposal_saved" // FlowCredi: o envio do lead
  | "webhook_received" | "email_queued"
  // Consultas das etapas (`lookup-failures.ts`): só a falha é gravada
  | "address_lookup" | "cities_lookup" | "offer_lookup" | "event_lookup" | "customer_lookup";

/** Se a etapa funcionou (coluna `status`, com CHECK no banco). `pending`: aviso esperando a simulação ser salva. */
export type SimulationEventStatus = "pending" | "success" | "failed" | "refused" | "ignored";

/** Categoria da falha (coluna `reason`): é por ela que as falhas são contadas. */
export type SimulationEventReason =
  | "partner_error" | "timeout" | "save_error" | "internal_error"
  | "validation_error" | "access_denied" | "offer_unavailable"
  | "missing_signature" | "invalid_signature" | "expired" | "invalid_payload" | "simulation_not_found"
  | "duplicate" | "no_change" | "unsupported_event";

/**
 * Tela em que o cliente estava (coluna `step`). O nome que aparece para a equipe fica na Ajuda e no relatório.
 * - `property`: Seu imóvel · `simulation`: Simulação (Seu crédito, no Car Equity) · `offers`: Ofertas · `personal_data`: Seus dados;
 * - `after_submit`: aviso do parceiro, sem o cliente na tela · `page_open`: abertura da jornada;
 * - `offer_page` e `event_page`: página do lote e do evento · `offer_list`: lista de lotes · `my_simulations`: Minhas simulações;
 * - `sign_in`: entrada do cliente que vem da sbX.
 */
export type SimulationEventStep =
  | "property" | "simulation" | "offers" | "personal_data" | "after_submit"
  | "page_open" | "offer_page" | "event_page" | "offer_list" | "my_simulations" | "sign_in";

/** Números que ligam o evento à visita e à simulação, com o produto e a tela. O que ainda não se sabe fica vazio. */
export interface SimulationEventIds {
  visit_id?: string | null;
  visit_update_id?: string | null;
  simulation_id?: string | null;
  simulation_update_id?: string | null;
  /** Produto. Sem ele, o banco usa o da simulação ou o da visita. */
  product_id?: number | string | null;
  step?: SimulationEventStep | null;
}

/** Um evento a gravar. */
export interface SimulationEvent extends SimulationEventIds {
  origin: SimulationEventOrigin;
  event: SimulationEventName;
  status: SimulationEventStatus;
  reason?: SimulationEventReason | null;
  error_message?: string | null;
  infra?: Partial<OriginDetails> | null;
  raw_payload?: unknown;
  /** Hora em que a etapa aconteceu: os eventos de uma simulação são gravados juntos, no fim. */
  created_at?: string;
}

/** Aviso pendente reservado para aplicar (`claim_pending_simulation_events`). */
export interface PendingWebhook {
  id: string;
  origin: SimulationEventOrigin;
  simulation_update_id: string | null;
  origin_details: OriginDetails | null;
  raw_payload: { external_operation_id?: string; event?: Record<string, unknown> } | null;
}

/** Como terminou um aviso: vai para `status`, `reason` e `error_message`. */
export interface WebhookOutcome {
  status: Exclude<SimulationEventStatus, "pending">;
  reason?: SimulationEventReason | null;
  error_message?: string | null;
  simulation_update_id?: string | null;
}

// ---------------------------------------------------------------------------
// LIMPEZA DO QUE É GRAVADO
// ---------------------------------------------------------------------------

/** Tamanho máximo do texto do erro. */
const MAX_ERROR = 500;

/** Tamanho máximo do conteúdo da etapa (o banco tem o mesmo limite). */
const MAX_PAYLOAD = 100 * 1024;

/** Campos com dado pessoal, normalizados (minúsculo, só letras e números). Saem mascarados do `raw_payload`. */
const PERSONAL_KEYS = new Set([
  "nome", "name", "legalname", "cliente", "nomecliente", "nomemae", "mothersname",
  "cpf", "cnpj", "cpfcnpj", "documento", "document", "documentnumber", "documentrg", "rg",
  "email", "telefone", "celular", "phone",
  "datanascimento", "birthdate", "sexo", "gender", "acceptedby",
  "logradouro", "numero", "complemento", "bairro", "cep", "postalcode", "address", "customeraddress", "customerzip",
  "placa", "placaveiculo", "licenseplate", "chassi", "renavam",
]);

/** Texto do erro sem dado pessoal nem segredo. `hidden`: nome, e-mail, documento e telefone do cliente, se conhecidos. */
export function eventErrorText(value: unknown, hidden: string[] = []): string | null {
  const raw = typeof value === "string" ? value : String((value as { message?: unknown } | null | undefined)?.message ?? "");
  let text = raw.trim();
  if (!text) return null;
  for (const item of hidden) {
    // Maiúsculas e minúsculas: o parceiro costuma devolver o nome todo em maiúsculas
    if (item.length >= 4) text = text.replace(new RegExp(item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "***");
  }
  text = maskText(text)
    .replaceAll("\u200B", "") // o separador que a máscara de e-mail põe para o Gmail não serve aqui
    .replace(/[\w-]{20,}\.[\w-]{10,}\.[\w-]{10,}|\b[A-Za-z0-9_-]{48,}\b/g, SECRET_MASK); // token ou chave
  return text.length > MAX_ERROR ? `${text.slice(0, MAX_ERROR)}…` : text;
}

/** Cópia com os campos de dado pessoal trocados por "***". */
function maskPersonal(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskPersonal);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    const isLeaf = item === null || typeof item !== "object";
    if (PERSONAL_KEYS.has(normalizeKey(key)) && isLeaf) return [key, item === null || item === "" ? item : "***"];
    return [key, maskPersonal(item)];
  }));
}

/**
 * Conteúdo da etapa pronto para gravar: sem segredos, sem o caractere que o banco recusa e dentro do limite.
 * `whole`: aviso pendente, que precisa ficar inteiro para ser aplicado depois; sem isso, os dados pessoais são mascarados.
 */
export function eventPayload(value: unknown, whole = false): unknown {
  if (value === null || value === undefined) return null;
  try {
    const clean = stripSecrets(value);
    const masked = whole ? clean : maskDeep(maskPersonal(clean));
    const text = JSON.stringify(masked).replace(/\\u0000/g, "").replaceAll("\u200B", "");
    return text.length > MAX_PAYLOAD ? { truncated: true, size: text.length } : JSON.parse(text);
  } catch {
    return { truncated: true };
  }
}

/** Categoria do erro, pelo tipo e pelo texto. O que não é conhecido é `internal_error`. */
export function eventReason(caught: unknown): SimulationEventReason {
  const err = (caught ?? {}) as { name?: string; message?: string; errorCode?: string; flowBusiness?: boolean; customerMessage?: boolean; detail?: { message?: string } };
  const text = `${err.errorCode ?? ""} ${err.message ?? ""} ${err.detail?.message ?? ""}`;
  if (err.name === "TimeoutError" || err.name === "AbortError" || /timed? ?out|timeout/i.test(text)) return "timeout";
  if (/OFFER_NOT_(FOUND|AVAILABLE)/.test(text)) return "offer_unavailable";
  if (/FORBIDDEN|INVALID_RELATIONSHIP|PROFILE_UNAVAILABLE|VISIT_NOT_FOUND/.test(text)) return "access_denied";
  if (err.flowBusiness || /BUSINESS_ERROR|INVALID_PAYLOAD/.test(text)) return "validation_error";
  if (/_NOT_CONFIGURED|não encontrada no ambiente/.test(text)) return "internal_error";
  if (err.customerMessage || /FLOWCREDI_|FANDI_HTTP/.test(text)) return "partner_error";
  return "internal_error";
}

/** Barrado por nós (regra, acesso ou oferta) é `refused`; o resto é `failed`. */
const statusOf = (reason: SimulationEventReason): SimulationEventStatus =>
  ["validation_error", "access_denied", "offer_unavailable"].includes(reason) ? "refused" : "failed";

// ---------------------------------------------------------------------------
// GRAVAÇÃO
// ---------------------------------------------------------------------------

/** Runtime do Supabase Edge (waitUntil para tarefas em segundo plano). */
type EdgeRuntimeLike = { waitUntil?: (p: Promise<unknown>) => void };

/** Roda sem segurar a resposta. A tarefa que falha só vai para o log. */
export function runInBackground(context: string, task: () => Promise<unknown>): void {
  const running = task().catch((err) => logError(context, err));
  const rt = (globalThis as typeof globalThis & { EdgeRuntime?: EdgeRuntimeLike }).EdgeRuntime;
  if (typeof rt?.waitUntil === "function") rt.waitUntil(running);
}

/** Grava os eventos (RPC `save_simulation_events`). Nunca lança: devolve se gravou, e a falha vai para o log. */
export async function saveSimulationEvents(sql: typeof Database, events: SimulationEvent[]): Promise<boolean> {
  if (events.length === 0) return true;
  try {
    const rows = events.map(({ infra, raw_payload, ...event }) => ({
      ...event,
      ip_address: infra?.ip_address ?? null, country: infra?.country ?? null, state: infra?.state ?? null, city: infra?.city ?? null,
      user_agent: infra?.user_agent ?? null, device_type: infra?.device_type ?? null, operating_system: infra?.operating_system ?? null,
      origin_details: infra ?? null,
      raw_payload: eventPayload(raw_payload, event.status === "pending"),
    }));
    const [row] = await sql`select public.save_simulation_events(${rows}::jsonb) as r`;
    const result = row?.r as { ok?: boolean; error?: string } | undefined;
    if (result?.ok !== true) logError("simulation-events.save", new Error(result?.error ?? "save_failed"));
    return result?.ok === true;
  } catch (err) {
    logError("simulation-events.save", err);
    return false;
  }
}

/** Eventos de uma simulação em andamento: guarda cada etapa com a sua hora e grava todas juntas, sem segurar a resposta. */
export interface EventTrail {
  /** Números que vão nos próximos eventos. Quem descobre um número novo atualiza aqui. */
  ids: SimulationEventIds;
  /** IP, cidade e aparelho de quem pediu. */
  infra: Partial<OriginDetails> | null;
  /** Textos do cliente (nome, e-mail, documento, telefone) que nunca podem aparecer em `error_message`. */
  hidden: string[];
  /** Já há uma falha registrada: quem trata o erro no fim não registra a mesma de novo. */
  hasFailure: boolean;
  /** Etapa que deu certo. */
  success(origin: SimulationEventOrigin, event: SimulationEventName, raw?: unknown): void;
  /** Etapa que falhou. A categoria sai do erro, a não ser que quem chama já saiba qual é. */
  failure(origin: SimulationEventOrigin, event: SimulationEventName, error: unknown, raw?: unknown, reason?: SimulationEventReason): void;
  /** Grava em segundo plano o que foi guardado até aqui. */
  flush(): void;
}

/**
 * Código HTTP que o erro carrega: `status` do erro ou da causa, ou o do detalhe da FlowCredi (`detail.process.status`,
 * `detail.terms.status`). Sem código: `null`.
 */
export function httpStatusOfError(error: unknown): number | null {
  const e = error as { status?: unknown; cause?: { status?: unknown }; detail?: { process?: { status?: unknown }; terms?: { status?: unknown } } } | null;
  for (const value of [e?.status, e?.cause?.status, e?.detail?.process?.status, e?.detail?.terms?.status]) {
    if (typeof value === "number") return value;
  }
  return null;
}

/**
 * Toda falha guarda o código HTTP em `raw_payload.http_status`, no mesmo lugar para todos os parceiros: o que quem chamou já
 * pôs fica; sem ele, vem do erro. Sem código, o conteúdo fica como veio.
 */
function withHttpStatus(raw: unknown, error: unknown): unknown {
  const status = httpStatusOfError(error);
  if (status === null) return raw;
  if (raw === undefined || raw === null) return { http_status: status };
  if (typeof raw !== "object" || Array.isArray(raw)) return raw;
  const current = (raw as { http_status?: unknown }).http_status;
  return current === undefined || current === null ? { ...raw, http_status: status } : raw;
}

/** Cria os eventos de uma simulação. Sem `sql`, guarda e não grava (testes e chamadas avulsas). */
export function createEventTrail(sql?: typeof Database): EventTrail {
  let queue: SimulationEvent[] = [];
  const add = (event: Omit<SimulationEvent, keyof SimulationEventIds | "infra" | "created_at">) => {
    queue.push({ ...trail.ids, ...event, infra: trail.infra, created_at: new Date().toISOString() });
  };
  const trail: EventTrail = {
    ids: {}, infra: null, hidden: [], hasFailure: false,
    success: (origin, event, raw) => add({ origin, event, status: "success", raw_payload: raw }),
    failure: (origin, event, error, raw, reason = eventReason(error)) => {
      trail.hasFailure = true;
      const original = (error as { detail?: { message?: string } } | null)?.detail?.message; // texto do parceiro, quando a mensagem é a do cliente
      add({ origin, event, status: statusOf(reason), reason, error_message: eventErrorText(original ?? error, trail.hidden), raw_payload: withHttpStatus(raw, error) });
    },
    flush: () => {
      const events = queue;
      queue = [];
      if (sql && events.length > 0) runInBackground("simulation-events.flush", () => saveSimulationEvents(sql, events));
    },
  };
  return trail;
}

// ---------------------------------------------------------------------------
// AVISOS ADIANTADOS (race condition)
// ---------------------------------------------------------------------------

/** Quantas vezes tenta aplicar um aviso guardado. */
const APPLY_ATTEMPTS = 3;
/** Espera entre uma tentativa e outra. */
const APPLY_WAIT_MS = 5000;

/** Uma tentativa de aplicar o aviso. Erro vira `failed`, com a categoria e o texto. */
async function applyOnce(
  item: PendingWebhook, simulationId: string, apply: (pending: PendingWebhook) => Promise<WebhookOutcome>,
): Promise<WebhookOutcome> {
  try {
    return await apply(item);
  } catch (err) {
    logError("simulation-events.apply", err, { simulationId });
    return { status: "failed", reason: eventReason(err), error_message: eventErrorText(err) };
  }
}

/**
 * Aplica os avisos que chegaram antes de a simulação ser salva. Chamada pelos dois lados: pelo gateway, depois de salvar, e
 * pelo webhook, depois de guardar o aviso. Quem chegar por último encontra o outro, e a reserva no banco garante que só um
 * aplica. `apply` é o tratamento normal do aviso, no webhook de cada parceiro. Devolve quantos avisos tratou.
 *
 * O parceiro já recebeu sucesso e não manda de novo: se falhar, tenta até 3 vezes (`APPLY_ATTEMPTS`). Falhou nas três, o
 * evento fica `failed`, com o erro da última, para o relatório de falhas. Só falha é tentada de novo: recusado e ignorado
 * terminam na primeira. As três cabem nos 5 minutos da reserva, e um aviso que já foi gravado é reconhecido como repetido.
 */
export async function applyPendingWebhooks(
  sql: typeof Database,
  simulationId: string,
  externalOperationId: string | null,
  apply: (pending: PendingWebhook) => Promise<WebhookOutcome>,
): Promise<number> {
  const [row] = await sql`select public.claim_pending_simulation_events(${simulationId}::uuid, ${externalOperationId}::text) as r`;
  const pending = (Array.isArray(row?.r) ? row.r : []) as PendingWebhook[];
  for (const item of pending) {
    let outcome = await applyOnce(item, simulationId, apply);
    for (let attempt = 2; outcome.status === "failed" && attempt <= APPLY_ATTEMPTS; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, APPLY_WAIT_MS));
      outcome = await applyOnce(item, simulationId, apply);
    }
    await sql`select public.finish_simulation_event(${item.id}::uuid, ${outcome.status}::text, ${outcome.reason ?? null}::text,
      ${outcome.error_message ?? null}::text, ${simulationId}::uuid, ${outcome.simulation_update_id ?? null}::uuid) as ok`;
    debugLog(`📬 [Eventos] Aviso pendente aplicado (${item.origin}): ${outcome.status}.`);
  }
  return pending.length;
}
