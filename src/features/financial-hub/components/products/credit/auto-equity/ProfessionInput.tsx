/**
 * @fileoverview Campo Profissão com sugestões (Car Equity)
 * @path src/features/financial-hub/components/products/credit/auto-equity/ProfessionInput.tsx
 *
 * Busca a lista ao abrir o passo (`fetchProfessions`) e sugere enquanto o cliente digita, no nome e nos sinônimos: quem
 * escreve "carreteiro" vê o motorista de caminhão, com o sinônimo embaixo. Vazio, mostra as que aparecem primeiro.
 * Aparecem todas as que combinam, com rolagem: "engenh" traz mais de 60, e continuar a digitar diminui a lista.
 * A lista só ajuda: quem não acha a sua continua com o que escreveu, e se ela não vier o campo é de texto comum. Por
 * isso nenhuma sugestão fica marcada sozinha, e o Enter só escolhe a que o cliente marcou com as setas.
 * Mesmo desenho do campo de cidade do Home Equity (`CityInput.tsx`), que mostra só 8.
 *
 * Histórico:
 * - 30/12/2026: criação (v209).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { fetchProfessions, suggestProfessions, type IndexedProfession } from "@/services/profession";

/** Tamanho máximo do texto: é o que vai para o parceiro. */
const MAX_LENGTH = 80;

/** Campo de texto com sugestões. `onChange` recebe o texto digitado ou o nome da profissão escolhida. */
export function ProfessionInput({
  id,
  value,
  onChange,
  className,
}: {
  id: string;
  value: string;
  onChange: (profession: string) => void;
  className?: string;
}) {
  const [professions, setProfessions] = useState<IndexedProfession[]>([]); // vazia = texto comum
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    let alive = true;
    fetchProfessions()
      .then((list) => alive && setProfessions(list))
      .catch(() => undefined); // sem a lista, o cliente escreve
    return () => {
      alive = false;
    };
  }, []);

  const suggestions = useMemo(() => (open ? suggestProfessions(professions, value) : []), [open, professions, value]);

  // Lista nova começa do alto; com as setas, a marcada fica sempre à vista
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [suggestions]);
  const move = (to: number) => {
    setActive(to);
    listRef.current?.children[to]?.scrollIntoView?.({ block: "nearest" });
  };

  const pick = (name: string) => {
    onChange(name.slice(0, MAX_LENGTH));
    setOpen(false);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={active >= 0 && suggestions.length > 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        maxLength={MAX_LENGTH}
        placeholder="Ex.: Engenheira"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setOpen(true);
          setActive(-1);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (suggestions.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            move(Math.min(active + 1, suggestions.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            move(Math.max(active - 1, -1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(suggestions[active].name);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className={className}
      />
      {suggestions.length > 0 && (
        <ul
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          className="absolute z-30 left-0 right-0 top-[calc(100%+2px)] max-h-60 overflow-y-auto bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-md rounded-none"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.name}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(s.name);
              }}
              onMouseEnter={() => setActive(i)}
              className={`px-3 py-2 text-sm cursor-pointer ${
                i === active
                  ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                  : "text-neutral-700 dark:text-neutral-300"
              }`}
            >
              {s.name}
              {s.synonym && <span className="block text-xs text-neutral-500 dark:text-neutral-400">{s.synonym}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
