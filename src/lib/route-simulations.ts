/**
 * @fileoverview Mudança da rota nas simulações já feitas: o que mudou e os textos do painel
 * @path src/lib/route-simulations.ts
 *
 * O WhatsApp e a validade ficam gravados em cada simulação, com o valor do dia em que ela foi feita. Ao salvar uma rota em
 * que um dos dois mudou, o backoffice pergunta se as simulações não expiradas também mudam. Aqui fica o que decide se a
 * pergunta aparece e o que ela diz; quais simulações mudam e as quantidades vêm do banco (`route_simulations_to_update`).
 * Usado por: `src/routes/backoffice.routes.lazy.tsx` e `src/features/routes/UpdateSimulationsPanel.tsx`.
 *
 * Histórico:
 * - 28/12/2026: criação.
 */
import type { IntegrationDetails, ProductRules } from "@/features/financial-hub/components/shared/types";

/** O que a RPC `get_backoffice_route_simulations_impact` devolve: quantas mudam, quantas expiram e o que está gravado nelas. */
export interface RouteImpact {
  whatsapp: number;
  validity: number;
  /** As que mudam em pelo menos um dos dois. */
  total: number;
  expires_now: number;
  /** Contatos gravados nelas, sem repetir; `""` = sem contato. */
  whatsapp_from: string[];
  /** Validades gravadas nelas, sem repetir; `0` = não expira. */
  validity_from: number[];
}

/** O que o admin marcou para mudar também nas simulações já feitas. */
export interface SimulationsToUpdate { whatsapp: boolean; validity: boolean }

/** Parte da rota que fica gravada na simulação. */
type StoredRules = { integration_details?: IntegrationDetails | null; rules?: ProductRules | null };

/** Contato de WhatsApp da rota: o link ou, sem ele, o número (a mesma escolha do banco). Vazio = sem contato. */
export const routeWhatsapp = (route: StoredRules): string =>
  String(route.integration_details?.urlWhatsApp || route.integration_details?.whatsapp_number || "");

/** Validade da simulação em dias; `0` = não expira (vazio, zero ou valor inválido, como no banco). */
export const routeValidity = (route: StoredRules): number => {
  const days = String(route.rules?.simulation_validity_days ?? "");
  return /^[0-9]{1,6}$/.test(days) ? Number(days) : 0;
};

/** O que mudou entre a rota gravada e a que vai ser salva. */
export const changedInRoute = (before: StoredRules, after: StoredRules): SimulationsToUpdate => ({
  whatsapp: routeWhatsapp(before) !== routeWhatsapp(after),
  validity: routeValidity(before) !== routeValidity(after),
});

/** Opções do painel: só o que mudou agora e atinge alguma simulação. As duas em `false` = não há o que perguntar. */
export const optionsToAsk = (changed: SimulationsToUpdate, impact: RouteImpact): SimulationsToUpdate => ({
  whatsapp: changed.whatsapp && impact.whatsapp > 0,
  validity: changed.validity && impact.validity > 0,
});

/** Quantas simulações mudam com as opções informadas; com as duas, cada simulação conta uma vez. */
export const simulationsCount = (options: SimulationsToUpdate, impact: RouteImpact): number => {
  if (options.whatsapp && options.validity) return impact.total;
  if (options.whatsapp) return impact.whatsapp;
  return options.validity ? impact.validity : 0;
};

/** "1 simulação" ou "N simulações". */
export const simulationsLabel = (count: number): string => (count === 1 ? "1 simulação" : `${count} simulações`);

/** Validade para mostrar: "30 dias" ou "não expira". */
export const validityLabel = (days: number): string => {
  if (days === 0) return "não expira";
  return days === 1 ? "1 dia" : `${days} dias`;
};

/** O que está gravado nas simulações: o valor, quando é um só; senão, "valores diferentes". */
export const storedLabel = <T>(values: T[], label: (value: T) => string): string =>
  values.length === 1 ? label(values[0]) : "valores diferentes";

/** O que acontece com as simulações ao mudar a validade, quando nenhuma expira na hora. */
export const validityNote = (from: number[], to: number): string => {
  const longer = to === 0 || from.every((days) => days !== 0 && days < to);
  return longer
    ? "Continuam valendo por mais tempo, com as mesmas condições de quando foram feitas."
    : `Nenhuma expira agora: passam a valer ${validityLabel(to)}, contados de quando foram feitas.`;
};

/** Aviso depois de salvar, com a quantidade que o banco mudou de fato. */
export const savedMessage = (options: SimulationsToUpdate, updated: number): string => {
  if (!options.whatsapp && !options.validity) return "Rota salva. A mudança vale para as simulações novas.";
  if (updated === 0) return "Rota salva. Nenhuma simulação precisou mudar.";
  return `Rota salva e ${simulationsLabel(updated)} ${updated === 1 ? "atualizada" : "atualizadas"}.`;
};
