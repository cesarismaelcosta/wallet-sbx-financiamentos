/**
 * @fileoverview NOTIFICATION GATEWAY (WORKER)
 * @path supabase/functions/notification-gateway/index.ts
 * @description Envia por SMTP uma notificação da fila quente (notification_outbox), incluindo
 * anexos inline/CID. Chamada só pela `notification-dispatcher`, uma vez por notificação.
 * - Quem chama [2026-12-17]: só a `notification-dispatcher`, com a assinatura `notify:` do
 *   SIGNING_SECRET (hora + corpo, 60 s; `_shared/internal-signature.ts`). O corpo leva só o `id`
 *   da notificação; destinatário, assunto e conteúdo são lidos do banco, nunca da chamada.
 * - Trava de envio [2026-12-17]: antes de enviar, passa o status de 'processing' para 'sending'
 *   numa única operação no banco. Uma chamada repetida (mesmo capturada e reenviada dentro dos
 *   60 s) não consegue travar de novo e desiste sem enviar (409). Fluxo do status na fila:
 *   'pending' -> 'processing' (dispatcher) -> 'sending' (gateway) -> sai da fila (enviada) ou
 *   volta a 'pending'/'dead_letter' (erro antes do envio terminar).
 * - Depois do envio: Arquivamento (Histórico) e Faxina; falhas excessivas vão para a Dead
 *   Letter Queue (DLQ) com alerta.
 *
 * Histórico:
 * - 25/12/2026: descrição e caminho do arquivo no cabeçalho (v112). Nada muda no funcionamento.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2'
import nodemailer from "npm:nodemailer@10.6.7";
import { encodeBase64 } from "jsr:@std/encoding/base64";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withSecurity } from "../_shared/server.ts";
import { verifyInternalCall } from "../_shared/internal-signature.ts";

/**
 * FUNÇÃO DE LOG PADRONIZADA
 * logError: erro com contexto, código e mensagem curta (sem payload).
 */
import { logError } from "../_shared/logger.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

/**
 * Anexo só do bucket `logos`, com nome simples (letras, números, ponto, hífen, sublinhado).
 * A função baixa com service role: sem essa trava, um caminho na fila poderia apontar para
 * qualquer arquivo do storage e mandá-lo por e-mail. Hoje todos os anexos são logos/<arquivo>.png.
 */
const SAFE_ATTACHMENT_PATH = /^logos\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const isSafeAttachmentPath = (path: unknown): path is string =>
  typeof path === "string" && SAFE_ATTACHMENT_PATH.test(path) && !path.includes("..");

