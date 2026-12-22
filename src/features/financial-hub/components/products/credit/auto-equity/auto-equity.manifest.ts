/**
 * @fileoverview Manifesto da Jornada de Car Equity (FlowCredi)
 * @path src/features/financial-hub/components/products/credit/auto-equity/auto-equity.manifest.ts
 *
 * 1. Seu veículo · 2. Seu crédito (simulação CGA) · 3. Ofertas (FlowOffersStep) · 4. Sua renda
 * · 5. Seus dados e autorizações (envio do processo CGA) · 6. Solicitação enviada (fora da régua).
 * [21/12/2026] Antes não havia simulação: o simulador da FlowCredi aceita tipoCredito "CGA".
 */

import { WizardManifest } from "@/features/financial-hub/components/shared/manifest.types";
import { Step1Vehicle } from "./steps/Step1Vehicle";
import { Step2Credit } from "./steps/Step2Credit";
import { Step3Offers } from "./steps/Step3Offers";
import { Step4Income } from "./steps/Step4Income";
import { Step5PersonalData } from "./steps/Step5PersonalData";
import { Step6Confirm } from "./steps/Step6Confirm";

export const AutoEquityManifest: WizardManifest = {
  meta: {
    showProgress: true,
    layout: {
      gridTemplate: "lg:grid-cols-[1fr_1.2fr]",
    },
    steps: {
      1: {
        label: "Seu veículo",
        title: "Dados do veículo em garantia",
        description: "Informe os dados do veículo. O valor do crédito é calculado a partir dele.",
      },
      2: {
        label: "Seu crédito",
        title: "Quanto você precisa",
        description: "Escolha o valor, as parcelas e o motivo do crédito.",
      },
      3: {
        label: "Ofertas",
        title: "Ofertas disponíveis",
        description: "", // frase com o valor e o prazo é montada no próprio FlowOffersStep
      },
      4: {
        label: "Sua renda",
        title: "Sua renda e ocupação",
        description: "Essas informações ajudam a buscar a melhor condição para você.",
      },
      5: {
        label: "Seus dados",
        title: "Seus dados e autorizações",
        description: "Confira seus dados e autorize o envio da solicitação.",
      },
      6: {
        // Passo de conclusão fora da régua (sem label)
        title: "Solicitação enviada",
        description: "",
      },
    },
  },
  steps: {
    1: Step1Vehicle,
    2: Step2Credit,
    3: Step3Offers,
    4: Step4Income,
    5: Step5PersonalData,
    6: Step6Confirm,
  },
};
