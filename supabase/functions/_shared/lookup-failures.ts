/**
 * @fileoverview Falha de consulta das etapas (ViaCEP, IBGE e sbX) — grava em simulation_events
 * @path supabase/functions/_shared/lookup-failures.ts
 *
 * Só a falha é gravada, sempre com status `failed` e motivo `timeout` (demorou demais) ou `partner_error` (respondeu com erro
 * ou não respondeu). CEP que não existe e oferta que não foi encontrada são respostas normais: não entram.
 *
 * - Usado por `address-query` (ViaCEP e IBGE) e, para a sbX, por `sbx-event`, `sbx-offer`, `sbx-offer-query`,
 *   `sbx-simulation-query`, `sbx-auth-exchange`, `public-gateway` (lista de ofertas), `orchestrator` e
 *   `financial-gateway-gate`. O `financial-gateway` usa só `lookupReason` e `lookupErrorText`, porque já tem os eventos dele.
 * - O login (`sbx-auth`) fica de fora.
 * - Grava em segundo plano: nunca atrasa nem muda a resposta ao cliente.
 * - A visita vem da página (`x-original-url`) ou de quem chama. Como o navegador pode mandar qualquer número, ela só é gravada
 *   se for da pessoa da sessão; sem sessão, fica vazia.
 * - Quem chama diz a tela (`step`) e, se souber, o produto. Sem produto, o banco usa o da visita.
 * - Quem chama nunca passa CEP, rua ou dado do cliente em `raw`.
 *
 * [BANCO] save_simulation_events: SQL completo no cabeçalho de `_shared/simulation-events.ts`.
 *
 * Histórico:
 * - 01/01/2027: sucesso (HTTP 2xx) fora do formato vira "respondeu HTTP 200 fora do formato.", e não "respondeu com erro".
 * - 31/12/2026: criação (v216).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import type { sql as Database } from "./db.ts";
import { captureInfrastructureSync } from "./infrastructure.ts";
import { logError } from "./logger.ts";
import { eventReason, runInBackground, saveSimulationEvents, type SimulationEventName, type SimulationEventOrigin, type SimulationEventStep } from "./simulation-events.ts";

/** Serviço consultado. */
export type LookupOrigin = Extract<SimulationEventOrigin, "viacep" | "ibge" | "sbx">;

/** Etapa da consulta. */
export type LookupEvent = Extract<SimulationEventName, "address_lookup" | "cities_lookup" | "offer_lookup" | "event_lookup" | "customer_lookup">;

/** Nome do serviço no texto do erro. */
const SERVICE_NAME: Record<LookupOrigin, string> = { viacep: "O ViaCEP", ibge: "O IBGE", sbx: "A sbX" };

/** Formato de um id nosso. O que vier diferente nem vai ao banco. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O erro e a causa dele: quem consulta costuma trocar o erro original por um código nosso. */
const chainOf = (error: unknown): unknown[] => [error, (error as { cause?: unknown } | null | undefined)?.cause];

/** Motivo da falha: demorou demais ou erro de quem foi consultado. */
export const lookupReason = (error: unknown): "timeout" | "partner_error" =>
  chainOf(error).some((item) => item && eventReason(item) === "timeout") ? "timeout" : "partner_error";

/** Código HTTP que o serviço devolveu, quando houve resposta. */
function httpStatusOf(error: unknown): number | null {
  for (const item of chainOf(error)) {
    const status = (item as { status?: unknown } | null | undefined)?.status;
    if (typeof status === "number") return status;
  }
  return null;
}

/** Texto do erro para o relatório. Não leva a mensagem original, que pode trazer o endereço consultado. */
export function lookupErrorText(origin: LookupOrigin, error: unknown): string {
  const name = SERVICE_NAME[origin];
  if (lookupReason(error) === "timeout") return `${name} demorou demais para responder.`;
  const status = httpStatusOf(error);
  if (status && status >= 200 && status < 300) return `${name} respondeu HTTP ${status} fora do formato.`;
  return status ? `${name} respondeu com erro (HTTP ${status}).` : `${name} não respondeu ou respondeu fora do esperado.`;
}

/** Uma falha de consulta. */
export interface LookupFailure {
  origin: LookupOrigin;
  event: LookupEvent;
  /** Tela em que o cliente estava. */
  step: SimulationEventStep;
  error: unknown;
  /** Pessoa da sessão: sem ela, a visita não é gravada. */
  userId?: string | null;
  /** Visita, quando a função já sabe qual é. Sem isso, vem da página. */
  visitId?: string | null;
  visitUpdateId?: string | null;
  /** Produto, quando a função sabe qual é. Sem ele, o banco usa o da visita. */
  productId?: number | string | null;
  /** O que foi consultado, sem dado do cliente (ex.: número da oferta, estado). */
  raw?: Record<string, unknown>;
}

/** Visita da página que fez a chamada. */
function visitOfPage(req: Request): { visitId: string | null; visitUpdateId: string | null } {
  try {
    const params = new URL(req.headers.get("x-original-url") ?? "", "https://app.local").searchParams;
    return { visitId: params.get("visit_id"), visitUpdateId: params.get("visit_update_id") };
  } catch {
    return { visitId: null, visitUpdateId: null };
  }
}

/** Números da visita, só se ela for da pessoa da sessão e a atualização for desta visita. */
async function ownVisit(sql: typeof Database, req: Request, failure: LookupFailure) {
  const page = visitOfPage(req);
  const visitId = failure.visitId ?? page.visitId;
  const visitUpdateId = failure.visitUpdateId ?? page.visitUpdateId;
  if (!failure.userId || !visitId || !UUID.test(visitId)) return {};
  try {
    const [visit] = await sql`
      select 1 as found from visit_entities where visit_id = ${visitId}::uuid and entity_id = ${failure.userId} limit 1`;
    if (!visit) return {};
    if (!visitUpdateId || !UUID.test(visitUpdateId)) return { visit_id: visitId };
    const [update] = await sql`
      select 1 as found from visit_updates where id = ${visitUpdateId}::uuid and visit_id = ${visitId}::uuid limit 1`;
    return { visit_id: visitId, ...(update && { visit_update_id: visitUpdateId }) };
  } catch (err) {
    logError("lookup-failures: visita", err); // a falha é gravada mesmo sem a visita
    return {};
  }
}

/** Grava uma falha de consulta, em segundo plano. */
export function recordLookupFailure(sql: typeof Database, req: Request, failure: LookupFailure): void {
  const { geoPending: _geoPending, ...infra } = captureInfrastructureSync(req);
  const created_at = new Date().toISOString();
  runInBackground("lookup-failures", async () => {
    await saveSimulationEvents(sql, [{
      ...(await ownVisit(sql, req, failure)),
      product_id: failure.productId ?? null, step: failure.step,
      origin: failure.origin, event: failure.event, status: "failed", reason: lookupReason(failure.error),
      error_message: lookupErrorText(failure.origin, failure.error), infra, created_at,
      raw_payload: { ...failure.raw, http_status: httpStatusOf(failure.error) },
    }]);
  });
}
