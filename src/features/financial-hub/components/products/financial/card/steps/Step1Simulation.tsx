/**
 * @fileoverview Componente: Step1Simulation (Cartão)
 * @path src/features/financial-hub/components/products/financial/card/steps/Step1Simulation.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO: STRICT THIN PAYLOAD & ARCHITECTURAL MECHANICS
 * =========================================================================
 * [MECÂNICA ARQUITETURAL]:
 * - Engine: WizardProvider (consumo de estado e atualização de dados).
 * - API: callSimulation (transporte de dados para o simulador financeiro).
 * - Utils: BRL (formatador de moeda).
 * 
 * O payload de rede foi purificado. O uso do `...state.data` foi abolido para
 * evitar o envio de lixo de UI (estado interno, objetos aninhados) para a 
 * camada de rede. O componente monta um payload estritamente "Thin", extraindo 
 * os cursores temporais (`visit_id`, `visit_update_id`) da URL e enviando 
 * APENAS os IDs identificadores e os inputs financeiros (valor e parcelas) 
 * que o Gateway exige.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 *
 * Etapa única da jornada: simula sozinha quando a oferta abre ou o valor muda e mostra o carrossel de parcelas
 * (`InstallmentOffer`), aberto na Parcela Padrão da rota.
 * Usado por: card.manifest.ts. Chama callSimulation (financial-gateway); nenhuma RPC direta.
 *
 * Histórico:
 * - 27/12/2026: carrossel de parcelas no lugar da grade, com total pago e tarifa da parcela escolhida.
 * - 27/12/2026: fontes maiores, prazo escolhido em azul degradê, "/mês", e a tarifa gravada pela financial-gateway (`fee_percent`).
 * - 25/12/2026: caminho do arquivo corrigido e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { useEffect, useRef, useState } from "react";
import { Loader2, ExternalLink } from "lucide-react";
import { useWizard } from "@/features/financial-hub/components/shared/WizardProvider";
import { callSimulation } from "@/features/financial-hub/core/services/gateway";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache"; 
import { CardWizardData } from "../card.types";
import { InstallmentOffer } from "../InstallmentOffer";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { useSafeCall } from "@/features/financial-hub/core/hooks/useSafeCall";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import type { ConsentConfig, GatewayConsult, Offer } from "@/features/financial-hub/components/shared/types";

// =========================================================================
// 🤖 [UX ARCHITECTURE]: Hook de Distração Cognitiva para APIs de alta latência
// =========================================================================
/** Mensagem que muda a cada 2,5 segundos enquanto a simulação carrega; para na última. */
function useLoadingMessages(isLoading: boolean) {
  const messages = [
    "Iniciando simulação...",
    "Processando dados da oferta...",
    "Calculando opções de parcelamento...",
    "Finalizando simulação...",
  ];

  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!isLoading) {
      setIndex(0);
      return;
    }
    // Rotaciona as mensagens a cada 2.5 segundos para cobrir longas esperas
    const interval = setInterval(() => {
      setIndex((prev) => (prev < messages.length - 1 ? prev + 1 : prev));
    }, 2500);

    return () => clearInterval(interval);
  }, [isLoading, messages.length]);

  return messages[index];
}

