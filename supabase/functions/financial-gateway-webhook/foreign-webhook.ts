/**
 * @fileoverview Aviso (webhook) que não é de simulação nossa — alerta de Segurança e conferência do aviso adiantado
 * @path supabase/functions/financial-gateway-webhook/foreign-webhook.ts
 *
 * Dois casos avisam a equipe (alerta `webhook_unknown_simulation`, grupo Segurança):
 * - assinatura ausente ou que não confere, ou simulação de outro parceiro: na hora. Na FlowCredi, a assinatura já tem o alerta
 *   dela (`webhook_signature_invalid`);
 * - assinatura certa e simulação que não existe: só depois de 1 minuto. Antes disso pode ser só um aviso adiantado (race
 *   condition), que é aplicado assim que a simulação é salva.
 * No máximo um e-mail por hora por parceiro e motivo, contado para todas as instâncias (`claim_rate_limit_alert`). Todos os
 * avisos ficam em simulation_events, com ou sem e-mail.
 *
 * [BANCO] `claim_rate_limit_alert`: reserva o envio do alerta. SQL completo abaixo.
 *
 * -------------------------------------------------------------------------
 * [BANCO] claim_rate_limit_alert (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.claim_rate_limit_alert(p_bucket_key text)
 *  RETURNS boolean
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * begin
 *   insert into public.edge_rate_limits (bucket_key, window_start, request_count)
 *   values ('alert:' || p_bucket_key, now(), 1)
 *   on conflict (bucket_key) do update set window_start = now(), request_count = 1
 *     where public.edge_rate_limits.window_start <= now() - interval '1 hour';
 *   return found;
 * end;
 * $function$;
 * revoke execute on function public.claim_rate_limit_alert(text) from public, anon, authenticated;
 * grant execute on function public.claim_rate_limit_alert(text) to service_role, db_edge_worker;
 * comment on function public.claim_rate_limit_alert(text) is 'Jornada: reserva o envio de um alerta repetível (no máximo um por hora por chave), em edge_rate_limits. Devolve true se pode enviar.';
 *
 * Histórico:
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 31/12/2026: os motivos (`ForeignKind`) vêm de `_shared/fandi-notice.ts` (v216). Nada muda no funcionamento.
 * - 31/12/2026: criação (v215).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createClient } from "../_shared/deps/supabase.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import { sql } from "../_shared/db.ts";
import type { ForeignKind } from "../_shared/fandi-notice.ts";
import { runInBackground } from "../_shared/simulation-events.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";
import type { OriginDetails } from "../_shared/types.ts";

/** Aviso que não é nosso. `signature`: assinatura falsa ou ausente; `simulation`: simulação que não existe. */
export interface ForeignWebhook {
  partner: "fandi" | "flowcredi";
  kind: ForeignKind;
  /** Número que veio no aviso. Pode ser inventado: vai como texto, e não como a simulação do alerta. */
  simulationId?: string | null;
  /** Número do processo no parceiro (FlowCredi). */
  operationId?: string | null;
  infra?: Partial<OriginDetails> | null;
}

/** Nome do parceiro no e-mail. */
const PARTNER_NAME = { fandi: "Fandi", flowcredi: "FlowCredi" } as const;

/** Motivo no e-mail: título, linha "Motivo" e explicação. */
const KIND_TEXT = {
  signature: { subject: "aviso falso recusado", reason: "Assinatura ausente ou que não confere", message: "O aviso foi recusado e nada foi alterado." },
  simulation: { subject: "aviso de simulação que não existe", reason: "Simulação não encontrada depois de 1 minuto", message: "A assinatura confere, mas a simulação não está no nosso banco. Nada foi alterado." },
  other_partner: { subject: "aviso de simulação de outro parceiro", reason: "A simulação é de outro parceiro", message: "O aviso foi recusado e nada foi alterado." },
} as const;

/** Espera antes de dizer que a simulação não existe. */
const WAIT_MS = 60 * 1000;

/** Manda o alerta, no máximo um por hora por parceiro e motivo. */
export async function alertForeignWebhook(notice: ForeignWebhook): Promise<void> {
  const [claim] = await sql`select public.claim_rate_limit_alert(${`webhook-desconhecido:${notice.partner}:${notice.kind}`}) as ok`;
  if (claim?.ok !== true) return;
  const partner = PARTNER_NAME[notice.partner];
  const text = KIND_TEXT[notice.kind];
  const client = createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), { auth: { persistSession: false } });
  await sendSystemAlert(client, {
    alert: "webhook_unknown_simulation",
    context: `financial-gateway-webhook: ${notice.partner}`,
    subject: `Alerta ${partner}: ${text.subject} ⚠️`,
    message: `Chegou no webhook da ${partner} um aviso que não é de simulação nossa. ${text.message}`,
    details: {
      origin: {
        ip: notice.infra?.ip_address, city: notice.infra?.city, state: notice.infra?.state, country: notice.infra?.country,
      },
      rows: [["Parceiro", partner], ["Motivo", text.reason], ["Simulação no aviso", notice.simulationId?.slice(0, 60)], ["Processo no aviso", notice.operationId?.slice(0, 60)]],
    },
  });
}

/**
 * Cuida de um aviso guardado como pendente, sem segurar a resposta. Confere na hora, porque a simulação pode ter sido salva
 * enquanto o aviso era guardado, e de novo depois de 1 minuto: se ela continua sem existir, avisa a equipe. O aviso segue
 * pendente, e ainda é aplicado se a simulação for salva mais tarde.
 */
export function watchPendingWebhook(
  watch: { notice: ForeignWebhook; exists: () => Promise<boolean>; apply: () => Promise<number> },
  waitMs: number = WAIT_MS,
): void {
  runInBackground("webhook: aviso pendente", async () => {
    if (await watch.exists()) {
      await watch.apply();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    if (await watch.exists()) await watch.apply();
    else await alertForeignWebhook(watch.notice);
  });
}
