/**
 * @fileoverview E-mail ao cliente no envio da solicitação à FlowCredi (Imobiliário, Home Equity e Car Equity)
 * @path supabase/functions/financial-gateway/flowcredi-lead-email.ts
 *
 * Único e-mail da FlowCredi ao cliente: sai no "Enviar solicitação", depois que ela devolveu o protocolo (`processoId`).
 * Quem só simulou não recebe e-mail; a simulação fica em Minhas simulações. O `simulation-handler.ts` chama este arquivo e
 * grava o e-mail na `notification_outbox`, junto com a simulação.
 *
 * Os cards são as condições da última simulação gravada em `simulation_consults`, as mesmas que o cliente viu. Sem elas
 * (Car Equity sem a etapa de ofertas), o e-mail sai só com os valores enviados. O desenho está em `flowcredi-notifications.ts`.
 *
 * Segurança: quem chama já conferiu a sessão e que a simulação é desse cliente (`validateSimulationIntegrity`). O
 * destinatário vem do cadastro (`payload.entity`), nunca do navegador.
 *
 * Histórico:
 * - 28/12/2026: criado (v165). Antes o e-mail saía a cada simulação.
 */

import type { Consultation, SimulationPayload } from "../_shared/types.ts";
import { logError } from "../_shared/logger.ts";
import { type FlowEmailProduct, generateUserEmailNotificationHtml } from "./flowcredi-notifications.ts";
import type { FlowNotification } from "./flowcredi-service.ts";

/** O que este arquivo usa do cliente do banco (`_shared/db.ts`). */
type Sql = (strings: TemplateStringsArray, ...values: (string | null)[]) => PromiseLike<Record<string, unknown>[]>;

/** Produto (`product_types.id`) → e-mail, assunto e identificação do modelo. */
const EMAILS: Record<number, { product: FlowEmailProduct; slug: string; subject: string }> = {
  1: { product: "mortgage", slug: "flowcredi-mortgage-lead-sent", subject: "Sua solicitação de financiamento imobiliário foi enviada" },
  6: { product: "home_equity", slug: "flowcredi-home-equity-lead-sent", subject: "Sua solicitação de crédito com garantia de imóvel foi enviada" },
  7: { product: "auto_equity", slug: "flowcredi-auto-equity-lead-sent", subject: "Sua solicitação de crédito com garantia de veículo foi enviada" },
};

/** Condições exibidas na última simulação gravada. Falha na leitura → nenhuma: o e-mail sai sem os cards. */
async function savedConditions(sql: Sql, simulationId: string): Promise<Consultation[]> {
  try {
    const rows = await sql`
      SELECT sc.financial_institution_id, sc.simulation_details->'details' AS details
        FROM simulation_consults sc
       WHERE sc.simulation_id = ${simulationId}
         AND sc.is_selected
         AND sc.simulation_details ? 'details'
         AND sc.simulation_details->'details'->>'visivel' IS DISTINCT FROM 'false'
         AND sc.created_at = (SELECT max(c2.created_at) FROM simulation_consults c2
                               WHERE c2.simulation_id = ${simulationId} AND c2.simulation_details ? 'details')`;
    return rows as unknown as Consultation[];
  } catch (err) {
    logError("flowcredi-lead-email: condições da simulação", err);
    return [];
  }
}

/** Garantia em uma linha: "Casa · São Paulo/SP" ou "ABC1D23 · 2021 · SP". Imóveis usa o lote. */
function collateralText(product: FlowEmailProduct, payload: SimulationPayload): string | undefined {
  const sim = (payload.simulation_details ?? {}) as Record<string, unknown>;
  /** Campo digitado, sem espaços nas pontas. */
  const text = (key: string) => String(sim[key] ?? "").trim();
  if (product === "home_equity") {
    return [text("property_type"), [text("property_city"), text("property_state").toUpperCase()].filter(Boolean).join("/")].filter(Boolean).join(" · ");
  }
  if (product === "auto_equity") {
    return [text("vehicle_plate").toUpperCase(), text("vehicle_year"), text("vehicle_state").toUpperCase()].filter(Boolean).join(" · ");
  }
  return undefined;
}

/**
 * E-mail da solicitação enviada, no formato de `raw.notifications`. Nunca lança: a solicitação já está na FlowCredi, e uma
 * falha aqui não pode virar erro de envio para o cliente. Sem e-mail no cadastro → lista vazia.
 * @param lead linha do envio (`leadConsult`): protocolo, valor do bem, financiado e prazo
 */
export async function leadNotifications(sql: Sql, payload: SimulationPayload, lead: Consultation | undefined): Promise<FlowNotification[]> {
  try {
    const config = EMAILS[Number(payload.product_id)];
    const recipient = payload.entity?.email;
    if (!config || !recipient || !lead) return [];
    const conditions = payload.simulation_id ? await savedConditions(sql, String(payload.simulation_id)) : [];
    const email = generateUserEmailNotificationHtml(config.product, conditions, payload, {
      protocolo: lead.external_operation_id,
      valorImovel: Number(lead.requested_value ?? 0),
      valorFinanciado: Number(lead.financed_amount ?? 0),
      prazo: Number(lead.installments ?? 0),
      imovelTexto: collateralText(config.product, payload),
    });
    return [{
      channel: "email",
      template_slug: config.slug,
      recipient_type: "ENTITY",
      recipient,
      subject: config.subject,
      email_body: email.html,
      attachments: email.attachments ?? [],
    }];
  } catch (err) {
    logError("flowcredi-lead-email: montagem do e-mail", err);
    return [];
  }
}
