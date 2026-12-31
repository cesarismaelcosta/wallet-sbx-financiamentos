/**
 * @fileoverview CreditSimulationCard — card de empréstimo da tela Simulações (home equity e car equity)
 * @path src/features/financial-hub/components/shared/simulations/CreditSimulationCard.tsx
 *
 * Só vertical, no computador e no celular: empréstimo não tem lote nem foto para um card horizontal. De cima para baixo:
 * faixa azul com o produto, o valor solicitado e um desenho suave cortado na borda; status e data; dados da garantia; o
 * meio, que muda com a resposta dos bancos (`proposalStage`); botões.
 * - Aguardando: as opções simuladas em carrossel (`ConditionOffer`), aberto na que o cliente marcou, com "Ver detalhes"
 *   (`SavedDetailLink`, o mesmo de imóveis) quando as parcelas são diferentes. O valor solicitado fica só no alto. Enviada sem opções gravadas (Car Equity sem o passo de ofertas): só o aviso.
 * - Aprovada: os logos dos bancos que aprovaram. Sem ofertas: os dos que negaram (`AnsweredBanks`).
 * O prazo só tem linha própria quando as opções, que já o mostram, não aparecem.
 * Cada produto escolhe o desenho e as linhas da garantia. Mostra só o que foi gravado; linha sem valor não aparece.
 * O skeleton espelho é o `CreditSimulationCardSkeleton`.
 *
 * Empréstimo expirado não chega aqui: a RPC `get_customer_simulations` já o deixa de fora.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 30/12/2026: opções com o CET no lugar da taxa de juros e parcelas iguais sem "Ver detalhes" (`ConditionOffer`) (v204).
 * - 28/12/2026: Home Equity também com os valores presos no alto do meio (v173).
 * - 28/12/2026: Car Equity com uma parcela só; valores presos no alto do meio, na mesma altura em
 *   todos os cards da linha, com ou sem o botão do WhatsApp (v172).
 * - 28/12/2026: WhatsApp só depois do envio da solicitação, com o produto e o protocolo na mensagem (v165).
 * - 28/12/2026: o selo de parceria só vem com selos diferentes na aba; com um só, fica no alto da tela.
 * - 28/12/2026: o selo de parceria aparece sempre que a simulação tem um, e não só com selos diferentes na aba. Fica em
 *   uma linha abaixo do nome do produto (ao lado dele, saía cortado). As letras da faixa azul diminuem no card estreito.
 * - 28/12/2026: selo de parceria na faixa azul, à direita do produto, quando a aba tem selos diferentes (`partnership`).
 * - 28/12/2026: aviso de erro no padrão do painel da oferta (ícone e texto neutro), sem caixa vermelha.
 * - 27/12/2026: opções simuladas em carrossel e logos dos bancos que responderam; antes, só a opção de menor parcela e uma
 *   lista com o status de cada banco.
 * - 27/12/2026: criação, com o desenho aprovado. Antes o crédito usava o `SimulationCard`.
 */

