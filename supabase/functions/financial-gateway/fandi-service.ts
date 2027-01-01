/**
 * @fileoverview FANDI SERVICE - MOTOR DE INTEGRAÇÃO BANCÁRIA
 * @path supabase/functions/financial-gateway/fandi-service.ts
 * 
 * ============================================================================
 * 🤖 GEMINI ARCHITECTURE SPECIFICATION: HIGH-PERFORMANCE GATEWAY INTEGRATION
 * ============================================================================
 * [MUDANÇAS ARQUITETURAIS - OTIMIZAÇÃO E RESILIÊNCIA]:
 * 1. {Micro-otimização de CPU}: Expressões Regulares (Regex) de limpeza de 
 *    CPF/CNPJ e Telefone foram centralizadas no topo (Sanitização Preemptiva).
 * 2. {Serverless Stability}: Uso obrigatório de `await` em chamadas de side-effect 
 *    (como alertas) para evitar que o Deno/Edge Runtime mate a função 
 *    prematuramente.
 * 3. {DRY Pattern}: Implementação do `buildErrorResponse` para padronizar a 
 *    saída de falhas de rede/API, enxugando dezenas de linhas repetitivas.
 * 4. {Síncrono por Negócio}: A Inclusão (Passo 5) é mantida síncrona intencionalmente
 *    para garantir que a proposta conste no CRM do lojista antes do feedback ao cliente.
 * 5. {De-para dos bancos} [25/12/2026]: `resolveInstitutions` não recebe mais o cliente; o módulo cria o seu.
 * 6. {Alertas de cadastro} [25/12/2026]: saíram daqui. Quem avisa a equipe é a resposta marcada na tela Resultados
 *    (`alert_enabled`), na gravação da simulação (`persist-data.ts`); a função não recebe mais o cliente.
 * 
 * Documentação da Fandi (Checkout V2, a versão usada aqui):
 * - Início:              https://checkout.fandi.com.br/doc
 * - API do Checkout:     https://doc.clickup.com/3006379/p/h/2vqxb-454377/98a31d3126b1d06
 * - Interface:           https://doc.clickup.com/3006379/p/h/2vqxb-454397/648d4a5d61558b6
 * - Migração V1 para V2: https://doc.clickup.com/3006379/p/h/2vqxb-456857/926a4c28b7c5df4
 * - Versão 1 (legado):   https://doc.clickup.com/3006379/p/h/2vqxb-44723/6811ecf4e4aafcf
 * - Swagger V2:          https://core.fandi.com.br/swagger/index.html (fora do ar em 30/12/2026)
 * - Swagger homologação: https://api-hml.fandi.com.br/comercial/swagger/index.html (fora do ar em 30/12/2026)
 * - Checkout de teste:   https://checkout.fandi.com.br/test-drive
 * 
 * Histórico:
 * - 01/01/2027: as quatro chamadas à Fandi (sessão, contexto, simulação e envio) leem a resposta por `readFandiJson`: página HTML
 *   (ex.: 503 com a Fandi fora do ar) grava "Fandi respondeu HTTP 503, sem JSON." no evento, com o código, no lugar de
 *   "Unexpected token '<'". O contexto não grava mais a página inteira na mensagem. A mensagem do cliente não muda.
 * - 31/12/2026: cada chamada à Fandi vira um evento em simulation_events (sessão, simulação e envio da proposta). O erro do envio,
 *   que antes se perdia quando a chamada não se completava, fica gravado (v215). O que a Fandi recebe não muda.
 * - 30/12/2026: links da documentação da Fandi de volta ao cabeçalho (v203). Nada muda no funcionamento.
 * - 29/12/2026: a falha guarda o status HTTP da Fandi (`http_status`), que vai no alerta da resposta (v190).
 * - 25/12/2026: lint sem erro: `const` no que nunca muda (v124). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { 
  SimulationResponse,
  Consultation, 
  SimulationPayload,
  SimulationFinancials, 
  Seller
} from "../_shared/types.ts";

import { Entity, Offer, JourneyRules } from "../_shared/types.ts";
import { STATUS } from "../_shared/types.ts";
import { generateSignature } from '../_shared/crypto.ts';
import { generateUserEmailNotificationHtml } from "./fandi-notifications.ts";
import { normalizeInstitution, resolveInstitutions } from "../_shared/financial-institutions.ts";
import { debugLog } from "../_shared/logger.ts";
import { validateOfferMarginBounds } from "../_shared/simulation-bounds.ts";
import { createEventTrail, type EventTrail, eventReason } from "../_shared/simulation-events.ts";

/**
 * ============================================================================
 * 🧮 HELPERS DE NEGÓCIO
 * ============================================================================
 */

