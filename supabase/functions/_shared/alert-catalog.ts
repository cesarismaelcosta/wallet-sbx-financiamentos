/**
 * @fileoverview Catálogo dos alertas de sistema: grupos e alertas de cada grupo
 * @path supabase/functions/_shared/alert-catalog.ts
 *
 * Ponto único: o envio (`_shared/alert.ts`) e a tela Alertas do Sistema
 * (`src/routes/backoffice.alerts.lazy.tsx`) leem daqui. Arquivo sem dependências (nem Deno, nem
 * navegador), para servir aos dois.
 *
 * [ALERTA NOVO]: inclua uma linha em `ALERTS` com o grupo dele e use a chave em
 * `sendSystemAlert({ alert: "..." })`. Sem a chave, o código não compila.
 *
 * [GRUPOS]: os códigos de `ALERT_GROUPS` são os mesmos do CHECK da coluna
 * `notification_alert_recipients.alert_categories`. Grupo novo = mudar aqui e no banco.
 *
 * [HISTÓRICO]
 * - 2026-12-23: criado. Antes, todo alerta ia para todos os destinatários (categoria 'ALL').
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

export const ALERT_GROUPS = {
  ACCESS: {
    label: "Acesso",
    description: "Usuários criados ou alterados no backoffice e no Screening.",
  },
  INTEGRATION: {
    label: "Integração",
    description: "Falhas de comunicação com parceiros, Superbid, e-mail e configuração.",
  },
  OPERATION: {
    label: "Operação",
    description: "Cadastro ou dado que impede uma proposta ou uma oferta.",
  },
  SECURITY: {
    label: "Segurança",
    description: "Login inválido, origem não permitida, assinatura inválida e excesso de chamadas.",
  },
} as const;

export type AlertGroup = keyof typeof ALERT_GROUPS;

export const ALERT_GROUP_CODES = Object.keys(ALERT_GROUPS) as AlertGroup[];

type AlertDefinition = {
  group: AlertGroup;
  /** Nome do alerta na tela. */
  name: string;
  /** De onde vem (arquivo em `supabase/functions`, ou da tela). */
  source: string;
  /** Quando dispara. */
  when: string;
};

export const ALERTS = {
  // Acesso
  backoffice_user_changed: {
    group: "ACCESS",
    name: "Usuário do backoffice criado ou alterado",
    source: "manage-backoffice-users/index.ts",
    when: "Cadastro, pedido liberado, ativação, inativação, troca de perfil ou de permissões.",
  },
  screening_user_changed: {
    group: "ACCESS",
    name: "Usuário do Screening criado ou alterado",
    source: "manage-backoffice-users/index.ts",
    when: "Cadastro, ativação, inativação, troca de perfil ou de e-mail. Mudança só nas preferências do e-mail diário não dispara.",
  },

  // Integração
  terms_token_refused: {
    group: "INTEGRATION",
    name: "FlowCredi: token recusado na API de Termos",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Termos responde 401 ou 403.",
  },
  process_token_refused: {
    group: "INTEGRATION",
    name: "FlowCredi: token recusado na API de Processos",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Processos responde 401 ou 403.",
  },
  webhook_token_missing: {
    group: "INTEGRATION",
    name: "FlowCredi (webhook): token ausente",
    source: "financial-gateway-webhook/flowcredi-service.ts",
    when: "Chega um aviso e o token não está configurado. No máximo um por hora em cada instância.",
  },
  webhook_token_refused: {
    group: "INTEGRATION",
    name: "FlowCredi (webhook): token recusado na API de Bancos",
    source: "financial-gateway-webhook/flowcredi-service.ts",
    when: "A consulta do status responde 401 ou 403. No máximo um por hora em cada instância.",
  },
  email_dead_letter: {
    group: "INTEGRATION",
    name: "E-mail que falhou em todas as tentativas",
    source: "notification-gateway/index.ts",
    when: "Uma notificação esgota as tentativas de envio e vira dead_letter.",
  },
  offer_search_error: {
    group: "INTEGRATION",
    name: "Erro na busca de ofertas",
    source: "produtos.ofertas.lazy.tsx, pela notification-system-message",
    when: "A lista de ofertas falha na tela do usuário (aviso enviado pelo navegador).",
  },
  gate_integration_error: {
    group: "INTEGRATION",
    name: "Gate: falha na jornada",
    source: "financial-gateway-gate/index.ts",
    when: "Códigos SBX_LOADER_FAIL_*, ORCHESTRATOR_FAIL_*, CONFIG_ERROR, GENERIC_ERROR e qualquer código sem grupo próprio.",
  },

  // Operação
  vehicle_code_invalid: {
    group: "OPERATION",
    name: "Fandi: código do modelo FIPE ou Molicar inválido",
    source: "financial-gateway/fandi-service.ts",
    when: "O parceiro recusa a simulação pelo código do veículo.",
  },
  seller_not_registered: {
    group: "OPERATION",
    name: "Fandi: vendedor não cadastrado",
    source: "financial-gateway/fandi-service.ts",
    when: "O parceiro recusa a simulação porque o vendedor não existe na base dele.",
  },
  proposal_invalid_data: {
    group: "OPERATION",
    name: "FlowCredi: proposta recusada por dado inválido",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Processos responde 400.",
  },
  proposal_without_process: {
    group: "OPERATION",
    name: "FlowCredi: proposta criada sem número de processo",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Processos responde 201 sem processoId.",
  },
  bank_status_unmapped: {
    group: "OPERATION",
    name: "FlowCredi: status de banco sem de-para",
    source: "financial-gateway-webhook/flowcredi-service.ts",
    when: "Chega um status que não está em result_partner_types. No máximo um por hora em cada instância.",
  },
  gate_offer_error: {
    group: "OPERATION",
    name: "Gate: oferta não encontrada, indisponível ou pedido inválido",
    source: "financial-gateway-gate/index.ts",
    when: "Códigos OFFER_NOT_FOUND, OFFER_NOT_AVAILABLE e BAD_REQUEST.",
  },

  // Segurança
  gate_session_expired: {
    group: "SECURITY",
    name: "Gate: login inválido",
    source: "financial-gateway-gate/index.ts",
    when: "Token da Superbid vencido ou inválido (código SESSION_EXPIRED).",
  },
  gate_origin_not_allowed: {
    group: "SECURITY",
    name: "Gate: origem não permitida",
    source: "financial-gateway-gate/index.ts",
    when: "Chamada vinda de um domínio fora da lista (código GATE_ORIGIN_NOT_ALLOWED).",
  },
  webhook_signature_invalid: {
    group: "SECURITY",
    name: "FlowCredi (webhook): aviso com assinatura inválida",
    source: "financial-gateway-webhook/flowcredi-service.ts",
    when: "Chega um aviso com assinatura que não confere. No máximo um por hora em cada instância.",
  },
  rate_limit_exceeded: {
    group: "SECURITY",
    name: "Limite de chamadas ultrapassado",
    source: "_shared/server.ts (todas as Edge Functions)",
    when: "Um IP passa do limite de uma função. No máximo um por hora para cada função e IP; a tela Rate limit mostra todos.",
  },
} as const satisfies Record<string, AlertDefinition>;

