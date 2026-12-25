/**
 * @fileoverview Login do módulo Screening (sessão Google + acesso em screening_users e backoffice_users)
 * @path src/integrations/auth/ScreeningAuthContext.tsx
 *
 * Mesmo login Google do backoffice (mesma sessão do Supabase Auth), com o acesso decidido por
 * `screening_users` e `backoffice_users` (RPC `get_screening_session`): precisa estar ativo nos dois
 * [23/12/2026; antes, só em screening_users]. Inativar no backoffice tira o acesso ao Screening.
 *
 * Diferença do `AuthContext` do backoffice: sem acesso ao Screening, a sessão do Supabase NÃO é
 * encerrada (ela é a mesma do backoffice; encerrar derrubaria o backoffice junto). A tela de login
 * mostra o erro e o botão "Sair desta conta".
 *
 * Superbid (financiamento): enquanto há usuário do Screening, a sessão da Superbid desta aba é
 * renovada (`startSuperbidKeepAlive`); "Sair" sai da Superbid também (`superbidLogout`).
 *
 * Histórico:
 * - 25/12/2026: a RPC get_screening_session deixa de aceitar service_role (v100).
 *
 * -------------------------------------------------------------------------
 * [BANCO] Migration: 20261217210000_baseline.sql (incorporou a 20261223190000)
 * -------------------------------------------------------------------------
 * RPC get_screening_session — versão 2 (23/12/2026: exige cadastro ativo no backoffice)
 * Confere, na ordem: sessão, login Google, cadastro em screening_users, cadastro ativo no Screening e
 * cadastro ativo no backoffice. Devolve e-mail, nome e perfil, ou { error: código }.
 *
 * CREATE OR REPLACE FUNCTION public.get_screening_session()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_email text := auth.jwt() ->> 'email';
 *   v_user public.screening_users%rowtype;
 * begin
 *   if v_email is null then
 *     return jsonb_build_object('error', 'token_ausente_ou_invalido');
 *   end if;
 *   if not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
 *      or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
 *     return jsonb_build_object('error', 'login_google_obrigatorio');
 *   end if;
 *   select * into v_user from public.screening_users where lower(email) = lower(v_email);
 *   if not found then
 *     return jsonb_build_object('error', 'user_does_not_exist');
 *   elsif not v_user.is_active then
 *     return jsonb_build_object('error', 'user_inactive');
 *   elsif not public.has_active_backoffice_user(v_email) then
 *     return jsonb_build_object('error', 'backoffice_user_required');
 *   end if;
 *   return jsonb_build_object('email', lower(v_user.email), 'name', v_user.name, 'role', v_user.role);
 * end;
 * $function$;
 * REVOKE EXECUTE ON FUNCTION public.get_screening_session() FROM public, anon, service_role;
 * GRANT EXECUTE ON FUNCTION public.get_screening_session() TO authenticated;
 *
 * Função current_screening_actor — versão 2 (23/12/2026: exige cadastro ativo no backoffice)
 * Quem chama, para as demais RPCs do módulo (get/save_screening_*). Vazio = sem acesso.
 *
 * CREATE OR REPLACE FUNCTION public.current_screening_actor()
 *  RETURNS TABLE(email text, name text, role text)
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_email text := auth.jwt() ->> 'email';
 * begin
 *   if v_email is null
 *      or not coalesce((auth.jwt() -> 'amr') @> '[{"method":"oauth"}]'::jsonb, false)
 *      or not coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false) then
 *     return;
 *   end if;
 *   return query
 *   select lower(u.email), u.name, u.role
 *     from public.screening_users u
 *    where lower(u.email) = lower(v_email)
 *      and u.is_active = true
 *      and public.has_active_backoffice_user(u.email);
 * end;
 * $function$;
 *
 * Função has_active_backoffice_user — versão 1 (23/12/2026)
 * A regra num lugar só; usada pelas funções de acesso do Screening. Sem execute para o navegador.
 *
 * CREATE OR REPLACE FUNCTION public.has_active_backoffice_user(p_email text)
 *  RETURNS boolean
 *  LANGUAGE sql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 *   select exists (
 *     select 1 from public.backoffice_users b
 *      where lower(b.email) = lower(btrim(p_email))
 *        and b.is_active = true
 *   );
 * $function$;
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { ScreeningRole } from "@/features/screening/screening-api";
import { startSuperbidKeepAlive, superbidLogout } from "@/features/screening/superbid-login";

// =========================================================================
// [1] TIPOS
// =========================================================================

export type ScreeningUser = { email: string; name: string | null; role: ScreeningRole; avatar?: string | null };

type ScreeningAuthValue = {
  session: Session | null;
  screeningUser: ScreeningUser | null;
  /** Primeira checagem (sessão + acesso) ainda em andamento. */
  loading: boolean;
  /** Mensagem de acesso negado (sem cadastro, inativo, sem backoffice, login não Google). */
  accessError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
};

