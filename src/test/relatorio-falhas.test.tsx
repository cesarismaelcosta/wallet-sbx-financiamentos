/**
 * @fileoverview Testes do relatório Falhas (Backoffice › Relatórios)
 * @path src/test/relatorio-falhas.test.tsx
 *
 * Cobre `src/features/reports/FailuresReport.tsx`: quantidades, situação, listas que dependem uma da outra, páginas, nomes das
 * etapas, ações, origens e motivos, o que fica fora do PDF, Excel em partes e a mensagem quando o banco falha. A RPC e o Excel são
 * simulados, sem rede; a contagem e a regra de cada perfil, feitas no banco (`get_backoffice_report_failures`), não são testadas aqui.
 *
 * Histórico:
 * - 31/12/2026: criado com o relatório (v217).
 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FailuresReport } from "@/features/reports/FailuresReport";

type Row = { created_at: string; product_id: number | null; step: string | null; event: string; origin: string; reason: string | null; status: string; error_message: string | null };
const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  toast: vi.fn(),
  sheet: [] as string[][],
  file: "",
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("sonner", () => ({ toast: { error: state.toast } }));
vi.mock("xlsx", () => ({
  utils: { book_new: () => ({}), aoa_to_sheet: (rows: unknown) => rows, book_append_sheet: (_book: unknown, rows: string[][]) => { state.sheet = rows; } },
  writeFile: (_book: unknown, name: string) => { state.file = name; },
}));

/** Uma falha; o que não for informado é uma demora da Fandi em Carros. */
const row = (over: Partial<Row> = {}): Row => ({
  created_at: "2026-12-10T12:05:00Z", product_id: 2, step: "simulation", event: "simulation_result", origin: "fandi", reason: "timeout",
  status: "failed", error_message: "Sem resposta em 30 segundos", ...over,
});
let rows: Row[];

/** Responde como a RPC: barra com tudo, e lista e total com os filtros e a página pedidos. */
async function answer(_fn: string, args: Record<string, string | number | null>) {
  const found = rows.filter((r) => (args.p_status === null || r.status === args.p_status) && (args.p_product_id === null || r.product_id === args.p_product_id)
    && (args.p_step === null || r.step === args.p_step) && (args.p_origin === null || r.origin === args.p_origin));
  const [limit, offset] = [Number(args.p_limit), Number(args.p_offset)];
  return {
    data: {
      month: "2026-12-01", first_month: "2026-12-01", current_month: "2026-12-01",
      products: [{ id: 1, name: "Fin. Imobiliário" }, { id: 2, name: "Fin. Carros" }, { id: 7, name: "Car Equity" }],
      bars: [{ start: "2026-12-10", end: "2026-12-10", simulations: rows.map((r) => ({ status: r.status, product_id: r.product_id, step: r.step, origin: r.origin, count: 1 })) }],
      total: found.length, rows: found.slice(offset, offset + limit),
    },
    error: null,
  };
}

let root: Root;
let box: HTMLElement;

