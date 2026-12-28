/**
 * @fileoverview Step "Ofertas disponíveis" das jornadas FlowCredi (Financiamento Imobiliário e Home Equity)
 * @path src/features/financial-hub/components/shared/flowcredi/FlowOffersStep.tsx
 *
 * Mostra as condições devolvidas pela simulação (`consults`).
 * Imóveis: carrossel dos bancos e a condição do banco escolhido (Taxa Balcão; sem Balcão, a menor taxa), com os mesmos
 * componentes de Minhas simulações (`BankCarousel` e `OfertaEncontrada`). Abre no banco da menor 1ª parcela.
 * Home e Car Equity (sem banco): carrossel com uma caixa por condição e os valores da escolhida (`ConditionOffer`, o
 * mesmo do card de Minhas simulações).
 * "Ver detalhes" abre a gaveta "Detalhar"
 * (tabela de parcelas, só consulta). "Solicitar análise" leva ao próximo step: o lead da
 * FlowCredi não leva banco nem condição, então a escolha não muda a proposta. Em Home e Car Equity, a condição marcada
 * é gravada na simulação ao continuar (`saveChosenCondition`), para o card de Minhas simulações abrir nela.
 * Sem condição: mesmo estado de recusa de Veículos (Step2Confirm).
 *
 * Histórico:
 * - 28/12/2026: Car Equity também com "Solicitar análise"; aviso com taxa, valor e prazo finais, pedido pela FlowCredi (v167).
 * - 28/12/2026: botão "Solicitar análise" no lugar de "Continuar" em imóveis e Home Equity (v166).
 * - 27/12/2026: opções da gaveta "Detalhar" na mesma ordem das caixas (`sortForPanel`).
 * - 27/12/2026: Home e Car Equity com o carrossel de condições (`ConditionOffer`), no lugar de um bloco por condição; a
 *   condição marcada é gravada ao continuar.
 * - 27/12/2026: imóveis com o CET no lugar da taxa de juros.
 * - 27/12/2026: imóveis com o carrossel de bancos de Minhas simulações, no lugar de um bloco por banco.
 * - 27/12/2026: taxa de imóveis com o índice do pós-fixado (+ IPCA, + TR…), quando a FlowCredi informa.
 */

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { useWizard } from "@/features/financial-hub/components/shared/WizardProvider";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { DetailSheet } from "./DetailSheet";
import { BankCarousel } from "@/features/financial-hub/components/shared/simulations/BankCarousel";
import { ConditionOffer } from "@/features/financial-hub/components/shared/simulations/ConditionOffer";
import { optionsFromConditions, sortForPanel } from "@/features/financial-hub/components/shared/simulations/condition-options";
import { saveChosenCondition } from "@/features/financial-hub/core/services/gateway";
import { OfertaEncontrada } from "@/features/financial-hub/components/shared/simulations/OfertaEncontrada";
import { commonDownPayment, FlowCondition, FlowConsult, FlowInputs, flowProductOf, propertyValueOf, selectionOf, rateIndexSuffix, costOf, FlowWizardData, FlowParcela } from "./flowcredi.types";
import { STATUS } from "@/features/financial-hub/components/shared/types";

