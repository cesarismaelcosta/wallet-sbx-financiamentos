/**
 * @fileoverview Testes do relatório Origem, em Relatórios
 * @path src/test/origem-nos-relatorios.test.tsx
 *
 * Cobre `backoffice.reports.lazy.tsx` (cartões em ordem alfabética, com Origem), `OriginReport.tsx` (Excel com as abas País,
 * UF e Município), o menu sem a tela antiga e a função do banco no baseline (qualquer perfil do backoffice, como os outros
 * relatórios). Banco, gráficos e Excel simulados.
 *
 * Histórico:
 * - 01/01/2027: criado.
 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  sheets: [] as { name: string; rows: unknown[][] }[],
  file: "",
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/features/financial-hub/components/shared/renderes/ChartsOrigin", () => ({
  default: () => null,
}));
vi.mock("@/features/reports/PdfButton", () => ({
  PdfButton: () => <button type="button">PDF</button>,
}));
vi.mock("xlsx", () => ({
  utils: {
    book_new: () => ({}),
    aoa_to_sheet: (rows: unknown[][]) => rows,
    book_append_sheet: (_book: unknown, rows: unknown[][], name: string) =>
      mocks.sheets.push({ name, rows }),
  },
  writeFile: (_book: unknown, file: string) => {
    mocks.file = file;
  },
}));

/** Resposta da RPC com 2 municípios no mesmo país e UF (totais fictícios). */
const DATA = {
  first_month: "2026-08-01",
  current_month: "2027-01-01",
  reference_month: "2027-01-01",
  chart_start: "2026-12-02",
  chart_end: "2027-01-01",
  rows: [
    {
      country: "BR",
      state: "Rio de Janeiro",
      city: "Rio de Janeiro",
      day_counts: { "2027-01-01": 3 },
      month_counts: [0, 0, 0, 0, 1, 3],
    },
    {
      country: "BR",
      state: "Rio de Janeiro",
      city: "Niterói",
      day_counts: {},
      month_counts: [0, 0, 0, 0, 2, 1],
    },
  ],
};

let root: Root;
let box: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  mocks.rpc.mockReset().mockResolvedValue({ data: DATA, error: null });
  mocks.sheets = [];
  mocks.file = "";
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("Relatórios: cartão Origem", () => {
  it("cartões em ordem alfabética, com Origem entre Notificações e Publicações", () => {
    const code = readFileSync("src/routes/backoffice.reports.lazy.tsx", "utf8");
    const titles = [...code.matchAll(/title: "([^"]+)"/g)].map((m) => m[1]);
    expect(titles).toEqual(["Falhas", "Funil", "Notificações", "Origem", "Publicações"]);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, "pt-BR")));
  });

  it("a tela antiga saiu do menu e das rotas", () => {
    expect(readFileSync("src/routes/backoffice.lazy.tsx", "utf8")).not.toContain(
      'to: "/backoffice/origin"',
    );
    expect(() => readFileSync("src/routes/backoffice.origin.lazy.tsx")).toThrow();
  });

  it("a função do banco aceita qualquer perfil do backoffice, como os outros relatórios", () => {
    const baseline = readFileSync("supabase/migrations/20261217210000_baseline.sql", "utf8");
    const start = baseline.indexOf(
      'CREATE OR REPLACE FUNCTION "public"."get_backoffice_visit_origins"',
    );
    const body = baseline.slice(start, baseline.indexOf("$$;", start));
    expect(body).toContain("IF v_actor.role IS NULL THEN");
    expect(body).not.toContain("!= 'admin'");
  });
});

describe("Relatório Origem", () => {
  it("volta para Relatórios, tem Excel e PDF no alto e exporta as três tabelas", async () => {
    const { OriginReport } = await import("@/features/reports/OriginReport");
    const onBack = vi.fn();
    await act(async () => root.render(<OriginReport onBack={onBack} />));
    const buttons = [...box.querySelectorAll("button")];
    const text = buttons.map((b) => b.textContent?.trim());
    expect(text).toEqual(expect.arrayContaining(["Relatórios", "Excel", "PDF"]));
    expect(mocks.rpc).toHaveBeenCalledWith("get_backoffice_visit_origins", {
      p_reference_month: null,
    });

    await act(async () => buttons.find((b) => b.textContent?.trim() === "Excel")!.click());
    expect(mocks.sheets.map((s) => s.name)).toEqual(["País", "UF", "Município"]);
    expect(mocks.sheets[0].rows[0]).toEqual([
      "País",
      "08/2026",
      "09/2026",
      "10/2026",
      "11/2026",
      "12/2026",
      "01/2027",
      "Total",
    ]);
    expect(mocks.sheets[0].rows[1]).toEqual(["BR", 0, 0, 0, 0, 3, 4, 7]);
    expect(mocks.sheets[2].rows.map((r) => r[0])).toEqual([
      "Município (Rio de Janeiro)",
      "Rio de Janeiro",
      "Niterói",
    ]);
    expect(mocks.file).toBe("Origem_2027-01.xlsx");

    await act(async () => buttons.find((b) => b.textContent?.trim() === "Relatórios")!.click());
    expect(onBack).toHaveBeenCalled();
  });
});
