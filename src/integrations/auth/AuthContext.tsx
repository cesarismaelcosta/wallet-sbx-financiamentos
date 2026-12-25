/**
 * @fileoverview Provedor de Autenticação Corporativa (AuthContext)
 * @path src/integrations/auth/AuthContext.tsx
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-TRUST HYBRID SESSION MANAGEMENT
 * =========================================================================
 * Este módulo gerencia o estado global de autenticação do Backoffice.
 * 
 * [DIRETRIZES DE SEGURANÇA E HIGIENE]:
 * 1. {Schema Obfuscation}: O frontend NUNCA consulta a tabela `backoffice_users`
 *    diretamente para evitar vazamento de estrutura (Nomes de Colunas/Tipos).
 * 2. {Auditoria Híbrida via Borda}: O front-end valida a sessão de forma blindada
 *    via RPC (Cofre) e delega o registro de telemetria geográfica completa
 *    (País, Estado, Cidade, IP e Dispositivo) para a RPC `log_access_event`
 *    [2026-09-17: migrado da Edge Function `log-access`, que foi reaproveitada
 *    para outro papel — ver `supabase/functions/log-access/index.ts`].
 *    [20261120220000]: a RPC pega o IP de `cf-connecting-ip` (Cloudflare) antes de
 *    qualquer cabeçalho enviado pelo cliente — mesma regra SBXW-17 das Edge
 *    Functions; `x-client-ip` não é mais lido. User-agent limitado a 500 caracteres.
 * 3. {Pedido de acesso}: quem entra com Google e NÃO está em `backoffice_users`
 *    (`user_does_not_exist`) mantém a sessão do Supabase só para pedir acesso
 *    (`accessRequestEmail`); não vê nada do backoffice (as RPCs e o RLS exigem
 *    usuário ativo). Usuário inativo continua sendo desconectado.
 *    Execução só para `authenticated`.
 * 3. {Memory Cache}: O `sessionStorage` atua como sentinela para impedir 
 *    remounts do React (Lazy Loading) de bombardearem o banco de dados.
 * 
 * [CORREÇÕES DO RELATÓRIO DE AUDITORIA]:
 * - Remoção do ILIKE na Stored Procedure (Prevenção de Wildcard Bypass).
 * - Resolução de conflitos de parâmetros (Overload) no PostgreSQL.
 * - Captura nativa de geolocalização rica na borda via Edge Function.
 * 
 * =========================================================================
 * ⚙️ DEPENDÊNCIA DE INFRAESTRUTURA (POSTGRESQL RPC)
 * =========================================================================
 * Para que este contexto funcione, a seguinte Stored Procedure DEVE existir 
 * no Supabase SQL Editor:
 * 
 * [BANCO] get_backoffice_session — migração 20261123140000 (só sessão de login Google)
 * CREATE OR REPLACE FUNCTION public.get_backoffice_session()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_caller_email text := auth.jwt() ->> 'email';
 *   v_user_record record;
 * begin
 *   if v_caller_email is null then
 *     return jsonb_build_object('error', 'token_ausente_ou_invalido');
 *   end if;
 *   if not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
 *      or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
 *     return jsonb_build_object('error', 'login_google_obrigatorio');
 *   end if;
 *   select * into v_user_record from public.backoffice_users where lower(email) = lower(v_caller_email);
 *   if not found then
 *     return jsonb_build_object('error', 'user_does_not_exist');
 *   elsif v_user_record.is_active = false then
 *     return jsonb_build_object('error', 'user_inactive');
 *   end if;
 *   return jsonb_build_object(
 *     'email', v_user_record.email,
 *     'name', v_user_record.name,
 *     'role', v_user_record.role,
 *     'is_active', v_user_record.is_active,
 *     'allowed_partners', v_user_record.allowed_partners,
 *     'allowed_products', v_user_record.allowed_products
 *   );
 * end;
 * $function$;
 * -- EXECUTE: authenticated (postgres dono)
 * =========================================================================
 *
 * [BANCO] RPCs que a tela chama (assinatura e retorno; corpo no baseline,
 * supabase/migrations/20261217210000_baseline.sql):
 *   log_access_event(p_event text, p_success boolean default true, p_origin_page text default null,
 *     p_origin_function text default null, p_failure_reason text default null) -> void
 *
 * Histórico:
 * - 25/12/2026: SQL de get_backoffice_session igual ao do banco (v104).
 * - 25/12/2026: assinatura da RPC log_access_event no cabeçalho.
 * - 25/12/2026: SQL de get_backoffice_session igual ao do banco de DEV (login Google) (v104).
 * 
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createContext, useCallback, useContext, useState, type ReactNode, useEffect, useRef } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { NullableRpcArgs, RpcArgs } from "@/integrations/supabase/client";

// =========================================================================
// 🛡️ TIPAGENS RIGOROSAS
// =========================================================================

export type BackofficeUser = {
  email: string;
  name: string;
  role: "admin" | "manager" | "viewer";
  is_active: boolean;
  allowed_partners: string[];
  allowed_products: string[];
  avatar?: string | null;
};

type AuthContextValue = {
  session: Session | null;
  authorizationLoading: boolean;
  domainError: string | null;
  backofficeUser: BackofficeUser | null;
  isBackofficeAllowed: boolean;
  authLoading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  validateUserAccess: (session: Session) => Promise<void>;
  clearDomainError: () => void;
  /** E-mail logado com Google que ainda não é usuário do backoffice (pode pedir acesso). */
  accessRequestEmail: string | null;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authorizationLoading, setAuthorizationLoading] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [backofficeUser, setBackofficeUser] = useState<BackofficeUser | null>(null);
  const [isBackofficeAllowed, setIsBackofficeAllowed] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [accessRequestEmail, setAccessRequestEmail] = useState<string | null>(null);
  // E-mail já validado como "sem cadastro": não revalida de novo (cada validação troca a tela
  // de login pela rodinha do layout e a remonta, o que validava outra vez em loop).
  const accessRequestRef = useRef<string | null>(null);
  useEffect(() => { accessRequestRef.current = accessRequestEmail; }, [accessRequestEmail]);

  // Trava para evitar disparos duplicados de log na mesma sessão de navegação
  const hasLoggedThisSession = useRef(false);
  // Usuário atual para o listener do Supabase (criado uma vez na montagem): sem o ref, o
  // listener lia sempre o valor inicial (null) e revalidava a cada volta à aba.
  const backofficeUserRef = useRef<BackofficeUser | null>(null);
  useEffect(() => { backofficeUserRef.current = backofficeUser; }, [backofficeUser]);

  // =========================================================================
  // 🔄 CICLO DE VIDA E SINCRONIZAÇÃO DE SESSÃO
  // =========================================================================
  useEffect(() => {
    let mounted = true;
    
    // Inicialização silenciosa
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (mounted && session) validateUserAccess(session);
      else if (mounted) setAuthLoading(false);
    });

    // Escuta ativa de eventos de autenticação
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (mounted) {
        if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
          validateUserAccess(session);
        } else if (!session) {
          setSession(null);
          setBackofficeUser(null);
          setIsBackofficeAllowed(false);
          setAccessRequestEmail(null);
          setAuthLoading(false);
          sessionStorage.removeItem('auth_validated_once');
          hasLoggedThisSession.current = false;
        }
      }
    });
    
    return () => { 
      mounted = false; 
      subscription.unsubscribe(); 
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- assinatura de sessão criada uma vez na montagem
  }, []);

  // =========================================================================
  // 🔐 MOTOR DE VALIDAÇÃO DE IDENTIDADE E CARGO (RPC + EDGE LOG GEOGRÁFICO)
  // =========================================================================
  const validateUserAccess = async (session: Session) => {
    const email = session.user.email?.toLowerCase();
    const alreadyValidated = sessionStorage.getItem('auth_validated_once') === 'true';
    
    // 🛑 CACHE MEMORY: Impede refetches desnecessários ativados pelo Router (Lazy Loading)
    const current = backofficeUserRef.current;
    if (current && current.email?.toLowerCase() === email && alreadyValidated) {
      setSession(session); // mantém o token renovado (TOKEN_REFRESHED) sem revalidar no banco
      return;
    }
    if (email && accessRequestRef.current === email) {
      setSession(session); // pedido de acesso: já validado como sem cadastro
      return;
    }

    setAuthorizationLoading(true);
    setDomainError(null);

    const eventType = alreadyValidated ? 'refresh' : 'login';
    
    // 1. Validação de Acesso via RPC
    const { data: userData, error: rpcError } = await supabase.rpc('get_backoffice_session');

    const responseData = userData as Record<string, unknown> | null;
    const jsonError = responseData?.error ? String(responseData.error) : null;
    const errorMsg = rpcError?.message || jsonError;

    if (rpcError || jsonError) {
      console.error("🚨 [AuthGuard] - Acesso Recusado:", errorMsg);
      const canRequest = jsonError === 'user_does_not_exist';
      setDomainError(
        canRequest ? null
        : errorMsg?.includes('user_inactive') ? "Usuário inativo."
        : errorMsg?.includes('login_google_obrigatorio') ? "Entre com a conta Google corporativa."
        : "Acesso corporativo negado."
      );
      
      // 2. Auditoria de Falha via RPC (Captura Geolocalização Completa na Borda)
      if (!hasLoggedThisSession.current) {
        // 🛡️ [FIX - 2026-09-17]: `supabase.rpc(...)` NÃO devolve uma Promise
        // de verdade — é um query builder que só implementa `.then()`
        // (thenable), sem `.catch()`. Chamar `.catch()` nele lança
        // "TypeError: ...catch is not a function" de forma SÍNCRONA, o que
        // interrompia validateUserAccess antes de setBackofficeUser/
        // setAuthLoading(false) rodarem — página presa em loading pra
        // sempre. Erro (se houver) é tratado dentro do próprio `.then()`.
        supabase.rpc('log_access_event', {
          p_event: eventType,
          p_success: false,
          p_origin_page: window.location.pathname,
          p_origin_function: "validateUserAccess",
          p_failure_reason: errorMsg
        } as RpcArgs<"log_access_event">).then(({ error }) => { if (error) console.error(error); });
        hasLoggedThisSession.current = true;
      }

      setBackofficeUser(null);
      setIsBackofficeAllowed(false);
      sessionStorage.removeItem('auth_validated_once');
      if (canRequest) {
        // Mantém a sessão só para o pedido de acesso (tela de login)
        setSession(session);
        setAccessRequestEmail(email || null);
      } else {
        setAccessRequestEmail(null);
        await supabase.auth.signOut();
      }
    } else if (userData) {  
      // 2. Auditoria de Sucesso via RPC (Captura Geolocalização Completa na Borda)
      if (!hasLoggedThisSession.current) {
        // 🛡️ [FIX - 2026-09-17]: mesmo motivo do bloco de falha acima —
        // `.catch()` não existe no builder de `supabase.rpc(...)`.
        supabase.rpc('log_access_event', {
          p_event: eventType,
          p_success: true,
          p_origin_page: window.location.pathname,
          p_origin_function: "validateUserAccess",
          p_failure_reason: null
        } satisfies NullableRpcArgs<"log_access_event"> as unknown as RpcArgs<"log_access_event">).then(({ error }) => { if (error) console.error(error); });
        hasLoggedThisSession.current = true;
      }
      
      setBackofficeUser(userData as unknown as BackofficeUser);
      setAccessRequestEmail(null);
      setIsBackofficeAllowed(true); 
      setSession(session);
      sessionStorage.setItem('auth_validated_once', 'true');
    }
    
    setAuthorizationLoading(false);
    setAuthLoading(false);
  };

  // =========================================================================
  // 🚪 AÇÕES DE LOGIN E LOGOUT
  // =========================================================================
  const signInWithGoogle = useCallback(async () => {
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/backoffice/login` },
    });
  }, []);

  const signOut = useCallback(async () => {
    // Registra o logout via RPC preservando a geolocalização
    // 🛡️ [FIX - 2026-09-17]: `.catch()` não existe no builder de
    // `supabase.rpc(...)` (só implementa `.then()`) — ver nota em
    // validateUserAccess acima.
    supabase.rpc('log_access_event', {
      p_event: "logout",
      p_success: true,
      p_origin_page: window.location.pathname,
      p_origin_function: "signOut",
      p_failure_reason: null
    } satisfies NullableRpcArgs<"log_access_event"> as unknown as RpcArgs<"log_access_event">).then(({ error }) => { if (error) console.error(error); });

    hasLoggedThisSession.current = false;
    await supabase.auth.signOut();
    setSession(null);
    setBackofficeUser(null);
    setIsBackofficeAllowed(false);
    setAccessRequestEmail(null);
    sessionStorage.removeItem('auth_validated_once');
  }, []);

  return (
    <AuthContext.Provider value={{ 
      session, 
      authorizationLoading, 
      domainError, 
      backofficeUser, 
      isBackofficeAllowed, 
      authLoading, 
      signInWithGoogle, 
      signOut, 
      validateUserAccess, 
      clearDomainError: () => setDomainError(null),
      accessRequestEmail,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext)!;