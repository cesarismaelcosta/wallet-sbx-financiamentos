/**
 * @fileoverview Preparação comum dos testes automáticos, executada antes de cada arquivo de teste.
 * @path src/test/setup.ts
 *
 * Carrega as conferências de tela do jest-dom e simula o `matchMedia`, que a jsdom não tem.
 * Usado por: vitest.config.ts (`setupFiles`).
 *
 * Histórico:
 * - 25/12/2026: só simula o `matchMedia` quando há `window`; os testes com `@vitest-environment node` não têm (v119).
 */
import "@testing-library/jest-dom";

if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
}