export type AlertKey = keyof typeof ALERTS;

/** Alertas de um grupo, na ordem do catálogo (painel da tela). */
export function alertsOfGroup(group: AlertGroup): (AlertDefinition & { key: AlertKey })[] {
  return (Object.keys(ALERTS) as AlertKey[])
    .filter((key) => ALERTS[key].group === group)
    .map((key) => ({ key, ...ALERTS[key] }));
}

/** Alerta de um código de erro do gate. Código sem grupo próprio cai em Integração, para não se perder. */
export function gateAlertKey(code: string): AlertKey {
  switch (code) {
    case "SESSION_EXPIRED":
      return "gate_session_expired";
    case "GATE_ORIGIN_NOT_ALLOWED":
      return "gate_origin_not_allowed";
    case "OFFER_NOT_FOUND":
    case "OFFER_NOT_AVAILABLE":
    case "BAD_REQUEST":
      return "gate_offer_error";
    default:
      return "gate_integration_error"; // SBX_LOADER_FAIL_*, ORCHESTRATOR_FAIL_*, CONFIG_ERROR, GENERIC_ERROR
  }
}

/**
 * Aviso do grupo Wallet Produtos para quem cadastra ou libera (telas, e-mail aos admins e alertas de Acesso).
 * Regra: o Screening exige cadastro no backoffice, e o backoffice exige a inclusão no grupo.
 */
export const ACCESS_GROUP_NOTICE = {
  backoffice:
    "Para entrar no backoffice, a pessoa também precisa estar no grupo Wallet Produtos. " +
    "Peça a inclusão pelo formulário de CDA (Controle de Acesso da SBX).",
  screening:
    "Para entrar no Screening, a pessoa também precisa estar cadastrada no backoffice e no grupo Wallet Produtos. " +
    "Peça a inclusão no grupo pelo formulário de CDA (Controle de Acesso da SBX).",
} as const;

/** O aviso para a própria pessoa (e-mail de acesso liberado). */
export const ACCESS_GROUP_NOTICE_TO_USER =
  "Para entrar no backoffice, você também precisa estar no grupo Wallet Produtos. " +
  "Se ainda não está, peça a inclusão pelo formulário de CDA (Controle de Acesso da SBX).";
