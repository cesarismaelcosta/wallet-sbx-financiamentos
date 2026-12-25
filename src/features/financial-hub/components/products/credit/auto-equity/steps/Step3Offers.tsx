/**
 * @fileoverview Ofertas — Car Equity · FlowCredi
 * @path src/features/financial-hub/components/products/credit/auto-equity/steps/Step3Offers.tsx
 *
 * Step da jornada. A tela é compartilhada entre os produtos FlowCredi
 * (shared/flowcredi/FlowOffersStep.tsx); o produto é resolvido por data.flowProduct.
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 */

import { FlowOffersStep } from "@/features/financial-hub/components/shared/flowcredi/FlowOffersStep";

/**
 * Etapa de ofertas do Car Equity. Só entra na jornada com rules.show_offers_step = true (auto-equity.manifest.ts);
 * desligada, que é o padrão, a jornada pula esta tela.
 */
export function Step3Offers() {
  return <FlowOffersStep />;
}
