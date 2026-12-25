/**
 * @fileoverview E-mails da simulação por parceiro comercial (cliente e mesa de crédito) — hoje sem uso
 * @path supabase/functions/financial-gateway/partner-notifications.ts
 *
 * Dois e-mails: um para o cliente, com a condição simulada, e outro para a mesa de crédito do parceiro, com os dados do
 * cliente para contato. Monta só o HTML e a lista de imagens; não envia.
 * Só partner-service.ts usa este arquivo, e ele ainda não é chamado por nenhum parceiro em simulation-handler.ts.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

import { 
  Consultation,  
  SimulationPayload,
  EmailTemplateResult 
} from "../_shared/types.ts";

/**
 * FUNÇÃO DE LOG PADRONIZADA
 * Centraliza o rastreio do pipeline respeitando a flag DEBUG_MODE.
 */
import { debugLog } from "../_shared/logger.ts";
import { escapeHtml } from "../_shared/html-escape.ts";
import { OFFER_BUTTON_CSS, renderOfferButton, renderOfferButtonCell } from "./email-offer-button.ts";

/**
 * Gera o HTML completo de notificação de e-mail para o CLIENTE, no fluxo de
 * simulação via Parceiro Comercial (mesa de crédito).
 *
 * [NOTA]: função criada a partir do padrão já validado em
 * `fandi-notifications.ts` (mesma estrutura de card de financiamento, botão
 * de WhatsApp condicional e largura fluid-hybrid) — este arquivo já exportava
 * `generatePartnerEmailNotificationHtml` (e-mail interno pro parceiro), mas
 * não tinha `generateUserEmailNotificationHtml` (e-mail pro cliente), que
 * `partner-service.ts` já importava. Como esse arquivo/fluxo ainda não está
 * conectado a nenhuma rota deployada, essa lacuna não estava causando erro em
 * produção — mas quebraria assim que `processSimulationPartner` fosse ligado
 * ao `simulation-handler.ts`.
 *
 * @param consults - Lista de opções de parcelamento simuladas.
 * @param payload - Objeto contendo os dados do evento, oferta, cliente e parceiro.
 * @returns Um objeto EmailTemplateResult contendo o HTML processado e anexos.
 */