serve(withSecurity('notification-gateway', async (req: Request) => {
  // 1. AUTENTICAÇÃO E SEGURANÇA
  // [2026-12-17]: só aceita a chamada assinada pela `notification-dispatcher` com o
  // SIGNING_SECRET e o prefixo `notify:` (`_shared/internal-signature.ts`: hora + corpo,
  // validade de 60 s). A checagem fica aqui (registry: enforcement 'manual') porque precisa do
  // corpo cru; o corpo é lido uma vez só, como texto, e depois convertido.
  const rawBody = await req.text();
  if (!(await verifyInternalCall(req, "notify", rawBody))) {
    return new Response(JSON.stringify({ error: "Unauthorized: Acesso negado." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  // 2. INICIALIZAÇÃO DO SUPABASE
  // Usa a chave secreta (_shared/supabase-keys.ts) para ignorar RLS durante as operações de sistema (Outbox/Histórico)
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    getSupabaseSecretKey()
  );

  // Variável extraída para o escopo superior para garantir rastreabilidade no bloco catch
  let targetId: string | null = null;

  try {
    // 3. CAPTURA E TRAVA DA NOTIFICAÇÃO
    // O corpo traz só o `id`; o resto vem do banco. A trava [2026-12-17] passa de 'processing'
    // para 'sending' numa única operação: só a primeira chamada consegue. Repetida, ou de uma
    // notificação que não está mais 'processing' (já enviada e apagada, de volta a 'pending'),
    // responde 409 sem enviar e sem mexer na fila (não passa pelo catch, que reagendaria).
    const body = JSON.parse(rawBody);
    targetId = typeof body?.id === 'string' ? body.id : null;

    if (!targetId) throw new Error("ID da notificação não fornecido no payload.");

    const { data: notif, error: claimError } = await supabase
      .from('notification_outbox')
      .update({ status: 'sending', updated_at: new Date().toISOString() })
      .eq('id', targetId)
      .eq('status', 'processing')
      .select('*')
      .maybeSingle();

    if (claimError) throw new Error(`Falha ao travar a notificação: ${claimError.message}`);
    if (!notif) {
      return { status: 409, data: { status: "not_claimable", id: targetId } };
    }

    // 4. CONFIGURAÇÃO DO TRANSPORTER (SMTP)
    const senderEmail = Deno.env.get('GOOGLE_WORKSPACE_SMTP_USER');
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: senderEmail,
        pass: Deno.env.get('GOOGLE_WORKSPACE_APP_PASSWORD')
      }
    });

    // 5. MAPEAMENTO DE ANEXOS E INJEÇÃO CID
    // Gateway busca o binário no bucket e converte para base64 em tempo real.
    let mailAttachments = [];
    if (notif.attachments && Array.isArray(notif.attachments)) {
      const safeAttachments = notif.attachments.filter((att: { content_id: string; storage_path: string }) => {
        if (isSafeAttachmentPath(att?.storage_path)) return true;
        logError("notification-gateway: anexo recusado (fora do bucket logos)", { message: "storage_path inválido" }, { notification_id: notif.id });
        return false;
      });
      mailAttachments = await Promise.all(safeAttachments.map(async (att: { content_id: string; storage_path: string }) => {
        // Divide a string storage_path na primeira barra
        const [bucket, ...pathParts] = att.storage_path.split('/');
        const path = pathParts.join('/'); // Reconstrói o caminho caso tenha subpastas

        // Usa o bucket dinâmico e o path
        const { data, error } = await supabase.storage.from(bucket).download(path);

        if (error) throw error;

        // Converte para buffer e depois usamos o utilitário nativo encodeBase64
        const arrayBuffer = await data.arrayBuffer();
        const base64 = encodeBase64(new Uint8Array(arrayBuffer));

        return {
          filename: att.storage_path.split('/').pop(), // Extrai o nome do arquivo do path
          content: base64,
          encoding: 'base64',
          cid: att.content_id
        };
      }));
    }

    // 6. DISPARO DA NOTIFICAÇÃO
    await transporter.sendMail({
      from: { name: "Wallet SBX Serviços Financeiros", address: senderEmail },
      to: notif.recipient,
      subject: notif.subject || "Notificação Superbid",
      html: notif.channel === 'email' ? notif.rendered_content : undefined,
      text: notif.channel !== 'email' ? notif.rendered_content : undefined,
      attachments: mailAttachments
    });

    // 7. MIGRAÇÃO PARA O HISTÓRICO (Auditoria)
    // Garante um snapshot exato de tudo que foi disparado, preservando os metadados.
    // Depois do envio nada pode lançar erro: o catch voltaria a notificação para 'pending'
    // e o cliente receberia o e-mail de novo. Falha aqui só é registrada.
    const { error: archiveError } = await supabase
      .from('notifications')
      .insert({ 
        id: notif.id,
        context_type: notif.context_type,
        visit_id: notif.visit_id,
        visit_update_id: notif.visit_update_id,
        simulation_id: notif.simulation_id,
        simulation_update_id: notif.simulation_update_id,
        channel: notif.channel,
        template_slug: notif.template_slug,
        recipient_type: notif.recipient_type,
        recipient: notif.recipient,
        subject: notif.subject,
        rendered_content: notif.rendered_content,
        attachments: notif.attachments, 
        raw_payload: notif.raw_payload,
        status: 'sent',
        created_at: notif.created_at
      });

    if (archiveError) {
      // Não apaga da Outbox: o registro fica como prova do envio (status 'sending': o
      // dispatcher só pega 'pending' e o gateway só trava 'processing', então ninguém reenvia)
      // com o motivo em error_message.
      logError("notification-gateway: enviada, mas falhou ao arquivar no histórico", archiveError, { notification_id: targetId });
      await supabase
        .from('notification_outbox')
        .update({ error_message: `Enviada; falha ao arquivar: ${archiveError.message}`, updated_at: new Date().toISOString() })
        .eq('id', targetId);
      return { status: 200, data: { status: "sent_not_archived", id: targetId } };
    }

    // 8. FAXINA DA FILA QUENTE
    // Remove o registro processado da Outbox para manter a fila enxuta.
    const { error: cleanupError } = await supabase
      .from('notification_outbox')
      .delete()
      .eq('id', targetId);
    if (cleanupError) {
      logError("notification-gateway: enviada e arquivada, mas falhou ao remover da Outbox", cleanupError, { notification_id: targetId });
    }

    console.log(`SUCESSO: Notificação ${targetId} enviada e arquivada.`);
    return { status: 200, data: { status: "success", id: targetId } };

  } catch (caught: unknown) {
    const err = caught as Error;
    logError("notification-gateway", err, { notification_id: targetId });
    
    // 9. CONTROLE DE RETRY E DEAD LETTER QUEUE (DLQ)
    // Erro antes do envio terminar (ex.: anexo, SMTP): solta a trava ('sending' -> 'pending') para
    // o dispatcher tentar de novo, ou 'dead_letter' quando acabam as tentativas.
    if (targetId) {
      const { data: current } = await supabase
        .from('notification_outbox')
        .select('retry_count, max_retries, recipient, template_slug, visit_id, visit_update_id, simulation_id, simulation_update_id')
        .eq('id', targetId)
        .single();
      
      if (current) {
        const nextRetry = (current.retry_count || 0) + 1;
        const isDead = nextRetry >= (current.max_retries || 3);

        await supabase
          .from('notification_outbox')
          .update({ 
            status: isDead ? 'dead_letter' : 'pending',
            retry_count: nextRetry,
            error_message: err.message,
            updated_at: new Date().toISOString()
          })
          .eq('id', targetId);

        // 10. ALERTA DE FALHA DEFINITIVA (DLQ)
        // Sem isso, uma notificação que esgota as tentativas fica muda na
        // Outbox até alguém notar olhando o banco manualmente (foi o que
        // aconteceu hoje). Avisa o backoffice por e-mail assim que a
        // notificação vira dead_letter de verdade (não a cada retry).
        if (isDead) {
          await sendSystemAlert(supabase, {
            alert: "email_dead_letter",
            context: "notification-gateway (Dead Letter Queue)",
            subject: `⚠️ Notificação ${targetId} caiu em Dead Letter após ${nextRetry} tentativas`,
            message: `A notificação ${targetId} (destinatário: ${current.recipient ?? "desconhecido"}, template: ${current.template_slug ?? "desconhecido"}) esgotou o limite de tentativas (${current.max_retries || 3}) e não será mais reprocessada automaticamente. Erro final: ${err.message}`,
            visitId: current.visit_id ?? null,
            visitUpdateId: current.visit_update_id ?? null,
            simulationId: current.simulation_id ?? null,
            simulationUpdateId: current.simulation_update_id ?? null,
            rawPayload: { targetId, retry_count: nextRetry, error: err.message },
          });
        }
      }
    }
    
    return { status: 400, data: { error: err.message } };
  }
}));