/**
 * @fileoverview useIsMobile — diz se a tela é de celular (menos de 768 px de largura)
 * @path src/hooks/use-mobile.tsx
 *
 * Acompanha a mudança de largura. Na primeira renderização devolve falso; o valor certo vem logo depois.
 * Para outra largura ou outra condição, use `useMediaQuery` (src/hooks/use-media-query.tsx).
 *
 * Usado por: gráficos do painel (ChartsTraffic, ChartsSimulation), telas do backoffice e a barra lateral (sidebar).
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

import * as React from "react";

const MOBILE_BREAKPOINT = 768;

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined);

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };
    mql.addEventListener("change", onChange);
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return !!isMobile;
}
