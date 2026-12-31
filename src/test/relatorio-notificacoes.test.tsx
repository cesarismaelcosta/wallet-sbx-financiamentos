/**
 * @fileoverview Testes do relatório Notificações (Backoffice › Relatórios)
 * @path src/test/relatorio-notificacoes.test.tsx
 *
 * Cobre `src/features/reports/NotificationsReport.tsx`: quadros, segundo nível de botões, situação, motivos dos alertas,
 * período do calendário, perfil viewer, Excel e a mensagem quando o banco falha. A RPC e o Excel são simulados, sem rede; a
 * contagem feita no banco (`get_backoffice_report_notifications`) não é testada aqui.
 *
 * Histórico:
 * - 30/12/2026: criado com o relatório (v202).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsReport } from "@/features/reports/NotificationsReport";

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

/** Resposta da RPC com um dia: e-mails de três grupos, dois tipos de alerta e os dois destinos do Screening. */
const report = () => ({
  month: "2026-12-01", first_month: "2026-12-01", current_month: "2026-12-01", full_access: true,
  products: [
    { id: 1, name: "Fin. Imobiliário", group: "realestate" }, { id: 2, name: "Fin. Carros", group: "vehicles" },
    { id: 5, name: "Fin. Caminhões", group: "vehicles" }, { id: 8, name: "Cartão de Crédito", group: "card" },
  ],
  bars: [{
    start: "2026-12-10", end: "2026-12-10",
    transactional: [
      { group: "vehicles", product_id: 2, sent: 7, failed: 1 }, { group: "vehicles", product_id: 5, sent: 3, failed: 0 },
      { group: "vehicles", product_id: null, sent: 2, failed: 0 }, { group: "card", product_id: 8, sent: 4, failed: 0 },
    ],
    alerts: [{ type: "INTEGRATION", sent: 6, failed: 2 }, { type: "SECURITY", sent: 2, failed: 0 }],
    screening: [{ audience: "internal", sent: 5, failed: 0 }, { audience: "external", sent: 3, failed: 0 }],
  }],
  reasons: [
    { type: "INTEGRATION", reason: "offer_search_error", sent: 5, failed: 1 }, { type: "INTEGRATION", reason: "gate_integration_error", sent: 1, failed: 1 },
    { type: "SECURITY", reason: "gate_session_expired", sent: 2, failed: 0 },
  ],
});

let root: Root;
let box: HTMLElement;