/**
 * Gera um CPF válido a partir de um ID de vendedor (seller_id) preenchendo
 * com zeros à esquerda e calculando os dois dígitos verificadores (DV).
 * Obrigatório para aprovação de GUID caso a política do lojista exija.
 */
function generateCpfFromSellerId(sellerId: string | number): string {
  const base = String(sellerId || "").replace(/\D/g, "").padStart(9, '0').slice(-9);
  let sum1 = 0;
  for (let i = 0; i < 9; i++) sum1 += parseInt(base[i], 10) * (10 - i);
  const dv1 = (sum1 % 11) < 2 ? 0 : 11 - (sum1 % 11);

  let sum2 = 0;
  for (let i = 0; i < 9; i++) sum2 += parseInt(base[i], 10) * (11 - i);
  sum2 += dv1 * 2;
  const dv2 = (sum2 % 11) < 2 ? 0 : 11 - (sum2 % 11);
  return base + dv1 + dv2;
}

/** Categoria da falha numa chamada à Fandi: sem resposta no tempo é `timeout`; o resto é erro do parceiro. */
const fandiReason = (error: unknown) => (eventReason(error) === "timeout" ? "timeout" : "partner_error");

/**
 * Lê a resposta da Fandi como JSON, em qualquer status (a Fandi manda a recusa de negócio em JSON, também com erro).
 * Corpo que não é JSON (ex.: a página HTML de um 503, com a Fandi fora do ar): erro "Fandi respondeu HTTP <status>, sem JSON.",
 * com o código em `status`, sem o corpo da página. Corpo vazio: `null`.
 */
async function readFandiJson(response: Response): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const text = await response.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error(`Fandi respondeu HTTP ${response.status}, sem JSON.`), { status: response.status });
  }
}


/**
 * ============================================================================
 * 🚀 ORQUESTRADOR PRINCIPAL (FANDI PIPELINE)
 * ============================================================================
 */
