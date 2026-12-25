/**
 * @fileoverview Serviço: Notification System
 * @path src/services/systemNotification.ts
 * 
 * =========================================================================
 * [ARQUITETURA HÍBRIDA & LOGGING ASSÍNCRONO]
 * =========================================================================
 * Centraliza o envio de logs de erro técnicos para a Edge Function.
 * Padrão contratual único: raw_payload.
 *
 * Chama a Edge Function notification-system-message, que exige usuário logado e envia o alerta por e-mail.
 * Usado por: src/routes/produtos.ofertas.lazy.tsx, quando a busca de ofertas falha.
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo corrigido e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { fetchOptions, authHeaders } from './session.ts';
import { SUPABASE_PUBLIC_KEY, publicKeyHeaders } from "@/lib/supabase-public-key";

export interface SystemErrorPayload {
  context: string;
  subject?: string;
  message?: unknown;
  raw_payload?: unknown;
  visit_id?: string | null;
  visit_update_id?: string | null;
  simulation_id?: string | null;
  simulation_update_id?: string | null;
}

/**
 * Envia um payload de erro para o serviço de notificação de forma assíncrona.
 * 
 * @param {string | SystemErrorPayload} errorOrStatus - Status da sessão/usuário ou o objeto completo de erro.
 * @param {SystemErrorPayload} [payloadDetails] - Objeto detalhado do erro (caso o primeiro argumento seja uma string).
 */
export const logSystemError = async (
  errorOrStatus: string | SystemErrorPayload,
  payloadDetails?: SystemErrorPayload
): Promise<void> => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabasePublicKey = SUPABASE_PUBLIC_KEY;

  if (!supabaseUrl || !supabasePublicKey) return;

  let errorData: SystemErrorPayload;

  if (typeof errorOrStatus === 'string') {
    errorData = {
      context: payloadDetails?.context || 'UNKNOWN_CONTEXT',
      subject: payloadDetails?.subject || 'Alerta de Erro no Sistema',
      message: payloadDetails?.message || 'Falha não especificada.',
      ...(payloadDetails || {}),
      raw_payload: {
        auth_status_or_user: errorOrStatus,
        ...(payloadDetails?.raw_payload || {})
      }
    };
  } else {
    errorData = errorOrStatus;
  }

  if (!errorData.context) errorData.context = 'UNKNOWN_CONTEXT';
  if (!errorData.message) errorData.message = 'Falha não especificada na requisição.';

  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/notification-system-message`, {
      method: "POST",
      headers: {
        ...publicKeyHeaders(),
        "Content-Type": "application/json",
        ...authHeaders()
      },
      ...fetchOptions,
      body: JSON.stringify(errorData),
    });

    if (!response.ok) {
      console.warn("⚠️ [NotificationService] Servidor retornou erro ao registrar log:", response.status);
    }
  } catch (err) {
    console.error("🚨 [NotificationService] Falha de rede ao despachar log de erro:", err);
  }
};