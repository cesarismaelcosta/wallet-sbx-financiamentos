/**
 * @fileoverview FLOWCREDI SERVICE — chamadas e regras comuns aos produtos da FlowCredi
 * @path supabase/functions/financial-gateway/flowcredi-service.ts
 *
 * Usado pelos serviços de produto (flowcredi-mortgage-service.ts,
 * flowcredi-home-equity-service.ts), que ficam só com as regras de cada produto
 * (inputs, validação e corpo do lead).
 *
 * --- SIMULADOR (OpenAPI "Calculadora de Financiamento Imobiliário", POST /simulador) ---
 * tipoCredito "Financiamento" (imóveis), "CGI" (home equity) ou "CGA" (car equity; no CGA o
 * valorImovel é o valor do veículo, como no exemplo "cga" da doc).
 * Request obrigatório: valorImovel, prazo (meses), valorFinanciado, dataNascimento
 * (yyyy-mm-dd), tipoCredito. Opcionais: banco, idProduto, idSeguradora,
 * retornarParcelas, renda, uf.
 *   - sem banco: uma simulação por banco × produto × seguradora
 *   - banco + idProduto + idSeguradora: uma simulação só
 *   - `parcelas` só volta com retornarParcelas=true E uma simulação no retorno
 * Response: array (404 = nenhuma simulação). Sempre a API real (simular não cria lead).
 * Regime de juros e índice (pré, pós, IPCA, TR…) não vêm na simulação: vêm do catálogo
 * GET /tipos-credito/{tipoCredito}/bancos (`loadRateCatalog`, regras em flowcredi-rate.ts) e são gravados em
 * `details.interestRegime` e `details.rateIndexer`. Catálogo fora do ar não derruba a simulação (ficam null).
 * CET (`cet`, % ao ano: juros, seguros e tarifa, sem a correção do índice) vem em cada condição, com ou sem as parcelas, e vai em `details.cet`. Não
 * vai em `cet_rate`, que é ao mês nos outros parceiros. A resposta inteira de cada condição fica em `partner_response`.
 *
 * --- PROCESSOS (Process API) ---
 * POST {process-api}/processos · Bearer FLOWCREDI_API_KEY (token do Portal Parceiro).
 * produto FINANCIAMENTO | CGI | CGA; titular em participantes[] (um PRINCIPAL).
 * 201 → processo criado; o processoId vai em external_operation_id. 400 (dados inválidos), 409
 * (processo já existe ou CPF duplicado), 201 sem processoId e demais erros → "Falha". O cliente vê
 * só LEAD_ERROR_MESSAGE; a `message` original fica em raw.detail.message e `code`/`details` em
 * raw.detail.process [22/12/2026]. [2026-12-21] Antes aceitava
 * 200 + existingProcessReturned, que não existe na doc (em homol só houve 201).
 *
 * --- TERMOS (Terms Acceptance API) ---
 * POST {terms-service}/acceptances/batch com CPF, tipo e versão de cada termo aceito (versão
 * obrigatória na doc: sem ela o envio para antes), IP e user-agent do cliente e metadata.refId
 * (só quando há simulação). Sucesso: 201 (gravado) ou 200 (já existia; doc: idempotente); 207 só
 * quando todos os itens vêm "ok"/"alreadyAccepted". Sem sucesso, o processo NÃO é criado e o
 * cliente vê só LEAD_ERROR_MESSAGE; a mensagem original fica em raw.detail.message.
 *
 * --- ALERTAS (sendSystemAlert, e-mail interno, como a Fandi) [21/12/2026] ---
 * Token recusado (401/403 na API de Termos ou de Processos), processo criado sem processoId
 * (PROPOSTA_SEM_PROCESSO) e proposta recusada por dado
 * inválido (400 na API de Processos: mensagem e `code`; os `details` ficam só no raw). O webhook alerta
 * assinatura inválida e token ausente ou recusado na API de Bancos.
 *
 * --- AMBIENTE ---
 * orchestrator_configs.integration_details.partner_environment: "staging" | "production"
 * (ausente = production). O token da secret FLOWCREDI_API_KEY precisa ser do mesmo ambiente.
 *
 * --- HISTÓRICO ---
 * - 01/01/2027: erro do simulador leva o código HTTP em `status`, para o evento guardar `http_status` como nos outros parceiros.
 * - 31/12/2026: comentários nas funções, tipos e constantes que não tinham (v215). Nada muda no funcionamento.
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 28/12/2026: `simulateConditions` não manda mais o `idProduto` no pedido; o filtro é só nosso (v168).
 * - 28/12/2026: `simulateConditions` com `onlyProducts`: pede e mostra só os produtos da rota (Car Equity) (v167).
 * - 28/12/2026: aviso dos termos sem o nome do parceiro; falha do envio marcada como mensagem para o cliente.
 * - 27/12/2026: CET de cada condição e a resposta inteira da FlowCredi gravada (antes o CET era descartado).
 * - 27/12/2026: regime de juros e índice de cada condição, do catálogo da FlowCredi.
 * - 29/12/2026: o alerta de banco novo leva a visita e a simulação, e os da proposta, o produto e o parceiro (v190).
 * - 25/12/2026: `loadInstitutions` chama `resolveInstitutions` sem o cliente (o módulo cria o seu); `flowAlert` usa
 *   o cliente de serviço criado uma vez no módulo.
 * - 25/12/2026: descrição no padrão e volta do comentário de `toConsult` (v112). Nada muda no funcionamento.
 */

import { Consultation, Entity, SimulationPayload, JourneyRules } from "../_shared/types.ts";
import { STATUS } from "../_shared/types.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { stripSecrets } from "../_shared/strip-secrets.ts";
import { normalizeInstitution, resolveInstitutions, type ResolvedInstitution } from "../_shared/financial-institutions.ts";
import { createClient } from "../_shared/deps/supabase.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import type { AlertKey } from "../_shared/alert-catalog.ts";
import { parseRateCatalog, rateKey, type FlowRateInfo } from "./flowcredi-rate.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

// =========================================================================
// CONFIGURAÇÃO
// =========================================================================

/** Ambiente da FlowCredi. */
export type FlowEnv = "staging" | "production";

/** Hosts da FlowCredi por ambiente. */
const FLOWCREDI_HOSTS: Record<FlowEnv, string> = {
  staging: "https://api.staging.flowcredi.com.br",
  production: "https://api.flowcredi.com.br",
};

/** URLs das APIs da FlowCredi no ambiente informado. */
export function flowUrls(env: FlowEnv) {
  const host = FLOWCREDI_HOSTS[env];
  return {
    simulator: `${host}/simulador/v1`,
    process: `${host}/process-api/v1`,
    terms: `${host}/terms-service/v1`,
  };
}

/** Ambiente do parceiro (integration_details.partner_environment, vindo do servidor). Padrão: production. */
export function flowEnv(payload: SimulationPayload): FlowEnv {
  const env = String(payload?.integration_details?.partner_environment ?? "").trim().toLowerCase();
  return env === "staging" ? "staging" : "production";
}

