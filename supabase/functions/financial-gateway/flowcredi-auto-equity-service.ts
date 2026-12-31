/**
 * @fileoverview FLOWCREDI · CRÉDITO COM GARANTIA DE VEÍCULO (CAR EQUITY / CGA)
 * @path supabase/functions/financial-gateway/flowcredi-auto-equity-service.ts
 *
 * @description Jornada de Car Equity com a FlowCredi (parceiro 3, produto 7). Mesmas três ações de
 * imóveis e home equity [21/12/2026: antes só havia o envio]. SIMULATE e DETAIL só com a etapa de
 * ofertas ligada (padrão); desligada (rules.show_offers_step = false), só o LEAD:
 *
 *  1. SIMULATE  (EXECUTE_SIMULATION): simulador com tipoCredito "CGA" (valorImovel = valor do veículo,
 *               como no exemplo da doc); condições dos produtos da rota (rules.visible_bank_conditions, hoje só o
 *               CGA_PRICE), com as parcelas. Persiste, sem e-mail.
 *  2. DETAIL    (EXECUTE_SIMULATION com `simulation_details.selected`): parcelas de outra condição (só leitura).
 *  3. LEAD      (SUBMIT_LEAD): valida as entradas, confere os aceites e cria o processo CGA (POST /processos).
 *               O e-mail ao cliente sai aqui.
 *
 * --- ENTRADAS (simulation_details, digitadas pelo cliente; como no site da FlowCredi + mínimo do PDF) ---
 * vehicle_plate, vehicle_state (UF), vehicle_year (fabricação), vehicle_value, vehicle_owner (bool),
 * vehicle_paid (bool), outstanding_balance e outstanding_bank (se não quitado), requested_value,
 * installments, loan_purpose, monthly_income, professional_status, profession, credit_restriction.
 * Nome, CPF, e-mail, telefone, nascimento, endereço e nome da mãe vêm do cadastro (entity);
 * customer_zip/customer_address só quando o cadastro não tem endereço.
 *
 * --- LIMITES ---
 * Em `rules` (sem a chave, vale o padrão): crédito até max_loan_percentage % do veículo (padrão 100)
 * menos o saldo devedor; crédito mínimo min_loan_amount; prazo até max_term_months (padrão 60, nas
 * parcelas da lista TERMS). Elegibilidade: max_vehicle_age_years, allowed_licensing_states,
 * min_vehicle_value. FlowCredi (26/11/2026): LTV até 120%, até 60 meses, todas as UFs (licenciamento),
 * veículo a partir de R$ 10 mil e crédito a partir de R$ 5 mil. A rota usa 80%: em 28/12/2026 o simulador de homologação
 * respondeu com 80% do valor do veículo e recusou (HTTP 400) com 98%, 100% e 120%.
 *
 * --- PROCESSO (Process API, produto CGA) ---
 * Raiz: aceites, refId (= simulation_id), valor_credito, valor_garantia (veículo), prazo_meses, finalidade.
 * participantes[PRINCIPAL]: profissao, tipo_renda (lista TipoRenda, sem conversão), nome_mae e residência
 * (cep, estado, cidade, logradouro, numero, bairro) do cadastro Superbid; sem cadastro, o
 * CEP e o endereço digitados. dados_garantia: placa, tipo_veiculo "Carro", uf_licenciamento,
 * propriedade_objeto, ano_fabricacao, veiculo_quitado, saldo_devedor e banco_saldo_devedor.
 * Restrição SPC/Serasa (Sim/Não) e banco do saldo devedor (veículo financiado) vêm da tela.
 *
 * Histórico:
 * - 31/12/2026: comentários nas funções e constantes que não tinham (v215). Nada muda no funcionamento.
 * - 29/12/2026: a visita e a simulação vão junto, para o alerta de banco novo (v190). A simulação não muda.
 * - 28/12/2026: comentários: a renda é pedida antes do crédito e chega já na simulação (v172). Nada muda no funcionamento.
 * - 28/12/2026: comentário do limite de 80% usado na rota (v170). Nada muda no funcionamento.
 * - 28/12/2026: a simulação é pedida sem o código do produto; o filtro dos produtos da rota é só nosso (v168).
 * - 28/12/2026: só os produtos da rota na simulação (a FlowCredi devolve também Crédito Pessoal e Cheque Especial, que
 *   são referência do site dela); etapa de ofertas ligada por padrão (v167).
 * - 28/12/2026: a simulação não envia mais e-mail; ele sai no envio da solicitação (`flowcredi-lead-email.ts`) (v165).
 * - 25/12/2026: descrição do arquivo no padrão (`@fileoverview`) (v112). Nada muda no funcionamento.
 */