export async function processSimulationFandi(
  payload: SimulationPayload,
  trustedRules: JourneyRules,
  events: EventTrail = createEventTrail(),
): Promise<SimulationResponse> {

  // --------------------------------------------------------------------------
  // 0. 🛡️ ZERO-TRUST GUARD: VALIDAÇÃO DE INTEGRIDADE FINANCEIRA
  // --------------------------------------------------------------------------
  // Valida requested_value/down_payment ANTES de qualquer chamada à API real da
  // Fandi — contra `trustedRules` (resolvido server-side em simulation-handler.ts,
  // nunca `payload.rules` cru, que pode ter sido influenciado pelo cliente).
  validateOfferMarginBounds(trustedRules, payload.offer, payload.simulation_details);

  // --------------------------------------------------------------------------
  // 1. EXTRAÇÃO PADRONIZADA DE ESTADO
  // --------------------------------------------------------------------------
  const simulation = (payload.simulation_details as SimulationFinancials) || {};
  const entity = (payload.entity as Entity) || {};
  const offer = (payload.offer as Offer) || {};
  const seller = (payload.seller as Seller) || {};
  const integrationDetails = payload?.integration_details || {};
  
  const FANDI_API_KEY = Deno.env.get("FANDI_API_KEY");
  console.log("[Fandi Service] FANDI_API_KEY:", FANDI_API_KEY ? "✅ Encontrada" : "❌ Não encontrada");
  const CNPJ_LOJA = integrationDetails.cnpjLoja; 
  const MASTER_SECRET = Deno.env.get('WEBHOOK_MASTER_SECRET');

  if (!FANDI_API_KEY) throw new Error("FANDI_API_KEY não encontrada no ambiente.");

  // 🔥 [MICRO-OTIMIZAÇÃO DE CPU]: Sanitização Preemptiva
  // Evita rodar Regex pesadas dentro da construção repetitiva de objetos JSON
  const safeCpfCnpj = (entity.document || "").replace(/\D/g, "");
  const safePhone = (entity.phone || "").replace(/\D/g, "");

  // --------------------------------------------------------------------------
  // 2. ASSINATURA DE WEBHOOK (HMAC SECURITY)
  // --------------------------------------------------------------------------
  const simulationId = payload.simulation_id;
  const simulationUpdateId = crypto.randomUUID();
  const timestamp = Date.now().toString(); 
  
  // Lacramos a identidade da simulação e o momento do envio para evitar ataques de replay
  const payloadToSign = `${payload.simulation_id}.${simulationUpdateId}.${timestamp}`;
  const signature = await generateSignature(payloadToSign, MASTER_SECRET ?? "");

  // [FIX]: antes cravava a URL de um projeto específico -- quebrava em
  // qualquer outro ambiente (o Fandi recebia a URL errada de callback e
  // confirmava a operação no projeto errado). Igual ao padrão já usado em
  // `financial-gateway-gate`/`sbx-auth` ao chamar o `orchestrator`.
  const webhookBase = `${Deno.env.get("SUPABASE_URL")}/functions/v1/financial-gateway-webhook/fandi`;
  const WEBHOOK_URL = `${webhookBase}/${simulationId}/${simulationUpdateId}/${timestamp}/${signature}`;

  const GUID_URL = 'https://core.fandi.com.br/v2/checkout/obter-guid';

  const codigoParceiro = `${payload.event!.event_id}/${payload.offer!.offer_id}`;
  const sellerId = payload.seller?.seller_id;
  const SEND_CPF_VENDEDOR = false;
  const cpfVendedor = (SEND_CPF_VENDEDOR && sellerId) ? generateCpfFromSellerId(sellerId) : null;

  // ==========================================================================
  // 🌐 PASSO 1: SOLICITAÇÃO DE GUID (HANDSHAKE INICIAL)
  // Cria a sessão de checkout vinculando o cliente ao lojista.
  // ==========================================================================
  const bodyGuid = { 
    config: { 
      chaveAcesso: FANDI_API_KEY, 
      cnpjLoja: CNPJ_LOJA, 
      urlCallback: WEBHOOK_URL,
      confirmarDados: [], 
      exibeTelaFinalizacao: false,
      ...(codigoParceiro ? { codigoParceiro } : {}),
      ...(cpfVendedor ? { cpfVendedor: cpfVendedor.replace(/\D/g, "") } : {})
    },
    cliente: {
      nome: entity.name,
      cpfCnpj: safeCpfCnpj, // Aplicação de variável sanitizada
      dataNascimento: entity.birth_date, 
      celular: safePhone,   // Aplicação de variável sanitizada
      sexo: entity.gender || "M",
      possuiCnh: true,
      usoComercial: false,
      pcd: false,
      usoTaxi: false
    },
    simulacao: { 
      valorEntrada: simulation.down_payment_amount, 
      quantidadeParcelas: simulation.installments 
    },
    veiculo: {
      modeloId: null, 
      valorVeiculo: simulation.requested_value || offer?.offer_value || 0,
      zeroKm: false,
      anoFabricacao: offer.vehicle_details?.manufacture_year,
      anoModelo: offer.vehicle_details?.model_year,
      fipe: offer.vehicle_details?.fipe_code
    }
  };

  let guidResult;
  let guidStatus: number | undefined;
  try {
    const guidResponse = await fetch(GUID_URL, { 
      method: 'POST', 
      headers: { 'Content-Type': 'application/json', 'fandi-tipo-servico': 'checkout' }, 
      body: JSON.stringify(bodyGuid) 
    });
    // ✨ [OBSERVABILIDADE]: sem isso, uma rejeição de negócio do Fandi (retorno falsy)
    // não deixa nenhum rastro do HTTP status nem do corpo cru da resposta — só o
    // texto genérico que devolvemos pro cliente. Loga ANTES do .json() poder falhar.
    debugLog(`[Fandi GUID] HTTP ${guidResponse.status}`, { url: GUID_URL, bodyGuid });
    guidStatus = guidResponse.status;
    guidResult = await readFandiJson(guidResponse);
    debugLog("[Fandi GUID] Resposta bruta recebida.", guidResult);
  } catch (error: unknown) {
    debugLog("Erro de comunicação com Fandi (GUID).", bodyGuid);
    events.failure("fandi", "partner_session", error, { call: "guid", http_status: guidStatus }, fandiReason(error));
    return buildErrorResponse(8, "Erro de comunicação com Fandi (GUID).", simulation, { etapa: "guid", http_status: guidStatus, enviado: bodyGuid, erro: error });
  }

  // Tratamento específico de Regras de Negócio na geração do GUID
  if (!guidResult?.retorno) {
    const apiMessage = guidResult?.message || `Falha ao gerar GUID (HTTP ${guidStatus}).`;
    // ✨ [OBSERVABILIDADE]: captura o payload completo que enviamos e a resposta
    // completa que o Fandi devolveu, pra próxima falha vir com o motivo real.
    debugLog("[Fandi GUID] Rejeitado pelo Fandi (retorno falsy).", { bodyGuid, guidResult });
    events.failure("fandi", "partner_session", apiMessage, { call: "guid", http_status: guidStatus, response: guidResult }, "partner_error");
    return buildErrorResponse(8, apiMessage, simulation, { etapa: "guid", http_status: guidStatus, enviado: bodyGuid, resposta: guidResult });
  }

  const guid = guidResult.retorno;

  // ==========================================================================
  // 🔑 PASSO 2: OBTENÇÃO DE CONTEXTO E TOKEN (AUTORIZAÇÃO)
  // Recupera o endpoint específico de processamento e o JWT da sessão.
  // ==========================================================================
  let contextData;
  let contextStatus: number | undefined;
  try {
    const contextResponse = await fetch(`https://core.fandi.com.br/v2/checkout`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json', 'fandi-tipo-servico': 'checkout', 'apikey': guid }
    });
    contextStatus = contextResponse.status;
    contextData = await readFandiJson(contextResponse);
    // Erro com JSON: guarda a mensagem da Fandi, nunca a página inteira
    if (!contextResponse.ok) {
      throw Object.assign(new Error(`Fandi respondeu HTTP ${contextResponse.status}${contextData?.message ? `: ${contextData.message}` : "."}`), { status: contextResponse.status });
    }
  } catch (error: unknown) {
    events.failure("fandi", "partner_session", error, { call: "context", http_status: contextStatus }, fandiReason(error));
    return buildErrorResponse(8, "Erro de conexão ao recuperar contexto Fandi.", simulation, { etapa: "contexto", http_status: contextStatus, erro: error });
  }
  
  if (!contextData || !contextData.retorno) {
    events.failure("fandi", "partner_session", contextData?.message || "Falha na estrutura de contexto da Fandi.", { call: "context", http_status: contextStatus, response: contextData }, "partner_error");
    return buildErrorResponse(8, "Falha na estrutura de contexto da Fandi.", simulation, { etapa: "contexto", http_status: contextStatus, resposta: contextData });
  }

  const dr = contextData.retorno;
  const urlFandi = dr.urlFandi; 
  const tokenAcesso = dr.tokenAcesso; 
  events.success("fandi", "partner_session", { http_status: contextStatus });

  // ==========================================================================
  // ⚡ PASSO 4: SIMULAÇÃO (CÁLCULO REAL NO MOTOR FANDI)
  // Substitui estimativas do front-end por juros reais do banco.
  // ==========================================================================
  const bodySimulacao = {
    cliente: {
      nome: entity.name || "",
      celular: safePhone,   // Aplicação de variável sanitizada
      cpfCnpj: safeCpfCnpj, // Aplicação de variável sanitizada
      email: entity.email || "",
      sexo: entity.gender || "M",
      dataNascimento: entity.birth_date, 
      possuiCnh: true,
      usoComercial: false,
      pcd: false,
      usoTaxi: false
    },
    institucional: {
      empresaId: Number(dr.empresaId || 0),
      pontoVendaId: String(dr.pontoVendaId || ""),
      ...(dr.vendedorId && Number(dr.vendedorId) > 0 && { vendedorId: Number(dr.vendedorId) })
    },
    simulacao: { 
      valorEntrada: simulation.down_payment_amount, 
      quantidadeParcelas: simulation.installments 
    },
    veiculo: {
      anoFabricacao: offer.vehicle_details?.manufacture_year,
      anoModelo: offer.vehicle_details?.model_year,
      chassi: "", cor: "",
      modeloId: dr.veiculo?.modelo?.modeloId,
      placa: "", quilometragem: 0, renavam: "",      
      valor: simulation.requested_value,
      zeroKm: false,
      fipe: offer.vehicle_details?.fipe_code, 
      fabricante: dr.veiculo?.fabricante?.fabricanteId || 0,
      codigoParceiro: dr.veiculo?.codigoParceiro || ""
    }
  };

  let simResult;
  let simStatus: number | undefined;
  try {
      const simResponse = await fetch(`${urlFandi}/v2/checkout/simulacao`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'fandi-tipo-servico': 'checkout', 'ApiKey': guid },
          body: JSON.stringify(bodySimulacao)
      });
      simStatus = simResponse.status;
      simResult = await readFandiJson(simResponse);
  } catch (error: unknown) {
      events.failure("fandi", "simulation_result", error, { http_status: simStatus }, fandiReason(error));
      return buildErrorResponse(8, "Erro de rede na simulação", simulation, { etapa: "simulacao", http_status: simStatus, enviado: bodySimulacao, erro: error });
  }

  if (!simResult) {
    events.failure("fandi", "simulation_result", "Resposta da Fandi vazia.", { http_status: simStatus }, "partner_error");
    return buildErrorResponse(8, "Resposta da Fandi vazia.", simulation, { etapa: "simulacao", http_status: simStatus, enviado: bodySimulacao, resposta: simResult });
  }

  // 4.1 Máquina de Estados da Simulação
  const retSimulacao = simResult.retorno; 
  const hasRetorno = retSimulacao !== null && retSimulacao !== undefined;
  const isAprovada = retSimulacao?.preAprovado === true;
  const isNegadaNegocio = !hasRetorno && !!simResult.message;
  // A etapa deu certo se a Fandi respondeu, aprovando ou negando: negado é resposta normal, não é falha
  if (isAprovada || isNegadaNegocio) events.success("fandi", "simulation_result", { http_status: simStatus, response: simResult });
  else events.failure("fandi", "simulation_result", simResult.message || "Resposta da Fandi sem aprovação nem motivo.", { http_status: simStatus, response: simResult }, "partner_error");

  // 4.2 Banco: o código da Fandi é dela (não é COMPE). O de-para diz qual é o nosso banco; sem associação, a
  // simulação é gravada com o banco vazio. O código original segue para a inclusão (instituicaoFinanceiraId).
  const codigoBanco = retSimulacao?.institucional?.instituicaoFinanceiraId;
  const bancoFandi = codigoBanco != null && String(codigoBanco).trim() !== "" ? String(codigoBanco).trim() : null;
  const bancos = bancoFandi
    ? await resolveInstitutions(Number(payload.partner_id), [{ description: bancoFandi, partnerName: retSimulacao?.institucional?.nomeInstituicao }], { visitId: payload.visit_id })
    : null;

  // 4.3 Consolidação de Dados
  const dadosSimulacao = {
    status_id: (isAprovada ? STATUS.PRE_APROVADO : (isNegadaNegocio ? STATUS.NEGADO : STATUS.FALHA)) as number,
    pre_aprovado: isAprovada,
    mensagem: simResult.message || (isAprovada ? "Aprovada" : "Negada"),
    financial_institution_id: bancos?.get(normalizeInstitution(bancoFandi))?.id ?? null,
    financial_institution_partner_code: bancoFandi,
    financial_institution_name: retSimulacao?.institucional?.nomeInstituicao ?? null,
    requested_value: simulation.requested_value || null,
    down_payment_amount: retSimulacao?.valorEntrada ?? simulation.down_payment_amount,
    financed_amount: retSimulacao?.valorFinanciado ?? ((simulation.requested_value ?? 0) - (simulation.down_payment_amount ?? 0)),
    installments: retSimulacao?.quantidadeParcelas ?? simulation.installments,
    cet_rate: retSimulacao?.simulacao?.taxa?.taxaCetMes ?? null,
    installment_value: retSimulacao?.valorParcela ?? null,
    veiculo_modelo: retSimulacao?.veiculo?.modelo ?? null,
    veiculo_fabricante: retSimulacao?.veiculo?.fabricante ?? null,
    veiculo_familia: retSimulacao?.veiculo?.familia ?? null,
    estado_licenciamento: retSimulacao?.estadoLicenciamento ?? null
  };

  // 🛡️ GUARD CLAUSE: Interrompe fluxo se o banco negou a simulação ou ocorreu falha grave.
  if (dadosSimulacao.status_id !== STATUS.PRE_APROVADO) {
    const consultaNegadaOuFalha: Consultation = {
      status_id: dadosSimulacao.status_id,
      is_selected: true,
      external_operation_id: null,
      message: dadosSimulacao.mensagem,
      financial_institution_id: dadosSimulacao.financial_institution_id,
      financial_institution_name: dadosSimulacao.financial_institution_name,
      financial_institution_partner_code: dadosSimulacao.financial_institution_partner_code,
      requested_value: dadosSimulacao.requested_value,
      down_payment_amount: dadosSimulacao.down_payment_amount,
      down_payment_percentage: ((Number(dadosSimulacao.down_payment_amount) || 0) / (dadosSimulacao.requested_value || 1)) * 100,
      financed_amount: dadosSimulacao.financed_amount,
      installments: dadosSimulacao.installments,
      cet_rate: dadosSimulacao.cet_rate,
      installment_value: dadosSimulacao.installment_value,
    };

      return { 
          success: dadosSimulacao.status_id === STATUS.NEGADO, 
          message: dadosSimulacao.mensagem,
          consults: [consultaNegadaOuFalha],
          raw: { simulacao: simResult }
      } as SimulationResponse;
  }


  // ==========================================================================
  // 💾 PASSO 5: INCLUSÃO (CONFIRMAÇÃO NO CRM DA FANDI)
  // Só alcança esta etapa se a pré-análise foi aprovada (Pré-análise · Pré-aprovado).
  // ==========================================================================
  let externalOperationId = null;
  let incResult = null;

  try {
      const bodyInclusao = {
          guid: guid,
          clienteId: retSimulacao?.clienteId,
          urlCallback: WEBHOOK_URL,
          veiculo: {
              modeloId: dr.veiculo?.modelo?.modeloId || null,
              estadoLicenciamento: retSimulacao?.estadoLicenciamento,
              valor: simulation.requested_value,
              zeroKm: false,
              anoFabricacao: offer.vehicle_details?.manufacture_year,
              anoModelo: offer.vehicle_details?.model_year,
              quilometragem: 0,
              cor: null, chassi: null, renavam: null, placa: null, molicar: null,
              fabricante: retSimulacao?.veiculo?.fabricante || "",
              familia: retSimulacao?.veiculo?.familia || "",
              modelo: retSimulacao?.veiculo?.modelo || ""
          },
          simulacao: {
              valorEntrada: retSimulacao?.valorEntrada,
              quantidadeParcelas: retSimulacao?.quantidadeParcelas,
              retornoId: retSimulacao?.simulacao?.retornoId,
              possuiIntegracao: false,
              sistemaIntegrado: 0,
              sistemaEhPrecificacao: false,
              taxa: retSimulacao?.simulacao?.taxa,
              menuSelling: retSimulacao?.simulacao?.menuSelling
          },
          institucional: {
              empresaId: Number(dr.empresaId || 0),
              pontoVendaId: String(dr.pontoVendaId || ""),
              instituicaoFinanceiraId: retSimulacao?.institucional?.instituicaoFinanceiraId,
              ...(retSimulacao?.institucional?.vendedorId ? { vendedorId: Number(retSimulacao.institucional.vendedorId) } : {})
          }
      };

      const incResponse = await fetch(`${urlFandi}/v2/checkout/inclusao`, {
          method: 'POST',
          headers: {
              'Content-Type': 'application/json',
              'fandi-tipo-servico': 'checkout',
              'ApiKey': guid,
              'Authorization': `Bearer ${tokenAcesso}`
          },
          body: JSON.stringify(bodyInclusao)
      });

      incResult = await readFandiJson(incResponse);

      if (incResponse.ok) {
          externalOperationId = incResult.retorno;
          events.success("fandi", "proposal_sent", { http_status: incResponse.status, response: incResult });
      } else {
          events.failure("fandi", "proposal_sent", incResult?.message || `Fandi respondeu HTTP ${incResponse.status}.`, { http_status: incResponse.status, response: incResult }, "partner_error");
          // Fallback Técnico: Se Inclusão falhou, a simulação não é considerada concretizada.
          if (dadosSimulacao.status_id === STATUS.PRE_APROVADO) {
              dadosSimulacao.status_id = STATUS.FALHA;
              dadosSimulacao.mensagem = incResult?.message || "Erro no registro da proposta (Inclusão).";
          }
      }
  } catch (error: unknown) {
      events.failure("fandi", "proposal_sent", error, undefined, fandiReason(error));
      if (dadosSimulacao.status_id === STATUS.PRE_APROVADO) {
          dadosSimulacao.status_id = STATUS.FALHA;
          dadosSimulacao.mensagem = "Falha na inclusão na Fandi.";
      }
  }

  // ==========================================================================
  // 🏁 ENVELOPAMENTO FINAL DA RESPOSTA (SUCCESS STATE)
  // ==========================================================================
  const consultaIndividual: Consultation = {
    status_id: dadosSimulacao.status_id,
    is_selected: true,
    external_operation_id: externalOperationId,
    message: dadosSimulacao.mensagem,
    financial_institution_id: dadosSimulacao.financial_institution_id,
    financial_institution_name: dadosSimulacao.financial_institution_name,
    financial_institution_partner_code: dadosSimulacao.financial_institution_partner_code,
    requested_value: dadosSimulacao.requested_value,
    down_payment_amount: dadosSimulacao.down_payment_amount,
    down_payment_percentage: ((Number(dadosSimulacao.down_payment_amount) || 0) / (dadosSimulacao.requested_value || 1)) * 100,
    financed_amount: dadosSimulacao.financed_amount,
    installments: dadosSimulacao.installments,
    cet_rate: dadosSimulacao.cet_rate,
    installment_value: dadosSimulacao.installment_value,
  };

  // Preparação de Notificações (Só notifica se a inclusão também passou limpa)
  const notificationsConfig = [];
  if (dadosSimulacao.status_id === STATUS.PRE_APROVADO) {
    const emailTemplateData = generateUserEmailNotificationHtml([consultaIndividual], payload);
    notificationsConfig.push({
      channel: 'email',
      template_slug: 'fandi-simulation-result',
      recipient_type: "ENTITY",
      recipient: payload.entity?.email,
      subject: "Sua simulação de financiamento na Superbid 🚗",
      email_body: emailTemplateData.html,
      attachments: emailTemplateData.attachments 
    });
  }

  return {
    success: dadosSimulacao.status_id === STATUS.PRE_APROVADO || dadosSimulacao.status_id === STATUS.NEGADO,
    message: dadosSimulacao.mensagem,
    consults: [consultaIndividual],
    raw: {
      simulacao: simResult,
      inclusao: incResult,
      notifications: notificationsConfig
    }
  } as SimulationResponse;
}

