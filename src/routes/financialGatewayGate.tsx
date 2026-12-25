/**
 * @fileoverview Rota: financialGatewayGate (Tela de Error Fallback do Gateway)
 * @path src/routes/financialGatewayGate.tsx
 *
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO: ZERO-RADIUS GOVERNANCE & NEUTRAL PURITY
 * =========================================================================
 * Atua exclusivamente como receptora de erros redirecionados pela borda quando 
 * ocorre falha na autenticação ou orquestração. O handoff de sucesso (token #xt) 
 * é tratado diretamente pelo Sniper Tático nos guards de rota.
 * 
 * [MECÂNICA ARQUITETURAL]:
 * 1. {Zero-Radius Strict Governance}: Eliminação total de cantos arredondados.
 * 2. {Neutral Purity}: Monocromia estrita (`neutral-900`, `neutral-600`, `neutral-200`).
 * 3. {Image Filtering}: Tratamento de imagem de erro em escala de cinza limpa.
 *
 * Histórico:
 * - 25/12/2026: expressão de barra invertida e controle reescrita com o mesmo resultado; comentário na tela e nos
 *   parâmetros (v120). Nada muda na tela.
 * - 25/12/2026: bloco de segurança de volta para cima de sanitizeReturnUri, com a regra atual (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 */

import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { isAllowedUrl, isProductionHost } from "../../supabase/functions/_shared/allowed-domains";

/** Parâmetros que chegam na URL. A tela usa só `code` e `return_uri`. */
interface SearchSchema {
  status?: string;
  code?: string;
  message?: string;
  return_uri?: string;
  offer_id?: string;
  product_id?: string;
  entity_id?: string;
}

/** Aberto no domínio de produção (`sbxos.com`): o Lovable sai da lista, como no backend. */
function onProductionDomain(): boolean {
  return typeof window !== "undefined" && isProductionHost(window.location.hostname);
}

// =========================================================================
// [SEGURANÇA - SBXW-07 FIX]: Open Redirect Shield, mesmo critério já aplicado
// em accounts.signin.tsx (SBXW-22) e no orchestrator (SBXW-12). Só aceita
// caminho relativo simples (começa com "/", não com "//" protocol-relative),
// recusando qualquer URL absoluta ou esquema estranho. Validado aqui no
// contrato da rota (validateSearch), não só no componente, porque a rota é
// acessível diretamente por URL.
// =========================================================================
/**
 * Endereço de volta seguro, ou `undefined`. Além do caminho relativo, hoje aceita URL completa, só de domínio da lista
 * única (_shared/allowed-domains.ts, a mesma do backend).
 */
function sanitizeReturnUri(uri: unknown): string | undefined {
  if (typeof uri !== "string" || !uri) return undefined;
  // Barra invertida e caracteres de controle: o navegador trata "/\site.com" como "//site.com" (externo)
  // (a expressão recusa tudo que não está entre \x20-\x5b e \x5d-\uffff)
  if (/[^\x20-\x5b\x5d-\uffff]/.test(uri)) return undefined;
  // caminho relativo interno
  if (uri.startsWith("/") && !uri.startsWith("//")) return uri;
  // URL completa: só domínio da lista única (_shared/allowed-domains.ts, a mesma do backend)
  try {
    return isAllowedUrl(new URL(uri), onProductionDomain()) ? uri : undefined;
  } catch {
    return undefined;
  }
}

// [F17]: dicionário código → mensagem exibida ao usuário.
const DEFAULT_ERROR_MESSAGE = "Não foi possível carregar a simulação desta oferta. Tente novamente em instantes.";
const FRIENDLY_ERROR_MESSAGES: Record<string, string> = {
  SESSION_EXPIRED: "Sua sessão na Superbid expirou. Faça login novamente para continuar.",
  OFFER_NOT_FOUND: "Esta oferta não está mais disponível para simulação.",
  ORCHESTRATOR_FAIL_OFFER: "Esta oferta não está mais disponível para simulação.",
  SBX_LOADER_FAIL_OFFER: "Não conseguimos carregar os dados desta oferta. Tente novamente em instantes.",
  SBX_LOADER_FAIL_USER: "Não conseguimos confirmar seus dados na Superbid. Tente novamente em instantes.",
  ORCHESTRATOR_FAIL_VALIDATION: "Esta oferta não pode ser simulada por aqui.",
};