import { useState } from "react";
import { TriangleAlert, type LucideIcon } from "lucide-react";
import { BRL, formatDate } from "@/features/financial-hub/components/shared/formatters";
import type { FlowProduct } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { simulationWhatsappMessage } from "@/features/financial-hub/components/shared/flowcredi/whatsapp-message";
import { AnsweredBanks } from "@/features/financial-hub/components/shared/simulations/AnsweredBanks";
import { ConditionOffer } from "@/features/financial-hub/components/shared/simulations/ConditionOffer";
import { optionsFromBanks } from "@/features/financial-hub/components/shared/simulations/condition-options";
import { SavedDetailLink, SavedDetailSheet } from "@/features/financial-hub/components/shared/simulations/SavedDetailSheet";
import { SimulationActions } from "@/features/financial-hub/components/shared/simulations/SimulationActions";
import { PhotoBadge, type SimulationCardRow } from "@/features/financial-hub/components/shared/simulations/SimulationCard";
import { useSavedDetail } from "@/features/financial-hub/components/shared/simulations/saved-detail";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";
import { proposalStage, creditDebtRow } from "@/features/financial-hub/simulations/simulation-rules";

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
  partnership,
  customerName,
}: Pick<ProductSimulationCardProps, "simulation" | "onSimulateAgain" | "simulating" | "error" | "partnership" | "customerName"> & {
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
  const { stage, sent, label: status, banks: answered } = proposalStage(simulation);
  // "Sem ofertas" (10): a simulação não trouxe opção. Aprovada ou negada: os bancos entram no lugar das opções
  const options = stage === "waiting" && simulation.status_id !== 10 ? optionsFromBanks(simulation.banks, product) : [];
  const [selected, setSelected] = useState(() => {
    const chosen = simulation.banks?.find((b) => b.chosen)?.id_produto;
    return Math.max(options.findIndex((o) => o.id === chosen), 0);
  });
  const requested = credit?.requested_credit ?? simulation.financed_amount;
  const assetValue = credit?.asset_value ?? simulation.requested_value;
  // Só para quem enviou: a FlowCredi acha o cliente pelo protocolo
  const whatsappMessage = simulationWhatsappMessage(product, simulation, customerName);
  const rows: SimulationCardRow[] = [
    ...assetRows,
    { label: assetValueLabel, value: assetValue != null ? BRL(assetValue) : null },
    creditDebtRow(credit),
    { label: "Prazo desejado", value: options.length === 0 && simulation.installments != null ? `${simulation.installments} meses` : null },
  ].filter((row) => row.value !== null && row.value !== undefined && row.value !== "");

  return (
    <>
      <SavedDetailSheet simulation={simulation} product={product} bank={null} conditionId={options[selected]?.id} detail={detail} />
      <article className="flex flex-col overflow-hidden rounded-none border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900">
        {/* Faixa azul: produto, parceiro, valor solicitado e o desenho atrás do texto. A letra segue a largura do card (cqw),
            não a da tela: no tablet, com dois cards por linha, o card é mais estreito que no celular */}
        <div className="@container relative h-[118px] shrink-0 overflow-hidden bg-[linear-gradient(135deg,#64A1E7_0%,#2246A7_100%)] p-4 text-white dark:bg-[linear-gradient(135deg,#3F78BD_0%,#1B3885_100%)]">
          <Icon aria-hidden="true" strokeWidth={1} className={`pointer-events-none absolute h-40 w-40 opacity-[0.28] ${iconClassName}`} />
          <h3 className="relative truncate text-[clamp(11px,4.9cqw,16px)] font-medium uppercase leading-5 tracking-[0.04em]">{title}</h3>
          {partnership?.name && (
            <div className="relative truncate text-[clamp(9px,4cqw,12px)] font-medium leading-[15px]">
              {partnership.label && <span className="text-[clamp(8px,3.4cqw,10px)] font-normal text-white/85">{partnership.label} </span>}
              {partnership.name}
            </div>
          )}
          {requested != null && (
            <div className={`relative ${partnership?.name ? "mt-3" : "mt-4"}`}>
              <div className="text-[10px] uppercase tracking-[0.04em] text-white/85">Valor solicitado</div>
              <div className="text-[clamp(18px,7.2cqw,22px)] font-bold leading-tight tracking-tight tabular-nums">{BRL(requested)}</div>
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col p-4">
          {/* Status na tag azul e data com hora na preta, como nos cards com foto */}
          <div className="flex flex-col items-start gap-1.5">
            {status && <PhotoBadge>{status}</PhotoBadge>}
            <PhotoBadge tone="black">
              Simulado em {created.d} <span className="text-[8px] opacity-90">{created.h}</span>
            </PhotoBadge>
          </div>

          <dl className="mt-3 text-[13px]">
            {rows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-3 py-1">
                <dt className="shrink-0 text-neutral-500 dark:text-neutral-400">{row.label}</dt>
                <dd className="min-w-0 break-words text-right font-medium tabular-nums text-neutral-900 dark:text-neutral-100">{row.value}</dd>
              </div>
            ))}
          </dl>

          {/* Meio: ocupa o espaço que sobra, para os cards da mesma linha terem a mesma altura.
              O conteúdo fica no alto, e não centralizado: com ou sem o botão do WhatsApp, os valores ficam na mesma linha */}
          {(options.length > 0 || answered.length > 0 || (stage === "waiting" && sent)) && (
            <div className="mt-2 flex flex-1 flex-col border-t border-neutral-200 py-3 dark:border-neutral-800">
              {options.length > 0 ? (
                <ConditionOffer options={options} selected={selected} onSelect={setSelected}>
                  {simulation.has_detail && <SavedDetailLink detail={detail} />}
                </ConditionOffer>
              ) : answered.length > 0 ? (
                <AnsweredBanks banks={answered} denied={stage === "denied"} />
              ) : (
                <p className="text-center text-[13px] text-neutral-500 dark:text-neutral-400">Aguardando a resposta dos bancos</p>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="mt-3 flex items-center gap-1.5 text-[12px] text-neutral-600 dark:text-neutral-300">
              <TriangleAlert size={14} strokeWidth={1.5} className="shrink-0" /> {error}
            </p>
          )}

          {/* Rodapé alinhado embaixo: no computador, todos os cards têm a mesma altura (grade da tela) */}
          <div className="mt-auto pt-3">
            <SimulationActions
              productName={title}
              whatsappContact={whatsappMessage ? simulation.whatsapp : null}
              message={whatsappMessage}
              onSimulateAgain={onSimulateAgain}
              simulating={simulating}
            />
          </div>
        </div>
      </article>
    </>
  );
}
