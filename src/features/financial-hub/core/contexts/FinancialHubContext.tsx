/**
 * @fileoverview Contexto Global da Simulação (Fonte de Verdade Neutra)
 * @path src/features/financial-hub/core/contexts/FinancialHubContext.tsx
 * * * MOTIVO DA EXISTÊNCIA:
 * Atuar como a memória central (Store) da jornada do usuário. Ele guarda os 
 * dados brutos da API (simData) e as chaves de controle de UI.
 *
 * Usado por: FinancialHubLayout, FinancialHubDataInjector e as 7 telas de jornada (cartão, simulação, veículos,
 * imóveis, auto-equity, home-equity e seguro auto).
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { createContext, useContext } from "react";
import { HubData } from "@/features/financial-hub/components/shared/types";

/** Dados da jornada + controle da cortina (esqueleto) do layout. */
export type HubContextValue = HubData & {
  setIsOrchestratorHydrating?: (value: boolean) => void;
};

// 1. Criação do Contexto React
// AJUSTE: Iniciamos com 'undefined' em vez de 'null'. 
// 'undefined' significa que não há Provider por perto. 'null' significará que os dados estão carregando.
export const FinancialHubContext = createContext<HubContextValue | undefined>(undefined);

// 2. Hook Customizado (Atalho com Failsafe)
export function useProductConsult() {
  const context = useContext(FinancialHubContext);
  
  // 3. O Failsafe (Trava de Segurança)
  // Se o contexto for undefined, significa que esqueceram de envelopar o componente no Provider.
  if (context === undefined) {
    throw new Error(
      "CRÍTICO: useProductConsult foi chamado fora do FinancialHubContext.Provider. " +
      "Certifique-se de que o componente atual está envelopado pelo Layout da jornada."
    );
  }

  return context;
}