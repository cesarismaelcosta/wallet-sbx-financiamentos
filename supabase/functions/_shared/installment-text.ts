/**
 * @fileoverview Parcela única do Car Equity na tabela Price: "12x de até R$ 7.542,71"
 * @path supabase/functions/_shared/installment-text.ts
 *
 * No Price, juros e amortização são iguais todos os meses, mas a FlowCredi devolve a parcela com seguros e tarifa, e o
 * seguro diminui com o saldo devedor: a 1ª parcela é a maior. Em vez da 1ª e da última, o Car Equity mostra só a maior.
 * A mesma regra vale no site (`condition-options.ts` e `FlowOffersStep.tsx`) e no e-mail (`flowcredi-notifications.ts`).
 * Não calcula nada: só compara as parcelas que a FlowCredi devolveu. Conferido em `src/test/car-equity-parcela.test.tsx`.
 *
 * Histórico:
 * - 28/12/2026: criação (v172).
 */

/** Explica por que a parcela diz "até". Só aparece quando o texto da parcela é "de até". */
export const INSURANCE_NOTE =
  "A parcela já inclui seguros e tarifa. Juros e amortização são iguais todos os meses; o valor do seguro diminui ao longo do contrato.";

/**
 * Texto entre o prazo e o valor da parcela: "de até" quando a 1ª é maior que a última, "de" quando são iguais.
 * `null` = mostrar a 1ª e a última: tabela que não é Price, última parcela desconhecida ou maior que a 1ª.
 */
export function installmentPrefix(tabela: string | null | undefined, first: number, last: number | null | undefined): "de até" | "de" | null {
  if (tabela !== "PRICE" || last == null || last > first) return null;
  return last < first ? "de até" : "de";
}
