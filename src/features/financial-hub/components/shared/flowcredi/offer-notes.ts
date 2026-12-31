/**
 * @fileoverview Textos do "*" das condições da FlowCredi (imóveis, Home Equity e Car Equity)
 * @path src/features/financial-hub/components/shared/flowcredi/offer-notes.ts
 *
 * Os textos de Home e Car Equity são os mesmos no rodapé do passo de ofertas e no fim do "Ver detalhes" (`DetailSheet.tsx`),
 * que também abre em Minhas simulações. O texto acompanha o que a caixa mostra: fala do CET só quando a condição tem CET;
 * simulação antiga, sem ele, fala da taxa. Conferido em `src/test/car-equity-parcela.test.tsx`.
 *
 * Histórico:
 * - 30/12/2026: textos com o CET, também em imóveis; saiu a frase dos seguros que explicava o "de até" (v204).
 * - 28/12/2026: criação; os textos estavam no `FlowOffersStep.tsx` (v172).
 */

/** "*" do Home Equity. `hasCet`: a condição mostrada tem CET. */
export function homeEquityNote(hasCet: boolean): string {
  return `* Valores de referência, sujeitos à análise de crédito e do imóvel. As parcelas já incluem seguros (MIP e DFI) e tarifa. No SAC, as parcelas diminuem mês a mês. No pós-fixado, as parcelas são corrigidas pelo IPCA, que não está incluído na simulação. ${hasCet ? "O CET reúne juros, seguros e tarifa e não inclui a correção por índice (IPCA), quando houver. " : ""}Registro e avaliação do imóvel não estão incluídos.`;
}

/** "*" do Car Equity. `hasCet`: a condição mostrada tem CET. */
export function autoEquityNote(hasCet: boolean): string {
  return `* Valores de referência, sujeitos à análise de crédito e do veículo. As parcelas já incluem seguros e tarifa. ${hasCet ? "O CET reúne juros, seguros e tarifa. O CET" : "A taxa"}, o valor e o prazo finais dependem da análise e da política de cada banco.`;
}

/** "*" do Financiamento Imobiliário. `hasCet`: a condição mostrada tem CET. */
export function mortgageNote(hasCet: boolean): string {
  return `* Valores de referência, sujeitos à análise de crédito e do imóvel pelo banco. As parcelas já incluem seguros (MIP e DFI) e tarifa; no SAC, as parcelas diminuem mês a mês. Mostramos a taxa Balcão de cada banco, a taxa base para quem não é cliente; condições especiais dependem do seu relacionamento com o banco. ${hasCet ? "O CET reúne juros, seguros e tarifa e não inclui a correção por índice (TR, IPCA), quando houver. " : ""}ITBI, registro e avaliação do imóvel não estão incluídos.`;
}
