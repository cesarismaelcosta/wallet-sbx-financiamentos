/**
 * @fileoverview Testes da regra de cada simulação lida do histórico dela, e não da rota de hoje
 * @path src/test/regra-do-historico.test.tsx
 *
 * Cobre: o SQL da `get_customer_simulations` no baseline (a rota de hoje só entra na vigência das tarifas do cartão, e o
 * cabeçalho da `sbx-simulation-query` tem o mesmo código), o contato de WhatsApp gravado na simulação
 * (`financial-gateway/persist-data.ts`) e o selo de parceria nos cards. O selo de cada simulação chegando ao card
 * fica em `minhas-simulacoes-paginas.test.tsx`. Não lê o banco: confere o texto do SQL, não o resultado.
 *
 * Histórico:
 * - 28/12/2026: protocolo da solicitação enviada à FlowCredi na RPC (v165).
 * - 28/12/2026: consulta de seguro: entra com ou sem ida ao parceiro, com WhatsApp e selo da visita, e sai quando expira.
 * - 28/12/2026: o selo do alto conta só as simulações da aba pedida.
 * - 28/12/2026: criado com a regra lida do histórico e o selo de parceria no card.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoEquitySimulationCard } from "@/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCard";
import { HomeEquitySimulationCard } from "@/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCard";
import { CardSimulationCard } from "@/features/financial-hub/components/products/financial/card/simulations/CardSimulationCard";
import { ImoveisSimulationCard } from "@/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCard";
import { VeiculosSimulationCard } from "@/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCard";
import type { CustomerSimulation } from "@/features/financial-hub/simulations/simulation-rules";

vi.mock("@/services/simulation", () => ({ fetchSimulationDetail: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/partner-results.ts", () => ({
  alertNewPartnerResults: vi.fn(), alertPartnerResult: vi.fn(), findOrCreatePartnerResult: vi.fn(), statusFromTable: vi.fn(),
}));
vi.mock("../../supabase/functions/_shared/category-types.ts", () => ({ resolveCategoryId: vi.fn() }));
vi.mock("../../supabase/functions/_shared/offer-status.ts", () => ({ offerAvailableOf: vi.fn() }));

const persistPath = "../../supabase/functions/financial-gateway/persist-data.ts";
const { buildAuditPayload } = (await import(/* @vite-ignore */ persistPath)) as { buildAuditPayload: (payload: object) => Record<string, unknown> };

/** Texto de um arquivo do repositório, com a quebra de linha do Linux. */
const repoText = (path: string) => readFileSync(resolve(__dirname, "../..", path), "utf8").replace(/\r/g, "");
/** Trecho do `create or replace` até o fim da função. */
function functionSql(text: string): string {
  const start = text.indexOf("CREATE OR REPLACE FUNCTION public.get_customer_simulations(");
  const body = text.indexOf("$function$", start);
  return text.slice(start, text.indexOf("$function$", body + 10));
}

describe("get_customer_simulations: regra do histórico", () => {
  const sql = functionSql(repoText("supabase/migrations/20261217210000_baseline.sql"));

  it("a rota de hoje entra uma vez, só no cartão e só para a vigência das tarifas", () => {
    expect(sql.match(/orchestrator_configs/g)).toHaveLength(1);
    const today = sql.slice(sql.indexOf("left join lateral ("), sql.indexOf(") today_route on true"));
    expect(today).toContain("oc.rules->>'payment_fees_valid_from' as fees_valid_from");
    expect(today).toContain("where s.product_id = 8");
    expect(sql.match(/today_route\./g)).toHaveLength(1);
  });

  it("protocolo só dos produtos da FlowCredi e só do que foi enviado", () => {
    expect(sql).toContain("'protocol', case when s.product_id in (1, 6, 7) and coalesce(s.status_id, 0) not in (0, 8, 9, 10)");
    expect(sql.match(/external_operation_id/g)).toHaveLength(1);
  });

  it("validade, Parcela Padrão, WhatsApp e selo saem do raw_payload da simulação; os do seguro, do raw_payload da visita", () => {
    for (const part of [
      "s.raw_payload->'rules' as rules", "vu.raw_payload->'rules' as rules", "i.rules->'default_installments'",
      "s.raw_payload->'integration_details'->>'urlWhatsApp'", "s.raw_payload->'page_configs'->'offer_panel'->'partner'->>'name'",
      "vu.raw_payload->'integration_details'->>'urlWhatsApp'", "vu.raw_payload->'page_configs'->'offer_panel'->'partner'->>'name'",
    ]) expect(sql).toContain(part);
  });

  it("seguro: uma linha por consulta, com ou sem ida ao parceiro, e a expirada não aparece nem conta", () => {
    expect(sql).toContain("vu.product_id in (9, 10) and vu.action in ('CONSULT', 'REDIRECT', 'CONTACT')");
    expect(sql).toContain("'redirected', coalesce(vu.action_description = 'REDIRECT_PARTNER_PAGE', false)");
    const items = sql.slice(sql.indexOf("items as materialized ("), sql.indexOf("counts as ("));
    expect(items).toContain("not ((d.is_redirect or coalesce(d.product_id, 0) in (9, 10)) and d.expired)");
  });

  it("o selo do alto olha todas as simulações da aba pedida, e não as das outras abas nem só as da página", () => {
    const top = sql.slice(sql.lastIndexOf("'partnership', ("), sql.indexOf("'simulations', (select"));
    expect(top).toContain("from filtered i");
    expect(top).not.toMatch(/from (items|paged) i/);
  });

  it("o cabeçalho da sbx-simulation-query tem o mesmo código", () => {
    const header = repoText("supabase/functions/sbx-simulation-query/index.ts").replace(/^ \* ?/gm, "");
    expect(functionSql(header)).toBe(sql);
  });
});