export const Route = createFileRoute("/financialGatewayGate")({
  // Página interna: fora do Google.
  head: () => ({ meta: [
    { title: "Retorno da simulação | Wallet sbX" },
    { name: "description", content: "Retorno da simulação de financiamento na Wallet sbX." },
    { property: "og:title", content: "Retorno da simulação | Wallet sbX" },
    { property: "og:description", content: "Retorno da simulação de financiamento na Wallet sbX." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  validateSearch: (search: Record<string, unknown>): SearchSchema => ({
    status: search.status as string | undefined,
    code: search.code as string | undefined,
    message: search.message as string | undefined,
    return_uri: sanitizeReturnUri(search.return_uri),
    offer_id: search.offer_id as string | undefined,
    product_id: search.product_id as string | undefined,
    entity_id: search.entity_id as string | undefined,
  }),

  /** Tela de erro: mensagem pelo código, contagem de 5 segundos e volta ao endereço de retorno (sem ele, a home). */
  component: function FinancialGatewayErrorScreen() {
    const { code, return_uri } = Route.useSearch();
    const [countdown, setCountdown] = useState(5);

    // return_uri já chega sanitizado (relativo ou undefined) via sanitizeReturnUri em validateSearch.
    const targetReturnUrl = return_uri && return_uri !== "/" ? return_uri : "/";

    // [ALERTAS]: o alerta do erro sai no servidor, pelo próprio financial-gateway-gate
    // (sendSystemAlert). Esta tela não envia: sem sessão ainda, a chamada voltava 401.

    // =====================================================================
    // [CONTROLE DE FLUXO]: Temporizador regressivo para redirecionamento automático
    // =====================================================================
    // [SESSION_EXPIRED]: token da Superbid expirado segue o mesmo fluxo dos
    // demais erros -- tela de erro + contagem + retorno para a página que
    // chamou (return_uri). Quem renova o token é a Superbid, não o nosso login.
    useEffect(() => {
      if (countdown > 0) {
        const timer = setTimeout(() => setCountdown((prev) => prev - 1), 1000);
        return () => clearTimeout(timer);
      }

      if (countdown === 0) {
        window.location.replace(targetReturnUrl);
      }
    }, [countdown, targetReturnUrl]);

    // =====================================================================
    // [TRATAMENTO DE MENSAGEM]: [F17] mensagem amigável derivada do CÓDIGO.
    // Nunca exibimos o texto técnico (`message`) -- ele pode ser um código cru
    // como "OFFER_NOT_AVAILABLE" vindo do orchestrator.
    // =====================================================================
    const cleanMessage = FRIENDLY_ERROR_MESSAGES[code || ""] || DEFAULT_ERROR_MESSAGE;

    // =====================================================================
    // [RENDERIZAÇÃO DE INTERFACE]: UI Padrão de Falha e Recuperação (Neutral Purity)
    // =====================================================================
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-white font-['Plus_Jakarta_Sans'] p-4">
        {/* Imagem de erro tratada em escala de cinza */}
        <img 
          src="/assets/error/error-320.webp" 
          alt="Erro" 
          className="w-34 h-34 object-contain relative saturate-[10%]" 
        />
        
        <p className="text-neutral-900 font-bold text-lg mb-2 tracking-tight">Ops! Algo deu errado.</p>
        <p className="text-neutral-600 font-medium text-sm text-center max-w-md px-4 leading-relaxed">{cleanMessage}</p>
        <p className="text-neutral-400 font-medium text-xs mt-4 mb-6">Retornando em {countdown}s...</p>

        <button
          onClick={() => window.location.replace(targetReturnUrl)}
          className="flex items-center text-neutral-900 font-bold text-sm hover:text-neutral-600 transition-colors cursor-pointer"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Retornar agora
        </button>
      </div>
    );
  },
});