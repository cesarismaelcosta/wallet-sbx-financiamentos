/**
 * @fileoverview Conteúdo de botão que não muda de tamanho enquanto carrega
 * @path src/features/financial-hub/components/shared/BusyContent.tsx
 *
 * Usado nos botões da home (`src/routes/produtos.index.lazy.tsx`), que têm a largura do texto: trocar o texto por
 * "Aguarde..." encolhia o botão e puxava os vizinhos para o lado.
 * Conferido em `src/test/botao-aguarde.test.tsx`.
 *
 * Histórico:
 * - 27/12/2026: criação.
 */

import type { ReactNode } from "react";

/** Texto e ícone do botão. Com `busy`, o conteúdo original fica invisível, guardando o lugar, e o aviso aparece por cima. */
export function BusyContent({ busy, children }: { busy: ReactNode; children: ReactNode }) {
  return (
    <span className="grid place-items-center">
      <span aria-hidden={busy ? true : undefined} className={`col-start-1 row-start-1 flex items-center justify-center gap-2 ${busy ? "invisible" : ""}`}>
        {children}
      </span>
      {busy ? <span className="col-start-1 row-start-1 flex items-center justify-center gap-2">{busy}</span> : null}
    </span>
  );
}
