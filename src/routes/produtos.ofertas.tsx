/**
 * @fileoverview Rota: /produtos/ofertas — Metadados (head)
 * @path src/routes/produtos.ofertas.tsx
 *
 * Arquivo irmão sem `.lazy` de `produtos.ofertas.lazy.tsx`, só para o `head()`
 * (mesmo padrão de produtos.tsx). Lista de lotes depende da visita (visit_id na URL):
 * fica fora do Google (noindex).
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/produtos/ofertas")({
  head: () => ({
    meta: [
      { title: "Ofertas | Wallet SBX" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "Ofertas de produtos para financiamento e parcelamento na Wallet SBX." },
      { property: "og:title", content: "Ofertas | Wallet SBX" },
      { property: "og:description", content: "Ofertas de produtos para financiamento e parcelamento na Wallet SBX." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});
