/**
 * @fileoverview Rota Pai: /financiamentos — Metadados de SEO (head)
 * @path src/routes/financiamentos.tsx
 *
 * Arquivo irmão sem `.lazy` de `financiamentos.lazy.tsx`.
 * Existe só pra carregar `head()` (title/description/canonical) antes do
 * componente montar — `createLazyFileRoute` não aceita `head`/`loader`,
 * só o arquivo non-lazy aceita (mesmo padrão de accounts.signin.tsx).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/financiamentos")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Financiamento de Carros, Caminhões e Imóveis de Leilão" },
      { name: "description", content: "Financie carro, caminhão ou imóvel de leilão da Superbid no CPF ou no CNPJ, para você ou sua empresa: veículos em até 60x e imóveis em até 420 meses." },
      { property: "og:title", content: "Financiamento de Carros, Caminhões e Imóveis de Leilão | Superbid | Wallet SBX" },
      { property: "og:description", content: "Financie carro, caminhão ou imóvel de leilão da Superbid no CPF ou no CNPJ, para você ou sua empresa: veículos em até 60x e imóveis em até 420 meses." },
    ],
    links: [
      { rel: "canonical", href: "https://servicosfinanceiros.sbxos.com/financiamentos" },
    ],
  }),
});
