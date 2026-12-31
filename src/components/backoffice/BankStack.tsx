/**
 * @fileoverview Backoffice — logos dos bancos de uma simulação, em carrossel
 * @path src/components/backoffice/BankStack.tsx
 *
 * Usado na coluna Parceiro / Bancos da tela Simulações. O banco atual fica na frente; os vizinhos, menores e apagados,
 * aparecem atrás dele. A seta de cada lado só aparece com o mouse em cima, com o foco do teclado ou com o dedo na logo.
 * Também troca arrastando para os lados, com o mouse ou com o dedo: para a esquerda vem o próximo, para a direita o anterior.
 * - 3 bancos ou mais: um de cada lado, duas setas. A volta é circular.
 * - 2 bancos: o outro fica à direita, com uma seta só, que alterna entre os dois.
 * - 1 banco: só a logo.
 * Embaixo, a posição (ex.: 1/5). O nome do banco aparece ao parar o mouse na logo.
 *
 * Quem usa guarda o banco escolhido (`index`), porque a parcela da linha muda junto. O clique na seta e o arrasto não
 * chegam à linha, que abre os detalhes. As setas têm a cor das setas da Ajuda e das simulações do cliente (`OptionCarousel.tsx`).
 *
 * Histórico:
 * - 30/12/2026: criação (v213).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";

/** Banco com condição na simulação, com a parcela exibida ao cliente (campo `banks` de get_backoffice_simulations). */
export type SimulationBank = {
  id: number;
  name: string;
  logo_url: string | null;
  installments: number | null;
  installment_value: number | null;
};

/** Campos da linha da lista usados para montar o carrossel. */
type BankRow = {
  banks?: SimulationBank[] | null;
  financial_institutions?: { id: number; name: string; logo_url: string | null } | null;
  installments: number | null;
  installment_value: number | null;
};

/** Bancos da linha, o principal na frente. Sem a lista (`banks`), vale só o banco principal da simulação. */
export function banksOfRow(row: BankRow): SimulationBank[] {
  if (row.banks?.length) return row.banks;
  const main = row.financial_institutions;
  return main ? [{ ...main, installments: row.installments, installment_value: row.installment_value }] : [];
}

/** Quanto o banco de trás aparece de cada lado, em px. */
const PEEK = 13;
/** Distância entre o centro do banco da frente e o do banco de trás, em px. */
const BACK_OFFSET = 18;
/** Largura da logo da frente, em px. */
const FRONT_SIZE = 36;
/** Movimento que já conta como arrasto, e não como clique, em px. */
const DRAG_START = 5;
/** Arrasto mínimo para trocar de banco, em px. */
const DRAG_STEP = 14;

const ARROW =
  "absolute top-[11px] z-20 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#2246A7]/70 text-white opacity-0 shadow-md backdrop-blur-sm transition-[opacity,background-color] group-hover/banks:opacity-100 group-data-[touching=true]/banks:opacity-100 after:absolute after:-inset-x-[3px] after:-inset-y-2.5 after:content-[''] hover:bg-[#2246A7]/90 focus-visible:bg-[#2246A7]/90 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

/** Lugar do banco no carrossel: 0 na frente, 1 atrás à direita, -1 atrás à esquerda e null fora da vista. */
export function bankPlace(position: number, index: number, total: number): -1 | 0 | 1 | null {
  const distance = (position - index + total) % total;
  if (distance === 0) return 0;
  if (distance === 1) return 1;
  return distance === total - 1 ? -1 : null;
}

/** Logo do banco no tamanho da lista; sem logo cadastrada, mostra o ícone de câmera. */
function Logo({ bank }: { bank: SimulationBank }) {
  return bank.logo_url ? (
    <img src={bank.logo_url} draggable={false} className="h-full w-full object-cover" alt={bank.name} title={bank.name} />
  ) : (
    <div className="flex h-full w-full items-center justify-center border border-border bg-muted" title={bank.name}>
      <Camera className="h-4 w-4 text-muted-foreground" />
    </div>
  );
}