/**
 * fetch com nova tentativa em 429 (muitas chamadas), com espera progressiva (0,5s, 1s, 2s).
 * Respeita Retry-After quando vier. A doc da FlowCredi não cita limite nem 429: é só proteção.
 */
async function flowFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const waits = [500, 1000, 2000];
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status !== 429 || attempt >= waits.length) return res;
    const retryAfter = Number(res.headers.get("retry-after"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : waits[attempt];
    debugLog(`⏳ [FlowCredi] 429 em ${new URL(url).pathname}; nova tentativa em ${wait}ms.`);
    await res.body?.cancel();
    await new Promise((r) => setTimeout(r, wait));
  }
}

/** Token do Portal Parceiro (secret FLOWCREDI_API_KEY). Sem ele, para com erro técnico. */
function flowToken(): string {
  const token = Deno.env.get("FLOWCREDI_API_KEY") ?? "";
  if (!token) throw new Error("FLOWCREDI_NOT_CONFIGURED: FLOWCREDI_API_KEY ausente.");
  return token;
}

// Status gravados pela FlowCredi, com os nomes que os três produtos usam
export const STATUS_OK = STATUS.COM_CONDICOES; // Simulação · Com condições
export const STATUS_NONE = STATUS.SEM_CONDICOES; // Simulação · Sem condições
export const STATUS_LEAD_SENT = STATUS.ENVIADO; // Lead · Enviado

// =========================================================================
// TIPOS
// =========================================================================

/** Tipo de crédito no simulador: imóveis, Home Equity (CGI) ou Car Equity (CGA). */
export type FlowTipoCredito = "Financiamento" | "CGI" | "CGA";
/** Tabela de amortização: parcela que cai (SAC) ou fixa (PRICE). */
export type FlowTabela = "SAC" | "PRICE";
/** O que a jornada pediu: simular, ver as parcelas de outra condição ou enviar a proposta. */
export type FlowAction = "SIMULATE" | "DETAIL" | "LEAD";

/** Pedido ao simulador (POST /simulador). */
export interface FlowSimRequest {
  valorImovel: number;
  prazo: number;
  valorFinanciado: number;
  dataNascimento: string; // yyyy-mm-dd
  tipoCredito: FlowTipoCredito;
  banco?: string;
  idProduto?: string;
  idSeguradora?: string;
  retornarParcelas?: boolean;
  renda?: number;
  uf?: string;
  /** Ambiente da FlowCredi (não vai no corpo do simulador). */
  env?: FlowEnv;
}

/** Uma linha da tabela mês a mês. */
export interface FlowParcela {
  parcela: number;
  data: string; // dd/mm/yyyy
  parcelaBase: number;
  amortizacao: number;
  juros: number;
  dfi: number;
  mip: number;
  tac: number;
  saldoDevedor: number;
  parcelaTotal: number;
}

/** Uma condição devolvida pelo simulador: banco, produto e seguradora. */
export interface FlowSimItem {
  tipoCredito: FlowTipoCredito;
  idProduto: string;
  produto: string;
  banco: string;
  seguradora: { id: string; nomeProduto: string; nomeSeguradora: string };
  primeiraParcela: number;
  ultimaParcela: number;
  amortizacao: number;
  juros: number;
  dfi: number;
  mip: number;
  tac: number;
  rendaMinima: number;
  valorFinanciado: number;
  valorSubsidio: number;
  valorEntrada: number;
  taxaJurosMensal: number; // %
  taxaJurosAnual: number; // %
  cet?: number; // % ao ano: juros, seguros e tarifa, sem a correção do índice
  cesh?: number; // vem junto do CET; a doc não explica, só é gravado
  prazo: number;
  tabela: FlowTabela;
  uf: string;
  regiao: string;
  parcelas?: FlowParcela[];
}

/** Regras da jornada (orchestrator_configs.rules) lidas pelos serviços da FlowCredi. */
export interface FlowRules extends JourneyRules {
  /** Banco fixo na simulação (regra genérica; use numa linha SELLER/EVENT para casos como imóveis de um banco). */
  fixed_bank?: string;
  max_financing_percentage?: number;
  min_financed_amount?: number;
  min_term_months?: number;
  max_term_months?: number;
  min_monthly_income?: number;
  max_loan_percentage?: number;
  min_property_value?: number;
  max_property_value?: number;
  min_loan_amount?: number;
  min_loan_term_months?: number;
  /** Idade (em meses) em que o contrato precisa terminar (homol 966 = 80a6m). Sem a chave, sem limite. */
  max_age_at_term_end_months?: number;
  /** Imóveis: limites por subcategoria da oferta ("*" = não listada). */
  subcategory_limits?: Record<string, Partial<Pick<FlowRules, "max_financing_percentage" | "max_term_months" | "min_term_months">>>;
  /** Home equity: % máximo do imóvel por tipo (sem chave: max_loan_percentage). */
  loan_percentage_by_type?: Record<string, number>;
  /** Home equity: tipos de imóvel não aceitos. */
  blocked_property_types?: string[];
  /** Car equity: elegibilidade do parceiro. */
  max_vehicle_age_years?: number;
  allowed_licensing_states?: string[];
  min_vehicle_value?: number;
  /**
   * Imóveis: condições exibidas por banco (idProduto da FlowCredi), ex.: {"Itaú": ["Balcao", "Uniclass_13"]}.
   * Banco fora da lista → todas. Só muda a tela: todas as condições continuam gravadas.
   * Car equity: {"Flow": ["CGA_PRICE"]}; só os produtos da lista são gravados e mostrados.
   */
  visible_bank_conditions?: Record<string, string[]>;
  /** Car equity: mostra a etapa de ofertas (simulação no parceiro). Ausente = ligada; false = desligada. */
  show_offers_step?: boolean;
}

/** Condições do banco gravadas em simulation_consults.simulation_details. */
export interface FlowConditionDetails {
  banco: string;
  logoUrl: string | null;
  idProduto: string;
  produto: string;
  seguradora: FlowSimItem["seguradora"];
  tabela: FlowTabela;
  taxaJurosAnual: number;
  taxaJurosMensal: number;
  /** CET em % ao ano, como a FlowCredi devolve (sem a correção do índice); null = não informado. */
  cet: number | null;
  primeiraParcela: number;
  ultimaParcela: number;
  amortizacao: number;
  juros: number;
  mip: number;
  dfi: number;
  tac: number;
  rendaMinima: number;
  rendaSuficiente?: boolean | null;
  valorSubsidio: number;
  /** Valores devolvidos pela FlowCredi para esta condição (a tela mostra estes, não os pedidos). */
  valorEntrada: number;
  valorFinanciado: number;
  prazo: number;
  /** Regime (PRE ou POS) e índice (IPCA, TR…) do catálogo da FlowCredi; null = não informado. */
  interestRegime: string | null;
  rateIndexer: string | null;
  uf: string;
  regiao: string;
  /** Exibida ao cliente (rules.visible_bank_conditions). false → só gravada. */
  visivel: boolean;
}

