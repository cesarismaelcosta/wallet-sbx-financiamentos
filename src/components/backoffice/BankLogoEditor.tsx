/**
 * @fileoverview Backoffice — ajuste da logo do banco, com a prévia ao lado
 * @path src/components/backoffice/BankLogoEditor.tsx
 *
 * Uma imagem gera duas versões (src/lib/bank-logo.ts): Tela (400×400) e E-mail (96×96). Cada uma tem o
 * seu tamanho, borda e posição; a cor de fundo é a mesma. A prévia é o próprio desenho que vai para o bucket.
 * Borda = espaço entre o logo e a beirada, na cor de fundo (0 = até a beirada). Posição: arrastar a prévia ou as
 * setas do teclado. A prévia mostra o arquivo como ele é: Tela quadrada (o CSS das telas arredonda depois), E-mail com o
 * canto já arredondado.
 * Só apresentação: quem envia e salva é a tela Bancos.
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v106). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SliderCustomizado } from "@/features/financial-hub/components/shared/SliderCustomizado";
import { drawLogo, LOGO_VARIANT_KEYS, LOGO_VARIANTS, resetDraft, type LogoAdjust, type LogoDraft, type LogoVariant } from "@/lib/bank-logo";

const LIMIT = 50;
/** Limita a posição do logo entre -50 e 50 (% do lado do quadrado; 0 = centro), ao arrastar ou usar as setas. */
const clamp = (value: number) => Math.max(-LIMIT, Math.min(LIMIT, value));
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Um controle deslizante, com o nome à esquerda e o valor em % à direita. Serve para "Tamanho do logo" e "Borda". */
function Adjust({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <div className="space-y-1">
      <Label className="flex justify-between text-[11px] text-foreground">
        <span>{label}</span>
        <span className="text-muted-foreground">{value}%</span>
      </Label>
      <SliderCustomizado value={value} min={min} max={max} step={1} onValueChange={onChange} />
    </div>
  );
}

/**
 * Quadro de uma versão da logo (Tela ou E-mail): os controles de tamanho e borda e a prévia ao lado.
 * A prévia usa `drawLogo`, o mesmo desenho do arquivo enviado; por isso o que se vê é o que será salvo.
 * Para mover o logo: arrastar na prévia ou, com ela selecionada, as setas do teclado (1% por toque).
 * Não guarda o ajuste: devolve o novo valor em `onChange`.
 */
function VariantEditor({ draft, variant, onChange }: { draft: LogoDraft; variant: LogoVariant; onChange: (adjust: LogoAdjust) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ x: number; y: number; from: LogoAdjust } | null>(null);
  const { label, dimensions } = LOGO_VARIANTS[variant];
  const adjust = draft.adjust[variant];

  useEffect(() => {
    if (canvasRef.current) drawLogo(canvasRef.current, draft, variant);
  }, [draft, variant]);

  function handleMove(e: PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const side = e.currentTarget.getBoundingClientRect().width || 1;
    onChange({
      ...adjust,
      x: clamp(drag.from.x + ((e.clientX - drag.x) / side) * 100),
      y: clamp(drag.from.y + ((e.clientY - drag.y) / side) * 100),
    });
  }

  function handleKey(e: KeyboardEvent<HTMLCanvasElement>) {
    const step = ARROWS[e.key];
    if (!step) return;
    e.preventDefault();
    onChange({ ...adjust, x: clamp(adjust.x + step[0]), y: clamp(adjust.y + step[1]) });
  }

  return (
    <div className="flex items-center gap-4 border border-border p-3">
      <div className="min-w-0 flex-1 space-y-3">
        <p className="text-xs font-medium text-foreground">
          {label} <span className="font-normal text-muted-foreground">({dimensions})</span>
        </p>
        <Adjust label="Tamanho do logo" min={20} max={300} value={adjust.size} onChange={(size) => onChange({ ...adjust, size })} />
        <Adjust label="Borda" min={0} max={35} value={adjust.border} onChange={(border) => onChange({ ...adjust, border })} />
      </div>
      <div className="flex h-40 w-40 shrink-0 items-center justify-center">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Prévia: ${label}. Use as setas para mover o logo.`}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = { x: e.clientX, y: e.clientY, from: adjust };
          }}
          onPointerMove={handleMove}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
          onKeyDown={handleKey}
          className={`${variant === "screen" ? "h-40 w-40" : "h-24 w-24"} cursor-move touch-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-foreground`}
        />
      </div>
    </div>
  );
}

/**
 * Editor de logo do cadastro de Bancos: cor de fundo, "Desfazer ajustes" e um quadro para cada versão.
 * A cor de fundo vale para as duas versões; tamanho, borda e posição são de cada uma.
 * Escolher uma cor desliga `extend`: a borda deixa de continuar a imagem e passa a usar a cor.
 * Só edita o rascunho (`draft`); quem gera os arquivos e salva é a tela de Bancos.
 */
export function BankLogoEditor({ draft, onChange }: { draft: LogoDraft; onChange: (draft: LogoDraft) => void }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Label htmlFor="bank-logo-background" className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            id="bank-logo-background"
            type="color"
            value={draft.background}
            onChange={(e) => onChange({ ...draft, background: e.target.value, extend: false })}
            className="h-7 w-10 cursor-pointer border border-border bg-transparent p-0.5"
          />
          Cor de fundo
        </Label>
        <Button type="button" variant="ghost" size="sm" className="h-8 rounded-none px-2 text-xs text-foreground" onClick={() => onChange(resetDraft(draft))}>
          <RotateCcw className="mr-1 h-3.5 w-3.5" /> Desfazer ajustes
        </Button>
      </div>
      {LOGO_VARIANT_KEYS.map((variant) => (
        <VariantEditor
          key={variant}
          variant={variant}
          draft={draft}
          onChange={(adjust) => onChange({ ...draft, adjust: { ...draft.adjust, [variant]: adjust } })}
        />
      ))}
      <p className="text-[11px] text-muted-foreground">
        Arraste a imagem para mudar a posição. A borda é a folga em volta do logo: ela continua o
        fundo da imagem ou usa a cor que você escolher. Cantos brancos são preenchidos sozinhos.
      </p>
    </div>
  );
}
