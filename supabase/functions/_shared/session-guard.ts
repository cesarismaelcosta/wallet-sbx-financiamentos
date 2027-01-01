/**
 * @fileoverview Guarda de Perímetro de Sessão (SESSION_EXPIRED/UNAUTHORIZED Canônico)
 * @path supabase/functions/_shared/session-guard.ts
 *
 * ============================================================================
 * [ARQUITETURA & MOTIVAÇÃO]
 * ============================================================================
 * `SESSION_EXPIRED` e `UNAUTHORIZED` não são erros de negócio de uma rota
 * específica — são propriedades do token de sessão em si (`_shared/jwt.ts` /
 * `_shared/auth.ts`). `validateRequest()` só é capaz de lançar essas duas
 * causas, sempre pelo mesmo motivo, não importa qual Edge Function a chamou.
 *
 * Antes deste módulo, até 5 arquivos (`financial-gateway`, `orchestrator`,
 * `sbx-offer`, `sbx-offer-query`, `orchestrator-configs`) reimplementavam essa
 * mesma lógica de handoff token na mão — já divergente entre si (checagem via
 * `.split(':')` vs `.includes()`, extração só de GET vs GET+POST) — e uma
 * sexta (`sbx-event`) nem tinha a lógica, ficando sem handoff token nenhum.
 * Este módulo é a fonte única dessa lógica, usada por `_shared/server.ts`.
 *
 * [NOTA SOBRE `FORBIDDEN`/`INTERNAL_ERROR`]: as versões antigas tinham
 * branches pra esses dois códigos dentro do catch de `validateRequest`.
 * Confirmado por leitura de `_shared/auth.ts`: essa função só lança
 * `UNAUTHORIZED: ...` ou `SESSION_EXPIRED: ...` — nunca `FORBIDDEN` nem
 * `INTERNAL_ERROR`. Esses branches eram código morto (erros reais de
 * permissão, como `FORBIDDEN_ACCESS`, vêm de
 * `_shared/gatekeeper.ts`/`_shared/hydrate-data.ts`, em pontos totalmente
 * diferentes do código de cada rota) e por isso não foram trazidos pra cá.
 *
 * Histórico:
 * - 01/01/2027: comentário sem o FORBIDDEN_OFFER_ACCESS, que saiu do gateKeeper. Nada muda.
 * - 25/12/2026: lint sem erro: barra invertida a mais e `catch` sem explicação (v124). Nada muda no funcionamento.
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 * [v2.2.0] Ação pedida: num POST com `action=CONSULT`, o destino assinado leva também a ação,
 * o lote (`offer_id`) e o produto (`product_id`) do corpo, e as UTMs do `interaction_context`
 * vão na URL de destino. Depois do login o `sbx-auth` refaz o CONSULT e o orquestrador decide a
 * rota: o cliente vai direto para o que clicou.
 * [v2.3.0] Clique de navegação: num POST com `action=VISIT` (botões de ofertas e SBX Pay da home,
 * logo/Início/Voltar, "voltar" do navegador), o destino assinado é o `target_url` do corpo (para
 * onde a pessoa ia), não o `origin_url` (de onde clicou). Antes, com a sessão vencida, o login
 * devolvia a pessoa à página do clique (ex.: a home) em vez do destino (ex.: as ofertas). Só vale
 * para caminho interno (`/...`, nunca `//` nem `\`) e de outra página: com o mesmo caminho da
 * origem (ex.: a abertura da home), fica a origem, que tem a URL completa (ex.: `?secao=`).
 *
 * @version 2.3.0 (destino do clique de navegação no destino assinado)
 */

import { validateRequest, type AuthContext } from "./auth.ts";
import { SIGNIN_ROUTE } from "./app-routes.ts";
import { signSigninParameters } from "./s2s.ts";
import { debugLog } from "./logger.ts";

export type SessionGuardResult =
  | { ok: true; auth: AuthContext }
  | {
      ok: false;
      status: number;
      data: {
        success: false;
        code: "SESSION_EXPIRED" | "UNAUTHORIZED";
        message: string;
        fallback_url: string;
      };
    };

