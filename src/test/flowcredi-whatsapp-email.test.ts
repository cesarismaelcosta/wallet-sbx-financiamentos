// @vitest-environment node
/**
 * @fileoverview Testes do botão do WhatsApp nos e-mails da FlowCredi
 * @path src/test/flowcredi-whatsapp-email.test.ts
 *
 * Cobre `financial-gateway/flowcredi-whatsapp.ts` dentro do e-mail pronto (`flowcredi-notifications.ts`), nos três
 * produtos: quando o botão aparece (contato na rota e protocolo), endereço, mensagem com o protocolo e sem documento, valores devolvidos pela FlowCredi, horário do
 * encerramento e texto do lote que não quebra o HTML. A mensagem do site está em `flowcredi-whatsapp-passos`.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 28/12/2026: o texto traz o número do lote e o da oferta (v171).
 * - 28/12/2026: e-mail da solicitação enviada, com o protocolo; sem protocolo, sem botão (v165).
 * - 28/12/2026: o e-mail tem também "Ver minhas simulações", testado em `email-minhas-simulacoes.test.ts`.
 * - 27/12/2026: criado (v150).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

const GW = "../../supabase/functions/financial-gateway";
type Product = "mortgage" | "home_equity" | "auto_equity";
type Data = Record<string, unknown>;
type Notifications = {
  generateUserEmailNotificationHtml: (p: Product, c: Data[], payload: Data, v: Data) => { html: string };
};

/** Condição da FlowCredi com a entrada e o financiado informados. */
const condition = (valorEntrada?: number, valorFinanciado?: number, banco = "Banco A"): Data => ({
  status_id: 1, is_selected: true,
  details: { banco, idProduto: "X", produto: "X", tabela: "SAC", taxaJurosAnual: 11, taxaJurosMensal: 0.9, primeiraParcela: 4000, ultimaParcela: 900, valorEntrada, valorFinanciado },
});

/** Pedido com o contato da rota; documento falso, para provar que não sai na mensagem. */
const payload = (integration_details: Data = { whatsapp_number: "+55 (00) 0000-0000" }, extra: Data = {}): Data => ({
  entity: { name: "Cliente Teste", document: "00000000000" },
  offer: { offer_id: 123, lot_number: 45, offer_description: "Apartamento", offer_value: 500000 },
  event: { event_id: 9, event_description: "Leilão Teste", event_end_date: "2026-12-30T14:00:00" },
  integration_details, ...extra,
});

/** Protocolo falso, no formato da FlowCredi. */
const PROTOCOL = "3f2b8c14-0000-4000-8000-1a2b3c4d5e6f";

/** HTML do e-mail do produto. */
const emailOf = async (product: Product, data: Data, consults: Data[] = [condition(120000, 380000)], protocolo: string | null = PROTOCOL) => {
  const { generateUserEmailNotificationHtml } = (await import(/* @vite-ignore */ `${GW}/flowcredi-notifications.ts`)) as Notifications;
  return generateUserEmailNotificationHtml(product, consults, data, { valorImovel: 500000, valorFinanciado: 400000, prazo: 360, protocolo }).html;
};

/** Endereço do botão do WhatsApp no HTML; sem botão → `null`. */
const hrefOf = (html: string) => /<a href="([^"]*)"[^>]*>\s*💬 Continuar pelo WhatsApp/.exec(html)?.[1].replace(/&amp;/g, "&") ?? null;

/** Mensagem que o cliente manda, com espaço comum no lugar do espaço fixo dos valores. */
const messageOf = (html: string) => (new URL(hrefOf(html) ?? "").searchParams.get("text") ?? "").replace(/\u00a0/g, " ");

