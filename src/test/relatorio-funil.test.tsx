/**
 * @fileoverview Testes do relatório Funil (Backoffice › Relatórios)
 * @path src/test/relatorio-funil.test.tsx
 *
 * Cobre `src/features/reports/FunnelReport.tsx`: passos e retornos do parceiro de cada grupo, percentual sobre as
 * consultas, colunas da tabela e do Excel e a mensagem quando o banco falha. A RPC e o Excel são simulados, sem rede; a
 * contagem feita no banco (`get_backoffice_report_funnel`) não é testada aqui.
 *
 * Histórico:
 * - 01/01/2027: origem do acesso com a Superbid aberta por utm_medium (sourceBarsOf) e `medium` na RPC do baseline.
 * - 01/01/2027: produto sem consulta fica desabilitado nos botões do quadro, sem sumir.
 * - 01/01/2027: gráfico Origem do acesso (UTM source) em cada grupo com consulta, e `sources` na RPC do baseline.
 * - 31/12/2026: linha Total dos gráficos Consultas e Consultas Cartão (v218).
 * - 27/12/2026: criado com o retorno do parceiro no relatório.
 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FunnelReport } from "@/features/reports/FunnelReport";

const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  toast: vi.fn(),
  sheets: {} as Record<string, (string | number)[][]>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("sonner", () => ({ toast: { error: state.toast } }));
vi.mock("xlsx", () => ({
  utils: {
    book_new: () => ({}),
    aoa_to_sheet: (rows: unknown) => rows,
    book_append_sheet: (_book: unknown, rows: (string | number)[][], name: string) => { state.sheets[name] = rows; },
  },
  writeFile: vi.fn(),
}));

/** Contagens de um produto; o que não for informado é zero. */
const counts = (values: Record<string, number>) => ({
  consults: 0, simulated: 0, simulations: 0, conditions: 0, not_sent: 0, sent: 0, approved: 0, pending_response: 0,
  with_issues: 0, denied: 0, error: 0, cancelled: 0, redirected: 0, ...values,
});
const CARROS = counts({ consults: 12, simulated: 8, simulations: 13, approved: 3, denied: 4, error: 1 });
const IMOVEIS = counts({ consults: 40, simulations: 24, conditions: 16, not_sent: 12, sent: 10, pending_response: 5, approved: 4, cancelled: 1 });

/** Resposta da RPC com um produto de cada grupo, no mês e num dia. */
const report = () => ({
  month: "2026-12-01", first_month: "2026-12-01", current_month: "2026-12-01",
  visits: { total: 100, users: 5, no_login: 60, pages: 150 },
  consults: { total: 52, visits: 30, users: 4, pages: 60 },
  consults_by: {},
  products: [
    { id: 2, name: "Fin. Carros", group: "vehicles", ...CARROS },
    { id: 1, name: "Fin. Imobiliário", group: "realestate", ...IMOVEIS },
    { id: 9, name: "Seguro Auto", group: "insurance", ...counts({}) },
  ],
  sources: [
    { product_id: 2, source: "produtos_direct", consults: 9 },
    { product_id: 2, source: "Orgânico", consults: 3 },
    { product_id: 1, source: "sbx-auth-login", consults: 40 },
  ],
  bars: [{ start: "2026-12-10", end: "2026-12-10", by: { vehicles: 12, realestate: 40 }, card: 0, products: [{ id: 2, ...CARROS }, { id: 1, ...IMOVEIS }] }],
});

let root: Root;
let box: HTMLElement;

