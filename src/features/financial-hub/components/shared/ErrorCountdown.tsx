/**
 * @fileoverview Tela padrão de erro do cliente: ilustração, contagem de 5 segundos e "Tentar novamente" ou "Retornar"
 * @path src/features/financial-hub/components/shared/ErrorCountdown.tsx
 *
 * Usada por: jornadas (`FinancialHubLayout`), passo inexistente (`WizardEngine`), Minhas simulações, lista de ofertas e
 * retorno da simulação (`financialGatewayGate`). Arquivo próprio, sem login nem Supabase: qualquer tela (e teste) usa
 * sem carregar a jornada inteira. Regra em AGENTS.md, seção 8.
 *
 * Histórico:
 * - 28/12/2026: saiu do `FinancialHubLayout.tsx`; `inline` (dentro de outra tela), `replace` (fora do histórico),
 *   aviso ao leitor de tela (`role="alert"`) e contagem parada com a aba escondida.
 */

import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";

/** Propriedades da tela padrão de erro. */
interface ErrorCountdownProps {
  // Agora opcional, pois nem todo erro precisa te chutar para outra página
  fallbackUrl?: string;
  message?: string;
  /** Erro técnico, entre parênteses e em letra menor depois da mensagem (ajuda a abrir o chamado). */
  detail?: string;
  title?: string;
  /** Dentro de outra tela (com cabeçalho): sem a altura da tela inteira e com o fundo da página. */
  inline?: boolean;
  /** Ao retornar, sai do histórico: o "Voltar" do navegador não cai de novo na tela de erro. */
  replace?: boolean;

  // Gatilho de resgate: Se existir, o componente executa essa função em vez de mudar de URL
  onRetry?: () => void;
}

/** Abre o endereço de volta; com `replace`, no lugar da página atual no histórico. */
function leaveTo(url: string, replace?: boolean) {
  if (replace) window.location.replace(url);
  else window.location.href = url;
}

/**
 * @component ErrorCountdown
 * @description Componente interno de fallback para erros críticos da jornada (401, 403, 404).
 * Mostra a mensagem e conta 5 segundos. No fim, chama `onRetry`, se houver (tira o erro sem mudar de página); senão,
 * vai para `fallbackUrl`. Com a aba escondida, a contagem para: não refaz pedidos sem ninguém olhando.
 */
export function ErrorCountdown({ fallbackUrl, message, detail, title, inline, replace, onRetry }: ErrorCountdownProps) {
  const [countdown, setCountdown] = useState(5);
  // 🌙 [DARK MODE FIX]: antes essa tela era sempre bg-white/text-neutral-900 fixos,
  // ficando "queimada" em dark mode. Segue o mesmo padrão do resto do app
  // (DefaultErrorComponent, accounts.signin.lazy.tsx): fundo casando com a imagem
  // (branco/error.webp vs preto/error-dark.webp) via useTheme().
  const { resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  useEffect(() => {
    // DECISÃO AUTOMÁTICA: O que fazer quando o relógio zerar
    if (countdown === 0) {
      if (onRetry) {
        // Cenário Timeout: Executa a limpeza do erro.
        // O usuário NÃO muda de página. O React apenas destrói essa tela de erro e exibe o form novamente.
        onRetry();
      } else if (fallbackUrl) {
        // Cenário Erro Grave (ex: Token vencido): Joga o usuário para o link definido (ex: Login ou Home).
        leaveTo(fallbackUrl, replace);
      }
      return;
    }

    // Mantém o relógio rodando a cada segundo
    const timer = setInterval(() => {
      if (!document.hidden) setCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown, fallbackUrl, replace, onRetry]);

  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center font-sans p-6 text-center text-neutral-900 dark:text-neutral-100 ${
        inline ? "py-16" : "min-h-screen bg-white dark:bg-black"
      }`}
    >
      <img
        src={nightMode ? "/assets/error/error-dark-320.webp" : "/assets/error/error-320.webp"}
        alt="Erro na simulação"
        className="w-32 h-32 object-contain mb-6 saturate-[10%]"
      />

      <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100 mb-2">{title || "Ops! Tivemos um problema"}</h2>
      <p className="text-neutral-600 dark:text-neutral-400 font-normal text-sm mb-2 max-w-md px-4">
        {message || "Não foi possível carregar a simulação desta oferta."}
        {detail && <span className="text-xs text-neutral-400 dark:text-neutral-500"> ({detail})</span>}
      </p>

      {/* MENSAGEM DINÂMICA: O texto muda para deixar claro para o usuário o que o sistema fará sozinho */}
      <p className="text-neutral-400 dark:text-neutral-500 font-normal text-xs mt-4 mb-6 tabular-nums">
        {onRetry ? `Tentando novamente em ${countdown}s...` : `Retornando em ${countdown}s...`}
      </p>

      {/* AÇÃO MANUAL: Se o usuário não quiser esperar os 5 segundos, ele força a mesma lógica do useEffect */}
      <button
        onClick={() => {
          if (onRetry) onRetry();
          else if (fallbackUrl) leaveTo(fallbackUrl, replace);
        }}
        className="flex items-center justify-center gap-2 px-5 py-2 font-normal rounded-none transition-colors text-sm w-full md:w-auto border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 shadow-xs"
      >
        <ArrowLeft className="w-4 h-4" strokeWidth={1.25} />
        <span className="font-jakarta tracking-tight text-center">
          {onRetry ? "Tentar Novamente Agora" : "Retornar agora"}
        </span>
      </button>
    </div>
  );
}
