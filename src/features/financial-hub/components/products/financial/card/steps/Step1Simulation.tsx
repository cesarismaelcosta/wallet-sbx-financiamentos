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
 * - 01/01/2027: "Início" e "Consultar outras ofertas" entram no skeleton enquanto a simulação carrega, no mesmo lugar e
 *   tamanho dos botões; antes ficavam clicáveis antes das parcelas chegarem.
 * - 29/12/2026: mancha cinza da home atrás do desenho (v182).
 * - 28/12/2026: número do lote de `lot_number`, como em imóveis; antes aparecia sempre "Lote 1" (v171).
 * - 27/12/2026: nota do "*" depois dos botões; skeleton com as caixas do tamanho das parcelas, sem encolher.
 * - 27/12/2026: carrossel de parcelas no lugar da grade, com total pago e tarifa da parcela escolhida.
 * - 27/12/2026: fontes maiores, prazo escolhido em azul degradê, "/mês", e a tarifa gravada pela financial-gateway (`fee_percent`).
 * - 27/12/2026: botões "Início" e "Consultar outras ofertas" no fim (o passo único não tinha saída), via `useVisitNavigation`.
 * - 27/12/2026: skeleton com a mesma estrutura e altura do quadro final, sem o texto de carregando (saiu o `useLoadingMessages`) e com a Parcela Padrão já maior; a tela não se desloca.
 * - 25/12/2026: caminho do arquivo corrigido e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { useEffect, useRef, useState } from "react";
import { Loader2, ExternalLink, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HOME_ROUTE } from "@/config/routes";
import { useVisitNavigation } from "@/features/financial-hub/core/hooks/useVisitNavigation";
import { useWizard } from "@/features/financial-hub/components/shared/WizardProvider";
import { callSimulation } from "@/features/financial-hub/core/services/gateway";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache"; 
import { CardWizardData } from "../card.types";
import { InstallmentOffer } from "../InstallmentOffer";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { defaultInstallment } from "@/features/financial-hub/simulations/simulation-rules";
import { useSafeCall } from "@/features/financial-hub/core/hooks/useSafeCall";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { ArtBlob } from "@/features/financial-hub/components/shared/ArtBlob";
import type { ConsentConfig, GatewayConsult, Offer } from "@/features/financial-hub/components/shared/types";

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

/** Lista de lotes que aceitam cartão: a mesma do botão "Cartão" da home. */
const OTHER_OFFERS_ROUTE = `/produtos/ofertas?flow=${encodeURIComponent("Cartão")}`;

