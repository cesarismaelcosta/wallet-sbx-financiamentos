/**
 * @fileoverview Screening — e-mail diário com o resultado da busca agendada, por pessoa
 * @path supabase/functions/_shared/screening-email.ts
 *
 * Ao fim da busca diária (trigger 'schedule'), monta o e-mail de cada destinatário ativo com algum alerta
 * (`screening_recipients`, tela Backoffice › Screening › Alertas, a única lista). Para cada um:
 * - dias de envio (`send_days`, ISO, no fuso de Brasília; o banco devolve `send_today`);
 * - buscas (`search_ids`, vazio = todas);
 * - alertas (`email_alerts`): 6 de lote, cada um "só o total" ou "com fotos" (5, 10, 20, 30 ou todos,
 *   limit "all"), e
 *   2 avisos (busca com falha, busca sem alterações).
 * Regras:
 * - falha (status <> success): e-mail de falha para quem tem `run_failed`, todo dia (ignora os dias) e
 *   sem gravar o envio;
 * - sucesso: só quem tem `send_today`. "Novos" contam desde o último envio da pessoa
 *   (`last_digest_sent_at`; no 1º, desde o início da execução). Sem nada novo e sem pré-selecionado
 *   aberto: com `run_no_changes`, o e-mail "sem alterações"; sem ele, nada. Nos dois, não grava o envio;
 * - com conteúdo: o resumo só com os alertas ligados. Grupo com fotos que não cabe: "Rótulo (10 de 47)";
 *   senão "Rótulo (N)". Depois de gravar na fila, `mark_screening_digest_sent(alvos, generated_at)`:
 *   se a gravação falhar, o envio não é marcado e o próximo pega a janela inteira.
 * Quem tem a mesma configuração (janela, buscas e alertas) recebe o mesmo e-mail (um envio só).
 * Card de um lote por linha (foto ao lado no desktop, em cima no celular; nome em até 3 linhas), sem botões,
 * só com o link "Ver na Superbid". Sem link para o Screening: ele pede login e abria só a lista da busca.
 * Mesmo padrão dos demais e-mails (`backoffice-access-email.ts`): HTML com escape de todo texto, logo
 * por cid, grava na `notification_outbox` (context_type SCREENING) e o envio é do `notification-gateway`.
 * Não lança: falha no e-mail não desfaz a busca. Logs sem e-mail de ninguém.
 *
 * [HISTÓRICO]
 * - 2026-12-31: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 2026-12-31: a chave secreta (`service_role`) não acessa mais o Screening (v219).
 * - 2026-12-28: sem lote novo, o assunto e a 1ª frase dizem "sem novos", e não "0 novos" (v174).
 * - 2026-12-25: só `screening_recipients`; sai o tipo "usuário" (rodapé, agrupamento e envio marcado).
 * - 2026-12-25: comentários nas funções que não tinham (v111). Nada muda no funcionamento.
 *
 * -------------------------------------------------------------------------
 * [BANCO] só o db_edge_worker executa
 * -------------------------------------------------------------------------
 * get_screening_daily_digest(p_run_id) -> { ok, started_at, generated_at, run{status, mode, started_at,
 *   finished_at, error_message, found, changes}, recipients[{id, email, name, alerts,
 *   search_ids, send_days, send_today, since}] } (versão 2, SQL abaixo)
 * get_screening_digest_sections(p_run_id, p_since, p_search_ids) -> { ok, searches[{ search_key, name,
 *   new_preselected[], new_preselected_total, open_preselected[], open_preselected_total,
 *   new_excluded{motivo: n}, new_excluded_total, excluded_sample[], enabled_new[], enabled_new_total,
 *   enabled_error[], enabled_error_total, enabled_all[], enabled_all_total }] } (listas até 500 cards)
 * mark_screening_digest_sent(p_targets jsonb, p_sent_at timestamptz) -> { ok, recipients } (versão 2, SQL abaixo;
 *   p_targets = [{ id }])
 * notification_outbox: context_type 'SCREENING' permitido (migração 20261205120000); db_edge_worker
 * tem INSERT nela.
 *
 * create or replace function public.get_screening_daily_digest(p_run_id uuid)
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_run public.screening_runs%rowtype;
 *   v_dow smallint;
 * begin
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_found');
 *   end if;
 *   -- Dia da semana da execução no fuso de Brasília (ISO): o cálculo fica aqui para a edge não errar o fuso
 *   v_dow := extract(isodow from (v_run.started_at at time zone 'America/Sao_Paulo'))::smallint;
 *   return jsonb_build_object(
 *     'ok', true,
 *     'run_id', v_run.id,
 *     'started_at', v_run.started_at,
 *     'generated_at', now(),
 *     'run', jsonb_build_object(
 *       'status', v_run.status,
 *       'mode', v_run.mode,
 *       'started_at', v_run.started_at,
 *       'finished_at', v_run.finished_at,
 *       'error_message', v_run.error_message,
 *       'found', coalesce((v_run.counts->>'found')::integer, 0),
 *       'changes', coalesce((v_run.counts->>'new_offers')::integer, 0) + coalesce((v_run.counts->>'enabled')::integer, 0)
 *                + coalesce((v_run.counts->>'enabled_error')::integer, 0) + coalesce((v_run.counts->>'disabled')::integer, 0)
 *                + coalesce((v_run.counts->>'reopened')::integer, 0) + coalesce((v_run.counts->>'excluded')::integer, 0)
 *                + coalesce((v_run.counts->>'preselected')::integer, 0)),
 *     'recipients', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *                'id', r.id,
 *                'email', lower(r.email),
 *                'name', r.name,
 *                'alerts', r.email_alerts,
 *                'search_ids', to_jsonb(r.search_ids),
 *                'send_days', to_jsonb(r.send_days),
 *                'send_today', v_dow = any (r.send_days),
 *                'since', coalesce(r.last_digest_sent_at, v_run.started_at)) order by lower(r.email))
 *         from public.screening_recipients r
 *        where r.is_active and r.email_alerts <> '{}'::jsonb), '[]'::jsonb)
 *   );
 * end;
 * $function$;
 *
 * create or replace function public.mark_screening_digest_sent(p_targets jsonb, p_sent_at timestamp with time zone)
 *  returns jsonb
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_recipients integer;
 * begin
 *   if p_targets is null or jsonb_typeof(p_targets) <> 'array' or p_sent_at is null then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   update public.screening_recipients r set last_digest_sent_at = p_sent_at
 *    where r.id in (select (t->>'id')::uuid from jsonb_array_elements(p_targets) t)
 *      and (r.last_digest_sent_at is null or r.last_digest_sent_at < p_sent_at);
 *   get diagnostics v_recipients = row_count;
 *   return jsonb_build_object('ok', true, 'recipients', v_recipients);
 * exception
 *   when invalid_text_representation then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 * end;
 * $function$;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_digest_sections (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_digest_sections(p_run_id uuid, p_since timestamp with time zone, p_search_ids uuid[])
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_since timestamptz;
 * begin
 *   if not exists (select 1 from public.screening_runs where id = p_run_id) then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_found');
 *   end if;
 *   v_since := coalesce(p_since, (select started_at from public.screening_runs where id = p_run_id));
 *   return jsonb_build_object('ok', true, 'since', v_since, 'searches', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *       'search_key', s.search_key,
 *       'name', s.name,
 *       'new_preselected', coalesce((
 *         select jsonb_agg(c.card order by c.v desc nulls last) from (
 *           select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
 *            where o.search_id = s.id and o.status = 'preselected' and o.data_complete
 *              and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *              and o.first_seen_at >= v_since
 *            order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
 *       'new_preselected_total', (
 *         select count(*) from public.screening_offers o
 *          where o.search_id = s.id and o.status = 'preselected' and o.data_complete
 *            and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *            and o.first_seen_at >= v_since),
 *       'open_preselected', coalesce((
 *         select jsonb_agg(c.card order by c.v desc nulls last) from (
 *           select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
 *            where o.search_id = s.id and o.status = 'preselected' and o.data_complete
 *              and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *              and o.first_seen_at < v_since
 *            order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
 *       'open_preselected_total', (
 *         select count(*) from public.screening_offers o
 *          where o.search_id = s.id and o.status = 'preselected' and o.data_complete
 *            and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *            and o.first_seen_at < v_since),
 *       'new_excluded', coalesce((
 *         select jsonb_object_agg(r.reason, r.n) from (
 *           select unnest(o.exclusion_reasons) as reason, count(*) as n
 *             from public.screening_offers o
 *            where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since
 *            group by 1) r), '{}'::jsonb),
 *       'new_excluded_total', (
 *         select count(*) from public.screening_offers o
 *          where o.search_id = s.id and o.status = 'excluded' and o.first_seen_at >= v_since),
 *       'excluded_sample', coalesce((
 *         select jsonb_agg(c.card order by c.v desc nulls last) from (
 *           select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
 *            where o.search_id = s.id and o.status = 'excluded' and o.data_complete
 *              and o.first_seen_at >= v_since
 *            order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
 *       -- Habilitados novos: Habilitado hoje e com registro de habilitação na janela (conta uma vez)
 *       'enabled_new', coalesce((
 *         select jsonb_agg(c.card order by c.v desc nulls last) from (
 *           select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
 *            where o.search_id = s.id and o.status = 'enabled' and o.data_complete
 *              and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *              and exists (select 1 from public.screening_offer_updates up
 *                           where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)
 *            order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
 *       'enabled_new_total', (
 *         select count(*) from public.screening_offers o
 *          where o.search_id = s.id and o.status = 'enabled' and o.data_complete
 *            and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *            and exists (select 1 from public.screening_offer_updates up
 *                         where up.screening_offer_id = o.id and up.status = 'enabled' and up.created_at >= v_since)),
 *       -- Habilitados com erro: a lista inteira de hoje (abertos), com o "Falta: …" no card
 *       'enabled_error', coalesce((
 *         select jsonb_agg(c.card order by c.v desc nulls last) from (
 *           select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
 *            where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
 *              and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *            order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
 *       'enabled_error_total', (
 *         select count(*) from public.screening_offers o
 *          where o.search_id = s.id and o.status = 'enabled_error' and o.data_complete
 *            and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())),
 *       'enabled_all', coalesce((
 *         select jsonb_agg(c.card order by c.v desc nulls last) from (
 *           select public.screening_digest_card(o) as card, o.offer_value as v from public.screening_offers o
 *            where o.search_id = s.id and o.status = 'enabled' and o.data_complete
 *              and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now())
 *            order by o.offer_value desc nulls last limit 500) c), '[]'::jsonb),
 *       'enabled_all_total', (
 *         select count(*) from public.screening_offers o
 *          where o.search_id = s.id and o.status = 'enabled' and o.data_complete
 *            and o.hidden_at is null and o.closed_at is null and (o.end_date is null or o.end_date >= now()))
 *     ) order by s.name)
 *     from public.screening_searches s
 *     where s.is_active and (cardinality(coalesce(p_search_ids, '{}')) = 0 or s.id = any (p_search_ids))), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_screening_digest_sections(uuid, timestamp with time zone, uuid[]) from public, anon, authenticated, service_role;
 * grant execute on function public.get_screening_digest_sections(uuid, timestamp with time zone, uuid[]) to db_edge_worker;
 * comment on function public.get_screening_digest_sections(uuid, timestamp with time zone, uuid[]) is 'Screening: E-mail diário, só db_edge_worker: seções de uma janela (since) por busca ativa (p_search_ids vazio = todas): pré-selecionados novos e antigos, novos fora dos filtros (por motivo e cards), Habilitados novos, com erro e todos. Até 500 cards por lista (opção Todos); totais em *_total.';
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "./db.ts";
import { debugLog, logError } from "./logger.ts";

// =========================================================================
// [1] TIPOS
// =========================================================================

/** Lote no e-mail (screening_digest_card): os campos do card da tela. */
type DigestCard = {
  offer_id: number;
  status: string;
  lot_number: string | null;
  title: string;
  is_shopping: boolean | null;
  offer_type_id: number | null;
  modality_id: number | null;
  modality_desc: string | null;
  event_end_date: string | null;
  end_date: string | null;
  search_name: string | null;
  subcategory_name: string | null;
  manufacture_year: number | null;
  model_year: number | null;
  visits: number | null;
  city: string | null;
  state: string | null;
  capital_distance_km: number | null;
  seller_name: string | null;
  event_id: number | null;
  event_description: string | null;
  offer_value: number | null;
  price_formatted: string | null;
  fipe_search: boolean;
  fipe_status: string | null;
  fipe_code: string | null;
  fipe_value: number | null;
  fipe_percent: number | null;
  fipe_min_percent: number | null;
  manager_name: string | null;
  mileage_km: number | null;
  photo: string | null;
  exclusion_reasons: string[];
  matched_terms: string[];
  missing: string[];
};

