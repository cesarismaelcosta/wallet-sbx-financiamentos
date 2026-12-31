/**
 * @fileoverview Step 3 — Seu crédito (Car Equity · FlowCredi)
 * @path src/features/financial-hub/components/products/credit/auto-equity/steps/Step3Credit.tsx
 *
 * Saldo devedor e banco do financiamento (veículo não quitado, informado no Step 1), valor do
 * crédito (até rules.max_loan_percentage % do veículo menos o saldo devedor, a partir de
 * rules.min_loan_amount), parcelas (até rules.max_term_months e, com rules.max_age_at_term_end_months,
 * pela idade) e motivo. Ficam em `data.flowInputs`.
 * Etapa de ofertas (rules.show_offers_step, offersStepOn) [21/12/2026]:
 * - ligada (padrão): "Consultar condições" chama o gateway (step EXECUTE_SIMULATION, simulador CGA da FlowCredi)
 *   e avança para "Ofertas" (FlowOffersStep), como no home equity;
 * - desligada: "Continuar" guarda os dados e avança para "Seus dados", sem simulação
 *   (os dados seguem no envio do processo).
 *
 * Histórico:
 * - 29/12/2026: percentual do veículo no valor do crédito; a espera começa em "Consultando condições..." (v178).
 * - 28/12/2026: passo 3, depois da renda, que passa a ir na simulação; era o 2 (`Step2Credit.tsx`) (v172).
 * - 28/12/2026: botão "Consultar condições", no lugar de "Simular crédito" (v169).
 * - 28/12/2026: etapa de ofertas ligada por padrão (v167).
 */

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SliderCustomizado } from "@/features/financial-hub/components/shared/SliderCustomizado";
import { BRL } from "@/features/financial-hub/components/shared/formatters";
import { useWizard } from "@/features/financial-hub/components/shared/WizardProvider";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { callSimulation } from "@/features/financial-hub/core/services/gateway";
import { useSafeCall } from "@/features/financial-hub/core/hooks/useSafeCall";
import { percentOf, FlowInputs, FlowWizardData, FlowConsult } from "@/features/financial-hub/components/shared/flowcredi/flowcredi.types";
import { PURPOSES, OUTSTANDING_BANKS, OTHER_BANK, inputClass, labelClass, selectItemClass, digitsToMoney, maxCreditOf, creditLimits, offersStepOn } from "../auto-equity.types";

