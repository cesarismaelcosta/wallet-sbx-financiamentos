/**
 * @fileoverview Tipos dos cards da tela Simulações (um card por produto em products/<tipo>/<produto>/simulations/)
 * @path src/features/financial-hub/components/shared/simulations/types.ts
 *
 * Histórico:
 * - 28/12/2026: `customerName`, para a mensagem do WhatsApp dos produtos da FlowCredi (v165).
 * - 28/12/2026: card do seguro com o selo de parceria (`partnership`) e sem a data de referência, que não usa mais.
 * - 28/12/2026: `partnership` só com selos diferentes na aba; com um só, fica no alto da tela.
 * - 28/12/2026: `partnership` vai sempre para o card.
 * - 28/12/2026: `partnership`, o selo de parceria no card.
 * - 26/12/2026: criação.
 */

import type { CustomerSimulation, PartnerRedirect, Partnership } from "@/features/financial-hub/simulations/simulation-rules";

/** Propriedades comuns aos cards de simulação dos produtos. */
export interface ProductSimulationCardProps {
  simulation: CustomerSimulation;
  onSimulateAgain: () => void;
  simulating: boolean;
  error: string | null;
  /** Abre o painel lateral com o detalhe do lote (só nas publicadas, com lote). Sem ela, foto e título não abrem nada. */
  onOpenDetail?: () => void;
  /** Selo de parceria da simulação. Nulo: a aba tem um selo só, que fica no alto da tela, ou não há parceria (cartão). */
  partnership?: Partnership | null;
  /** Nome do cliente logado, para a mensagem do WhatsApp (FlowCredi). */
  customerName?: string | null;
  /** Data de referência das regras (validade, vigência); padrão = agora. */
  now?: Date;
}

/** Propriedades do card do seguro (uma consulta, com ou sem ida ao site do parceiro). */
export interface InsuranceRedirectCardProps {
  redirect: PartnerRedirect;
  onSimulateAgain: () => void;
  simulating: boolean;
  error: string | null;
  /** Selo de parceria da consulta. Nulo: a aba tem um selo só, que fica no alto da tela. */
  partnership?: Partnership | null;
}