/** Linha de consulta da FlowCredi: Consultation + condições do banco e parcelas mês a mês. */
export type FlowConsultation = Consultation & {
  details?: FlowConditionDetails;
  installment_schedule?: FlowParcela[];
};

/** Cliente final (IP e user-agent capturados pelo servidor), exigido pela API de Termos. */
export interface FlowClient {
  ip?: string | null;
  userAgent?: string | null;
}

/** Resultado do envio: processo criado (ou já existente) e o registro dos aceites. */
export interface FlowLeadResult {
  processoId: string | null;
  status: number;
  terms: { ok: boolean; status?: number; error?: string; detail?: unknown };
}

/** Remove dados pessoais (CPF, IP, user-agent, quem aceitou) do retorno da API de Termos. */
function stripPersonal(v: unknown, depth = 0): unknown {
  if (depth > 6 || v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => stripPersonal(x, depth + 1));
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>)
      .filter(([k]) => !/^(cpf|ip|useragent|user_agent|acceptedby|accepted_by|documento)$/i.test(k))
      .map(([k, x]) => [k, stripPersonal(x, depth + 1)]),
  );
}

/** E-mail ao cliente devolvido em raw.notifications. */
export interface FlowNotification {
  channel: "email";
  template_slug: string;
  recipient_type: "ENTITY";
  recipient: string;
  subject: string;
  email_body: string;
  attachments: { content_id: string; storage_path: string }[];
}

/** Erro com a marca de validação (`businessError`): a mensagem já é para o cliente. */
type FlowError = Error & { flowBusiness?: boolean };

// =========================================================================
// HELPERS
// =========================================================================

/**
 * Erro de negócio com mensagem amigável: o gateway devolve `err.message` à UI
 * (código BUSINESS_ERROR). `flowBusiness` evita gravar a tentativa inválida.
 */
export function businessError(msg: string): Error {
  const err: FlowError = new Error(msg);
  err.flowBusiness = true;
  return err;
}

/** true se o erro é de validação nossa, e não falha da FlowCredi. */
export function isFlowBusinessError(err: unknown): boolean {
  return !!(err as FlowError | null | undefined)?.flowBusiness;
}

/** Número do valor recebido; NaN quando não é um número. */
export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Renda do cliente (opcional no simulador, doc): sem renda → undefined (não vai ao simulador).
 * Informada e com renda mínima configurada (rules.min_monthly_income) → precisa atingir o mínimo.
 */
export function optionalIncome(value: unknown, minIncome: unknown): number | undefined {
  const renda = Math.round(num(value) * 100) / 100;
  if (!(renda > 0)) return undefined;
  const min = num(minIncome);
  if (min > 0 && renda < min) throw businessError(`A renda informada deve ser de pelo menos R$ ${min.toLocaleString("pt-BR")}.`);
  return renda;
}

/**
 * Prazo máximo pela idade (item 69): o contrato precisa terminar até rules.max_age_at_term_end_months
 * (idade em meses). Mesma conta da tela. Sem a chave, sem limite.
 */
export function assertTermByAge(birthIso: string, prazo: number, limitMonths: unknown): void {
  const limit = num(limitMonths);
  if (!(limit > 0)) return;
  const b = new Date(`${birthIso}T00:00:00Z`);
  const t = new Date();
  const age = (t.getUTCFullYear() - b.getUTCFullYear()) * 12 + (t.getUTCMonth() - b.getUTCMonth()) - (t.getUTCDate() < b.getUTCDate() ? 1 : 0);
  const max = limit - age;
  if (prazo > max) {
    throw businessError(max > 0 ? `Pela sua idade, o prazo máximo é de ${max} meses.` : "Pela sua idade, não é possível contratar este crédito.");
  }
}

/** Data da API (yyyy-mm-dd) no formato brasileiro (dd/mm/yyyy). */
export const toBRDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

/** SUBMIT_LEAD → LEAD · EXECUTE_SIMULATION com `selected` → DETAIL · senão SIMULATE. */
export function resolveFlowAction(payload: SimulationPayload, step: string): FlowAction {
  if (step === "SUBMIT_LEAD") return "LEAD";
  return payload?.simulation_details?.selected ? "DETAIL" : "SIMULATE";
}

/** Data de nascimento do cadastro (yyyy-mm-dd). */
export function birthDateOf(payload: SimulationPayload): string {
  const birth = String((payload.entity as Entity)?.birth_date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) throw businessError("Complete sua data de nascimento no cadastro para simular.");
  return birth;
}

/** Produtos da FlowCredi são para pessoa física. */
export function assertPF(payload: SimulationPayload, productLabel: string) {
  const entityType = String(payload.entity?.entity_type ?? "").toUpperCase();
  if (entityType === "J" || entityType === "PJ") throw businessError(`${productLabel} está disponível apenas para pessoa física.`);
}

/** Aceite como vem da tela. */
type ConsentInput = { consent_id?: string | number; acceptedConsents?: boolean };

/** Garante que os aceites obrigatórios configurados vieram na requisição. */
export function assertRequiredConsents(payload: SimulationPayload) {
  const configs: { id?: string | number; is_required?: boolean }[] = Array.isArray(payload.consent_configs) ? payload.consent_configs : [];
  const accepted = new Set(
    (Array.isArray(payload.consents) ? payload.consents : [])
      .filter((c: ConsentInput | null): c is ConsentInput => !!c?.consent_id && c?.acceptedConsents !== false)
      .map((c: ConsentInput) => String(c.consent_id)),
  );
  const missing = configs.filter((c) => c?.is_required && !accepted.has(String(c.id)));
  if (missing.length > 0) throw businessError("Aceite os termos obrigatórios para enviar a proposta.");
}

/** Só os números de um texto (CPF, CEP, telefone). */
const onlyDigits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/** CPF no formato da API: 123.456.789-00. */
export const fmtCpf = (cpf: string) => cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");

/** CEP no formato da API: 01310-100 (vazio se inválido). */
export const fmtCep = (v: unknown) => {
  const d = onlyDigits(v);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : "";
};

/** Telefone no formato da API: (11) 99999-9999 / (11) 3333-4444. */
export const fmtPhone = (digits: string) =>
  digits.length === 11
    ? `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
    : `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;

/** Endereço e nome da mãe do cadastro Superbid (entity_details), quando existirem. */
export function entityAddress(payload: SimulationPayload) {
  const details = ((payload.entity as Entity)?.entity_details ?? {}) as Record<string, unknown>;
  const a = (details.address ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
  const uf = str(a.state, 2).toUpperCase();
  return {
    cep: fmtCep(a.zip_code),
    logradouro: str(a.street, 200),
    numero: str(a.number, 20),
    complemento: str(a.complement, 100),
    bairro: str(a.neighborhood, 100),
    cidade: str(a.city, 100),
    estado: /^[A-Z]{2}$/.test(uf) ? uf : "",
    nome_mae: str(details.mothers_name, 150),
  };
}

/** Remove chaves vazias (""/null/undefined) de um objeto. */
export const compact = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined)) as Partial<T>;

