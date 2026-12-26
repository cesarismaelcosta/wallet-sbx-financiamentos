/**
 * @fileoverview Rota: /produtos/simulacoes — Metadados (head)
 * @path src/routes/produtos.simulacoes.tsx
 *
 * Arquivo irmão sem `.lazy` de `produtos.simulacoes.lazy.tsx`, só para o `head()` (mesmo padrão de
 * produtos.ofertas.tsx). Tela com dados do cliente e que exige login: fica fora do Google (noindex), sem canonical
 * (AGENTS.md §8, SEO).
 *
 * Histórico:
 * - 26/12/2026: criação.
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/produtos/simulacoes")({
  head: () => ({
    meta: [
      { title: "Minhas simulações | Wallet SBX" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "Suas simulações de financiamento, crédito, parcelamento e seguro na Wallet SBX." },
      { property: "og:title", content: "Minhas simulações | Wallet SBX" },
      { property: "og:description", content: "Suas simulações de financiamento, crédito, parcelamento e seguro na Wallet SBX." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});
