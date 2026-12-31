/**
 * @fileoverview Componente: Step1Simulation (Simulação / Partners)
 * @path src/features/financial-hub/components/products/financial/partner/steps/Step1Simulation.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO: STRICT THIN PAYLOAD & ZERO-RADIUS GOVERNANCE
 * =========================================================================
 * [MECÂNICA ARQUITETURAL]:
 * Este módulo implementa o padrão Zero-Trust / Strict Thin Payload. 
 * O envio de objetos inteiros de estado (`...state.data`) foi abolido para 
 * blindar a camada de rede contra poluição de UI. O componente extrai 
 * explicitamente os cursores de navegação da URL (`visit_id`, `visit_update_id`).
 *
 * [ATUALIZAÇÃO VISUAL - SIMETRIA COM VEÍCULOS]:
 * - Header atualizado para espelhar a estrutura com thumbnail (Progressive Disclosure).
 * - Substituição do branding roxo (`var(--brand-primary)`) pela escala `neutral-900`.
 * - Aplicação estrita da governança Zero-Radius (`rounded-none`) em todos os
 *   inputs, radios, botões e contêineres externos.
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 *
 * Etapa 1: o cliente escolhe o valor do lance, a entrada e as parcelas dentro das regras do produto e aceita os
 * consentimentos obrigatórios. Com a resposta da simulação, segue para a etapa 2.
 * Usado por: simulacao.manifest.ts. Chama callSimulation (financial-gateway); nenhuma RPC direta.
 *
 * Histórico:
 * - 28/12/2026: número do lote de `lot_number`, como em imóveis; antes aparecia sempre "Lote 1" (v171).
 * - 25/12/2026: caminho do arquivo corrigido e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { useState, useEffect, useRef, useMemo } from "react";
import { Loader2, ThumbsUp, ExternalLink } from "lucide-react";
import { useWizard } from "@/features/financial-hub/components/shared/WizardProvider";
import { DynamicConsents } from "@/features/financial-hub/components/layout/DynamicConsents";
import { SliderCustomizado } from "@/features/financial-hub/components/shared/SliderCustomizado";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { callSimulation } from "@/features/financial-hub/core/services/gateway";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { SimulacaoWizardData } from "../simulacao.types";
import { useSafeCall } from "@/features/financial-hub/core/hooks/useSafeCall";
import type { ConsentConfig, GatewayConsult, Offer } from "@/features/financial-hub/components/shared/types";

// =========================================================================
// 🤖 [UTILITY ARCHITECTURE]: Slugificação Segura para Ofertas sbX
// =========================================================================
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

export function Step1Simulation() {
  // =========================================================================
  // 🤖 [LOCAL STATE ARCHITECTURE]: Gerenciamento de Inputs e Ciclo de Vida
  // =========================================================================
  const [acceptedConsents, setAcceptedConsents] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [entradaFocused, setEntradaFocused] = useState(false); // controla o badge do slider de Entrada enquanto o input está em foco
  const { state, updateData, update } = useWizard<SimulacaoWizardData>();
  const [loadingMessage, setLoadingMessage] = useState("Consultando ofertas...");

  // Estados locais desacoplados para garantir fluidez total nos Sliders e Inputs
  const [localValorOferta, setlocalValorOferta] = useState(0);
  const [localPercentualEntrada, setLocalPercentualEntrada] = useState(0);
  const [localParcelas, setLocalParcelas] = useState<number | null>(null);

  // =========================================================================
  // 🤖 [UX ARCHITECTURE]: Roteiro de Loading Progressivo
  // =========================================================================
  useEffect(() => {
    const timers: NodeJS.Timeout[] = [];
    
    if (loading) {
      setLoadingMessage("Iniciando simulação...");
      
      timers.push(setTimeout(() => {
        setLoadingMessage("Enviando seus dados...");
      }, 4000));

      timers.push(setTimeout(() => {
        setLoadingMessage("Consultando condições...");
      }, 12000));

      timers.push(setTimeout(() => {
        setLoadingMessage("Buscando mais condições...");
      }, 24000));
      
      timers.push(setTimeout(() => {
        setLoadingMessage("Finalizando as consultas...");
      }, 35000));
    } else {
      timers.forEach(clearTimeout);
      setLoadingMessage("Consultando ofertas...");
    }

    return () => timers.forEach(clearTimeout);
  }, [loading]);

  // =========================================================================
  // 🤖 [RENDER GUARD ARCHITECTURE]: Proteção contra Regressões de Ciclo
  // =========================================================================
  const initializedOfferIdRef = useRef<unknown>(null);

  useEffect(() => {
    const currentOfferId = state?.data?.offer?.offer_id;
    
    if (currentOfferId && initializedOfferIdRef.current !== currentOfferId) {
      initializedOfferIdRef.current = currentOfferId;
      setlocalValorOferta(state.data.offer.offer_value ?? 0);
      setLocalPercentualEntrada(state.data.rules?.min_down_payment_percentage ?? 0);
      setLocalParcelas(state.data.rules?.default_installments ?? null);
    }
  }, [state?.data?.offer, state?.data?.rules]);

  // =========================================================================
  // 🤖 [COMPLIANCE ARCHITECTURE]: Validação Otimizada de Consentimentos
  // =========================================================================
  const areConsentsValid = useMemo(() => {
    const configs = state.data?.consent_configs || [];
    return configs
      .filter((opt: ConsentConfig) => opt.is_required)
      .every((opt: ConsentConfig) => acceptedConsents[opt.id] === true);
  }, [state.data?.consent_configs, acceptedConsents]);

  const isSimulating = useRef(false);
  const { execute } = useSafeCall();

  // =========================================================================
  // 🤖 [ZERO-TRUST HANDLER ARCHITECTURE]: Execução de Rede e Thin Payload
  // =========================================================================
  const handleSimular = async () => {
    if (loading || isSimulating.current) return;
    
    isSimulating.current = true;
    setLoading(true);

    try {
      // Extração cirúrgica de parâmetros temporais direto da URL (Zero-Trust)
      const urlParams = new URLSearchParams(window.location.search);
      const urlVisitId = urlParams.get("visit_id");
      const urlVisitUpdateId = urlParams.get("visit_update_id");

      // Montagem do Payload Estritamente "Thin"
      const payload = {
        action: "SIMULATE",
        visit_id: urlVisitId || state.data.visit_id,
        visit_update_id: urlVisitUpdateId || state.data.visit_update_id,
        offer_id: state.data.offer?.offer_id,
        product_id: state.data.product_id,
        simulation_details: {
          requested_value: localValorOferta,
          installments: localParcelas,
          down_payment_amount: (localValorOferta * localPercentualEntrada) / 100,
          down_payment_percentage: localPercentualEntrada,
          cet_rate: state.data.taxa || 0,
        },
        consents: state.data.consent_configs
          ?.filter((c: ConsentConfig) => acceptedConsents[c.id])
          .map((c: ConsentConfig) => ({
            consent_id: c.id,
            acceptedConsents: true,
            acceptedConsents_at: new Date().toISOString(),
            legal_text_snapshot: { template_text: c.template_text, links: c.links }
          }))
      };

      // Chamada segura via transportador de rede centralizado
      const result = await execute(() => callSimulation(payload));
      
      // Alimentação síncrona do Cache de RAM Fast Path
      if (result.state) {
        setFastPathState(result.state);
      }
      
      // Injeção da verdade absoluta do servidor e avanço de wizard step
      update({
        meta: {
          ...state.meta,
          step: 2,
        },
        data: {
          ...state.data,
          simulationResult: result,
          simulation_id: result.simulation_id,
          simulation_update_id: result.simulation_update_id,
          ...(result.state && {
            offer: result.state.offer,
            rules: result.state.rules,
            entity: result.state.entity,
          }),
        },
      });
    } catch (error: unknown) {
      console.error("[Erro na Simulação]:", error);
      
      // Disparo de evento global estruturado para o ErrorCountdown do layout
      window.dispatchEvent(new CustomEvent('app-error', { detail: error }));
    } finally {
      setLoading(false);
      isSimulating.current = false;
    }
  };

  // =========================================================================
  // 🤖 [GUARD RAIL ARCHITECTURE]: Bailout de Estado Nulo / Vazio
  // =========================================================================
  if (!state?.data || Object.keys(state.data).length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <span className="text-neutral-400 dark:text-neutral-500">Carregando...</span>
      </div>
    );
  }

  const { rules, consent_configs, offer } = state.data;
  
  // Cálculo seguro do teto máximo de financiamento com fallback defensivo
  const tetoMaximo = 
    offer?.vehicle_details?.fipe_value ?? 
    ((offer?.offer_value || 0) * (1 + (rules?.max_offer_cap_percent ?? 20) / 100));

  const loteSubIndex = offer?.lote_index || offer?.lote_numero || offer?.lot_number || "1";
  const offerDescText = offer?.offer_description ? offer.offer_description.replace(/[.,]+$/, "") : "";

  return (
    <div className="w-full space-y-8 animate-in fade-in duration-500 max-w-xl mx-auto lg:mx-0">
      <div className="bg-white dark:bg-neutral-950 space-y-6">
        
        {/* =========================================================================
         * 🤖 [PROGRESSIVE DISCLOSURE ARCHITECTURE]: Header Síncrono da Oferta
         * ========================================================================= */}
        <div className="flex items-start gap-4">
          
          {/* Box Zero-Radius mantendo o ÍCONE ORIGINAL do Partner */}
          <div className="hidden sm:flex shrink-0 items-center justify-center w-20 h-20 bg-neutral-100 dark:bg-neutral-800 rounded-none border border-neutral-200 dark:border-neutral-800">
            <ThumbsUp className="h-8 w-8 text-neutral-900 dark:text-neutral-100" />
          </div>

          <div className="space-y-0.5 flex-1 w-0 min-w-0">
            {/* CORREÇÃO APLICADA: clamp desce a 14px no mobile, font-black mantido, truncate e w-full block preservados para forçar linha única */}
            <h3 className="text-[clamp(14px,3.5vw,20px)] sm:text-2xl font-black text-neutral-900 dark:text-neutral-100 uppercase tracking-tight leading-snug truncate w-full block">
              Simule seu financiamento
            </h3>

            <p className="text-[clamp(10px,3vw,12px)] sm:text-xs text-neutral-600 dark:text-neutral-400 truncate pt-0.5 w-full block">
              {offerDescText}
            </p>

            <div className="flex items-center pt-0.5">
              <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
                Lote {loteSubIndex} • <strong className="text-neutral-900 dark:text-neutral-100 font-bold mr-2">{BRL(localValorOferta)}</strong>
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
         * 🤖 [ZERO-TRUST INPUTS & SLIDER CONTROLS]: Container de Simulação
         * ========================================================================= */}
        <div className="bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-none p-4 sm:p-7 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 sm:gap-x-8 gap-y-4">

            {/* Controle do Valor do Lance */}
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-neutral-900 dark:text-neutral-100 uppercase tracking-wider font-sans">Valor do lance</Label>
              <Input 
                disabled={loading}
                value={BRL(localValorOferta)} 
                onChange={(e) => {
                  if (loading) return;
                  const rawValue = Number(e.target.value.replace(/\D/g, "")) / 100;
                  setlocalValorOferta(rawValue);
                  updateData({ valorOferta: rawValue });
                }}
                className={`h-10 rounded-none bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-brand-accent font-semibold disabled:bg-neutral-100 dark:disabled:bg-neutral-900 disabled:text-neutral-500 dark:disabled:text-neutral-600 disabled:!cursor-wait ${loading ? "!cursor-wait" : "cursor-text"}`} 
              />
              <div className="pt-1 px-1">
                <SliderCustomizado 
                  value={localValorOferta}
                  onValueChange={(v: number) => {
                    if (loading) return;
                    setlocalValorOferta(v);
                  }}
                  onValueCommit={(v: number) => {
                    if (loading) return;
                    updateData({ valorOferta: v });
                  }}
                  min={offer?.offer_value} 
                  max={tetoMaximo} 
                  step={100}
                  isCurrency={true}
                  disabled={loading}
                />
              </div>
            </div>

            {/* Controle da Entrada */}
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-neutral-900 dark:text-neutral-100 uppercase tracking-wider font-sans">Entrada</Label>
              <Input 
                disabled={loading}
                value={BRL((localValorOferta * localPercentualEntrada) / 100)} 
                onChange={(e) => {
                  if (loading) return;
                  const rawValue = Number(e.target.value.replace(/\D/g, "")) / 100;
                  const newPerc = localValorOferta > 0 ? (rawValue / localValorOferta) * 100 : 0;
                  setLocalPercentualEntrada(newPerc);
                  updateData({ valorEntrada: rawValue });
                }}
                onFocus={() => setEntradaFocused(true)}
                onBlur={() => setEntradaFocused(false)}
                className={`h-10 rounded-none bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-brand-accent font-semibold disabled:bg-neutral-100 dark:disabled:bg-neutral-900 disabled:text-neutral-500 dark:disabled:text-neutral-600 disabled:!cursor-wait ${loading ? "!cursor-wait" : "cursor-text"}`} 
              />
              <div className="pt-1 px-1">
                <SliderCustomizado 
                  value={localPercentualEntrada}
                  onValueChange={(perc: number) => {
                    if (loading) return;
                    setLocalPercentualEntrada(perc);
                  }}
                  onValueCommit={(perc: number) => {
                    if (loading) return;
                    updateData({ valorEntrada: (localValorOferta * perc) / 100 });
                  }}
                  min={rules?.min_down_payment_percentage} 
                  max={rules?.max_down_payment_percentage} 
                  step={1}
                  disabled={loading}
                  active={entradaFocused}
                />
              </div>
            </div>
          </div>

          {/* Seleção de Parcelas */}
          <div className="space-y-3">
            <Label className="text-[11px] font-medium text-neutral-900 dark:text-neutral-100 uppercase tracking-wider font-sans">Parcelas</Label>
            <RadioGroup
              disabled={loading}
              value={localParcelas ? String(localParcelas) : ""}
              onValueChange={(v) => { 
                if (loading) return;
                const val = Number(v);
                setLocalParcelas(val);
              }}
              className="flex flex-wrap gap-2"
            >
              {(state.data?.rules?.installment_options || []).map((p: number) => {
                const isSelected = localParcelas === p;
                return (
                  <div key={p} className="flex-1">
                    <RadioGroupItem value={String(p)} id={`p-${p}`} className="peer sr-only" disabled={loading} />
                    <Label 
                      htmlFor={`p-${p}`} 
                      className={`flex items-center justify-center p-2 border rounded-none transition-all shadow-xs ${
                        isSelected
                          ? "border-[#2246A7] bg-white dark:bg-brand-accent-muted"
                          : "border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700"
                      } ${loading ? "!cursor-wait opacity-50" : "cursor-pointer"}`}
                    >
                      <span className={`font-bold text-xs ${isSelected ? "text-brand-accent" : "text-brand-accent/60"}`}>{p}x</span>
                    </Label>
                  </div>
                );
              })}
            </RadioGroup>
          </div>
        </div>
        
        {/* =========================================================================
         * 🤖 [CONSENTS ARCHITECTURE]: Módulo Dinâmico de Termos Legais
         * ========================================================================= */}
        <div className={`transition-opacity duration-200 pt-1 ${loading ? "pointer-events-none opacity-50" : "opacity-100"}`}>
          <DynamicConsents 
            configs={consent_configs} 
            value={acceptedConsents} 
            onChange={setAcceptedConsents} 
          />
        </div>

        {/* =========================================================================
         * 🤖 [ACTION ARCHITECTURE]: Botão de Disparo com Estados de Loading
         * ========================================================================= */}
        <Button 
          type="button"
          onClick={handleSimular} 
          disabled={!areConsentsValid || !localParcelas || loading}
          className="w-full h-12 rounded-none text-white shadow-xs transition-all active:scale-[0.98] cta-gradient disabled:opacity-50 disabled:!cursor-wait flex items-center justify-center gap-2 mt-1"
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2 animate-pulse">
              <Loader2 className="h-4 w-4 animate-spin" /> {loadingMessage}
            </span>
          ) : (
            "Simular financiamento"
          )}
        </Button>
      </div>
    </div>
  );
}