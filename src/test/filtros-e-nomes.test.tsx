/**
 * @fileoverview Testes dos filtros do backoffice e dos nomes de parceiros e produtos, lidos só por função do banco
 * @path src/test/filtros-e-nomes.test.tsx
 *
 * Cobre `src/lib/backoffice-filter-options.ts` (Dashboard, Simulações e Consultas), o status de cada banco em `PanelFlowcredi.tsx` e
 * `_shared/partner-product-names.ts`. Quem pode ver o quê é decidido no banco. Banco simulado, sem rede; nenhum dado real.
 *
 * Histórico:
 * - 31/12/2026: criação (v227).
 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PanelFlowcredi } from "@/features/financial-hub/components/shared/renderes/PanelFlowcredi";
import type { SimulationRow } from "@/features/financial-hub/components/shared/types";
import { fetchFilterOptions } from "@/lib/backoffice-filter-options";

const state = vi.hoisted(() => ({ rpc: vi.fn(), sql: vi.fn(), logError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("../../supabase/functions/_shared/db.ts", () => ({ sql: state.sql }));
vi.mock("../../supabase/functions/_shared/logger.ts", () => ({ debugLog: vi.fn(), logError: state.logError }));

const names = await import(/* @vite-ignore */ String("../../supabase/functions/_shared/partner-product-names.ts"));

beforeEach(() => { vi.clearAllMocks(); });

describe("opções dos filtros do backoffice", () => {
  it("vêm de uma função do banco, do jeito que ela mandou", async () => {
    const options = { partners: [{ id: 2, name: "Parceiro X" }], products: [{ id: 7, name: "Produto Y" }], statuses: [{ id: 0, name: "Pendente envio" }] };
    state.rpc.mockResolvedValue({ data: options, error: null });
    expect(await fetchFilterOptions()).toEqual(options);
    expect(state.rpc.mock.calls).toEqual([["get_backoffice_filter_options"]]);
  });

  it.each([
    ["erro do banco", { data: null, error: { message: "fora" } }],
    ["resposta vazia", { data: null, error: null }],
  ])("%s: listas vazias, sem derrubar a tela", async (_name, reply) => {
    state.rpc.mockResolvedValue(reply);
    expect(await fetchFilterOptions()).toEqual({ partners: [], products: [], statuses: [] });
  });

  it.each(["index", "simulations", "consults"])("a tela %s usa a mesma busca", (name) => {
    expect(readFileSync(`src/routes/backoffice.${name}.lazy.tsx`, "utf8")).toContain("await fetchFilterOptions()");
  });
});

describe("detalhe da FlowCredi: nosso status de cada banco", () => {
  /** Desenha o detalhe com dois bancos no último retorno e devolve o texto da tela. */
  async function draw() {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const box = document.createElement("div");
    const root = createRoot(box);
    const simulation = {
      id: "s1", partner_id: 3, product_id: 6,
      simulation_updates: [{ created_at: "2026-12-31T12:00:00Z", simulation_details: { banks: [{ bankCode: "1", bankName: "Banco A", status: "APROVADO" }, { bankCode: "2", bankName: "Banco B", status: "NOVO" }] } }],
    } as unknown as SimulationRow;
    await act(async () => { root.render(<PanelFlowcredi simulation={simulation} />); });
    const text = box.textContent ?? "";
    await act(async () => { root.unmount(); });
    return text;
  }

  it("pela função do banco, com o parceiro da simulação; resposta sem status: Sem de-para", async () => {
    state.rpc.mockResolvedValue({ data: [{ description: " APROVADO ", status: "Pré-aprovado" }], error: null });
    const text = await draw();
    expect(state.rpc.mock.calls).toEqual([["get_backoffice_result_statuses", { p_partner_id: 3 }]]);
    expect(text).toContain("StatusPré-aprovado");
    expect(text).toContain("StatusSem de-para");
  });

  it("banco fora: o detalhe abre, com o Status vazio", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: "fora" } });
    const text = await draw();
    expect(text).toContain("Banco A");
    expect(text).toContain("Status—");
    expect(text).not.toContain("Sem de-para");
  });
});

describe("nomes de parceiros e produtos nas Edge Functions", () => {
  it("ids como texto; o nome do parceiro pelo número", async () => {
    state.sql.mockResolvedValue([{ result: { partners: [{ id: 3, name: "Parceiro X" }], products: [{ id: 7, name: "Produto Y" }] } }]);
    expect(await names.getPartnerProductNames()).toEqual({ partners: [{ id: "3", name: "Parceiro X" }], products: [{ id: "7", name: "Produto Y" }] });
    expect(await names.getPartnerName(3)).toBe("Parceiro X");
    expect(await names.getPartnerName(9)).toBe("9");
    expect(state.sql.mock.calls[0][0].join("?")).toContain("public.get_partner_product_names()");
  });

  it("banco fora: listas vazias, o número no lugar do nome e o erro no log", async () => {
    state.sql.mockRejectedValue(new Error("banco fora"));
    expect(await names.getPartnerProductNames()).toEqual({ partners: [], products: [] });
    expect(await names.getPartnerName(3)).toBe("3");
    expect(state.logError).toHaveBeenCalledTimes(2);
  });
});
