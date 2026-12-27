/**
 * @fileoverview ImoveisSimulationCard — card da simulação de financiamento imobiliário (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra o bloco centralizado `OfertaEncontrada` (como o passo de ofertas / e-mail de pré-aprovado): parcela em
 * destaque + Valor financiado + Taxa de juros, com o logo do banco. Abaixo, o `BankCarousel` com os bancos da
 * consulta (`simulation.banks`, da `simulation_consults`): clicar troca os valores para os do banco escolhido.
 * SAC: quando a última parcela difere da primeira, o destaque é a 1ª e mostra a última logo abaixo.
 * "Ver detalhes" mostra as condições e parcelas gravadas do banco escolhido (`SavedDetailSheet`). Depois do envio da
 * proposta, aparece a resposta de cada banco (`BankResponses`).
 *
 * Histórico:
 * - 27/12/2026: depois da aprovação, abre no banco que aprovou (antes, no de menor parcela).
 * - 27/12/2026: CET do banco escolhido no lugar da taxa de juros (sem o CET, continua a taxa).
 * - 27/12/2026: "Ver detalhes" lê o que foi gravado (antes refazia a simulação); índice da taxa (IPCA, TR…) só quando
 *   a FlowCredi informa (antes "+ IPCA" fixo); resposta de cada banco.
 * - 26/12/2026: carrossel de bancos (troca os valores do card pelo banco selecionado); valor simulado foi pro meio.
 * - 26/12/2026: bloco "Oferta encontrada" centralizado; logo do banco só aqui; última parcela no SAC.
 * - 26/12/2026: criação.
 */

import { useState } from "react";
import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import { OfertaEncontrada } from "@/features/financial-hub/components/shared/simulations/OfertaEncontrada";
import { BankCarousel } from "@/features/financial-hub/components/shared/simulations/BankCarousel";
import { BankResponses } from "@/features/financial-hub/components/shared/simulations/BankResponses";
import {
  SavedDetailLink,
  SavedDetailSheet,
} from "@/features/financial-hub/components/shared/simulations/SavedDetailSheet";
import { useSavedDetail } from "@/features/financial-hub/components/shared/simulations/saved-detail";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import {
  approvedBankIndex,
  isExpired,
  financingStatusLabel,
} from "@/features/financial-hub/simulations/simulation-rules";
import {
  costOf,
  rateIndexSuffix,
} from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";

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

  // Bancos da consulta (carrossel). O selecionado manda nos valores do card.
  const banks = simulation.banks ?? [];
  const [sel, setSel] = useState(() => {
    const approved = approvedBankIndex(simulation);
    if (approved >= 0) return approved;
    const i = banks.findIndex((b) => b.is_selected);
    return i >= 0 ? i : 0;
  });
  const bank = banks.length > 0 ? banks[sel] : null;

  const inst = bank?.installments ?? simulation.installments;
  const instVal = bank?.installment_value ?? simulation.installment_value;
  const lastVal = bank?.last_installment_value ?? simulation.last_installment_value;
  const rate = bank?.taxa_mensal ?? simulation.cet_rate;
  const financed =
    bank?.financed_amount ??
    simulation.financed_amount ??
    (offer?.offer_value != null && simulation.down_payment_amount != null
      ? offer.offer_value - simulation.down_payment_amount
      : null);

  const hasOfferFound = !!inst && instVal != null;
  // SAC: a parcela cai ao longo do contrato; o destaque é a 1ª e mostra a última quando difere.
  const isSac = lastVal != null && instVal != null && Math.round(lastVal) !== Math.round(instVal);
  // Taxa como no step: tabela no rótulo ("Taxa de juros (SAC)") e o valor "9,99% a.a." com o índice menor/fino.
  // O índice é o que a FlowCredi informou; sem a informação (simulação antiga), a taxa aparece sem índice.
  const cost = bank?.taxa_anual != null ? costOf(bank.cet, bank.taxa_anual) : null;
  const rateLabel = bank?.tabela ? `${cost?.label ?? "Taxa de juros"} (${bank.tabela})` : cost?.label;
  const rateIndex = bank
    ? rateIndexSuffix({
        interestRegime: bank.regime,
        rateIndexer: bank.indexador,
        produto: bank.produto,
        idProduto: bank.id_produto,
      })
    : "";
  const rateText =
    cost ? (
      <>
        {cost.value}
        {rateIndex && (
          <span className="text-[10px] font-normal text-neutral-500 dark:text-neutral-400">
            {rateIndex}
          </span>
        )}
      </>
    ) : null;

  const detail = useSavedDetail(simulation.id);

  return (
    <>
      <SavedDetailSheet
        simulation={simulation}
        product="mortgage"
        bank={bank?.bank ?? null}
        detail={detail}
      />
      <SimulationCard
        title={offer?.offer_description || simulation.product_name || "financiamento imobiliário"}
        createdAt={simulation.created_at}
        statusName={financingStatusLabel(simulation.status_id, simulation.status_name)}
        closed={closed}
        expired={expired}
        offer={offer}
        rows={[]}
        extra={
          hasOfferFound && inst && instVal != null ? (
            <div className="flex flex-col gap-3">
              {/* Bancos no topo: o selecionado maior e colorido; os demais menores e mais claros. */}
              <BankCarousel banks={banks} selected={sel} onSelect={setSel} />
              <OfertaEncontrada
                installments={inst}
                installmentValue={instVal}
                installmentSuffix={isSac ? "1ª" : "mês"}
                lastInstallment={isSac ? lastVal : null}
                financed={financed}
                rate={rate}
                rateLabel={rateLabel}
                rateText={rateText}
              />
              {simulation.has_detail && <SavedDetailLink detail={detail} />}
              <BankResponses responses={simulation.bank_responses} />
            </div>
          ) : null
        }
        noValues={noOffer}
        whatsappContact={simulation.whatsapp}
        onOpenDetail={onOpenDetail}
        onSimulateAgain={!closed ? onSimulateAgain : undefined}
        simulating={simulating}
        error={error}
      />
    </>
  );
}
