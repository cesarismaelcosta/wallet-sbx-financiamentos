/**
 * @fileoverview Screening — e-mail diário com o resultado da busca agendada
 * @path supabase/functions/_shared/screening-email.ts
 *
 * Ao fim da busca diária (trigger 'schedule'), sempre manda e-mail aos usuários ATIVOS do Screening
 * com algum alerta marcado (item G do plano, 06/12), sem botão nem link para o Screening:
 * - falha: "Screening · busca de DD/MM com falha", com o motivo (error_message da execução);
 * - sem alterações (nenhum lote novo, nenhuma mudança de situação e nenhum pré-selecionado
 *   aguardando avaliação): "Screening · busca de DD/MM: sem alterações";
 * - com alterações: o e-mail abaixo, com a linha "Busca completa às HHhMM · N lotes lidos ·
 *   terminou sem erro" no topo.
 * Nos dois últimos (item H): total de Habilitados por busca ativa e a lista dos Habilitados com
 * erro, com o que falta (palavra, Aceita financiamento, Código Fipe).
 * No e-mail com alterações, cada usuário recebe só as seções marcadas em
 * `screening_users.email_alerts`, por busca:
 *   1. pré-selecionados novos desta busca (new_preselected);
 *   2. pré-selecionados que já existiam e continuam abertos (open_preselected);
 *   3. novos fora dos filtros, com a quantidade por motivo e os principais lotes (new_excluded).
 * Um e-mail por combinação de seções (quem marcou as mesmas recebe o mesmo e-mail).
 * Cada lote com foto, título, valor, cidade/UF, encerramento e o link da Superbid.
 * Mesmo padrão dos demais e-mails (`backoffice-access-email.ts`): HTML com escape de todo texto,
 * logo por cid, grava na `notification_outbox` (context_type SCREENING) e o envio é do
 * `notification-gateway`.
 * Não lança: falha no e-mail não desfaz a busca.
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_daily_digest(p_run_id uuid) — migração 20261205370000; na 20261206170000
 * ganha run{status, mode, started_at, finished_at, error_message, found, changes} e, por busca,
 * enabled_total, enabled_error_total e enabled_error[] (card + missing, até 50)
 * -------------------------------------------------------------------------
 * Security definer; só db_edge_worker e service_role executam. Devolve { ok, started_at, recipients[{ email, alerts[] }],
 * searches[{ search_key, name, new_preselected[], new_preselected_total, open_preselected[],
 * open_preselected_total, new_excluded{motivo: n}, new_excluded_total, excluded_sample[] }] }
 * (listas limitadas a 30; amostra de fora dos filtros a 10). SQL completo na migração.
 * notification_outbox: context_type 'SCREENING' permitido (migração 20261205120000); db_edge_worker
 * tem INSERT nela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "./db.ts";
import { debugLog, logError } from "./logger.ts";

// =========================================================================
// [1] TIPOS
// =========================================================================

type DigestCard = {
  offer_id: number;
  title: string;
  offer_value: number | null;
  city: string | null;
  state: string | null;
  end_date: string | null;
  photo: string | null;
  manager_name: string | null;
  seller_name: string | null;
  mileage_km: number | null;
  manufacture_year: number | null;
  model_year: number | null;
  exclusion_reasons: string[];
  matched_terms: string[];
  /** Só nos Habilitados com erro: o que falta (keyword, accepts, fipe_code). */
  missing?: string[];
};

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
  enabled_total?: number;
  enabled_error_total?: number;
  enabled_error?: DigestCard[];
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

type Alert = "new_preselected" | "open_preselected" | "new_excluded";
type Recipient = { email: string; alerts: Alert[] };
type Digest = { ok: boolean; error?: string; started_at?: string; run?: DigestRun; recipients?: Recipient[]; searches?: DigestSearch[] };

const ALERT_ORDER: Alert[] = ["new_preselected", "open_preselected", "new_excluded"];

