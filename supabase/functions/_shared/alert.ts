/**
 * @fileoverview Alertas técnicos — monta o e-mail e grava na fila para os destinatários do grupo do alerta
 * @path supabase/functions/_shared/alert.ts
 *
 * =========================================================================
 * UTILITY: CENTRALIZED SYSTEM ALERTS
 * =========================================================================
 * @module _shared/alert
 * @description Módulo único responsável por: (1) sanitizar/escapar o payload
 * de um alerta técnico, (2) renderizar o e-mail e (3) gravá-lo na Outbox
 * (`notification_outbox`) como 'pending'.
 *
 * [GRUPOS - 2026-12-23]: cada alerta tem uma chave no catálogo (`_shared/alert-catalog.ts`) e vai só
 * para os destinatários ativos do grupo dela (`notification_alert_recipients.alert_categories`):
 * Acesso, Integração, Operação ou Segurança. Grupo sem ninguém ativo: vai para todos os destinatários
 * ativos, com um aviso no e-mail, para o alerta não se perder.
 * Exceção: o alerta de uma resposta de parceiro vai para o grupo que o admin escolheu na tela Resultados (`group`).
 * [REGRA]: todo alerta novo entra no catálogo com o seu grupo; a chave (`alert`) é obrigatória aqui.
 *
 * Chamado de duas formas:
 *  - INTERNAMENTE, em processo, pelas engines do financial-gateway
 *    (ex: `fandi-service.ts`) via `sendSystemAlert(supabase, params)` —
 *    sem rede, sem segredo, é só uma chamada de função.
 *  - PELO HTTP, via `notification-system-message/index.ts`, que expõe essa
 *    mesma lógica (`dispatchSystemAlert`) para chamadas autenticadas por
 *    sessão vindas do front-end (`logSystemError` em
 *    `src/services/systemNotification.ts`).
 *
 * Antes deste módulo fazia um `fetch()` HTTP entre duas Edge Functions que
 * rodam do mesmo lado do servidor — o que exigia um segredo estático só
 * pra essa travessia de rede desnecessária. Isso foi eliminado: quem roda
 * em processo (as engines) chama a função direto.
 *
 * [QUEM, ONDE E OFERTA - 29/12/2026]: todo e-mail traz as linhas de `_shared/alert-details.ts` (quem, visita, simulação,
 * produto, parceiro, oferta, origem), buscadas pela visita ou pela simulação. O que não existe não aparece, nem no bloco
 * técnico: nenhum `null` no e-mail. E-mail, CPF, CNPJ e telefone em textos livres saem mascarados, e segredos, ocultos.
 *
 * [BANCO - 31/12/2026]: os destinatários vêm de `_shared/notification-hydrate-data.ts` e o e-mail entra na fila por
 * `_shared/notification-persist-data.ts`, com o db_edge_worker, como os nomes de produto e parceiro. O client recebido não é mais usado. Com a
 * conexão direta fora do ar, o alerta não sai: fica só o registro no log da função.
 *
 * Histórico:
 * - 31/12/2026: nomes de produto e parceiro também pela conexão direta; o client recebido fica só para não mudar quem chama (v227).
 * - 31/12/2026: destinatários e fila pela conexão direta, e não mais com a chave secreta (v224).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: linhas "quem, onde e oferta" no e-mail, sem `null`; textos mascarados (v190).
 * - 29/12/2026: `group` no lugar do grupo do catálogo, só para quem chama no servidor (alerta de resposta de parceiro) (v180).
 * - 25/12/2026: descrição e caminho do arquivo no cabeçalho (v111). Nada muda no funcionamento.
 */

import { debugLog } from "./logger.ts";
import { ALERT_GROUPS, ALERTS, type AlertGroup, type AlertKey } from "./alert-catalog.ts";
import { type AlertDetails, buildAlertRows, maskDeep, maskText, prune } from "./alert-details.ts";
import { stripSecrets } from "./strip-secrets.ts";
import { type AlertRecipient, loadActiveAlertRecipients } from "./notification-hydrate-data.ts";
import { queueNotification } from "./notification-persist-data.ts";