type LotAlert = "new_preselected" | "open_preselected" | "new_excluded" | "enabled_new" | "enabled_error" | "enabled_all";
type NoticeAlert = "run_failed" | "run_no_changes";
type AlertKey = LotAlert | NoticeAlert;
type AlertSetting = { format?: "total" | "cards"; limit?: number | "all" };
type Alerts = Partial<Record<AlertKey, AlertSetting>>;

type DigestSearch = {
  search_key: string;
  name: string;
  new_preselected: DigestCard[];
  new_preselected_total: number;
  open_preselected: DigestCard[];
  open_preselected_total: number;
  new_excluded: Record<string, number>;
  new_excluded_total: number;
  excluded_sample: DigestCard[];
  enabled_new: DigestCard[];
  enabled_new_total: number;
  enabled_error: DigestCard[];
  enabled_error_total: number;
  enabled_all: DigestCard[];
  enabled_all_total: number;
};

type DigestRun = {
  status: string;
  mode: string | null;
  started_at: string;
  finished_at: string | null;
  error_message: string | null;
  found: number;
  changes: number;
};

type Person = {
  id: string;
  email: string;
  alerts: Alerts;
  search_ids: string[];
  send_today: boolean;
  since: string;
};
type Digest = { ok: boolean; error?: string; started_at?: string; generated_at?: string; run?: DigestRun; recipients?: Person[] };
type Sections = { ok: boolean; error?: string; searches?: DigestSearch[] };

