// @vitest-environment node
/**
 * @fileoverview Testes do botão "Ver minhas simulações" nos e-mails de simulação
 * @path src/test/email-minhas-simulacoes.test.ts
 *
 * Cobre `financial-gateway/email-offer-button.ts` dentro dos cinco e-mails prontos (cartão, Fandi e os três da FlowCredi):
 * endereço de cada produto, domínio de `FRONTEND_URL`, nenhum dado do cliente no endereço e a posição com a oferta e o
 * WhatsApp. Só monta o HTML: não envia e-mail nem confere como cada programa de e-mail desenha.
 *
 * Histórico:
 * - 01/01/2027: botão do e-mail grava utm_source email (antes, wallet).
 * - 29/12/2026: as bibliotecas simuladas são as de `_shared/deps/` (v195).
 * - 28/12/2026: os três da FlowCredi com o protocolo do envio (v165).
 * - 28/12/2026: criado com o botão (v161).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flowOfProduct } from "@/features/financial-hub/simulations/simulation-rules";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

const GW = "../../supabase/functions/financial-gateway";
type Data = Record<string, unknown>;
type Email = "cartao" | "veiculos" | "imoveis" | "home" | "car";
/** E-mail → número do produto no banco. */
const PRODUCTS: [Email, number][] = [["cartao", 8], ["veiculos", 2], ["imoveis", 1], ["home", 6], ["car", 7]];
const FLOW_PRODUCTS = { imoveis: "mortgage", home: "home_equity", car: "auto_equity" } as const;

let frontendUrl: string | undefined;

/** Pedido de teste, com ou sem contato de WhatsApp na rota. */
const payload = (whatsapp: boolean): Data => ({
  entity: { name: "Cliente Teste", document: "00000000000", email: "cliente@example.invalid" },
  offer: { offer_id: 123, offer_description: "Lote teste", offer_value: 50000 },
  event: { event_id: 9, event_description: "Leilão Teste", event_end_date: "2026-12-30T14:00:00" },
  simulation_id: "simulacao-teste",
  simulation_details: { requested_value: 50000 },
  page_configs: { footer: { template_text: "", links: [] } },
  integration_details: whatsapp ? { whatsapp_number: "0000" } : {},
});

/** HTML do e-mail pronto. */
async function emailOf(email: Email, whatsapp = false): Promise<string> {
  const data = payload(whatsapp);
  if (email === "cartao" || email === "veiculos") {
    const file = email === "cartao" ? "credit-card-notifications.ts" : "fandi-notifications.ts";
    const { generateUserEmailNotificationHtml } = (await import(/* @vite-ignore */ `${GW}/${file}`)) as { generateUserEmailNotificationHtml: (c: Data[], p: Data) => { html: string } };
    return generateUserEmailNotificationHtml([{ installments: 12, installment_value: 5000, financed_amount: 40000, is_selected: true }], data).html;
  }
  const { generateUserEmailNotificationHtml } = (await import(/* @vite-ignore */ `${GW}/flowcredi-notifications.ts`)) as { generateUserEmailNotificationHtml: (p: string, c: Data[], d: Data, v: Data) => { html: string } };
  const condition = { status_id: 1, is_selected: true, details: { banco: "Banco A", idProduto: "X", produto: "X", tabela: "SAC", taxaJurosAnual: 11, taxaJurosMensal: 0.9, primeiraParcela: 4000, ultimaParcela: 900 } };
  return generateUserEmailNotificationHtml(FLOW_PRODUCTS[email], [condition], data, { valorImovel: 50000, valorFinanciado: 40000, prazo: 360, protocolo: "protocolo-de-teste" }).html;
}

/** Endereço do botão; sem botão → `null`. */
const hrefOf = (html: string) => /<a href="([^"]*)"[^>]*>\s*Ver minhas simulações/.exec(html)?.[1].replace(/&amp;/g, "&") ?? null;
/** Textos dos botões, por linha de botões. */
const rowsOf = (html: string) =>
  html.split('<table class="btn-row"').slice(1).map((row) => row.slice(0, row.indexOf("</table>")).match(/Consultar oferta|Ver minhas simulações|Continuar pelo WhatsApp/g));

beforeEach(() => {
  frontendUrl = "https://wallet.example.invalid";
  vi.stubGlobal("Deno", { env: { get: (name: string) => (name === "FRONTEND_URL" ? frontendUrl : undefined) } });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("Ver minhas simulações: endereço", () => {
  it.each(PRODUCTS)("%s: abre no produto do e-mail, com o mesmo nome do site e as UTMs", async (email, productId) => {
    const url = new URL(hrefOf(await emailOf(email)) ?? "");
    expect(url.origin + url.pathname).toBe("https://wallet.example.invalid/produtos/simulacoes");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      flow: flowOfProduct(productId), utm_source: "email", utm_medium: "email", utm_campaign: "wallet_minhas_simulacoes",
    });
  });

  it("barra no fim de FRONTEND_URL não muda o endereço", async () => {
    frontendUrl = "https://wallet.example.invalid/";
    expect(hrefOf(await emailOf("cartao"))).toMatch(/^https:\/\/wallet\.example\.invalid\/produtos\/simulacoes\?/);
  });

  it.each([[undefined], [""], ["wallet.example.invalid"], ["javascript:alert(1)"], ["https://"]])("FRONTEND_URL %s: sem o botão, e os outros continuam", async (value) => {
    frontendUrl = value;
    const html = await emailOf("imoveis", true);
    expect(hrefOf(html)).toBeNull();
    expect(rowsOf(html)).toEqual([["Consultar oferta", "Continuar pelo WhatsApp"]]);
    expect(rowsOf(await emailOf("home"))).toEqual([]);
  });
});

describe("Ver minhas simulações: posição", () => {
  it.each<[Email, boolean, string[][]]>([
    ["cartao", false, [["Consultar oferta", "Ver minhas simulações"]]],
    ["veiculos", false, [["Consultar oferta", "Ver minhas simulações"]]],
    ["veiculos", true, [["Consultar oferta", "Continuar pelo WhatsApp"], ["Ver minhas simulações"]]],
    ["imoveis", false, [["Consultar oferta", "Ver minhas simulações"]]],
    ["imoveis", true, [["Consultar oferta", "Continuar pelo WhatsApp"], ["Ver minhas simulações"]]],
    ["home", false, [["Ver minhas simulações"]]],
    ["home", true, [["Ver minhas simulações", "Continuar pelo WhatsApp"]]],
    ["car", false, [["Ver minhas simulações"]]],
    ["car", true, [["Ver minhas simulações", "Continuar pelo WhatsApp"]]],
  ])("%s, WhatsApp %s", async (email, whatsapp, rows) => {
    expect(rowsOf(await emailOf(email, whatsapp))).toEqual(rows);
  });

  it.each(PRODUCTS)("%s: no celular, um embaixo do outro, na largura toda", async (email) => {
    const html = await emailOf(email, true);
    expect(html).toContain("td.btn-col { display:block !important; width:auto !important; }");
    expect(html.match(/<td[^>]*class="[^"]*btn-col/g)).toHaveLength(rowsOf(html).flat().length);
  });
});
