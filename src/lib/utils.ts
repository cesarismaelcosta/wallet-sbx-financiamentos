/**
 * @fileoverview cn — junta classes do Tailwind
 * @path src/lib/utils.ts
 *
 * Aceita classes condicionais e, quando duas mudam a mesma coisa, vale a última (ex.: `cn("p-2", "p-4")` fica `p-4`).
 * É o que permite a uma tela trocar o estilo padrão de um componente pelo `className`.
 *
 * Usado por: componentes de `src/components/ui`, do design system e das telas.
 *
 * Histórico:
 * - 25/12/2026: cabeçalho do arquivo (v114). Nada muda no funcionamento.
 */

import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
