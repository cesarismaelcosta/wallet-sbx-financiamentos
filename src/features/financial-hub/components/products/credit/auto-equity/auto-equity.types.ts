/**
 * @fileoverview Constantes da jornada de Car Equity (FlowCredi)
 * @path src/features/financial-hub/components/products/credit/auto-equity/auto-equity.types.ts
 *
 * Listas da jornada (parcelas, motivos, tipo de renda) usadas no simulador e no processo CGA
 * (POST /processos, Process API).
 *
 * Histórico:
 * - 28/12/2026: etapa de ofertas ligada por padrão (v167).
 */

export const UF_LIST = [
  // ordem alfabética (AGENTS §8)
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA",
  "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

export const TERMS = [12, 24, 30, 36, 42, 48, 54, 60, 66, 70]; // parcelas aceitas pela API (CGA); corte em rules.max_term_months

/** Limites do crédito, só pelo `rules` (sem a chave, vale o padrão): % do veículo, prazo e crédito mínimo. */
export function creditLimits(rules: { max_loan_percentage?: number; max_term_months?: number; min_loan_amount?: number } | null | undefined) {
  const maxTerm = rules?.max_term_months ? Number(rules.max_term_months) : 60; // e-mail FlowCredi 26/11: até 60 meses
  return {
    maxPct: rules?.max_loan_percentage ? Number(rules.max_loan_percentage) : 100,
    minCredit: rules?.min_loan_amount ? Number(rules.min_loan_amount) : 1000,
    terms: TERMS.filter((t) => t <= maxTerm),
  };
}

/** Banco do financiamento quando o veículo não está quitado (texto livre na API; lista para facilitar). */
export const OUTSTANDING_BANKS = ["Banco do Brasil", "Bradesco", "BV", "C6", "Caixa", "Creditas", "Itaú", "Pan", "Safra", "Santander", "Outros"];

/**
 * Elegibilidade do veículo, só pelo `rules` (sem a chave, a regra não se aplica):
 * ano de fabricação a partir de (ano atual − max_vehicle_age_years), UFs aceitas e valor mínimo.
 */
export function vehicleEligibility(rules: { max_vehicle_age_years?: number; allowed_licensing_states?: string[]; min_vehicle_value?: number } | null | undefined) {
  const year = new Date().getFullYear();
  const states = Array.isArray(rules?.allowed_licensing_states) && rules!.allowed_licensing_states!.length
    ? rules!.allowed_licensing_states!.map((s) => String(s).toUpperCase()).sort()
    : null;
  return {
    minYear: rules?.max_vehicle_age_years ? year - Number(rules.max_vehicle_age_years) : null,
    maxYear: year + 1,
    states,
    minValue: rules?.min_vehicle_value ? Number(rules.min_vehicle_value) : null,
  };
}

/**
 * Etapa de ofertas, só pelo `rules`: ligada, a não ser com show_offers_step = false.
 * Desligada: sem simulação; os dados do crédito seguem direto no envio do processo.
 */
export const offersStepOn = (rules: { show_offers_step?: boolean } | null | undefined) => rules?.show_offers_step !== false;

/** "Outros" na lista: o cliente digita o nome do banco. */
export const OTHER_BANK = "Outros";
// Valores da lista FinalidadeCGA da Process API; exibidos em ordem alfabética, "Outros" no fim
export const PURPOSES = [
  "Aquisição de Bens",
  "Pagamento de dívidas",
  "Refinanciamento de dívidas",
  "Reforma de casa",
  "Outros",
];
/** Tipo de renda: lista TipoRenda da Process API da FlowCredi (igual ao servidor). */
export const PROFESSIONAL_STATUS = ["Aposentado", "Assalariado", "Autônomo", "Empresário", "Outros"];

export const inputClass =
  "h-10 rounded-none bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-brand-accent font-semibold disabled:bg-neutral-100 dark:disabled:bg-neutral-900 disabled:text-neutral-500";
export const labelClass = "text-[11px] font-medium text-neutral-900 dark:text-neutral-100 uppercase tracking-wider font-sans";
export const selectItemClass =
  "rounded-none data-[highlighted]:bg-neutral-100 dark:data-[highlighted]:bg-neutral-800 data-[highlighted]:text-neutral-900 dark:data-[highlighted]:text-neutral-100 cursor-pointer";
export const digitsToMoney = (v: string) => Number(v.replace(/\D/g, "") || "0") / 100;
export const PLATE_RE = /^[A-Z]{3}-?\d[A-Z0-9]\d{2}$/;

/** Crédito máximo: % do veículo (rules.max_loan_percentage, padrão 100) menos o saldo devedor. */
export const maxCreditOf = (vehicleValue: number, balance: number, maxPct = 100) =>
  Math.max(0, Math.floor(((vehicleValue * maxPct) / 100 - balance) / 100) * 100);