// =========================================================================
// 🤖 [UTILITY ARCHITECTURE]: Slugificação Segura para Ofertas sbX
// =========================================================================
/** Endereço do lote no site da Superbid (título em minúsculas, sem acento, e o id); sem lote, "#". */
const getSuperbidUrl = (offerData: Partial<Offer> | undefined) => {
  if (!offerData?.offer_id) return "#";
  const slug = (offerData.offer_description || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `https://www.superbid.net/oferta/${slug}-${offerData.offer_id}`;
};

/** Passo único do cartão: simula ao abrir e mostra as parcelas do lote. */
export function Step1Simulation() {
  // =========================================================================
  // 🤖 [LOCAL STATE ARCHITECTURE]: Gerenciamento de Ciclo de Vida e Estados
  // =========================================================================
  const { theme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";
  const [loading, setLoading] = useState(false);
  const { state, update } = useWizard<CardWizardData>();

  const isSimulating = useRef(false);
  const hasAttempted = useRef(false);
  const { execute } = useSafeCall();

  const offerValue = state?.data?.offer?.offer_value;
  const simResult = state?.data?.simulationResult;
  const offer = state?.data?.offer;

  const prevOfferValueRef = useRef(offerValue);

  // [UX]: Inicializa o Tracker de Mensagens
  const isLoadingUI = loading || !state?.data?.simulationResult;
  const loadingMessage = useLoadingMessages(isLoadingUI);

  // =========================================================================
  // 🤖 [RENDER GUARD ARCHITECTURE]: Gatilho Automatizado de Simulação por Oferta
  // =========================================================================
  useEffect(() => {
    // Se o valor da oferta mudou, destrava e limpa o resultado anterior
    if (offerValue !== prevOfferValueRef.current) {
      prevOfferValueRef.current = offerValue;
      hasAttempted.current = false;
      update({
        data: {
          ...state.data,
          simulationResult: null,
        },
      });
      return;
    }

    if (offerValue && !simResult && !isSimulating.current && !hasAttempted.current) {
      handleSimular();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- dispara a simulação só quando a oferta ou o resultado mudam
  }, [offerValue, simResult]);

  // =========================================================================
  // 🤖 [ZERO-TRUST HANDLER ARCHITECTURE]: Execução de Rede e Thin Payload
  // =========================================================================
  const handleSimular = async () => {
    if (hasAttempted.current || !state?.data) return;

    isSimulating.current = true;
    hasAttempted.current = true;
    setLoading(true);

    try {
      const urlParams = new URLSearchParams(window.location.search);
      const urlVisitId = urlParams.get("visit_id");
      const urlVisitUpdateId = urlParams.get("visit_update_id");
      
      const rawOffer = state.data.offer || {};
      const targetOfferId = rawOffer.offer_id;

      // ✨ [STRICT THIN PAYLOAD]
      // Abolido o uso de `...state.data`! Montagem cirúrgica e explícita.
      const payload = {
        ...(urlVisitId && { visit_id: urlVisitId }),
        ...(urlVisitUpdateId && { visit_update_id: urlVisitUpdateId }),
        ...(targetOfferId && { offer_id: String(targetOfferId) }),
        
        product_id: 8, // Produto: Cartão

        simulation_details: {
          requested_value: offerValue || 0,
          installments: state.data.parcelas || 1, // Default fallback de segurança
          down_payment_amount: 0,
          down_payment_percentage: 0,
          cet_rate: null,
        },
      };

      const result = await execute(() => callSimulation(payload));

      // O QUE FAZER COM O RESULT.STATE: Alimenta o Fast Path (Cache de RAM para o próximo passo)
      if (result.state) {
        setFastPathState(result.state);
      }

      // O QUE FAZER COM O RESULT.STATE: Alimenta o estado reativo do Wizard (Tela atual)
      update({
        data: {
          ...state.data,
          simulationResult: result,
          simulation_id: result.simulation_id,
          simulation_update_id: result.simulation_update_id,
          
          // Verdade absoluta do servidor injetada no state local
          ...(result.state && {
            offer: result.state.offer,
            rules: result.state.rules,
            entity: result.state.entity,
          })
        },
      });
    } catch (error: unknown) {
      console.error("[Erro na Simulação Card]:", error);
      window.dispatchEvent(new CustomEvent("app-error", { detail: error }));
    } finally {
      setLoading(false);
      isSimulating.current = false;
    }
  };

  // =========================================================================
  // 🤖 [GUARD RAIL ARCHITECTURE]: Bailout de Estado Nulo / Vazio
  // =========================================================================
  if (!state || !state.data) {
    return (
      <div className="flex flex-col items-center justify-center h-64 space-y-4">
        <Loader2 className="h-10 w-10 animate-spin text-neutral-900 dark:text-neutral-100" />
      </div>
    );
  }

  const simulationResult = state.data?.simulationResult;
  const loteSubIndex = offer?.lote_index || offer?.lote_numero || "1";
  const offerDescText = offer?.offer_description ? offer.offer_description.replace(/[.,]+$/, "") : "";

  return (
    <div className="w-full max-w-lg mx-auto space-y-8 animate-in fade-in duration-500">
      <div className="bg-white dark:bg-neutral-950 space-y-6">
        
        {/* =========================================================================
         * 🤖 [PROGRESSIVE DISCLOSURE ARCHITECTURE]: Header Síncrono e Contexto da Oferta
         * ========================================================================= */}
        <div className="flex items-start gap-4">
          {/* Imagem totalmente solta sem nenhum box */}
          <div className="hidden sm:flex shrink-0 items-center justify-center w-20 h-20 -ml-6 dark:bg-black">
            <img src={nightMode ? "/assets/home/cartao-dark-240.webp" : "/assets/home/cartao-240.webp"} alt="Cartão" className="w-full h-full object-contain relative" />
          </div>

          <div className="space-y-0.5 flex-1 w-0 min-w-0">
            <h3 className="text-[clamp(16px,4vw,20px)] sm:text-xl font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-tight leading-snug">
              Simulação de parcelamento*
            </h3>

            <p className="text-[clamp(10px,3vw,12px)] sm:text-xs text-neutral-600 dark:text-neutral-400 truncate pt-0.5 w-full block">
              {offerDescText}
            </p>

            {/* LINHA DO LOTE E PREÇO COM LINK AO LADO */}
            <div className="flex items-center pt-0.5">
              <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
                Lote {loteSubIndex} • <strong className="text-neutral-900 dark:text-neutral-100 font-bold mr-2">{BRL(offerValue || 0)}</strong>
              </p>

              {offer && (
                <a
                  href={getSuperbidUrl(offer)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-neutral-400 dark:text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300 transition-colors flex items-center outline-none focus:outline-none focus:ring-0 ml-1"
                  title="Ver oferta original na Superbid"
                >
                  <ExternalLink size={18} strokeWidth={1.5} />
                </a>
              )}
            </div>
          </div>
        </div>

        {/* =========================================================================
         * 🤖 [COGNITIVE DISTRACTION & SKELETON UI ARCHITECTURE]: Renderização Condicional de Carga
         * ========================================================================= */}
        <div className="py-2">
          {isLoadingUI ? (
            <div className="space-y-3 animate-in fade-in duration-300">
              {/* STATUS TRACKER (Minimalista) */}
              <div className="flex items-center gap-2 px-1 text-neutral-500 dark:text-neutral-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-neutral-900 dark:text-neutral-100" />
                <span className="text-xs font-normal tracking-wide transition-opacity duration-300 animate-in fade-in">
                  {loadingMessage}
                </span>
              </div>

              {/* ESQUELETO: mesmo quadro do carrossel de parcelas */}
              <div className="flex max-w-xl animate-pulse flex-col items-center gap-3 border border-neutral-300 bg-neutral-50 px-4 py-4 shadow-xs dark:border-neutral-700 dark:bg-neutral-900">
                <div className="flex h-11 w-full items-center justify-center gap-3 sm:gap-5">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div key={`skeleton-${i}`} className="h-8 w-8 rounded-[4px] bg-neutral-200 dark:bg-neutral-700" />
                  ))}
                </div>
                <div className="h-6 w-36 rounded-none bg-neutral-200 dark:bg-neutral-700" />
                <div className="h-8 w-full rounded-none bg-neutral-100 dark:bg-neutral-800" />
              </div>
            </div>
          ) : (
            // [RESOLVED STATE]: parcelas simuladas no mesmo quadro do passo de ofertas de imóveis
            <div className="max-w-xl border border-neutral-300 bg-neutral-50 px-4 py-4 shadow-xs dark:border-neutral-700 dark:bg-neutral-900 animate-in slide-in-from-bottom-4 fade-in duration-500 ease-out">
              <InstallmentOffer
                options={(simulationResult?.consults || []).map((item: GatewayConsult) => ({
                  installments: Number(item.installments),
                  installment_value: Number(item.installment_value),
                  fee_percent: item.fee_percent ?? null,
                }))}
                defaultInstallments={state.data.rules?.default_installments}
                large
              />
            </div>
          )}
        </div>

        <p className="text-[12px] text-neutral-400 dark:text-neutral-500 font-medium leading-relaxed pb-4">
          * Considera o valor do lance no momento da simulação, sem adicionar eventuais comissões ou outras taxas que
          também podem ser parceladas.
        </p>
      </div>
    </div>
  );
}