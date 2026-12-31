/**
 * @fileoverview Testes da caixa única das ofertas (veículos, imóveis, Home e Car Equity), na tela e no e-mail
 * @path src/test/caixa-de-oferta.test.tsx
 *
 * Cobre `OfferValues` e `email-offer-box.ts`: entrada só quando existe, o valor uma vez por tamanho de tela (acima da parcela
 * na caixa estreita, na coluna na larga), parcelas iguais e diferentes com as mesmas linhas, o índice do pós-fixado e o lugar
 * do "Ver detalhes"; o card de Minhas simulações (`ConditionOffer`) e os e-mails da Fandi e de imóveis. O jsdom não mede tela:
 * a troca por largura é conferida pelas classes. Valores fictícios; não chama parceiro nem envia e-mail.
 *
 * Histórico:
 * - 30/12/2026: Home e Car Equity de volta ao "Valor solicitado", o que o cliente pediu, no lugar do valor do
 *   empréstimo (v205).
 * - 30/12/2026: criado (v204).
 */
import { act, type ComponentProps, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConditionOffer } from "@/features/financial-hub/components/shared/simulations/ConditionOffer";
import type { ConditionOption } from "@/features/financial-hub/components/shared/simulations/condition-options";
import { OfferValues } from "@/features/financial-hub/components/shared/simulations/OfferValues";

vi.mock("../../supabase/functions/_shared/deps/supabase.ts", () => ({ createClient: vi.fn() }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: vi.fn() }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: vi.fn() }));
vi.mock("../../supabase/functions/_shared/alert.ts", () => ({ sendSystemAlert: vi.fn() }));

let root: Root;
let box: HTMLElement;
/** Desenha a tela. */
const render = (screen: ReactElement) => act(async () => root.render(screen));
/** Texto da tela, com espaço comum. */
const text = () => (box.textContent ?? "").replace(/\u00a0/g, " ");
/** Elementos que ocupam lugar na caixa, na ordem, sem contar os que só trocam de texto. */
const labels = () => [...box.querySelectorAll(".grid > div")].map((c) => c.firstElementChild?.textContent);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("Deno", { env: { get: () => "https://wallet.example.invalid" } });
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("caixa na tela", () => {
  /** Caixa de imóveis, com o "Ver detalhes". */
  const values = (extra: Partial<ComponentProps<typeof OfferValues>> = {}) => (
    <OfferValues
      installments={360} first={1020.4} last={231.1} fixed={false} downPayment={20000} amount={80000} costLabel="CET (SAC)" cost="12,40% a.a." costIndex=" + TR"
      details={<button type="button">Ver detalhes →</button>} {...extra}
    />
  );

  it("com entrada: três colunas, e o índice vai no rótulo do CET", async () => {
    await render(values());
    expect(labels()).toEqual(["Entrada", "Valor financiado", "CET (SAC) + TR"]);
    expect(text()).toContain("360x1ª parcelaR$ 1.020,40aúltima parcelaR$ 231,10");
  });

  it.each([null, undefined, 0])("sem entrada (%s): duas colunas, e o índice ao lado do valor", async (downPayment) => {
    await render(values({ downPayment }));
    expect(labels()).toEqual(["Valor financiado", "CET (SAC)"]);
    expect(text()).toContain("12,40% a.a. + TR");
  });

  it("o valor aparece uma vez por tamanho: acima da parcela só na caixa estreita, na coluna só na larga", async () => {
    await render(values());
    const above = [...box.querySelectorAll("div")].find((d) => /^R\$\s80\.000,00 em$/.test(d.textContent ?? ""));
    const column = [...box.querySelectorAll(".grid > div")][1];
    expect(above?.className).toContain("@min-[400px]:hidden");
    expect(column.className).toMatch(/(^| )hidden .*@min-\[400px\]:block/);
  });

  it("iguais ou diferentes: as mesmas linhas, com o rótulo e o \"Ver detalhes\" só escondidos", async () => {
    await render(values());
    /** Classes que definem a altura de cada bloco da caixa. */
    const rows = () => [...(box.firstElementChild?.children ?? [])].map((e) => e.className.replace(/ ?invisible/g, ""));
    const different = rows();
    await render(values({ first: 890.25, last: 890.25, fixed: true }));
    expect(rows()).toEqual(different);
    expect(text()).toContain("R$ 890,25/mês*");
    expect(text()).not.toContain("última parcela");
    expect([...box.querySelectorAll(".invisible")].map((e) => e.textContent)).toEqual(["1ª parcela", "Ver detalhes →"]);
  });

  it("última parcela não informada: só a 1ª, sem dizer que é igual todo mês", async () => {
    await render(values({ last: null }));
    expect(text()).toContain("1ª parcelaR$ 1.020,40");
    expect(text()).not.toMatch(/última|\/mês/);
  });

  it("sem \"Ver detalhes\" (veículos): nenhum lugar reservado", async () => {
    await render(values({ fixed: true, last: null, details: undefined }));
    expect(box.querySelectorAll(".invisible")).toHaveLength(0);
    expect(text()).toContain("360xR$ 1.020,40/mês*");
  });
});