/**
 * @description Valida a sessão da requisição e, em caso de falha, monta a
 * resposta canônica de borda — incluindo o handoff token (Signed State) no
 * caso de `SESSION_EXPIRED`, pra devolver o usuário exatamente de onde saiu
 * depois de logar de novo.
 *
 * @param {Request} req - Requisição original.
 * @param {object} opts
 * @param {string} opts.originPath - Já sanitizado via `getSafeRedirectUrl`
 *   (header `x-original-url`), usado como fallback de `target_url`/`origin_url`.
 * @param {string} opts.authPath - Já sanitizado via `getSafeRedirectUrl`
 *   (header `x-auth-fallback-url`), base da URL de login.
 * @param {string} [opts.rawBody] - Corpo da requisição já lido pelo wrapper
 *   (necessário só quando `req.method === "POST"` e a rota carrega
 *   `visit_id`/`visit_update_id`/`target_url` no corpo, não na query string).
 */
export async function resolveSessionPerimeter(
  req: Request,
  opts: { originPath: string; authPath: string; rawBody?: string },
): Promise<SessionGuardResult> {
  const { originPath, authPath, rawBody } = opts;

  try {
    const auth = await validateRequest(req);
    return { ok: true, auth };
  } catch (err: unknown) {
    const message = String((err as Error | null | undefined)?.message || "");

    // Único outro caso possível além de SESSION_EXPIRED: UNAUTHORIZED (token ausente ou
    // assinatura inválida). [v2.1.0]: os dois recebem o destino assinado (handoff token),
    // para o cliente sem login (home e ofertas públicas) voltar ao que clicou depois de
    // entrar. Quem decide se a visita do destino pode ser usada é o `sbx-auth`, que só
    // aceita visita do próprio cliente ou visita anônima (sem dono em visit_entities).
    const isExpired = message.includes("SESSION_EXPIRED");

    // ✨ [HANDOFF TOKEN / SIGNED STATE]: Lacramos o cofre com o destino da jornada.
    let intentVisitId: string | null = null;
    let intentUpdateId: string | null = null;
    let intentTargetUrl = originPath;
    // Ação pedida antes do login (só CONSULT): refeita pelo `sbx-auth` depois dele
    let intentAction: "CONSULT" | null = null;
    let intentOfferId: string | null = null;
    let intentProductId: number | null = null;

    if (req.method === "POST" && rawBody) {
      try {
        const thin = JSON.parse(rawBody);
        intentVisitId = thin.visit_id || null;
        intentUpdateId = thin.visit_update_id || thin.origin_visit_update_id || null;

        // [v2.0.1]: fallback pra chamadores (ex: sbx-offer-query) cujo
        // corpo POST nunca carrega visit_id/visit_update_id (payload de
        // negócio sem relação com a visita, ex: paginação/filtros) — só
        // entra aqui se o corpo não tiver NENHUM dos dois. Não muda em
        // nada o comportamento já validado em produção pro
        // financial-gateway, cujo corpo sempre carrega os dois.
        if (!intentVisitId && !intentUpdateId) {
          try {
            const [, originQuery = ""] = originPath.split("?");
            const originParams = new URLSearchParams(originQuery);
            intentVisitId = originParams.get("visit_id") || null;
            intentUpdateId = originParams.get("visit_update_id") || null;
          } catch (_e2) {
            // Segue sem os IDs — pior caso, o target_url cai no default.
          }
        }

        // [v2.3.0] Clique de navegação (VISIT): volta para o destino do clique, não para a página
        // de onde clicou (ver cabeçalho). Caminho interno e de outra página; senão, a origem.
        const pathOf = (url: unknown) => {
          try {
            return new URL(String(url), "https://app.local").pathname;
          } catch (_e) {
            return null;
          }
        };
        const visitTarget =
          String(thin.action || "").toUpperCase() === "VISIT" &&
          typeof thin.target_url === "string" &&
          /^\/(?![/\\])/.test(thin.target_url) &&
          pathOf(thin.target_url) !== pathOf(thin.origin_url)
            ? thin.target_url
            : null;

        const rawOrigin = visitTarget || thin.origin_url || thin.target_url || originPath;
        const [path, query = ""] = String(rawOrigin).split("?");
        const qParams = new URLSearchParams(query);
        if (intentVisitId) qParams.set("visit_id", intentVisitId);
        if (intentUpdateId) qParams.set("visit_update_id", intentUpdateId);

        if (String(thin.action || "").toUpperCase() === "CONSULT") {
          intentAction = "CONSULT";
          intentOfferId = thin.offer_id ? String(thin.offer_id).slice(0, 32) : null;
          intentProductId = Number(thin.product_id) || null;
          // UTMs do clique: o `sbx-auth` as grava na visita e as tira da URL de volta
          const context = (thin.interaction_context || {}) as Record<string, unknown>;
          for (const key of ["utm_source", "utm_medium", "utm_campaign"]) {
            const value = context[key];
            if (typeof value === "string" && value) qParams.set(key, value.slice(0, 100));
          }
        }

        const queryStr = qParams.toString();
        intentTargetUrl = queryStr ? `${path}?${queryStr}` : path;
      } catch (_e) {
        // Corpo ilegível: segue com o fallback de originPath já default.
      }
    } else {
      try {
        const [path, query = ""] = originPath.split("?");
        const qParams = new URLSearchParams(query);
        intentVisitId = qParams.get("visit_id") || null;
        intentUpdateId = qParams.get("visit_update_id") || null;
        intentTargetUrl = originPath;

        // [v2.0.1]: fallback pra chamadores (ex: orchestrator) que mandam
        // visit_id/visit_update_id na query string da própria chamada à
        // API (req.url), não embutido no x-original-url — só entra aqui
        // se o originPath não tiver NENHUM dos dois. Não muda em nada o
        // comportamento já validado em produção pro sbx-event/sbx-offer/
        // orchestrator-configs, que sempre acham os dois no originPath.
        if (!intentVisitId && !intentUpdateId) {
          try {
            const apiParams = new URL(req.url).searchParams;
            const apiVisitId = apiParams.get("visit_id");
            const apiUpdateId = apiParams.get("visit_update_id");
            if (apiVisitId || apiUpdateId) {
              intentVisitId = apiVisitId;
              intentUpdateId = apiUpdateId;
              if (apiVisitId) qParams.set("visit_id", apiVisitId);
              if (apiUpdateId) qParams.set("visit_update_id", apiUpdateId);
              const queryStr = qParams.toString();
              intentTargetUrl = queryStr ? `${path}?${queryStr}` : path;
            }
          } catch (_e2) {
            // Segue com o originPath verbatim já default.
          }
        }
      } catch (_e) {
        // Endereço ilegível: segue com o originPath já default.
      }
    }

    let fallbackUrl: string;
    try {
      const handoffToken = await signSigninParameters({
        visit_id: intentVisitId,
        visit_update_id: intentUpdateId,
        target_url: intentTargetUrl,
        origin_url: originPath,
        action: intentAction,
        offer_id: intentOfferId,
        product_id: intentProductId,
      });

      const cleanAuthPath = authPath.split("?")[0] || SIGNIN_ROUTE;
      // [F26]: `reason=session_expired` faz a tela de login avisar o usuário (só quando expirou;
      // sem login nenhum não há o que avisar).
      fallbackUrl = isExpired
        ? `${cleanAuthPath}?handoff_token=${handoffToken}&reason=session_expired`
        : `${cleanAuthPath}?handoff_token=${handoffToken}`;

      debugLog("[SessionGuard] Handoff Token emitido com sucesso.");
    } catch (jwtErr) {
      debugLog("[SessionGuard] Erro ao assinar Handoff Token. Roteando limpo.", jwtErr);
      fallbackUrl = isExpired ? `${authPath.split("?")[0] || SIGNIN_ROUTE}?reason=session_expired` : authPath;
    }

    return {
      ok: false,
      status: 401,
      data: isExpired
        ? {
            success: false,
            code: "SESSION_EXPIRED",
            message: "Sua sessão expirou. Por favor, faça login novamente.",
            fallback_url: fallbackUrl,
          }
        : {
            success: false,
            code: "UNAUTHORIZED",
            message: "Falha de autenticação. Por favor, faça login novamente.",
            fallback_url: fallbackUrl,
          },
    };
  }
}