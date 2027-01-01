/**
 * @fileoverview Nomes dos eventos das simulações (simulation_events), em português, para as telas do backoffice
 * @path src/features/reports/event-names.ts
 *
 * Fonte única dos nomes de etapa (tela), ação, origem, motivo e situação de cada evento. Usado pelo relatório Falhas
 * (`FailuresReport.tsx`) e pelo painel Passos das telas Simulações e Consultas (`src/components/backoffice/StepsPanel.tsx`).
 * Os mesmos nomes da aba Falhas da Ajuda do Sandbox. Código sem nome aparece como veio.
 *
 * Histórico:
 * - 01/01/2027: criação, com os nomes que estavam no `FailuresReport.tsx`, mais a situação de cada evento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

/** Nome de cada etapa (tela em que o cliente estava). "credit" vem da RPC: é a tela da simulação no Car Equity. */
export const STEPS: Record<string, string> = {
  property: "Seu imóvel",
  simulation: "Simulação",
  credit: "Seu crédito",
  offers: "Ofertas",
  personal_data: "Seus dados",
  after_submit: "Após o envio",
  page_open: "Abertura da jornada",
  offer_page: "Página do lote",
  event_page: "Página do evento",
  offer_list: "Lista de lotes",
  my_simulations: "Minhas simulações",
  sign_in: "Entrada pela sbX",
};
/** Nome de cada ação (o que estava sendo feito). */
export const ACTIONS: Record<string, string> = {
  simulation_requested: "Pedido da simulação",
  partner_session: "Abertura da sessão",
  simulation_result: "Resposta da simulação",
  simulation_saved: "Gravação da simulação",
  condition_chosen: "Escolha da oferta",
  proposal_requested: "Pedido da proposta",
  terms_accepted: "Aceite dos termos",
  proposal_sent: "Envio da proposta",
  proposal_saved: "Gravação da proposta",
  webhook_received: "Retorno do parceiro",
  email_queued: "E-mail do cliente",
  address_lookup: "Consulta do CEP",
  cities_lookup: "Consulta das cidades",
  offer_lookup: "Consulta da oferta",
  event_lookup: "Consulta do evento",
  customer_lookup: "Consulta do cadastro",
};
/** Nome de cada origem (quem fez a ação). */
export const ORIGINS: Record<string, string> = {
  wallet: "Wallet",
  fandi: "Fandi",
  flowcredi: "FlowCredi",
  viacep: "ViaCEP",
  ibge: "IBGE",
  sbx: "sbX",
};
/** Nome de cada motivo. */
export const REASONS: Record<string, string> = {
  partner_error: "Erro do parceiro",
  timeout: "Demorou demais",
  save_error: "Erro ao gravar",
  internal_error: "Erro interno",
  validation_error: "Dado fora da regra",
  access_denied: "Acesso negado",
  offer_unavailable: "Lote indisponível",
  missing_signature: "Sem assinatura",
  invalid_signature: "Assinatura falsa",
  expired: "Fora do prazo",
  invalid_payload: "Conteúdo inválido",
  simulation_not_found: "Simulação não encontrada",
  duplicate: "Repetido",
  no_change: "Sem mudança",
  unsupported_event: "Tipo não usado",
};
/** Nome de cada situação (coluna `status`). */
export const STATUSES: Record<string, string> = {
  success: "Sucesso",
  failed: "Erro",
  refused: "Recusada",
  ignored: "Ignorada",
  pending: "Pendente",
};

/** Nome de um código; código sem nome aparece como veio, e vazio vira "—". */
export const nameOf = (names: Record<string, string>, code: string | null | undefined) =>
  code ? (names[code] ?? code) : "—";
