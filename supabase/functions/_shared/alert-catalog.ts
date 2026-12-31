/**
 * @fileoverview Catálogo dos alertas de sistema: grupos e alertas de cada grupo
 * @path supabase/functions/_shared/alert-catalog.ts
 *
 * Ponto único: o envio (`_shared/alert.ts`), a tela Alertas do Sistema
 * (`src/routes/backoffice.alerts.lazy.tsx`) e a aba Alertas da Ajuda do Sandbox
 * (`src/routes/backoffice.sandbox_.help.lazy.tsx`) leem daqui. Arquivo sem dependências (nem Deno, nem
 * navegador), para servir a todos.
 *
 * [ALERTA NOVO]: inclua uma linha em `ALERTS` com o grupo dele e o que fazer ao receber, e use a chave em
 * `sendSystemAlert({ alert: "..." })`. Sem a chave, o código não compila.
 *
 * [GRUPOS]: os códigos de `ALERT_GROUPS` são os mesmos do CHECK da coluna
 * `notification_alert_recipients.alert_categories`. Grupo novo = mudar aqui e no banco.
 *
 * [HISTÓRICO]
 * - 2026-12-23: criado. Antes, todo alerta ia para todos os destinatários (categoria 'ALL').
 * - 2026-12-23: campo `action` (o que fazer ao receber), mostrado na Ajuda do Sandbox. Não vai no e-mail.
 * - 2026-12-25: `category_unmapped` (um por hora por categoria) e os três do webhook da FlowCredi (token ausente,
 *   token recusado e assinatura inválida) passam a contar o limite para todas as instâncias
 *   (`claim_rate_limit_alert`).
 * - 2026-12-25: `partner_result_alert` (alerta ligado por resposta na tela Resultados), no lugar de
 *   `seller_not_registered` e `vehicle_code_invalid`.
 * - 2026-12-25: texto do alerta de cadastro de usuário do Screening sem a parte do e-mail diário, que saiu do
 *   cadastro (v93).
 * - 2026-12-29: `partner_result_alert` vai para o grupo escolhido na tela Resultados (`PARTNER_RESULT_ALERT_GROUPS`), e não mais
 *   sempre para Operação (v180).
 * - 2026-12-29: `fandi_callback_refused` (retorno da Fandi recusado); textos do limite de chamadas (degraus), do e-mail que
 *   falhou e da busca de ofertas sem login (v190).
 * - 2026-12-29: sai o `fandi_callback_refused` (v201).
 * - 2026-12-31: `webhook_unknown_simulation`: aviso de parceiro que não é de simulação nossa (v215).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

/** Grupos de alerta: nome e descrição na tela e na Ajuda. */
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

/** Código de um grupo. */
export type AlertGroup = keyof typeof ALERT_GROUPS;

/** Códigos dos grupos, na ordem da tela. */
export const ALERT_GROUP_CODES = Object.keys(ALERT_GROUPS) as AlertGroup[];

/**
 * Grupos que o admin pode escolher para o alerta de uma resposta de parceiro (tela Resultados). Os mesmos do CHECK de
 * `result_partner_types.alert_group`. Acesso fica de fora: é só de usuários do backoffice e do Screening.
 */
export const PARTNER_RESULT_ALERT_GROUPS = ["INTEGRATION", "OPERATION", "SECURITY"] as const satisfies readonly AlertGroup[];

/** O que cada alerta informa: grupo, nome, origem, quando dispara e o que fazer. */
type AlertDefinition = {
  group: AlertGroup;
  /** Nome do alerta na tela. */
  name: string;
  /** De onde vem (arquivo em `supabase/functions`, ou da tela). */
  source: string;
  /** Quando dispara. */
  when: string;
  /** O que fazer ao receber (aba Alertas da Ajuda do Sandbox). */
  action: string;
};