describe("card de Minhas simulações (Home e Car Equity)", () => {
  /** Opção de teste. */
  const option = (extra: Partial<ConditionOption>): ConditionOption => ({
    id: "1", title: "Price", subtitle: "Pré-fixado", installments: 120, first: 7355.3, last: 7273.86, fixed: false, costLabel: "CET", rate: "20,15% a.a.", rateIndex: "", ...extra,
  });

  it("CET, sem repetir o valor solicitado; \"Ver detalhes\" só com parcelas diferentes, no mesmo lugar", async () => {
    const show = (o: ConditionOption) => render(<ConditionOffer options={[o]} selected={0} onSelect={vi.fn()}><button type="button">Ver detalhes →</button></ConditionOffer>);
    await show(option({}));
    expect(text()).toContain("R$ 7.355,30aúltima parcelaR$ 7.273,86CET 20,15% a.a.");
    expect(text()).not.toContain("Valor solicitado");
    expect(box.querySelector("button")?.closest(".invisible")).toBeNull();
    await show(option({ last: 7355.3, fixed: true }));
    expect(text()).toContain("R$ 7.355,30/mês*CET 20,15% a.a.");
    expect(box.querySelector("button")?.closest(".invisible")).not.toBeNull();
  });
});

describe("caixa no e-mail", () => {
  /** Texto visível no computador: sem o `<style>` e sem o que nasce escondido. */
  const visible = (html: string) =>
    html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<div class="offer-above"[\s\S]*?<\/div>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  type Module = { generateUserEmailNotificationHtml: (...args: unknown[]) => { html: string; attachments: { content_id: string }[] } };
  /** Módulo do e-mail; o caminho em variável não entra na checagem de tipos do site. */
  const load = (file: string) => import(/* @vite-ignore */ `../../supabase/functions/financial-gateway/${file}-notifications.ts`) as Promise<Module>;

  /** Condição de imóveis de teste. */
  const bank = (banco: string, extra: object = {}) => ({
    banco, logoUrl: null, idProduto: "Balcao", produto: "Balcão", tabela: "SAC", prazo: 360, primeiraParcela: 1020.4, ultimaParcela: 231.1, taxaJurosMensal: 0.9,
    taxaJurosAnual: 11.4, cet: 12.4, valorFinanciado: 80000, valorEntrada: 20000, interestRegime: "POS", rateIndexer: "TR", ...extra,
  });
  /** E-mail de imóveis com as condições. */
  const mortgage = async (...details: object[]) =>
    (await load("flowcredi")).generateUserEmailNotificationHtml("mortgage", details.map((d) => ({ details: d })), { entity: { name: "Cliente Teste" } }, { valorImovel: 100000, valorFinanciado: 80000, prazo: 360 });

  it("Fandi: entrada, valor financiado e CET; a entrada é a da resposta, como na tela", async () => {
    const { generateUserEmailNotificationHtml } = await load("fandi");
    const consult = { installments: 48, installment_value: 1756.3, financed_amount: 52000, cet_rate: 2.07, down_payment_amount: 10000 };
    const payload = { entity: { name: "Cliente Teste" }, offer: { offer_value: 62000 }, simulation_details: { requested_value: 62000, down_payment_amount: 9000 } };
    const html = generateUserEmailNotificationHtml([consult], payload).html;
    expect(visible(html)).toContain("48x R$ 1.756,30 /mês*");
    expect(visible(html)).toMatch(/Entrada R\$ 10\.000,00 Valor Financiado R\$ 52\.000,00 CET 2,07% a\.m\./);
    const without = generateUserEmailNotificationHtml([{ ...consult, down_payment_amount: 0 }], payload).html;
    expect(visible(without)).not.toContain("Entrada");
  });

  it("imóveis: cada banco com a sua entrada, sem a frase em cima das caixas", async () => {
    const text = visible((await mortgage(bank("Banco A"), bank("Banco B", { primeiraParcela: 890.25, ultimaParcela: 890.25, tabela: "PRICE", interestRegime: "PRE", rateIndexer: null, valorEntrada: 25000, valorFinanciado: 75000 }))).html);
    expect(text).toMatch(/Banco B · Price 360x R\$ 890,25 \/mês\* Entrada R\$ 25\.000,00 Valor Financiado R\$ 75\.000,00 CET 12,40% a\.a\./);
    expect(text).toMatch(/Banco A · SAC 360x R\$ 1\.020,40 a R\$ 231,10 \* Entrada R\$ 20\.000,00 Valor Financiado R\$ 80\.000,00 CET \+ TR 12,40% a\.a\./);
    expect(text).not.toMatch(/financiados em|de entrada/);
  });

  it("celular: o valor acima da parcela nasce escondido e troca de lugar com a coluna", async () => {
    const { html } = await mortgage(bank("Banco A"));
    expect(html).toMatch(/<div class="offer-above" style="display:none;[^>]*><b[^>]*>R\$\s80\.000,00<\/b> em<\/div>/);
    expect(html).toContain("div.offer-above { display:block !important; } td.offer-amount { display:none !important; }");
    expect(html.match(/class="offer-amount"/g)).toHaveLength(1);
  });

  it("nome do banco com caracteres de HTML sai escapado; com logo, a imagem vai anexada", async () => {
    expect((await mortgage(bank("<b>x</b>"))).html).toContain("&lt;b&gt;x&lt;/b&gt; · SAC");
    const { html, attachments } = await mortgage(bank("Banco A", { logoUrl: "https://x.example.invalid/storage/v1/object/public/logos/a_400_400.png" }));
    expect(html).toContain('src="cid:logo-bank-0"');
    expect(attachments.map((a) => a.content_id)).toContain("logo-bank-0");
  });
});