/** Abre o relatório e espera a resposta. */
async function open() {
  await act(async () => { root.render(<FunnelReport onBack={() => {}} />); });
}
/** Quadro ou tabela pelo começo do título. */
const section = (title: string) => {
  const found = [...box.querySelectorAll("section")].find((s) => s.querySelector("h2")?.textContent?.startsWith(title));
  if (!found) throw new Error(`Sem o quadro ${title}`);
  return found;
};
/** Textos dos elementos, na ordem da tela. */
const texts = (parent: Element, selector: string) => [...parent.querySelectorAll(selector)].map((e) => e.textContent);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  state.rpc.mockReset().mockImplementation(async () => ({ data: report(), error: null }));
  state.toast.mockReset();
  state.sheets = {};
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("relatório Funil", () => {
  it("Carros e Caminhões: simularam e o retorno do parceiro, com percentual sobre as consultas", async () => {
    await open();
    const panel = section("Carros e Caminhões · ").textContent;
    expect(panel).toMatch(/Consultas12.*Simularam866,7%.*Simulações: 13.*Retorno do parceiro.*Pré-aprovadas325,0%.*Negadas433,3%.*Erros18,3%/);
    expect(panel).toContain("A mesma consulta pode ter mais de um retorno.");
  });

  it("origem do acesso (UTM source) embaixo do funil de cada grupo com consulta; sem consulta, não aparece", async () => {
    await open();
    expect(section("Carros e Caminhões · ").textContent).toContain("Origem do acesso (UTM source)");
    expect(section("Imobiliário e Equity · ").textContent).toContain("Origem do acesso (UTM source)");
    expect(section("Seguros · ").textContent).not.toContain("Origem do acesso (UTM source)");
    const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
    const start = baseline.indexOf('CREATE OR REPLACE FUNCTION "public"."get_backoffice_report_funnel"');
    const body = baseline.slice(start, baseline.indexOf("$function$;", start));
    expect(body).toContain("'sources', coalesce(");
    expect(body).toContain("coalesce(nullif(btrim(v.utm_source), ''), 'Orgânico') as source");
  });

  it("origem do acesso: a Superbid se abre por utm_medium logo abaixo dela; as outras UTMs não", async () => {
    const { sourceBarsOf } = await import("@/features/reports/FunnelReport");
    expect(sourceBarsOf([
      { product_id: 2, source: "/produtos", medium: "organic", consults: 2 },
      { product_id: 2, source: "superbid", medium: "banner", consults: 3 },
      { product_id: 3, source: "superbid", medium: "banner", consults: 1 },
      { product_id: 2, source: "superbid", medium: "referral", consults: 1 },
      { product_id: 2, source: "superbid", medium: null, consults: 1 },
    ])).toEqual([
      { name: "superbid", consults: 6, sub: false },
      { name: "↳ banner", consults: 4, sub: true },
      { name: "↳ referral", consults: 1, sub: true },
      { name: "↳ sem utm_medium", consults: 1, sub: true },
      { name: "/produtos", consults: 2, sub: false },
    ]);
    const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
    expect(baseline).toContain("'source', x.source, 'medium', x.medium, 'consults', x.n");
  });

  it("Carros e Caminhões ficam nos botões, o sem consulta desabilitado; Máquinas só com consulta", async () => {
    state.rpc.mockImplementation(async () => {
      const data = report();
      // Caminhões (do título) sem consulta no mês: fica, desabilitado; Máquinas sem consulta: não aparece
      data.products.push({ id: 5, name: "Fin. Caminhões", group: "vehicles", ...counts({}) });
      data.products.push({ id: 3, name: "Fin. Máquinas Agrícolas", group: "vehicles", ...counts({}) });
      return { data, error: null };
    });
    await open();
    const buttons = [...section("Carros e Caminhões · ").querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Carros", "Caminhões"]);
    expect(buttons.filter((b) => b.disabled)).toHaveLength(1);
    expect(section("Carros e Caminhões · ").textContent).toMatch(/Consultas12/);
  });

  it("Imobiliário e Equity: condições, enviadas, os cinco retornos e o apoio", async () => {
    await open();
    const panel = section("Imobiliário e Equity · ").textContent;
    expect(panel).toMatch(/Consulta de condições1640,0%.*Consultou e não enviou: 12.*Enviaram1025,0%.*Canceladas: 1.*Das enviadas.*Pendente de resposta512,5%.*Aprovadas410,0%.*Com pendências00,0%.*Negadas00,0%.*Erros00,0%/);
    expect(panel).not.toContain("mais de um retorno");
  });

  it("tabela: retornos juntos sob o título do grupo e a mesma quantidade de colunas em toda linha", async () => {
    await open();
    const table = section("Imobiliário e Equity por dia");
    expect(texts(table, "thead tr:last-child th")).toEqual([
      "Dia", "Consultas", "Consulta de condições", "Não enviou", "Enviaram", "Pendente de resposta", "Aprovadas", "Com pendências", "Negadas", "Erros",
    ]);
    const title = table.querySelector("thead tr:first-child th");
    expect([title?.textContent, title?.getAttribute("colspan")]).toEqual(["Das enviadas", "5"]);
    expect(texts(table, "tbody td")).toEqual(["10/12", "40", "1640,0%", "1230,0%", "1025,0%", "512,5%", "410,0%", "00,0%", "00,0%", "00,0%"]);
    expect(texts(table, "tfoot td").slice(1)).toEqual(texts(table, "tbody td").slice(1));
    expect(texts(section("Carros e Caminhões por dia"), "thead tr:last-child th")).toEqual(["Dia", "Consultas", "Simularam", "Simulações", "Pré-aprovadas", "Negadas", "Erros"]);
  });

  it("Seguros sem consulta no mês: Auto e Residencial ficam, desabilitados", async () => {
    state.rpc.mockImplementation(async () => {
      const data = report();
      data.products.push({ id: 10, name: "Seguro Residencial", group: "insurance", ...counts({}) });
      return { data, error: null };
    });
    await open();
    const buttons = [...section("Seguros · ").querySelectorAll("button")];
    expect(buttons.map((b) => [b.textContent, b.disabled])).toEqual([["Auto", true], ["Residencial", true]]);
  });

  it("Seguros continua só com Foram ao parceiro", async () => {
    await open();
    expect(texts(section("Seguros por dia"), "thead th")).toEqual([]);
    expect(section("Seguros · ").textContent).toContain("Nenhuma consulta no mês.");
  });

  it("gráfico Consultas: Total do período e de cada grupo; com um grupo, os produtos dele", async () => {
    const data = report();
    const [bar] = data.bars;
    const caminhoes = { id: 5, name: "Fin. Caminhões", group: "vehicles", ...counts({ consults: 3 }) };
    data.products.push(caminhoes);
    data.bars.push({ ...bar, start: "2026-12-11", end: "2026-12-11", by: { vehicles: 3, realestate: 1000 }, products: [caminhoes] });
    state.rpc.mockImplementation(async () => ({ data, error: null }));
    await open();
    expect(section("Consultas · ").textContent).toContain("Total: 1.055 · Carros e Caminhões: 15 · Imobiliário e Equity: 1.040 · Seguros: 0");
    /** Escolhe um grupo nos botões do gráfico. */
    const choose = async (label: string) => {
      const button = [...section("Consultas · ").querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === label);
      await act(async () => { button?.click(); });
    };
    await choose("Carros e Caminhões");
    expect(section("Consultas · Carros e Caminhões").textContent).toContain("Total: 15 · Carros: 12 · Caminhões: 3");
    await choose("Imobiliário e Equity");
    expect(section("Consultas · Imobiliário e Equity").querySelectorAll("p")[1].textContent).toBe("Total: 40");
  });

  it("gráfico Consultas Cartão: só o Total, também quando é zero", async () => {
    await open();
    expect(section("Consultas Cartão").querySelectorAll("p")[1].textContent).toBe("Total: 0");
    const data = report();
    data.bars = [3, 4].map((card, i) => ({ ...data.bars[0], start: `2026-12-1${i}`, end: `2026-12-1${i}`, card }));
    state.rpc.mockImplementation(async () => ({ data, error: null }));
    await act(async () => { [...box.querySelectorAll("button")].find((b) => b.textContent === "Semana")?.click(); });
    expect(section("Consultas Cartão").querySelectorAll("p")[1].textContent).toBe("Total: 7");
  });

  it("Excel: as mesmas colunas da tabela, com Simulações e Canceladas em Imobiliário e Equity", async () => {
    await open();
    const button = [...box.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Excel");
    await act(async () => { button?.click(); });
    await vi.waitFor(() => expect(Object.keys(state.sheets)).toEqual(["Visitas", "Carros e Caminhões", "Imobiliário e Equity", "Seguros"]));
    expect(state.sheets["Carros e Caminhões"]).toEqual([
      ["Início", "Fim", "Produto", "Consultas", "Simularam", "Simulações", "Pré-aprovadas", "Negadas", "Erros"],
      ["10/12/2026", "10/12/2026", "Fin. Carros", 12, 8, 13, 3, 4, 1],
    ]);
    expect(state.sheets["Imobiliário e Equity"]).toEqual([
      ["Início", "Fim", "Produto", "Consultas", "Consulta de condições", "Não enviou", "Enviaram", "Pendente de resposta", "Aprovadas", "Com pendências", "Negadas", "Erros", "Simulações", "Canceladas"],
      ["10/12/2026", "10/12/2026", "Fin. Imobiliário", 40, 16, 12, 10, 5, 4, 0, 0, 0, 24, 1],
    ]);
  });

  it("erro do banco mostra mensagem genérica, sem o detalhe", async () => {
    state.rpc.mockImplementation(async () => ({ data: null, error: { message: "relation simulations" } }));
    await open();
    expect(state.toast).toHaveBeenCalledWith("Não foi possível carregar o relatório.");
  });
});
