/**
 * @fileoverview Dropdown de filtro da vitrine (ícone, valor escolhido e seta; lista abaixo)
 * @path src/features/financial-hub/components/shared/DesktopDropdown.tsx
 *
 * Tirado de `src/routes/produtos.ofertas.lazy.tsx` sem mudança de código, para ser usado também
 * nos filtros do módulo Screening (Busca, Ordem, Prazo).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { useEffect, useRef, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";

// =========================================================================
// [COMPONENTE DROPDOWN DESKTOP - SBX DESIGN SYSTEM]
// =========================================================================
/** Opção dos menus de filtro. `disabled` + `hint`: opção visível, mas sem clique. */
export interface FilterOption {
  label: string;
  value: string;
  disabled?: boolean;
  hint?: string;
}

export interface DesktopDropdownProps {
  icon?: LucideIcon;
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  align?: "left" | "right";
}

export function DesktopDropdown({ icon: Icon, label, value, options, onChange, align = "left" }: DesktopDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const displayLabel = options.find((o) => o.value === value)?.label || label;

  return (
    <div className="relative" ref={ref}>
      <div
        className="flex items-center justify-between gap-2 px-3.5 py-2 border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 min-w-[160px] rounded-none shadow-xs cursor-pointer transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-2">
          {Icon && <Icon size={14} className="text-neutral-500" />}
          <span className="text-xs font-medium select-none">{displayLabel}</span>
        </div>
        <ChevronDown size={14} className={`text-neutral-500 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
      </div>

      {isOpen && (
        <div
          className={`absolute top-[calc(100%+4px)] ${
            align === "right" ? "right-0" : "left-0"
          } min-w-full w-max max-h-[60vh] overflow-y-auto bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-none shadow-md py-1 z-50`}
        >
          {options.map((opt) => (
            <div
              key={opt.value}
              aria-disabled={opt.disabled || undefined}
              className={`px-3.5 py-2 text-xs transition-colors ${
                opt.disabled
                  ? "flex items-center justify-between gap-4 cursor-not-allowed text-neutral-400 dark:text-neutral-600"
                  : value === opt.value
                    ? "cursor-pointer bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-semibold"
                    : "cursor-pointer text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              }`}
              onClick={() => {
                if (opt.disabled) return;
                onChange(opt.value);
                setIsOpen(false);
              }}
            >
              {opt.label}
              {opt.disabled && opt.hint && <span className="text-[11px] font-normal">{opt.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