/** Carrossel de bancos da linha. `index` é o banco na frente; `onChange` recebe o novo. */
export function BankStack({ banks, index, onChange }: { banks: SimulationBank[]; index: number; onChange: (index: number) => void }) {
  /** Onde o arrasto começou; nulo quando não há botão nem dedo apertado. */
  const start = useRef<number | null>(null);
  /** O último movimento foi um arrasto: o clique que vem depois dele é ignorado. */
  const dragged = useRef(false);
  const [offset, setOffset] = useState(0);
  const [touching, setTouching] = useState(false);

  const total = banks.length;
  if (total === 0) return null;
  if (total === 1) {
    return (
      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-[6px]">
        <Logo bank={banks[0]} />
      </div>
    );
  }

  const hasLeft = total >= 3;
  const left = hasLeft ? PEEK : 0;
  const go = (step: number) => onChange((index + step + total) % total);
  /** Troca o banco pela seta, sem abrir os detalhes da linha. */
  const move = (event: MouseEvent, step: number) => {
    event.stopPropagation();
    go(step);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragged.current = false;
    if (event.button !== 0) return;
    start.current = event.clientX;
    setTouching(true);
  };
  /** As logos acompanham o mouse ou o dedo, até o tamanho do banco de trás. */
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current === null) return;
    const distance = event.clientX - start.current;
    if (!dragged.current && Math.abs(distance) < DRAG_START) return;
    if (!dragged.current) event.currentTarget.setPointerCapture?.(event.pointerId);
    dragged.current = true;
    setOffset(Math.max(-PEEK, Math.min(PEEK, distance)));
  };
  /** Fim do arrasto. Cancelado (ex.: o dedo rolou a página), só volta ao lugar. */
  const endDrag = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (start.current === null) return;
    const distance = event.clientX - start.current;
    start.current = null;
    setOffset(0);
    setTouching(false);
    if (!cancelled && dragged.current && Math.abs(distance) >= DRAG_STEP) go(distance < 0 ? 1 : -1);
  };
  /** O navegador manda um clique depois do arrasto: ele não pode trocar de banco de novo nem abrir os detalhes. */
  const onClickCapture = (event: MouseEvent) => {
    if (!dragged.current) return;
    dragged.current = false;
    event.stopPropagation();
  };

  return (
    <div className="flex shrink-0 flex-col items-center">
      <div
        className="group/banks relative h-9 cursor-grab touch-pan-y select-none active:cursor-grabbing"
        style={{ width: FRONT_SIZE + PEEK * (hasLeft ? 2 : 1) }}
        data-touching={touching}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => endDrag(event)}
        onPointerCancel={(event) => endDrag(event, true)}
        onPointerLeave={(event) => { if (!dragged.current) endDrag(event, true); }}
        onClickCapture={onClickCapture}
      >
        {banks.map((bank, position) => {
          const place = bankPlace(position, index, total);
          const look = place === 0 ? "z-10 shadow-[0_1px_5px_rgb(0_0_0/0.35)]" : place === null ? "opacity-0" : "opacity-60 saturate-[.7]";
          return (
            <div
              key={bank.id}
              aria-hidden={place !== 0}
              className={`absolute left-0 top-0 h-9 w-9 overflow-hidden rounded-[6px] ${offset === 0 ? "transition-[transform,opacity,filter] duration-300 ease-out motion-reduce:transition-none" : ""} ${look} ${place === 0 ? "" : "pointer-events-none"}`}
              style={{ transform: `translateX(${left + offset + (place ?? 0) * BACK_OFFSET}px) scale(${place === 0 ? 1 : 0.72})` }}
            >
              <Logo bank={bank} />
            </div>
          );
        })}
        {hasLeft && (
          <button type="button" aria-label="Banco anterior" onClick={(event) => move(event, -1)} className={`${ARROW} left-0`}>
            <ChevronLeft className="h-2.5 w-2.5" strokeWidth={3} />
          </button>
        )}
        <button type="button" aria-label="Próximo banco" onClick={(event) => move(event, 1)} className={`${ARROW} right-0`}>
          <ChevronRight className="h-2.5 w-2.5" strokeWidth={3} />
        </button>
      </div>
      <span aria-live="polite" className="mt-1 text-[10px] leading-none tabular-nums text-muted-foreground">{index + 1}/{total}</span>
    </div>
  );
}
