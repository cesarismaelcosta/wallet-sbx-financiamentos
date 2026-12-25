/**
 * @fileoverview PhotoCarousel — carrossel de fotos, usado nos cards e nos detalhes de oferta
 * @path src/components/PhotoCarousel.tsx
 *
 * Só mostra as fotos recebidas: não busca oferta nem escolhe a ordem. Cores, setas e textos vêm de quem usa.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo e comentário na função (v110). Nada muda na tela.
 */

import {
  useCallback,
  useEffect,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import useEmblaCarousel from "embla-carousel-react";

/**
 * Carrossel de fotos com efeito de deslizar (como na página de oferta da Superbid).
 * Ocupa todo o pai (absolute inset-0): o pai define tamanho, fundo e selos por cima.
 * - setas e teclado (← →) dão a volta no fim da lista
 * - arrastar com o dedo ou o mouse (não abre o card ao arrastar)
 * - carrega só a foto atual e as vizinhas
 */
type Props = {
  photos: string[];
  alt?: string;
  /** Classes da <img> (ex.: object-cover, object-contain, grayscale). */
  imgClassName?: string;
  /** Não esticar a foto além da largura real dela: centraliza e sobra o fundo do pai nas laterais. */
  noUpscale?: boolean;
  /** Mostrado quando não há fotos. */
  emptyContent?: ReactNode;
  /** Mostrado no lugar de uma foto que falhou ao carregar. */
  errorContent?: ReactNode;
  prevIcon: ReactNode;
  nextIcon: ReactNode;
  /** Classes das setas (cor, fundo, padding, hover). A posição vem de `edge`. */
  buttonClassName?: string;
  /** Distância das setas até a borda. */
  edge?: "sm" | "md";
  showCounter?: boolean;
  counterClassName?: string;
  /** Separador do contador: "de" (1 de 5) ou "/" (1 / 5). */
  counterSeparator?: string;
};

const EDGE = {
  sm: ["left-1", "right-1"],
  md: ["left-2", "right-2"],
} as const;

/**
 * Carrossel de fotos. Sem foto, mostra `emptyContent`; foto que falhou ao carregar vira `errorContent`.
 * Quando a lista de fotos muda (outra oferta), volta para a primeira.
 * O clique na seta não chega ao card em volta, que abriria a oferta.
 */
export function PhotoCarousel({
  photos,
  alt = "",
  imgClassName = "object-cover",
  noUpscale = false,
  emptyContent = null,
  errorContent = null,
  prevIcon,
  nextIcon,
  buttonClassName = "",
  edge = "md",
  showCounter = false,
  counterClassName = "absolute bottom-2 right-2 bg-neutral-900/80 px-2 py-1 font-mono text-[10px] text-white",
  counterSeparator = "de",
}: Props) {
  const [emblaRef, api] = useEmblaCarousel({ loop: true, duration: 25 });
  const [selected, setSelected] = useState(0);
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0]));
  const [failed, setFailed] = useState<Set<number>>(() => new Set());
  const count = photos.length;
  const photosKey = photos.join("|");

  // Outra lista de fotos (outra oferta): volta para a primeira, sem animação
  useEffect(() => {
    setSelected(0);
    setSeen(new Set([0]));
    setFailed(new Set());
    api?.scrollTo(0, true);
  }, [photosKey, api]);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => {
      const i = api.selectedScrollSnap();
      setSelected(i);
      setSeen((prev) => (prev.has(i) ? prev : new Set(prev).add(i)));
    };
    api.on("select", onSelect).on("reInit", onSelect);
    return () => {
      api.off("select", onSelect).off("reInit", onSelect);
    };
  }, [api]);

  // Com poucas fotos o Embla não faz loop; aqui a seta dá a volta mesmo assim
  const goPrev = useCallback(() => {
    if (!api) return;
    if (api.canScrollPrev()) api.scrollPrev();
    else api.scrollTo(count - 1);
  }, [api, count]);
  const goNext = useCallback(() => {
    if (!api) return;
    if (api.canScrollNext()) api.scrollNext();
    else api.scrollTo(0);
  }, [api]);

  const onArrow = (go: () => void) => (e: MouseEvent) => {
    e.stopPropagation(); // o card/linha em volta abre ao clicar
    go();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") goPrev();
    else if (e.key === "ArrowRight") goNext();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  if (!count) return <div className="absolute inset-0">{emptyContent}</div>;

  const near = (i: number) => {
    const d = Math.abs(i - selected);
    return Math.min(d, count - d) <= 1;
  };

  return (
    <div
      className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2246A7]"
      role="region"
      aria-roledescription="carrossel"
      aria-label="Fotos"
      tabIndex={count > 1 ? 0 : -1}
      onKeyDown={count > 1 ? onKeyDown : undefined}
    >
      <div ref={emblaRef} className="h-full overflow-hidden">
        <div className="flex h-full touch-pan-y">
          {photos.map((src, i) => (
            <div
              key={`${i}-${src}`}
              className="relative h-full min-w-0 flex-[0_0_100%]"
              role="group"
              aria-roledescription="foto"
              aria-label={`${i + 1} de ${count}`}
            >
              {failed.has(i) ? (
                errorContent
              ) : near(i) || seen.has(i) ? (
                <img
                  src={src}
                  alt={alt}
                  draggable={false}
                  className={`mx-auto block h-full w-full select-none ${imgClassName}`}
                  onLoad={
                    noUpscale
                      ? (e) => {
                          const img = e.currentTarget;
                          img.style.maxWidth = `${img.naturalWidth}px`;
                        }
                      : undefined
                  }
                  onError={() => setFailed((prev) => new Set(prev).add(i))}
                />
              ) : null}
            </div>
          ))}
        </div>
      </div>

      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Foto anterior"
            onClick={onArrow(goPrev)}
            className={`absolute ${EDGE[edge][0]} top-1/2 z-10 flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-none border-none ${buttonClassName}`}
          >
            {prevIcon}
          </button>
          <button
            type="button"
            aria-label="Próxima foto"
            onClick={onArrow(goNext)}
            className={`absolute ${EDGE[edge][1]} top-1/2 z-10 flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-none border-none ${buttonClassName}`}
          >
            {nextIcon}
          </button>
          {showCounter && (
            <span className={counterClassName} aria-live="polite">
              {selected + 1} {counterSeparator} {count}
            </span>
          )}
        </>
      )}
    </div>
  );
}
