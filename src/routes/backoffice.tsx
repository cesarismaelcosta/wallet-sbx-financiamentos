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
      { name: "description", content: "Área interna do Backoffice da Wallet SBX." },
      { property: "og:title", content: "Backoffice | Wallet SBX" },
      { property: "og:description", content: "Área interna do Backoffice da Wallet SBX." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
