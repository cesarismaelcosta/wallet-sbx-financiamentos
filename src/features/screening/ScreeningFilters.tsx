/**
 * @fileoverview Screening — filtros no padrão da tela de ofertas (vitrine)
 * @path src/features/screening/ScreeningFilters.tsx
 *
 * Mesmos filtros de `produtos.ofertas.lazy.tsx`: `DesktopDropdown` (ícone, valor escolhido e seta;
 * a lista abre abaixo, com a opção escolhida em negrito). Lado a lado, alinhados à direita, e quebram
 * linha em tela estreita.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { DesktopDropdown, type FilterOption } from "@/features/financial-hub/components/shared/DesktopDropdown";

export type ScreeningFilter = {
  key: string;
  icon: LucideIcon;
  /** Texto quando nenhuma opção corresponde ao valor. */
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
};

/**
 * Filtros lado a lado (o último abre a lista alinhada à direita, como "Ordenar" na vitrine); `extra` vai
 * no fim (ex.: Exibir); `start` fica à esquerda na mesma linha quando cabe (ex.: filtro de evento ativo) e
 * desce para a linha de cima dos filtros em tela estreita/celular.
 */
export function ScreeningFilterBar({ filters, extra, start }: { filters: ScreeningFilter[]; extra?: ReactNode; start?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {start && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{start}</div>}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
      {filters.map((filter, i) => (
        <DesktopDropdown
          key={filter.key}
          icon={filter.icon}
          label={filter.label}
          value={filter.value}
          options={filter.options}
          onChange={filter.onChange}
          align={i === filters.length - 1 ? "right" : "left"}
        />
      ))}
      {extra}
      </div>
    </div>
  );
}
