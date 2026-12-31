/**
 * @fileoverview Ofertas — Car Equity · FlowCredi
 * @path src/features/financial-hub/components/products/credit/auto-equity/steps/Step4Offers.tsx
 *
 * Step da jornada. A tela é compartilhada entre os produtos FlowCredi
 * (shared/flowcredi/FlowOffersStep.tsx); o produto é resolvido por data.flowProduct.
 *
 * Histórico:
 * - 28/12/2026: passo 4, depois da renda e do crédito; era o 3 (`Step3Offers.tsx`) (v172).
 * - 28/12/2026: etapa ligada por padrão (v167).
 * - 25/12/2026: comentários nas funções que não tinham (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 */

import { FlowOffersStep } from "@/features/financial-hub/components/shared/flowcredi/FlowOffersStep";

/**
 * Etapa de ofertas do Car Equity (auto-equity.manifest.ts). Com rules.show_offers_step = false, a jornada pula esta tela.
 */
export function Step4Offers() {
  return <FlowOffersStep />;
}
