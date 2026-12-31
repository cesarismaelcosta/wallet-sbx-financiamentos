/**
 * @fileoverview VeiculosSimulationCard — card da simulação de financiamento de carro ou caminhão (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6), no bloco centralizado `OfertaEncontrada` (como o
 * passo de ofertas / e-mail de pré-aprovado): Nx R$ Y /mês + Valor financiado + CET ao mês.
 * Veículos NÃO mostra o banco (decisão do produto); o logo só aparece no financiamento imobiliário.
 *
 * Histórico:
 * - 29/12/2026: a taxa da Fandi aparece como CET, que é o que ela é; antes, "Taxa de juros" (v200).
 * - 28/12/2026: repassa o selo de parceria (`partnership`) ao card base.
 * - 27/12/2026: WhatsApp também na encerrada ainda na validade (`showClosedValues`).
 * - 27/12/2026: lote encerrado mostra os valores enquanto a simulação está na validade, sem botão (antes, nunca mostrava).
 * - 27/12/2026: status que faltavam (pendente, contrato, paga, cancelada, falha, sem ofertas) com o nome do cadastro.
 * - 26/12/2026: bloco "Oferta encontrada" centralizado (vertical e horizontal); sem logo do banco; sem /UN duplicado.
 * - 26/12/2026: formato "Oferta encontrada" (Nx/mês + Valor financiado + Taxa de juros); WhatsApp nas válidas/expiradas; encerrada nunca mostra botão (gating !closed).
 * - 26/12/2026: Encerrada só mostra (sem botão); Expirada pede Simular novamente.
 * - 26/12/2026: card base no padrão das ofertas; sem a prop photo (o lote já vem no mesmo formato do card de ofertas).
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import { OfertaEncontrada } from "@/features/financial-hub/components/shared/simulations/OfertaEncontrada";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import {
  isExpired,
  financingStatusLabel,
} from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de financiamento de veículo. */
export function VeiculosSimulationCard({
  simulation,
  onSimulateAgain,
  simulating,
  error,
  onOpenDetail,
  now = new Date(),
  partnership,
}: ProductSimulationCardProps) {
  const offer = simulation.offer;
  const closed = offer?.offer_available === false;
  // Passou a validade da rota. Com o lote encerrado, só decide se os valores ainda aparecem
  const outdated = isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now);
  const expired = !closed && outdated;
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem valores, só o botão
  const inst = simulation.installments;
  const instVal = simulation.installment_value;
  const hasOfferFound = !!inst && instVal != null;
  const financed =
    simulation.financed_amount ??
    (offer?.offer_value != null && simulation.down_payment_amount != null
      ? offer.offer_value - simulation.down_payment_amount
      : null);

  return (
    <SimulationCard
      title={offer?.offer_description || simulation.product_name || "financiamento de veículo"}
      partnership={partnership}
      createdAt={simulation.created_at}
      statusName={financingStatusLabel(simulation.status_id, simulation.status_name)}
      closed={closed}
      expired={expired}
      offer={offer}
      rows={[]}
      extra={
        hasOfferFound && inst && instVal != null ? (
          <OfertaEncontrada
            installments={inst}
            installmentValue={instVal}
            financed={financed}
            rate={simulation.cet_rate}
            rateLabel="CET"
          />
        ) : null
      }
      noValues={noOffer}
      showClosedValues={!outdated}
      whatsappContact={simulation.whatsapp}
      onOpenDetail={onOpenDetail}
      onSimulateAgain={!closed ? onSimulateAgain : undefined}
      simulating={simulating}
      error={error}
    />
  );
}