import { SimulationResponse, SimulationPayload, SimulationFinancials, Entity } from "../_shared/types.ts";
import { debugLog } from "../_shared/logger.ts";
import {
  FlowAction, FlowSimRequest, FlowRules, FlowClient,
  businessError, num, optionalIncome, assertTermByAge, resolveFlowAction, birthDateOf, assertPF, assertRequiredConsents,
  flowEnv, flowPrincipal, flowRefId, consentFlags, entityAddress, fmtCep, compact,
  simulateConditions, detailCondition, sendLead, leadConsult, maskLead,
} from "./flowcredi-service.ts";

/** Nome do produto nas mensagens ao cliente. */
const PRODUCT_LABEL = "O crédito com garantia de veículo";

/** Estados aceitos no licenciamento do veículo. */
const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];
const TERMS = ["12", "24", "30", "36", "42", "48", "54", "60", "66", "70"]; // parcelas aceitas pela API (CGA); corte em rules.max_term_months
/** Motivos do crédito aceitos pela API, enviados como escolhidos. */
const PURPOSES = ["Pagamento de dívidas", "Refinanciamento de dívidas", "Reforma de casa", "Aquisição de Bens", "Outros"];
// Tipo de renda: lista TipoRenda da Process API (process-api.yaml), enviada como escolhida
const PROFESSIONAL_STATUS = ["Aposentado", "Assalariado", "Autônomo", "Empresário", "Outros"];
/** Placa no formato antigo (ABC-1234) ou Mercosul (ABC1D23). */
const PLATE_RE = /^[A-Z]{3}-?\d[A-Z0-9]\d{2}$/;

/** Valor em reais, arredondado no centavo. */
const money = (v: unknown) => Math.round(num(v) * 100) / 100;
/** Texto sem espaços sobrando, até `max` caracteres. */
const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
/** Ano com quatro números, de 1950 até o ano que vem; fora disso, vazio. */
const year = (v: unknown) => {
  const y = String(v ?? "").trim();
  const n = Number(y);
  return /^\d{4}$/.test(y) && n >= 1950 && n <= new Date().getFullYear() + 1 ? y : "";
};

/** Códigos dos produtos da FlowCredi mostrados no Car Equity, de `rules.visible_bank_conditions`. Vazio → todos. */
export function autoEquityProducts(rules: FlowRules | null | undefined): string[] {
  const lists = Object.values(rules?.visible_bank_conditions ?? {}).filter(Array.isArray);
  return [...new Set(lists.flat().map((id) => String(id).trim()).filter(Boolean))];
}

/** Valida as entradas do cliente e monta o corpo de POST /processos (produto CGA). */
/**
 * Elegibilidade do CGA (FlowCredi, item 4.4), configurável em `rules`: ano de fabricação a partir de
 * (ano atual − max_vehicle_age_years), UFs de licenciamento aceitas e valor mínimo do veículo.
 */
function eligibility(rules: FlowRules | null | undefined) {
  const r = rules ?? {};
  return {
    minYear: r.max_vehicle_age_years ? new Date().getFullYear() - Number(r.max_vehicle_age_years) : null,
    states: Array.isArray(r.allowed_licensing_states) && r.allowed_licensing_states.length ? r.allowed_licensing_states.map((x) => String(x).toUpperCase()) : null,
    minValue: r.min_vehicle_value ? Number(r.min_vehicle_value) : null,
    maxPct: r.max_loan_percentage ? Number(r.max_loan_percentage) : 100,
    minCredit: r.min_loan_amount ? Number(r.min_loan_amount) : 1,
    maxTerm: r.max_term_months ? Number(r.max_term_months) : 60, // e-mail FlowCredi 26/11: até 60 meses
  };
}

/**
 * Veículo e crédito (passos 1 e 3): validados na simulação e de novo no envio. Devolve o pedido
 * do simulador (CGA) e os dados do veículo usados no processo.
 */
