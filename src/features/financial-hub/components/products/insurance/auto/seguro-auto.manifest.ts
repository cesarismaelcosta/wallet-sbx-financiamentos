/**
 * @fileoverview Manifesto de Navegação: Seguro Auto
 * @path src/features/financial-hub/components/products/insurance/auto/seguro-auto.manifest.ts
 * * * PROPÓSITO:
 * Centralizar a definição da jornada, garantindo que o WizardHeader 
 * e o WizardEngine consumam a mesma fonte de dados.
 * * * ESTRUTURA:
 * - meta.steps: Dicionário para o cabeçalho (Visual).
 * - steps: Dicionário para o motor de renderização (Funcional).
 *
 * Só tem uma etapa: Step1PartnersPanel.
 * Usado por: src/routes/seguros.auto.lazy.tsx.
 *
 * Histórico:
 * - 25/12/2026: caminho e nome da jornada corrigidos no cabeçalho (v114). Nada muda no funcionamento.
 */

import { Step1PartnersPanel } from "./steps/Step1PartnersPanel";

export const SeguroAutoManifest = {
  meta: {
    showProgress: false,
    layout: {
      gridTemplate: "lg:grid-cols-[1fr_1.2fr]" // Proporção OfferPanel e Steps
    },
    steps: {
      1: { 
        label: "Parceiros", 
        title: "Seguro Auto", 
        description: "Escolha o parceiro ideal." 
      }
    }
  },
  steps: {
    1: Step1PartnersPanel,
  }
};