/** Ordem e rótulos dos alertas de lote (mesmos da tela). */
const LOT_ALERTS: { key: LotAlert; label: string }[] = [
  { key: "new_preselected", label: "Pré-selecionados novos" },
  { key: "open_preselected", label: "Pré-selecionados que já existiam" },
  { key: "new_excluded", label: "Novos fora dos filtros" },
  { key: "enabled_new", label: "Habilitados novos" },
  { key: "enabled_error", label: "Habilitados com erro" },
  { key: "enabled_all", label: "Total de habilitados" },
];

const REASONS: Record<string, string> = {
  manager_not_allowed: "Agente de vendas não liberado",
  seller_blocked: "Vendedor rejeitado",
  above_max_age: "Idade acima do limite",
  subcategory_not_allowed: "Subcategoria fora da lista",
  channel_not_allowed: "Canal não permitido",
  below_fipe: "Abaixo da FIPE",
  term_found: "Termo no título/descrição",
  below_min_value: "Valor abaixo do mínimo",
  above_max_mileage: "Km acima do máximo",
  damaged_items: "Avarias acima do limite",
  bad_engine: "Motor ruim (laudo)",
};

/** O que falta no Habilitado com erro (mesmos textos da tag "Falta:" da tela). */
const MISSING: Record<string, string> = {
  keyword: "palavra de financiamento",
  accepts: "Aceita financiamento = Sim",
  fipe_code: "Código Fipe",
};

