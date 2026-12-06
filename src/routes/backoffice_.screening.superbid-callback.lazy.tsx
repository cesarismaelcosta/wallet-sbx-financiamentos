/**
 * @fileoverview Screening — volta do login da Superbid
 * @path src/routes/backoffice_.screening.superbid-callback.lazy.tsx
 *
 * A Superbid (Keycloak) devolve aqui com `code` e `state`. Esta página só guarda a volta
 * (`saveLoginReturn`) e vai na hora para a tela do Screening de onde a pessoa saiu: lá a janela de
 * financiamento reabre e faz a troca pelo token ("Entrando no Webdesk…" dentro da janela).
 * Não mostra nada (sem spinner no meio da tela).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { saveLoginReturn } from "@/features/screening/superbid-login";

export const Route = createLazyFileRoute("/backoffice_/screening/superbid-callback")({
  component: SuperbidCallbackPage,
});

function SuperbidCallbackPage() {
  const navigate = useNavigate();
  // Uma vez só (o efeito pode rodar 2 vezes em desenvolvimento)
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const back = saveLoginReturn(new URLSearchParams(window.location.search));
    window.history.replaceState(null, "", back);
    void navigate({ to: back as never, replace: true });
  }, [navigate]);

  return null;
}
