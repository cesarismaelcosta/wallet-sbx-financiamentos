/**
 * @fileoverview HomeEquitySimulationCard — card da simulação de crédito com garantia de imóvel (tela Simulações)
 * @path src/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCard.tsx
 *
 * Usa o card de empréstimo `shared/simulations/CreditSimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6). Aqui ficam o desenho da faixa e as linhas da garantia:
 * tipo, cidade e UF do imóvel.
 * Antes da resposta dos bancos, o card mostra as opções simuladas em carrossel, com "Ver detalhes" (`SavedDetailSheet`);
 * depois, os logos dos bancos que aprovaram ou dos que negaram (`AnsweredBanks`).
 *
 * Histórico:
 * - 28/12/2026: repassa o nome do cliente (`customerName`), para a mensagem do WhatsApp (v165).
 * - 28/12/2026: repassa o selo de parceria (`partnership`) ao card de empréstimo.
 * - 27/12/2026: comentário do card com as opções em carrossel e os logos dos bancos. O código deste arquivo não mudou.
 * - 27/12/2026: card vertical com a faixa azul e o valor solicitado (`CreditSimulationCard`); dados do imóvel; "Simular
 *   novamente" sempre.
 * - 27/12/2026: "Ver detalhes" com o que foi gravado, resposta de cada banco, taxa com o índice do pós-fixado e que
 *   não some depois do envio; status que faltavam.
 * - 26/12/2026: meio preenchido com o que o cliente informou (valor do imóvel, prazo); resultado na direita.
 * - 26/12/2026: criação.
 */

import { House } from "lucide-react";
import { CreditSimulationCard } from "@/features/financial-hub/components/shared/simulations/CreditSimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";

/** Card de uma simulação de crédito com garantia de imóvel. */
export function HomeEquitySimulationCard({ simulation, onSimulateAgain, simulating, error, partnership, customerName }: ProductSimulationCardProps) {
  const credit = simulation.credit;
  const place = [credit?.property_city, credit?.property_state].filter(Boolean).join("/");
  return (
    <CreditSimulationCard
      simulation={simulation}
      partnership={partnership}
      customerName={customerName}
      product="home_equity"
      title={simulation.product_name || "crédito com garantia de imóvel"}
      icon={House}
      iconClassName="-right-14 -top-0.5"
      assetRows={[{ label: "Imóvel", value: [credit?.property_type, place].filter(Boolean).join(" · ") }]}
      assetValueLabel="Valor do imóvel"
      onSimulateAgain={onSimulateAgain}
      simulating={simulating}
      error={error}
    />
  );
}