export function generateUserEmailNotificationHtml(
  consults: Consultation[],
  payload: SimulationPayload
): EmailTemplateResult {

  // 1. Configurações de Ambiente e Tokens de Design
  const logoSrc = "cid:logo-wallet";
  // Textos de fora (cliente e Superbid) com escape: não viram HTML no e-mail
  const nomeCliente = escapeHtml(payload.entity?.name?.trim() || "Cliente");

  const formatCurrency = (value: number) =>
    value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const valorOferta = payload.offer?.offer_value || 0;
  const valorEntrada = payload.simulation_details?.down_payment_amount || 0;
  const valorFinanciado = consults[0]?.financed_amount || (valorOferta - valorEntrada);
  const valorSimulado = formatCurrency(payload.simulation_details?.requested_value || valorOferta);
  const partnerName = payload.page_configs?.partner?.name || "";

  const eventoTexto = escapeHtml(payload.event?.event_id
    ? `${payload.event.event_id} | ${payload.event.event_description || ""}`
    : (payload.event?.event_description || ""));

  const loteTexto = escapeHtml(payload.offer?.offer_id
    ? `${payload.offer.offer_id} | ${payload.offer.offer_description || ""}`
    : (payload.offer?.offer_description || "N/A"));

  // Tokens de cor baseados no Tailwind Neutral
  const fontStack = "'Inter', Arial, sans-serif";
  const ink = "#171717";       // neutral-900
  const slate = "#525252";     // neutral-600
  const muted = "#737373";     // neutral-500
  const line = "#e5e5e5";      // neutral-200
  const borderCard = "#d4d4d4";// neutral-300
  const surface = "#f5f5f5";   // neutral-100
  const surfaceAlt = "#fafafa";// neutral-50
  const disclaimerText = "#a3a3a3"; // neutral-400

  // 2. Motor de renderização dinâmica do Footer
  const renderFooter = (): string => {
    const config = payload.page_configs?.footer;
    if (!config?.template_text) return "";

    const links = config.links || [];
    const parts = config.template_text.split(/\{([^}]+)\}/g);

    return parts.map((part: string) => {
      const linkMatch = links.find((l: { text: string; url: string }) => l.text === part);
      return linkMatch
        ? `<a href="${linkMatch.url}" style="text-decoration: underline; color: ${muted}; font-weight: 500;">${part}</a>`
        : part;
    }).join('');
  };

  // 3. Montagem do Bloco de Financiamento
  const mainConsult = consults && consults.length > 0 ? consults[0] : null;
  let htmlFinanciamento = "";

  if (mainConsult) {
    const parcelas = mainConsult.installments;
    const valorParcela = formatCurrency(mainConsult.installment_value || 0);
    const cetRate = Number(mainConsult.cet_rate || 0).toFixed(2);

    htmlFinanciamento = `
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top: 12px;">
        <tr>
          <td align="center">
            <div style="background: #ffffff; border: 1px solid ${borderCard}; border-radius: 0; padding: 24px; max-width: 400px; margin: 0 auto; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">

              <div style="font-size: 11px; color: ${muted}; font-weight: 600; text-transform: uppercase; margin-bottom: 8px; letter-spacing: 0.5px;">
                Condição Simulada
              </div>

              <div style="margin-bottom: 20px; white-space: nowrap;">
                <span style="color: ${muted}; font-size: 15px; font-weight: 500; margin-right: 4px;">${parcelas}x</span>
                <span style="color: ${ink}; font-size: 26px; font-weight: 700; letter-spacing: -0.5px;">${valorParcela}</span>
                <span style="font-size: 13px; color: ${muted}; font-weight: 500; margin-left: 4px;">/mês*</span>
              </div>

              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-top: 1px solid ${line}; padding-top: 16px;">
                <tr>
                  <td align="center" width="50%" style="border-right: 1px solid ${line};">
                    <div style="color: ${muted}; font-size: 11px; margin-bottom: 4px; font-weight: 500;">Valor Financiado</div>
                    <div style="font-weight: 600; font-size: 13px; color: ${ink};">${formatCurrency(valorFinanciado)}</div>
                  </td>
                  <td align="center" width="50%">
                    <div style="color: ${muted}; font-size: 11px; margin-bottom: 4px; font-weight: 500;">Taxa de Juros</div>
                    <div style="font-weight: 600; font-size: 13px; color: ${ink};">${cetRate}% a.m.</div>
                  </td>
                </tr>
              </table>
            </div>
          </td>
        </tr>
      </table>
    `;
  }

  // 4. Lógica do Botão WhatsApp (condicional)
  const integrationConfig = payload.page_configs?.integration_details || payload.integration_details || {};
  const contact = integrationConfig?.urlWhatsApp || integrationConfig?.whatsapp_number;
  let htmlWhatsApp = "";

  if (contact) {
    const docInfo = payload.entity?.name ? ` (${payload.entity.name} | ${payload.entity.document || ""})` : "";
    const entradaStr = valorEntrada > 0 ? `com entrada de ${formatCurrency(valorEntrada)}` : "sem entrada";

    const msg = `Olá! Fiz uma simulação de financiamento ${entradaStr} e valor financiado de ${formatCurrency(valorFinanciado)} do lote "${payload.offer?.offer_description || ""}" (Lote ${payload.offer?.offer_id || ""} / Valor Atual ${formatCurrency(valorOferta)}) do evento "${payload.event?.event_description || ""}". Gostaria de seguir com minha aprovação. Pode me ajudar?${docInfo}`;

    const numericContact = String(contact).replace(/[^0-9]/g, "");
    const whatsappUrl = String(contact).startsWith("http")
      ? `${contact}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/${numericContact}?text=${encodeURIComponent(msg)}`;

    // "Consultar oferta" + WhatsApp lado a lado (no celular, um embaixo do outro)
    const offerCell = renderOfferButtonCell(payload.offer, fontStack);
    htmlWhatsApp = `
      <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top: 24px;">
        <tr>
          <td align="center">
            <table border="0" cellspacing="0" cellpadding="0">
              <tr>
                ${offerCell ? `${offerCell.replace('<td align="center" class="sbx-offer-btn"', '<td align="center" class="sbx-offer-btn btn-col"')}<td class="btn-gap" width="12" style="font-size:0; line-height:0;">&nbsp;</td>` : ""}
                <td align="center" class="btn-col" style="background-color: ${ink}; border-radius: 0;">
                  <a href="${whatsappUrl}" target="_blank" style="font-size: 13px; font-family: ${fontStack}; font-weight: 600; color: #ffffff; text-decoration: none; padding: 12px 24px; display: inline-block; border-radius: 0;">
                    💬 Continuar pelo WhatsApp
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `;
  }

  // Sem WhatsApp configurado: só o "Consultar oferta"
  if (!htmlWhatsApp) htmlWhatsApp = renderOfferButton(payload.offer, 24, fontStack);

  // 5. Montagem Final do Documento HTML
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
      ${OFFER_BUTTON_CSS}
      @media only screen and (max-width:480px) { td.btn-col { display:block !important; width:100% !important; } td.btn-gap { display:block !important; height:10px !important; } }
    </style>
    </head>
    <body style="margin: 0; padding: 0; background-color: ${surface}; font-family: ${fontStack};">
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: ${surface}; padding: 20px 10px;">
        <tr>
        <td align="center">
            <table width="100%" style="width: 100%; max-width: 640px; background-color: #ffffff; border: 1px solid ${line}; border-radius: 0; overflow: hidden; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);">

            <tr>
                <!-- Cabeçalho = uma imagem só (fundo branco + logo, PNG 960x114 ~2 KB, exibida em 640x76 com altura reservada).
                     Leitores de e-mail não alteram imagens, então o cabeçalho continua branco no modo escuro do Gmail.
                     O alt estilizado aparece no lugar do ícone enquanto a imagem carrega ou se for bloqueada. -->
                <td align="left" bgcolor="#ffffff" style="padding: 0; background-color: #ffffff; border-bottom: 1px solid ${line};">
                <img src="${logoSrc}" alt="Wallet SBX" width="640" height="76" style="display: block; border: 0; width: 100%; max-width: 640px; height: auto; font-family: Arial, Helvetica, sans-serif; font-size: 20px; font-weight: 700; line-height: 76px; color: #1d1d1b;" />
                </td>
            </tr>

            <tr>
                <td style="padding: 36px 32px;">
                    <h3 style="font-size: 16px; font-weight: 700; color: ${ink}; text-transform: uppercase; letter-spacing: -0.3px; margin: 0 0 8px 0;">
                      Simulação de financiamento
                    </h3>
                    <p style="font-size: 13px; line-height: 1.6; margin: 0 0 20px 0; color: ${slate};">
                        Olá <b style="color: ${ink}; font-weight: 600;">${nomeCliente}</b>,<br>
                        Sua simulação de financiamento${partnerName ? ` com ${partnerName}` : ""} foi registrada com sucesso. <br>
                        <span style="color: ${ink}; font-weight: 600;">Em breve entraremos em contato pra dar sequência.</span>
                    </p>

                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background: ${surfaceAlt}; border: 1px solid ${line}; margin-bottom: 24px; border-radius: 0;">
                    <tr>
                    <td style="padding: 16px 20px;">
                        <div style="font-size: 13px; color: ${slate}; margin-bottom: 4px;"><b style="color: ${ink}; font-weight: 600;">Evento:</b> ${eventoTexto}</div>
                        <div style="font-size: 13px; color: ${slate}; margin-bottom: 4px;"><b style="color: ${ink}; font-weight: 600;">Lote:</b> ${loteTexto}</div>
                        <div style="font-size: 13px; color: ${slate};"><b style="color: ${ink}; font-weight: 600;">Valor:</b> <span style="font-weight: 600; color: ${ink};">${valorSimulado}</span></div>
                    </td>
                    </tr>
                </table>

                ${htmlFinanciamento}
                ${htmlWhatsApp}

                <p style="margin-top: 24px; font-size: 11px; color: ${disclaimerText}; font-weight: 500; line-height: 1.5; text-align: center;">
                    *As condições apresentadas não são garantia de aprovação. Fale com nossos especialistas para seguirmos com a análise da sua linha de crédito.
                </p>
                </td>
            </tr>

            <tr>
                <td style="background-color: ${surfaceAlt}; padding: 20px 32px; border-top: 1px solid ${line}; text-align: center;">
                <p style="margin: 0; font-size: 11px; color: ${muted}; line-height: 1.6;">
                    ${renderFooter()}
                </p>
                </td>
            </tr>
            </table>
        </td>
        </tr>
    </table>
    </body>
    </html>
    `.trim();

  return {
    html,
    attachments: [{ content_id: "logo-wallet", storage_path: "logos/wallet-sbx-header-email.png" }]
  };
}

/**
 * Gera o HTML completo de notificação de e-mail para Parceiros (Mesa de Crédito).
 * VERSÃO: PARTNER (Parceiro Comercial)
 * 
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO: NEUTRAL PURITY & ZERO-RADIUS ALIGNMENT
 * =========================================================================
 * [ATUALIZAÇÃO VISUAL E DE GOVERNANÇA]:
 * - Supressão de Branding: A variável `brandColor` customizada foi removida. O 
 *   template agora obedece estritamente ao tema corporativo.
 * - Zero-Radius: Todas as bordas arredondadas (anteriormente 8px/12px) foram
 *   removidas (0px) para alinhar à identidade enterprise.
 * - Neutral Purity: Uso exclusivo dos tokens `surface`, `ink` e `slate` em toda
 *   a paleta de cores.
 * - Tipografia: Pesos ajustados (font-weight: 600/700 max) e blocos condensados.
 * 
 * @param consults - Lista de opções de parcelamento simuladas.
 * @param payload - Objeto contendo os dados do evento, oferta, cliente e vendedor.
 * @returns Um objeto EmailTemplateResult contendo o HTML processado e anexos.
 */
export function generatePartnerEmailNotificationHtml(
  consults: Consultation[],
  payload: SimulationPayload
): EmailTemplateResult {
  
  // 1. Configurações de Ambiente e Extração de Dados
  const logoSrc = "cid:logo-wallet";
  
  const formatCurrency = (value: number) => 
    value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  // Textos de fora (cliente e Superbid) com escape: não viram HTML no e-mail da equipe
  const clienteNome = escapeHtml(payload.entity?.name?.trim() || "Não informado");
  const clienteDoc = escapeHtml(payload.entity?.document || "Não informado");
  const clienteEmail = escapeHtml(payload.entity?.email || "Não informado");
  const clientePhone = escapeHtml(payload.entity?.phone || "Não informado");

  const sellerName = payload.seller?.trade_name || payload.seller?.legal_name || "Não informado";
  
  const eventoTexto = escapeHtml(payload.event?.event_id 
    ? `${payload.event.event_id} - ${payload.event.event_description || ""}` 
    : (payload.event?.event_description || "N/A"));
    
  const encerramentoData = payload.event?.event_end_date
    ? new Date(payload.event.event_end_date).toLocaleString("pt-BR", { 
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' 
      })
    : "Não informada";

  const loteTexto = escapeHtml(payload.offer?.offer_id 
    ? `${payload.offer.offer_id} - ${payload.offer.offer_description || ""}` 
    : (payload.offer?.offer_description || "N/A"));
    
  const valorOferta = payload.offer?.offer_value || 0;
  const valorEntrada = payload.simulation_details?.down_payment_amount || 0;
  
  const mainConsult = consults && consults.length > 0 ? consults[0] : null;
  const valorFinanciado = mainConsult?.financed_amount || (valorOferta - valorEntrada);

  // 2. Tokens de Design (Baseados no Tailwind Neutral)
  const fontStack = "'Inter', Arial, sans-serif";
  const ink = "#171717";          // neutral-900
  const slate = "#525252";        // neutral-600
  const muted = "#737373";        // neutral-500
  const line = "#e5e5e5";         // neutral-200
  const borderCard = "#d4d4d4";   // neutral-300
  const surface = "#f5f5f5";      // neutral-100
  const surfaceAlt = "#fafafa";   // neutral-50

  // 3. Definição de Estilos Compartilhados para a Tabela
  const headerStyle = `background: ${surfaceAlt}; padding: 12px 16px; font-size: 12px; font-weight: 700; color: ${ink}; text-transform: uppercase; border-bottom: 1px solid ${line}; letter-spacing: 0.5px;`;
  const cellStyle = `padding: 12px 16px; border-bottom: 1px solid ${line}; font-size: 13px; color: ${ink};`;
  const labelStyle = `font-weight: 600; color: ${slate}; width: 35%; background-color: ${surfaceAlt};`;

  // 4. Montagem da Tabela de Dados Principais (Zero-Radius)
  const htmlTabelaDados = `
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background: #ffffff; border: 1px solid ${borderCard}; border-radius: 0; overflow: hidden; margin-bottom: 24px;">
      
      <tr>
        <td colspan="2" style="${headerStyle}">▪ Dados do Proponente</td>
      </tr>
      <tr><td style="${cellStyle} ${labelStyle}">Nome/Razão Social</td><td style="${cellStyle}">${clienteNome}</td></tr>
      <tr><td style="${cellStyle} ${labelStyle}">CPF/CNPJ</td><td style="${cellStyle}">${clienteDoc}</td></tr>
      <tr><td style="${cellStyle} ${labelStyle}">E-mail</td><td style="${cellStyle}">${clienteEmail}</td></tr>
      <tr><td style="${cellStyle} ${labelStyle}">Telefone/WhatsApp</td><td style="${cellStyle}">${clientePhone}</td></tr>

      <tr>
        <td colspan="2" style="${headerStyle} border-top: 1px solid ${line};">▪ Dados do Evento</td>
      </tr>
      <tr><td style="${cellStyle} ${labelStyle}">Evento</td><td style="${cellStyle}">${eventoTexto}</td></tr>
      <tr><td style="${cellStyle} ${labelStyle}">Vendedor (Seller)</td><td style="${cellStyle}">${sellerName}</td></tr>
      <tr><td style="${cellStyle} ${labelStyle}">Encerramento</td><td style="${cellStyle}">${encerramentoData}</td></tr>

      <tr>
        <td colspan="2" style="${headerStyle} border-top: 1px solid ${line};">▪ Dados do Lote (Bem)</td>
      </tr>
      <tr><td style="${cellStyle} ${labelStyle}">Lote</td><td style="${cellStyle}">${loteTexto}</td></tr>
      <tr><td style="${cellStyle} ${labelStyle}">Valor do Bem (Base)</td><td style="${cellStyle} font-weight: 600;">${formatCurrency(valorOferta)}</td></tr>

      <tr>
        <td colspan="2" style="${headerStyle} border-top: 1px solid ${line};">▪ Condição Simulada</td>
      </tr>
      <tr><td style="${cellStyle} ${labelStyle}">Valor de Entrada</td><td style="${cellStyle}">${formatCurrency(valorEntrada)}</td></tr>
      <tr><td style="${cellStyle} ${labelStyle}">Valor a Financiar</td><td style="${cellStyle}">${formatCurrency(valorFinanciado)}</td></tr>
      
      ${mainConsult ? `
        <tr>
          <td style="${cellStyle} ${labelStyle}">Plano Simulado</td>
          <td style="${cellStyle} font-weight: 700; color: ${ink}; font-size: 14px;">
            ${mainConsult.installments}x de ${formatCurrency(mainConsult.installment_value || 0)}
          </td>
        </tr>
        <tr>
          <td style="${cellStyle} ${labelStyle}; border-bottom: none;">Taxa de Referência</td>
          <td style="${cellStyle}; border-bottom: none;">${Number(mainConsult.cet_rate || 0).toFixed(2)}% a.m.</td>
        </tr>
      ` : `
        <tr>
          <td colspan="2" style="${cellStyle}; border-bottom: none; color: ${muted}; font-style: italic;">
            Nenhuma condição de parcelamento registrada.
          </td>
        </tr>
      `}
    </table>
  `;

  // 5. Montagem Final do Documento HTML
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    </head>
    <body style="margin: 0; padding: 0; background-color: ${surface}; font-family: ${fontStack};">
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: ${surface}; padding: 20px 10px;">
        <tr>
        <td align="center">
            <table width="100%" style="max-width: 650px; background-color: #ffffff; border: 1px solid ${line}; border-radius: 0; overflow: hidden; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);">
            
            <tr>
                <!-- Cabeçalho = uma imagem só (fundo branco + logo, PNG 960x114 ~2 KB, exibida em 640x76 com altura reservada).
                     Leitores de e-mail não alteram imagens, então o cabeçalho continua branco no modo escuro do Gmail.
                     O alt estilizado aparece no lugar do ícone enquanto a imagem carrega ou se for bloqueada. -->
                <td align="left" bgcolor="#ffffff" style="padding: 0; background-color: #ffffff; border-bottom: 1px solid ${line};">
                  <img src="${logoSrc}" alt="Wallet SBX" width="640" height="76" style="display: block; border: 0; width: 100%; max-width: 640px; height: auto; font-family: Arial, Helvetica, sans-serif; font-size: 20px; font-weight: 700; line-height: 76px; color: #1d1d1b;" />
                </td>
            </tr>

            <tr>
                <td style="padding: 32px;">
                    <div style="font-size: 18px; font-weight: 700; color: ${ink}; margin-bottom: 8px; letter-spacing: -0.3px; text-transform: uppercase;">
                      Novo Lead de Financiamento
                    </div>
                    <p style="font-size: 13px; line-height: 1.6; margin: 0 0 24px 0; color: ${slate};">
                        Um cliente realizou uma simulação de crédito com base na tabela de fatores. Abaixo estão todos os detalhes da operação para acionamento comercial.
                    </p>

                    ${htmlTabelaDados}

                    <div style="background-color: ${surfaceAlt}; border: 1px solid ${borderCard}; border-left: 3px solid ${ink}; padding: 16px; border-radius: 0;">
                        <p style="font-size: 12px; color: ${slate}; line-height: 1.5; margin: 0;">
                            <strong style="color: ${ink};">Ação Comercial Requerida:</strong> Recomendamos o contato imediato com o proponente utilizando os dados acima para confirmar o interesse, coletar dados complementares e seguir com a formalização da análise de crédito.
                        </p>
                    </div>
                </td>
            </tr>

            <tr>
                <td style="background-color: ${surfaceAlt}; padding: 20px 32px; border-top: 1px solid ${line}; text-align: center;">
                <p style="margin: 0; font-size: 11px; color: ${muted}; line-height: 1.5;">
                    Este é um e-mail gerado automaticamente pelo Motor de Simulação.<br>
                    ID da Operação: ${mainConsult?.external_operation_id || "N/A"}
                </p>
                </td>
            </tr>
            </table>
        </td>
        </tr>
    </table>
    </body>
    </html>
    `.trim();

  return { 
    html, 
    attachments: [{ content_id: "logo-wallet", storage_path: "logos/wallet-sbx-header-email.png" }] 
  };
}