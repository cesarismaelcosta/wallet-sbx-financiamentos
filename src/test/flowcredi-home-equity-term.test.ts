/**
 * @fileoverview Teste do prazo aceito no Home Equity da FlowCredi.
 * @path src/test/flowcredi-home-equity-term.test.ts
 *
 * Prazo mínimo vindo das regras da rota e máximo padrão de 240 meses.
 * Serviços externos simulados; não grava no banco nem chama a FlowCredi.
 *
 * Histórico:
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 25/12/2026: envia o CEP do imóvel, obrigatório; simula o `logError` e o cliente do Supabase (v119).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));

describe("prazo padrão Home Equity", () => {
  it("aceita 240 meses e rejeita 241 com mínimo de 12 vindo das regras", async () => {
    const servicePath = "../../supabase/functions/financial-gateway/flowcredi-home-equity-service.ts";
    const { buildHomeEquityInputs } = await import(/* @vite-ignore */ servicePath);
    const payload = {
      entity: { entity_type: "F", birth_date: "1990-01-01" },
      simulation_details: {
        property_type: "Casa", property_state: "SP", property_city: "São Paulo", property_zip: "01310-100",
        property_value: 300000, property_paid: true, requested_value: 100000,
        installments: 240, monthly_income: 10000,
      },
    };
    expect(buildHomeEquityInputs(payload, { min_loan_term_months: 12 }).req.prazo).toBe(240);
    expect(() => buildHomeEquityInputs({ ...payload,
      simulation_details: { ...payload.simulation_details, installments: 241 },
    }, { min_loan_term_months: 12 })).toThrow("O prazo deve ficar entre 12 e 240 meses.");
  });
});