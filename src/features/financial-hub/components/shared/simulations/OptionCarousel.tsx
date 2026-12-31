/**
 * @fileoverview OptionCarousel — carrossel de opções das simulações (passos da jornada e Minhas simulações)
 * @path src/features/financial-hub/components/shared/simulations/OptionCarousel.tsx
 *
 * Padrão da tela para escolher entre as opções de uma simulação: bancos (`BankCarousel`), parcelas do cartão
 * (`InstallmentOffer`) e condições de Home e Car Equity (`ConditionOffer`). Todas as caixas têm a mesma largura, a da
 * maior. Cabendo tudo, não há setas; não cabendo, a faixa rola com o dedo, com o mouse ou pelas setas, e a opção
 * clicada vai para o meio. Escolher uma opção só troca os valores da tela.
 * A faixa que rola (`DragStrip`) também é usada no painel de detalhes (`flowcredi/DetailSheet.tsx`) e no carrossel de produtos
 * de Minhas simulações (`src/routes/produtos.simulacoes.lazy.tsx`).
 *
 * Histórico:
 * - 29/12/2026: a `DragStrip` passa a servir também ao carrossel de produtos de Minhas simulações; nada muda aqui (v175).
 * - 27/12/2026: criação. A `DragStrip` estava dentro do `DetailSheet`.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * Faixa horizontal das condições: arrasta com o dedo (nativo) ou com o mouse, sem barra
 * de rolagem visível, com setas azuis nas pontas (só aparecem quando há o que rolar).
 * `selected`: posição da opção que fica no meio da faixa quando muda.
 */
export function DragStrip({ children, selected, className = "flex gap-2" }: { children: ReactNode; selected?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, moved: false, startX: 0, startLeft: 0 });
  const opened = useRef(false);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  /** Mostra cada seta só quando há o que rolar para o lado dela. */
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 2);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [update, children]);

  // Opção escolhida no meio da faixa: na abertura, direto; depois, deslizando
  useEffect(() => {
    const el = ref.current;
    if (!el || selected === undefined) return;
    const item = el.querySelectorAll<HTMLElement>("[data-option]")[selected];
    const smooth = opened.current;
    opened.current = true;
    if (!item || el.scrollWidth <= el.clientWidth) return;
    const left = item.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollTo({ left: left - (el.clientWidth - item.offsetWidth) / 2, behavior: smooth ? "smooth" : "auto" });
  }, [selected]);

  /** Seta: anda quase uma tela da faixa. */
  const scrollByPage = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  // Arrastar com o mouse (no toque o navegador já rola sozinho).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || !ref.current) return;
    drag.current = { active: true, moved: false, startX: e.clientX, startLeft: ref.current.scrollLeft };
  };
  /** Move a faixa junto com o mouse; acima de 4 px já conta como arrasto. */
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d.active || !ref.current) return;
    const dx = e.clientX - d.startX;
    if (Math.abs(dx) > 4) d.moved = true;
    ref.current.scrollLeft = d.startLeft - dx;
  };
  /** Soltou o mouse: para de arrastar. */
  const endDrag = () => {
    drag.current.active = false;
  };
  // Depois de arrastar, o clique não troca de condição.
  const onClickCapture = (e: React.MouseEvent) => {
    if (drag.current.moved) {
      e.stopPropagation();
      e.preventDefault();
      drag.current.moved = false;
    }
  };

  const arrow = "absolute top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full bg-[#2246A7]/70 backdrop-blur-sm text-white shadow-md flex items-center justify-center hover:bg-[#2246A7]/90 transition-colors";

  return (
    <div className="relative">
      <div
        ref={ref}
        onScroll={update}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onClickCapture={onClickCapture}
        className={`${className} overflow-x-auto select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${canLeft || canRight ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        {children}
      </div>
      {canLeft && (
        <button type="button" aria-label="Opções anteriores" onClick={() => scrollByPage(-1)} className={`${arrow} -left-3`}>
          <ChevronLeft className="h-4 w-4" strokeWidth={2.5} />
        </button>
      )}
      {canRight && (
        <button type="button" aria-label="Próximas opções" onClick={() => scrollByPage(1)} className={`${arrow} -right-3`}>
          <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}

/** Uma opção do carrossel. */
export interface CarouselOption {
  key: string;
  /** Nome da opção para o leitor de tela. */
  label: string;
  /** Desenho da opção; `active`: é a escolhida. */
  render: (active: boolean) => ReactNode;
}

/**
 * Opções lado a lado, todas com a largura da maior. `fill`: as caixas ocupam a linha toda quando cabem; sem ele, ficam
 * juntas no meio. `height` e `gap`: classes de altura (fixa, para a tela não se mexer ao trocar) e de espaço.
 */
export function OptionCarousel({
  options,
  selected,
  onSelect,
  fill = false,
  height,
  gap = "gap-2",
}: {
  options: CarouselOption[];
  selected: number;
  onSelect: (index: number) => void;
  fill?: boolean;
  height: string;
  gap?: string;
}) {
  if (options.length === 0) return null;
  return (
    <DragStrip selected={selected} className="block">
      <div className={`grid w-max auto-cols-fr grid-flow-col items-center ${gap} ${height} ${fill ? "min-w-full" : "mx-auto"}`}>
        {options.map((option, i) => (
          <button
            key={option.key}
            type="button"
            data-option
            title={option.label}
            aria-label={option.label}
            aria-pressed={i === selected}
            onClick={() => onSelect(i)}
            className={`flex cursor-pointer items-center justify-center ${height}`}
          >
            {option.render(i === selected)}
          </button>
        ))}
      </div>
    </DragStrip>
  );
}
