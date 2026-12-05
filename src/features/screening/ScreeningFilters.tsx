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

import { useState, type ReactNode } from "react";
import { Filter, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";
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
 * Barra de filtros.
 * - Tela larga (lg+): `start` à esquerda (filtros ativos vindos dos cards), dropdowns da vitrine à
 *   direita (o último abre alinhado à direita, como "Ordenar") e `extra` no fim (ex.: Exibir).
 * - Celular/tela menor: padrão do backoffice — `start` em cima e um botão "Filtros" de largura total
 *   que abre o painel por baixo com cada filtro (rótulo + dropdown de largura total) e o `extra`.
 */
export function ScreeningFilterBar({ filters, extra, start }: { filters: ScreeningFilter[]; extra?: ReactNode; start?: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:gap-2">
      {start && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{start}</div>}

      {/* Celular: botão Filtros (backoffice) */}
      <div className="lg:hidden">
        <Button variant="outline" onClick={() => setMobileOpen(true)} className="h-11 w-full justify-start gap-2 rounded-none border-border bg-card text-foreground shadow-xs hover:border-primary hover:bg-primary hover:text-primary-foreground">
          <GradientIcon icon={Filter} size={16} /> Filtros
        </Button>
      </div>

      {/* Tela larga: dropdowns lado a lado */}
      <div className="hidden lg:ml-auto lg:flex lg:flex-wrap lg:items-center lg:justify-end lg:gap-2">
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

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="bottom" className="z-50 max-h-[85vh] overflow-y-auto rounded-none border-t border-border bg-card p-6">
          <SheetHeader className="mb-4 text-left">
            <SheetTitle className="text-lg font-bold text-foreground">Filtros</SheetTitle>
          </SheetHeader>
          <div className="flex w-full flex-col gap-4">
            {filters.map((filter) => (
              <div key={filter.key} className="w-full [&>div>div:first-child]:w-full">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{filter.label}</span>
                <DesktopDropdown icon={filter.icon} label={filter.label} value={filter.value} options={filter.options} onChange={filter.onChange} />
              </div>
            ))}
            {extra && <div className="flex items-center">{extra}</div>}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
