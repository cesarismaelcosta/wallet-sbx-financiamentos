/**
 * @fileoverview Painel lateral "Não sei o CEP" (Home Equity)
 * @path src/features/financial-hub/components/products/credit/home-equity/CepSearchSheet.tsx
 *
 * O cliente informa estado, cidade e rua, e escolhe o CEP na lista (src/services/viacep.ts).
 * O número (opcional, no campo próprio ou junto da rua) filtra a lista na tela, sem nova busca.
 * Depois de toda busca aparece o link para a busca de CEP dos Correios (outra aba).
 * Foco: abre no estado → cidade → rua; depois da busca, no primeiro CEP. Escolheu um CEP: `nextFieldRef`;
 * fechou sem escolher: `returnRef`.
 * O CEP escolhido volta por `onSelect`; o endereço digitado fica só na tela (não é gravado).
 *
 * Histórico:
 * - 25/12/2026: comentários nas funções que não tinham (v110). Nada muda na tela.
 */

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CEP_SEARCH_LIMIT, cleanStreet, filterByNumber, numberInStreet, searchCepByAddress, type CepAddress } from "@/services/viacep";
import { CityInput } from "./CityInput";
import { useFocusNext } from "./useFocusNext";
import { UF_LIST, inputClass, labelClass, selectItemClass } from "./home-equity.types";

const CORREIOS_URL = "https://buscacepinter.correios.com.br/app/endereco/index.php";

interface CepSearchSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (cep: string) => void; // só dígitos (8)
  nextFieldRef: RefObject<HTMLInputElement | null>; // campo que recebe o foco depois da escolha
  returnRef: RefObject<HTMLElement | null>; // quem abriu o painel
}

/**
 * Painel "Não sei o CEP", aberto na etapa "Seu imóvel" (Step1Property.tsx).
 * Só busca com estado, cidade e rua preenchidos (cidade e rua com 3 letras ou mais). Mudou o endereço, a lista some.
 * Se nenhum CEP da lista atender o número informado, avisa e mostra todos, para o cliente não ficar sem opção.
 */