/**
 * Titular (participante PRINCIPAL) com os dados do cadastro. `extra` traz os campos do
 * produto (residência, profissão etc.). Sem dado obrigatório → erro amigável.
 */
export function flowPrincipal(payload: SimulationPayload, productLabel: string, renda: number, extra: Record<string, unknown> = {}) {
  const entity = (payload.entity as Entity) || ({} as Entity);
  const cpf = onlyDigits(entity.document);
  const telefone = onlyDigits(entity.phone).replace(/^55(?=\d{10,11}$)/, "");
  if (cpf.length !== 11) throw businessError(`${productLabel} está disponível apenas para pessoa física.`);
  // Limites da doc (Process API): nome 3 a 200, e-mail até 200, telefone (11) 99999-9999 (DDD + 8 ou 9 dígitos)
  const nome = String(entity.name ?? "").trim();
  const email = String(entity.email ?? "").trim();
  if (nome.length < 3 || nome.length > 200 || !email || email.length > 200 || !/^\d{10,11}$/.test(telefone)) {
    throw businessError("Complete nome, e-mail e celular no seu cadastro para enviar a proposta.");
  }
  // A renda é opcional no simulador, mas a API de Processos exige renda_mensal do titular (item 21)
  if (!(renda > 0)) throw businessError("Informe sua renda bruta familiar para enviar a proposta.");
  return {
    tipo_participante: "PRINCIPAL",
    tipo_pessoa: "PF",
    documento: fmtCpf(cpf),
    nome,
    email,
    telefone: fmtPhone(telefone),
    data_nascimento: toBRDate(birthDateOf(payload)),
    renda_mensal: renda,
    ...compact(extra),
  };
}

/** refId do processo: o id da simulação (até 100 caracteres). */
export const flowRefId = (payload: SimulationPayload) =>
  payload.simulation_id ? String(payload.simulation_id).slice(0, 100) : undefined;

/** Aceite com a versão do termo exibida, exigida pela API de Termos. */
type TermsConsentInput = ConsentInput & { terms_version?: unknown };

/**
 * Aceites de termos do parceiro marcados pelo cliente. O tipo vem da configuração do servidor
 * (consent_configs[].terms_type) e a versão é a exibida na tela (terms_version, do texto
 * oficial carregado da API de termos). Sem versão exibida → `version` ausente: sendLead não envia.
 */
function acceptedTerms(payload: SimulationPayload): { type: string; version?: number }[] {
  const configs: { id?: string | number; terms_type?: string }[] = Array.isArray(payload.consent_configs) ? payload.consent_configs : [];
  // Só aceites configurados no servidor (o cliente não inventa tipos)
  const typeById = new Map(configs.filter((c) => c?.id && c?.terms_type).map((c) => [String(c.id), String(c.terms_type)]));
  return (Array.isArray(payload.consents) ? payload.consents : [])
    .filter((c: TermsConsentInput | null): c is TermsConsentInput => !!c?.consent_id && c?.acceptedConsents !== false)
    .map((c: TermsConsentInput) => {
      const type = typeById.get(String(c.consent_id));
      const v = Number(c.terms_version);
      return type ? { type, ...(Number.isInteger(v) && v > 0 && v < 1000 ? { version: v } : {}) } : null;
    })
    .filter((t): t is { type: string; version?: number } => !!t);
}

/** aceita_uso_dados (Política + Termo de Uso) e aceita_consulta_credito (SCR). */
export function consentFlags(payload: SimulationPayload) {
  const types = new Set(acceptedTerms(payload).map((t) => t.type));
  return {
    aceita_uso_dados: types.has("politica_privacidade") && types.has("termos_gerais"),
    aceita_consulta_credito: types.has("autorizacao_scr"),
  };
}

// =========================================================================
// SIMULADOR
// =========================================================================

/** Chama o simulador. 404 é resposta normal (nenhuma condição) e vira lista vazia; outro erro lança. */
async function callFlowSimulator(req: FlowSimRequest): Promise<FlowSimItem[]> {
  const token = flowToken();
  const { env, ...simBody } = req;

  const res = await flowFetch(`${flowUrls(env ?? "production").simulator}/simulador`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(simBody),
  }, 20000);

  if (res.status === 404) return [];
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`FLOWCREDI_SIMULATOR_ERROR: HTTP ${res.status} ${body?.message ?? ""}`.trim()), { status: res.status });
  return Array.isArray(body) ? (body as FlowSimItem[]) : [];
}

/** Retorna as simulações da FlowCredi ([] quando nenhuma condição é encontrada). */
export async function flowSimulate(req: FlowSimRequest): Promise<FlowSimItem[]> {
  debugLog(`🏠 [FlowCredi Simulador] request (${req.env ?? "production"}):`, { ...req, dataNascimento: "***" });
  const items = await callFlowSimulator(req);
  debugLog(`🏠 [FlowCredi Simulador] ${items.length} simulação(ões).`);
  return items;
}

/** Catálogo guardado na instância por ambiente e tipo de crédito, para não pedir a cada simulação. */
const rateCatalogCache = new Map<string, { at: number; catalog: Map<string, FlowRateInfo> }>();
/** Validade do catálogo guardado: 1 hora. */
const RATE_CATALOG_TTL_MS = 60 * 60 * 1000;

/**
 * Regime e índice por banco e produto (GET /tipos-credito/{tipoCredito}/bancos). Nunca lança: na falha vai só
 * para o log e a simulação segue sem os dois campos.
 */
