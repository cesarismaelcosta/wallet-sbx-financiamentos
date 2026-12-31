// @vitest-environment node
/**
 * @fileoverview Testes do e-mail da FlowCredi no envio da solicitação
 * @path src/test/flowcredi-email-envio.test.ts
 *
 * Cobre `financial-gateway/flowcredi-lead-email.ts`: um e-mail por envio nos três produtos, com o protocolo, os valores
 * enviados e as condições gravadas; sem condições (Car Equity sem a etapa de ofertas) e com falha no banco, o e-mail sai
 * assim mesmo; nada que falhe aqui derruba o envio. Confere também que a simulação não manda e-mail e que o
 * `simulation-handler.ts` só chama no envio. Banco simulado; não envia e-mail.
 *
 * Histórico:
 * - 30/12/2026: com condições, o prazo está na caixa ("360x") e a frase com os valores não se repete; logo só em imóveis (v204).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 28/12/2026: logo de banco só em imóveis e Home Equity; o Car Equity é produto da própria FlowCredi (v172).
 * - 28/12/2026: o texto traz o número do lote e o da oferta (v171).
 * - 28/12/2026: criado (v165).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: log.logError }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

const GW = "../../supabase/functions/financial-gateway";
type Data = Record<string, unknown>;
type Email = { template_slug: string; recipient: string; recipient_type: string; subject: string; email_body: string; attachments: { storage_path: string }[] };
/** Carrega o módulo do e-mail do envio. */
const load = async () => (await import(/* @vite-ignore */ `${GW}/flowcredi-lead-email.ts`)) as { leadNotifications: (sql: unknown, payload: Data, lead?: Data) => Promise<Email[]> };
/** Texto de um arquivo do gateway. */
const source = (file: string) => readFileSync(resolve(__dirname, "../../supabase/functions/financial-gateway", file), "utf8");

const PROTOCOL = "3f2b8c14-0000-4000-8000-1a2b3c4d5e6f";
/** Linha do envio, como o `leadConsult` devolve. */
const LEAD = { external_operation_id: PROTOCOL, requested_value: 500000, financed_amount: 400000, installments: 360 };
/** Condição gravada na simulação. */
const SAVED = {
  financial_institution_id: "341",
  details: { banco: "Banco A", logoUrl: "https://x.example.invalid/storage/v1/object/public/logos/a_400_400.png", idProduto: "X", produto: "X", tabela: "SAC", taxaJurosAnual: 11, taxaJurosMensal: 0.9, primeiraParcela: 4000, ultimaParcela: 900, valorEntrada: 100000, valorFinanciado: 400000 },
};
/** Pedido de envio; documento falso, para provar que não sai no e-mail. */
const payload = (product_id: number, extra: Data = {}): Data => ({
  product_id, simulation_id: "00000000-0000-4000-8000-000000000001",
  entity: { name: "Cliente Teste", document: "00000000000", email: "cliente@exemplo.invalid" },
  offer: { offer_id: 123, lot_number: 45, offer_description: "Apartamento", offer_value: 500000 },
  event: { event_id: 9, event_description: "Leilão Teste" },
  integration_details: { urlWhatsApp: "https://wa.me/550000000000" },
  simulation_details: { property_type: "Casa", property_city: "São Paulo", property_state: "sp", vehicle_plate: "abc1d23", vehicle_year: "2021", vehicle_state: "sp" },
  ...extra,
});
/** Texto visível, com espaço comum. */
const textOf = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => {
  log.logError.mockReset();
  vi.stubGlobal("Deno", { env: { get: () => "https://wallet.example.invalid" } });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("E-mail do envio à FlowCredi", () => {
  it.each([
    [1, "flowcredi-mortgage-lead-sent", "Sua solicitação de financiamento imobiliário foi enviada", "Lote: 45 · Oferta 123 | Apartamento"],
    [6, "flowcredi-home-equity-lead-sent", "Sua solicitação de crédito com garantia de imóvel foi enviada", "Imóvel: Casa · São Paulo/SP"],
    [7, "flowcredi-auto-equity-lead-sent", "Sua solicitação de crédito com garantia de veículo foi enviada", "Veículo: ABC1D23 · 2021 · SP"],
  ])("produto %i: um e-mail, com o protocolo, os valores enviados e as condições gravadas", async (product, slug, subject, collateral) => {
    const { leadNotifications } = await load();
    const emails = await leadNotifications(vi.fn().mockResolvedValue([SAVED]), payload(product), LEAD);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ template_slug: slug, subject, recipient_type: "ENTITY", recipient: "cliente@exemplo.invalid" });
    const text = textOf(emails[0].email_body);
    for (const part of [`Protocolo: ${PROTOCOL}`, "Sua solicitação foi enviada para a FlowCredi.", collateral, "R$ 400.000,00", "360x", "R$ 4.000,00", "Continuar pelo WhatsApp", "Ver minhas simulações"]) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/360 meses|de crédito em|financiados em/);
    expect(emails[0].email_body).not.toContain("00000000000&");
    expect(text).not.toContain("00000000000");
    expect(emails[0].attachments.some((a) => a.storage_path === "logos/a_email_96.png")).toBe(product === 1);
  });

  it("sem condições gravadas: sai só com os valores enviados, sem cards nem texto de taxas", async () => {
    const { leadNotifications } = await load();
    const [email] = await leadNotifications(vi.fn().mockResolvedValue([]), payload(7), LEAD);
    const text = textOf(email.email_body);
    expect(text).toContain("R$ 400.000,00 de crédito em 360 meses .");
    expect(text).toContain("Valores informados na solicitação");
    expect(text).not.toMatch(/1ª parcela|Taxas e valores/);
  });

  it("envio sem simulação anterior não lê o banco; falha na leitura não impede o e-mail", async () => {
    const { leadNotifications } = await load();
    const sql = vi.fn().mockRejectedValue(new Error("banco fora"));
    expect(await leadNotifications(sql, payload(7, { simulation_id: null }), LEAD)).toHaveLength(1);
    expect(sql).not.toHaveBeenCalled();
    expect(await leadNotifications(sql, payload(1), LEAD)).toHaveLength(1);
    expect(log.logError).toHaveBeenCalledTimes(1);
  });

  it("sem e-mail no cadastro, outro produto ou erro na montagem: nenhum e-mail, sem lançar", async () => {
    const { leadNotifications } = await load();
    const sql = vi.fn().mockResolvedValue([]);
    expect(await leadNotifications(sql, payload(1, { entity: { name: "Cliente Teste" } }), LEAD)).toEqual([]);
    expect(await leadNotifications(sql, payload(8), LEAD)).toEqual([]);
    expect(await leadNotifications(sql, payload(1), undefined)).toEqual([]);
    expect(await leadNotifications(vi.fn().mockResolvedValue([null]), payload(1), LEAD)).toEqual([]);
  });

  it("a simulação não manda e-mail: só o envio chama a montagem", () => {
    for (const file of ["flowcredi-mortgage-service.ts", "flowcredi-home-equity-service.ts", "flowcredi-auto-equity-service.ts"]) {
      expect(source(file)).not.toMatch(/generateUserEmailNotificationHtml|notifications/);
    }
    const handler = source("simulation-handler.ts");
    expect(handler.match(/leadNotifications\(/g)).toHaveLength(1);
    expect(handler).toMatch(/if \(flow\.action === 'LEAD'\) \{\s+gatewayResult\.raw = [^\n]*leadNotifications\(/);
  });
});
