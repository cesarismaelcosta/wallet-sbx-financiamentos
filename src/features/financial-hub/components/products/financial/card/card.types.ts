/**
 * @fileoverview Definição de Tipos - Jornada de Cartão
 * @path src/features/financial-hub/components/products/financial/card/card.types.ts
 * 
 * [ATUALIZAÇÃO DE DESIGN SYSTEM]:
 * - Neutral Purity & Zero-Radius: Propriedades customizadas de `theme` forçam a consistência de cores e bordas em todos os componentes do Card.
 * - Tipografia: Propriedades customizadas de `theme` forçam a consistência de fontes, pesos e tamanhos em todos os componentes do Card.
 * - Layout: Propriedades customizadas de `theme` forçam a consistência de espaçamentos, margens e paddings em todos os componentes do Card.
 *
 * Dados que a etapa de Cartão lê e grava: oferta, evento, regras do produto (vazias quando o produto não tem),
 * consentimentos, valores do simulador e resultado. O arquivo só descreve dados: não há `theme` aqui.
 * Usado por: steps/Step1Simulation.tsx.
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import type {
  ConsentConfig,
  Event,
  GatewayResult,
  HubData,
  HubEntity,
  Offer,
  PageConfigs,
  ProductRules,
} from "@/features/financial-hub/components/shared/types";

export interface CardWizardData extends HubData {
  page_configs: PageConfigs;
  offer: Partial<Offer>;
  rules: ProductRules | null; // o servidor manda null quando o produto não tem regras
  consent_configs: ConsentConfig[];
  simulationResult?: GatewayResult | null;

  // Estados Reativos do Simulador
  valorVeiculo: number;
  valorEntrada: number;
  parcelas: number;
  taxa: number;

  entity: HubEntity;
  event: Partial<Event>;
}