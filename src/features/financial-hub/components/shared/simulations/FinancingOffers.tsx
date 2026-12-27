/**
 * @fileoverview FinancingOffers — blocos das condições do financiamento (tela Simulações), padrão do step
 * @path src/features/financial-hub/components/shared/simulations/FinancingOffers.tsx
 *
 * Reproduz, dentro do card de Minhas Simulações, os blocos do step de ofertas da FlowCredi
 * (`FlowOffersStep`): um bloco por banco (logo · tabela · taxa ao ano · "Ver detalhes", 1ª e última parcela).
 * Clicar abre o MESMO painel lateral `DetailSheet` com as condições do banco. As condições vêm do que foi
 * gravado (`simulation.consults`, da RPC): a com parcelas salvas abre direto; as demais o painel busca no
 * gateway (ação EXECUTE_SIMULATION, não grava), usando os ids da visita que já estão na URL.
 * "Em parceria com <parceiro>" no topo (todos os financiamentos). Se já houver bancos aprovados, mostra só eles.
 *
 * Histórico:
 * - 26/12/2026: criação (blocos do step + DetailSheet reaproveitado a partir do que foi gravado).
 */

import { useMemo, useState } from "react";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { DetailSheet } from "@/features/financial-hub/components/shared/flowcredi/DetailSheet";
import { BankLogo } from "@/features/financial-hub/components/shared/flowcredi/BankLogo";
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
import type { CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";

const APPROVED = new Set<number>([STATUS.APROVADA, STATUS.PRE_APROVADO]);
const keyOf = (c: FlowCondition) => `${c.idProduto}|${c.seguradora?.id ?? ""}`;

export function FinancingOffers({ simulation }: { simulation: CustomerSimulation }) {
  const [detailOf, setDetailOf] = useState<FlowCondition | null>(null);
  const consults = useMemo<FlowConsult[]>(() => simulation.consults ?? [], [simulation.consults]);

  // Se já houver bancos aprovados, mostra só eles; senão, as condições "com condições".
  const pool = useMemo(() => {
    const approved = consults.filter((c) => APPROVED.has(c.status_id) && c.details);
    return approved.length > 0 ? approved : consults.filter((c) => c.status_id === STATUS.COM_CONDICOES && c.details);
  }, [consults]);

  // Um bloco por banco: a condição exibida (is_selected = Padrão/Balcão; senão a de menor taxa).
  const conditions = useMemo(() => {
    const byBank = new Map<string, FlowConsult>();
    for (const c of pool) {
      const bank = c.details!.banco;
      const cur = byBank.get(bank);
      const better =
        !cur ||
        (c.is_selected && !cur.is_selected) ||
        (c.is_selected === cur.is_selected &&
          (c.details!.taxaJurosAnual ?? Infinity) < (cur.details!.taxaJurosAnual ?? Infinity));
      if (better) byBank.set(bank, c);
    }
    return [...byBank.values()].map((c) => c.details!).sort((a, b) => a.primeiraParcela - b.primeiraParcela);
  }, [pool]);

  // Todas as condições visíveis de um banco (o painel deixa comparar): Padrão primeiro, depois menor taxa.
  const optionsOf = (c: FlowCondition) =>
    consults
      .filter((r) => r.status_id === STATUS.COM_CONDICOES && r.details?.banco === c.banco && r.details.visivel !== false)
      .map((r) => r.details as FlowCondition)
      .sort(
        (a, b) =>
          Number(isBalcao(b)) - Number(isBalcao(a)) ||
          a.taxaJurosAnual - b.taxaJurosAnual ||
          a.primeiraParcela - b.primeiraParcela,
      );

  // Parcelas mês a mês já salvas, por condição (chave idProduto|seguradora).
  const knownSchedules = useMemo(() => {
    const out: Record<string, FlowParcela[]> = {};
    for (const r of consults) {
      if (r.details && r.installment_schedule?.length) out[keyOf(r.details)] = r.installment_schedule;
    }
    return out;
  }, [consults]);
  const scheduleOf = (c: FlowCondition) =>
    consults.find((r) => r.details && keyOf(r.details) === keyOf(c))?.installment_schedule ?? [];

  const propertyValue = Number(simulation.offer?.offer_value ?? 0);
  const inputs: FlowInputs = {
    requested_value: simulation.financed_amount ?? simulation.requested_value ?? 0,
    installments: simulation.installments ?? 0,
    monthly_income: 0,
    property_value: propertyValue,
  };
  // Estado mínimo do wizard: só os ids que o painel usa para buscar parcelas de outra condição no gateway.
  const data = {
    flowProduct: "mortgage",
    simulation_id: simulation.id,
    product_id: simulation.product_id,
    partner_id: simulation.partner_id ?? undefined,
    offer: simulation.offer ? { offer_id: simulation.offer.offer_id } : undefined,
  } as unknown as FlowWizardData;

  if (conditions.length === 0) return null;

  return (
    <div className="flex flex-col gap-2 text-left">
      {simulation.partner_name && (
        <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          Em parceria com <span className="text-neutral-700 dark:text-neutral-300">{simulation.partner_name}</span>
        </p>
      )}

      {conditions.map((c) => (
        <button
          key={`${c.banco}-${c.idProduto}-${c.seguradora?.id ?? ""}`}
          type="button"
          onClick={() => setDetailOf(c)}
          className="flex w-full flex-col items-start overflow-hidden rounded-none border border-neutral-300 bg-neutral-50 px-4 pb-2 pt-2.5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:border-neutral-100"
        >
          <div className="flex items-center gap-3">
            <BankLogo src={c.logoUrl} alt={c.banco} />
            <div className="min-w-0">
              <p className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {c.tabela} · {pct(c.taxaJurosAnual)} a.a.
              </p>
              <p className="text-xs font-semibold text-[#2246A7] dark:text-blue-400">Ver detalhes →</p>
            </div>
          </div>
          <div className="mb-2 mt-2.5 h-px w-full bg-neutral-200/70 dark:bg-neutral-700/70" />
          <div className="grid w-full grid-cols-2 gap-4">
            <div className="min-w-0">
              <p className="mb-0.5 whitespace-nowrap text-[10px] font-medium uppercase leading-none tracking-wider text-neutral-500 dark:text-neutral-400">
                1ª parcela
              </p>
              <p className="text-[13px] font-bold leading-tight tracking-tight text-[#2246A7] dark:text-[#64A1E7]">
                {BRL(c.primeiraParcela)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="mb-0.5 whitespace-nowrap text-[10px] font-medium uppercase leading-none tracking-wider text-neutral-500 dark:text-neutral-400">
                Última parcela
              </p>
              <p className="text-[13px] font-medium leading-tight tracking-tight text-neutral-600 dark:text-neutral-400">
                {BRL(c.ultimaParcela)}
              </p>
            </div>
          </div>
        </button>
      ))}

      <DetailSheet
        open={!!detailOf}
        onOpenChange={(o) => {
          if (!o) setDetailOf(null);
        }}
        condition={detailOf}
        schedule={detailOf ? scheduleOf(detailOf) : []}
        options={detailOf ? optionsOf(detailOf) : []}
        knownSchedules={knownSchedules}
        inputs={inputs}
        data={data}
        propertyValue={propertyValue}
      />
    </div>
  );
}
