/**
 * @fileoverview Rota Pai: /screening — Metadados (head)
 * @path src/routes/screening.tsx
 *
 * Arquivo irmão sem `.lazy` de `screening.lazy.tsx`, só para o `head()` (mesmo padrão de
 * backoffice.tsx). Área interna: fora do Google (noindex), vale para todas as telas /screening/*.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/screening")({
  head: () => ({
    meta: [
      { title: "Screening | Wallet SBX" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
