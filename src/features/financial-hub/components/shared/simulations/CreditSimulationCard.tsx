/**
 * @fileoverview CreditSimulationCard — card de empréstimo da tela Simulações (home equity e car equity)
 * @path src/features/financial-hub/components/shared/simulations/CreditSimulationCard.tsx
 *
 * Só vertical, no computador e no celular: empréstimo não tem lote nem foto para um card horizontal. De cima para baixo:
 * faixa azul com o produto, o valor solicitado e um desenho suave cortado na borda; status e data; condições e dados da
 * garantia; "Ver detalhes" (`SavedDetailLink`, o mesmo de imóveis); resposta dos bancos; botões.
 * Cada produto escolhe o desenho e as linhas da garantia. Mostra só o que foi gravado; linha sem valor não aparece.
 * O skeleton espelho é o `CreditSimulationCardSkeleton`.
 *
 * Empréstimo expirado não chega aqui: a RPC `get_customer_simulations` já o deixa de fora.
 *
 * Histórico:
 * - 27/12/2026: criação, com o desenho aprovado. Antes o crédito usava o `SimulationCard`.
 */

import type { LucideIcon } from "lucide-react";
import { BRL, formatDate, formatPercent } from "@/features/financial-hub/components/shared/formatters";
import { rateIndexSuffix, type FlowProduct } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { BankResponses } from "@/features/financial-hub/components/shared/simulations/BankResponses";
import { SavedDetailLink, SavedDetailSheet } from "@/features/financial-hub/components/shared/simulations/SavedDetailSheet";
import { SimulationActions } from "@/features/financial-hub/components/shared/simulations/SimulationActions";
import { PhotoBadge, type SimulationCardRow } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import { useSavedDetail } from "@/features/financial-hub/components/shared/simulations/saved-detail";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { creditDebtRow, financingStatusLabel } from "@/features/financial-hub/simulations/simulation-rules";

/** Card de uma simulação de empréstimo. */
export function CreditSimulationCard({
  simulation,
  product,
  title,
  icon: Icon,
  iconClassName,
  assetRows,
  assetValueLabel,
  onSimulateAgain,
  simulating,
  error,
}: Pick<ProductSimulationCardProps, "simulation" | "onSimulateAgain" | "simulating" | "error"> & {
  /** Produto da FlowCredi, para o painel do "Ver detalhes". */
  product: FlowProduct;
  title: string;
  /** Desenho da faixa azul e a posição dele, cortado na borda direita. */
  icon: LucideIcon;
  iconClassName: string;
  /** Linhas da garantia, antes do valor do bem (ex.: imóvel; veículo e placa). */
  assetRows: SimulationCardRow[];
  assetValueLabel: string;
}) {
  const detail = useSavedDetail(simulation.id);
  const created = formatDate(simulation.created_at);
  const credit = simulation.credit;
  const status = financingStatusLabel(simulation.status_id, simulation.status_name);
  const noOffer = simulation.status_id === 10; // "Sem ofertas": sem parcela nem taxa
  // Pós-fixado: a taxa leva o índice que a FlowCredi informou (sem ele, pelo nome do produto)
  const rateIndex = rateIndexSuffix({
    interestRegime: simulation.regime,
    rateIndexer: simulation.indexador,
    produto: simulation.produto,
    idProduto: simulation.id_produto,
  });
  const requested = credit?.requested_credit ?? simulation.financed_amount;
  const assetValue = credit?.asset_value ?? simulation.requested_value;
  const rows: SimulationCardRow[] = [
    { label: "Parcela", value: !noOffer && simulation.installment_value != null ? BRL(simulation.installment_value) : null },
    { label: "Taxa de juros", value: !noOffer && simulation.cet_rate != null ? `${formatPercent(simulation.cet_rate)} a.m.${rateIndex}` : null },
    ...assetRows,
    { label: assetValueLabel, value: assetValue != null ? BRL(assetValue) : null },
    creditDebtRow(credit),
    { label: "Prazo desejado", value: simulation.installments != null ? `${simulation.installments} meses` : null },
  ].filter((row) => row.value !== null && row.value !== undefined && row.value !== "");

  return (
    <>
      <SavedDetailSheet simulation={simulation} product={product} bank={null} detail={detail} />
      <article className="flex flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900">
        {/* Faixa azul: produto, valor solicitado e o desenho atrás do texto */}
        <div className="relative h-[118px] shrink-0 overflow-hidden bg-[linear-gradient(135deg,#64A1E7_0%,#2246A7_100%)] p-4 text-white dark:bg-[linear-gradient(135deg,#3F78BD_0%,#1B3885_100%)]">
          <Icon aria-hidden="true" strokeWidth={1} className={`pointer-events-none absolute h-40 w-40 opacity-[0.28] ${iconClassName}`} />
          <h3 className="relative truncate text-base font-medium uppercase leading-tight tracking-[0.04em]">{title}</h3>
          {requested != null && (
            <div className="relative mt-4">
              <div className="text-[10px] uppercase tracking-[0.04em] text-white/85">Valor solicitado</div>
              <div className="text-[28px] font-bold leading-tight tracking-tight tabular-nums">{BRL(requested)}</div>
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col p-4">
          {/* Status na tag azul e data com hora na preta, como nos cards com foto; o logo do banco à direita */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col items-start gap-1.5">
              {status && <PhotoBadge>{status}</PhotoBadge>}
              <PhotoBadge tone="black">
                Simulado em {created.d} <span className="text-[8px] opacity-90">{created.h}</span>
              </PhotoBadge>
            </div>
            {simulation.financial_institution?.logo_url && (
              <span className="h-8 w-8 shrink-0 overflow-hidden rounded-[6px] border border-neutral-200 dark:border-neutral-700">
                <img
                  src={simulation.financial_institution.logo_url}
                  alt={simulation.financial_institution.name || "Banco"}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </span>
            )}
          </div>

          <dl className="mt-3 text-[13px]">
            {rows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-3 py-1">
                <dt className="shrink-0 text-neutral-500 dark:text-neutral-400">{row.label}</dt>
                <dd className="min-w-0 break-words text-right font-medium tabular-nums text-neutral-900 dark:text-neutral-100">{row.value}</dd>
              </div>
            ))}
          </dl>

          <BankResponses responses={simulation.bank_responses} />
          {error && (
            <p className="mt-3 border border-red-200 bg-red-50 p-2 text-[11px] text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}

          {/* Rodapé alinhado embaixo: no computador, todos os cards têm a mesma altura (grade da tela) */}
          <div className="mt-auto pt-3">
            {simulation.has_detail && (
              <div className="-mx-4 mb-1 border-t border-neutral-200 dark:border-neutral-800">
                <SavedDetailLink detail={detail} />
              </div>
            )}
            <SimulationActions
              productName={title}
              whatsappContact={simulation.whatsapp}
              onSimulateAgain={onSimulateAgain}
              simulating={simulating}
            />
          </div>
        </div>
      </article>
    </>
  );
}