/** Passo de ofertas das jornadas FlowCredi. */
export function FlowOffersStep() {
  const { resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";
  const { state, update, back } = useWizard<FlowWizardData>();
  const [detailOf, setDetailOf] = useState<FlowCondition | null>(null);
  // Imóveis: banco escolhido no carrossel (posição em `conditions`)
  const [selected, setSelected] = useState(0);

  const data = state?.data ?? {};
  // Home e Car Equity: condição marcada (`idProduto`); ao voltar para este passo, continua a mesma
  const [chosenId, setChosenId] = useState<string | null>(data.flowChosen ?? null);
  const product = flowProductOf(data);
  // Home e car equity: produtos da própria FlowCredi (todas as condições, sem logo de banco)
  const isEquity = product !== "mortgage";
  const isAuto = product === "auto_equity";
  const propertyValue = propertyValueOf(data);
  const inputs: FlowInputs | undefined = data.flowSimulatedWith;
  const results: FlowConsult[] = data.flowResults ?? [];
  // Um bloco por banco: a condição que o gateway marcou como exibida (is_selected:
  // Taxa Balcão do banco; sem Balcão → menor taxa), já com as parcelas mês a mês.
  const best = results.filter((r) => r.status_id === STATUS.COM_CONDICOES && r.is_selected && r.details);
  // Imóveis: menor 1ª parcela primeiro. Home e Car Equity: a ordem é a do `condition-options.ts`.
  const conditions = best.map((r) => r.details as FlowCondition);
  if (!isEquity) conditions.sort((a, b) => a.primeiraParcela - b.primeiraParcela);
  const equityOptions = isEquity ? optionsFromConditions(conditions, product, Number(inputs?.installments ?? 0)) : [];
  const equitySelected = Math.max(equityOptions.findIndex((o) => o.id === chosenId), 0);
  const equityCondition = conditions.find((c) => c.idProduto === equityOptions[equitySelected]?.id);
  const entradaFlow = commonDownPayment(conditions);
  /** Parcelas que vieram com a condição; vazio quando a FlowCredi não mandou a tabela. */
  const scheduleOf = (c: FlowCondition) => best.find((r) => r.details === c)?.installment_schedule ?? [];
  // Parcelas que já vieram na simulação, por condição (mesma chave da gaveta: idProduto|seguradora)
  const knownSchedules: Record<string, FlowParcela[]> = {};
  for (const r of results) {
    if (r.details && r.installment_schedule?.length) {
      knownSchedules[`${r.details.idProduto}|${r.details.seguradora?.id ?? ""}`] = r.installment_schedule;
    }
  }
  // Condições visíveis do banco (consultáveis na gaveta). Imóveis: Padrão (Balcão) primeiro, depois da menor taxa para a
  // maior. Home e Car Equity: a mesma ordem das caixas do passo.
  const optionsOf = (c: FlowCondition) =>
    sortForPanel(
      results
        .filter((r) => r.status_id === STATUS.COM_CONDICOES && r.details?.banco === c.banco && r.details.visivel !== false)
        .map((r) => r.details as FlowCondition),
      product,
    );

  /** Próximo passo. Home e Car Equity: grava a condição marcada, sem fazer o cliente esperar. */
  const handleContinue = () => {
    if (equityCondition && data.simulation_id) {
      const urlParams = new URLSearchParams(window.location.search);
      void saveChosenCondition(
        {
          visit_id: urlParams.get("visit_id") || data.visit_id,
          visit_update_id: urlParams.get("visit_update_id") || data.visit_update_id,
          simulation_id: data.simulation_id,
          product_id: data.product_id,
          partner_id: data.partner_id,
        },
        selectionOf(equityCondition),
      );
    }
    update({
      meta: { ...state.meta, step: Number(state.meta?.step ?? 0) + 1 },
      data: { ...data, flowInputs: inputs, flowChosen: equityCondition?.idProduto },
    });
  };

  // Sem condição: mesmo estado de recusa de Veículos
  if (conditions.length === 0) {
    return (
      <div className="w-full max-w-lg mx-auto space-y-10 animate-in fade-in duration-500">
        <div className="text-center py-8 space-y-6 flex flex-col items-center">
          <div className="w-36 h-36 flex items-center justify-center dark:bg-black">
            <img
              src={
                nightMode
                  ? "/assets/home/financiamentocreditonegada-dark-320.webp"
                  : "/assets/home/financiamentocreditonegada-320.webp"
              }
              alt="Nenhuma oferta disponível"
              className="w-full h-full object-contain relative"
            />
          </div>

          <div className="space-y-2 max-w-xs mx-auto">
            <h3 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
              Nenhuma oferta disponível
            </h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              No momento não encontramos condições para os dados informados.
            </p>
          </div>

          <div className="bg-neutral-50 dark:bg-neutral-900 px-4 py-2 border border-neutral-200 dark:border-neutral-800 rounded-none">
            <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
              {isEquity ? "Sugestão: reduza o prazo ou o valor do crédito." : "Sugestão: reduza o prazo ou o valor a financiar."}
            </p>
          </div>

          <Button
            variant="ghost"
            onClick={back}
            className="text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100 transition-all rounded-none font-medium"
          >
            <ArrowLeft className="mr-2 h-4 w-4" /> Simular novamente
          </Button>
        </div>
      </div>
    );
  }

  // Imóveis: a condição do banco escolhido
  const current = conditions[selected] ?? conditions[0];
  const currentIndex = rateIndexSuffix(current);
  const currentCost = costOf(current.cet, current.taxaJurosAnual);

  return (
    <div className="w-full space-y-4 animate-in fade-in duration-500">
      {/* Mesmo estilo da descrição do WizardHeader (a frase depende da simulação) */}
      <p className="-mt-4 text-[13px] leading-snug text-neutral-600 dark:text-neutral-400">
        {isEquity ? (
          <>
            {BRL(inputs?.requested_value)} de crédito em {inputs?.installments} meses.
          </>
        ) : (
          <>
            {/* Entrada = a que a FlowCredi devolveu (valor do imóvel − subsídio − financiado) */}
            {entradaFlow !== null && <>{BRL(entradaFlow)} de entrada + </>}
            {BRL(inputs?.requested_value)} financiados em {inputs?.installments} meses.
          </>
        )}
      </p>

      <div>
        {!isEquity ? (
          /* Imóveis: bancos no topo; clicar troca os valores (mesmos componentes de Minhas simulações) */
          <div className="flex max-w-xl flex-col gap-3 border border-neutral-300 bg-neutral-50 px-4 py-4 shadow-xs dark:border-neutral-700 dark:bg-neutral-900 animate-in slide-in-from-bottom-4 fade-in duration-500 ease-out">
            <BankCarousel
              banks={conditions.map((c) => ({ consult_id: `${c.banco}-${c.idProduto}-${c.seguradora?.id}`, bank: c.banco, logo: c.logoUrl ?? null }))}
              selected={conditions.indexOf(current)}
              onSelect={setSelected}
            />
            <OfertaEncontrada
              installments={Number(current.prazo ?? inputs?.installments ?? 0)}
              installmentValue={current.primeiraParcela}
              lastInstallment={current.ultimaParcela}
              financed={current.valorFinanciado ?? inputs?.requested_value ?? null}
              rate={current.taxaJurosMensal}
              rateLabel={`${currentCost.label} (${current.tabela})`}
              rateText={
                <>
                  {currentCost.value}
                  {currentIndex && <span className="text-[10px] font-normal text-neutral-500 dark:text-neutral-400">{currentIndex}</span>}
                </>
              }
            />
            <button
              type="button"
              onClick={() => setDetailOf(current)}
              className="self-center text-xs font-semibold text-[#2246A7] hover:underline dark:text-blue-400"
            >
              Ver detalhes →
            </button>
          </div>
        ) : (
          /* Home e Car Equity: uma caixa por condição; clicar troca os valores (mesmo componente de Minhas simulações) */
          <div className="max-w-xl border border-neutral-300 bg-neutral-50 px-4 py-5 shadow-xs dark:border-neutral-700 dark:bg-neutral-900 animate-in slide-in-from-bottom-4 fade-in duration-500 ease-out">
            <ConditionOffer large options={equityOptions} selected={equitySelected} onSelect={(i) => setChosenId(equityOptions[i].id)}>
              <div className="mt-2 text-center">
                <button
                  type="button"
                  onClick={() => equityCondition && setDetailOf(equityCondition)}
                  className="px-3 py-1 text-[13px] font-semibold text-[#2246A7] hover:underline dark:text-blue-400"
                >
                  Ver detalhes →
                </button>
              </div>
            </ConditionOffer>
          </div>
        )}
      </div>

      {/* Ações: mesmo padrão do Auto Equity (Voltar · Continuar) */}
      <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-4 pt-1">
        <Button
          type="button"
          variant="ghost"
          onClick={back}
          className="w-full sm:w-auto rounded-none text-[#2246A7] hover:bg-[#E7F2FD] dark:hover:bg-neutral-800 hover:text-[#2246A7] font-medium"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Voltar
        </Button>
        <Button
          type="button"
          size="lg"
          onClick={handleContinue}
          className="h-12 w-full sm:w-auto sm:flex-1 rounded-none cta-gradient text-white font-bold shadow-xs transition-all active:scale-[0.98]"
        >
          Solicitar análise
        </Button>
      </div>

      <p className="text-[12px] text-neutral-400 dark:text-neutral-500 font-medium leading-relaxed">
        {isAuto
          ? "* Valores de referência, sujeitos à análise de crédito e do veículo. A taxa, o valor e o prazo finais dependem da análise e da política de cada banco."
          : isEquity
          ? "* Valores de referência, sujeitos à análise de crédito e do imóvel. As parcelas já incluem seguros (MIP e DFI) e tarifa. No Price, juros e amortização ficam iguais e só o seguro varia; no SAC, as parcelas diminuem mês a mês. No pós-fixado, as parcelas são corrigidas pelo IPCA, que não está incluído na simulação. Registro e avaliação do imóvel não estão incluídos."
          : "* Valores de referência, sujeitos à análise de crédito e do imóvel pelo banco. A 1ª parcela é a maior do contrato e já inclui seguros (MIP e DFI) e tarifa; no SAC, as parcelas diminuem mês a mês. Mostramos a taxa Balcão de cada banco, a taxa base para quem não é cliente; condições especiais dependem do seu relacionamento com o banco. O CET reúne juros, seguros e tarifa e não inclui a correção por índice (TR, IPCA), quando houver. ITBI, registro e avaliação do imóvel não estão incluídos."}
      </p>

      <DetailSheet
        open={!!detailOf}
        onOpenChange={(o) => !o && setDetailOf(null)}
        condition={detailOf}
        schedule={detailOf ? scheduleOf(detailOf) : []}
        options={detailOf ? optionsOf(detailOf) : []}
        knownSchedules={knownSchedules}
        data={data}
        inputs={inputs ?? null}
        propertyValue={propertyValue}
      />
    </div>
  );
}
