/**
 * @fileoverview Step 1 — Seu imóvel (Home Equity · FlowCredi)
 * @path src/features/financial-hub/components/products/credit/home-equity/steps/Step1Property.tsx
 *
 * Dados do imóvel em garantia, informados pelo cliente (não há oferta da Superbid):
 * tipo, CEP (obrigatório desde 21/12/2026: o banco Bari recusa sem ele), estado, cidade, valor de
 * mercado, se está quitado e o saldo devedor.
 * O CEP completo preenche estado e cidade (src/services/viacep.ts), que ficam travados: para mudar,
 * o cliente troca o CEP. Durante a consulta (até 5 s) todos os campos ficam bloqueados, com o ícone
 * girando no CEP. Só com CEP não encontrado ou ViaCEP fora os dois campos abrem para escolha
 * (cidades do IBGE) [22/12/2026].
 * Foco: tipo → CEP → valor (CEP encontrado) ou estado → cidade → valor (escolha manual) [22/12/2026].
 * "Não sei o CEP" abre o painel lateral de busca pelo endereço (CepSearchSheet) [22/12/2026].
 * Ficam em `data.flowInputs` (enviados inteiros nas chamadas ao gateway).
 * A linha "Crédito de até…" tem o espaço reservado desde o início: a caixa não cresce quando ela aparece.
 * Conferido em `src/test/home-equity-imovel.test.tsx`.
 *
 * Histórico:
 * - 27/12/2026: espaço reservado para a linha "Crédito de até…"; comentário nas funções que não tinham.
 */

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { useWizard } from "@/features/financial-hub/components/shared/WizardProvider";
import { FlowInputs, FlowWizardData } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { fetchLocationByCep } from "@/services/viacep";
import { CepSearchSheet } from "../CepSearchSheet";
import { CityInput } from "../CityInput";
import { useFocusNext } from "../useFocusNext";
import { PROPERTY_TYPES, UF_LIST, inputClass, labelClass, selectItemClass, digitsToMoney, maxCreditOf, loanPctOf } from "../home-equity.types";

/** Situação da busca do estado e da cidade pelo CEP. */
type Lookup = "idle" | "loading" | "found" | "not_found" | "error";

/** Aviso embaixo do CEP em cada situação da busca. */
const LOOKUP_TEXT: Record<Lookup, string> = {
  idle: "",
  loading: "Buscando estado e cidade...",
  found: "",
  not_found: "CEP não encontrado. Confira o número ou escolha o estado e a cidade.",
  error: "Não foi possível buscar o CEP. Escolha o estado e a cidade.",
};

