/**
 * @fileoverview Rota: /seguros/auto
 * @path src/routes/seguros.auto.lazy.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: STATELESS WIZARD & DATA INJECTION
 * =========================================================================
 * Ponto de entrada estrutural para a jornada de Seguro Auto.
 * Este componente atua como um "Palco Oco" (Dumb Component), delegando
 * toda a regra de negócio para a injeção do Orquestrador via Contexto.
 * 
 * [MECÂNICA ARQUITETURAL]:
 * 1. {Global State Hydration}: Consome `simData` hidratado pelo Guardião 
 *    Pai (`seguros.lazy.tsx`), garantindo zero roundtrips na API local.
 * 2. {Engine Ignition}: Envolve o contexto no `WizardProvider` injetando
 *    `initialData` como base imutável da jornada.
 * 3. {Dynamic Rendering}: Utiliza o `BaseWizardLayout` pareado com o 
 *    `SeguroAutoManifest` (JSON-driven UX) para montar as telas dinamicamente,
 *    eliminando a necessidade de dezenas de componentes específicos no DOM.
 * 4. {Anti-Shift Container}: O `StepLayout` isola a renderização em um palco
 *    estável, prevenindo Cumulative Layout Shift (CLS) durante a navegação.
 * 
 * [ATUALIZAÇÃO DE CONFORMIDADE]:
 * - Remoção do `bg-white` injetado na `<section>` que quebrava o fluxo de
 *   transparência e background do Guardião Pai.
 * - Injeção da wrapper `.dark w-full` no componente `<HowItWorks />` para 
 *   garantir o contraste correto na cauda da página, mantendo a simetria 
 *   arquitetural absoluta com as rotas de Financiamentos.
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo corrigido no cabeçalho (v114). Nada muda no funcionamento.
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useEffect } from "react"; // ✨ FIX: Import adicionado

// Motor Genérico (Infraestrutura)
import { WizardProvider } from "@/features/financial-hub/components/shared/WizardProvider";
import { StepLayout } from "@/features/financial-hub/components/shared/StepLayout";
import { FinancialHubDataInjector } from "@/features/financial-hub/components/layout/FinancialHubDataInjector";
import { BaseWizardLayout } from "@/features/financial-hub/components/layout/BaseWizardLayout";

// Domínio (Específico da jornada Seguro Auto)
import { HowItWorks } from "@/features/financial-hub/components/products/insurance/auto/HowItWorks";
import { SeguroAutoManifest } from "@/features/financial-hub/components/products/insurance/auto/seguro-auto.manifest";

// Hook de Contexto (Motor de Dados)
import { useProductConsult } from "@/features/financial-hub/core/contexts/FinancialHubContext";

export const Route = createLazyFileRoute("/seguros/auto")({
  component: SeguroAutoConsultPage,
});

function SeguroAutoConsultPage() {
  // 1. [RESGATE]: Consome os dados PII e do Carrinho providos pelo Guardião Pai
  const simData = useProductConsult();

  // =========================================================================
  // ✨ FIX: O INTERRUPTOR DA CORTINA (ZERO-FLICKER)
  // =========================================================================
  // Assim que a tela possui dados e a árvore do DOM nasce invisível,
  // avisamos o Layout Pai para abrir a cortina e cancelar o timeout de 10s.
  const setIsOrchestratorHydrating = simData?.setIsOrchestratorHydrating;
  useEffect(() => {
    if (setIsOrchestratorHydrating) {
      const timer = setTimeout(() => setIsOrchestratorHydrating(false), 50);
      return () => clearTimeout(timer);
    }
  }, [setIsOrchestratorHydrating]);
  // =========================================================================

  // Guard Clause Estrito: Se a entidade não foi hidratada, aborta a montagem
  // (depois dos hooks, para manter a ordem de hooks estável entre renders).
  if (!simData?.entity) return null;

  return (
    <>
      <section id="simulacao" className="relative -mt-8 pb-12 px-4 w-full flex justify-center overflow-hidden">
        <main className="relative z-10 w-full max-w-6xl">
          {/* 2. [MOTOR]: Inicializa a máquina de estados local do formulário */}
          <WizardProvider initialData={simData?.entity || {}}>
            
            {/* 3. [INJEÇÃO]: Anexa o contexto temporal (visit_update_id) ao Wizard */}
            <FinancialHubDataInjector>
            
              {/* 4. [RENDERIZAÇÃO]: Palco anti-CLS com Engine JSON-driven */}
              <StepLayout>
                <BaseWizardLayout manifest={SeguroAutoManifest} />
              </StepLayout>

            </FinancialHubDataInjector>
            
          </WizardProvider>
        </main>
      </section>

      {/* 5. [SUPORTE]: Seção estática de educação do consumidor — HowItWorks agora responde ao tema global (claro/escuro) via seu próprio mapeamento invertido; wrapper .dark local removido */}
      <div className="w-full" id="como-funciona">
        <HowItWorks />
      </div>
    </>
  );
}