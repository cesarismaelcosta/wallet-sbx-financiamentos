/**
 * @fileoverview Rota Pai: /backoffice — Metadados (head)
 * @path src/routes/backoffice.tsx
 *
 * Arquivo irmão sem `.lazy` de `backoffice.lazy.tsx`, só para o `head()`
 * (mesmo padrão de produtos.tsx). Área interna: fora do Google (noindex),
 * vale para todas as telas /backoffice/*.
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/backoffice")({
  head: () => ({
    meta: [
      { title: "Backoffice | Wallet SBX" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
