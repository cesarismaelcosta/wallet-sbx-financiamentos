/**
 * @fileoverview Rota Pai: /seguros — Metadados de SEO (head)
 * @path src/routes/seguros.tsx
 *
 * Arquivo irmão sem `.lazy` de `seguros.lazy.tsx`.
 * Existe só pra carregar `head()` (title/description/canonical) antes do
 * componente montar — `createLazyFileRoute` não aceita `head`/`loader`,
 * só o arquivo non-lazy aceita (mesmo padrão de accounts.signin.tsx).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/seguros")({
  head: () => ({
    meta: [
      { title: "Seguro Auto: Compare 9 Seguradoras | Wallet SBX" },
      {
        name: "description",
        content:
          "Compare preços e coberturas de 9 seguradoras e proteja seu carro. Cotação on-line em poucos minutos, sem burocracia e sem custo.",
      },
      { property: "og:title", content: "Seguro Auto: Compare 9 Seguradoras | Superbid | Wallet SBX" },
      {
        property: "og:description",
        content:
          "Compare preços e coberturas de 9 seguradoras e proteja seu carro. Cotação on-line em poucos minutos, sem burocracia e sem custo.",
      },
    ],
    links: [{ rel: "canonical", href: "https://servicosfinanceiros.superbid.net/seguros" }],
  }),
});
