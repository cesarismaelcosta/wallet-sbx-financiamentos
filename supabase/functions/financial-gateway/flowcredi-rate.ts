/**
 * @fileoverview Regime de juros e índice dos produtos da FlowCredi (pré ou pós-fixado, IPCA, TR…)
 * @path supabase/functions/financial-gateway/flowcredi-rate.ts
 *
 * O retorno do simulador (`POST /simulador`) não traz o regime nem o índice. Eles vêm do catálogo do mesmo
 * simulador (`GET /tipos-credito/{tipoCredito}/bancos`), por banco e `id_produto`: `interestRegime` (PRE ou POS)
 * e `rateIndexer`. Aqui ficam só as funções puras; a chamada está em `flowcredi-service.ts` (`loadRateCatalog`).
 * Usado também por `flowcredi-notifications.ts` (e-mail). A tela tem a mesma regra em `flowcredi.types.ts`.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */

import { normalizeInstitution } from "../_shared/financial-institutions.ts";

/** Regime e índice de um produto, como a FlowCredi devolve (null = não informado). */
export interface FlowRateInfo {
  interestRegime: string | null;
  rateIndexer: string | null;
}

/** Campos da condição usados para saber o regime e o índice. */
export interface FlowRateFields extends Partial<FlowRateInfo> {
  produto?: string | null;
  idProduto?: string | null;
}

/** Chave do catálogo: banco (sem acento e em minúsculas) + id do produto. */
export const rateKey = (banco: unknown, idProduto: unknown) =>
  `${normalizeInstitution(String(banco ?? ""))}|${String(idProduto ?? "").trim()}`;

/** Texto curto do catálogo em maiúsculas; vazio, muito longo ou de outro tipo → null. */
function code(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim().toUpperCase() : "";
  return text && text.length <= 30 ? text : null;
}

/** Catálogo da FlowCredi → regime e índice por banco e produto. Formato inesperado → catálogo vazio. */
export function parseRateCatalog(body: unknown): Map<string, FlowRateInfo> {
  const out = new Map<string, FlowRateInfo>();
  if (!Array.isArray(body)) return out;
  for (const bank of body as { banco?: unknown; produtos?: unknown }[]) {
    if (!bank?.banco || !Array.isArray(bank.produtos)) continue;
    for (const p of bank.produtos as Record<string, unknown>[]) {
      if (!p?.id_produto) continue;
      out.set(rateKey(bank.banco, p.id_produto), { interestRegime: code(p.interestRegime), rateIndexer: code(p.rateIndexer) });
    }
  }
  return out;
}

/** Pós-fixado: pelo regime da FlowCredi; sem ele (simulação antiga), pelo nome do produto. */
export function isPosFixado(d: FlowRateFields): boolean {
  if (d.interestRegime) return /^P[OÓ]S/i.test(d.interestRegime);
  if (d.rateIndexer) return true;
  return /p[oó]s|ipca/i.test(`${d.produto ?? ""} ${d.idProduto ?? ""}`);
}

/** Final da taxa no pós-fixado: " + IPCA", " + TR"… Pré-fixado ou índice não informado → vazio. */
export function rateIndexSuffix(d: FlowRateFields): string {
  if (!isPosFixado(d)) return "";
  const index = d.rateIndexer && d.rateIndexer !== "OUTRO"
    ? d.rateIndexer
    : /ipca/i.test(`${d.produto ?? ""} ${d.idProduto ?? ""}`) ? "IPCA" : "";
  return index ? ` + ${INDEX_LABELS[index] ?? index}` : "";
}

/** Nome do índice para o cliente, quando é diferente do código da FlowCredi. */
const INDEX_LABELS: Record<string, string> = { POUPANCA: "poupança", IGPM: "IGP-M" };
