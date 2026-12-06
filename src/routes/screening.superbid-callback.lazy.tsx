/**
 * @fileoverview Screening — volta do login da Superbid
 * @path src/routes/screening.superbid-callback.lazy.tsx
 *
 * A Superbid (Keycloak) devolve aqui com `code` e `state`. `finishSuperbidLogin` confere o state,
 * troca o código pelo token (Edge Function screening-financing) e volta para a tela de onde a
 * pessoa saiu, que reabre a janela de financiamento. Login no popup (`loginWithPopup`): só manda
 * code/state ao Screening por BroadcastChannel e fecha a janela (a troca é feita lá). Trata a volta uma vez só (useRef e, em
 * `finishSuperbidLogin`, o mesmo code reaproveita a troca em andamento).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { finishSuperbidLogin, isPopupLogin, LOGIN_CHANNEL, type LoginMessage } from "@/features/screening/superbid-login";
import { ScreeningError, screeningErrorMessage } from "@/features/screening/screening-api";

export const Route = createLazyFileRoute("/screening/superbid-callback")({
  component: SuperbidCallbackPage,
});

function SuperbidCallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  // Trata a volta uma vez só (o efeito pode rodar 2 vezes em desenvolvimento)
  const started = useRef(false);
  const [popupDone, setPopupDone] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Popup: só avisa o Screening (que faz a troca pelo token) e fecha esta janela
    if (isPopupLogin()) {
      const params = new URLSearchParams(window.location.search);
      const msg: LoginMessage = { type: "superbid-login", code: params.get("code"), state: params.get("state"), error: params.get("error") };
      const channel = new BroadcastChannel(LOGIN_CHANNEL);
      channel.postMessage(msg);
      channel.close();
      setPopupDone(true);
      window.close();
      return;
    }
    finishSuperbidLogin(new URLSearchParams(window.location.search))
      .then((back) => {
        window.history.replaceState(null, "", back);
        void navigate({ to: back as never, replace: true });
      })
      .catch((err: Error) => setError(err instanceof ScreeningError ? err.message : screeningErrorMessage(err.message)));
  }, [navigate]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      {popupDone ? (
        <p>Login concluído. Pode fechar esta janela.</p>
      ) : error ? (
        <>
          <AlertCircle className="h-6 w-6 text-destructive" />
          <p>{error}</p>
          <Button variant="outline" className="rounded-none" onClick={() => void navigate({ to: "/screening" })}>Voltar ao Screening</Button>
        </>
      ) : (
        <>
          <Loader2 className="h-6 w-6 animate-spin" />
          <p>Entrando no Webdesk…</p>
        </>
      )}
    </div>
  );
}
