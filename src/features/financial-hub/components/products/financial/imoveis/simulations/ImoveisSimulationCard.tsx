/**
 * @fileoverview ImoveisSimulationCard — card da simulação de financiamento imobiliário (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6), no bloco centralizado `OfertaEncontrada` (como o
 * passo de ofertas / e-mail de pré-aprovado): parcela em destaque + Valor financiado + Taxa de juros.
 * SAC: quando a última parcela difere da primeira, o destaque é a 1ª e mostra a última logo abaixo.
 * Só o financiamento imobiliário mostra o logo do banco (veículos não mostra).
 *
 * Histórico:
 * - 26/12/2026: bloco "Oferta encontrada" centralizado (vertical e horizontal); logo do banco só aqui; última parcela no SAC.
 * - 26/12/2026: formato "Oferta encontrada" (Nx + Valor financiado + Taxa de juros; última parcela no SAC); WhatsApp nas válidas/expiradas; encerrada nunca mostra botão (gating !closed).
 * - 26/12/2026: Encerrada só mostra (sem botão); Expirada pede Simular novamente.
 * - 26/12/2026: card base no padrão das ofertas; sem a prop photo (o lote já vem no mesmo formato do card de ofertas).
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import { OfertaEncontrada } from "@/features/financial-hub/components/shared/simulations/OfertaEncontrada";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import {
  isExpired,
  needsNewSimulation,
} from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de financiamento imobiliário. */
export function ImoveisSimulationCard({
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
  const lastVal = simulation.last_installment_value;
  const hasOfferFound = !!inst && instVal != null;
  const financed =
    simulation.financed_amount ??
    (offer?.offer_value != null && simulation.down_payment_amount != null
      ? offer.offer_value - simulation.down_payment_amount
      : null);
  // SAC: a parcela cai ao longo do contrato; o destaque é a 1ª e mostra a última quando difere.
  const isSac = lastVal != null && instVal != null && Math.round(lastVal) !== Math.round(instVal);

  return (
    <SimulationCard
      title={offer?.offer_description || simulation.product_name || "financiamento imobiliário"}
      createdAt={simulation.created_at}
      statusName={simulation.status_name}
      closed={closed}
      expired={expired}
      offer={offer}
      rows={
        hasOfferFound
          ? []
          : [
              {
                label: "Valor simulado",
                value: offer?.offer_value != null ? BRL(offer.offer_value) : null,
              },
            ]
      }
      extra={
        hasOfferFound && inst && instVal != null ? (
          <OfertaEncontrada
            installments={inst}
            installmentValue={instVal}
            installmentSuffix={isSac ? "1ª" : "mês"}
            lastInstallment={isSac ? lastVal : null}
            financed={financed}
            rate={simulation.cet_rate}
            bankLogoUrl={simulation.financial_institution?.logo_url}
            bankName={simulation.financial_institution?.name}
          />
        ) : null
      }
      noValues={noOffer}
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
