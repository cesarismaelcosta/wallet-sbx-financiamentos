/**
 * @fileoverview Configuração dos testes automáticos (Vitest)
 * @path vitest.config.ts
 *
 * Roda `src/**\/*.{test,spec}.{ts,tsx}` com o navegador simulado (jsdom) por padrão; o arquivo que não precisa de tela
 * pede Node na primeira linha (`// @vitest-environment node`). `src/test/setup.ts` roda antes de cada arquivo.
 * O atalho `@` aponta para `src`, como no app. Comando: `npx vitest run`.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho e histórico no padrão (v121). Nada muda nos testes.
 */
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