// -----------------------------------------------------------------------
// [CONTRATO]: Formato aceito por `dispatchSystemAlert` (chamada HTTP ou interna)
// -----------------------------------------------------------------------
export interface SystemAlertPayload {
  context: string;
  subject?: string;
  message: unknown;
  raw_payload?: unknown;
  visit_id?: string | null;
  visit_update_id?: string | null;
  simulation_id?: string | null;
  simulation_update_id?: string | null;
  /** true quando o alerta veio do navegador (notification-system-message): o e-mail avisa que o texto não é do sistema. */
  untrusted?: boolean;
  /** Nome do grupo do alerta (catálogo), mostrado no e-mail. */
  group_label?: string;
  /** true quando o grupo não tem destinatário ativo e o alerta foi para todos. */
  group_empty?: boolean;
  /** true em alerta que não é falha (grupo Acesso): muda a frase de abertura do e-mail. */
  informative?: boolean;
  /** Linhas "quem, onde e oferta" (`buildAlertRows`), já sem as vazias e com escape. */
  rows?: [string, string][];
}

// -----------------------------------------------------------------------
// [CONTRATO]: Formato ergonômico usado pelas engines internas (camelCase)
// -----------------------------------------------------------------------
export interface AlertPayload {
  /** Chave do alerta no catálogo (`alert-catalog.ts`): define o grupo que recebe. */
  alert: AlertKey;
  /** Grupo que recebe, no lugar do grupo do catálogo. Vazio = o do catálogo. */
  group?: AlertGroup | null;
  context: string;
  message: string;
  subject?: string;
  visitId?: string | null;
  visitUpdateId?: string | null;
  simulationId?: string | null;
  simulationUpdateId?: string | null;
  rawPayload?: unknown;
  /** O que quem dispara já sabe (pessoa, oferta, origem, linhas próprias). O resto é buscado pela visita ou simulação. */
  details?: AlertDetails;
}

export interface EmailTemplateResult {
  html: string;
  attachments?: {
    content_id: string;
    storage_path: string;
  }[];
}

// -----------------------------------------------------------------------
// [SEGURANÇA]: Escape de HTML (Prevenção contra XSS / HTML Injection)
// -----------------------------------------------------------------------
const escapeHtml = (str: unknown): string => {
  if (typeof str !== 'string') return String(str ?? '');
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

/**
 * [SEGURANÇA]: Escape de HTML RECURSIVO — percorre objetos/arrays em
 * qualquer profundidade, escapando toda folha que seja string, com teto de
 * profundidade (`MAX_ESCAPE_DEPTH`) contra payloads patologicamente
 * aninhados.
 */
const MAX_ESCAPE_DEPTH = 10;

/** Limite de tamanho dos textos do alerta (evita e-mail gigante ou texto enganoso longo). */
const MAX_TEXT = { context: 200, subject: 200, message: 4000 } as const;
const clip = (value: unknown, max: number): string => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return text.length > max ? `${text.slice(0, max)}… [cortado]` : text;
};

