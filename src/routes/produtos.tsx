/**
 * @fileoverview Rota Pai: /produtos — Metadados de SEO (head)
 * @path src/routes/produtos.tsx
 *
 * Arquivo irmão sem `.lazy` de `produtos.lazy.tsx`.
 * Existe só pra carregar `head()` (title/description/canonical) antes do
 * componente montar — `createLazyFileRoute` não aceita `head`/`loader`,
 * só o arquivo non-lazy aceita (mesmo padrão de accounts.signin.tsx).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/produtos")({
  head: () => ({
    meta: [
      { title: "Serviços Financeiros na Superbid | Wallet SBX" },
      {
        name: "description",
        content:
          "Financie carros, caminhões e imóveis de leilão da Superbid, parcele no cartão em até 18x e cote seguro auto. Simule 100% online.",
      },
      { property: "og:title", content: "Serviços Financeiros na Superbid | Wallet SBX" },
      {
        property: "og:description",
        content:
          "Financie carros, caminhões e imóveis de leilão da Superbid, parcele no cartão em até 18x e cote seguro auto. Simule 100% online.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://servicosfinanceiros.sbxos.com/produtos" }],
  }),
});
