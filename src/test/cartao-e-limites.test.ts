// @vitest-environment node
/**
 * @fileoverview Testes do parcelamento no cartão e dos limites de valor e entrada das simulações
 * @path src/test/cartao-e-limites.test.ts
 *
 * Cobre `financial-gateway/credit-card-service.ts` (`processSimulationCreditCard`) e `_shared/simulation-bounds.ts`
 * (`validateCardBounds`, `validateOfferMarginBounds`). As regras vêm do servidor; o teste confere que valor,
 * entrada e parcelas não saem do que a rota permite. O e-mail é só montado, nunca enviado.
 *
 * Histórico:
 * - 31/12/2026: `Deno` simulado, para rodar também no Node: o botão do e-mail lê o endereço do site (v226). As contas não mudam.
 * - 27/12/2026: prazos, parcela e tarifa saem da tarifa cadastrada na rota (`payment_fees`), sem fator.
 * - 27/12/2026: Parcela Padrão da rota.
 * - 25/12/2026: criado (estratégia de testes, produto Cartão, que não tinha teste).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));

/** Condição de um prazo, só com o que os testes conferem. */
type Consult = { installments: number; installment_value: number; is_selected: boolean; financed_amount: number; cet_rate: number; fee_percent: number | null; status_id: number };
/** Resposta da simulação do cartão. */
type Resp = { success: boolean; message: string; consults: Consult[]; raw: { notifications?: { recipient: string; subject: string }[] } };

/** Carrega a simulação do cartão. */
const loadCard = async () =>
  ((await import(/* @vite-ignore */ String("../../supabase/functions/financial-gateway/credit-card-service.ts"))) as unknown as {
    processSimulationCreditCard: (p: Record<string, unknown>, rules: Record<string, unknown>) => Promise<Resp>;
  }).processSimulationCreditCard;
/** Carrega as validações de valor e entrada das simulações. */
const loadBounds = async () =>
  (await import(/* @vite-ignore */ String("../../supabase/functions/_shared/simulation-bounds.ts"))) as unknown as {
    validateCardBounds: (r: Record<string, unknown> | null, o: Record<string, unknown>, s: Record<string, unknown>) => void;
    validateOfferMarginBounds: (r: Record<string, unknown> | null, o: Record<string, unknown>, s: Record<string, unknown>) => void;
  };

/** Pedido de parcelamento de um lote de R$ 10.000 sem entrada. */
const payload = (requested = 10000, downPayment = 0) => ({
  offer: { offer_id: 1, offer_value: 10000, offer_description: "Lote teste" },
  entity: { entity_id: "1", name: "Cliente Teste", email: "cliente@teste.com" },
  simulation_details: { requested_value: requested, down_payment_amount: downPayment },
  page_configs: {},
});
/** Tarifas de exemplo, fora de ordem e com uma de zero. */
const rules = { payment_fees: { "12": 14.96, "1": 0, "6": 6.5 } };