/** Abre o relatório e espera a resposta. */
async function open() {
  await act(async () => { root.render(<NotificationsReport onBack={() => {}} />); });
}
/** Quadro pelo começo do título. */
const section = (title: string) => {
  const found = [...box.querySelectorAll("section")].find((s) => s.querySelector("h2")?.textContent?.startsWith(title));
  if (!found) throw new Error(`Sem o quadro ${title}`);
  return found;
};
/** Textos dos elementos, na ordem da tela. */
const texts = (parent: Element, selector: string) => [...parent.querySelectorAll(selector)].map((e) => e.textContent);
/** Clica no botão com esse texto. */
async function click(parent: Element, text: string) {
  const button = [...parent.querySelectorAll<HTMLElement>("button, [role=option]")].find((b) => b.textContent?.trim().startsWith(text));
  if (!button) throw new Error(`Sem o botão ${text}`);
  await act(async () => { button.click(); });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T01:30:00Z") }); // 30/12, 22h30 em São Paulo
  state.rpc.mockReset().mockImplementation(async () => ({ data: report(), error: null }));
  state.toast.mockReset();
  state.sheets = {};
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("relatório Notificações", () => {
  it("abre no mês atual, por dia, com os motivos dos últimos 30 dias no horário de São Paulo", async () => {
    await open();
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("get_backoffice_report_notifications", { p_month: null, p_period: "day", p_alert_from: "2026-12-01", p_alert_to: "2026-12-30" });
    expect(texts(box, "h2")).toEqual(["Transacional · dez/26", "Alerta · dez/26", "Screening · dez/26", "Motivos dos alertas · 01/12 a 30/12"]);
  });

  it("Todos: só os grupos na legenda e nenhum segundo nível de botões", async () => {
    await open();
    const panel = section("Transacional");
    expect(panel.textContent).toContain("Total: 17 · Enviadas: 16 · Erro: 1");
    expect(texts(panel, "li")).toEqual(["Carros e Caminhões", "Imobiliário e Equity", "Cartão"]);
    expect(texts(panel, "button")).toEqual(["Todos", "Carros e Caminhões", "Imobiliário e Equity", "Cartão"]);
    expect(texts(section("Alerta"), "button")).toEqual(["Todos", "Acesso", "Integração", "Operação", "Segurança"]);
    expect(texts(section("Screening"), "button")).toEqual(["Todos", "Interno", "Externo"]);
  });

  it("um grupo escolhido abre os produtos com e-mail; desmarcar muda os números e o último não desmarca", async () => {
    await open();
    await click(section("Transacional"), "Carros e Caminhões");
    const panel = section("Transacional · Carros e Caminhões");
    expect(texts(panel, "button").slice(4)).toEqual(["Carros", "Caminhões", "Sem produto"]);
    expect(panel.textContent).toContain("Total: 13 · Enviadas: 12 · Erro: 1");
    const products = panel.querySelector('[aria-label="Produtos de Carros e Caminhões"]') as Element;
    await click(products, "Carros");
    await click(products, "Sem produto");
    expect(texts(panel, "li")).toEqual(["Caminhões"]);
    await click(products, "Caminhões");
    expect(panel.textContent).toContain("Total: 3 · Enviadas: 3 · Erro: 0");
  });

  it("Cartão, Alerta e Screening não têm segundo nível", async () => {
    await open();
    await click(section("Transacional"), "Cartão");
    await click(section("Alerta"), "Integração");
    await click(section("Screening"), "Externo");
    expect(texts(section("Transacional · Cartão"), "button")).toHaveLength(4);
    expect(section("Alerta · Integração").textContent).toContain("Total: 8 · Enviadas: 6 · Erro: 2");
    expect(texts(section("Alerta · Integração"), "button")).toHaveLength(5);
    expect(texts(section("Screening · Externo"), "button")).toHaveLength(3);
  });

  it("motivos: com mais de um tipo, o tipo e os motivos dele; com um só, apenas os motivos", async () => {
    await open();
    expect(texts(section("Motivos"), "tbody tr")).toEqual([
      "Integração880,0%", "Erro na busca de ofertas660,0%", "Gate: falha na jornada220,0%", "Segurança220,0%", "Gate: login inválido220,0%",
    ]);
    expect(texts(section("Motivos"), "tfoot tr")).toEqual(["Total10100,0%"]);
    for (const type of ["Acesso", "Operação", "Segurança"]) await click(section("Motivos"), type);
    expect(texts(section("Motivos"), "tbody tr")).toEqual(["Erro na busca de ofertas675,0%", "Gate: falha na jornada225,0%"]);
    await click(section("Motivos"), "Integração");
    expect(texts(section("Motivos"), "tfoot tr")).toEqual(["Total8100,0%"]);
  });

  it("Situação muda gráficos e motivos sem nova busca; Período do alto não muda o período dos motivos", async () => {
    await open();
    await click(box, "Erro");
    expect(state.rpc).toHaveBeenCalledTimes(1);
    expect(section("Screening").textContent).toContain("Nenhuma notificação com erro no período.");
    expect(texts(section("Motivos"), "tfoot tr")).toEqual(["Total2100,0%"]);
    await click(box, "Semana");
    expect(state.rpc).toHaveBeenLastCalledWith("get_backoffice_report_notifications", { p_month: null, p_period: "week", p_alert_from: "2026-12-01", p_alert_to: "2026-12-30" });
    expect(section("Motivos").querySelector("h2")?.textContent).toBe("Motivos dos alertas · 01/12 a 30/12");
  });

  it("período dos motivos: opções prontas e calendário em português, com no máximo 30 dias", async () => {
    await open();
    await click(section("Motivos"), "Período: 30 dias");
    await click(document.body, "Todo o período");
    expect(state.rpc).toHaveBeenLastCalledWith("get_backoffice_report_notifications", expect.objectContaining({ p_alert_from: null, p_alert_to: null }));
    expect(section("Motivos").querySelector("h2")?.textContent).toBe("Motivos dos alertas · todo o período");
    await click(section("Motivos"), "Período: Tudo");
    /** Clica num dia do calendário, pela data. */
    const day = async (label: string) => {
      const button = [...document.querySelectorAll<HTMLElement>("[data-slot=calendar] button, .rdp-root button, button")].find((b) => b.getAttribute("aria-label")?.includes(label));
      if (!button) throw new Error(`Sem o dia ${label}`);
      await act(async () => { button.click(); });
    };
    await day("30 de novembro de 2026");
    expect(state.rpc).toHaveBeenLastCalledWith("get_backoffice_report_notifications", expect.objectContaining({ p_alert_from: "2026-11-30", p_alert_to: "2026-11-30" }));
    await day("31 de dezembro de 2026");
    expect(state.rpc).toHaveBeenLastCalledWith("get_backoffice_report_notifications", expect.objectContaining({ p_alert_from: "2026-11-30", p_alert_to: "2026-12-30" }));
  });

  it("viewer vê só o Transacional dos produtos liberados, também no Excel", async () => {
    state.rpc.mockImplementation(async () => {
      const data = report();
      return { data: { ...data, full_access: false, products: data.products.filter((p) => p.id === 8), reasons: [], bars: data.bars.map((b) => ({ ...b, transactional: b.transactional.slice(3), alerts: [], screening: [] })) }, error: null };
    });
    await open();
    expect(texts(box, "h2")).toEqual(["Transacional · dez/26"]);
    expect(texts(section("Transacional"), "button")).toEqual(["Todos", "Cartão"]);
    await click(box, "Excel");
    await vi.waitFor(() => expect(Object.keys(state.sheets)).toEqual(["Transacional"]));
  });

  it("Excel: uma aba por quadro, com Total, Enviadas e Erro", async () => {
    await open();
    await click(box, "Excel");
    await vi.waitFor(() => expect(Object.keys(state.sheets)).toEqual(["Transacional", "Alerta", "Screening", "Motivos dos alertas"]));
    expect(state.sheets.Transacional.slice(0, 2)).toEqual([
      ["Início", "Fim", "Grupo", "Produto", "Total", "Enviadas", "Erro"], ["10/12/2026", "10/12/2026", "Carros e Caminhões", "Fin. Carros", 8, 7, 1],
    ]);
    expect(state.sheets.Transacional[3][3]).toBe("Sem produto");
    expect(state.sheets.Alerta[1]).toEqual(["10/12/2026", "10/12/2026", "Integração", 8, 6, 2]);
    expect(state.sheets.Screening[2]).toEqual(["10/12/2026", "10/12/2026", "Externo", 3, 3, 0]);
    expect(state.sheets["Motivos dos alertas"][1]).toEqual(["01/12 a 30/12", "Integração", "Erro na busca de ofertas", 6, 5, 1, "60,0%"]);
  });

  it("erro do banco mostra mensagem genérica, sem o detalhe", async () => {
    state.rpc.mockImplementation(async () => ({ data: null, error: { message: "relation notifications" } }));
    await open();
    expect(state.toast).toHaveBeenCalledWith("Não foi possível carregar o relatório.");
  });
});