// =========================================================================
// [2] HTML
// =========================================================================

/** Texto seguro para o HTML do e-mail: os dados do lote vêm da Superbid e nunca entram como código. */
const esc = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

/** Valor em reais; sem valor, "—". */
const money = (v: number | null) =>
  v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Data e hora em Brasília (DD/MM HH:MM); vazia ou inválida = texto vazio. */
const dateBr = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
};

/** Encerramento do evento: a Superbid manda a hora local sem fuso ("2026-12-18 15:00:00"), como a tela mostra. */
function eventDate(card: DigestCard): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(card.event_end_date || "");
  return m ? `${m[3]}/${m[2]} ${m[4]}:${m[5]}` : dateBr(card.end_date);
}

/** Modalidade (mesma regra de getOfferCategory em ScreeningOfferCard.tsx). */
function modality(card: DigestCard): string {
  if (card.is_shopping === true) {
    if (Number(card.offer_type_id) === 10) return "Mercado Balcão ou Compre Já";
    if (Number(card.offer_type_id) === 8) return "Compre já";
    return "Mercado Balcão";
  }
  if (Number(card.modality_id) === 5 || card.modality_desc === "Tomada de preço") return "Tomada de preço";
  return card.event_end_date ? "Leilão" : "";
}

/** Rótulo do valor (mesma regra do card). */
function priceLabel(card: DigestCard, mod: string): string {
  if (mod === "Leilão") return "Lance atual";
  if (mod === "Tomada de preço") return "Valor de referência";
  if (card.is_shopping === true) return "Valor de venda por unidade";
  return "Valor de venda";
}