beforeEach(() => { vi.stubGlobal("Deno", { env: { get: () => "https://wallet.example.invalid" } }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("E-mails da FlowCredi: quando o botão aparece", () => {
  it.each<Product>(["mortgage", "home_equity", "auto_equity"])("%s: com contato na rota, mostra o botão; sem contato, não", async (product) => {
    expect(hrefOf(await emailOf(product, payload()))).toMatch(/^https:\/\/wa\.me\/550000000000\?text=/);
    expect(await emailOf(product, payload({}))).not.toContain("WhatsApp");
  });

  it.each<Product>(["mortgage", "home_equity", "auto_equity"])("%s: sem protocolo, não há WhatsApp mesmo com contato na rota", async (product) => {
    expect(await emailOf(product, payload(), undefined, null)).not.toContain("WhatsApp");
  });

  it("imóveis: 'Consultar oferta' continua, com ou sem WhatsApp; os outros dois não têm oferta", async () => {
    expect(await emailOf("mortgage", payload())).toContain("Consultar oferta");
    expect(await emailOf("mortgage", payload({}))).toContain("Consultar oferta");
    expect(await emailOf("home_equity", payload())).not.toContain("Consultar oferta");
    expect(await emailOf("auto_equity", payload())).not.toContain("Consultar oferta");
  });

  it("no celular, os botões ficam um embaixo do outro", async () => {
    const html = await emailOf("mortgage", payload());
    expect(html).toMatch(/max-width:560px\) \{ td\.btn-col \{ display:block/);
    expect(html.match(/<td[^>]*class="[^"]*btn-col/g)).toHaveLength(3);
  });

  it("urlWhatsApp vale antes do número", async () => {
    const html = await emailOf("home_equity", payload({ urlWhatsApp: "https://contato.example.invalid/w", whatsapp_number: "5500" }));
    expect(hrefOf(html)).toMatch(/^https:\/\/contato\.example\.invalid\/w\?text=/);
  });
});

describe("E-mails da FlowCredi: mensagem", () => {
  it("imóveis: entrada e financiado devolvidos pela FlowCredi, lote, evento e nome", async () => {
    expect(messageOf(await emailOf("mortgage", payload()))).toBe(
      `Olá! Enviei uma solicitação de Financiamento Imobiliário pela Superbid. Protocolo: ${PROTOCOL}. Entrada de R$ 120.000,00 e valor financiado de R$ 380.000,00 do lote "Apartamento" (Lote 45 · Oferta 123/ Valor Atual R$ 500.000,00) do evento "Leilão Teste" (Encerramento 30/12/2026, 14:00:00). Gostaria de acompanhar o andamento. Pode me ajudar? (Cliente Teste)`,
    );
  });

  it("entrada diferente por banco não aparece; financiado diferente = o valor pedido", async () => {
    const text = messageOf(await emailOf("mortgage", payload(), [condition(120000, 380000), condition(90000, 410000, "Banco B")]));
    expect(text).toContain(". Valor financiado de R$ 400.000,00 do lote");
    expect(text).not.toMatch(/entrada/i);
  });

  it("entrada zero diz 'Sem entrada'; evento sem data ou com data inválida não mostra encerramento", async () => {
    expect(messageOf(await emailOf("mortgage", payload(), [condition(0, 500000)]))).toContain("Sem entrada e valor financiado de R$ 500.000,00");
    for (const event_end_date of ["", "sem data"]) {
      expect(messageOf(await emailOf("mortgage", payload(undefined, { event: { event_description: "E", event_end_date } })))).not.toContain("Encerramento");
    }
  });

  it("Home e Car Equity: o produto, o protocolo, o crédito e o prazo; o documento não sai em nenhum dos três", async () => {
    expect(messageOf(await emailOf("home_equity", payload()))).toBe(`Olá! Enviei uma solicitação de Home Equity pela Superbid. Protocolo: ${PROTOCOL}. Crédito de R$ 400.000,00 em 360 meses. Gostaria de acompanhar o andamento. Pode me ajudar? (Cliente Teste)`);
    expect(messageOf(await emailOf("auto_equity", payload()))).toBe(`Olá! Enviei uma solicitação de Car Equity pela Superbid. Protocolo: ${PROTOCOL}. Crédito de R$ 400.000,00 em 360 meses. Gostaria de acompanhar o andamento. Pode me ajudar? (Cliente Teste)`);
    for (const product of ["mortgage", "home_equity", "auto_equity"] as const) {
      expect(await emailOf(product, payload())).not.toContain("00000000000");
    }
  });

  it("aspas e sinais no lote ou no endereço não quebram o HTML do botão", async () => {
    const data = payload({ urlWhatsApp: 'https://contato.example.invalid/"><script>' }, { offer: { offer_id: 1, offer_description: 'Casa "A" <b>&', offer_value: 1000 } });
    const html = await emailOf("mortgage", data);
    expect(html).not.toContain("<script>");
    expect(messageOf(html)).toContain('do lote "Casa "A" <b>&"');
  });
});