/** Etapa "Seu imóvel": dados do imóvel em garantia e o crédito máximo. */
export function Step1Property() {
  const { state, update } = useWizard<FlowWizardData>();
  const data = state?.data ?? {};
  const rules = data.rules ?? {};
  // Limite pelo tipo (loan_percentage_by_type; senão o geral), como o servidor (item 72)
  const blocked: string[] = rules.blocked_property_types ?? [];
  const saved: Partial<FlowInputs> = data.flowInputs ?? {};

  const [type, setType] = useState<string>(saved.property_type ?? "");
  const [uf, setUf] = useState<string>(saved.property_state ?? "");
  const [city, setCity] = useState<string>(saved.property_city ?? "");
  const [zip, setZip] = useState<string>(saved.property_zip ?? ""); // só dígitos
  const [value, setValue] = useState<number>(saved.property_value ?? 0);
  const [paid, setPaid] = useState<boolean | null>(saved.property_paid ?? null);
  const [balance, setBalance] = useState<number>(saved.outstanding_balance ?? 0);

  const [searchOpen, setSearchOpen] = useState(false); // painel "Não sei o CEP"
  const [lookup, setLookup] = useState<Lookup>("idle");
  const zipInputRef = useRef<HTMLInputElement>(null);
  const stateRef = useRef<HTMLButtonElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const searchLinkRef = useRef<HTMLButtonElement>(null); // "Não sei o CEP"
  const afterType = useFocusNext();
  const afterState = useFocusNext();
  const zipRef = useRef(zip); // CEP atual: resposta de um CEP já trocado é ignorada
  const searching = lookup === "loading"; // consulta em andamento: tela toda bloqueada
  const locationOpen = lookup === "not_found" || lookup === "error"; // escolha manual só sem resposta do CEP

  /** Busca estado e cidade do CEP. Sem resposta, mantém os valores atuais e abre os campos. */
  const searchZip = (cep: string) => {
    setLookup("loading");
    fetchLocationByCep(cep)
      .then((loc) => {
        if (zipRef.current !== cep) return;
        if (loc) {
          setUf(loc.uf);
          setCity(loc.city);
        }
        setLookup(loc ? "found" : "not_found");
      })
      .catch(() => {
        if (zipRef.current === cep) setLookup("error");
      });
  };

  // Volta para a etapa com CEP salvo: refaz a busca (em memória) para saber se os campos travam ou abrem
  useEffect(() => {
    if (zipRef.current.length === 8) searchZip(zipRef.current);
  }, []);

  // Terminou a busca do CEP digitado: vai para o próximo campo (só se o cliente ainda está no CEP)
  useEffect(() => {
    if (!zipInputRef.current || document.activeElement !== zipInputRef.current) return;
    if (lookup === "found") valueRef.current?.focus();
    if (lookup === "not_found" || lookup === "error") stateRef.current?.focus();
  }, [lookup]);

  /** CEP digitado: guarda só os dígitos, limpa estado e cidade e busca quando tem os 8. */
  const handleZip = (raw: string) => {
    const next = raw.replace(/\D/g, "").slice(0, 8);
    if (next === zipRef.current) return;
    zipRef.current = next;
    setZip(next);
    // CEP mudou: o estado e a cidade do CEP anterior não valem mais
    setUf("");
    setCity("");
    if (next.length === 8) searchZip(next);
    else setLookup("idle");
  };

  // CEP escolhido no painel: busca sempre, mesmo se for o CEP já digitado (ex.: a busca anterior falhou)
  const handlePicked = (cep: string) => {
    zipRef.current = "";
    handleZip(cep);
  };

  /** Estado escolhido na mão: limpa a cidade e leva o foco para ela. */
  const handleUf = (v: string) => {
    if (!v || v === uf) return;
    setCity("");
    setUf(v);
    afterState.focusNext(cityRef);
  };

  const maxPct = loanPctOf(type, rules);
  const maxCredit = maxCreditOf(value, paid ? 0 : balance, maxPct);
  const valid =
    !searching && !!type && !!uf && city.trim().length >= 2 && zip.length === 8 && value > 0 && paid !== null && (paid || balance >= 0) && maxCredit > 0;

  /** Guarda os dados do imóvel e vai para a próxima etapa. */
  const handleContinue = () => {
    if (!valid) return;
    update({
      meta: { ...state.meta, step: Number(state.meta?.step ?? 1) + 1 },
      data: {
        ...data,
        flowProduct: "home_equity",
        flowInputs: {
          ...saved,
          property_type: type,
          property_state: uf,
          property_city: city.trim().replace(/\s+/g, " "),
          property_zip: zip,
          property_value: value,
          property_paid: paid === true,
          outstanding_balance: paid ? 0 : balance,
        },
      },
    });
  };

  return (
    <div className="w-full space-y-8 animate-in fade-in duration-500">
      <div className="bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-none p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 sm:gap-x-6 gap-y-3">
          {/* Tipo */}
          <div className="space-y-1">
            <Label className={labelClass}>Tipo do imóvel</Label>
            <Select
              value={type}
              onValueChange={(v) => {
                setType(v);
                if (zip.length < 8) afterType.focusNext(zipInputRef);
              }}
              disabled={searching}
            >
              <SelectTrigger className={inputClass}>
                <SelectValue placeholder="Selecione o tipo" />
              </SelectTrigger>
              <SelectContent onCloseAutoFocus={afterType.onCloseAutoFocus} className="rounded-none border-neutral-200 dark:border-neutral-800">
                {PROPERTY_TYPES.filter((t) => !blocked.includes(t)).map((t) => (
                  <SelectItem key={t} value={t} className={selectItemClass}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* CEP: preenche estado e cidade (mesma máscara do CEP do Car Equity) */}
          <div className="space-y-1">
            <div className="relative mb-0">
              <Label htmlFor="he-zip" className={labelClass}>
                CEP do imóvel
              </Label>
              <button
                ref={searchLinkRef}
                type="button"
                onClick={() => setSearchOpen(true)}
                disabled={searching}
                className="absolute right-0 bottom-1 text-[11px] leading-none font-medium text-neutral-900 dark:text-neutral-100 underline underline-offset-2 hover:text-neutral-700 dark:hover:text-neutral-300 transition-colors disabled:opacity-50"
              >
                Não sei o CEP
              </button>
            </div>
            <div className="relative">
              <Input
                id="he-zip"
                ref={zipInputRef}
                autoComplete="off"
                inputMode="numeric"
                placeholder="00000-000"
                value={zip.length > 5 ? `${zip.slice(0, 5)}-${zip.slice(5)}` : zip}
                onChange={(e) => handleZip(e.target.value)}
                readOnly={searching} // readOnly (e não disabled) para o cliente não perder o foco
                aria-busy={searching}
                aria-describedby="he-zip-status"
                className={`${inputClass} ${searching ? "opacity-50 cursor-not-allowed" : ""}`}
              />
              {searching && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-[#2246A7] dark:text-blue-400" />}
              {/* Durante a consulta o texto é só para leitor de tela: a tela não se mexe */}
              <p
                id="he-zip-status"
                role="status"
                className={searching ? "sr-only" : "mt-1 text-[11px] text-neutral-500 dark:text-neutral-400 empty:hidden"}
              >
                {LOOKUP_TEXT[lookup]}
              </p>
            </div>
          </div>

          {/* Estado (preenchido pelo CEP; abre só sem resposta do CEP) */}
          <div className="space-y-1">
            <Label className={labelClass}>Estado do imóvel</Label>
            <Select value={uf} onValueChange={handleUf} disabled={!locationOpen}>
              <SelectTrigger ref={stateRef} className={inputClass}>
                <SelectValue placeholder={locationOpen ? "Selecione o estado" : "Preenchido pelo CEP"} />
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

          {/* Cidade (preenchida pelo CEP; abre só sem resposta do CEP, com a lista do IBGE) */}
          <div className="space-y-1">
            <Label htmlFor="he-city" className={labelClass}>
              Cidade do imóvel
            </Label>
            <CityInput
              uf={uf}
              value={city}
              onChange={setCity}
              onPick={() => valueRef.current?.focus()}
              inputRef={cityRef}
              className={inputClass}
              disabled={!locationOpen}
              emptyPlaceholder={locationOpen ? undefined : "Preenchido pelo CEP"}
            />
          </div>

          {/* Valor */}
          <div className="space-y-1">
            <Label htmlFor="he-value" className={labelClass}>
              Valor de mercado do imóvel
            </Label>
            <Input
              id="he-value"
              ref={valueRef}
              autoComplete="off"
              inputMode="numeric"
              placeholder="R$ 0,00"
              value={value ? BRL(value) : ""}
              onChange={(e) => setValue(digitsToMoney(e.target.value))}
              disabled={searching}
              className={inputClass}
            />
          </div>

          {/* Quitado */}
          <div className="space-y-1">
            <Label className={labelClass}>O imóvel está quitado?</Label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: true, l: "Sim" },
                { v: false, l: "Não" },
              ].map((o) => (
                <button
                  key={o.l}
                  type="button"
                  onClick={() => setPaid(o.v)}
                  disabled={searching}
                  className={`h-10 border rounded-none text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    paid === o.v
                      ? "border-[#2246A7] bg-[#EEF3FC] text-[#2246A7] dark:bg-neutral-800 dark:text-blue-400"
                      : "border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700"
                  }`}
                >
                  {o.l}
                </button>
              ))}
            </div>
          </div>

          {/* Saldo devedor */}
          {paid === false && (
            <div className="space-y-1">
              <Label htmlFor="he-balance" className={labelClass}>
                Saldo devedor
              </Label>
              <Input
                id="he-balance"
                inputMode="numeric"
                placeholder="R$ 0,00"
                value={balance ? BRL(balance) : ""}
                onChange={(e) => setBalance(digitsToMoney(e.target.value))}
                disabled={searching}
                className={inputClass}
              />
            </div>
          )}
        </div>

        {/* Sempre na tela, para guardar o espaço do texto. Com saldo devedor o texto é maior: duas linhas no celular */}
        <p className={`text-[11px] text-neutral-500 dark:text-neutral-400 ${paid === false ? "min-h-[2lh] sm:min-h-[1lh]" : "min-h-[1lh]"}`}>
          {value > 0 &&
            paid !== null &&
            (maxCredit > 0 ? (
              <>
                Crédito de até <strong className="text-neutral-900 dark:text-neutral-100">{BRL(maxCredit)}</strong> · {maxPct}%
                do imóvel{paid ? "" : " menos o saldo devedor"}
              </>
            ) : (
              "O saldo devedor não permite crédito com este imóvel em garantia."
            ))}
        </p>
      </div>

      <Button
        type="button"
        onClick={handleContinue}
        disabled={!valid}
        className="w-full h-12 rounded-none text-white shadow-xs transition-all active:scale-[0.98] cta-gradient disabled:opacity-50"
      >
        Continuar
      </Button>

      <CepSearchSheet open={searchOpen} onOpenChange={setSearchOpen} onSelect={handlePicked} nextFieldRef={valueRef} returnRef={searchLinkRef} />
    </div>
  );
}