export function buildAutoEquityInputs(payload: SimulationPayload, rules: FlowRules = {}) {
  const elig = eligibility(rules);
  const sim: SimulationFinancials = payload.simulation_details || ({} as SimulationFinancials);
  assertPF(payload, PRODUCT_LABEL);
  const birth = birthDateOf(payload); // valida o nascimento do cadastro antes das demais entradas

  const placa = String(sim.vehicle_plate ?? "").trim().toUpperCase();
  if (!PLATE_RE.test(placa)) throw businessError("Informe a placa do veículo.");
  // Ano de fabricação: o site da FlowCredi pede e é critério de elegibilidade do parceiro
  const anoVeiculo = year(sim.vehicle_year);
  if (!anoVeiculo) throw businessError("Informe o ano de fabricação do veículo.");
  const uf = String(sim.vehicle_state ?? "").trim().toUpperCase();
  if (!UFS.includes(uf)) throw businessError("Informe a UF de licenciamento.");
  if (elig.states && !elig.states.includes(uf)) throw businessError(`Veículos licenciados em ${uf} ainda não são aceitos.`);

  const valorVeiculo = money(sim.vehicle_value);
  if (!(valorVeiculo > 0)) throw businessError("Informe o valor do veículo.");
  if (elig.minValue && valorVeiculo < elig.minValue) throw businessError(`O veículo deve valer pelo menos R$ ${elig.minValue.toLocaleString("pt-BR")}.`);
  const quitado = sim.vehicle_paid === true;
  const saldoDevedor = quitado ? 0 : money(sim.outstanding_balance);
  if (!(saldoDevedor >= 0)) throw businessError("Informe o saldo devedor do veículo.");
  const maxCredito = Math.floor((valorVeiculo * elig.maxPct) / 100 - saldoDevedor);
  if (!(maxCredito >= elig.minCredit)) throw businessError("O saldo devedor não permite crédito com este veículo em garantia.");
  const valorEmprestimo = money(sim.requested_value);
  if (!(valorEmprestimo >= elig.minCredit) || valorEmprestimo > maxCredito) {
    throw businessError(`O valor do crédito deve ficar entre R$ ${elig.minCredit.toLocaleString("pt-BR")} e R$ ${maxCredito.toLocaleString("pt-BR")}.`);
  }
  const parcelas = String(Math.trunc(num(sim.installments)));
  if (!TERMS.includes(parcelas) || Number(parcelas) > elig.maxTerm) throw businessError("Escolha o número de parcelas.");
  assertTermByAge(birth, Number(parcelas), rules.max_age_at_term_end_months);
  const motivo = String(sim.loan_purpose ?? "");
  if (!PURPOSES.includes(motivo)) throw businessError("Escolha o motivo do crédito.");
  const bancoSaldo = quitado ? "" : text(sim.outstanding_bank, 100);
  if (!quitado && bancoSaldo.length < 2) throw businessError("Informe o banco do financiamento do veículo.");
  // Renda: opcional no simulador; a tela pede antes, no passo "Sua renda", e ela já vem na simulação; se informada, respeita a mínima
  const renda = optionalIncome(sim.monthly_income, rules.min_monthly_income);

  const req: FlowSimRequest = {
    valorImovel: valorVeiculo, prazo: Number(parcelas), valorFinanciado: valorEmprestimo,
    dataNascimento: birth, tipoCredito: "CGA", renda, env: flowEnv(payload),
  };
  return { req, placa, anoVeiculo, uf, quitado, saldoDevedor, bancoSaldo, motivo };
}

