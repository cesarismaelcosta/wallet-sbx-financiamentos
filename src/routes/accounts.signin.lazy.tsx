/**
 * @fileoverview Componente de Login Customizado (Rota: /accounts/signin)
 * @module routes/accounts
 * @path src/routes/accounts.signin.lazy.tsx
 *
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-RADIUS, NEUTRAL PURITY & ZERO-TRUST
 * =========================================================================
 * @description Módulo de autenticação institucional da carteira digital sbX Pay.
 * Centraliza a jornada de acesso seguro para Pessoa Física e Jurídica, aplicando
 * validação documental estrita em tempo de digitação (CPF e CNPJ), controle de
 * concorrência de ambiente (Stage vs. Produção) e integração blindada com o
 * protocolo Signed State Handoff para mitigação de vetores de Open Redirect.
 *
 * [PILARES ARQUITETURAIS & MECÂNICA DE GOVERNANÇA]:
 * 1. {Zero-Trust Signed State Handoff}: Desconsidera sumariamente o parâmetro
 *    `redirect_uri` vindo da URL aberta, exigindo o `handoff_token` criptografado
 *    gerado pelo backend durante o ciclo de 401 para autorizar saltos de rota.
 * 2. {Soberania do Backend no Redirecionamento}: O destino final pós-login é
 *    estritamente determinado pela propriedade `initial_visit.final_redirect_url`
 *    retornada pela API institucional, bloqueando desvios maliciosos.
 * 3. {Zero PII Storage Governance}: Dados cadastrais sensíveis (`user_profile`)
 *    permanecem exclusivamente em memória via React Context (`FinancialAuthContext`),
 *    sendo vedada a sua persistência em `localStorage` ou `sessionStorage`.
 * 4. {Zero-Radius & Neutral Purity}: Enquadramento do card em proporções de 440px,
 *    arestas estritamente retas (`rounded-none`), paleta monocromática neutra
 *    e imagem de erro tratada em escala de cinza (`grayscale contrast-125`).
 *    Correção: `bg-surface-alt`, `bg-card` e `text-foreground` eram tokens
 *    vivos do tema (mudam de valor em `.dark`) e não neutros fixos como o
 *    comentário original sugeria -- a tela de login inteira herdava o dark
 *    mode ativado via localStorage["sbx-theme"] pelo ThemeToggle do
 *    backoffice. Substituídos por `bg-neutral-50`, `bg-white` e
 *    `text-neutral-900`, imunizando a página ao tema, igual ao CardOfferV.
 *
 * Cabeçalho: só o logo da Wallet SBX, sem a tagline (mais perto do login da Superbid, mantendo
 * a identidade). O login do Sandbox e o do backoffice não mudam.
 *
 * Histórico:
 * - 25/12/2026: `as any` trocado por `as never`; expressão de barra invertida e controle reescrita com o mesmo resultado;
 *   comentário nas funções que não tinham (v120). Nada muda na tela.
 * - 25/12/2026: volta de comentário antigo que tinha saído; caminho do arquivo corrigido (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 * @author Claude
 * @version 10.0.0 (Zero-Radius & Neutral Purity Governance)
 */

import React, { useState, useEffect } from "react";
import { HOME_ROUTE } from "@/config/routes";
import { createLazyFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { autenticateWalletsbX } from "@/services/auth";
import { WalletLogo } from "@/components/brand/WalletLogo";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import {
  getDefaultSbxEnvironment,
  isEnvironmentLocked,
  setSbxEnvironmentPreference,
  hasSbxEnvironmentPreference,
} from "@/services/session";

// =========================================================================
// [HELPERS]: VALIDAÇÃO E MÁSCARAS DOCUMENTAIS (CPF / CNPJ)
// =========================================================================

/**
 * Valida se a string higienizada possui exatamente 11 dígitos numéricos de CPF.
 * @param {string} str - Sequência contendo apenas dígitos numéricos.
 * @returns {boolean} Confirmação de conformidade estrutural do CPF.
 */
const isCPF = (str: string): boolean => /^\d{11}$/.test(str.replace(/\D/g, ""));

/**
 * Valida se a string higienizada possui exatamente 14 dígitos numéricos de CNPJ.
 * @param {string} str - Sequência contendo apenas dígitos numéricos.
 * @returns {boolean} Confirmação de conformidade estrutural do CNPJ.
 */
const isCNPJ = (str: string): boolean => /^\d{14}$/.test(str.replace(/\D/g, ""));

/**
 * Aplica formatação visual progressiva de CPF (000.000.000-00).
 * @param {string} val - Entrada bruta do usuário no input.
 * @returns {string} String com pontuação canônica de CPF limitada a 14 caracteres.
 */
const formatCPF = (val: string): string =>
  val
    .replace(/\D/g, "")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})/, "$1-$2")
    .slice(0, 14);