/** Abre o relatório e espera a resposta. */
async function open() {
  await act(async () => { root.render(<FailuresReport onBack={() => {}} />); });
}
/** Textos dos elementos, na ordem da tela. */
const texts = (parent: Element, selector: string) => [...parent.querySelectorAll(selector)].map((e) => e.textContent);
/** Seção do gráfico (0) ou da tabela (1). */
const section = (index: number) => box.querySelectorAll("section")[index];
/** Linhas da tabela, com as colunas separadas por "|". */
const lines = () => [...section(1).querySelectorAll("tbody tr")].map((tr) => texts(tr, "td").join("|"));
/** Clica no botão com esse texto. */
async function click(text: string) {
  const button = [...box.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === text);
  if (!button) throw new Error(`Sem o botão ${text}`);
  await act(async () => { button.click(); });
}
/** Abre uma lista e devolve as opções; com `option`, escolhe essa. */
async function list(label: string, option?: string) {
  const trigger = box.querySelector<HTMLElement>(`[aria-label="${label}"][role=combobox]`);
  if (!trigger) throw new Error(`Sem a lista ${label}`);
  await act(async () => { trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  const options = [...document.querySelectorAll<HTMLElement>("[role=option]")];
  const names = options.map((o) => o.textContent);
  const target = option ? options.find((o) => o.textContent === option) : undefined;
  if (option && !target) throw new Error(`Sem a opção ${option} em ${names.join()}`);
  await act(async () => {
    (target ?? document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: target ? "Enter" : "Escape", bubbles: true }));
  });
  return names;
}
/** Valor que cada lista mostra: Produto, Etapa e Origem. */
const chosen = () => ["Produto", "Etapa", "Origem"].map((label) => box.querySelector(`[aria-label="${label}"][role=combobox]`)?.textContent);
/** Parâmetros da última busca. */
const last = () => state.rpc.mock.lastCall?.[1];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
  rows = [
    row({ created_at: "2027-01-01T02:59:00Z", product_id: 1, step: "personal_data", event: "proposal_requested", origin: "wallet", reason: "validation_error", status: "refused", error_message: null }),
    row(),
    row({ product_id: 7, step: "credit", origin: "flowcredi", reason: "partner_error" }),
    row({ product_id: null, step: "after_submit", event: "webhook_received", reason: "invalid_signature", status: "refused" }),
    row({ product_id: 1, step: "after_submit", event: "webhook_received", origin: "flowcredi", reason: "duplicate", status: "ignored" }),
  ];
  state.rpc.mockReset().mockImplementation(answer);
  state.toast.mockReset();
  state.sheet = [];
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("relatório Falhas", () => {
  it("abre no mês atual, por dia, com as quantidades e a primeira página", async () => {
    await open();
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("get_backoffice_report_failures", {
      p_month: null, p_period: "day", p_status: null, p_product_id: null, p_step: null, p_origin: null, p_limit: 15, p_offset: 0,
    });
    expect(texts(box, "h2")).toEqual(["Simulações · dez/26", "Falhas das simulações · dez/26"]);
    expect(section(0).textContent).toContain("Total: 5 · Erros: 2 · Recusadas: 2 · Ignoradas: 1");
    expect(texts(section(0), "li")).toEqual(["Erros", "Recusadas", "Ignoradas"]);
    expect(texts(section(0), "[role=radio]")).toEqual(["Todas", "Erros", "Recusadas", "Ignoradas"]);
    expect(section(1).textContent).toContain("1 a 5 de 5");
  });

  it("tabela: hora de São Paulo, tela do Car Equity e traço no que está vazio", async () => {
    await open();
    expect(texts(section(1), "th")).toEqual(["Data", "Produto", "Etapa", "Ação", "Origem", "Motivo", "Situação", "Erro"]);
    expect(lines().slice(0, 4)).toEqual([
      "31/12 23:59|Fin. Imobiliário|Seus dados|Pedido da proposta|Wallet|Dado fora da regra|Recusada|—",
      "10/12 09:05|Fin. Carros|Simulação|Resposta da simulação|Fandi|Demorou demais|Erro|Sem resposta em 30 segundos",
      "10/12 09:05|Car Equity|Seu crédito|Resposta da simulação|FlowCredi|Erro do parceiro|Erro|Sem resposta em 30 segundos",
      "10/12 09:05|—|Após o envio|Retorno do parceiro|Fandi|Assinatura falsa|Recusada|Sem resposta em 30 segundos",
    ]);
  });

  it("Situação muda o gráfico, a tabela e as listas; a linha de cima continua com todas", async () => {
    await open();
    await click("Recusadas");
    expect(last()).toMatchObject({ p_status: "refused", p_offset: 0 });
    expect(texts(section(0), "li")).toEqual(["Recusadas"]);
    expect(section(0).textContent).toContain("Total: 5 · Erros: 2 · Recusadas: 2 · Ignoradas: 1");
    expect(lines()).toHaveLength(2);
    expect(await list("Produto")).toEqual(["Todos os produtos", "Fin. Imobiliário"]);
    expect(await list("Origem")).toEqual(["Todas as origens", "Fandi", "Wallet"]);
  });

  it("cada lista depende das anteriores; a opção que some volta para Todas", async () => {
    await open();
    expect(await list("Produto", "Fin. Imobiliário")).toEqual(["Todos os produtos", "Car Equity", "Fin. Carros", "Fin. Imobiliário"]);
    expect(await list("Etapa", "Após o envio")).toEqual(["Todas as etapas", "Após o envio", "Seus dados"]);
    expect(await list("Origem", "FlowCredi")).toEqual(["Todas as origens", "FlowCredi"]);
    expect(last()).toMatchObject({ p_product_id: 1, p_step: "after_submit", p_origin: "flowcredi" });
    expect(section(0).textContent).toContain("Total: 1 · Erros: 0 · Recusadas: 0 · Ignoradas: 1");
    await click("Erros");
    expect(chosen()).toEqual(["Todos os produtos", "Todas as etapas", "FlowCredi"]);
    expect(last()).toMatchObject({ p_status: "failed", p_product_id: null, p_step: null, p_origin: "flowcredi" });
  });

  it("páginas de 15 linhas; mudar um filtro volta para a primeira", async () => {
    rows = Array.from({ length: 20 }, () => row());
    await open();
    expect(section(1).textContent).toContain("1 a 15 de 20");
    await click("Próxima");
    expect(last()).toMatchObject({ p_limit: 15, p_offset: 15 });
    expect(section(1).textContent).toContain("16 a 20 de 20");
    expect([...box.querySelectorAll("button")].find((b) => b.textContent === "Próxima")?.disabled).toBe(true);
    await click("Erros");
    expect(last()).toMatchObject({ p_status: "failed", p_offset: 0 });
    await click("Próxima");
    await click("Semana");
    expect(last()).toMatchObject({ p_period: "week", p_offset: 0 });
    expect(texts(box, "h2")[1]).toBe("Falhas das simulações · até 30 semanas, terminando em dez/26");
    expect(lines()[0]).toContain("10/12/26 09:05");
  });

  it("todo código que as Edge Functions gravam tem nome na tela", async () => {
    const source = readFileSync("supabase/functions/_shared/simulation-events.ts", "utf8");
    /** Códigos de um tipo do arquivo das Edge Functions. */
    const codes = (type: string) => {
      const text = source.replaceAll("\r", "").split(`export type ${type} =`)[1].split(";\n")[0];
      return [...text.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    };
    const all = {
      event: codes("SimulationEventName"), origin: codes("SimulationEventOrigin"), step: codes("SimulationEventStep"), reason: codes("SimulationEventReason"),
    };
    expect(Object.values(all).map((list) => list.length > 5)).toEqual([true, true, true, true]);
    rows = Object.entries(all).flatMap(([field, list]) => list.map((code) => row({ [field]: code })));
    for (let start = 0; start < rows.length; start += 15) {
      if (start === 0) await open();
      else await click("Próxima");
      for (const text of texts(section(1), "td:not(:last-child)")) expect(text).not.toMatch(/^[a-z]+(_[a-z]+)*$/);
    }
  });

  it("a tabela fica fora do PDF; o gráfico entra", async () => {
    await open();
    expect(section(1).hasAttribute("data-no-print")).toBe(true);
    expect(section(0).closest("[data-no-print]")).toBeNull();
  });

  it("Excel: todas as linhas, em partes, com os filtros da tela e a data inteira", async () => {
    rows = Array.from({ length: 1200 }, (_, i) => row({ status: i < 1100 ? "failed" : "ignored" }));
    await open();
    await click("Erros");
    await click("Excel");
    await vi.waitFor(() => expect(state.file).toBe("Falhas_2026-12.xlsx"));
    expect(state.rpc.mock.calls.slice(-2).map(([, args]) => [args.p_status, args.p_limit, args.p_offset])).toEqual([["failed", 1000, 0], ["failed", 1000, 1000]]);
    expect(state.sheet).toHaveLength(1101);
    expect(state.sheet[1]).toEqual(["10/12/2026 09:05", "Fin. Carros", "Simulação", "Resposta da simulação", "Fandi", "Demorou demais", "Erro", "Sem resposta em 30 segundos"]);
  });

  it("sem falha, mostra a mensagem nos dois quadros; erro do banco mostra mensagem genérica", async () => {
    rows = [];
    await open();
    expect(box.textContent?.match(/Nenhuma falha no período\./g)).toHaveLength(2);
    state.rpc.mockImplementation(async () => ({ data: null, error: { message: "relation simulation_events" } }));
    await click("Mês");
    expect(state.toast).toHaveBeenCalledWith("Não foi possível carregar o relatório.");
  });
});
