/**
 * @fileoverview VeiculosSimulationCard — card da simulação de financiamento de carro ou caminhão (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6), no formato "Oferta encontrada" (como o passo de
 * ofertas / e-mail de pré-aprovado): parcela mensal em destaque e, embaixo, Valor financiado e Taxa de juros.
 *
 * Histórico:
 * - 26/12/2026: formato "Oferta encontrada" (Nx/mês + Valor financiado + Taxa de juros); WhatsApp nas válidas/expiradas; encerrada nunca mostra botão (gating !closed).
 * - 26/12/2026: Encerrada só mostra (sem botão); Expirada pede Simular novamente.
 * - 26/12/2026: card base no padrão das ofertas; sem a prop photo (o lote já vem no mesmo formato do card de ofertas).
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL, formatPercent } from "@/features/financial-hub/components/shared/formatters";
import {
  isExpired,
  needsNewSimulation,
} from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de financiamento de veículo. */
export function VeiculosSimulationCard({
  simulation,
  onSimulateAgain,
  simulating,
  error,
  onOpenDetail,
  now = new Date(),
}: ProductSimulationCardProps) {
  const offer = simulation.offer;
  const closed = offer?.offer_available === false;
  const expired =
    !closed && isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now);
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem valores, só o botão
  const inst = simulation.installments;
  const instVal = simulation.installment_value;
  const hasOfferFound = !!inst && instVal != null;
  const financed =
    simulation.financed_amount ??
    (offer?.offer_value != null && simulation.down_payment_amount != null
      ? offer.offer_value - simulation.down_payment_amount
      : null);

  // Linha de destaque: "Nx R$ Y /mês" (como o passo de ofertas). Sem oferta, cai no valor simulado do lote.
  const lead = hasOfferFound ? (
    <span className="flex items-baseline gap-1.5">
      <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400">{inst}x</span>
      <span>{BRL(instVal)}</span>
      <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">/mês*</span>
    </span>
  ) : offer?.offer_value != null ? (
    BRL(offer.offer_value)
  ) : null;

  // Abaixo da parcela: Valor financiado e Taxa de juros, lado a lado (como o box do passo de ofertas).
  const extra = hasOfferFound ? (
    <div className="grid grid-cols-2 gap-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
      <div>
        <div className="text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">
          Valor financiado
        </div>
        <div className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
          {financed != null ? BRL(financed) : "—"}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-normal uppercase text-neutral-500 dark:text-neutral-400">
          Taxa de juros
        </div>
        <div className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
          {simulation.cet_rate != null ? `${formatPercent(simulation.cet_rate)} a.m.` : "—"}
        </div>
      </div>
    </div>
  ) : null;

  return (
    <SimulationCard
      title={offer?.offer_description || simulation.product_name || "financiamento de veículo"}
      createdAt={simulation.created_at}
      statusName={simulation.status_name}
      closed={closed}
      expired={expired}
      offer={offer}
      rows={[{ label: hasOfferFound ? "Oferta encontrada" : "Valor simulado", value: lead }]}
      extra={extra}
      noValues={noOffer}
      bankLogoUrl={simulation.financial_institution?.logo_url}
      bankName={simulation.financial_institution?.name}
      whatsappContact={simulation.whatsapp}
      onOpenDetail={onOpenDetail}
      onSimulateAgain={
        !closed && (needsNewSimulation(simulation, now) || noOffer) ? onSimulateAgain : undefined
      }
      simulating={simulating}
      error={error}
    />
  );
}