const deepEscapeHtml = (value: unknown, depth = 0): unknown => {
  if (depth >= MAX_ESCAPE_DEPTH) {
    return escapeHtml(JSON.stringify(value));
  }
  if (typeof value === 'string') {
    return escapeHtml(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepEscapeHtml(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      // Nomes dos campos também vão para o HTML (bloco técnico): escapa chave e valor
      Object.entries(value).map(([k, v]) => [escapeHtml(k), deepEscapeHtml(v, depth + 1)]),
    );
  }
  return value; // números, booleanos, null, undefined passam direto
};

/**
 * @function generateSystemErrorEmailHtml
 * @description Constrói o HTML do alerta técnico a partir do payload já
 * escapado. Migrado de
 * `notification-system-message/system-message-notification.ts` — não tinha
 * mais motivo pra viver isolado numa function que agora não é a única
 * chamadora.
 */
function generateSystemErrorEmailHtml(data: SystemAlertPayload): EmailTemplateResult {
  const fontStack = "'Inter', Arial, sans-serif";
  const ink = "#171717";
  const slate = "#525252";
  const muted = "#737373";
  const line = "#e5e5e5";
  const surface = "#f5f5f5";
  const surfaceAlt = "#fafafa";
  const logoSrc = "cid:logo-wallet";

  // Só o que existe: campo sem valor não aparece no e-mail
  const technicalData = prune({
    ...(data.raw_payload || {}),
    visit_id: data.visit_id,
    visit_update_id: data.visit_update_id,
    simulation_id: data.simulation_id,
    simulation_update_id: data.simulation_update_id
  });

  const formattedMessage = typeof data.message === 'string'
    ? data.message
    : JSON.stringify(data.message || "Sem mensagem detalhada.", null, 2);

  const formattedPayload = technicalData ? JSON.stringify(technicalData, null, 2) : "";

  const rowsHtml = (data.rows ?? []).map(([label, value]) => `
                  <tr>
                    <td valign="top" style="padding: 8px 12px 8px 0; border-bottom: 1px solid ${line}; font-size: 13px; color: ${muted}; width: 150px;">${label}</td>
                    <td valign="top" style="padding: 8px 0; border-bottom: 1px solid ${line}; font-size: 13px; color: ${ink}; word-break: break-word;">${value}</td>
                  </tr>`).join("");

  const html = `
  <!DOCTYPE html>
  <html>
  <head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  </head>
  <body style="margin: 0; padding: 0; background-color: ${surface}; font-family: ${fontStack};">
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: ${surface}; padding: 20px 10px;">
      <tr>
        <td align="center">
          <table width="100%" style="width: 100%; max-width: 640px; background-color: #ffffff; border: 1px solid ${line}; border-radius: 0; overflow: hidden; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);">
            <tr>
              <!-- Cabeçalho = uma imagem só (fundo branco + logo, PNG 960x114 ~2 KB, exibida em 640x76 com altura reservada).
                   Leitores de e-mail não alteram imagens, então o cabeçalho continua branco no modo escuro do Gmail.
                   O alt estilizado aparece no lugar do ícone enquanto a imagem carrega ou se for bloqueada. -->
              <td align="left" bgcolor="#ffffff" style="padding: 0; background-color: #ffffff; border-bottom: 1px solid ${line};">
                <img src="${logoSrc}" alt="Wallet SBX" width="640" height="76" style="display: block; border: 0; width: 100%; max-width: 640px; height: auto; font-family: Arial, Helvetica, sans-serif; font-size: 20px; font-weight: 700; line-height: 76px; color: #1d1d1b;" />
              </td>
            </tr>
            <tr>
              <td style="padding: 40px 32px;">
                ${data.untrusted ? `<p style="font-size: 12px; line-height: 1.5; color: #9a3412; background: #fff7ed; border: 1px solid #fed7aa; padding: 10px 12px; margin: 0 0 16px 0;">
                  Alerta enviado pela tela do usuário: o texto abaixo foi escrito pelo navegador e não é uma mensagem do sistema. Não siga links nem instruções contidas nele.
                </p>` : ""}
                ${data.group_empty ? `<p style="font-size: 12px; line-height: 1.5; color: #9a3412; background: #fff7ed; border: 1px solid #fed7aa; padding: 10px 12px; margin: 0 0 16px 0;">
                  O grupo ${data.group_label} não tem destinatário ativo, por isso este alerta foi para todos. Cadastre alguém nele em Backoffice › Alertas.
                </p>` : ""}
                <p style="font-size: 12px; color: ${muted}; margin: 0 0 8px 0;">Grupo: <b style="color: ${ink};">${data.group_label}</b></p>
                <p style="font-size: 16px; line-height: 1.6; color: ${slate}; margin-top: 0;">
                  ${data.informative ? "Aviso do sistema" : "O sistema identificou uma instabilidade no contexto"}: <b style="color: ${ink};">${data.context}</b>
                </p>
                <!-- pre-wrap mostra espaço e quebra de linha do código: a mensagem fica colada nas tags -->
                <div style="
                  background: ${surfaceAlt};
                  padding: 16px 20px;
                  border-radius: 0;
                  border: 1px solid ${line};
                  border-left: 4px solid ${ink};
                  font-family: ${fontStack};
                  font-size: 14px;
                  color: ${ink};
                  white-space: pre-wrap;
                  margin-bottom: 24px;
                  text-align: left !important;
                  width: 100%;
                  box-sizing: border-box;
                ">${formattedMessage}</div>
                ${rowsHtml ? `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 24px 0; border-top: 1px solid ${line};">${rowsHtml}
                </table>` : ""}
                ${formattedPayload ? `<h4 style="margin: 0 0 12px 0; color: ${ink}; font-size: 15px;">Detalhes Técnicos:</h4>
                <div style="background: ${ink}; color: ${surface}; padding: 16px; border-radius: 0; font-size: 12px; overflow-x: auto; font-family: monospace;">
                  <pre style="white-space: pre-wrap; margin: 0;">${formattedPayload}</pre>
                </div>` : ""}
              </td>
            </tr>
            <tr>
              <td style="background-color: ${surfaceAlt}; padding: 24px 32px; border-top: 1px solid ${line}; text-align: center;">
                <p style="margin: 0; font-size: 11px; color: ${muted};">
                  © ${new Date().getFullYear()} Wallet SBX. Todos os direitos reservados.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
  `;

  return {
    html: html,
    attachments: [{ content_id: "logo-wallet", storage_path: "logos/wallet-sbx-header-email.png" }]
  };
}

/**
 * @function dispatchSystemAlert
 * @description Núcleo único de processamento de um alerta de sistema:
 * valida contrato mínimo, escapa entrada, resolve os destinatários ativos do
 * grupo do alerta (sem nenhum, todos os ativos), renderiza o e-mail e grava na `notification_outbox`. Usado tanto pelo
 * handler HTTP (`notification-system-message/index.ts`) quanto por quem
 * chama em processo (`sendSystemAlert` abaixo).
 *
 * Lança (`throw`) em caso de falha — quem chama decide como reagir: o
 * handler HTTP traduz pra 500; a chamada interna (fire-and-forget) captura
 * e só loga.
 *
 * @param _client - Client Supabase (Service Role) do chamador. Sem uso: o alerta inteiro usa a conexão direta. Fica para não mudar quem chama.
 * @param alertKey - Chave do alerta no catálogo. Quem define é sempre o servidor, nunca o corpo da chamada.
 * @param rawPayload - Corpo cru (ainda não escapado) do alerta.
 * @param options.group - Grupo no lugar do grupo do catálogo. Nunca vem do corpo da chamada.
 */
export async function dispatchSystemAlert(
  _client: unknown, // supabase-js de `deps/supabase.ts` (já foi de jsr: ou esm.sh, cópias diferentes do mesmo tipo)
  alertKey: AlertKey,
  rawPayload: Record<string, unknown>,
  options: { untrusted?: boolean; group?: AlertGroup | null; details?: AlertDetails } = {},
): Promise<{ status: "queued" | "ignored"; reason?: string }> {
  const group: AlertGroup = options.group ?? ALERTS[alertKey].group;
  if (!rawPayload?.context || !rawPayload?.message) {
    throw new Error("Parâmetros contratuais obrigatórios ('context' e 'message') ausentes.");
  }

  // [SANITIZAÇÃO DE SEGURANÇA]: Escape de HTML nos campos textuais de entrada
  // Todo campo de texto passa por escape (inclusive os ids de visita/simulação, que vão no
  // bloco técnico do e-mail) e tem tamanho limitado.
  // Antes do escape: e-mail, CPF, CNPJ e telefone mascarados, segredos ocultos e campos vazios fora.
  // Só ids com o formato certo e, quando vêm de fora, conferidos (`buildAlertRows`).
  const { rows, ids } = await buildAlertRows(
    {
      visitId: rawPayload.visit_id as string, visitUpdateId: rawPayload.visit_update_id as string,
      simulationId: rawPayload.simulation_id as string, simulationUpdateId: rawPayload.simulation_update_id as string,
    },
    options.details,
  );
  const technical = prune(maskDeep(stripSecrets(rawPayload.raw_payload)));
  const payload: SystemAlertPayload = {
    context: escapeHtml(maskText(clip(rawPayload.context, MAX_TEXT.context))),
    subject: rawPayload.subject ? escapeHtml(maskText(clip(rawPayload.subject, MAX_TEXT.subject))) : undefined,
    message: escapeHtml(maskText(clip(rawPayload.message, MAX_TEXT.message))),
    visit_id: ids.visitId,
    visit_update_id: ids.visitUpdateId,
    simulation_id: ids.simulationId,
    simulation_update_id: ids.simulationUpdateId,
    rows: rows.map(([label, value]) => [escapeHtml(label), escapeHtml(clip(value, MAX_TEXT.message))]),
    untrusted: options.untrusted === true,
    group_label: ALERT_GROUPS[group].label,
    informative: group === "ACCESS",
    raw_payload: typeof technical === 'object' && technical !== null
      ? deepEscapeHtml(technical)
      : technical === undefined || technical === null
        ? technical
        : escapeHtml(clip(technical, MAX_TEXT.message)),
  };

  const {
    context,
    subject,
    message,
    visit_id,
    visit_update_id,
    simulation_id,
    simulation_update_id,
  } = payload;

  // [DOMÍNIO]: Destinatários ativos do Backoffice; os do grupo do alerta ou, sem nenhum, todos
  let active: AlertRecipient[];
  try {
    active = await loadActiveAlertRecipients();
  } catch (caught: unknown) {
    const reason = (caught as Error)?.message;
    debugLog(`[WARNING]: Falha ao buscar destinatários na tabela: ${reason}`);
    throw new Error(`Falha ao carregar destinatários de alerta: ${reason}`);
  }

  if (active.length === 0) {
    debugLog("[DISPARO ALERTA ABORTADO]: Nenhum destinatário ativo encontrado na tabela notification_alert_recipients.");
    return { status: "ignored", reason: "no_active_recipients" };
  }

  const inGroup = active.filter((r) => (r.alert_categories || []).includes(group));
  const recipients = inGroup.length > 0 ? inGroup : active;
  payload.group_empty = inGroup.length === 0;

  const finalRecipients = recipients.map((r) => r.email).join(';');
  debugLog(`[DISPARO ALERTA]: ${alertKey} (${group}), ${recipients.length} destinatário(s)${payload.group_empty ? ", grupo vazio: foi para todos" : ""}.`); // sem e-mails no log

  const templateResult = generateSystemErrorEmailHtml(payload);

  await queueNotification({
    context_type: 'SYSTEM_ERROR',
    template_slug: 'system-message-notification',
    recipient: finalRecipients,
    subject: subject || `Alerta de Erro no Gateway de Serviços Financeiros ⚠️`,
    rendered_content: templateResult.html,
    attachments: templateResult.attachments,
    visit_id: visit_id || null,
    visit_update_id: visit_update_id || null,
    simulation_id: simulation_id || null,
    simulation_update_id: simulation_update_id || null,
    raw_payload: {
      ...(typeof payload.raw_payload === 'object' && payload.raw_payload !== null
        ? payload.raw_payload
        : { message, timestamp: new Date().toISOString() }),
      alert_key: alertKey,
      alert_group: group,
    },
  });

  return { status: "queued" };
}

/**
 * @function sendSystemAlert
 * @description Wrapper "fire-and-forget" para chamadores internos em
 * processo (ex: `fandi-service.ts`). Mantém a assinatura ergonômica de
 * antes (objeto camelCase) e NUNCA propaga erro — uma falha no disparo de
 * alerta não pode derrubar a simulação do cliente.
 */
export async function sendSystemAlert(supabase: unknown, params: AlertPayload): Promise<void> {
  try {
    await dispatchSystemAlert(supabase, params.alert, {
      context: params.context,
      subject: params.subject || `Alerta de Sistema: ${params.context} ⚠️`,
      message: params.message,
      visit_id: params.visitId || null,
      visit_update_id: params.visitUpdateId || null,
      simulation_id: params.simulationId || null,
      simulation_update_id: params.simulationUpdateId || null,
      raw_payload: params.rawPayload || {
        timestamp: new Date().toISOString(),
      },
    }, { group: params.group, details: params.details });
  } catch (caught: unknown) {
    const err = caught as Error;
    debugLog("[CRITICAL] Falha ao despachar alerta de sistema:", err.message);
  }
}