/** Todos os alertas, por grupo. A chave é a que vai em `sendSystemAlert`. */
export const ALERTS = {
  // Acesso
  backoffice_user_changed: {
    group: "ACCESS",
    name: "Usuário do backoffice criado ou alterado",
    source: "manage-backoffice-users/index.ts",
    when: "Cadastro, pedido liberado, ativação, inativação, troca de perfil ou de permissões.",
    action: "Conferir se a mudança era esperada e se a pessoa está no grupo Wallet Produtos. Se não era esperada, inativar o usuário em Segurança › Usuários.",
  },
  screening_user_changed: {
    group: "ACCESS",
    name: "Usuário do Screening criado ou alterado",
    source: "manage-backoffice-users/index.ts",
    when: "Cadastro, ativação, inativação, troca de perfil ou de e-mail.",
    action: "Conferir se a mudança era esperada e se a pessoa tem cadastro no backoffice e está no grupo Wallet Produtos. Se não era esperada, inativar o usuário em Screening › Usuários.",
  },

  // Integração
  terms_token_refused: {
    group: "INTEGRATION",
    name: "FlowCredi: token recusado na API de Termos",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Termos responde 401 ou 403.",
    action: "Conferir a secret FLOWCREDI_API_KEY: se é a do ambiente certo (Staging ou Produção) e se não venceu. Se preciso, criar um token novo no Portal Parceiro e trocar a secret. Até lá, nenhuma proposta é enviada.",
  },
  process_token_refused: {
    group: "INTEGRATION",
    name: "FlowCredi: token recusado na API de Processos",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Processos responde 401 ou 403.",
    action: "Conferir a secret FLOWCREDI_API_KEY: se é a do ambiente certo (Staging ou Produção) e se não venceu. Se preciso, criar um token novo no Portal Parceiro e trocar a secret. Até lá, nenhuma proposta é criada.",
  },
  webhook_token_missing: {
    group: "INTEGRATION",
    name: "FlowCredi (webhook): token ausente",
    source: "financial-gateway-webhook/flowcredi-service.ts",
    when: "Chega um aviso e o token não está configurado. No máximo um por hora, para todas as instâncias.",
    action: "Cadastrar a secret FLOWCREDI_API_KEY no Supabase do ambiente. Até lá, o status dos bancos não é atualizado.",
  },
  webhook_token_refused: {
    group: "INTEGRATION",
    name: "FlowCredi (webhook): token recusado na API de Bancos",
    source: "financial-gateway-webhook/flowcredi-service.ts",
    when: "A consulta do status responde 401 ou 403. No máximo um por hora, para todas as instâncias.",
    action: "Conferir a secret FLOWCREDI_API_KEY: se é a do ambiente certo (Staging ou Produção) e se não venceu. Se preciso, criar um token novo no Portal Parceiro e trocar a secret. Até lá, o status dos bancos não é atualizado.",
  },
  email_dead_letter: {
    group: "INTEGRATION",
    name: "E-mail que falhou em todas as tentativas",
    source: "notification-gateway/index.ts e notification-dispatcher/index.ts",
    when: "Uma notificação esgota as tentativas de envio e vira dead_letter.",
    action: "Ver o erro em error_message, na tabela notification_outbox, e conferir a conta que envia os e-mails (GOOGLE_WORKSPACE_SMTP_USER e GOOGLE_WORKSPACE_APP_PASSWORD). O e-mail não é reenviado sozinho.",
  },
  offer_search_error: {
    group: "INTEGRATION",
    name: "Erro na busca de ofertas",
    source: "produtos.ofertas.lazy.tsx, pela notification-system-message, e public-gateway/index.ts",
    when: "A lista de ofertas falha. Com login, quem avisa é o navegador; sem login, o servidor, no máximo um por hora por código de erro.",
    action: "Abrir a lista de ofertas e ver se o erro se repete. Se sim, ver os logs das Edge Functions que buscam as ofertas. Com login, o texto do alerta vem do navegador: não confiar nele sem conferir.",
  },
  gate_integration_error: {
    group: "INTEGRATION",
    name: "Gate: falha na jornada",
    source: "financial-gateway-gate/index.ts",
    when: "Códigos SBX_LOADER_FAIL_*, ORCHESTRATOR_FAIL_*, CONFIG_ERROR, GENERIC_ERROR e qualquer código sem grupo próprio.",
    action: "Ver o código no e-mail. SBX_LOADER_FAIL_*: falha ao buscar os dados na Superbid. ORCHESTRATOR_FAIL_*: conferir a rota do produto em Configuração › Rotas. CONFIG_ERROR: conferir a secret FRONTEND_URL. GENERIC_ERROR: ver os logs da financial-gateway-gate.",
  },

  // Operação
  proposal_invalid_data: {
    group: "OPERATION",
    name: "FlowCredi: proposta recusada por dado inválido",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Processos responde 400.",
    action: "Ler a mensagem da FlowCredi no e-mail e corrigir o dado ou a regra do produto. Os detalhes ficam só na simulação (raw_payload), porque podem ter dados do cliente.",
  },
  proposal_without_process: {
    group: "OPERATION",
    name: "FlowCredi: proposta criada sem número de processo",
    source: "financial-gateway/flowcredi-service.ts",
    when: "A API de Processos responde 201 sem processoId.",
    action: "Procurar a proposta na FlowCredi pelo refId, que vai no e-mail, antes de reenviar: ela pode já existir.",
  },
  bank_status_unmapped: {
    group: "OPERATION",
    name: "Resposta de parceiro a associar",
    source: "_shared/partner-results.ts",
    when: "Um parceiro manda uma mensagem ou um código de status que não está em result_partner_types (uma vez por resposta nova).",
    action: "Confirmar com o parceiro o que a resposta significa. Abrir Configuração › Resultados, aba Pendentes, clicar em Associar e escolher o status. As simulações que já chegaram são corrigidas na hora. Até lá, a mensagem fica com o status sugerido pelo sistema e o código de banco não conta para o status.",
  },
  partner_result_alert: {
    group: "OPERATION",
    name: "Resposta de parceiro com alerta",
    source: "_shared/partner-results.ts",
    when: "Chega de um parceiro uma resposta marcada com \"Avisa a equipe\" em Configuração › Resultados. Mensagem: a cada vez que chega. Código de banco: quando o status daquele banco muda na simulação. Vai para o grupo escolhido em \"Quem recebe\" (Integração, Operação ou Segurança).",
    action: "Fazer o que está escrito no e-mail em \"O que fazer\". Quem escreve esse texto, escolhe o grupo e liga ou desliga o alerta é o admin, em Configuração › Resultados.",
  },
  financial_institution_unmapped: {
    group: "OPERATION",
    name: "Banco novo a associar",
    source: "_shared/financial-institutions.ts e financial-gateway-webhook/fandi-service.ts",
    when: "Um parceiro manda um banco que não está em financial_institution_partners (uma vez por banco novo), ou o retorno da Fandi traz um CodigoBacen que não está em financial_institutions (a cada retorno).",
    action: "Abrir Configuração › Bancos, aba Pendentes, clicar em Associar e escolher o banco ou cadastrar um novo. As simulações que já chegaram com esse código são corrigidas na hora. Se o e-mail falar em CodigoBacen, basta cadastrar o banco com esse número; a simulação que já chegou continua sem banco.",
  },
  category_unmapped: {
    group: "OPERATION",
    name: "Categoria nova a cadastrar",
    source: "_shared/category-types.ts",
    when: "Uma oferta traz uma categoria da Superbid que não está em category_types. No máximo um por hora por categoria, para todas as instâncias.",
    action: "Abrir Configuração › Categorias, aba Pendentes, clicar em Cadastrar na linha e escolher o produto. As visitas e simulações que já chegaram sem categoria são corrigidas na hora.",
  },
  gate_offer_error: {
    group: "OPERATION",
    name: "Gate: oferta não encontrada, indisponível ou pedido inválido",
    source: "financial-gateway-gate/index.ts",
    when: "Códigos OFFER_NOT_FOUND, OFFER_NOT_AVAILABLE e BAD_REQUEST.",
    action: "Conferir se a oferta existe e está aberta na Superbid e se o link ou botão que chamou a Wallet manda os campos certos.",
  },

  // Segurança
  gate_session_expired: {
    group: "SECURITY",
    name: "Gate: login inválido",
    source: "financial-gateway-gate/index.ts",
    when: "Token da Superbid vencido ou inválido (código SESSION_EXPIRED).",
    action: "Um caso isolado é só login vencido: a pessoa entra de novo. Muitos em pouco tempo: ver no e-mail se é o mesmo IP e se o ambiente da Superbid está certo.",
  },
  gate_origin_not_allowed: {
    group: "SECURITY",
    name: "Gate: origem não permitida",
    source: "financial-gateway-gate/index.ts",
    when: "Chamada vinda de um domínio fora da lista (código GATE_ORIGIN_NOT_ALLOWED).",
    action: "Ver no e-mail o domínio que chamou. Se for legítimo, avaliar a inclusão na lista de domínios permitidos; se não for, a chamada já foi barrada.",
  },
  webhook_signature_invalid: {
    group: "SECURITY",
    name: "FlowCredi (webhook): aviso com assinatura inválida",
    source: "financial-gateway-webhook/flowcredi-service.ts",
    when: "Chega um aviso com assinatura que não confere. No máximo um por hora, para todas as instâncias.",
    action: "Se o aviso for mesmo da FlowCredi, conferir se a secret FLOWCREDI_WEBHOOK_SECRET é igual à do Portal Parceiro. Se não for, o aviso já foi recusado.",
  },
  webhook_unknown_simulation: {
    group: "SECURITY",
    name: "Webhook: aviso que não é de simulação nossa",
    source: "financial-gateway-webhook/foreign-webhook.ts",
    when: "Fandi: chega um aviso com assinatura ausente ou que não confere, ou de uma simulação de outro parceiro. Fandi e FlowCredi: chega um aviso com assinatura certa, mas a simulação continua sem existir depois de 1 minuto. No máximo um por hora por parceiro e motivo, para todas as instâncias.",
    action: "O aviso não alterou nada. Ver no e-mail o motivo, o IP e o número que veio. Assinatura que não confere: alguém de fora tentou, ou a secret WEBHOOK_MASTER_SECRET foi trocada. Simulação que não existe: conferir com o parceiro se o aviso é de outro ambiente (DEV, homologação ou produção). Todos os avisos ficam em simulation_events (aba Webhooks da Ajuda).",
  },
  rate_limit_exceeded: {
    group: "SECURITY",
    name: "Limite de chamadas ultrapassado",
    source: "_shared/server.ts (todas as Edge Functions)",
    when: "Um IP passa do limite de uma função. Sai no 1º bloqueio e de novo em 10, 50 e 200 bloqueios na última hora, para cada função e IP; a tela Rate limit mostra todos.",
    action: "Ver o IP em Segurança › Rate limit e abrir a linha para ver as visitas e os acessos dele. A chamada já foi barrada.",
  },
} as const satisfies Record<string, AlertDefinition>;

/** Chave de um alerta do catálogo. */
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