/**
 * ============================================================================
 * ♻️ HELPERS DE ARQUITETURA
 * ============================================================================
 */

/**
 * [DRY PATTERN]: Construtor padronizado de respostas de erro da Fandi.
 * `rawData` = { etapa, enviado?, resposta?, erro? }: o pedido enviado e a resposta da Fandi, para
 * investigar o erro. Vai para simulations.raw_payload (gateway_response) SEMPRE por stripSecrets
 * (persist-data.ts), que oculta chaveAcesso, urlCallback e tokens; o resto fica.
 * Centraliza o envelopamento de falhas de rede, parse JSON ou recusas não mapeadas,
 * garantindo compatibilidade estrita com a interface `SimulationResponse`.
 */
function buildErrorResponse(statusId: number, message: string, simulation: SimulationFinancials, rawData: unknown): SimulationResponse {
  return { 
    success: false, 
    message: message,
    consults: [{
      status_id: statusId,
      is_selected: true,
      external_operation_id: null,
      message: message,
      financial_institution_id: null,
      financial_institution_name: null,
      requested_value: simulation.requested_value || null,
      down_payment_amount: simulation.down_payment_amount || null,
      down_payment_percentage: simulation.down_payment_amount && simulation.requested_value ? (simulation.down_payment_amount / simulation.requested_value) * 100 : null,
      financed_amount: simulation.requested_value ? (simulation.requested_value - (simulation.down_payment_amount ?? 0)) : null,
      installments: simulation.installments || null,
      cet_rate: null,
      installment_value: null
    }],
    raw: rawData
  } as SimulationResponse;
}