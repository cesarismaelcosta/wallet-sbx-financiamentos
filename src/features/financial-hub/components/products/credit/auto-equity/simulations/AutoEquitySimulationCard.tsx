/**
 * @fileoverview AutoEquitySimulationCard — card da simulação de crédito com garantia de veículo (tela Simulações)
 * @path src/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCard.tsx
 *
 * Usa o card de empréstimo `shared/simulations/CreditSimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6). Aqui ficam o desenho da faixa e as linhas da garantia:
 * ano e UF, placa (já mascarada pelo banco) e se o veículo é do cliente ou de terceiro.
 * Antes da resposta dos bancos, o card mostra as opções simuladas em carrossel, com "Ver detalhes" (`SavedDetailSheet`);
 * depois, os logos dos bancos que aprovaram ou dos que negaram (`AnsweredBanks`).
 *
 * Histórico:
 * - 28/12/2026: repassa o nome do cliente (`customerName`), para a mensagem do WhatsApp (v165).
 * - 28/12/2026: repassa o selo de parceria (`partnership`) ao card de empréstimo.
 * - 27/12/2026: comentário do card com as opções em carrossel e os logos dos bancos. O código deste arquivo não mudou.
 * - 27/12/2026: card vertical com a faixa azul e o valor solicitado (`CreditSimulationCard`); dados do veículo; "Simular
 *   novamente" sempre.
 * - 27/12/2026: "Ver detalhes" com o que foi gravado, resposta de cada banco, taxa com o índice do pós-fixado e que
 *   não some depois do envio; status que faltavam.
 * - 26/12/2026: meio preenchido com o que o cliente informou (valor do veículo, prazo); resultado na direita.
 * - 26/12/2026: criação.
 */

import { CarFront } from "lucide-react";
import { CreditSimulationCard } from "@/features/financial-hub/components/shared/simulations/CreditSimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";

/** Card de uma simulação de crédito com garantia de veículo. */
export function AutoEquitySimulationCard({ simulation, onSimulateAgain, simulating, error, partnership, customerName }: ProductSimulationCardProps) {
  const credit = simulation.credit;
  return (
    <CreditSimulationCard
      simulation={simulation}
      partnership={partnership}
      customerName={customerName}
      product="auto_equity"
      title={simulation.product_name || "crédito com garantia de veículo"}
      icon={CarFront}
      iconClassName="-right-[66px] -top-3"
      assetRows={[
        { label: "Veículo", value: [credit?.vehicle_year, credit?.vehicle_state].filter(Boolean).join(" · ") },
        { label: "Placa", value: credit?.vehicle_plate },
        { label: "Proprietário", value: credit?.vehicle_own == null ? null : credit.vehicle_own ? "Próprio" : "Terceiro" },
      ]}
      assetValueLabel="Valor do veículo"
      onSimulateAgain={onSimulateAgain}
      simulating={simulating}
      error={error}
    />
  );
}
