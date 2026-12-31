/**
 * @fileoverview Textos do "*" das condições de Home Equity e Car Equity (FlowCredi)
 * @path src/features/financial-hub/components/shared/flowcredi/offer-notes.ts
 *
 * O mesmo texto no rodapé do passo de ofertas e no fim do "Ver detalhes" (`DetailSheet.tsx`), que também abre em Minhas
 * simulações. A frase dos seguros do Car Equity vem de `_shared/installment-text.ts`, a mesma do e-mail. Conferido em `src/test/car-equity-parcela.test.tsx`.
 *
 * Histórico:
 * - 28/12/2026: criação; os textos estavam no `FlowOffersStep.tsx` (v172).
 */

import { INSURANCE_NOTE } from "../../../../../../supabase/functions/_shared/installment-text";

/** "*" do Home Equity. */
export const HOME_EQUITY_NOTE =
  "* Valores de referência, sujeitos à análise de crédito e do imóvel. As parcelas já incluem seguros (MIP e DFI) e tarifa. No Price, juros e amortização ficam iguais e só o seguro varia; no SAC, as parcelas diminuem mês a mês. No pós-fixado, as parcelas são corrigidas pelo IPCA, que não está incluído na simulação. Registro e avaliação do imóvel não estão incluídos.";

/** "*" do Car Equity. `prefix`: texto da parcela da opção escolhida; a frase dos seguros só entra com "de até". */
export function autoEquityNote(prefix: string | null | undefined): string {
  return `* Valores de referência, sujeitos à análise de crédito e do veículo. ${prefix === "de até" ? `${INSURANCE_NOTE} ` : ""}A taxa, o valor e o prazo finais dependem da análise e da política de cada banco.`;
}
