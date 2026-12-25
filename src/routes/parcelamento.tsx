/**
 * @fileoverview Rota Pai: /parcelamento — Metadados de SEO (head)
 * @path src/routes/parcelamento.tsx
 *
 * Arquivo irmão sem `.lazy` de `parcelamento.lazy.tsx`.
 * Existe só pra carregar `head()` (title/description/canonical) antes do
 * componente montar — `createLazyFileRoute` não aceita `head`/`loader`,
 * só o arquivo non-lazy aceita (mesmo padrão de accounts.signin.tsx).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/parcelamento")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Leilão Parcelado no Cartão em até 18x | Wallet SBX" },
      { name: "description", content: "Encontrou um lote na Superbid? Compre no cartão de crédito, no CPF ou no CNPJ, para você ou sua empresa, e parcele em até 18x. Simule online." },
      { property: "og:title", content: "Leilão Parcelado no Cartão em até 18x | Superbid | Wallet SBX" },
      { property: "og:description", content: "Encontrou um lote na Superbid? Compre no cartão de crédito, no CPF ou no CNPJ, para você ou sua empresa, e parcele em até 18x. Simule online." },
    ],
    links: [
      { rel: "canonical", href: "https://servicosfinanceiros.sbxos.com/parcelamento" },
    ],
  }),
});
