/**
 * @fileoverview Manifesto de Navegação: Simulação
 * @path src/features/financial-hub/components/products/financial/partner/simulacao.manifest.ts
 *
 * Diz quais são as etapas da jornada de Simulação e a proporção das colunas: 1 Step1Simulation, 2 Step2Confirm.
 * Usado por: src/routes/financiamentos.simulacao.lazy.tsx.
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo corrigido e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { WizardManifest } from "@/features/financial-hub/components/shared/manifest.types";
import { Step1Simulation } from "./steps/Step1Simulation";
import { Step2Confirm } from "./steps/Step2Confirm";

export const SimulacaoManifest: WizardManifest = {
  meta: {
    showProgress: false,
    layout: {
      gridTemplate: "lg:grid-cols-[1fr_1.2fr]" // Proporção entre OfferPanel e Steps
    },
    steps: {
      1: { 
        label: "Simulação",
        title: "Simulação", 
        description: "Configure os valores da sua solicitação." 
      },
      2: { 
        label: "Confirmação",
        title: "Resultado", 
        description: "Veja as condições disponíveis." 
      },
    }
  },
  steps: {
    1: Step1Simulation,
    2: Step2Confirm,
  }
};