describe("contato de WhatsApp gravado na simulação", () => {
  it("guarda só o contato; o resto da rota (e-mail, CNPJ) fica fora", () => {
    const saved = buildAuditPayload({ integration_details: { urlWhatsApp: "https://wa.me/teste", email: "loja@exemplo.invalid", cnpjLoja: "x" } });
    expect(saved.integration_details).toEqual({ urlWhatsApp: "https://wa.me/teste", whatsapp_number: null });
  });

  it("vale o da rota no servidor, e não o que vier do navegador; sem contato, fica nulo", () => {
    const thin = { raw_client_payload: { integration_details: { urlWhatsApp: "https://golpe.invalid" } } };
    expect(buildAuditPayload(thin).integration_details).toEqual({ urlWhatsApp: null, whatsapp_number: null });
    expect(buildAuditPayload({ ...thin, integration_details: { whatsapp_number: "teste" } }).integration_details).toEqual({ urlWhatsApp: null, whatsapp_number: "teste" });
  });
});

describe("selo de parceria no card", () => {
  /** Simulação de teste do produto, com lote (menos nos empréstimos). */
  const simulation = (product_id: number): CustomerSimulation => ({
    id: "s1", created_at: "2026-12-27T00:51:00Z", product_id, product_name: "Produto", partner_id: 1, partner_name: "Parceiro",
    status_id: 9, status_name: "Com ofertas", financial_institution: null, requested_value: 1000, financed_amount: 1000,
    down_payment_amount: null, down_payment_percentage: null, installments: 12, installment_value: 100, last_installment_value: null,
    cet_rate: 1, amortization_type: null, whatsapp: null, banks: [], bank_responses: [], credit: null, rules: null,
    offer: product_id === 6 || product_id === 7 ? null : { offer_id: "1", offer_description: "Lote", offer_value: 1000, offer_current_value: 1000, offer_available: true, offer_checked_at: null, event_end_date: null, category: null, subcategory: null, location: null },
  });
  const CARDS = [["imóveis", 1, ImoveisSimulationCard], ["veículos", 5, VeiculosSimulationCard], ["cartão", 8, CardSimulationCard], ["home equity", 6, HomeEquitySimulationCard], ["car equity", 7, AutoEquitySimulationCard]] as const;
  let root: Root;
  let box: HTMLElement;
  /** Desenha um card. */
  const show = (card: ReactElement) => act(async () => { root.render(card); });

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    box = document.body.appendChild(document.createElement("div"));
    root = createRoot(box);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    box.remove();
    vi.unstubAllGlobals();
  });

  it.each(CARDS)("%s: mostra o selo recebido, com o nome inteiro; sem ele, nada", async (_name, product, Card) => {
    const props = { simulation: simulation(product), onSimulateAgain: vi.fn(), simulating: false, error: null };
    await show(<Card {...props} partnership={{ label: "Parceria com:", name: "ME RESOLVE SERVIÇOS FINANCEIROS" }} />);
    // Nos cards com foto, em duas linhas; no de empréstimo, em uma, com espaço entre o texto e o nome
    expect(box.textContent).toMatch(/Parceria com: ?ME RESOLVE SERVIÇOS FINANCEIROS/);
    await show(<Card {...props} partnership={null} />);
    expect(box.textContent).not.toContain("Parceria com:");
  });
});
