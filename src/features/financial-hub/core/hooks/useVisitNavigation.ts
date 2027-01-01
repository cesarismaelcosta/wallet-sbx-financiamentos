/**
 * @fileoverview useVisitNavigation — sai de uma jornada para outra página da Wallet gravando a visita
 * @path src/features/financial-hub/core/hooks/useVisitNavigation.ts
 *
 * Mesmo caminho do logo do cabeçalho (`PanelHeader.handleHeaderNavigation`) e dos botões de produto da home
 * (`produtos.index.lazy.tsx`, fluxo da vitrine): com sessão, `VISIT` pelo orquestrador; sem sessão, visita anônima
 * pela `public-gateway`. Em ambos mantém o `visit_id`/`visit_update_id` da URL atual e navega para a URL devolvida.
 * Não usa o histórico do navegador: funciona mesmo quando a Superbid abriu a Wallet em aba nova pela `/gate`.
 * Sessão vencida: vai para o login que o orquestrador devolve (`fallback_url`), como na home.
 * Usado por: `products/financial/card/steps/Step1Simulation.tsx` (botões "Início" e "Consultar outras ofertas").
 *
 * Histórico:
 * - 01/01/2027: utm_source passa a ser a rota da página em que o cliente estava (antes, journey_actions).
 * - 27/12/2026: criação.
 */

import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { callOrchestrator, callPublicVisit, signinUrlWithoutExpiredNotice } from "@/features/financial-hub/core/services/gateway";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { appPath } from "@/config/routes";
import type { CaughtError } from "@/features/financial-hub/components/shared/types";

/** Rótulo de onde veio o clique, gravado em `utm_campaign` (ex.: "card_home_click"). */
type Campaign = string;

/**
 * Devolve `go(target, campaign)` e `busy` (o destino em andamento, para mostrar carregando no botão).
 * `target` é a rota da Wallet com os parâmetros (ex.: "/produtos/ofertas?flow=Cartão").
 */
export function useVisitNavigation() {
  const navigate = useNavigate();
  const { sessionToken } = useFinancialAuth();
  const [busy, setBusy] = useState<string | null>(null);

  /** Leva a URL devolvida para a navegação da SPA, mantendo os parâmetros dela (visit_id, flow…). */
  const navigateTo = (url: string) => {
    const target = new URL(url, window.location.origin);
    navigate({ to: target.pathname as never, search: Object.fromEntries(target.searchParams.entries()) as never });
  };

  /** Grava a visita e navega. Em erro sem login de volta, só libera o botão. */
  const go = async (target: string, campaign: Campaign) => {
    if (busy) return;
    setBusy(target);
    const currentHref = window.location.href;
    const params = new URLSearchParams(window.location.search);
    const visitId = params.get("visit_id");
    const visitUpdateId = params.get("visit_update_id");
    const context = { utm_source: window.location.pathname, utm_medium: "navigation", utm_campaign: campaign };
    const flow = new URL(target, window.location.origin).searchParams.get("flow");
    try {
      if (!sessionToken) {
        const visit = await callPublicVisit({ target_url: target, origin_url: currentHref, visit_id: visitId, interaction_context: context });
        const url = new URL(visit.url, window.location.origin);
        if (flow) url.searchParams.set("flow", flow);
        navigateTo(url.toString());
        return;
      }
      const response = await callOrchestrator(
        {
          action: "VISIT",
          target_url: target,
          origin_url: currentHref,
          ...(visitId && { visit_id: visitId }),
          ...(visitUpdateId && { visit_update_id: visitUpdateId }),
          interaction_context: { origin_url: currentHref, ...context },
        },
        "POST",
      );
      if (!response?.url) throw new Error("URL de visita ausente na resposta do orquestrador.");
      if (response.state) setFastPathState(response.state);
      const url = new URL(response.url, window.location.origin);
      if (flow) url.searchParams.set("flow", flow);
      navigateTo(url.toString());
    } catch (caught: unknown) {
      const error = caught as CaughtError;
      if (error && (error.code === "SESSION_EXPIRED" || error.code === "UNAUTHORIZED") && error.fallback_url) {
        window.location.href = sessionToken ? appPath(error.fallback_url) : signinUrlWithoutExpiredNotice(error.fallback_url);
        return;
      }
      console.error("[useVisitNavigation]", error?.code ?? "erro");
    } finally {
      setBusy(null);
    }
  };

  return { go, busy };
}
