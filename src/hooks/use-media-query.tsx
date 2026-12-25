import { useState, useEffect } from "react";

/**
 * @fileoverview Hook genérico de media query (baseado em `window.matchMedia`).
 * @path src/hooks/use-media-query.tsx
 *
 * Diferente de `useIsMobile` (fixo em 768px, usado em várias telas do backoffice/financial-hub),
 * este hook aceita qualquer query — criado para permitir renderização condicional (não só
 * visual/CSS) de blocos que hoje duplicam `<img>` de mobile/desktop no DOM (ver
 * `sbxpay.index.lazy.tsx`), evitando baixar as duas versões da mesma imagem sempre.
 *
 * A leitura inicial é síncrona (via `useState(() => ...)`) porque esta é uma SPA sem SSR —
 * `window` já existe na primeira renderização, então não há "flash" do layout errado
 * esperando o `useEffect` rodar.
 *
 * No servidor não existe `window`: a primeira leitura lá devolve false.
 * Usado por: src/routes/produtos.index.lazy.tsx (único uso hoje).
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange(); // reavalia caso a `query` em si tenha mudado entre renders
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}
