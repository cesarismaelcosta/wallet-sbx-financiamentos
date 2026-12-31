/**
 * @fileoverview Manifestos da Jornada de Car Equity (FlowCredi)
 * @path src/features/financial-hub/components/products/credit/auto-equity/auto-equity.manifest.ts
 *
 * A rota escolhe o manifesto por rules.show_offers_step (offersStepOn, auto-equity.types.ts):
 * - AutoEquityManifest (etapa de ofertas desligada, show_offers_step = false): 1. Seu veículo · 2. Sua renda
 *   · 3. Seu crédito · 4. Seus dados e autorizações (envio do processo CGA) · 5. Solicitação enviada (fora da régua).
 * - AutoEquityOffersManifest (padrão): 1. Seu veículo · 2. Sua renda · 3. Seu crédito (simulação CGA)
 *   · 4. Ofertas (FlowOffersStep) · 5. Seus dados e autorizações · 6. Solicitação enviada.
 * Os passos avançam e voltam de um em um (step + 1 / back), por isso servem nos dois manifestos.
 * [21/12/2026] Etapa de ofertas configurável e desligada por padrão: no teste em homol o simulador CGA
 * devolveu também Crédito Pessoal e Cheque Especial, e nenhuma condição veio com as parcelas.
 * [28/12/2026] Ligada por padrão, só com o CGA (rules.visible_bank_conditions), como a FlowCredi orientou (v167).
 * [28/12/2026] Renda antes do crédito, nos dois manifestos: depois do preço só falta "Seus dados", como no Home Equity (v172).
 */

import { WizardManifest } from "@/features/financial-hub/components/shared/manifest.types";
import { Step1Vehicle } from "./steps/Step1Vehicle";
import { Step2Income } from "./steps/Step2Income";
import { Step3Credit } from "./steps/Step3Credit";
import { Step4Offers } from "./steps/Step4Offers";
import { Step5PersonalData } from "./steps/Step5PersonalData";
import { Step6Confirm } from "./steps/Step6Confirm";

// Textos de cada passo (os mesmos nos dois manifestos)
const VEHICLE = {
  label: "Seu veículo",
  title: "Dados do veículo em garantia",
  description: "Informe os dados do veículo. O valor do crédito é calculado a partir dele.",
};
const CREDIT = {
  label: "Seu crédito",
  title: "Quanto você precisa",
  description: "Escolha o valor, as parcelas e o motivo do crédito.",
};
const OFFERS = {
  label: "Ofertas",
  title: "Ofertas disponíveis",
  description: "", // frase com o valor e o prazo é montada no próprio FlowOffersStep
};
const INCOME = {
  label: "Sua renda",
  title: "Sua renda e ocupação",
  description: "Essas informações ajudam a buscar a melhor condição para você.",
};
const PERSONAL = {
  label: "Seus dados",
  title: "Seus dados e autorizações",
  description: "Confira seus dados e autorize o envio da solicitação.",
};
// Passo de conclusão fora da régua (sem label)
const DONE = { title: "Solicitação enviada", description: "" };

const layout = { gridTemplate: "lg:grid-cols-[1fr_1.2fr]" };

/** Etapa de ofertas desligada (rules.show_offers_step = false). */
export const AutoEquityManifest: WizardManifest = {
  meta: {
    showProgress: true,
    layout,
    steps: { 1: VEHICLE, 2: INCOME, 3: CREDIT, 4: PERSONAL, 5: DONE },
  },
  steps: {
    1: Step1Vehicle,
    2: Step2Income,
    3: Step3Credit,
    4: Step5PersonalData,
    5: Step6Confirm,
  },
};

/** Padrão: com a etapa de ofertas. */
export const AutoEquityOffersManifest: WizardManifest = {
  meta: {
    showProgress: true,
    layout,
    steps: { 1: VEHICLE, 2: INCOME, 3: CREDIT, 4: OFFERS, 5: PERSONAL, 6: DONE },
  },
  steps: {
    1: Step1Vehicle,
    2: Step2Income,
    3: Step3Credit,
    4: Step4Offers,
    5: Step5PersonalData,
    6: Step6Confirm,
  },
};
