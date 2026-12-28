/**
 * @fileoverview CardSimulationCard — card da simulação de parcelamento no cartão (tela Simulações)
 * @path src/features/financial-hub/components/products/financial/card/simulations/CardSimulationCard.tsx
 *
 * Usa o card base `shared/simulations/SimulationCard.tsx` e as regras de `simulations/simulation-rules.ts`.
 * Mostra só o que foi gravado na simulação (AGENTS.md §6). Simulação feita antes da vigência das tarifas
 * (`rules.payment_fees_valid_from`) conta como Expirada (selo na foto, como os outros produtos): esconde
 * os valores e pede "Simular novamente". Lote encerrado: as parcelas continuam enquanto as tarifas são as mesmas, sem botão
 * de simular; depois, só o lote.
 *
 * Histórico:
 * - 28/12/2026: repassa o selo de parceria (`partnership`) ao card base.
 * - 27/12/2026: lote encerrado mostra as parcelas enquanto as tarifas da simulação são as vigentes (antes, nunca mostrava).
 * - 27/12/2026: Expirada pela vigência das tarifas (`payment_fees_valid_from`), no lugar da dos fatores.
 * - 27/12/2026: tarifa = `fee_percent` gravado em cada prazo (vem da RPC em `installment_options`); prazo escolhido no
 *   azul degradê e "/mês", pelo `InstallmentOffer` (os mesmos do passo da simulação).
 * - 27/12/2026: carrossel de parcelas (`InstallmentOffer`), aberto na Parcela Padrão da rota, com total pago e tarifa.
 * - 27/12/2026: as parcelas são as gravadas na simulação (`installment_options`); antes eram recalculadas com os
 *   fatores do dia.
 * - 26/12/2026: parcelas mais baixas e estreitas, só com divisores verticais finos (como no veículo); as duas fileiras não se cruzam.
 * - 26/12/2026: Encerrada só mostra (sem botão); Expirada pede Simular novamente.
 * - 26/12/2026: parcelas em grade de caixinhas (estilo do step, cinza claro, 2 por linha) via prop `extra`; valores = valor do lote × fator da tabela vigente (rules.payment_factors).
 * - 26/12/2026: cartão com fatores desatualizados vira Expirada (selo na foto + só o botão), em vez do texto "tabela mudou".
 * - 26/12/2026: sem o status (status_name) no card: no cartão é sempre "COM OFERTAS", não informa nada.
 * - 26/12/2026: card base no padrão das ofertas; sem a prop photo (o lote já vem no mesmo formato do card de ofertas).
 * - 26/12/2026: criação.
 */

import { InstallmentOffer } from "@/features/financial-hub/components/products/financial/card/InstallmentOffer";
import { SimulationCard } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { isFeeTableOutdated } from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de parcelamento no cartão. */
export function CardSimulationCard({
  simulation,
  onSimulateAgain,
  simulating,
  error,
  onOpenDetail,
  partnership,
}: ProductSimulationCardProps) {
  const offer = simulation.offer;
  const closed = offer?.offer_available === false;
  // Tarifas desatualizadas: conta como Expirada (selo na foto + só o botão), como os outros produtos.
  // Com o lote encerrado, só decide se as parcelas ainda aparecem.
  const outdated = isFeeTableOutdated(simulation.created_at, simulation.rules?.payment_fees_valid_from);
  const expired = !closed && outdated;
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem valores, só o botão
  // Todas as parcelas gravadas na simulação (1x, 3x, 6x, 12x, 15x, 18x), com o valor daquele dia.
  const options = (simulation.installment_options ?? []).map((o) => ({
    installments: Number(o.installments),
    installment_value: Number(o.installment_value),
    fee_percent: o.fee_percent ?? null,
  }));
  const parcelasExtra =
    options.length > 0 ? (
      <div className="flex flex-1 flex-col justify-center gap-3">
        <InstallmentOffer
          options={options}
          defaultInstallments={simulation.rules?.default_installments}
        />
        <p className="text-center text-[11px] text-neutral-400 dark:text-neutral-500">
          * Sobre o valor do lote, sem comissões ou taxas.
        </p>
      </div>
    ) : null;
  // Sem as opções gravadas, mostra a parcela principal da simulação.
  const fallbackRow =
    options.length === 0 && simulation.installments && simulation.installment_value != null
      ? [
          {
            label: "Parcelas",
            value: `${simulation.installments}x de ${BRL(simulation.installment_value)}`,
          },
        ]
      : [];
  return (
    <SimulationCard
      title={offer?.offer_description || simulation.product_name || "Parcelamento no cartão"}
      partnership={partnership}
      createdAt={simulation.created_at}
      closed={closed}
      expired={expired}
      offer={offer}
      rows={fallbackRow}
      extra={parcelasExtra}
      noValues={noOffer}
      showClosedValues={!outdated}
      valueAlign="left"
      whatsappContact={simulation.whatsapp}
      onOpenDetail={onOpenDetail}
      onSimulateAgain={!closed ? onSimulateAgain : undefined}
      simulating={simulating}
      error={error}
    />
  );
}
