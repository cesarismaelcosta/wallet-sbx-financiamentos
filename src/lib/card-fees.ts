/**
 * @fileoverview Tarifa do cartão por prazo: conferência do cadastro da rota
 * @path src/lib/card-fees.ts
 *
 * Os prazos do cartão e a tarifa de cada um são cadastrados em `orchestrator_configs.rules.payment_fees`. Nada aqui
 * calcula tarifa nem parcela: só diz se o cadastro está completo. A parcela sai em `credit-card-service.ts`.
 * Usado por: `src/routes/backoffice.routes.lazy.tsx` (salvar a rota).
 *
 * Histórico:
 * - 27/12/2026: criação.
 */
import type { ProductRules } from "@/features/financial-hub/components/shared/types";

/** A rota é a do parcelamento no cartão (pela URL da página, com ou sem o domínio). */
export const isCardRoute = (pageUrl: string | null | undefined): boolean => (pageUrl ?? "").includes("/parcelamento/cartao");

/**
 * Erro do cadastro de tarifas do cartão, pronto para mostrar; `null` quando está completo.
 * Precisa de pelo menos um prazo; todo prazo é um número inteiro de meses e tem tarifa de 0 para cima.
 */
export function cardFeesError(rules: Pick<ProductRules, "payment_fees"> | null | undefined): string | null {
  const entries = Object.entries(rules?.payment_fees ?? {});
  if (entries.length === 0) return "Cadastre os prazos e as tarifas (%) do cartão.";
  const badTerms = entries.filter(([term]) => !/^[1-9]\d*$/.test(term)).map(([term]) => term);
  if (badTerms.length > 0) return `O prazo do cartão tem de ser um número inteiro de meses. Corrija: ${badTerms.join(", ")}.`;
  const missing = entries.filter(([, fee]) => typeof fee !== "number" || !Number.isFinite(fee) || fee < 0).map(([term]) => `${term}x`);
  return missing.length > 0 ? `Preencha a tarifa (%) de todos os prazos do cartão. Falta em: ${missing.join(", ")}.` : null;
}
