/**
 * @fileoverview Entrada do servidor do site — recebe todo pedido e devolve a página pronta (SSR)
 * @path src/server.ts
 *
 * É o arquivo indicado em `main` no wrangler.jsonc. Quem monta a página é o TanStack Start; aqui só se garante que, em
 * falha grave, o cliente veja a página de erro (lib/error-page.ts), e não um JSON técnico.
 * O detalhe do erro fica só no log do servidor. `lib/error-capture` vem primeiro para já escutar os erros da carga.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo e comentários nas funções (v110). Nada muda na tela.
 */

import "./lib/error-capture";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

/** Carrega o servidor do TanStack Start no primeiro pedido e reaproveita nos seguintes. */
async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => ((m as { default?: ServerEntry }).default ?? (m as unknown as ServerEntry)),
    );
  }
  return serverEntryPromise;
}

/**
 * Troca pela página de erro a resposta em que o h3 (servidor usado pelo TanStack Start) engoliu uma falha da página:
 * status 500 ou mais, em JSON, com `unhandled` e `HTTPError`. Qualquer outra resposta passa sem mudança.
 * O erro original vem de lib/error-capture, quando foi guardado nos últimos 5 segundos.
 */
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(
    consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`),
  );

  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export default {
  /** Atende cada pedido do site. Se algo falhar antes de haver resposta, devolve a página de erro com status 500. */
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
