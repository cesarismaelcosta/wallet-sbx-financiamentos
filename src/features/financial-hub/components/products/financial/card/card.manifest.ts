/**
 * @fileoverview Manifest da Jornada de Cartão
 * @path src/features/financial-hub/components/products/financial/card/card.manifest.ts
 *
 * Diz quais são as etapas da jornada de Cartão e a proporção das colunas. Só tem uma etapa: Step1Simulation.
 * Usado por: src/routes/parcelamento.cartao.lazy.tsx.
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo corrigido e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { WizardManifest } from "@/features/financial-hub/components/shared/manifest.types";
import { Step1Simulation } from "@/features/financial-hub/components/products/financial/card/steps/Step1Simulation";

export const CardManifest: WizardManifest = {
  meta: {
    showProgress: false, 
    layout: {
      gridTemplate: "lg:grid-cols-[1fr_1.2fr]" // Proporção entre OfferPanel e Steps
    },
    steps: {
      1: { 
        title: "Simulação de Cartão", 
        description: "Configure os detalhes da sua solicitação de cartão." 
      },
    }
  },
  steps: {
    1: Step1Simulation,
  }
};