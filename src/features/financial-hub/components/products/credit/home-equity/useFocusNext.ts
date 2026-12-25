/**
 * @fileoverview Foco no próximo campo depois de escolher numa lista (Select)
 * @path src/features/financial-hub/components/products/credit/home-equity/useFocusNext.ts
 *
 * Ao fechar, a lista devolve o foco para ela mesma. Com `focusNext(ref)` chamado na escolha e
 * `onCloseAutoFocus` no SelectContent, o foco vai para o próximo campo. Fechou sem escolher: padrão.
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v110). Nada muda na tela.
 */

import { useRef, type RefObject } from "react";

/**
 * Leva o foco para o próximo campo quando a lista fecha depois de uma escolha.
 * `focusNext(ref)`: chamar na escolha, com o campo que vai receber o foco.
 * `onCloseAutoFocus`: passar ao SelectContent. Usa o campo guardado uma vez só; fechou sem escolher, não faz nada.
 */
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
