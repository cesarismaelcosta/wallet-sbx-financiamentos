/**
 * @fileoverview Rota: /backoffice/sandbox — Metadados (head)
 * @path src/routes/backoffice.sandbox.tsx
 *
 * Arquivo irmão sem `.lazy` de `backoffice.sandbox.lazy.tsx`, só para o `head()`
 * (mesmo padrão de produtos.ofertas.tsx): o título da aba é o do Sandbox, e não o da rota
 * pai /backoffice. Área interna: fora do Google (noindex).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/backoffice/sandbox")({
  head: () => ({
    meta: [
      { title: "Sandbox | Wallet SBX" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
