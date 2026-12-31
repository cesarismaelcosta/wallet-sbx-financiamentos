/**
 * @fileoverview Regra das parcelas iguais nas ofertas da FlowCredi
 * @path supabase/functions/_shared/installment-text.ts
 *
 * Parcelas iguais aparecem como "12x R$ 1.000,00 /mês*", sem "Ver detalhes"; diferentes, com a 1ª e a última. No Price, juros
 * e amortização são iguais todos os meses, mas a FlowCredi devolve a parcela com seguros e tarifa, e o seguro diminui com o
 * saldo devedor: quase sempre a 1ª é maior que a última.
 * A mesma regra vale no site (`condition-options.ts` e `FlowOffersStep.tsx`) e no e-mail (`flowcredi-notifications.ts`).
 * Não calcula nada: só compara as parcelas que a FlowCredi devolveu. Conferido em `src/test/car-equity-parcela.test.tsx`.
 *
 * Histórico:
 * - 30/12/2026: a regra passou a ser "todas iguais", para todos os produtos; "de até" e a frase dos seguros saíram (v204).
 * - 28/12/2026: criação (v172).
 */

/** Valor em centavos, para comparar sem erro de arredondamento. */
const cents = (value: number): number => Math.round(value * 100);

/**
 * `true` só quando a 1ª e a última parcela são iguais nos centavos e, com a tabela mês a mês, todos os meses também.
 * Última parcela desconhecida: `false`.
 * @param schedule parcelas mês a mês, quando a simulação as trouxe
 */
export function isFixedInstallment(first: number, last: number | null | undefined, schedule: number[] = []): boolean {
  if (last == null || cents(first) !== cents(last)) return false;
  return schedule.every((value) => cents(value) === cents(first));
}
