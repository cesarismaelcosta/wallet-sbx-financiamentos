/**
 * @fileoverview ImoveisSimulationCard — card da simulação de financiamento imobiliário (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra o bloco centralizado `OfertaEncontrada` (como o passo de ofertas / e-mail de pré-aprovado): parcela em
 * destaque + Valor financiado + Taxa de juros, com o logo do banco. Abaixo, o `BankCarousel` com os bancos da
 * consulta (`simulation.banks`, da `simulation_consults`): clicar troca os valores para os do banco escolhido.
 * SAC: quando a última parcela difere da primeira, o destaque é a 1ª e mostra a última logo abaixo.
 *
 * Histórico:
 * - 26/12/2026: carrossel de bancos (troca os valores do card pelo banco selecionado); valor simulado foi pro meio.
 * - 26/12/2026: bloco "Oferta encontrada" centralizado; logo do banco só aqui; última parcela no SAC.
 * - 26/12/2026: criação.
 */

import { useMemo, useState } from "react";
import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import { OfertaEncontrada } from "@/features/financial-hub/components/shared/simulations/OfertaEncontrada";
import { BankCarousel } from "@/features/financial-hub/components/shared/simulations/BankCarousel";
import { DetailSheet } from "@/features/financial-hub/components/shared/flowcredi/DetailSheet";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import {
  isExpired,
  financingStatusLabel,
} from "@/features/financial-hub/simulations/simulation-rules";
import {
  pct,
  isBalcao,
  type FlowCondition,
  type FlowConsult,
  type FlowInputs,
  type FlowParcela,
  type FlowWizardData,
} from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { STATUS } from "@/features/financial-hub/components/shared/types";
import { callSimulation } from "@/features/financial-hub/core/services/gateway";
import { useSafeCall } from "@/features/financial-hub/core/hooks/useSafeCall";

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
  // Taxa como no step: tabela no rótulo ("Taxa de juros (SAC)") e o valor "9,99% a.a." com "+ IPCA" menor/fino.
  // TEMPORÁRIO: o financiamento imobiliário é sempre pós-fixado (IPCA), mas o dado gravado não marca isso e a
  // regra `isPosIPCA` não pega (produto "Taxa"/"Balcao"); o "+ IPCA" está chumbado, a lógica certa fica para depois.
  const rateLabel = bank?.tabela ? `Taxa de juros (${bank.tabela})` : undefined;
  const rateText =
    bank && bank.taxa_anual != null ? (
      <>
        {pct(bank.taxa_anual)} a.a.
        <span className="text-[10px] font-normal text-neutral-500 dark:text-neutral-400">
          {" "}
          + IPCA
        </span>
      </>
    ) : null;

  // "Ver detalhes": abre o mesmo painel lateral do step (DetailSheet). Como aqui não há o estado do wizard,
  // busco as condições do banco pelo gateway (como o step faz), usando os ids da visita que estão na URL.
  const { execute } = useSafeCall();
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [consults, setConsults] = useState<FlowConsult[]>([]);
  const selectedBankName = bank?.bank ?? null;
  const propertyValue = Number(offer?.offer_value ?? 0);

  const openDetail = () => {
    setDetailOpen(true);
    if (consults.length > 0 || detailLoading) return;
    setDetailLoading(true);
    const urlParams = new URLSearchParams(
      typeof window !== "undefined" ? window.location.search : "",
    );
    const payload = {
      action: "SIMULATE",
      visit_id: urlParams.get("visit_id") ?? undefined,
      visit_update_id: urlParams.get("visit_update_id") ?? undefined,
      offer_id: offer?.offer_id,
      simulation_id: simulation.id,
      product_id: simulation.product_id,
      partner_id: simulation.partner_id ?? undefined,
      simulation_details: {
        requested_value: simulation.financed_amount ?? simulation.requested_value ?? undefined,
        installments: simulation.installments ?? undefined,
      },
    };
    execute(() => callSimulation(payload, "EXECUTE_SIMULATION"))
      .then((res) => {
        const list = ((res as { consults?: FlowConsult[] } | null)?.consults ?? []).filter(
          (c) => c.details,
        );
        setConsults(list);
      })
      .catch(() => setConsults([]))
      .finally(() => setDetailLoading(false));
  };

  // Condições do banco selecionado para o painel: a exibida (is_selected) abre; as visíveis entram na faixa.
  const bankConsults = useMemo(
    () => consults.filter((c) => c.details?.banco === selectedBankName),
    [consults, selectedBankName],
  );
  const detailCondition =
    bankConsults.find((c) => c.is_selected)?.details ?? bankConsults[0]?.details ?? null;
  const detailOptions = bankConsults
    .filter((c) => c.status_id === STATUS.COM_CONDICOES && c.details?.visivel !== false)
    .map((c) => c.details as FlowCondition)
    .sort(
      (a, b) => Number(isBalcao(b)) - Number(isBalcao(a)) || a.taxaJurosAnual - b.taxaJurosAnual,
    );
  const knownSchedules = useMemo(() => {
    const out: Record<string, FlowParcela[]> = {};
    for (const c of consults) {
      if (c.details && c.installment_schedule?.length) {
        out[`${c.details.idProduto}|${c.details.seguradora?.id ?? ""}`] = c.installment_schedule;
      }
    }
    return out;
  }, [consults]);
  const detailSchedule = detailCondition
    ? (bankConsults.find((c) => c.details === detailCondition)?.installment_schedule ?? [])
    : [];
  const detailInputs: FlowInputs = {
    requested_value: simulation.financed_amount ?? simulation.requested_value ?? 0,
    installments: simulation.installments ?? 0,
    monthly_income: 0,
    property_value: propertyValue,
  };
  const detailData = {
    flowProduct: "mortgage",
    simulation_id: simulation.id,
    product_id: simulation.product_id,
    partner_id: simulation.partner_id ?? undefined,
    offer: offer ? { offer_id: offer.offer_id } : undefined,
  } as unknown as FlowWizardData;

  return (
    <>
      {detailOpen && (
        <DetailSheet
          open={detailOpen}
          onOpenChange={(o) => setDetailOpen(o)}
          condition={detailCondition}
          schedule={detailSchedule}
          options={detailOptions}
          knownSchedules={knownSchedules}
          inputs={detailInputs}
          data={detailData}
          propertyValue={propertyValue}
        />
      )}
      <SimulationCard
        title={offer?.offer_description || simulation.product_name || "financiamento imobiliário"}
        createdAt={simulation.created_at}
        statusName={financingStatusLabel(simulation.status_id)}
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
                onDetail={openDetail}
                detailLoading={detailLoading}
              />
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
