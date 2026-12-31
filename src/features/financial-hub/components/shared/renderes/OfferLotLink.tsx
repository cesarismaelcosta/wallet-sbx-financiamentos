/**
 * @fileoverview Linha "Lote # · Oferta" dos cards, que abre o painel lateral do lote
 * @path src/features/financial-hub/components/shared/renderes/OfferLotLink.tsx
 *
 * Usada no card de ofertas (`CardOfferV`) e no de Minhas simulações (`SimulationCard`). Com `onOpen`, a linha inteira é
 * clicável e termina com a setinha do botão de simular; sem `onOpen` (não há painel para abrir), é só texto.
 * Sem espaço na linha, o texto é cortado e a setinha continua aparecendo.
 * A foto do card não abre o painel: no celular, arrastar para trocar a foto abriria sem querer.
 *
 * Histórico:
 * - 29/12/2026: criação (v192).
 *
 * @author Cesar Ismael Pereira da Costa
 * @author Claude
 */

import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";

/** Texto da linha, igual com e sem clique. */
const LINE = "text-[11px] font-medium text-neutral-500 dark:text-neutral-400";

/** Linha do lote e da oferta. `children` é o texto; `onOpen` abre o painel lateral do lote. */
export function OfferLotLink({ children, onOpen }: { children: ReactNode; onOpen?: () => void }) {
  if (!onOpen) return <div className={`truncate ${LINE}`}>{children}</div>;
  return (
    <button type="button" onClick={onOpen} className={`group/lot flex max-w-full cursor-pointer items-center gap-1 text-left ${LINE}`}>
      <span className="truncate underline-offset-2 group-hover/lot:underline">{children}</span>
      <ArrowRight
        size={14}
        strokeWidth={1.5}
        aria-hidden="true"
        className="shrink-0 text-neutral-900 transition-transform duration-300 group-hover/lot:translate-x-1 dark:text-neutral-100"
      />
    </button>
  );
}
