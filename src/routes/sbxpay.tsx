/**
 * @fileoverview Rota: /sbxpay — Metadados de SEO (head)
 * @path src/routes/sbxpay.tsx
 *
 * Arquivo irmão sem `.lazy` de `sbxpay.lazy.tsx`, só para o `head()` (mesmo padrão de produtos.tsx).
 * Página pública: pode aparecer no Google.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/sbxpay")({
  head: () => ({
    meta: [
      { title: "Conta SBX Pay: como pagar na Superbid | Wallet SBX" },
      {
        name: "description",
        content:
          "Entenda a conta SBX Pay: como abrir, adicionar saldo, pagar um arremate, retirar dinheiro e encerrar. Conta autorizada pelo Banco Central, sem custo.",
      },
      { property: "og:title", content: "Conta SBX Pay: como pagar na Superbid | Wallet SBX" },
      {
        property: "og:description",
        content:
          "Entenda a conta SBX Pay: como abrir, adicionar saldo, pagar um arremate, retirar dinheiro e encerrar. Conta autorizada pelo Banco Central, sem custo.",
      },
    ],
    links: [{ rel: "canonical", href: "https://servicosfinanceiros.superbid.net/sbxpay" }],
  }),
});