async function loadRateCatalog(req: Pick<FlowSimRequest, "env" | "tipoCredito">): Promise<Map<string, FlowRateInfo>> {
  const env = req.env ?? "production";
  const cacheKey = `${env}|${req.tipoCredito}`;
  const cached = rateCatalogCache.get(cacheKey);
  if (cached && Date.now() - cached.at < RATE_CATALOG_TTL_MS) return cached.catalog;
  try {
    const res = await flowFetch(`${flowUrls(env).simulator}/tipos-credito/${encodeURIComponent(req.tipoCredito)}/bancos`, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${flowToken()}` },
    }, 5000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const catalog = parseRateCatalog(await res.json());
    if (catalog.size > 0) rateCatalogCache.set(cacheKey, { at: Date.now(), catalog });
    return catalog;
  } catch (err) {
    logError("flowcredi.rate-catalog", err, { tipoCredito: req.tipoCredito, env });
    return new Map();
  }
}

// =========================================================================
// BANCOS, CONSULTAS E PARCELAS
// =========================================================================

/** FlowCredi na tabela `partners`. */
const FLOWCREDI_PARTNER_ID = 3;
/** Visita e simulação de quem está simulando, para o alerta de banco novo dizer de onde ele veio. */
export type AlertJourney = { visitId?: string | null; simulationId?: string | null };
/** Home e Car Equity vêm com o nome da própria FlowCredi: não é banco, não entra no de-para. */
const OWN_NAMES = new Set(["flow", "flowcredi"]);
/** Nome do banco sem acento e em minúsculas, para comparar. */
const normBank = normalizeInstitution;

/**
 * Banco nosso (id e logo) de cada nome devolvido, pelo de-para `financial_institution_partners`. Banco novo é
 * criado como "a associar" e gera alerta; falha → sem banco e sem logo (`_shared/financial-institutions.ts`).
 */
function loadInstitutions(items: FlowSimItem[], journey?: AlertJourney): Promise<Map<string, ResolvedInstitution>> {
  const names = items.map((it) => it.banco).filter((n) => !OWN_NAMES.has(normBank(n)));
  return resolveInstitutions(FLOWCREDI_PARTNER_ID, names.map((description) => ({ description })), journey);
}

/** Converte uma simulação da FlowCredi em uma linha de consulta (simulation_consults). */
/**
 * 1ª e última parcela = as da tabela mês a mês (parcelaTotal, com MIP, DFI e tarifa). Pela doc
 * são os mesmos valores de primeiraParcela/ultimaParcela; a tabela é pedida com a mesma
 * condição (banco + produto + seguradora), então não troca a condição.
 */
function applySchedule(consult: FlowConsultation, schedule: FlowParcela[]) {
  consult.installment_schedule = schedule;
  const first = schedule[0]?.parcelaTotal;
  const last = schedule[schedule.length - 1]?.parcelaTotal;
  if (Number.isFinite(first) && first > 0) {
    consult.installment_value = first;
    if (consult.details) consult.details.primeiraParcela = first;
  }
  if (Number.isFinite(last) && last > 0) {
    consult.last_installment_value = last;
    if (consult.details) consult.details.ultimaParcela = last;
  }
}

/**
 * Converte uma simulação da FlowCredi em uma linha de consulta (simulation_consults).
 * As condições do banco vão em `details`, inclusive se a renda informada atende à mínima (`rendaSuficiente`).
 * `isSelected`: condição que aparece no card do banco. `visivel`: se a rota deixa mostrar essa condição ao cliente.
 * `rate`: regime e índice do produto, do catálogo da FlowCredi.
 * `partner_response`: a condição como a FlowCredi devolveu, inteira (as parcelas ficam em `installment_schedule`).
 */
function toConsult(it: FlowSimItem, valorImovel: number, statusId: number, isSelected: boolean, message: string | null, inst?: ResolvedInstitution, renda?: number, visivel = true, rate?: FlowRateInfo): Consultation {
  const { parcelas: _parcelas, ...response } = it;
  const consult: FlowConsultation = {
    status_id: statusId,
    is_selected: isSelected,
    external_operation_id: null,
    message,
    financial_institution_id: inst?.id ?? null,
    financial_institution_name: it.banco,
    financial_institution_partner_code: OWN_NAMES.has(normBank(it.banco)) ? null : it.banco,
    requested_value: valorImovel,
    down_payment_amount: it.valorEntrada,
    down_payment_percentage: valorImovel > 0 ? Math.round((it.valorEntrada / valorImovel) * 10000) / 100 : null,
    financed_amount: it.valorFinanciado,
    installments: it.prazo,
    cet_rate: null, // coluna ao mês (Fandi e cartão); o CET da FlowCredi é ao ano e fica em `details.cet`
    amortization_type: it.tabela,
    installment_value: it.primeiraParcela,
    last_installment_value: it.ultimaParcela,
    // Condições do banco (gravadas em simulation_consults.simulation_details)
    details: {
      banco: it.banco,
      logoUrl: inst?.logo_url ?? null,
      idProduto: it.idProduto,
      produto: it.produto,
      seguradora: it.seguradora,
      tabela: it.tabela,
      taxaJurosAnual: it.taxaJurosAnual,
      taxaJurosMensal: it.taxaJurosMensal,
      cet: Number(it.cet) > 0 ? Number(it.cet) : null,
      primeiraParcela: it.primeiraParcela,
      ultimaParcela: it.ultimaParcela,
      amortizacao: it.amortizacao,
      juros: it.juros,
      mip: it.mip,
      dfi: it.dfi,
      tac: it.tac,
      rendaMinima: it.rendaMinima,
      // Renda informada atende a renda mínima desta condição (`rendaMinima` da FlowCredi)?
      rendaSuficiente: renda && it.rendaMinima ? renda >= it.rendaMinima : null,
      valorSubsidio: it.valorSubsidio,
      valorEntrada: it.valorEntrada,
      valorFinanciado: it.valorFinanciado,
      prazo: it.prazo,
      interestRegime: rate?.interestRegime ?? null,
      rateIndexer: rate?.rateIndexer ?? null,
      uf: it.uf,
      regiao: it.regiao,
      visivel,
    },
    partner_response: stripSecrets(response),
  };
  return consult;
}

/**
 * Condição exibida ao cliente conforme rules.visible_bank_conditions (por banco, pelo idProduto).
 * Banco sem lista (ou lista vazia) → todas as condições dele.
 */
function visibleFilter(rule?: Record<string, string[]>): (it: FlowSimItem) => boolean {
  const byBank = new Map<string, Set<string>>();
  for (const [bank, ids] of Object.entries(rule ?? {})) {
    if (Array.isArray(ids) && ids.length) byBank.set(normBank(bank), new Set(ids.map((id) => String(id).trim())));
  }
  return (it) => {
    const allowed = byBank.get(normBank(it.banco));
    return !allowed || allowed.has(String(it.idProduto ?? "").trim());
  };
}

/** "Taxa Balcão": condição sem exigência de relacionamento com o banco. */
// Condição padrão do card: idProduto "Balcao" (taxa base do banco), confirmado pela FlowCredi
const isBalcao = (it: FlowSimItem) => /balc[aã]o/i.test(`${it.idProduto ?? ""} ${it.produto ?? ""}`);

/**
 * Condição exibida de cada banco: a "Taxa Balcão" (vale para quem não é cliente do banco).
 * Banco sem Balcão → menor taxa. Em qualquer caso, empate → menor taxa e depois menor 1ª parcela.
 */
function bestByBank(items: FlowSimItem[]): FlowSimItem[] {
  const best = new Map<string, FlowSimItem>();
  for (const it of items) {
    const cur = best.get(it.banco);
    if (
      !cur ||
      (isBalcao(it) && !isBalcao(cur)) ||
      (isBalcao(it) === isBalcao(cur) &&
        (it.taxaJurosAnual < cur.taxaJurosAnual ||
          (it.taxaJurosAnual === cur.taxaJurosAnual && it.primeiraParcela < cur.primeiraParcela)))
    ) {
      best.set(it.banco, it);
    }
  }
  return [...best.values()];
}

/** Mesma condição: banco + produto + seguradora (a seguradora só é comparada quando foi pedida). */
const sameCondition = (it: FlowSimItem, want: { banco: string; idProduto: string; idSeguradora?: string }) =>
  it.banco === want.banco && it.idProduto === want.idProduto && (!want.idSeguradora || it.seguradora?.id === want.idSeguradora);

/**
 * Parcelas mês a mês das condições escolhidas, em paralelo. A FlowCredi só devolve
 * `parcelas` com retornarParcelas e um único resultado: vai banco + idProduto, sem idSeguradora
 * (cada produto já tem a sua seguradora vinculada, orientação da FlowCredi; com a seguradora o
 * staging não devolveu a tabela em nenhuma condição, teste de 21/12/2026).
 * Falha numa chamada, ou retorno de outra condição → aquele banco fica sem parcelas
 * (não derruba a simulação; retorno com outra seguradora/banco/produto é descartado).
 */
async function loadSchedules(req: FlowSimRequest, picks: FlowSimItem[]): Promise<Map<FlowSimItem, FlowParcela[]>> {
  const out = new Map<FlowSimItem, FlowParcela[]>();
  const results = await Promise.allSettled(
    picks.map((it) =>
      flowSimulate({ ...req, banco: it.banco, idProduto: it.idProduto, retornarParcelas: true }),
    ),
  );
  results.forEach((r, i) => {
    const it = picks[i];
    if (r.status !== "fulfilled") {
      debugLog("⚠️ [FlowCredi] Parcelas indisponíveis:", { banco: it.banco, idProduto: it.idProduto, erro: (r.reason as Error | undefined)?.message });
      return;
    }
    const one: FlowSimItem | undefined = r.value.length === 1 ? r.value[0] : undefined;
    if (!one || !Array.isArray(one.parcelas) || one.parcelas.length === 0) {
      debugLog("⚠️ [FlowCredi] Parcelas não vieram:", { banco: it.banco, idProduto: it.idProduto, itens: r.value.length });
      return;
    }
    if (!sameCondition(one, { banco: it.banco, idProduto: it.idProduto, idSeguradora: it.seguradora?.id })) {
      // Outra condição no retorno: descarta (não mostra parcelas de outro banco/produto/seguradora)
      debugLog("⚠️ [FlowCredi] Parcelas descartadas: retorno de outra condição:", {
        pedido: { banco: it.banco, idProduto: it.idProduto, idSeguradora: it.seguradora?.id },
        retorno: { banco: one.banco, idProduto: one.idProduto, idSeguradora: one.seguradora?.id },
      });
      return;
    }
    out.set(it, one.parcelas);
  });
  return out;
}

/**
 * SIMULATE: todas as condições (uma linha por banco × produto × seguradora). As exibidas
 * ao cliente vêm com `is_selected` e as parcelas mês a mês (`installment_schedule`):
 *  - padrão (imóveis): uma por banco, a Taxa Balcão (sem Balcão → menor taxa);
 *  - `showAll` (home equity: só produtos da própria FlowCredi): todas.
 * `onlyProducts` (Car Equity): códigos (`idProduto`) aceitos; o que vier fora da lista é descartado (não é gravado nem
 * mostrado). Vazio → sem filtro. O código não vai no pedido: a simulação real de 28/12/2026 com ele, sem o banco, voltou
 * sem condições. Nas parcelas (`loadSchedules`) ele vai junto com o banco.
 * `journey`: visita e simulação, só para o alerta de banco novo.
 * Sem condição: devolve `consults` com uma linha "Sem condições" e `count = 0`.
 */
export async function simulateConditions(
  req: FlowSimRequest,
  opts: { showAll?: boolean; visibleConditions?: Record<string, string[]>; onlyProducts?: string[]; journey?: AlertJourney } = {},
): Promise<{ consults: Consultation[]; count: number }> {
  // Catálogo pedido junto com a simulação (não soma tempo); loadRateCatalog nunca lança
  const only = opts.onlyProducts ?? [];
  const [found, rates] = await Promise.all([flowSimulate(req), loadRateCatalog(req)]);
  const items = found.filter((it) => only.length === 0 || only.includes(String(it.idProduto ?? "").trim())).sort((a, b) => a.primeiraParcela - b.primeiraParcela);
  if (items.length === 0) {
    return {
      count: 0,
      consults: [{
        status_id: STATUS_NONE, is_selected: true, external_operation_id: null,
        message: null, // sem texto próprio: o nome/descrição do status vêm de status_types
        financial_institution_id: null, financial_institution_name: "FlowCredi",
        requested_value: req.valorImovel, down_payment_amount: req.valorImovel - req.valorFinanciado,
        down_payment_percentage: null, financed_amount: req.valorFinanciado, installments: req.prazo,
        cet_rate: null, installment_value: null,
      }],
    };
  }

  const institutions = await loadInstitutions(items, opts.journey);
  // Todas são gravadas; a tela só mostra as visíveis (o card de cada banco sai delas)
  const isVisible = visibleFilter(opts.visibleConditions);
  const visible = items.filter(isVisible);
  const picks = opts.showAll ? visible : bestByBank(visible);
  const schedules = await loadSchedules(req, picks);
  const pickSet = new Set(picks);
  const consults = items.map((it) => {
    // is_selected = condição exibida ao cliente (a Taxa Balcão de cada banco; sem Balcão → menor taxa)
    const consult: FlowConsultation = toConsult(it, req.valorImovel, STATUS_OK, pickSet.has(it), null, institutions.get(normBank(it.banco)), req.renda, isVisible(it), rates.get(rateKey(it.banco, it.idProduto)));
    const schedule = pickSet.has(it) ? schedules.get(it) : undefined;
    if (schedule) applySchedule(consult, schedule);
    return consult;
  });
  // Condição principal (item 62) na frente: a simulação grava a primeira `is_selected`
  // (persist-data). Entre as exibidas, a de maior prazo e, nele, a menor taxa de juros
  // (provisório: o critério pedido é o CET, que a FlowCredi informa em `details.cet`; a troca depende de decisão).
  const mainIdx = consults.reduce((best, c, i) => {
    if (!c.is_selected) return best;
    if (best < 0) return i;
    const a = consults[best], b = c as FlowConsultation, aa = a as FlowConsultation;
    const longer = Number(b.installments ?? 0) - Number(aa.installments ?? 0);
    const cheaper = Number(aa.details?.taxaJurosAnual ?? Infinity) - Number(b.details?.taxaJurosAnual ?? Infinity);
    return longer > 0 || (longer === 0 && cheaper > 0) ? i : best;
  }, -1);
  if (mainIdx > 0) consults.unshift(...consults.splice(mainIdx, 1));
  return { consults, count: items.length };
}

/** Condição pedida pela gaveta de detalhe (banco + produto + seguradora, quando a tela manda). */
function readSelection(payload: SimulationPayload): { banco: string; idProduto: string; idSeguradora?: string } {
  const s = payload?.simulation_details?.selected ?? {};
  const pick = (v: unknown) => (typeof v === "string" && v.trim().length > 0 && v.length <= 120 ? v.trim() : "");
  const sel = { banco: pick(s.banco), idProduto: pick(s.idProduto), idSeguradora: pick(s.idSeguradora) || undefined };
  if (!sel.banco || !sel.idProduto) throw businessError("Condição inválida.");
  return sel;
}

/** DETAIL: parcelas de outra condição do banco, escolhida na gaveta (somente leitura). */
export async function detailCondition(payload: SimulationPayload, req: FlowSimRequest): Promise<Consultation> {
  const sel = readSelection(payload);
  if (req.banco && sel.banco !== req.banco) throw businessError("Condição indisponível.");
  // Sem idSeguradora, como em loadSchedules; a seguradora da tela só confere o retorno
  const items = await flowSimulate({ ...req, banco: sel.banco, idProduto: sel.idProduto, retornarParcelas: true });
  // Só a condição pedida: retorno de outro banco/produto/seguradora é descartado (erro na tela)
  const one: FlowSimItem | undefined = items.find((x) => sameCondition(x, sel));
  if (!one) {
    debugLog("⚠️ [FlowCredi] DETAIL descartado: retorno de outra condição:", {
      pedido: sel, retorno: items.map((x) => ({ banco: x.banco, idProduto: x.idProduto, idSeguradora: x.seguradora?.id })),
    });
    throw businessError("Não foi possível carregar as parcelas desta condição.");
  }
  if (!Array.isArray(one.parcelas) || one.parcelas.length === 0) {
    throw businessError("Não foi possível carregar as parcelas desta condição.");
  }
  const consult: FlowConsultation = toConsult(one, req.valorImovel, STATUS_OK, true, null, undefined, req.renda);
  applySchedule(consult, one.parcelas);
  return consult;
}

// =========================================================================
// LEADS
// =========================================================================

/** Registra os aceites na API de Termos. Não lança: quem chama decide (sendLead exige ok). */
async function registerTerms(env: FlowEnv, token: string, payload: SimulationPayload, client: FlowClient): Promise<FlowLeadResult["terms"]> {
  const items = acceptedTerms(payload);
  const cpf = onlyDigits((payload.entity as Entity)?.document);
  if (items.length === 0 || cpf.length !== 11) return { ok: false, error: "sem aceites ou CPF" };
  if (!client.ip || !client.userAgent) return { ok: false, error: "sem IP ou user-agent do cliente" };
  try {
    const res = await fetch(`${flowUrls(env).terms}/acceptances/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        cpf,
        acceptedBy: `superbid:${String((payload.entity as Entity)?.entity_id ?? cpf)}`,
        items,
        ip: client.ip,
        userAgent: client.userAgent,
        channel: "wallet-sbx",
        // metadata: só textos (doc); sem simulação não vai refId
        ...(flowRefId(payload) ? { metadata: { refId: flowRefId(payload) } } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => ({}));
    // 201: gravados · 200: já existiam (idempotente, doc) · 207: item a item ("ok"/"alreadyAccepted" = aceito)
    const detail = stripPersonal(body);
    if (res.status === 201 || res.status === 200) return { ok: true, status: res.status, detail };
    if (res.status === 207) {
      if (refusedTerms(detail).length === 0) return { ok: true, status: res.status, detail };
      debugLog("⚠️ [FlowCredi Termos] Aceites gravados parcialmente:", { enviados: items, retorno: detail });
      return { ok: false, status: res.status, error: String(body?.message ?? ""), detail };
    }
    debugLog("⚠️ [FlowCredi Termos] Aceites não registrados:", { status: res.status, retorno: detail });
    return { ok: false, status: res.status, error: String(body?.message ?? ""), detail };
  } catch (err: unknown) {
    debugLog("⚠️ [FlowCredi Termos] Falha ao registrar aceites:", (err as Error)?.message);
    return { ok: false, error: (err as Error)?.message };
  }
}

/** Tipos de termo recusados no retorno da API de Termos (207: item a item). */
function refusedTerms(detail: unknown): { type: unknown; status: unknown }[] {
  const results = (detail as { results?: { type?: unknown; status?: unknown }[] } | null)?.results;
  if (!Array.isArray(results)) return [];
  return results
    .filter((r) => !["ok", "alreadyAccepted"].includes(String(r?.status)))
    .map((r) => ({ type: r?.type ?? null, status: r?.status ?? null }));
}

/** Cliente de serviço do alerta, criado uma vez (mesmo padrão de `_shared/rate-limit.ts`). */
const alertClient = (() => {
  try {
    return createClient(Deno.env.get("SUPABASE_URL")!, getSupabaseSecretKey(), { auth: { persistSession: false } });
  } catch {
    return null;
  }
})();

/** Alerta interno da FlowCredi. Falha no alerta não muda o resultado do envio. */
async function flowAlert(payload: SimulationPayload, alert: AlertKey, kind: string, subject: string, message: string, rawPayload: unknown) {
  if (!alertClient) return;
  try {
    await sendSystemAlert(alertClient, {
      alert, context: `flowcredi-service: ${kind}`, subject, message,
      visitId: payload.visit_id || null, visitUpdateId: payload.visit_update_id || null,
      simulationId: payload.simulation_id || null, simulationUpdateId: payload.simulation_update_id || null,
      details: { productId: payload.product_id, partnerId: FLOWCREDI_PARTNER_ID },
      rawPayload,
    });
  } catch (err: unknown) {
    logError("flowcredi-service: alerta", err, { kind });
  }
}

/** Texto mostrado ao cliente quando o envio falha por qualquer motivo que não seja validação. */
const LEAD_ERROR_MESSAGE = "Não conseguimos enviar sua proposta agora. Tente novamente em instantes.";

/**
 * Registra os aceites na API de Termos e, só com eles aceitos, cria o processo (POST /processos).
 * Termo aceito sem a versão exibida → para antes (erro de validação). Aceites não registrados
 * (207 com recusa, erro ou sem resposta) → lança sem criar o processo (vira "Falha" com o retorno
 * dos termos em `detail`). Processo: só 201 com `processoId` é sucesso (doc); qualquer outro →
 * lança com `code`/`details` em `detail.process`. 201 sem `processoId` → falha com alerta
 * PROPOSTA_SEM_PROCESSO (sem o id, o webhook nunca acharia a simulação).
 * [2026-12-22] Falha que não é de validação chega ao cliente sempre como LEAD_ERROR_MESSAGE; a
 * mensagem original (FlowCredi, HTTP, rede, token ausente) fica só em `detail.message` (gravada em
 * raw.detail) e nos alertas.
 */
export async function sendLead(
  payload: SimulationPayload,
  body: Record<string, unknown>,
  client: FlowClient = {},
): Promise<FlowLeadResult> {
  try {
    return await createLead(payload, body, client);
  } catch (caught: unknown) {
    if (isFlowBusinessError(caught)) throw caught; // validação: a mensagem já é para o cliente
    const original = caught as Error & { detail?: Record<string, unknown> };
    debugLog("⚠️ [FlowCredi Lead] Envio não concluído:", original?.message);
    const err = new Error(LEAD_ERROR_MESSAGE) as Error & { detail?: unknown; customerMessage?: boolean };
    err.customerMessage = true; // a mensagem já é para o cliente (`_shared/customer-error.ts`)
    err.detail = { message: original?.message ?? String(caught), ...(original?.detail ?? {}) };
    throw err;
  }
}

/** Aceites + processo na FlowCredi (ver `sendLead`). Erros com a mensagem original. */
async function createLead(
  payload: SimulationPayload,
  body: Record<string, unknown>,
  client: FlowClient,
): Promise<FlowLeadResult> {
  const env = flowEnv(payload);
  const token = flowToken();

  // Versão é obrigatória na API de Termos: sem a versão exibida (texto não carregou), não envia
  if (acceptedTerms(payload).some((t) => !t.version)) {
    throw businessError("Os termos não carregaram na tela. Recarregue a página e aceite de novo.");
  }

  // Aceites antes do processo: sem a autorização registrada na FlowCredi, o processo não é criado
  const terms = await registerTerms(env, token, payload, client);
  debugLog(`📝 [FlowCredi Termos] ${terms.status ?? "sem resposta"}`, terms.ok ? "" : { recusados: refusedTerms(terms.detail), erro: terms.error ?? null });
  if (!terms.ok) {
    // Mensagem original (vai para detail.message); sem mensagem da FlowCredi, o que aconteceu
    const msg = terms.error && terms.status
      ? terms.error
      : terms.status
        ? `FlowCredi respondeu HTTP ${terms.status} ao registrar os aceites.`
        : `Não foi possível registrar os aceites na FlowCredi${terms.error ? ` (${terms.error})` : ""}.`;
    if (terms.status === 401 || terms.status === 403) {
      await flowAlert(payload, "terms_token_refused", "TOKEN_RECUSADO", "Alerta FlowCredi: token recusado na API de Termos ⚠️",
        `A API de Termos (${env}) respondeu HTTP ${terms.status} com o token FLOWCREDI_API_KEY. Nenhuma proposta está sendo enviada.`,
        { status: terms.status, env });
    }
    const err = new Error(msg) as Error & { detail?: unknown };
    err.detail = { terms: { status: terms.status ?? null, refused: refusedTerms(terms.detail), error: terms.error ?? null } };
    throw err;
  }

  debugLog(`📨 [FlowCredi Processos] Criando processo ${String(body.produto)} (${env}) refId:`, body.refId);

  const res = await flowFetch(`${flowUrls(env).process}/processos`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }, 20000);
  const resp = await res.json().catch(() => ({}));
  if (res.status !== 201) {
    // Erro da Process API (doc: { message, code, details }; 409 = processo já existe ou CPF
    // duplicado). Tudo vai para o raw: mensagem em detail.message, code e details em detail.process.
    debugLog(`⚠️ [FlowCredi Processos] HTTP ${res.status}:`, { code: resp?.code ?? null, message: resp?.message ?? null });
    if (res.status === 401 || res.status === 403) {
      await flowAlert(payload, "process_token_refused", "TOKEN_RECUSADO", "Alerta FlowCredi: token recusado na API de Processos ⚠️",
        `A API de Processos (${env}) respondeu HTTP ${res.status} com o token FLOWCREDI_API_KEY. Nenhuma proposta está sendo criada.`,
        { status: res.status, env });
    } else if (res.status === 400) {
      await flowAlert(payload, "proposal_invalid_data", "PROPOSTA_DADO_INVALIDO", "Alerta FlowCredi: proposta recusada por dado inválido ⚠️",
        String(resp?.message || "A API de Processos respondeu HTTP 400."),
        { status: 400, produto: body.produto ?? null, code: resp?.code ?? null }); // details ficam só no raw (podem ter dados do cliente)
    }
    const err = new Error(String(resp?.message || `FlowCredi respondeu HTTP ${res.status} ao criar o processo.`)) as Error & { detail?: unknown };
    err.detail = { process: { status: res.status, code: resp?.code ?? null, details: resp?.details ?? null } };
    throw err;
  }

  // A doc traz processoId sempre (obrigatório no 201). Sem ele (ou corpo ilegível), não é sucesso.
  const processoId = resp?.processoId ? String(resp.processoId) : "";
  if (!processoId) {
    await flowAlert(payload, "proposal_without_process", "PROPOSTA_SEM_PROCESSO", "Alerta FlowCredi: proposta criada sem processoId ⚠️",
      "A API de Processos respondeu HTTP 201 sem processoId. A proposta pode existir na FlowCredi: confira pelo refId antes de reenviar.",
      { status: res.status, env, produto: body.produto ?? null, refId: body.refId ?? null });
    const err = new Error("A API de Processos respondeu HTTP 201 sem processoId.") as Error & { detail?: unknown };
    err.detail = { process: { status: res.status, code: "PROPOSTA_SEM_PROCESSO", details: null } };
    throw err;
  }
  return { processoId, status: res.status, terms };
}

