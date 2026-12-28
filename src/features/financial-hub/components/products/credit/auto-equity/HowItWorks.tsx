/**
 * @fileoverview Componente: HowItWorks (Auto Equity)
 * @path src/features/financial-hub/components/products/credit/auto-equity/HowItWorks.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-RADIUS, CLEAN ICONS & DARK INSTITUTIONAL
 * =========================================================================
 * Exibe o fluxo da jornada em 4 passos claros, utilizando ícones e descrições 
 * para reduzir a ansiedade do utilizador e esclarecer o processo.
 * 
 * [MECÂNICA ARQUITETURAL]:
 * 1. {Zero-Radius Strict Governance}: Eliminação total de arredondamentos (`rounded-none`).
 * 2. {Solid Black Region}: Fundo preto institucional explícito (`bg-[#1D1D1B] dark:bg-neutral-50`) com 
 *    cartões em `bg-neutral-900 dark:bg-neutral-100` e bordas refinadas.
 * 3. {SBX Typography}: Títulos monoespaçados, uppercase e espaçados (tracking), com 
 *    ícones mutados (neutral-400) e descrições em branco puro para leitura fluida.
 * 
 * Histórico:
 * - 28/12/2026: comentário da etapa de ofertas, agora ligada por padrão (v167). Nada muda na tela.
 * - 25/12/2026: caminho do arquivo no cabeçalho e comentário na função (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 * @version 3.0.0 (Dark Institutional Standard)
 */

import { ThumbsUp, Sparkles, Calculator, Hourglass } from "lucide-react";

// =========================================================================
// [CONFIGURAÇÃO DOS PASSOS DA JORNADA]
// =========================================================================
// Passo 1 sem "veja as condições": a etapa de ofertas é opcional (rules.show_offers_step,
// ligada por padrão); o texto vale com ela ligada ou desligada.
const steps = [
  {
    t: "Informe o veículo",
    d: "Cadastre o veículo que vai ficar em garantia, diga quanto você precisa e envie sua solicitação.",
    i: <ThumbsUp className="h-6 w-6 text-neutral-400 shrink-0" strokeWidth={1.5} />,
  },
  {
    t: "Crédito analisado",
    d: "Especialistas da FlowCredi levam sua solicitação às instituições parceiras.",
    i: <Sparkles className="h-6 w-6 text-neutral-400 shrink-0" strokeWidth={1.5} />,
  },
  {
    t: "Formalização",
    d: "Com o crédito aprovado, você assina o contrato e o veículo fica em garantia.",
    i: <Calculator className="h-6 w-6 text-neutral-400 shrink-0" strokeWidth={1.5} />,
  },
  {
    t: "Pagamento",
    d: "O valor é liberado na sua conta e você continua usando o veículo.",
    i: <Hourglass className="h-6 w-6 text-neutral-400 shrink-0" strokeWidth={1.5} />,
  },
];

// =========================================================================
// [COMPONENTE PRINCIPAL: HOW IT WORKS]
// =========================================================================
/** Bloco "4 passos" da página do Car Equity (âncora `#como-funciona`). Textos fixos, da lista `steps` acima. */
export function HowItWorks() {
  return (
    <section id="como-funciona" className="scroll-mt-24 bg-[#1D1D1B] dark:bg-neutral-50 text-white dark:text-neutral-900 py-16 lg:py-20 relative overflow-hidden border-b border-white/20 dark:border-neutral-900/20 rounded-none">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 relative z-10">
        
        {/* Título Institucional com Serifa */}
        <h2 className="text-center text-2xl sm:text-3xl font-semibold mb-16 text-white dark:text-neutral-900 tracking-tight leading-snug">
          Em <span className="serif font-normal text-white dark:text-neutral-900">4 passos</span> você conquista crédito com seu veículo na{" "}
          <span className="serif font-normal text-white dark:text-neutral-900">
            Superbid
          </span>.
        </h2>
        
        {/* Grid de Passos com o Padrão Escuro de Cartão e Veículos */}
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <div
              key={i}
              className="bg-neutral-900 dark:bg-neutral-100 p-6 sm:p-8 transition-all hover:bg-neutral-800/80 dark:hover:bg-neutral-200/80 border border-white/20 dark:border-neutral-900/20 rounded-none flex flex-col shadow-xs"
            >
              {/* Ícones com cor mutada (neutral-400), Títulos brancos e em destaque */}
              <div className="flex items-center gap-3 mb-4">
                {s.i}
                <h3 className="font-mono text-sm uppercase tracking-[0.18em] text-white dark:text-neutral-900 mt-0.5">
                  {s.t}
                </h3>
              </div>

              {/* Descrição: Branco puro para destaque total da ação */}
              <p className="text-sm leading-relaxed text-white dark:text-neutral-900">
                {s.d}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}