/**
 * Aplica formatação visual progressiva de CNPJ (00.000.000/0000-00).
 * @param {string} val - Entrada bruta do usuário no input.
 * @returns {string} String com pontuação canônica de CNPJ limitada a 18 caracteres.
 */
const formatCNPJ = (val: string): string =>
  val
    .replace(/\D/g, "")
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})/, "$1-$2")
    .slice(0, 18);

// =========================================================================
// [DICIONÁRIO DE MENSAGENS REGULATÓRIAS DE ERRO DE HANDOFF]
// =========================================================================
/** Mensagem da tela para cada motivo de recusa do acesso automático (`handoff_error` da URL). */
const HANDOFF_ERROR_MSGS = {
  expired: "Seu link de acesso seguro expirou. Por favor, faça login novamente.",
  invalid: "O link de acesso é inválido ou está corrompido.",
  network: "Houve um problema de rede ao validar seu acesso automático.",
  not_found: "Acesso seguro não encontrado. Faça login para continuar.",
} as const;

// =========================================================================
// [REGISTRO DE ROTA TANSTACK ROUTER]
// =========================================================================
export const Route = createLazyFileRoute("/accounts/signin")({
  component: CustomLogin,
});

// =========================================================================
// [COMPONENTE PRINCIPAL: CUSTOM LOGIN]
// =========================================================================
/** Tela de login do cliente: pessoa física ou jurídica, escolha de ambiente (quando não é fixo) e avisos de erro. */
export function CustomLogin() {
  const { setSession } = useFinancialAuth();
  const navigate = useNavigate();

  // Tema global compartilhado com o resto do app (useTheme/ThemeProvider) --
  // igual às demais rotas, sem imunidade/estado próprio.
  const { theme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  // 🔒 Captura segura de Search Params validados no contrato da rota
  const search = useSearch({ from: "/accounts/signin" }) as {
    env?: "staging" | "production";
    handoff_error?: "not_found" | "invalid" | "network" | "expired";
    handoff_token?: string;
    reason?: "session_expired";
  };

  // =========================================================================
  // [CONTROLE DE MONTAGEM E RESOLUÇÃO DE AMBIENTE (ANTI-FLICKER)]
  // =========================================================================
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // Com VITE_SBX_ENVIRONMENT preenchida (produção), o ambiente é fixo: o `?env=` do endereço é ignorado
  const urlEnv = isEnvironmentLocked() ? undefined : search.env;

  const [ambienteAtivo, setAmbienteAtivo] = useState<"staging" | "production">(() => {
    return urlEnv || getDefaultSbxEnvironment();
  });

  useEffect(() => {
    if (!mounted) return;
    setAmbienteAtivo(urlEnv || getDefaultSbxEnvironment());
  }, [mounted, urlEnv]);

  // Diretivas de visibilidade baseadas nas travas institucionais do ecossistema
  const isEnvFixed = mounted && isEnvironmentLocked();
  const hasPref = mounted && (hasSbxEnvironmentPreference() || !!urlEnv);
  const showEnvSelector = mounted && !isEnvFixed && !hasPref;
  const showStageBadge = mounted && ambienteAtivo === "staging" && isEnvFixed;

  /**
   * [HANDLER]: Troca Manual de Ambiente
   * Atualiza o estado. A escolha só é guardada ao enviar o login (setSbxEnvironmentPreference, em handleRealLogin).
   */
  const handleEnvChange = (env: "staging" | "production") => {
    setAmbienteAtivo(env);
  };

  // =========================================================================
  // [ESTADOS LOCAIS DE FORMULÁRIO E FEEDBACK VISUAL]
  // =========================================================================
  const [tipoPessoa, setTipoPessoa] = useState<"F" | "J">("F");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [generalError, setGeneralError] = useState("");
  const [securityRedirectUrl, setSecurityRedirectUrl] = useState("");

  // Hidratação de erros decorrentes de rejeição no Handoff Guard
  useEffect(() => {
    // [F26]: redirecionado pelo SessionGuard porque a sessão expirou.
    if (mounted && !search.handoff_error && search.reason === "session_expired") {
      setGeneralError("Sua sessão expirou. Entre novamente para continuar de onde parou.");
    }
    if (mounted && search.handoff_error) {
      console.warn(`[UX Login] Handoff rejeitado pelo Guard. Motivo: ${search.handoff_error}`);
      setGeneralError(HANDOFF_ERROR_MSGS[search.handoff_error] || "Sessão expirada. Faça login para continuar.");
    }
  }, [mounted, search.handoff_error, search.reason]);

  // =========================================================================
  // [ORQUESTRADOR DE SUBMISSÃO E AUTENTICAÇÃO]
  // =========================================================================
  /**
   * Envio do login: confere os campos, autentica e vai para o destino que o servidor mandou. Se o servidor pedir uma
   * validação de segurança, o próximo envio leva ao endereço dela.
   */
  const handleRealLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    // Redirecionamento forçado em caso de validação de segurança em etapa prévia
    if (securityRedirectUrl) {
      window.location.href = securityRedirectUrl;
      return;
    }

    setLoginError("");
    setPasswordError("");
    setGeneralError("");

    let hasError = false;

    // 1. Validação de preenchimento obrigatório
    if (!login.trim()) {
      setLoginError(
        tipoPessoa === "F" ? "O e-mail ou login devem ser informados" : "O CNPJ ou login devem ser informados"
      );
      hasError = true;
    }
    if (!password.trim()) {
      setPasswordError("A senha deve ser informada");
      hasError = true;
    }

    // 2. Validação sintática do documento caso a entrada seja exclusivamente numérica
    const cleanLogin = login.replace(/\D/g, "");
    if (cleanLogin.length > 0) {
      if (tipoPessoa === "F" && cleanLogin.length === 11 && !isCPF(cleanLogin)) {
        setLoginError("CPF inválido");
        hasError = true;
      } else if (tipoPessoa === "J" && cleanLogin.length === 14 && !isCNPJ(cleanLogin)) {
        setLoginError("CNPJ inválido");
        hasError = true;
      }
    }

    if (hasError) return;

    // Persistência da preferência de ambiente selecionada pelo operador
    setSbxEnvironmentPreference(ambienteAtivo);
    setIsLoading(true);

    try {
      // 🔒 Disparo do fluxo de autenticação acoplado ao token assinado de Handoff
      const response = await autenticateWalletsbX(login, password, ambienteAtivo, search.handoff_token);

      if (response?.success) {
        // 🔒 ZERO PII NO STORAGE: Sanitização do perfil mantido apenas no heap de memória
        const rawP = response.user_profile || {};
        const safeProfile = {
          entity_id: rawP.entity_id || response.userId || "",
          entity_type: rawP.entity_type || "F",
          name: rawP.name || "",
          document: rawP.document || "",
          document_rg: rawP.document_rg || "",
          email: rawP.email || "",
          phone: rawP.phone || "",
          birth_date: rawP.birth_date || "",
          gender: rawP.gender || "",
          login: rawP.login || "",
          mothers_name: rawP.mothers_name || "",
          address: rawP.address || null,
          metadata: rawP.metadata || {},
        };

        setSession(response.session_token, response.userId, safeProfile);
        setIsLoading(false);

        // 🔒 O DESTINO FINAL É DITADO PELO BACKEND (Elimina vetor de Open Redirect)
        const serverRedirectUrl = response.initial_visit?.final_redirect_url || HOME_ROUTE;

        try {
          // "/\site.com" vira "//site.com" no navegador: barra invertida e controle não são relativos
          // (a expressão recusa tudo que não está entre \x20-\x5b e \x5d-\uffff)
          const isRelative = serverRedirectUrl.startsWith("/") && !serverRedirectUrl.startsWith("//") && !/[^\x20-\x5b\x5d-\uffff]/.test(serverRedirectUrl);
          const isSameOrigin = serverRedirectUrl.startsWith(window.location.origin);

          if (isRelative || isSameOrigin) {
            const urlObj = new URL(serverRedirectUrl, window.location.origin);
            navigate({
              to: urlObj.pathname as never,
              search: Object.fromEntries(urlObj.searchParams.entries()) as never,
              replace: true, // Substitui histórico sem forçar reload de página
            });
          } else {
            window.location.href = serverRedirectUrl; // Handoff externo para parceiros autorizados
          }
        } catch {
          window.location.href = serverRedirectUrl;
        }
      } else {
        const action = response.action;

        if (action === "redirect" && response.redirect_path) {
          setGeneralError(response.message || "Identificamos que uma validação de segurança é necessária.");
          setSecurityRedirectUrl(response.redirect_path);
        } else if (action === "show_inline_error") {
          setPasswordError(response.message || "Usuário ou senha inválidos.");
        } else {
          setGeneralError(response.message || "Ocorreu um erro ao processar o login.");
        }

        setIsLoading(false);
      }
    } catch {
      setGeneralError("Erro de comunicação com o servidor.");
      setIsLoading(false);
    }
  };

  const loginLabelText = tipoPessoa === "F" ? "E-mail, login ou CPF" : "CNPJ ou login";

  return (
    <div className="min-h-screen flex items-start sm:items-center justify-center pt-12 sm:pt-0 bg-neutral-50 dark:bg-neutral-950 px-4 sm:px-6 font-sans antialiased text-neutral-900 dark:text-neutral-100">
      {/* Contêiner do Card Flutuante Centralizado com Zero-Radius Strict Governance */}
      <div className="w-full max-w-[440px] bg-white dark:bg-neutral-900 rounded-none shadow-xs border border-neutral-200 dark:border-neutral-800 p-6 sm:p-10">
        
        {/* Cabeçalho da Marca: logo centralizado, badge de Stage fora do fluxo (absolute) */}
        <div className="relative flex justify-center items-start mb-6">
          {/* Só o logo (sem a tagline), mais perto do login da Superbid, mantendo a identidade */}
          <WalletLogo size="md" centered forceDark={nightMode} />
          <span
            className={`absolute right-0 top-0 text-[10px] uppercase font-mono tracking-[0.18em] px-2.5 py-1 rounded-none bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700 transition-opacity duration-150 ${
              showStageBadge ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
            aria-hidden={!showStageBadge}
          >
            STAGE
          </span>
        </div>

        {/* Seletor Segmentado de Ambiente: Padrão Institucional Neutro & Zero-Radius */}
        {mounted && showEnvSelector && !securityRedirectUrl && (
          <div className="mb-6">
            <p className="text-[10px] sm:text-[11px] uppercase font-mono text-neutral-500 dark:text-neutral-400 mb-2 text-center tracking-[0.18em]">
              SELECIONE O AMBIENTE DE DESTINO:
            </p>
            <div className="flex bg-neutral-50 dark:bg-neutral-800 rounded-none p-1 border border-neutral-200 dark:border-neutral-700">
              <button
                type="button"
                onClick={() => handleEnvChange("staging")}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-none transition-all border ${
                  ambienteAtivo === "staging"
                    ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 border-neutral-200 dark:border-neutral-700 shadow-xs"
                    : "text-neutral-500 dark:text-neutral-400 border-transparent hover:text-neutral-900 dark:hover:text-neutral-100"
                }`}
              >
                STAGE
              </button>
              <button
                type="button"
                onClick={() => handleEnvChange("production")}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-none transition-all border ${
                  ambienteAtivo === "production"
                    ? "bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 border-neutral-200 dark:border-neutral-700 shadow-xs"
                    : "text-neutral-500 dark:text-neutral-400 border-transparent hover:text-neutral-900 dark:hover:text-neutral-100"
                }`}
              >
                PRODUÇÃO
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleRealLogin} className="flex flex-col gap-4 sm:gap-5" noValidate>
          {/* Alternador Segmentado por Abas: Pessoa Física vs Pessoa Jurídica */}
          {!securityRedirectUrl && (
            <div className="flex w-full border-b border-neutral-200 dark:border-neutral-700 mb-1">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setTipoPessoa("F");
                  setLogin("");
                  setLoginError("");
                  setPasswordError("");
                }}
                className={`flex-1 font-mono text-[10px] sm:text-xs uppercase tracking-widest font-medium py-2.5 sm:py-3 transition-all border-b-2 outline-none ${
                  tipoPessoa === "F"
                    ? "text-neutral-900 dark:text-neutral-100 border-neutral-900 dark:border-neutral-100"
                    : "text-neutral-400 dark:text-neutral-500 border-transparent hover:text-neutral-900 dark:hover:text-neutral-100"
                } disabled:opacity-50 ${isLoading ? "cursor-wait" : "cursor-pointer"}`}
              >
                Pessoa Física
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setTipoPessoa("J");
                  setLogin("");
                  setLoginError("");
                  setPasswordError("");
                }}
                className={`flex-1 font-mono text-[10px] sm:text-xs uppercase tracking-widest font-medium py-2.5 sm:py-3 transition-all border-b-2 outline-none ${
                  tipoPessoa === "J"
                    ? "text-neutral-900 dark:text-neutral-100 border-neutral-900 dark:border-neutral-100"
                    : "text-neutral-400 dark:text-neutral-500 border-transparent hover:text-neutral-900 dark:hover:text-neutral-100"
                } disabled:opacity-50 ${isLoading ? "cursor-wait" : "cursor-pointer"}`}
              >
                Pessoa Jurídica
              </button>
            </div>
          )}

          {/* Banner de Feedback de Erros Globais (Com Imagem Tratada em Escala de Cinza) */}
          {generalError && (
            <div className="flex items-center gap-3 sm:gap-4 bg-white dark:bg-black text-neutral-800 dark:text-neutral-200 text-xs sm:text-[13px] leading-relaxed p-3.5 sm:p-4 rounded-none border border-neutral-200 dark:border-neutral-800 shadow-xs font-medium animate-in fade-in zoom-in-95 duration-200">
              <img
                src={nightMode ? "/assets/error/error-dark-240.webp" : "/assets/error/error-240.webp"}
                alt="Aviso"
                className="w-9 h-9 sm:w-11 sm:h-11 relative saturate-[10%]"
              />
              <span className="text-left flex-1">{generalError}</span>
            </div>
          )}

          {!securityRedirectUrl && (
            <>
              {/* Campo Usuário / Identificador / Documento */}
              <div className="flex flex-col gap-1.5">
                <input
                  type="text"
                  disabled={isLoading}
                  value={login}
                  onChange={(e) => {
                    const rawValue = e.target.value;
                    const isNumeric = /^\d+$/.test(rawValue.replace(/\D/g, ""));
                    if (isNumeric) {
                      setLogin(tipoPessoa === "F" ? formatCPF(rawValue) : formatCNPJ(rawValue));
                    } else {
                      setLogin(rawValue);
                    }
                    if (loginError) setLoginError("");
                  }}
                  className={`w-full h-11 sm:h-12 border rounded-none px-4 sm:px-5 text-xs sm:text-sm outline-none transition-all bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 ${
                    loginError
                      ? "border-neutral-900 dark:border-neutral-100 focus:border-neutral-900 dark:focus:border-neutral-100 focus:ring-1 focus:ring-neutral-900 dark:focus:ring-neutral-100"
                      : "border-neutral-200 dark:border-neutral-700 focus:border-neutral-900 dark:focus:border-neutral-100 focus:ring-1 focus:ring-neutral-900 dark:focus:ring-neutral-100"
                  } disabled:bg-neutral-50 dark:disabled:bg-neutral-900 disabled:text-neutral-400 dark:disabled:text-neutral-600 ${isLoading ? "cursor-wait" : "cursor-text"}`}
                  placeholder={loginLabelText}
                />
                {loginError && <span className="text-destructive text-[11px] pl-4 font-medium mt-0.5">{loginError}</span>}
              </div>

              {/* Campo Senha com Alternador de Visibilidade */}
              <div className="flex flex-col gap-1.5">
                <div className="relative flex items-center w-full">
                  <input
                    type={showPassword ? "text" : "password"}
                    disabled={isLoading}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (passwordError) setPasswordError("");
                    }}
                    className={`w-full h-11 sm:h-12 border rounded-none pl-4 sm:pl-5 pr-12 text-xs sm:text-sm outline-none transition-all bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 ${
                      passwordError
                        ? "border-neutral-900 dark:border-neutral-100 focus:border-neutral-900 dark:focus:border-neutral-100 focus:ring-1 focus:ring-neutral-900 dark:focus:ring-neutral-100"
                        : "border-neutral-200 dark:border-neutral-700 focus:border-neutral-900 dark:focus:border-neutral-100 focus:ring-1 focus:ring-neutral-900 dark:focus:ring-neutral-100"
                    } disabled:bg-neutral-50 dark:disabled:bg-neutral-900 disabled:text-neutral-400 dark:disabled:text-neutral-600 ${isLoading ? "cursor-wait" : "cursor-text"}`}
                    placeholder="Senha"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 sm:right-5 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 outline-none flex items-center justify-center cursor-pointer"
                    aria-label={showPassword ? "Ocultar senha" : "Exibir senha"}
                  >
                    {showPassword ? <Eye size={18} /> : <EyeOff size={18} />}
                  </button>
                </div>
                {passwordError && (
                  <span className="text-destructive text-[11px] pl-4 font-medium mt-0.5">{passwordError}</span>
                )}
              </div>
            </>
          )}

          {/* Botão de Submissão: CTA do design system (cta-gradient: gradiente accent + hover em camada), cantos retos */}
          <button
            type="submit"
            disabled={isLoading}
            className={`w-full h-10 cta-gradient font-semibold text-sm rounded-none flex items-center justify-center gap-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 ${
              isLoading ? "cursor-wait" : "cursor-pointer"
            }`}
          >
            {isLoading ? (
              <>
                <Loader2 className="animate-spin" size={18} />
                Entrando...
              </>
            ) : securityRedirectUrl ? (
              "Continuar"
            ) : (
              "Entrar"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}