/** Link do lote na Superbid (mesma regra de getSuperbidUrl). */
function superbidUrl(card: DigestCard): string {
  const slug = (card.title || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `https://www.superbid.net/oferta/${slug}-${Number(card.offer_id)}`;
}


/** Só fotos https do servidor de imagens da Superbid entram no e-mail (a URL vem do lote). */
const PHOTO_HOST = "ms.sbwebservices.net";
/** URL da foto, se for https e do servidor de imagens da Superbid; senão, `null` (o card sai sem foto). */
function safePhoto(url: string | null): string | null {
  try {
    const u = new URL(url || "");
    return u.protocol === "https:" && u.hostname === PHOTO_HOST ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Quilometragem com ponto de milhar ("85.000 km"); sem valor ou zero = vazio. */
const km = (v: number | null) => (v ? `${Number(v).toLocaleString("pt-BR")} km` : "");
/** Distância até a capital do estado: menos de 1 km = "Capital"; sem valor = vazio. */
const distance = (v: number | null) =>
  v === null || v === undefined ? "" : Number(v) < 1 ? "Capital" : `${Number(v).toLocaleString("pt-BR")} km da capital`;

/** Linha da FIPE (mesmas regras da FipeLine), só nas buscas com FIPE. */
function fipeLine(card: DigestCard): string {
  if (!card.fipe_search) return "";
  if (card.fipe_status === "found") {
    const pct = card.fipe_percent;
    const below = pct !== null && card.fipe_min_percent ? pct < Number(card.fipe_min_percent) : false;
    const text = `FIPE ${card.fipe_code ?? ""}${card.fipe_value ? ` · ${money(card.fipe_value)}` : ""}${pct !== null ? ` · lote a ${pct}%` : ""}`;
    return `<div style="color:${below ? "#dc2626" : "#737373"}">${esc(text)}</div>`;
  }
  if (card.fipe_status === "options") return `<div>FIPE: escolher versão</div>`;
  if (card.fipe_status === "not_found") return `<div>FIPE não encontrada</div>`;
  return `<div>FIPE pendente</div>`;
}

/** Uma linha do card. Sem conteúdo, não gera a linha. Recebe HTML: o texto já deve ter passado por `esc`. */
const line = (html: string, style = "") => (html ? `<div style="margin-top:2px;${style}">${html}</div>` : "");

/** Nome do lote em até 3 linhas do card: tira pontuação do fim e corta na palavra com "..." (o Gmail não aceita line-clamp). */
const TITLE_MAX = 75;
/** Tira espaço e pontuação soltos no fim do nome do lote. */
const trimTitleEnd = (t: string) => t.trim().replace(/[\s,;:.\-–(]+$/, "");
/**
 * Nome do lote com até 75 letras (`TITLE_MAX`), cortado no fim de uma palavra e com "...". Sem nome,
 * "Produto sem descrição".
 */
function cardTitle(title: string | null): string {
  const s = trimTitleEnd((title || "Produto sem descrição").replace(/\s+/g, " "));
  if (s.length <= TITLE_MAX) return s;
  const cut = s.slice(0, TITLE_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return trimTitleEnd(cut.slice(0, space > 40 ? space : TITLE_MAX)) + "...";
}

/**
 * Card do lote, um por linha, sem botões: tabela de 2 colunas. Desktop: foto à esquerda (200px, centralizada
 * numa coluna escura da altura do card, como no site; sem foto: cinza claro). Selo de KM no alto do texto e texto na largura restante. Tela estreita (@media até 660px):
 * as colunas viram blocos, foto em cima na largura toda e texto embaixo. Sem @media (e no Outlook do
 * Windows): foto ao lado. Classes do @media: phc, txc, ph, tt, pr.
 */
function cardHtml(card: DigestCard): string {
  const mod = modality(card);
  const when = eventDate(card);
  const year = [card.manufacture_year, card.model_year].filter(Boolean).join("/");
  const place = [card.city, card.state].filter(Boolean).join(" - ");
  const photoUrl = safePhoto(card.photo);
  const photo = photoUrl
    ? `<img class="ph" src="${esc(photoUrl)}" alt="" width="200" style="display:block;width:100%;max-width:200px;height:auto;border:0" />`
    : `<div style="height:134px;background:#f5f5f5"></div>`;
  const kmTag = card.mileage_km
    ? `<div style="margin-bottom:6px"><span style="display:inline-block;background:#2246A7;color:#ffffff;font-family:monospace;font-size:9px;letter-spacing:.18em;text-transform:uppercase;padding:3px 6px">${esc(km(card.mileage_km))}</span></div>`
    : "";
  const head = [mod, when ? `Encerra ${when}` : ""].filter(Boolean).join(" · ");
  // Lote, oferta, ano e visitas numa linha (a subcategoria já é o título do grupo)
  const lotLine = [`Lote ${card.lot_number || 1}`, `Oferta ${Number(card.offer_id)}`, year, card.visits !== null && card.visits !== undefined ? `${Number(card.visits).toLocaleString("pt-BR")} visitas` : ""].filter(Boolean).join(" · ");
  const where = [place, distance(card.capital_distance_km)].filter(Boolean).join(" · ");
  const event = card.event_id ? `Evento ${Number(card.event_id)}${card.event_description ? ` · ${card.event_description}` : ""}` : "";
  const price = card.price_formatted || money(card.offer_value);
  const reasons = (card.exclusion_reasons || []).map((r) => REASONS[r] || r).join(" · ");
  const terms = card.matched_terms?.length ? `Termos: ${card.matched_terms.join(", ")}` : "";
  const missing = card.missing?.length ? `Falta: ${card.missing.map((m) => MISSING[m] || m).join(", ")}` : "";
  const links = `<a href="${esc(superbidUrl(card))}" style="color:#2246A7;font-size:12px;font-weight:600;text-decoration:none">Ver na Superbid</a>`;
  return `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:0 0 12px;border:1px solid #e5e5e5;background:#ffffff;border-collapse:separate"><tr>` +
    `<td class="phc" width="200" align="center" valign="middle" style="width:200px;padding:0;background:${photoUrl ? "#171717" : "#f5f5f5"};vertical-align:middle;text-align:center">${photo}</td>` +
    `<td class="txc" valign="top" style="padding:10px 12px 12px;vertical-align:top;text-align:left;font-family:'Inter',Arial,sans-serif;font-size:11px;color:#737373;line-height:1.45">` +
    line(esc(head), "font-weight:600;color:#003B73") +
    kmTag +
    line(esc(lotLine)) +
    `<div class="tt" style="margin-top:4px;font-size:13px;font-weight:600;color:#171717;text-transform:uppercase;line-height:1.35">${esc(cardTitle(card.title))}</div>` +
    `<div style="margin-top:8px;font-size:10px;text-transform:uppercase">${esc(priceLabel(card, mod))}</div>` +
    `<div class="pr" style="font-size:16px;font-weight:700;color:#171717">${esc(price)}</div>` +
    fipeLine(card) +
    `<div style="margin-top:8px;border-top:1px solid #f0f0f0;padding-top:6px">` +
    line(esc(where)) +
    line(card.seller_name ? `Vendedor: <span style="text-transform:uppercase">${esc(card.seller_name)}</span>` : "") +
    line(esc(event)) +
    line(card.manager_name ? esc(`Agente: ${card.manager_name}`) : "") +
    line(esc(reasons), "color:#9a3412") + line(esc(terms), "color:#2246A7") + line(esc(missing), "color:#b91c1c") +
    `</div>` +
    `<div style="margin-top:8px">${links}</div>` +
    `</td></tr></table>`;
}

/** Lista dos cards: um por linha (foto ao lado no desktop, em cima no celular). */
function cardsGrid(cards: DigestCard[]): string {
  return `<div style="margin-top:8px">${cards.map((c) => cardHtml(c)).join("")}</div>`;
}

/** Título de um grupo de lotes no e-mail. */
const h4 = (text: string) =>
  `<h4 class="gh" style="margin:22px 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#171717">${esc(text)}</h4>`;

/** Um alerta de lote de uma busca, no formato e limite da pessoa. */
function groupHtml(key: LotAlert, label: string, setting: AlertSetting, s: DigestSearch): string {
  const rec = s as unknown as Record<string, unknown>;
  const total = Number(rec[`${key}_total`] || 0);
  const all = ((key === "new_excluded" ? s.excluded_sample : rec[key]) || []) as DigestCard[];
  const cards = setting.format !== "cards" ? [] : setting.limit === "all" ? all : all.slice(0, Number(setting.limit) || 10);
  // Título: "(10 de 47)" quando os cards não cabem; senão "(N)"
  const title = cards.length && total > cards.length ? `${label} (${cards.length} de ${total})` : `${label} (${total})`;
  let body = "";
  if (key === "new_excluded") {
    const reasons = Object.entries(s.new_excluded || {}).sort((a, b) => b[1] - a[1])
      .map(([r, n]) => `<tr><td style="padding:3px 12px 3px 0;font-size:13px;color:#525252">${esc(REASONS[r] || r)}</td><td style="padding:3px 0;font-size:13px;color:#171717;text-align:right">${Number(n)}</td></tr>`).join("");
    body = reasons ? `<table border="0" cellspacing="0" cellpadding="0">${reasons}</table>` : "";
  }
  if (cards.length) {
    body += cardsGrid(cards);
  } else if (setting.format === "cards" && total === 0) {
    body += `<p style="margin:0;font-size:13px;color:#737373">Nenhum lote.</p>`;
  }
  return h4(title) + body;
}

/** Partes da data/hora em Brasília: DD/MM, DD/MM/AAAA, HH e HHhMM. */
function brParts(iso: string | null | undefined) {
  const d = new Date(iso || Date.now());
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", ...o });
  const [hh, mm] = f({ hour: "2-digit", minute: "2-digit", hour12: false }).split(":");
  return { dm: f({ day: "2-digit", month: "2-digit" }), dmy: f({ day: "2-digit", month: "2-digit", year: "numeric" }), hh, hhmm: `${hh}h${mm}` };
}

const FOOTER = "Você recebe porque está na lista de destinatários do Screening. Para parar de receber, fale com o administrador do backoffice.";

/** Moldura padrão do e-mail (logo, título, corpo e rodapé). */
function frame(title: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@media only screen and (max-width:660px){.phc,.txc{display:block!important;width:100%!important;box-sizing:border-box}.ph{max-width:100%!important;margin:0 auto}}@media only screen and (max-width:480px){.pad{padding:20px 14px!important}.outer{padding:0!important}.gh{font-size:10px!important;letter-spacing:.02em!important}.tt{font-size:11px!important;line-height:1.3!important}.pr{font-size:14px!important}.ti{font-size:16px!important}}</style></head>
<body style="margin:0;padding:0;background-color:#f5f5f5;font-family:'Inter',Arial,sans-serif;">
<table class="outer" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#f5f5f5;padding:20px 10px;"><tr><td align="center">
<table width="100%" style="width:100%;max-width:640px;background-color:#ffffff;border:1px solid #e5e5e5;">
<tr><td style="padding:0;border-bottom:1px solid #e5e5e5;"><img src="cid:logo-wallet" alt="Wallet SBX" width="640" height="76" style="display:block;border:0;width:100%;max-width:640px;height:auto;" /></td></tr>
<tr><td class="pad" style="padding:32px;">
<h2 class="ti" style="margin:0 0 12px;color:#171717;font-size:20px;">${esc(title)}</h2>
${body}
</td></tr>
<tr><td style="background-color:#fafafa;padding:20px 32px;border-top:1px solid #e5e5e5;text-align:center;"><p style="margin:0;font-size:11px;color:#737373;">Mensagem automática do Screening Wallet SBX. ${esc(FOOTER)}</p></td></tr>
</table></td></tr></table></body></html>`;
}

/** Parágrafo de texto do e-mail. */
const para = (text: string) => `<p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 10px;">${esc(text)}</p>`;

/** Busca que não terminou (status diferente de success). */
function renderFailure(run: DigestRun): { subject: string; html: string } {
  const p = brParts(run.started_at);
  const reason = String(run.error_message || "erro sem detalhe").trim().replace(/[.\s]+$/, "");
  return {
    subject: `Screening · busca de ${p.dm} com falha`,
    html: frame(`Screening de ${p.dmy}`,
      para(`A busca completa das ${p.hh}h de ${p.dmy} não terminou. Motivo: ${reason}.`) +
      para("Os lotes não foram atualizados nesta execução.") +
      para("Para rodar de novo: Screening → Buscar na Superbid → Busca completa.")),
  };
}

/** Terminou sem erro e não há nada novo na janela da pessoa nem pré-selecionado aberto. */
function renderNoChanges(run: DigestRun): { subject: string; html: string } {
  const p = brParts(run.started_at);
  const n = Number(run.found || 0);
  return {
    subject: `Screening · busca de ${p.dm}: sem alterações`,
    html: frame(`Screening de ${p.dmy}`,
      para(`A busca completa rodou às ${p.hhmm} de ${p.dmy} e terminou sem erro. ${n} ${n === 1 ? "lote lido" : "lotes lidos"}.`) +
      para("Nenhum lote novo desde o último e-mail e nenhum pré-selecionado aguardando avaliação.")),
  };
}

/** Há algo para contar: novo na janela (pré-selecionado, fora dos filtros, habilitado) ou pré-selecionado aberto. */
function hasNews(searches: DigestSearch[]): boolean {
  return searches.some((s) => (s.new_preselected_total || 0) + (s.open_preselected_total || 0)
    + (s.new_excluded_total || 0) + (s.enabled_new_total || 0) > 0);
}

/** Resumo com só os alertas de lote ligados, no formato e limite de cada um. Sem lote novo, o texto diz "sem novos", e não "0 novos". */
function renderDigest(run: DigestRun, startedAt: string, searches: DigestSearch[], alerts: Alerts): { subject: string; html: string } {
  const on = LOT_ALERTS.filter((a) => alerts[a.key]);
  const totalNew = searches.reduce((n, s) => n + (s.new_preselected_total || 0), 0);
  const day = new Date(startedAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const found = Number(run.found || 0);
  const runLine = `<p style="font-size:13px;color:#171717;margin:0 0 8px;"><strong>Busca completa às ${esc(brParts(run.started_at).hhmm)} · ${found} ${found === 1 ? "lote lido" : "lotes lidos"} · terminou sem erro</strong></p>`;
  const intro = para(`Resultado da busca diária na Superbid${alerts.new_preselected ? `: ${totalNew || "sem"} ${totalNew === 1 ? "lote novo pré-selecionado" : "lotes novos pré-selecionados"} desde o último e-mail` : ""}.`);
  const sections = searches.map((s) =>
    `<h3 style="margin:30px 0 4px;font-size:18px;color:#2246A7">${esc(s.name)}</h3>` +
    on.map((a) => groupHtml(a.key, a.label, alerts[a.key] as AlertSetting, s)).join("")).join("");
  const subject = alerts.new_preselected
    ? `Screening ${day}: ${totalNew || "sem"} ${totalNew === 1 ? "novo pré-selecionado" : "novos pré-selecionados"}`
    : `Screening ${day}`;
  return { subject, html: frame(`Screening de ${day}`, runLine + intro + sections) };
}

// =========================================================================
// [3] FILA
// =========================================================================

/** Grava um e-mail na fila (destinatários separados por ";", como hoje). */
async function enqueue(runId: string, to: string[], subject: string, html: string, meta: Record<string, unknown>): Promise<void> {
  await sql`
    insert into public.notification_outbox
      (context_type, channel, template_slug, recipient_type, recipient, subject, rendered_content, attachments, raw_payload, status)
    values
      ('SCREENING', 'email', 'screening-daily', 'INTERNAL', ${to.join(";")}, ${subject}, ${html},
       ${[{ content_id: "logo-wallet", storage_path: "logos/wallet-sbx-header-email.png" }] as never}::jsonb,
       ${{ run_id: runId, recipients: to.length, ...meta } as never}::jsonb, 'pending')`;
}

/** Alertas em ordem fixa (para comparar configurações iguais). */
function alertsKey(alerts: Alerts): string {
  return JSON.stringify(Object.keys(alerts).sort().map((k) => [k, alerts[k as AlertKey]?.format ?? "", alerts[k as AlertKey]?.limit ?? 0]));
}

/** Monta e grava o e-mail diário de cada pessoa. Não lança. */
export async function queueScreeningDailyEmail(runId: string): Promise<void> {
  try {
    const [row] = await sql`select public.get_screening_daily_digest(${runId}::uuid) as r`;
    const digest = (row?.r ?? {}) as Digest;
    if (digest.ok !== true || !digest.run) {
      debugLog("[screening-email] Sem dados do resumo:", digest.error);
      return;
    }
    const run = digest.run;
    const people = (digest.recipients || []).filter((p) => p?.email && p.alerts && typeof p.alerts === "object");

    // 1. Falha: aviso para quem tem run_failed, todo dia, sem gravar o envio
    if (run.status !== "success") {
      const to = people.filter((p) => p.alerts.run_failed).map((p) => p.email);
      if (to.length) {
        const { subject, html } = renderFailure(run);
        await enqueue(runId, to, subject, html, { type: "run_failed" });
      }
      return;
    }

    // 2. Sucesso: quem recebe hoje, agrupado por configuração igual (janela, buscas, alertas)
    const groups = new Map<string, { since: string; searchIds: string[]; alerts: Alerts; people: Person[] }>();
    for (const p of people) {
      if (!p.send_today) continue;
      const searchIds = [...(p.search_ids || [])].sort();
      const key = [p.since, searchIds.join(","), alertsKey(p.alerts)].join("|");
      if (!groups.has(key)) groups.set(key, { since: p.since, searchIds, alerts: p.alerts, people: [] });
      groups.get(key)!.people.push(p);
    }
    if (!groups.size) {
      debugLog("[screening-email] Ninguém recebe o resumo hoje.");
      return;
    }

    // Seções: uma consulta por janela + buscas (grupos com alertas diferentes reaproveitam)
    const cache = new Map<string, DigestSearch[] | null>();
    const sectionsOf = async (since: string, searchIds: string[]) => {
      // ids vêm do banco (uuid já validado); vão como literal de array
      const key = `${since}|${searchIds.join(",")}`;
      if (!cache.has(key)) {
        const [r] = await sql`select public.get_screening_digest_sections(${runId}::uuid, ${since}::timestamptz, ${`{${searchIds.join(",")}}`}::uuid[]) as r`;
        const sections = (r?.r ?? {}) as Sections;
        cache.set(key, sections.ok === true ? sections.searches || [] : null);
      }
      return cache.get(key);
    };

    let sent = 0;
    for (const g of groups.values()) {
      const searches = await sectionsOf(g.since, g.searchIds);
      if (!searches) {
        debugLog("[screening-email] Seções do resumo indisponíveis para um grupo.");
        continue;
      }
      const to = g.people.map((p) => p.email);
      const hasLotAlert = LOT_ALERTS.some((a) => g.alerts[a.key]);
      // Sem nada novo (ou sem alerta de lote): "sem alterações" só para quem tem run_no_changes; não grava o envio
      if (!hasNews(searches) || !hasLotAlert) {
        if (!hasNews(searches) && g.alerts.run_no_changes) {
          const { subject, html } = renderNoChanges(run);
          await enqueue(runId, to, subject, html, { type: "run_no_changes" });
        }
        continue;
      }
      const { subject, html } = renderDigest(run, digest.started_at || run.started_at, searches, g.alerts);
      try {
        await enqueue(runId, to, subject, html, { type: "digest", alerts: Object.keys(g.alerts) });
      } catch (err) {
        // Sem gravar na fila, não marca o envio: o próximo resumo pega a janela inteira
        logError("[screening-email] Falha ao gravar o resumo de um grupo", err, { runId, recipients: to.length });
        continue;
      }
      const targets = g.people.map((p) => ({ id: p.id }));
      const [m] = await sql`select public.mark_screening_digest_sent(${targets as never}::jsonb, ${digest.generated_at ?? null}::timestamptz) as r`;
      if ((m?.r as { ok?: boolean } | undefined)?.ok !== true) debugLog("[screening-email] Envio não marcado:", (m?.r as { error?: string } | undefined)?.error);
      sent++;
    }
    debugLog(`[screening-email] Resumos gravados: ${sent} de ${groups.size} grupo(s).`);
  } catch (err) {
    logError("[screening-email] Falha ao montar ou gravar o e-mail diário", err, { runId });
  }
}