/** Passo único do cartão: simula ao abrir e mostra as parcelas do lote. */
export function Step1Simulation() {
  // =========================================================================
  // 🤖 [LOCAL STATE ARCHITECTURE]: Gerenciamento de Ciclo de Vida e Estados
  // =========================================================================
  const { theme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";
  const [loading, setLoading] = useState(false);
  const { state, update } = useWizard<CardWizardData>();
  const { go, busy } = useVisitNavigation();

  const isSimulating = useRef(false);
  const hasAttempted = useRef(false);
  const { execute } = useSafeCall();

  const offerValue = state?.data?.offer?.offer_value;
  const simResult = state?.data?.simulationResult;
  const offer = state?.data?.offer;

  const prevOfferValueRef = useRef(offerValue);

  // Carregando: o skeleton fica no lugar do quadro até a simulação chegar
  const isLoadingUI = loading || !state?.data?.simulationResult;
  // Skeleton: os prazos da rota, com a Parcela Padrão já maior (como abre no quadro final); sem regra, 6 caixas e o maior prazo
  const skeletonTerms: number[] = state.data.rules?.installment_options?.length ? state.data.rules.installment_options : [1, 3, 6, 12, 15, 18];
  const skeletonDefault = defaultInstallment(skeletonTerms, state.data.rules?.default_installments);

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
  const loteSubIndex = offer?.lote_index || offer?.lote_numero || offer?.lot_number || "1";
  const offerDescText = offer?.offer_description ? offer.offer_description.replace(/[.,]+$/, "") : "";

  return (
    <div className="w-full max-w-lg mx-auto space-y-8 animate-in fade-in duration-500">
      <div className="bg-white dark:bg-neutral-950 space-y-6">
        
        {/* =========================================================================
         * 🤖 [PROGRESSIVE DISCLOSURE ARCHITECTURE]: Header Síncrono e Contexto da Oferta
         * ========================================================================= */}
        <div className="flex items-start gap-4">
          {/* Imagem totalmente solta sem nenhum box */}
          <div className="relative hidden sm:flex shrink-0 items-center justify-center w-20 h-20 -ml-6">
            <ArtBlob art="cartao" />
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
            // ESQUELETO: mesma estrutura e alturas do quadro final (InstallmentOffer `large` + OfertaEncontrada), só piscando,
            // sem texto. Nada muda de altura quando as parcelas chegam: a tela não se desloca.
            <div className="max-w-xl border border-neutral-300 bg-neutral-50 px-4 py-4 shadow-xs dark:border-neutral-700 dark:bg-neutral-900 animate-in fade-in duration-300">
              <div className="flex flex-col gap-5 overflow-hidden">
                <div className="mx-auto flex h-11 w-max items-center gap-1 sm:gap-2">
                  {skeletonTerms.map((term) => (
                    <div key={`skeleton-${term}`} className="flex h-11 w-11 shrink-0 items-center justify-center">
                      <div
                        className={`animate-pulse rounded-[4px] bg-neutral-200 dark:bg-neutral-700 ${
                          term === skeletonDefault ? "h-11 w-full" : "h-8 w-8"
                        }`}
                      />
                    </div>
                  ))}
                </div>
                <div className="text-center">
                  <div className="mt-1 flex h-8 items-center justify-center">
                    <div className="h-7 w-36 animate-pulse bg-neutral-200 dark:bg-neutral-700" />
                  </div>
                  <div className="mx-10 mt-5 grid grid-cols-2 divide-x divide-neutral-200 border-t border-neutral-200 pt-3 dark:divide-neutral-800 dark:border-neutral-800">
                    {[1, 2].map((i) => (
                      <div key={`skeleton-col-${i}`} className="flex flex-col items-center px-2">
                        {/* Mesma altura do rótulo (text-xs, 16 px) e do valor (text-base, 24 px) do quadro final */}
                        <div className="flex h-4 items-center"><div className="h-3 w-16 animate-pulse bg-neutral-200 dark:bg-neutral-700" /></div>
                        <div className="flex h-6 items-center"><div className="h-5 w-20 animate-pulse bg-neutral-200 dark:bg-neutral-700" /></div>
                      </div>
                    ))}
                  </div>
                </div>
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

        {/* Ações no fim do passo único, como no fim da Fandi: "Início" (estilo do "Voltar") e "Consultar outras ofertas"
            (mesma base do botão do WhatsApp da Fandi: h-12, borda 2 px, `flex-1`). Os dois gravam a visita e não dependem do histórico do navegador. */}
        {isLoadingUI ? (
          // ESQUELETO dos botões: mesmo lugar e tamanho ("Início" 36 px, "Consultar outras ofertas" 48 px), mesmo tom do
          // quadro acima. Os botões só aparecem com as parcelas; se a simulação falha, a tela inteira vira a de erro.
          <div aria-hidden="true" className="flex flex-col-reverse sm:flex-row items-center justify-between gap-4 pt-4 w-full">
            <div className="h-9 w-full sm:w-24 animate-pulse bg-neutral-200 dark:bg-neutral-700" />
            <div className="w-full sm:w-auto flex-1 flex justify-end">
              <div className="flex-1 h-12 animate-pulse bg-neutral-200 dark:bg-neutral-700" />
            </div>
          </div>
        ) : (
        <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-4 pt-4 w-full">
          <Button
            type="button"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => go(HOME_ROUTE, "card_home_click")}
            className="w-full sm:w-auto text-[#2246A7] hover:bg-[#E7F2FD] dark:hover:bg-neutral-800 hover:text-[#2246A7] transition-all rounded-none font-medium"
          >
            {busy === HOME_ROUTE ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowLeft className="mr-2 h-4 w-4" />}
            Início
          </Button>
          <div className="w-full sm:w-auto flex-1 flex justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={() => go(OTHER_OFFERS_ROUTE, "card_other_offers_click")}
              className="flex-1 h-12 border-2 border-[#2246A7] text-[#2246A7] hover:bg-[#2246A7] hover:text-white rounded-none font-medium tracking-wide transition-colors duration-150 shadow-none disabled:pointer-events-none disabled:opacity-50"
            >
              {busy === OTHER_OFFERS_ROUTE && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Consultar outras ofertas
            </Button>
          </div>
        </div>
        )}

        {/* Nota do "*" depois dos botões, como no passo de ofertas da FlowCredi */}
        <p className="text-[12px] text-neutral-400 dark:text-neutral-500 font-medium leading-relaxed">
          * Considera o valor do lance no momento da simulação, sem adicionar eventuais comissões ou outras taxas que
          também podem ser parceladas.
        </p>
      </div>
    </div>
  );
}