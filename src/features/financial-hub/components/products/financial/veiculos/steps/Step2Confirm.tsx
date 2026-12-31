/**
 * @fileoverview Componente: Step2Confirm (Financiamento de Veículos)
 * @path src/features/financial-hub/components/products/financial/veiculos/steps/Step2Confirm.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO: ZERO-RADIUS GOVERNANCE & ARCHITECTURAL MECHANICS
 * =========================================================================
 * [MECÂNICA ARQUITETURAL]:
 * - PROPÓSITO: Exibir o resultado final da simulação (aprovado/recusado/análise).
 *   Atua como o segundo e último passo da jornada de Partners/Simulação.
 * - INTEGRAÇÃO: Consome o estado final do `WizardProvider`.
 * 
 * [ATUALIZAÇÃO VISUAL - SIMETRIA COM VEÍCULOS]:
 * - Header atualizado para espelhar a estrutura com thumbnail (Progressive Disclosure).
 * - Estado de recusa redesenhado usando a arte padronizada em escala de cinza 
 *   (financiamentocreditonegada.webp) ao invés do ícone vermelho.
 * - Substituição do branding roxo e de cores vivas pela escala `neutral-900`.
 * - Aplicação estrita da governança Zero-Radius (`rounded-none`) no card 
 *   de oferta e nos alertas.
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 *
 * São dois resultados na tela: pré-aprovado (status PRE_APROVADO) mostra entrada, parcelas, CET e o botão de WhatsApp;
 * qualquer outro status mostra a tela de recusa. Para PJ o texto fala em referência de preço.
 * Usado por: veiculos.manifest.ts.
 *
 * Histórico:
 * - 29/12/2026: a taxa da Fandi aparece como CET, que é o que ela é, e com vírgula; antes, "Taxa de juros" (v200).
 * - 29/12/2026: mancha cinza da home atrás do desenho (v182).
 * - 28/12/2026: número do lote de `lot_number`, como em imóveis; antes aparecia sempre "Lote 1" (v171).
 * - 27/12/2026: nota do "*" depois dos botões. Texto igual.
 * - 25/12/2026: caminho e nome da jornada corrigidos no cabeçalho (v114). Nada muda no funcionamento.
 */

import { useWizard } from "@/features/financial-hub/components/shared/WizardProvider";
import { Button } from "@/components/ui/button";
import { ButtonWhatsApp } from "@/features/financial-hub/components/layout/ButtonWhatsApp";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { BRL, formatPercent } from "@/features/financial-hub/components/shared/formatters";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { ArtBlob } from "@/features/financial-hub/components/shared/ArtBlob";
import { STATUS } from "@/features/financial-hub/components/shared/types";
import type { ConsentConfig, GatewayConsult, Offer } from "@/features/financial-hub/components/shared/types";
import type { VeiculosWizardData } from "../veiculos.types";

// =========================================================================
// 🤖 [UTILITY ARCHITECTURE]: Slugificação Segura para Ofertas sbX
// =========================================================================
/** Endereço do lote no site da Superbid; sem o id do lote, "#". */
const getSuperbidUrl = (offerData: Partial<Offer> | undefined) => {
  if (!offerData?.offer_id) return "#";
  const slug = (offerData.offer_description || "")
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `https://www.superbid.net/oferta/${slug}-${offerData.offer_id}`;
};