const REASONS: Record<string, string> = {
  manager_not_allowed: "Agente de vendas não liberado",
  seller_blocked: "Vendedor rejeitado",
  above_max_age: "Idade acima do limite",
  subcategory_not_allowed: "Subcategoria fora da lista",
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

const esc = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const money = (v: number | null) =>
  v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const dateBr = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

/** Link do lote na Superbid (mesmo formato do card). */
function superbidUrl(card: DigestCard): string {
  const slug = (card.title || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `https://www.superbid.net/oferta/${slug}-${card.offer_id}`;
}

/** Só fotos https do servidor de imagens da Superbid entram no e-mail (a URL vem do lote). */
const PHOTO_HOST = "ms.sbwebservices.net";
function safePhoto(url: string | null): string | null {
  try {
    const u = new URL(url || "");
    return u.protocol === "https:" && u.hostname === PHOTO_HOST ? u.toString() : null;
  } catch {
    return null;
  }
}

function cardHtml(card: DigestCard, showReasons: boolean): string {
  const year = [card.manufacture_year, card.model_year].filter(Boolean).join("/");
  const place = [card.city, card.state].filter(Boolean).join(" - ");
  const facts = [place, year, card.mileage_km ? `${Number(card.mileage_km).toLocaleString("pt-BR")} km` : "", `Encerra ${dateBr(card.end_date)}`].filter(Boolean).join(" · ");
  const reasons = showReasons && card.exclusion_reasons?.length
    ? `<div style="margin-top:4px;font-size:11px;color:#9a3412">${card.exclusion_reasons.map((r) => esc(REASONS[r] || r)).join(" · ")}${card.matched_terms?.length ? ` (${esc(card.matched_terms.join(", "))})` : ""}</div>`
    : "";
  const missing = card.missing?.length
    ? `<div style="margin-top:4px;font-size:12px;color:#b91c1c">Falta: ${card.missing.map((m) => esc(MISSING[m] || m)).join(", ")}</div>`
    : "";
  const links = `<a href="${esc(superbidUrl(card))}" style="color:#2246A7;font-size:12px;text-decoration:none">Ver na Superbid</a>`;
  const photoUrl = safePhoto(card.photo);
  const photo = photoUrl
    ? `<img src="${esc(photoUrl)}" alt="" width="120" height="80" style="display:block;width:120px;height:80px;object-fit:cover;border:0" />`
    : `<div style="width:120px;height:80px;background:#f5f5f5"></div>`;
  return `<tr><td style="padding:10px 0;border-bottom:1px solid #f0f0f0;vertical-align:top;width:132px">${photo}</td>` +
    `<td style="padding:10px 0 10px 12px;border-bottom:1px solid #f0f0f0;vertical-align:top">` +
    `<div style="font-size:13px;color:#171717;text-transform:uppercase;line-height:1.35">${esc(card.title)}</div>` +
    `<div style="margin-top:4px;font-size:15px;font-weight:700;color:#171717">${esc(money(card.offer_value))}</div>` +
    `<div style="margin-top:2px;font-size:12px;color:#737373">${esc(facts)}</div>${missing}${reasons}` +
    `<div style="margin-top:6px">${links}</div></td></tr>`;
}

function group(title: string, total: number, cards: DigestCard[], showReasons = false): string {
  const more = total > cards.length ? `<p style="margin:6px 0 0;font-size:12px;color:#737373">+ ${total - cards.length} no Screening.</p>` : "";
  const body = cards.length
    ? `<table width="100%" border="0" cellspacing="0" cellpadding="0">${cards.map((c) => cardHtml(c, showReasons)).join("")}</table>${more}`
    : `<p style="margin:0;font-size:13px;color:#737373">Nenhum lote.</p>`;
  return `<h4 style="margin:22px 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#171717">${esc(title)} (${total})</h4>${body}`;
}

/** Partes da data/hora em Brasília: DD/MM, DD/MM/AAAA, HH e HHhMM. */
function brParts(iso: string | null | undefined) {
  const d = new Date(iso || Date.now());
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", ...o });
  const [hh, mm] = f({ hour: "2-digit", minute: "2-digit", hour12: false }).split(":");
  return { dm: f({ day: "2-digit", month: "2-digit" }), dmy: f({ day: "2-digit", month: "2-digit", year: "numeric" }), hh, hhmm: `${hh}h${mm}` };
}

/** Item H: total de Habilitados por busca ativa e a lista dos Habilitados com erro. */
function financingBlock(searches: DigestSearch[]): string {
  if (!searches.length) return "";
  const totals = searches.map((s) => `${esc(s.name)} ${Number(s.enabled_total || 0)}`).join(" · ");
  const errors = searches.filter((s) => (s.enabled_error_total || 0) > 0)
    .map((s) => `<h3 style="margin:24px 0 4px;font-size:16px;color:#2246A7">${esc(s.name)}</h3>` +
      group("Habilitados com erro", s.enabled_error_total || 0, s.enabled_error || [], true)).join("");
  return `<p style="font-size:14px;line-height:1.6;color:#171717;margin:16px 0 0;"><strong>Habilitados:</strong> ${totals}</p>` +
    (errors || `<p style="font-size:13px;color:#737373;margin:6px 0 0;">Nenhum Habilitado com erro.</p>`);
}

/** Moldura padrão do e-mail (logo, título, corpo e rodapé). */
function frame(title: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#f5f5f5;font-family:'Inter',Arial,sans-serif;">
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#f5f5f5;padding:20px 10px;"><tr><td align="center">
<table width="100%" style="width:100%;max-width:640px;background-color:#ffffff;border:1px solid #e5e5e5;">
<tr><td style="padding:0;border-bottom:1px solid #e5e5e5;"><img src="cid:logo-wallet" alt="Wallet SBX" width="640" height="76" style="display:block;border:0;width:100%;max-width:640px;height:auto;" /></td></tr>
<tr><td style="padding:32px;">
<h2 style="margin:0 0 12px;color:#171717;font-size:20px;">${esc(title)}</h2>
${body}
</td></tr>
<tr><td style="background-color:#fafafa;padding:20px 32px;border-top:1px solid #e5e5e5;text-align:center;"><p style="margin:0;font-size:11px;color:#737373;">Mensagem automática do Screening Wallet SBX. Você recebe porque é usuário ativo do Screening.</p></td></tr>
</table></td></tr></table></body></html>`;
}

const para = (text: string) => `<p style="font-size:15px;line-height:1.6;color:#525252;margin:0 0 10px;">${esc(text)}</p>`;

/** Busca que não terminou (status diferente de success). */
function renderFailure(digest: Digest): { subject: string; html: string } {
  const run = digest.run!;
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

/** Terminou sem erro e nada mudou. */
function renderNoChanges(digest: Digest): { subject: string; html: string } {
  const run = digest.run!;
  const p = brParts(run.started_at);
  const n = Number(run.found || 0);
  return {
    subject: `Screening · busca de ${p.dm}: sem alterações`,
    html: frame(`Screening de ${p.dmy}`,
      para(`A busca completa rodou às ${p.hhmm} de ${p.dmy} e terminou sem erro. ${n} ${n === 1 ? "lote lido" : "lotes lidos"}.`) +
      para("Nenhum lote novo, nenhuma mudança de situação e nenhum pré-selecionado aguardando avaliação.") +
      financingBlock(digest.searches || [])),
  };
}

/** Sem alteração: nenhuma mudança na execução e nenhum pré-selecionado aberto (novo ou antigo). */
function hasNoChanges(digest: Digest): boolean {
  const searches = digest.searches || [];
  return Number(digest.run?.changes || 0) === 0
    && searches.every((s) => !(s.new_preselected_total || 0) && !(s.open_preselected_total || 0) && !(s.new_excluded_total || 0));
}

/** HTML e assunto com só as seções escolhidas (`alerts`). */
function render(digest: Digest, alerts: Alert[]): { subject: string; html: string } {
  const has = (a: Alert) => alerts.includes(a);
  const searches = digest.searches || [];
  const totalNew = searches.reduce((n, s) => n + (s.new_preselected_total || 0), 0);
  const day = new Date(digest.started_at || Date.now()).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const found = Number(digest.run?.found || 0);
  const runLine = digest.run
    ? `<p style="font-size:13px;color:#171717;margin:0 0 8px;"><strong>Busca completa às ${esc(brParts(digest.run.started_at).hhmm)} · ${found} ${found === 1 ? "lote lido" : "lotes lidos"} · terminou sem erro</strong></p>\n`
    : "";
  const sections = searches.map((s) => {
    const reasons = Object.entries(s.new_excluded || {}).sort((a, b) => b[1] - a[1])
      .map(([r, n]) => `<tr><td style="padding:3px 12px 3px 0;font-size:13px;color:#525252">${esc(REASONS[r] || r)}</td><td style="padding:3px 0;font-size:13px;color:#171717;text-align:right">${n}</td></tr>`).join("");
    return `<h3 style="margin:30px 0 4px;font-size:18px;color:#2246A7">${esc(s.name)}</h3>` +
      (has("new_preselected") ? group("Pré-selecionados novos", s.new_preselected_total, s.new_preselected) : "") +
      (has("open_preselected") ? group("Pré-selecionados que já existiam", s.open_preselected_total, s.open_preselected) : "") +
      (!has("new_excluded") ? "" : `<h4 style="margin:22px 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#171717">Novos fora dos filtros (${s.new_excluded_total})</h4>` +
      (reasons ? `<table border="0" cellspacing="0" cellpadding="0">${reasons}</table>` : `<p style="margin:0;font-size:13px;color:#737373">Nenhum lote.</p>`) +
      (s.excluded_sample?.length ? `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top:8px">${s.excluded_sample.map((c) => cardHtml(c, true)).join("")}</table>` : ""));
  }).join("");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#f5f5f5;font-family:'Inter',Arial,sans-serif;">
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#f5f5f5;padding:20px 10px;"><tr><td align="center">
<table width="100%" style="width:100%;max-width:640px;background-color:#ffffff;border:1px solid #e5e5e5;">
<tr><td style="padding:0;border-bottom:1px solid #e5e5e5;"><img src="cid:logo-wallet" alt="Wallet SBX" width="640" height="76" style="display:block;border:0;width:100%;max-width:640px;height:auto;" /></td></tr>
<tr><td style="padding:32px;">
<h2 style="margin:0 0 12px;color:#171717;font-size:20px;">Screening de ${esc(day)}</h2>
${runLine}<p style="font-size:15px;line-height:1.6;color:#525252;margin:0;">Resultado da busca diária na Superbid${has("new_preselected") ? `: ${totalNew} ${totalNew === 1 ? "lote novo pré-selecionado" : "lotes novos pré-selecionados"}` : ""}.</p>
${financingBlock(searches)}
${sections}
</td></tr>
<tr><td style="background-color:#fafafa;padding:20px 32px;border-top:1px solid #e5e5e5;text-align:center;"><p style="margin:0;font-size:11px;color:#737373;">Mensagem automática do Screening Wallet SBX. Você recebe porque é usuário ativo do Screening.</p></td></tr>
</table></td></tr></table></body></html>`;
  const subject = has("new_preselected")
    ? `Screening ${day}: ${totalNew} ${totalNew === 1 ? "novo pré-selecionado" : "novos pré-selecionados"}`
    : `Screening ${day}`;
  return { subject, html };
}

// =========================================================================
// [3] FILA
// =========================================================================

/** Monta e grava o e-mail diário na fila: um envio por combinação de seções. Não lança. */
export async function queueScreeningDailyEmail(runId: string): Promise<void> {
  try {
    const [row] = await sql`select public.get_screening_daily_digest(${runId}::uuid) as r`;
    const digest = (row?.r ?? {}) as Digest;
    if (digest.ok !== true) {
      debugLog("[screening-email] Sem dados do resumo:", digest.error);
      return;
    }
    // Agrupa quem escolheu as mesmas seções
    const groups = new Map<string, { alerts: Alert[]; to: Set<string> }>();
    for (const r of digest.recipients || []) {
      const email = String(r?.email || "").trim().toLowerCase();
      const alerts = ALERT_ORDER.filter((a) => (r?.alerts || []).includes(a));
      if (!email || !alerts.length) continue;
      const key = alerts.join(",");
      if (!groups.has(key)) groups.set(key, { alerts, to: new Set() });
      groups.get(key)!.to.add(email);
    }
    if (!groups.size) {
      debugLog("[screening-email] Nenhum usuário ativo com alerta; e-mail não enviado.");
      return;
    }
    // Falha ou sem alterações: um e-mail só, para todos os que têm algum alerta
    const single = digest.run && digest.run.status !== "success" ? renderFailure(digest)
      : digest.run && hasNoChanges(digest) ? renderNoChanges(digest)
      : null;
    const sends = single
      ? [{ alerts: [] as Alert[], to: new Set([...groups.values()].flatMap((g) => [...g.to])), ...single }]
      : [...groups.values()].map((g) => ({ ...g, ...render(digest, g.alerts) }));
    for (const { alerts, to, subject, html } of sends) {
      await sql`
        insert into public.notification_outbox
          (context_type, channel, template_slug, recipient_type, recipient, subject, rendered_content, attachments, raw_payload, status)
        values
          ('SCREENING', 'email', 'screening-daily', 'INTERNAL', ${[...to].join(";")}, ${subject}, ${html},
           ${[{ content_id: "logo-wallet", storage_path: "logos/wallet-sbx-header-email.png" }] as never}::jsonb,
           ${{ run_id: runId, alerts, recipients: to.size } as never}::jsonb, 'pending')`;
    }
  } catch (err) {
    logError("[screening-email] Falha ao montar ou gravar o e-mail diário", err, { runId });
  }
}
