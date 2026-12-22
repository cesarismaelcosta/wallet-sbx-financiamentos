/**
 * @fileoverview Foco no próximo campo depois de escolher numa lista (Select)
 * @path src/features/financial-hub/components/products/credit/home-equity/useFocusNext.ts
 *
 * Ao fechar, a lista devolve o foco para ela mesma. Com `focusNext(ref)` chamado na escolha e
 * `onCloseAutoFocus` no SelectContent, o foco vai para o próximo campo. Fechou sem escolher: padrão.
 */

import { useRef, type RefObject } from "react";

export function useFocusNext() {
  const next = useRef<RefObject<HTMLElement | null> | null>(null);
  return {
    focusNext: (ref: RefObject<HTMLElement | null>) => {
      next.current = ref;
    },
    onCloseAutoFocus: (e: Event) => {
      const target = next.current?.current;
      next.current = null;
      if (!target) return;
      e.preventDefault();
      target.focus();
    },
  };
}
