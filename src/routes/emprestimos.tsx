/**
 * @fileoverview Rota Pai: /emprestimos — Metadados de SEO (head)
 * @path src/routes/emprestimos.tsx
 *
 * Arquivo irmão sem `.lazy` de `emprestimos.lazy.tsx`.
 * Existe só pra carregar `head()` (title/description/canonical) antes do
 * componente montar — `createLazyFileRoute` não aceita `head`/`loader`,
 * só o arquivo non-lazy aceita (mesmo padrão de accounts.signin.tsx).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/emprestimos")({
  head: () => ({
    meta: [
      { title: "Empréstimo com Garantia de Veículo ou Imóvel | Wallet SBX" },
      {
        name: "description",
        content:
          "Seu carro ou imóvel vira crédito com taxas menores para comprar em leilões da Superbid, no CPF ou no CNPJ, para você ou sua empresa. Simule online.",
      },      { property: "og:title", content: "Empréstimo com Garantia de Veículo ou Imóvel | Superbid | Wallet SBX" },
      {
        property: "og:description",
        content:
          "Seu carro ou imóvel vira crédito com taxas menores para comprar em leilões da Superbid, no CPF ou no CNPJ, para você ou sua empresa. Simule online.",
      },
    ],
    links: [{ rel: "canonical", href: "https://servicosfinanceiros.superbid.net/emprestimos" }],
  }),
});
