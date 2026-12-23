/**
 * @fileoverview Login do módulo Screening
 * @path src/routes/backoffice_.screening.login.lazy.tsx
 *
 * Mesmo login Google do backoffice (mesmo visual da tela /backoffice/login). Entra quem está ativo
 * em `screening_users` e em `backoffice_users` (ver `ScreeningAuthContext`). Sem acesso: mostra o motivo e "Sair desta
 * conta"; a liberação é feita por um administrador do backoffice.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertCircle, Loader2, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WalletLogo } from "@/components/brand/WalletLogo";
import { useScreeningAuth } from "@/integrations/auth/ScreeningAuthContext";
import googleLogo from "@/assets/google-logo.svg";

export const Route = createLazyFileRoute("/backoffice_/screening/login")({
  component: ScreeningLogin,
});

function ScreeningLogin() {
  const navigate = useNavigate();
  const { loading, session, screeningUser, accessError, signInWithGoogle, signOut } = useScreeningAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Com acesso: vai para a lista
  useEffect(() => {
    if (!loading && screeningUser) navigate({ to: "/backoffice/screening" });
  }, [loading, screeningUser, navigate]);

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch {
      setError("Não foi possível abrir o login do Google. Tente novamente.");
      setSubmitting(false);
    }
  };

  const blocked = !!session && !screeningUser && !!accessError;

  return (
    <div className="flex min-h-screen items-center justify-center bg-accent px-4 py-8">
      <div className="w-full max-w-md">
        <div className="rounded-none border border-border bg-card p-8 shadow-md">
          <div className="mb-6 flex justify-center">
            <WalletLogo size="lg" withTagline centered asLink followTheme />
          </div>

          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-foreground">
            <ListChecks className="h-3.5 w-3.5" /> Screening
          </div>
          <h1 className="page-header-title mt-3">Acesso restrito</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Entre com sua conta corporativa <span className="font-bold text-foreground">@superbid.net</span> para
            avaliar os lotes pré-selecionados.
          </p>

          {(blocked || error) && (
            <div className="mt-5 flex items-start gap-2 rounded-none border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>{error || accessError}</div>
            </div>
          )}

          {blocked ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void signOut()}
              className="mt-6 h-12 w-full rounded-none border-border text-xs font-bold"
            >
              Sair desta conta
            </Button>
          ) : (
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={handleGoogle}
              disabled={submitting || loading}
              className="mt-6 h-12 w-full gap-3 rounded-none border-border font-bold text-foreground shadow-xs hover:border-primary hover:bg-primary hover:text-primary-foreground"
            >
              {submitting || loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-brand-accent" />
                  <span className="text-muted-foreground">{loading ? "Validando acesso..." : "Abrindo o Google…"}</span>
                </>
              ) : (
                <>
                  <img src={googleLogo} alt="" className="h-5 w-5" aria-hidden />
                  Entrar com conta corporativa
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
