/**
 * @fileoverview HomeEquitySimulationCard — card da simulação de crédito com garantia de imóvel (tela Simulações)
 * @path src/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6). Sem lote/foto: o meio do card leva o que o cliente
 * informou (valor do imóvel, prazo) e a direita o resultado (valor do crédito, parcela, taxa).
 * "Ver detalhes" mostra as condições e parcelas gravadas (`SavedDetailSheet`), quando existem. Depois do envio da
 * proposta, aparece a resposta de cada banco (`BankResponses`).
 *
 * Histórico:
 * - 27/12/2026: "Ver detalhes" com o que foi gravado, resposta de cada banco, taxa com o índice do pós-fixado e que
 *   não some depois do envio; status que faltavam.
 * - 26/12/2026: meio preenchido com o que o cliente informou (valor do imóvel, prazo); resultado na direita.
 * - 26/12/2026: criação.
 */

import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import { BankResponses } from "@/features/financial-hub/components/shared/simulations/BankResponses";
import {
  SavedDetailLink,
  SavedDetailSheet,
} from "@/features/financial-hub/components/shared/simulations/SavedDetailSheet";
import { useSavedDetail } from "@/features/financial-hub/components/shared/simulations/saved-detail";
import { rateIndexSuffix } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL, formatPercent } from "@/features/financial-hub/components/shared/formatters";
import {
  isExpired,
  financingStatusLabel,
} from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de crédito com garantia de imóvel. */
export function HomeEquitySimulationCard({
  simulation,
  onSimulateAgain,
  simulating,
  error,
  now = new Date(),
}: ProductSimulationCardProps) {
  const expired = isExpired(simulation.created_at, simulation.rules?.simulation_validity_days, now);
  const detail = useSavedDetail(simulation.id);
  // Pós-fixado: a taxa leva o índice que a FlowCredi informou (sem ele, pelo nome do produto)
  const rateIndex = rateIndexSuffix({
    interestRegime: simulation.regime,
    rateIndexer: simulation.indexador,
    produto: simulation.produto,
    idProduto: simulation.id_produto,
  });
  const hasResponses = (simulation.bank_responses?.length ?? 0) > 0;
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem valores, só o botão
  // O que o cliente informou: preenche o meio do card (sem lote/foto, ficava vazio).
  const middleInfo = (
    <dl className="mt-3 max-w-[260px] space-y-1 text-[11px] text-neutral-500 dark:text-neutral-400">
      {simulation.requested_value != null && (
        <div className="flex items-baseline justify-between gap-3">
          <dt>Valor do imóvel</dt>
          <dd className="font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
            {BRL(simulation.requested_value)}
          </dd>
        </div>
      )}
      {simulation.installments != null && (
        <div className="flex items-baseline justify-between gap-3">
          <dt>Prazo desejado</dt>
          <dd className="font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
            {simulation.installments} meses
          </dd>
        </div>
      )}
    </dl>
  );
  return (
    <>
      <SavedDetailSheet simulation={simulation} product="home_equity" bank={null} detail={detail} />
      <SimulationCard
        title={simulation.product_name || "crédito com garantia de imóvel"}
        createdAt={simulation.created_at}
        statusName={financingStatusLabel(simulation.status_id, simulation.status_name)}
        expired={expired}
        middleInfo={middleInfo}
        rows={[
          {
            label: "Valor do crédito",
            value: simulation.financed_amount != null ? BRL(simulation.financed_amount) : null,
          },
          {
            label: "Parcela",
            value: simulation.installment_value != null ? BRL(simulation.installment_value) : null,
          },
          {
            label: "Taxa de juros",
            value: simulation.cet_rate != null ? `${formatPercent(simulation.cet_rate)} a.m.${rateIndex}` : null,
          },
        ]}
        extra={
          simulation.has_detail || hasResponses ? (
            <div>
              {simulation.has_detail && <SavedDetailLink detail={detail} />}
              <BankResponses responses={simulation.bank_responses} />
            </div>
          ) : null
        }
        noValues={noOffer}
        bankLogoUrl={simulation.financial_institution?.logo_url}
        bankName={simulation.financial_institution?.name}
        whatsappContact={simulation.whatsapp}
        onSimulateAgain={expired || noOffer ? onSimulateAgain : undefined}
        simulating={simulating}
        error={error}
      />
    </>
  );
}
