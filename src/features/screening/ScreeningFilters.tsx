/**
 * @fileoverview Screening — barra de filtros no padrão do backoffice
 * @path src/features/screening/ScreeningFilters.tsx
 *
 * Mesmo desenho dos filtros do Monitor de Simulações (backoffice.simulations.lazy.tsx):
 * - tela larga: botões "Rótulo: valor" (ícone de filtro, seta, 40 px de altura, 175 px de largura)
 *   que abrem a lista de opções (Popover + Command);
 * - celular: um botão "Filtros" que abre o painel por baixo com os mesmos filtros (44 px de altura).
 * Cada filtro escolhe um valor só.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useState, type ReactNode } from "react";
import { ChevronDown, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { GradientIcon } from "@/design-system/sbx-design-system-9f1c03/components/ui/gradient-icon";

export type ScreeningFilterOption = { value: string; label: string };
export type ScreeningFilter = {
  key: string;
  /** Rótulo antes do valor ("Busca", "Ordem"). */
  label: string;
  value: string;
  options: ScreeningFilterOption[];
  onChange: (value: string) => void;
};

const BUTTON_HOVER = "hover:bg-primary hover:text-primary-foreground hover:border-primary";

/** Um filtro: botão "Rótulo: valor" com a lista de opções. */
function FilterPopover({ filter, mobile }: { filter: ScreeningFilter; mobile: boolean }) {
  const [open, setOpen] = useState(false);
  const current = filter.options.find((o) => o.value === filter.value)?.label ?? "—";
  return (
    <Popover open={open} onOpenChange={setOpen} modal={mobile}>
      <PopoverTrigger asChild>
        {mobile ? (
          <Button variant="outline" className={`h-11 w-full justify-between gap-2 rounded-none border-border bg-card text-foreground ${BUTTON_HOVER}`}>
            <span className="flex items-center gap-2 truncate">
              <Filter className="h-4 w-4 shrink-0 text-brand-accent" />
              {filter.label}: {current}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 text-brand-accent" />
          </Button>
        ) : (
          <Button variant="outline" size="sm" className={`h-10 w-[175px] justify-between gap-2 rounded-none border-border bg-card text-foreground shadow-xs transition-colors ${BUTTON_HOVER}`}>
            <span className="flex items-center gap-2 truncate">
              <Filter className="h-3.5 w-3.5 shrink-0 opacity-50" />
              <span className="truncate">{filter.label}: {current}</span>
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-40" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent className={`${mobile ? "w-[calc(100vw-3rem)]" : "w-56"} z-50 rounded-none border-border bg-card p-0 shadow-xs`} align="start">
        <Command className="bg-card">
          <CommandList className="max-h-56 overflow-y-auto">
            <CommandGroup>
              {filter.options.map((option) => {
                const selected = option.value === filter.value;
                return (
                  <CommandItem
                    key={option.value}
                    onSelect={() => { filter.onChange(option.value); setOpen(false); }}
                    className={`cursor-pointer rounded-none text-foreground hover:bg-accent ${selected ? "bg-muted font-medium" : ""}`}
                  >
                    <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-none border border-muted-foreground ${selected ? "border-foreground bg-foreground text-background" : "opacity-50"}`}>
                      {selected && "✓"}
                    </div>
                    {option.label}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Barra de filtros (topo do bloco da lista, fundo cinza, linha embaixo).
 * @param children Conteúdo à esquerda da barra na tela larga (ex.: abas), opcional.
 */
export function ScreeningFilterBar({ filters, children }: { filters: ScreeningFilter[]; children?: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="flex flex-col gap-3 border-b border-border bg-muted/50 p-4">
      <div className="lg:hidden">
        <Button variant="outline" onClick={() => setMobileOpen(true)} className={`h-11 w-full justify-start gap-2 rounded-none border-border bg-card text-foreground shadow-xs ${BUTTON_HOVER}`}>
          <GradientIcon icon={Filter} size={16} /> Filtros
        </Button>
      </div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        {children && <div className="min-w-0 lg:flex-1">{children}</div>}
        <div className="hidden lg:ml-auto lg:flex lg:items-center lg:gap-2">
          {filters.map((filter) => <FilterPopover key={filter.key} filter={filter} mobile={false} />)}
        </div>
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="bottom" className="z-50 max-h-[85vh] overflow-y-auto rounded-none border-t border-border bg-card p-6">
          <SheetHeader className="mb-4 text-left">
            <SheetTitle className="text-lg font-bold text-foreground">Filtros</SheetTitle>
          </SheetHeader>
          <div className="flex w-full flex-col gap-4">
            {filters.map((filter) => (
              <div key={filter.key} className="w-full">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{filter.label}</span>
                <FilterPopover filter={filter} mobile />
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