/** Passo do crédito: valor, parcelas e motivo; simula (com a etapa de ofertas) ou só avança. */
export function Step3Credit() {
  const { state, update, back } = useWizard<FlowWizardData>();
  const { execute } = useSafeCall();
  const data = state?.data ?? {};
  const saved: Partial<FlowInputs> = data.flowInputs ?? {};
  // Limites da rota (rules): % do veículo, crédito mínimo e prazo máximo
  const { maxPct, minCredit: MIN_CREDIT, terms: ruleTerms } = creditLimits(data.rules);
  // Prazo pela idade: o contrato termina até rules.max_age_at_term_end_months (sem a chave, sem limite).
  // O servidor confere igual.
  const birth = data.birth_date ? new Date(`${String(data.birth_date).slice(0, 10)}T00:00:00Z`) : null;
  const today = new Date();
  const ageMonths =
    birth && !isNaN(birth.getTime())
      ? (today.getUTCFullYear() - birth.getUTCFullYear()) * 12 +
        (today.getUTCMonth() - birth.getUTCMonth()) -
        (today.getUTCDate() < birth.getUTCDate() ? 1 : 0)
      : 0;
  const ageLimit = Number(data.rules?.max_age_at_term_end_months ?? 0);
  const TERMS = ageLimit > 0 ? ruleTerms.filter((t) => t <= ageLimit - ageMonths) : ruleTerms;
  const vehicleValue = saved.vehicle_value ?? 0;
  const paid = saved.vehicle_paid === true;
  const [balanceInput, setBalanceInput] = useState<number>(saved.outstanding_balance ?? 0);
  // Banco do financiamento: da lista ou, em "Outros", digitado pelo cliente
  const savedBank = saved.outstanding_bank ?? "";
  const savedIsListed = !savedBank || OUTSTANDING_BANKS.includes(savedBank);
  const [bank, setBank] = useState<string>(savedIsListed ? savedBank : OTHER_BANK);
  const [otherBank, setOtherBank] = useState<string>(savedIsListed ? "" : savedBank);
  const bankName = bank === OTHER_BANK ? otherBank.trim().replace(/\s+/g, " ") : bank;
  const balance = paid ? 0 : balanceInput;
  const maxCredit = maxCreditOf(vehicleValue, balance, maxPct);

  const [creditInput, setCreditInput] = useState<number>(saved.requested_value ?? 0);
  const credit = Math.min(creditInput || maxCredit, maxCredit);
  const [term, setTerm] = useState<string>(saved.installments && TERMS.includes(Number(saved.installments)) ? String(saved.installments) : "");
  const [purpose, setPurpose] = useState<string>(saved.loan_purpose ?? "");
  const [creditFocused, setCreditFocused] = useState(false); // campo do valor em edição: mostra o percentual
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("Consultando condições...");
  const sending = useRef(false);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (loading) {
      setLoadingMessage("Consultando condições...");
      timers.push(setTimeout(() => setLoadingMessage("Comparando condições..."), 8000));
      timers.push(setTimeout(() => setLoadingMessage("Finalizando as consultas..."), 15000));
    }
    return () => timers.forEach(clearTimeout);
  }, [loading]);

  const valid =
    vehicleValue > 0 &&
    (paid || bankName.length >= 2) &&
    maxCredit > 0 &&
    maxCredit >= MIN_CREDIT &&
    credit >= MIN_CREDIT &&
    !!term &&
    !!purpose &&
    !loading;

  // Etapa de ofertas: ligada, a não ser com rules.show_offers_step = false
  const withOffers = offersStepOn(data.rules);

  /** Sem a etapa de ofertas: guarda os dados e avança (sem simulação). */
  const handleContinue = () => {
    if (!valid) return;
    update({
      meta: { ...state.meta, step: Number(state.meta?.step ?? 3) + 1 },
      data: {
        ...data,
        flowInputs: {
          ...saved,
          outstanding_balance: balance,
          outstanding_bank: paid ? undefined : bankName,
          requested_value: credit,
          installments: Number(term),
          loan_purpose: purpose,
        },
      },
    });
  };

  /** Simula no gateway (CGA) e avança para as ofertas, como no home equity. */
  const handleSimulate = async () => {
    if (!valid || sending.current) return;
    sending.current = true;
    setLoading(true);
    const current: FlowInputs = {
      ...(saved as FlowInputs),
      outstanding_balance: balance,
      outstanding_bank: paid ? undefined : bankName,
      requested_value: credit,
      installments: Number(term),
      loan_purpose: purpose,
    };
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const payload = {
        action: "SIMULATE",
        visit_id: urlParams.get("visit_id") || data.visit_id,
        visit_update_id: urlParams.get("visit_update_id") || data.visit_update_id,
        simulation_id: data.simulation_id,
        product_id: data.product_id,
        partner_id: data.partner_id,
        step: "EXECUTE_SIMULATION",
        simulation_details: { ...current },
      };
      const result = await execute(() => callSimulation(payload, "EXECUTE_SIMULATION"));
      if (result?.state) setFastPathState(result.state);
      update({
        meta: { ...state.meta, step: Number(state.meta?.step ?? 3) + 1 },
        data: {
          ...data,
          flowProduct: "auto_equity",
          flowInputs: current,
          flowSimulatedWith: current,
          flowResults: (result?.consults ?? []) as FlowConsult[],
          simulationResult: result,
          simulation_id: result?.simulation_id ?? data.simulation_id,
          simulation_update_id: result?.simulation_update_id ?? data.simulation_update_id,
          ...(result?.state && { rules: result.state.rules }),
        },
      });
    } catch (error) {
      window.dispatchEvent(new CustomEvent("app-error", { detail: error }));
    } finally {
      setLoading(false);
      sending.current = false;
    }
  };

  return (
    <div className="w-full space-y-8 animate-in fade-in duration-500">
      <div className="bg-white dark:bg-neutral-950 space-y-4">
        {/* Veículo em garantia */}
        <div className="-mt-3 min-w-0">
          <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
            {[saved.vehicle_plate, saved.vehicle_state, saved.vehicle_year].filter(Boolean).join(" · ")}
          </p>
        </div>

        <div className="bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-none p-4 sm:p-5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 sm:gap-x-6 gap-y-3">
            {!paid && (
              <div className="space-y-1">
                <Label htmlFor="ae-balance" className={labelClass}>
                  Saldo devedor
                </Label>
                <Input
                  id="ae-balance"
                  autoComplete="off"
                  inputMode="numeric"
                  value={balanceInput ? BRL(balanceInput) : ""}
                  onChange={(e) => setBalanceInput(digitsToMoney(e.target.value))}
                  className={inputClass}
                />
              </div>
            )}

            {!paid && (
              <div className="space-y-1">
                <Label className={labelClass}>Banco do financiamento</Label>
                <Select value={bank} onValueChange={setBank}>
                  <SelectTrigger className={inputClass}>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent className="rounded-none border-neutral-200 dark:border-neutral-800 max-h-72">
                    {OUTSTANDING_BANKS.map((b) => (
                      <SelectItem key={b} value={b} className={selectItemClass}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {!paid && bank === OTHER_BANK && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="ae-other-bank" className={labelClass}>
                    Qual banco?
                  </Label>
                  <Input
                    id="ae-other-bank"
                    autoComplete="off"
                    maxLength={100}
                    placeholder="Nome do banco"
                    value={otherBank}
                    onChange={(e) => setOtherBank(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div className="hidden md:block" />
              </>
            )}

            {/* Valor do crédito */}
            <div className="space-y-1 md:col-span-2">
              <Label className={labelClass}>Valor do crédito *</Label>
              <Input
                autoComplete="off"
                inputMode="numeric"
                value={BRL(credit)}
                onChange={(e) => setCreditInput(Math.min(digitsToMoney(e.target.value), maxCredit))}
                onFocus={() => setCreditFocused(true)}
                onBlur={() => {
                  setCreditFocused(false);
                  setCreditInput((v) => Math.min(Math.max(Math.round(v || maxCredit), MIN_CREDIT), maxCredit));
                }}
                className={inputClass}
              />
              {maxCredit > MIN_CREDIT && (
                <div className="pt-1 px-1">
                  <SliderCustomizado
                    value={credit}
                    onValueChange={(v: number) => setCreditInput(v)}
                    min={MIN_CREDIT}
                    max={maxCredit}
                    step={100}
                    isCurrency
                    percent={vehicleValue > 0 ? percentOf(credit, vehicleValue) : undefined}
                    active={creditFocused}
                  />
                </div>
              )}
              {maxCredit < MIN_CREDIT && (
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  O saldo devedor não permite crédito com este veículo em garantia.
                </p>
              )}
            </div>

            {/* Parcelas */}
            <div className="space-y-1">
              <Label className={labelClass}>Parcelas</Label>
              <Select value={term} onValueChange={setTerm}>
                <SelectTrigger className={inputClass}>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent className="rounded-none border-neutral-200 dark:border-neutral-800 max-h-72">
                  {TERMS.map((t) => (
                    <SelectItem key={t} value={String(t)} className={selectItemClass}>
                      {t} meses
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Motivo */}
            <div className="space-y-1">
              <Label className={labelClass}>Motivo do crédito</Label>
              <Select value={purpose} onValueChange={setPurpose}>
                <SelectTrigger className={inputClass}>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent className="rounded-none border-neutral-200 dark:border-neutral-800">
                  {PURPOSES.map((p) => (
                    <SelectItem key={p} value={p} className={selectItemClass}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* * Teto do crédito */}
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            * Crédito de {BRL(MIN_CREDIT)} até {BRL(maxCredit)} ({maxPct === 100 ? "valor do veículo" : `${maxPct}% do valor do veículo`} menos o saldo devedor)
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-4">
          <Button
            type="button"
            variant="ghost"
            onClick={back}
            disabled={loading}
            className="w-full sm:w-auto rounded-none text-[#2246A7] hover:bg-[#E7F2FD] dark:hover:bg-neutral-800 hover:text-[#2246A7] font-medium"
          >
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <Button
            type="button"
            onClick={withOffers ? handleSimulate : handleContinue}
            disabled={!valid}
            className="h-12 w-full sm:w-auto flex-1 rounded-none text-white shadow-xs transition-all active:scale-[0.98] cta-gradient disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? (
              <span className="flex items-center gap-2 animate-pulse">
                <Loader2 className="h-4 w-4 animate-spin" /> {loadingMessage}
              </span>
            ) : withOffers ? (
              "Consultar condições"
            ) : (
              "Continuar"
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
