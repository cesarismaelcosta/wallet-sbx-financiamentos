/**
 * @fileoverview Contexto: FinancialAuthContext
 * @path src/integrations/auth/FinancialAuthContext.tsx
 * @description Contexto de autenticação exclusivo para o sbXPAY/Financial Hub.
 * Gerencia o session_token e o user_id via sessionStorage (Zero localStorage) e
 * mantém o user_profile (PII) EXCLUSIVAMENTE em memória (Zero PII no storage),
 * com preservação de preferência de ambiente na expiração automática (amnésia)
 * e limpeza total no logout manual.
 *
 * [v2.0.0 - ZERO PII NO CLIENT STORAGE]
 * - Removido o write/read de `user_profile` no sessionStorage.
 * - O perfil vive apenas no estado React; após um F5 ele é reidratado pelo
 *   backend (hidratação /me via JWT no perímetro das Edge Functions).
 * - `backofficeAccess` (claim do token de sessão, assinado no servidor): login cadastrado
 *   em usuário ativo do backoffice. Lido no login e no F5; só mostra o link "Backoffice"
 *   no menu do avatar.
 * - Botão "Voltar" do navegador: a página pode voltar da memória do navegador (`pageshow` com `persisted`),
 *   do jeito que estava antes do login ou da saída. O contexto lê de novo a sessão guardada na aba: com outro
 *   login, atualiza a tela; sem sessão, limpa. Vale para todas as páginas do cliente.
 * - Login por cookie (`USE_COOKIE`: site e API no mesmo domínio principal): o JavaScript não lê o login, então o contexto
 *   pergunta à `wallet-session` quem está logado (`cookie-session.ts`) ao abrir a página, na chegada com `#xt=` e no
 *   "Voltar". `isLoading` segue true até a resposta. Com login, `sessionToken` recebe o marcador `COOKIE_SESSION`: as
 *   telas usam `sessionToken` só para saber se há login e funcionam iguais nos dois modos. "Sair" apaga o cookie no
 *   servidor e vale para todas as abas; a sessão vencida só limpa a tela.
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-session` passa a se chamar `wallet-session` (v214).
 * - 30/12/2026: login por cookie completo: quem está logado, segunda aba, chegada com `#xt=` e "Sair" (v211).
 * - 27/12/2026: "Voltar" do navegador lê a sessão de novo; antes, a lista aberta sem login voltava com "Entrar".
 * - 25/12/2026: volta de comentário antigo que tinha saído (v110). Nada muda na tela.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
// 🧹 FIX: Importando getTokenForPayload para ler do Cookie em Prod
import { COOKIE_SESSION, manualLogout, clearSession, setSessionToken, getTokenForPayload, USE_COOKIE } from "@/services/session";
import { fetchCookieSession, signOutCookieSession } from "@/services/cookie-session";
import type { BFFUserProfile } from "@/features/financial-hub/components/shared/types";


interface FinancialAuthContextType {
  sessionToken: string | null;
  userId: string | null;
  userProfile: Partial<BFFUserProfile> | null; // 👈 Perfil unificado (/me) propagado em memória
  isLoading: boolean;
  setSession: (token: string | null, userId?: string, profile?: Partial<BFFUserProfile>) => void;
  logout: (opts?: { purgeEnv?: boolean }) => void;
}

const FinancialAuthContext = createContext<FinancialAuthContextType | undefined>(undefined);

/** Claims do token de sessão (Fat JWT), sem validar assinatura: só para exibição. */
function readSessionClaims(token: string): Record<string, unknown> | null {
  try {
    const base64Url = token.split(".")[1];
    if (!base64Url) return null;
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      window.atob(base64).split("").map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)).join(""),
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function FinancialAuthProvider({ children }: { children: React.ReactNode }) {
  const [sessionToken, setSessionTokenState] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<Partial<BFFUserProfile> | null>(null); // 👈 Estado reativo do perfil
  const [isLoading, setIsLoading] = useState(true);

  // -----------------------------------------------------------------------
  // [ACTIONS]: Métodos de Mutação e Gestão de Sessão
  // -----------------------------------------------------------------------

  // Login por cookie: número da última mudança de sessão. Resposta do servidor de antes dela é descartada
  const sessionChange = useRef(0);

  /**
   * Armazena o token, o ID e o perfil unificado do usuário utilizando o gerenciador session.ts
   * e atualiza o estado reativo do contexto.
   */
  // 🧹 FIX: useCallback adicionado para evitar re-criação da função a cada render
  const setSession = useCallback((token: string | null, newUserId?: string, profile?: Partial<BFFUserProfile>) => {
    if (typeof window !== "undefined") {
      setSessionToken(token); // Delega para session.ts (respeita USE_COOKIE e TOKEN_KEY)

      if (newUserId) {
        sessionStorage.setItem("user_id", newUserId);
        setUserId(newUserId);
      }

      // 🔒 ZERO PII: o perfil NÃO é persistido em storage. Vive apenas em memória.
      if (profile) {
        const backofficeAccess = Boolean(token) && readSessionClaims(token as string)?.backofficeAccess === true;
        setUserProfile({ ...profile, backofficeAccess });
      }

    }
    setSessionTokenState(USE_COOKIE ? COOKIE_SESSION : token);

    // Login por cookie: o link "Backoffice" do menu vem do servidor, porque a tela não lê o token
    if (USE_COOKIE) {
      const change = ++sessionChange.current;
      setIsLoading(false);
      void fetchCookieSession().then((user) => {
        if (change === sessionChange.current && user?.backofficeAccess) {
          setUserProfile((current) => ({ ...current, backofficeAccess: true }));
        }
      });
    }
  }, []);

  /**
   * Protocolo de Amnésia (Expiração automática / Timeout):
   * Remove apenas os tokens e metadados de sessão, mantendo 'sbx_env_pref' intacto.
   */
  const handleAmnesia = useCallback(() => {
    sessionChange.current++;
    if (typeof window !== "undefined") {
      clearSession(); // Utiliza o purgador centralizado do session.ts
      sessionStorage.removeItem("user_id");
      sessionStorage.removeItem("user_profile"); // 🧹 Legado: limpa resíduos de versões anteriores

      sessionStorage.removeItem("session_expires_at");
      sessionStorage.removeItem("time_delta");
    }

    setSessionTokenState(null);
    setUserId(null);
    setUserProfile(null);
  }, []);

  /**
   * Encerra a sessão atual.
   * Se purgeEnv for true (logout manual explícito), limpa também a preferência de ambiente.
   * Se for falso ou omitido (expiração/timeout), preserva o sbx_env_pref.
   * No login por cookie, só o logout manual apaga o cookie (vale para todas as abas); os outros limpam só esta tela.
   */
  // 🧹 FIX: useCallback adicionado
  const logout = useCallback((opts?: { purgeEnv?: boolean }) => {
    sessionChange.current++;
    if (typeof window !== "undefined") {
      if (opts?.purgeEnv) {
        manualLogout(); // Limpa tokens e apaga sbx_env_pref (Logout manual explícito)
        if (USE_COOKIE) void signOutCookieSession();
      } else {
        clearSession(); // Limpa apenas tokens, preservando o sbx_env_pref (Expiração/Timeout)
      }
      sessionStorage.removeItem("user_id");
      sessionStorage.removeItem("user_profile"); // 🧹 Legado: limpa resíduos de versões anteriores

    }

    setSessionTokenState(null);
    setUserId(null);
    setUserProfile(null);
  }, []);

  // -----------------------------------------------------------------------
  // [CORE]: Lógica Reutilizável de Hidratação
  // -----------------------------------------------------------------------
  /** Login por cookie: pergunta ao servidor quem está logado e atualiza a tela. Mesma pessoa: não mexe no perfil. */
  const hydrateFromCookie = useCallback(async () => {
    const change = ++sessionChange.current;
    const user = await fetchCookieSession();
    if (change !== sessionChange.current) return;
    if (user) {
      setSessionTokenState(COOKIE_SESSION);
      setUserProfile((current) => (current?.login === user.login ? current : { ...user }));
    } else {
      handleAmnesia();
    }
    setIsLoading(false);
  }, [handleAmnesia]);

  const hydrateSession = useCallback(() => {
    if (typeof window === "undefined") return;
    if (USE_COOKIE) {
      // Até a resposta, as telas esperam: sem isso, a chegada com `#xt=` iria para o login
      setIsLoading(true);
      void hydrateFromCookie();
      return;
    }

    // 🧹 FIX: Lê do storage (DEV) OU do Cookie (PROD) usando getTokenForPayload
    const storedToken = sessionStorage.getItem("session_token") || getTokenForPayload();
    const storedUserId = sessionStorage.getItem("user_id");

    // 🔒 ZERO PII: nada de perfil no storage. Após um F5 o perfil fica nulo em memória
    // e é o backend (hidratação /me via JWT, no perímetro das Edge Functions) que
    // devolve os dados cadastrais quando necessário.
    sessionStorage.removeItem("user_profile"); // 🧹 Purga resíduo legado

    if (storedToken) {
      setSessionTokenState(storedToken);

      // ✨ EXTRAÇÃO FAT JWT: Abre o token em memória (0ms) e resgata as PIIs visuais
      const decodedToken = readSessionClaims(storedToken);
      if (!decodedToken) {
        console.error("💧 [AuthContext] Falha ao decodificar Fat JWT no F5");
      } else if (decodedToken.userName || decodedToken.login) {
        // Restaura o perfil na memória do React para o Header consumir
        setUserProfile({
          name: String(decodedToken.userName || ""),
          login: String(decodedToken.login || ""),
          backofficeAccess: decodedToken.backofficeAccess === true,
        });
      }
    }

    if (storedUserId) {
      setUserId(storedUserId);
    }

    setIsLoading(false);
  }, [hydrateFromCookie]);

  // Token que está na tela agora, para o "Voltar" comparar com o guardado na aba
  const sessionTokenRef = useRef<string | null>(null);
  useEffect(() => {
    sessionTokenRef.current = sessionToken;
  }, [sessionToken]);

  /**
   * Página de volta da memória do navegador ("Voltar"): compara a sessão da tela com a guardada na aba. Igual, não
   * mexe em nada (o perfil completo só existe na memória); diferente, lê de novo; sem sessão, limpa a tela.
   * No login por cookie, o JavaScript não vê a sessão: pergunta ao servidor, com a tela aberta como está.
   */
  const syncRestoredPage = useCallback((event: PageTransitionEvent) => {
    if (!event.persisted) return;
    if (USE_COOKIE) return void hydrateFromCookie();
    const storedToken = getTokenForPayload() || null;
    if (storedToken === sessionTokenRef.current) return;
    if (storedToken) hydrateSession();
    else handleAmnesia();
  }, [hydrateSession, hydrateFromCookie, handleAmnesia]);

  // -----------------------------------------------------------------------
  // [EVENTS & LIFECYCLE]: Escuta de Handoff (Hydrate) e Expiração (Amnésia)
  // -----------------------------------------------------------------------
  useEffect(() => {
    // 1. Executa a hidratação imediatamente no Mount
    hydrateSession();

    // 2. Define o listener para re-hidratação via Handoff (#xt=)
    const onSessionHydrated = () => {
      console.log("💧 [AuthContext] Evento 'session_hydrated' capturado. Re-hidratando estado...");
      hydrateSession();
    };

    window.addEventListener("session_hydrated", onSessionHydrated);
    window.addEventListener("session_expired", handleAmnesia);
    window.addEventListener("pageshow", syncRestoredPage);

    // 3. Cleanup rigoroso na desmontagem
    return () => {
      window.removeEventListener("session_hydrated", onSessionHydrated);
      window.removeEventListener("session_expired", handleAmnesia);
      window.removeEventListener("pageshow", syncRestoredPage);
    };
  }, [hydrateSession, handleAmnesia, syncRestoredPage]);

  // 🧹 FIX: Memoização do Value inteiro. Evita que o React dispare renders
  // em todos os componentes filhos apenas porque o Provider foi reavaliado.
  const contextValue = useMemo(
    () => ({
      sessionToken,
      userId,
      userProfile,
      isLoading,
      setSession,
      logout,
    }),
    [sessionToken, userId, userProfile, isLoading, setSession, logout],
  );

  return <FinancialAuthContext.Provider value={contextValue}>{children}</FinancialAuthContext.Provider>;
}

/**
 * Hook personalizado para usar em qualquer componente: sessão e perfil do cliente, `setSession` e `logout`.
 * Fora do FinancialAuthProvider, dá erro na hora, para o engano aparecer no desenvolvimento.
 */
export function useFinancialAuth() {
  const context = useContext(FinancialAuthContext);
  if (context === undefined) {
    throw new Error("useFinancialAuth deve ser usado dentro de um FinancialAuthProvider");
  }
  return context;
}