/** Valida as entradas do envio (veículo, crédito, renda e ocupação) e monta o corpo do processo CGA. */
export function buildAutoEquityLead(payload: SimulationPayload, rules: FlowRules = {}) {
  const sim: SimulationFinancials = payload.simulation_details || ({} as SimulationFinancials);
  const { req, placa, anoVeiculo, uf, quitado, saldoDevedor, bancoSaldo, motivo } = buildAutoEquityInputs(payload, rules);
  const valorVeiculo = req.valorImovel;
  const valorEmprestimo = req.valorFinanciado;
  const parcelas = String(req.prazo);

  const renda = money(sim.monthly_income);
  if (!(renda > 0)) throw businessError("Informe sua renda bruta familiar.");
  const situacao = String(sim.professional_status ?? "");
  if (!PROFESSIONAL_STATUS.includes(situacao)) throw businessError("Informe sua situação profissional.");
  const profissao = text(sim.profession, 80);
  if (profissao.length < 2) throw businessError("Informe sua profissão.");
  if (typeof sim.credit_restriction !== "boolean") throw businessError("Informe se há restrição no SPC/Serasa.");

  // Residência: cadastro Superbid; o CEP e o endereço digitados só valem quando o cadastro não tem
  const home = entityAddress(payload);
  const fromProfile = !!(home.cep && home.cidade && home.estado);
  const cep = String(sim.customer_zip ?? "").replace(/\D/g, "");
  const endereco = text(sim.customer_address, 200);
  if (!fromProfile && (cep.length !== 8 || endereco.length < 5)) throw businessError("Informe seu CEP e endereço.");

  const principal = flowPrincipal(payload, PRODUCT_LABEL, renda, {
    profissao: profissao,
    tipo_renda: situacao,
    nome_mae: home.nome_mae,
    // Residência: cadastro Superbid; sem ele, o CEP e o endereço digitados
    cep: fromProfile ? home.cep : fmtCep(cep),
    estado: home.estado,
    cidade: home.cidade,
    logradouro: fromProfile ? home.logradouro : endereco,
    numero: home.numero,
    complemento: home.complemento,
    bairro: home.bairro,
  });

  const lead = {
    ...consentFlags(payload),
    produto: "CGA",
    refId: flowRefId(payload),
    valor_credito: valorEmprestimo,
    valor_garantia: valorVeiculo,
    prazo_meses: Number(parcelas),
    finalidade: motivo,
    restricao_spc_serasa: sim.credit_restriction === true ? "Sim" : "Não",
    participantes: [principal],
    dados_garantia: compact({
      placa_veiculo: placa.replace("-", ""),
      tipo_veiculo: "Carro",
      uf_licenciamento: uf,
      propriedade_objeto: sim.vehicle_owner === true ? "Sim" : "Não",
      ano_fabricacao: Number(anoVeiculo),
      veiculo_quitado: quitado,
      saldo_devedor: quitado ? null : saldoDevedor,
      banco_saldo_devedor: bancoSaldo,
    }),
  };

  return { lead, req };
}

/** Executa a ação da jornada. Retorna `{ result, persist }`: `persist=false` no DETAIL (somente leitura). */
export async function processFlowcrediAutoEquity(
  payload: SimulationPayload,
  rules: FlowRules,
  step: string = "EXECUTE_SIMULATION",
  client: FlowClient = {},
): Promise<{ action: FlowAction; result: SimulationResponse; persist: boolean }> {
  const action = resolveFlowAction(payload, step);

  // Etapa de ofertas desligada (rules.show_offers_step = false): só o envio do processo
  if (action !== "LEAD" && rules.show_offers_step === false) {
    throw businessError("A simulação não está disponível para este produto.");
  }

  // 1) SIMULATE — condições do CGA, só dos produtos da rota
  if (action === "SIMULATE") {
    const inp = buildAutoEquityInputs(payload, rules);
    const req = inp.req;
    const { consults, count } = await simulateConditions(req, { showAll: true, onlyProducts: autoEquityProducts(rules), journey: { visitId: payload.visit_id, simulationId: payload.simulation_id } });
    // Crédito com garantia não tem entrada (o simulador devolve valor do veículo − crédito)
    for (const c of consults) { c.down_payment_amount = null; c.down_payment_percentage = null; }
    if (count === 0) {
      return {
        action,
        persist: true,
        result: { success: true, message: "Nenhuma condição encontrada.", consults, raw: { action, request: { ...req, dataNascimento: "***" }, count: 0 } },
      };
    }

    return {
      action,
      persist: true,
      result: {
        success: true,
        message: `${count} condição(ões) encontrada(s).`,
        consults,
        raw: { action, request: { ...req, dataNascimento: "***" }, count },
      },
    };
  }

  // 2) DETAIL — parcelas de outra condição (somente leitura)
  if (action === "DETAIL") {
    const { req } = buildAutoEquityInputs(payload, rules);
    const consult = await detailCondition(payload, req);
    return { action, persist: false, result: { success: true, message: "Parcelas da condição.", consults: [consult], raw: { action } } };
  }

  // 3) LEAD — cria o processo CGA
  assertRequiredConsents(payload);
  const { lead, req } = buildAutoEquityLead(payload, rules);
  debugLog("🚗 [FlowCredi Car Equity] Criando processo (refId):", lead.refId);
  const response = await sendLead(payload, lead, client);
  return {
    action,
    persist: true,
    result: {
      success: true,
      consults: [leadConsult(req, response.processoId, { withDownPayment: false })],
      raw: { action, lead: maskLead(lead), response },
    },
  };
}
