/**
 * @fileoverview StepLayout - Container Estável de Etapas
 * @path src/features/financial-hub/components/shared/StepLayout.tsx
 * * * RESPONSABILIDADE:
 * 1. Estabilizar a altura mínima (min-h-[600px]) para o Passo 1.
 * 2. Aplicar a moldura visual (background, shadow, border-radius).
 * 3. [ESTRATÉGIA] Altura variável: cresce naturalmente no Passo 2.
 *
 * Hoje a moldura é só o fundo: sem sombra e sem borda.
 * Usado por: as 7 telas de jornada: cartão, simulação, veículos, imóveis, auto-equity, home-equity e seguro auto.
 *
 * Histórico:
 * - 25/12/2026: caminho do arquivo, altura mínima (600px) e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

import React from "react";

interface StepLayoutProps {
  children: React.ReactNode;
}

export function StepLayout({ children }: StepLayoutProps) {
  return (
    /* - min-h-[600px]: Mantém um tamanho decente no Passo 1.
       - h-auto: Permite que cresça para acomodar o Passo 2.
       - overflow-hidden: Mantém as bordas arredondadas.
    */
    <div className="w-full lg:col-span-2 bg-white dark:bg-neutral-950 min-h-[600px] h-auto overflow-hidden flex flex-col">
      {children}
    </div>
  );
}