/** Passo final do financiamento de veículos: pré-aprovado, com os valores e o WhatsApp, ou a tela de recusa. */
export function Step2Confirm() {
  // =========================================================================
  // 🤖 [LOCAL STATE ARCHITECTURE]: Consumo de Estado do Wizard
  // =========================================================================
  const { theme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";
  const { state, back } = useWizard<VeiculosWizardData>();
  const result = state.data.simulationResult;
  const isApproved = result?.status_id === STATUS.PRE_APROVADO; // Fandi: Pré-análise · Pré-aprovado
  const mainConsult = result?.consults?.[0];
  
  // Extraindo a config para verificar o WhatsApp
  const config = state.data?.integration_details;
  const whatsappContact = config?.urlWhatsApp || config?.whatsapp_number;

  // Validação do tipo de pessoa PJ via entity_type do payload
  const isPJ = state.data?.entity_type === "PJ";

  // Dados do lote obtidos do estado para manter o padrão visual do Step 1
  const offer = state.data?.offer;
  
  // Atributos ajustados do lote e valor
  const loteSubIndex = offer?.lote_index || offer?.lote_numero || offer?.lot_number || "1";
  const offerDescText = offer?.offer_description ? offer.offer_description.replace(/[.,]+$/, "") : "";
  
  const valorOferta = offer?.offer_value || 0;
  
  // PEGANDO OS VALORES EXATOS DO RETORNO DA API (Entrada + Valor Financiado)
  const valorEntradaAPI = 
    mainConsult?.down_payment_amount ?? 
    state.data?.valorEntrada ?? 
    0;

  const valorFinanciadoAPI = 
    mainConsult?.financed_amount ?? 
    0;

  return (
    <div className="w-full max-w-lg mx-auto space-y-10 animate-in fade-in duration-500">
      <div className="bg-white dark:bg-neutral-950 space-y-6">
        
        {isApproved ? (
          <>
            {/* =========================================================================
             * 🤖 [PROGRESSIVE DISCLOSURE ARCHITECTURE]: Header Síncrono e Contexto
             * ========================================================================= */}
            <div className="flex items-start gap-4">
              
              {/* Box com a Ilustração Fixa - Simetria 1:1 com o Step 1 */}
              <div className="relative hidden sm:flex shrink-0 items-center justify-center w-20 h-20">
                <ArtBlob art="financiamentoveiculos" />
                <img
                  src={nightMode ? "/assets/home/financiamentoveiculossimulacao-dark-240.webp" : "/assets/home/financiamentoveiculossimulacao-240.webp"}
                  alt="Veículos"
                  className="w-full h-full object-contain relative"
                />
              </div>
              
              <div className="space-y-0.5 flex-1 w-0 min-w-0">
                {/* Fonte cai para 14px no mobile, peso black, linha única forçada */}
                <h3 className="text-[clamp(14px,3.5vw,20px)] sm:text-2xl font-black text-neutral-900 dark:text-neutral-100 uppercase tracking-tight leading-snug truncate w-full block">
                  {isPJ ? "Referência de preço encontrada" : "Oferta encontrada"}
                </h3>
                
                {/* Descrição do item */}
                <p className="text-[clamp(10px,3vw,12px)] sm:text-xs text-neutral-600 dark:text-neutral-400 truncate pt-0.5 w-full block">
                  {offerDescText}
                </p>

                {/* Lote e valor com destaque + Link Externo Padronizado */}
                <div className="flex items-center pt-0.5">
                  <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
                    Lote {loteSubIndex} • <strong className="text-neutral-900 dark:text-neutral-100 font-bold mr-2">{BRL(valorOferta)}</strong>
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
             * 🤖 [RESULT DISPLAY ARCHITECTURE]: Box da Oferta em bg-neutral-50
             * ========================================================================= */}
            <div className="bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-none p-6 sm:p-8 space-y-3 overflow-hidden">
              <p className="text-neutral-600 dark:text-neutral-400 text-[11px] sm:text-sm font-medium mb-1 leading-tight w-full">
                {valorEntradaAPI > 0 ? (
                  <>
                    ent. <span className="text-[0.85em]">R$</span> {BRL(valorEntradaAPI).replace("R$", "").trim()} +{" "}
                  </>
                ) : (
                  <>sem entrada +{" "}</>
                )}
                <span className="text-[0.85em]">R$</span> {BRL(valorFinanciadoAPI).replace("R$", "").trim()} em
              </p>
              
              {/* CONTAINER EM UMA ÚNICA LINHA - PROIBIDO QUEBRAR (flex-nowrap) */}
              <div className="flex flex-nowrap items-baseline gap-1.5 sm:gap-2 w-full whitespace-nowrap">
                
                {/* Multiplicador padronizado */}
                <span 
                  className="font-medium text-neutral-500 dark:text-neutral-400 shrink-0" 
                  style={{ fontSize: "clamp(1.2rem, 5.5vw, 1.5rem)" }}
                >
                  {mainConsult?.installments}x
                </span>
                
                {/* Valor Principal */}
                <span 
                  className="font-bold text-[#2246A7] tracking-tight shrink-0 flex items-baseline gap-0.5"
                  style={{ fontSize: "clamp(1.6rem, 7vw, 2.25rem)" }}
                >
                  <span className="text-[0.75em] font-bold">R$</span>
                  <span>{BRL(mainConsult?.installment_value || 0).replace("R$", "").trim()}</span>
                </span>

                {/* Sufixo (/mês) */}
                <span 
                  className="text-neutral-400 dark:text-neutral-500 font-medium shrink-0"
                  style={{ fontSize: "clamp(0.7rem, 3vw, 0.875rem)" }}
                >
                  /mês*
                </span>
              </div>

              <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                CET de <span className="font-bold text-neutral-900 dark:text-neutral-100">{formatPercent(mainConsult?.cet_rate || 0)}</span> a.m.
              </div>
            </div>

            {/* =========================================================================
             * 🤖 [ACTION ARCHITECTURE]: Botões de Navegação com Governança Zero-Radius
             * ========================================================================= */}
            <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-4 pt-4 w-full">
              <Button 
                variant="ghost" 
                onClick={back}
                className="w-full sm:w-auto text-[#2246A7] hover:bg-[#E7F2FD] dark:hover:bg-neutral-800 hover:text-[#2246A7] transition-all rounded-none font-medium"
              >
                <ArrowLeft className="mr-2 h-4 w-4" /> 
                Voltar
              </Button>
              
              <div className="w-full sm:w-auto flex-1 flex justify-end">
                <ButtonWhatsApp 
                  variant="button"
                  config={state.data?.integration_details} 
                  data={state.data} 
                  className="border-[#2246A7] text-[#2246A7] hover:bg-[#2246A7] hover:text-white"
                />
              </div>
            </div>

            {/* Disclaimer: depois dos botões, como no passo de ofertas da FlowCredi */}
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 font-medium leading-relaxed">
              {isPJ
                ? "*O valor de parcela é baseado em taxas de referência para financiamentos com nosso parceiro e não representa garantia de aprovação. Fale com nossos especialistas para seguirmos com a análise de crédito e buscarmos as melhores condições para você financiar essa oferta."
                : "*As condições apresentadas não são garantia de aprovação. Fale com nossos especialistas para seguirmos com a análise da sua linha de crédito."}
            </p>
          </>
        ) : (
          /* =========================================================================
           * 🤖 [ERROR / FALLBACK STATE]: Estado de Recusa Simétrico a Veículos
           * ========================================================================= */
          <div className="text-center py-8 space-y-6 flex flex-col items-center">
            
            <div className="relative w-36 h-36 flex items-center justify-center">
              <ArtBlob art="financiamentoveiculos" />
              <img
                src={nightMode ? "/assets/home/financiamentocreditonegada-dark-320.webp" : "/assets/home/financiamentocreditonegada-320.webp"}
                alt="Nenhuma oferta disponível"
                className="w-full h-full object-contain relative"
              />
            </div>

            <div className="space-y-2 max-w-xs mx-auto">
              <h3 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">Nenhuma oferta disponível</h3>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                No momento não encontramos condições para os dados informados.
              </p>
            </div>

            <div className="bg-neutral-50 dark:bg-neutral-900 px-4 py-2 border border-neutral-200 dark:border-neutral-800 rounded-none">
              <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                Sugestão: Tente aumentar a entrada.
              </p>
            </div>

            <Button 
              variant="ghost" 
              onClick={back}
              className="text-[#2246A7] hover:bg-[#E7F2FD] dark:hover:bg-neutral-800 hover:text-[#2246A7] transition-all rounded-none font-medium"
            >
              <ArrowLeft className="mr-2 h-4 w-4" /> Simular novamente
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}