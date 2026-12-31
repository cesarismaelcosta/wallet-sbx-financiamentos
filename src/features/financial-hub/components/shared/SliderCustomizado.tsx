/**
 * @fileoverview Componente: SliderCustomizado
 * @path src/features/financial-hub/components/shared/SliderCustomizado.tsx
 * * PROPÓSITO:
 * Slider de alta performance para formulários de simulação.
 * * FIX:
 * Implementação de 'onValueCommit' para prevenir Race Conditions (o slider voltar
 * ao início durante o arrasto). A atualização do estado global agora ocorre
 * apenas após a finalização do movimento (soltar o clique).
 * * VISUAL (padrão design system):
 * Thumb circular com borda em gradiente accent e trilho preenchido com o
 * gradiente accent, alinhado ao slider de referência do design system
 * (sbx-design-system-9f1c03/components/ui/slider.tsx). O valor bruto (usado
 * apenas no controle de percentual, ex: "Entrada") aparece como um badge
 * flutuante em gradiente azul acima do manípulo, só enquanto o usuário está
 * arrastando o slider — some ao soltar.
 *
 * Usado por: etapas de simulação de imóveis, simulação, veículos, auto-equity e home-equity, e pelo BankLogoEditor
 * do backoffice.
 *
 * Histórico:
 * - 29/12/2026: `percent`: balão com o percentual também em controle de valor (R$); balão mais baixo e perto da bolinha, para
 *   não cobrir o valor do campo (v178).
 * - 25/12/2026: caminho do arquivo e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import { useState } from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";

interface SliderCustomizadoProps {
  value: number | null | undefined;
  onValueChange?: (value: number) => void;
  onValueCommit?: (value: number) => void;
  min?: number | null;
  max?: number | null;
  step?: number;
  isCurrency?: boolean;
  disabled?: boolean;
  active?: boolean;
  /** Percentual do balão num controle de valor (R$), ex.: 80 = 80% do imóvel. Sem ele, o controle de valor não tem balão. Só exibição. */
  percent?: number;
}

export const SliderCustomizado = ({
  value,
  onValueChange,
  onValueCommit, // Novo evento para persistência final
  min,
  max,
  step,
  isCurrency = false,
  disabled = false,
  active = false, // Controle externo: força a exibição do badge (ex: input em foco)
  percent,
}: SliderCustomizadoProps) => {
  // SEGURANÇA: Garantimos que o valor seja tratado como 0 se for undefined/null
  const safeValue = value ?? 0;
  const [isDragging, setIsDragging] = useState(false);

  const displayValue = `${Math.round(percent ?? safeValue)}%`;

  // Badge de valor: só faz sentido no controle percentual (Entrada), ou no de valor que informa `percent`, e só
  // enquanto o slider está sendo arrastado OU o controle externo (ex: input
  // de texto da Entrada em foco/edição) pede para aparecer.
  const showBadge = !isCurrency || percent !== undefined;
  const showBadgeNow = isDragging || active;

  return (
    <SliderPrimitive.Root
      className="relative flex w-full touch-none select-none items-center h-6 data-[disabled]:opacity-50 data-[disabled]:grayscale data-[disabled]:cursor-not-allowed"
      value={[safeValue]}
      disabled={disabled}
      onPointerDown={() => setIsDragging(true)}
      onPointerUp={() => setIsDragging(false)}
      onPointerCancel={() => setIsDragging(false)}
      // Visual: Atualiza o estado local do componente pai de forma fluida
      onValueChange={(v) => onValueChange?.(v[0])}
      // Dados: Atualiza o estado global (Provider) apenas ao soltar o clique
      onValueCommit={(v) => {
        onValueCommit?.(v[0]);
        setIsDragging(false);
      }}
      min={min || 0}
      max={max || 100}
      step={step}
    >
      <SliderPrimitive.Track className="relative h-2 w-full grow overflow-hidden rounded-full bg-secondary">
        <SliderPrimitive.Range className="absolute h-full fill-gradient" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="relative block h-5 w-5 rounded-full border-2 border-transparent border-gradient bg-background shadow-sm ring-offset-background transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-110 disabled:pointer-events-none disabled:opacity-50">
        {showBadge && (
          <span
            className={`pointer-events-none absolute bottom-full mb-0.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full fill-gradient px-2 text-[10px] leading-[15px] font-bold shadow-sm transition-opacity duration-150 ${
              showBadgeNow ? "opacity-100" : "opacity-0"
            }`}
          >
            {displayValue}
          </span>
        )}
      </SliderPrimitive.Thumb>
    </SliderPrimitive.Root>
  );
};
