/**
 * @fileoverview Guarda o último erro do servidor do site, para ele aparecer no log
 * @path src/lib/error-capture.ts
 *
 * Quando uma página falha, o servidor web (h3) troca o erro original por uma resposta genérica. Este arquivo escuta os
 * erros do processo e guarda o último por 5 segundos; `src/server.ts` busca e grava no log o erro verdadeiro.
 * Cada erro é entregue uma vez só.
 *
 * Usado por: src/server.ts, que o importa em primeiro lugar para já escutar os erros da carga.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

let lastCapturedError: { error: unknown; at: number } | undefined;
const TTL_MS = 5_000;

function record(error: unknown) {
  lastCapturedError = { error, at: Date.now() };
}

if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("error", (event) => record((event as ErrorEvent).error ?? event));
  globalThis.addEventListener("unhandledrejection", (event) =>
    record((event as PromiseRejectionEvent).reason),
  );
}

export function consumeLastCapturedError(): unknown {
  if (!lastCapturedError) return undefined;
  if (Date.now() - lastCapturedError.at > TTL_MS) {
    lastCapturedError = undefined;
    return undefined;
  }
  const { error } = lastCapturedError;
  lastCapturedError = undefined;
  return error;
}