/** Linha de consulta do lead enviado (Lead · Enviado, sem banco). `processoId` → external_operation_id. */
export function leadConsult(
  req: FlowSimRequest,
  processoId: string | null | undefined,
  opts: { withDownPayment?: boolean } = { withDownPayment: true },
): Consultation {
  // Entrada só existe no financiamento imobiliário; no crédito com garantia (home/car equity) não há entrada
  const entrada = opts.withDownPayment ? Math.max(0, req.valorImovel - req.valorFinanciado) : null;
  return {
    status_id: STATUS_LEAD_SENT,
    is_selected: true,
    external_operation_id: processoId ?? null,
    message: null, // sem texto próprio: o nome/descrição do status vêm de status_types
    financial_institution_id: null,
    financial_institution_name: "FlowCredi",
    requested_value: req.valorImovel,
    down_payment_amount: entrada,
    down_payment_percentage: entrada !== null && req.valorImovel > 0 ? Math.round((entrada / req.valorImovel) * 10000) / 100 : null,
    financed_amount: req.valorFinanciado,
    installments: req.prazo,
    cet_rate: null,
    installment_value: null,
  };
}

/** Lead (corpo do processo) para auditoria (raw), sem dados pessoais do titular. */
export const maskLead = (body: Record<string, unknown>) => ({
  ...body,
  participantes: (Array.isArray(body.participantes) ? body.participantes : []).map((p: Record<string, unknown>) => ({
    ...p,
    documento: "***", nome: "***", email: "***", telefone: "***", data_nascimento: "***", nome_mae: p.nome_mae ? "***" : undefined,
    logradouro: p.logradouro ? "***" : undefined, numero: p.numero ? "***" : undefined, complemento: p.complemento ? "***" : undefined,
  })),
});
