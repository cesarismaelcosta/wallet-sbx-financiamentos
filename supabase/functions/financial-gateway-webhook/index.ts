/**
 * @fileoverview financial-gateway-webhook — entrada dos avisos dos parceiros (Fandi e FlowCredi)
 * @path supabase/functions/financial-gateway-webhook/index.ts
 * @description Roteador central. Usa o withSecurity para infraestrutura e delega o negócio.
 *
 * O parceiro vem no endereço: `/fandi/<simulação>/<registro>/<horário>/<assinatura>` ou `/flowcredi`. Outro nome: 404.
 * Não usa login: quem confere que o aviso é do parceiro é a assinatura, dentro de cada serviço (fandi-service.ts e
 * flowcredi-service.ts).
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: lint sem erro: chaves no `case` da Fandi (v124). Nada muda no funcionamento.
 * - 25/12/2026: nome, caminho e explicação do endereço no cabeçalho (v114). Nada muda no funcionamento.
 */

import { serve } from "../_shared/deps/http.ts";
import { withSecurity } from "../_shared/server.ts";
import { tratarWebhookFandi } from './fandi-service.ts';
import { tratarWebhookFlowcredi } from './flowcredi-service.ts';

/**
 * FUNÇÃO DE LOG PADRONIZADA
 * Centraliza o rastreio do pipeline respeitando a flag DEBUG_MODE.
 */
import { debugLog } from "../_shared/logger.ts";

// O withSecurity envolve toda a execução, garantindo CORS e tratamento global de erros
serve(withSecurity('financial-gateway-webhook', async (req: Request) => {
  const url = new URL(req.url);
  const pathParts = url.pathname.toLowerCase().split("/").filter(Boolean);

  // Roteamento puro
  const partner = pathParts[1]; 
  const params = pathParts.slice(2); // Ex Fandi: [simId, updateId, timestamp, signature]

  // Rota recebida
  debugLog("ROTEADOR_WEBHOOK_CARREGADO=> partner: ", partner);
  debugLog("ROTEADOR_WEBHOOK_CARREGADO=> restante: ", params);

  switch (partner) {
    case "fandi": {
      // A função especializada fará o trabalho pesado de HMAC e banco de dados
      const result = await tratarWebhookFandi(req, params);
      return new Response(JSON.stringify(result), { status: 200 });
    }

    case "flowcredi":
      // Aviso de mudança de status nos bancos; o status vem da Process Bank API (ver o serviço)
      return await tratarWebhookFlowcredi(req);

    default:
      console.warn(`[GATEWAY] Tentativa de acesso em rota não mapeada: ${partner}`);
      return new Response(JSON.stringify({ error: "Parceiro não mapeado" }), { status: 404 });
  }
}));