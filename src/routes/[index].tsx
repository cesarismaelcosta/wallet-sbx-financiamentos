/**
 * @fileoverview Rota /index — leva para a home (/produtos)
 * @path src/routes/[index].tsx
 *
 * Atende quem digita ou recebe o endereço com `/index`. A raiz do site (`/`) está em src/routes/index.tsx.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/index")({
  beforeLoad: () => {
    throw redirect({ to: "/produtos" });
  },
});