export function CepSearchSheet({ open, onOpenChange, onSelect, nextFieldRef, returnRef }: CepSearchSheetProps) {
  const [uf, setUf] = useState("");
  const [city, setCity] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState(""); // só dígitos
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [results, setResults] = useState<CepAddress[] | null>(null); // null = ainda não buscou
  const picked = useRef(false); // fechou por ter escolhido um CEP
  const stateRef = useRef<HTMLButtonElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const streetRef = useRef<HTMLInputElement>(null);
  const firstResultRef = useRef<HTMLButtonElement>(null);
  const afterState = useFocusNext();
  const searchId = useRef(0); // resposta de uma busca já trocada é ignorada

  const valid = !!uf && city.trim().length >= 3 && cleanStreet(street).length >= 3;

  const houseNumber = number ? Number(number) : numberInStreet(street);
  const matches = results && houseNumber ? filterByNumber(results, houseNumber) : results;
  const noMatch = !!results?.length && matches?.length === 0; // número fora de todas as faixas: mostra a lista toda
  const shown = (noMatch ? results : matches) ?? [];

  const statusText = () => {
    if (failed) return "Não foi possível buscar agora. Tente novamente em instantes.";
    if (!results) return "";
    if (!results.length) return "Nenhum CEP encontrado. Confira a cidade e escreva o nome da rua por completo, sem abreviar.";
    if (noMatch && results.length >= CEP_SEARCH_LIMIT)
      return `Esta rua tem muitos CEPs e o do número ${houseNumber} não veio na busca. Consulte o site dos Correios, no fim da lista.`;
    if (noMatch) return `Nenhum CEP desta lista atende o número ${houseNumber}. Confira o número ou escolha entre todos os encontrados.`;
    if (!houseNumber && results.length >= CEP_SEARCH_LIMIT)
      return `Mostrando os primeiros ${CEP_SEARCH_LIMIT} CEPs. Informe o número para filtrar.`;
    return "Escolha o CEP do imóvel. Confira a rua, o bairro e a numeração.";
  };

  // Mudou o endereço: o resultado anterior não vale mais
  const clearResults = () => {
    searchId.current += 1;
    setLoading(false);
    setFailed(false);
    setResults(null);
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || loading) return;
    clearResults();
    const id = searchId.current;
    setLoading(true);
    try {
      const list = await searchCepByAddress(uf, city, street);
      if (id === searchId.current) setResults(list);
    } catch {
      if (id === searchId.current) setFailed(true);
    } finally {
      if (id === searchId.current) setLoading(false);
    }
  };

  // Chegou a lista: foco no primeiro CEP (o filtro por número não mexe no foco)
  useEffect(() => {
    if (results?.length) firstResultRef.current?.focus();
  }, [results]);

  const choose = (cep: string) => {
    picked.current = true;
    onSelect(cep);
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          stateRef.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          (picked.current ? nextFieldRef : returnRef).current?.focus();
          picked.current = false;
        }}
        className="w-full sm:max-w-md p-0 gap-0 rounded-none bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 flex flex-col"
      >
        <SheetHeader className="px-5 sm:px-7 py-5 border-b border-neutral-200 dark:border-neutral-800 text-left">
          <SheetTitle className="pr-8 text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-100">Buscar CEP</SheetTitle>
          <SheetDescription className="text-xs text-neutral-500 dark:text-neutral-400">
            Informe o endereço do imóvel e escolha o CEP na lista.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto overflow-x-hidden px-5 sm:px-7 py-5 space-y-5">
          <form onSubmit={handleSearch} className="space-y-3">
            <div className="space-y-1">
              <Label className={labelClass}>Estado</Label>
              <Select
                value={uf}
                onValueChange={(v) => {
                  if (!v || v === uf) return;
                  setUf(v);
                  setCity("");
                  setStreet("");
                  setNumber("");
                  afterState.focusNext(cityRef);
                  clearResults();
                }}
              >
                <SelectTrigger ref={stateRef} className={inputClass} aria-label="Estado">
                  <SelectValue placeholder="Selecione o estado" />
                </SelectTrigger>
                <SelectContent
                  onCloseAutoFocus={afterState.onCloseAutoFocus}
                  className="rounded-none border-neutral-200 dark:border-neutral-800 max-h-72"
                >
                  {UF_LIST.map((u) => (
                    <SelectItem key={u} value={u} className={selectItemClass}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="cep-city" className={labelClass}>
                Cidade
              </Label>
              <CityInput
                id="cep-city"
                inputRef={cityRef}
                onPick={() => streetRef.current?.focus()}
                uf={uf}
                value={city}
                onChange={(v) => {
                  setCity(v);
                  clearResults();
                }}
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <div className="space-y-1">
                <Label htmlFor="cep-street" className={labelClass}>
                  Rua ou avenida
                </Label>
                <Input
                  id="cep-street"
                  ref={streetRef}
                  autoComplete="off"
                  maxLength={120}
                  placeholder="Ex.: Avenida Paulista"
                  value={street}
                  onChange={(e) => {
                    setStreet(e.target.value);
                    clearResults();
                  }}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cep-number" className={labelClass}>
                  Número
                </Label>
                <Input
                  id="cep-number"
                  autoComplete="off"
                  inputMode="numeric"
                  placeholder="Opcional"
                  value={number}
                  onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className={inputClass}
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={!valid} // durante a busca o handler ignora o clique; desabilitar perderia o foco
              aria-busy={loading}
              className="w-full h-12 rounded-none text-white shadow-xs transition-all active:scale-[0.98] cta-gradient disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Buscando...
                </>
              ) : (
                "Buscar"
              )}
            </Button>
          </form>

          <div role="status" className="text-xs text-neutral-500 dark:text-neutral-400 empty:hidden">
            {statusText()}
          </div>

          {shown.length > 0 && (
            <ul className="border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-200 dark:divide-neutral-800">
              {shown.map((a, i) => (
                <li key={a.cep}>
                  <button
                    ref={i === 0 ? firstResultRef : undefined}
                    type="button"
                    onClick={() => choose(a.cep)}
                    className="w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                        {a.street || "CEP único da cidade"}
                      </span>
                      <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">
                        {[a.complement, a.district, `${a.city}/${a.uf}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-[#2246A7] dark:text-blue-400">
                      {a.cep.slice(0, 5)}-{a.cep.slice(5)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {(failed || results) && (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {shown.length > 0 && "Não achou o seu CEP? "}
              <a
                href={CORREIOS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100 underline underline-offset-2 hover:text-neutral-700 dark:hover:text-neutral-300 transition-colors"
              >
                Consultar no site dos Correios <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">(abre em outra aba)</span>
              </a>
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
