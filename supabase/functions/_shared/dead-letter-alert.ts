/**
 * @fileoverview Alerta do e-mail que falhou em todas as tentativas
 * @path supabase/functions/_shared/dead-letter-alert.ts
 *
 * Usado pelas duas pontas que podem desistir de uma notificação: `notification-gateway` (o envio falhou) e
 * `notification-dispatcher` (o gateway não respondeu ou recusou a chamada). O destinatário vai sempre mascarado.
 *
 * O alerta deste tipo que também falha não gera outro: com a conta de e-mail fora, seria um alerta novo a cada falha,
 * sem fim.
 *
 * Histórico:
 * - 29/12/2026: criação (v190). Antes só o gateway avisava, com o e-mail inteiro do destinatário.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sendSystemAlert } from "./alert.ts";
import { maskEmail } from "./alert-details.ts";

/** Campos da linha de `notification_outbox` usados no alerta. */
export interface DeadNotification {
  id: string | number;
  recipient?: string | null;
  template_slug?: string | null;
  max_retries?: number | null;
  visit_id?: string | null;
  visit_update_id?: string | null;
  simulation_id?: string | null;
  simulation_update_id?: string | null;
  raw_payload?: { alert_key?: unknown } | null;
}

/** Avisa que a notificação esgotou as tentativas. Não lança (`sendSystemAlert`). */
export async function alertDeadLetter(client: unknown, item: DeadNotification, attempts: number, error: string, source: string): Promise<void> {
  if (item.raw_payload?.alert_key === "email_dead_letter") return;
  const recipients = String(item.recipient ?? "").split(/[;,]/).map((email) => maskEmail(email)).filter(Boolean);
  await sendSystemAlert(client, {
    alert: "email_dead_letter",
    context: `${source} (Dead Letter Queue)`,
    subject: `⚠️ Notificação ${item.id} caiu em Dead Letter após ${attempts} tentativas`,
    message: `Um e-mail esgotou o limite de tentativas (${item.max_retries || 3}) e não será mais reenviado automaticamente. Último erro: ${error}`,
    visitId: item.visit_id,
    visitUpdateId: item.visit_update_id,
    simulationId: item.simulation_id,
    simulationUpdateId: item.simulation_update_id,
    details: {
      rows: [
        ["Destinatário", recipients.join("; ")],
        ["E-mail", item.template_slug],
        ["Notificação", item.id],
        ["Tentativas", attempts],
      ],
    },
    rawPayload: { targetId: item.id, retry_count: attempts, error },
  });
}
