/**
 * @fileoverview Serviço: Notification System Message
 * @path supabase/functions/notification-system-message/index.ts
 * =========================================================================
 * [ARQUITETURA & CLEAN ARCHITECTURE]
 * =========================================================================
 * Porta HTTP de ingestão de alertas técnicos vindos do FRONT-END (ex:
 * `logSystemError` em `src/services/systemNotification.ts`). Exige sessão
 * de usuário válida — chamada sem sessão é rejeitada com 401.
 *
 * Toda a lógica de sanitização, resolução de destinatários, renderização
 * do e-mail e gravação na Outbox vive em `_shared/alert.ts`
 * (`dispatchSystemAlert`) — usada também, em processo (sem HTTP, sem
 * segredo), pelas engines internas do financial-gateway (`fandi-service.ts`).
 * Esta function hoje é só o adaptador HTTP dessa mesma lógica.
 *
 * Quem tentou vem da sessão conferida, nunca do que o navegador mandou; a visita só vale se for da mesma pessoa.
 *
 * Histórico:
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: o alerta da busca de ofertas diz quem tentou, a visita, a página, o código do erro e os filtros (v190).
 */

import { createClient } from '../_shared/deps/supabase.ts'
import { serve } from "../_shared/deps/http.ts";
import { withSecurity, type RequestContext } from "../_shared/server.ts";
import { dispatchSystemAlert } from "../_shared/alert.ts";
import { originFromRequest } from "../_shared/alert-details.ts";
import { verifySessionToken } from "../_shared/jwt.ts";
import { debugLog } from "../_shared/logger.ts";
import { getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
// Chave secreta nova (_shared/supabase-keys.ts); ausente vira null e a chamada responde 500.
const SUPABASE_KEY = (() => {
  try {
    return getSupabaseSecretKey();
  } catch {
    return null;
  }
})();

/** Texto curto de um campo que veio do navegador; o que não é texto nem número fica de fora. */
const shortText = (value: unknown): string | null =>
  typeof value === "string" || typeof value === "number" ? String(value).slice(0, 200) : null;

serve(withSecurity('notification-system-message', async (req: Request, ctx?: RequestContext) => {
  // -----------------------------------------------------------------------
  // [PERÍMETRO]: [v2.0.0 — MIGRADA, grupo 2] sessão agora validada
  // centralmente pelo wrapper (registry.ts: authMode.type === 'session',
  // enforcement: 'wrapper') via `_shared/session-guard.ts` — o handler nem
  // chega a rodar se a sessão for inválida. A checagem manual
  // (`validateRequest`) que existia aqui foi removida.
  //
  // [MUDANÇA DE COMPORTAMENTO]: antes, uma sessão inválida/expirada
  // devolvia sempre um 401 plano (`{ error: "Sessão inválida ou ausente." }`),
  // sem fallback_url/handoff token — era a única das 7 rotas de sessão sem
  // essa cobertura. Agora usa o mesmo formato canônico das demais
  // (`{success, code, message, fallback_url}`) e GANHA handoff token, que
  // nunca teve antes.
  // -----------------------------------------------------------------------

  // -----------------------------------------------------------------------
  // [INFRAESTRUTURA]: Inicialização do Client Supabase (Service Role)
  // -----------------------------------------------------------------------
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    debugLog("[CRITICAL CONFIG ERROR]: Variáveis de infraestrutura ausentes no ambiente Supabase.");
    return { status: 500, data: { error: "Erro interno de configuração na nuvem." } };
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

  try {
    // [v2.0.0]: corpo já lido uma vez pelo wrapper (necessário pra montar o
    // handoff token em caso de sessão expirada) e repassado em `ctx.rawBody`
    // — não podemos ler `req.json()` de novo aqui (stream já consumido).
    const rawBody = JSON.parse(ctx?.rawBody || "");
    // O grupo é fixo aqui (só a busca de ofertas usa esta porta): o navegador não escolhe quem recebe.
    // Alerta vindo do navegador: texto não confiável (o e-mail avisa a equipe)
    const raw = (rawBody?.raw_payload && typeof rawBody.raw_payload === "object" ? rawBody.raw_payload : {}) as Record<string, unknown>;
    const session = ctx?.auth ? (await verifySessionToken(ctx.auth.session_token)).data : null;
    const result = await dispatchSystemAlert(supabase, "offer_search_error", rawBody, {
      untrusted: true,
      details: {
        who: session ? { login: session.login, userId: session.userId } : null,
        doing: "Abrindo a lista de ofertas",
        page: shortText(raw.page),
        productId: shortText(raw.product_id),
        origin: await originFromRequest(req),
        rows: [
          ["Código do erro", shortText(raw.error_code)],
          ["Lista", shortText(raw.flow_key)],
          ["Filtros", shortText(raw.filters)],
          ["Página da lista", shortText(raw.page_number)],
        ],
        untrustedIds: true,
      },
    });
    return { status: 200, data: result };
  } catch (caught: unknown) {
    const err = caught as Error;
    debugLog("[EDGE FUNCTION CRITICAL EXCEPTION]:", err.message);
    return { status: 500, data: { error: err.message } };
  }
}));