const ScreeningAuthContext = createContext<ScreeningAuthValue | undefined>(undefined);

/** Código da RPC → mensagem da tela de login. */
const ACCESS_ERRORS: Record<string, string> = {
  user_does_not_exist: "Seu e-mail não tem acesso ao Screening. Peça a liberação a um administrador do backoffice.",
  user_inactive: "Seu acesso ao Screening está desativado.",
  backoffice_user_required: "Seu cadastro no backoffice não existe ou está inativo. Peça a liberação a um administrador do backoffice.",
  login_google_obrigatorio: "Entre com a conta Google corporativa.",
  token_ausente_ou_invalido: "Sua sessão expirou. Entre de novo.",
};

// =========================================================================
// [2] PROVEDOR
// =========================================================================

export function ScreeningAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [screeningUser, setScreeningUser] = useState<ScreeningUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  // E-mail já validado: renovação do token (TOKEN_REFRESHED) não consulta o banco de novo
  const validatedEmailRef = useRef<string | null>(null);

  /** Confere o acesso ao Screening para a sessão atual. */
  const validate = useCallback(async (current: Session) => {
    const email = current.user.email?.toLowerCase() ?? null;
    setSession(current);
    if (email && validatedEmailRef.current === email) return;

    const { data, error } = await supabase.rpc("get_screening_session");
    const result = (data ?? {}) as { error?: string; email?: string; name?: string | null; role?: ScreeningRole };
    if (error || result.error || !result.role) {
      if (error) console.error("[screening] Falha ao validar acesso:", error.message);
      validatedEmailRef.current = null;
      setScreeningUser(null);
      setAccessError(ACCESS_ERRORS[result.error ?? ""] || "Não foi possível validar seu acesso. Tente novamente.");
    } else {
      validatedEmailRef.current = email;
      const meta = (current.user.user_metadata || {}) as { avatar_url?: string; picture?: string };
      setScreeningUser({
        email: String(result.email),
        name: result.name ?? null,
        role: result.role,
        avatar: meta.avatar_url || meta.picture || null,
      });
      setAccessError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data: { session: current } }) => {
      if (!mounted) return;
      if (current) void validate(current);
      else setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, current) => {
      if (!mounted) return;
      if (current && (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
        void validate(current);
      } else if (!current) {
        validatedEmailRef.current = null;
        setSession(null);
        setScreeningUser(null);
        setAccessError(null);
        setLoading(false);
      }
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [validate]);

  const signInWithGoogle = useCallback(async () => {
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/backoffice/screening/login` },
    });
  }, []);

  // Sessão da Superbid (financiamento) fica ativa enquanto o Screening estiver aberto e logado
  useEffect(() => {
    if (!screeningUser) return;
    return startSuperbidKeepAlive();
  }, [screeningUser]);

  const signOut = useCallback(async () => {
    validatedEmailRef.current = null;
    // Sai da Superbid antes (a Edge Function precisa da sessão do Supabase)
    await superbidLogout();
    await supabase.auth.signOut();
    setSession(null);
    setScreeningUser(null);
    setAccessError(null);
  }, []);

  return (
    <ScreeningAuthContext.Provider value={{ session, screeningUser, loading, accessError, signInWithGoogle, signOut }}>
      {children}
    </ScreeningAuthContext.Provider>
  );
}

/** Contexto do login do Screening (só dentro de `ScreeningAuthProvider`). */
export const useScreeningAuth = () => useContext(ScreeningAuthContext)!;