describe("processSimulationCreditCard", () => {
  // O e-mail do resultado lê o endereço do site (FRONTEND_URL) em `email-offer-button.ts`
  beforeEach(() => void vi.stubGlobal("Deno", { env: { get: () => "https://wallet.example.invalid" } }));
  afterEach(() => void vi.unstubAllGlobals());

  it("monta uma parcela por prazo, em ordem, com o maior prazo marcado", async () => {
    const card = await loadCard();
    const r = await card(payload(), rules);
    expect(r.success).toBe(true);
    const byTerm = Object.fromEntries(r.consults.map((c) => [c.installments, c]));
    expect(byTerm[12].installment_value).toBe(958);
    expect(byTerm[6].installment_value).toBe(1775);
    expect(byTerm[1].installment_value).toBe(10000);
    expect(r.consults.filter((c) => c.is_selected).map((c) => c.installments)).toEqual([12]);
    expect(r.consults.every((c) => c.status_id === 9 && c.financed_amount === 10000)).toBe(true);
  });

  it("marca só a Parcela Padrão da rota; se ela não tem tarifa, vale o maior prazo", async () => {
    const card = await loadCard();
    /** Prazos marcados com esta Parcela Padrão na rota. */
    const marcada = async (padrao: unknown) =>
      (await card(payload(), { ...rules, default_installments: padrao })).consults.filter((c) => c.is_selected).map((c) => c.installments);
    expect(await marcada(6)).toEqual([6]);
    expect(await marcada("6")).toEqual([6]);
    expect(await marcada(48)).toEqual([12]);
    expect(await marcada(0)).toEqual([12]);
    expect(await marcada(null)).toEqual([12]);
  });

  it("taxa: à vista é 0%; 12x de R$ 958 sobre R$ 10.000 dá 2,21% ao mês", async () => {
    const card = await loadCard();
    const r = await card(payload(), rules);
    const byTerm = Object.fromEntries(r.consults.map((c) => [c.installments, c]));
    expect(byTerm[1].cet_rate).toBe(0);
    expect(byTerm[12].cet_rate).toBe(2.21);
  });

  it("parcela = (valor + tarifa) ÷ prazo, exata no centavo, com as tarifas da rota", async () => {
    const card = await loadCard();
    const payment_fees = { "1": 3, "3": 10, "6": 15, "12": 19, "15": 22, "18": 26 };
    // Valores conferidos à mão: 1.000 em 12x = 1.190 ÷ 12 = 99,17 (o exemplo da página /sbxpay)
    const esperado: [number, number[]][] = [
      [1000, [1030, 366.67, 191.67, 99.17, 81.33, 70]],
      [60.96, [62.79, 22.35, 11.68, 6.05, 4.96, 4.27]],
      [120000, [123600, 44000, 23000, 11900, 9760, 8400]],
    ];
    for (const [valor, parcelas] of esperado) {
      const pedido = payload(valor);
      pedido.offer.offer_value = valor;
      const r = await card(pedido, { payment_fees });
      expect(r.consults.map((c) => c.installments)).toEqual([1, 3, 6, 12, 15, 18]);
      expect(r.consults.map((c) => c.installment_value)).toEqual(parcelas);
      expect(r.consults.map((c) => c.fee_percent)).toEqual([3, 10, 15, 19, 22, 26]);
    }
  });

  it("parcela bate com a conta exata em inteiros, em valores espalhados até o teto, com tarifa quebrada", async () => {
    const card = await loadCard();
    const payment_fees = { "1": 3, "7": 10.15, "12": 19, "18": 26.99 };
    for (let cents = 1; cents <= 12_000_000; cents += 39_119) {
      const pedido = payload(cents / 100);
      pedido.offer.offer_value = cents / 100;
      for (const c of (await card(pedido, { payment_fees })).consults) {
        const numerator = BigInt(cents) * BigInt(Math.round((100 + Number(c.fee_percent)) * 100));
        const divisor = 10_000n * BigInt(c.installments);
        expect(Math.round(c.installment_value * 100)).toBe(Number((2n * numerator + divisor) / (2n * divisor)));
      }
    }
  });

  it("prazo sem tarifa válida não é oferecido; sem nenhuma tarifa não simula e não monta e-mail", async () => {
    const card = await loadCard();
    const r = await card(payload(), { payment_fees: { "1": 3, "3": null, "6": "15", "12": -1, "0": 5, x: 5 } });
    expect(r.consults.map((c) => c.installments)).toEqual([1]);
    for (const vazio of [{}, { payment_fees: {} }, { payment_factors: { "12": 0.09916667 } }]) {
      const semTarifa = await card(payload(), vazio);
      expect(semTarifa.success).toBe(false);
      expect(semTarifa.consults).toEqual([]);
    }
  });

  it("prepara o e-mail do resultado para o cliente", async () => {
    const card = await loadCard();
    const r = await card(payload(), rules);
    expect(r.raw.notifications?.[0]).toMatchObject({ recipient: "cliente@teste.com" });
  });

  it("valor diferente do lote ou com entrada é recusado antes de calcular", async () => {
    const card = await loadCard();
    await expect(card(payload(9000), rules)).rejects.toThrow("igual ao valor do lote");
    await expect(card(payload(10000, 1000), rules)).rejects.toThrow("não admite valor de entrada");
  });
});

describe("validateCardBounds e validateOfferMarginBounds", () => {
  it("cartão: respeita o limite máximo financiável da rota", async () => {
    const { validateCardBounds } = await loadBounds();
    const offer = { offer_value: 10000 };
    expect(() => validateCardBounds({ max_financed_amount: 10000 }, offer, { requested_value: 10000 })).not.toThrow();
    expect(() => validateCardBounds({ max_financed_amount: 5000 }, offer, { requested_value: 10000 })).toThrow("limite máximo financiável");
  });

  it("financiamento: valor pedido entre o lote e o teto da rota", async () => {
    const { validateOfferMarginBounds } = await loadBounds();
    const offer = { offer_value: 100000 };
    const rulesMargin = { allow_custom_value: true, max_offer_cap_percent: 10 };
    expect(() => validateOfferMarginBounds(rulesMargin, offer, { requested_value: 110000 })).not.toThrow();
    expect(() => validateOfferMarginBounds(rulesMargin, offer, { requested_value: 110001 })).toThrow("fora da faixa");
    expect(() => validateOfferMarginBounds(rulesMargin, offer, { requested_value: 99000 })).toThrow("fora da faixa");
    expect(() => validateOfferMarginBounds({ max_offer_cap_percent: 10 }, offer, { requested_value: 110000 })).toThrow("fora da faixa");
  });

  it("financiamento: com FIPE no veículo, o teto é a FIPE", async () => {
    const { validateOfferMarginBounds } = await loadBounds();
    const offer = { offer_value: 50000, vehicle_details: { fipe_value: 60000 } };
    expect(() => validateOfferMarginBounds(null, offer, { requested_value: 60000 })).not.toThrow();
    expect(() => validateOfferMarginBounds(null, offer, { requested_value: 60001 })).toThrow("fora da faixa");
  });

  it("financiamento: entrada entre o mínimo e o máximo da rota", async () => {
    const { validateOfferMarginBounds } = await loadBounds();
    const offer = { offer_value: 100000 };
    const r = { min_down_payment_percentage: 20, max_down_payment_percentage: 60 };
    expect(() => validateOfferMarginBounds(r, offer, { requested_value: 100000, down_payment_amount: 20000 })).not.toThrow();
    expect(() => validateOfferMarginBounds(r, offer, { requested_value: 100000, down_payment_amount: 19000 })).toThrow("Percentual de entrada");
    expect(() => validateOfferMarginBounds(r, offer, { requested_value: 100000, down_payment_amount: 61000 })).toThrow("Percentual de entrada");
  });
});
