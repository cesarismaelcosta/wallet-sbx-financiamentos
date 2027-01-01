/**
 * @fileoverview Testes do painel "Passos" das telas Simulações e Consultas
 * @path src/test/painel-passos.test.tsx
 *
 * Cobre `src/components/backoffice/StepsPanel.tsx`: qual RPC é chamada para a simulação e para a consulta, a linha compacta
 * (etapa, quem fez, tela e situação com texto), a seta que abre o resto do passo, o conteúdo do passo só quando o banco manda
 * (admin) e a mensagem de erro. Banco simulado, sem rede; nenhum dado real.
 *
 * Histórico:
 * - 01/01/2027: criação.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));

import { StepsPanel, type StepRow } from "@/components/backoffice/StepsPanel";

/** Um passo, com o que não interessa ao teste vazio. */
const step = (over: Partial<StepRow>): StepRow => ({
  id: "1",
  created_at: "2027-01-01T14:43:06.491Z",
  processed_at: null,
  origin: "wallet",
  event: "simulation_requested",
  step: "simulation",
  status: "success",
  reason: null,
  error_message: null,
  http_status: null,
  product_id: 2,
  country: "BR",
  state: "RJ",
  city: "Rio de Janeiro",
  device_type: "Desktop",
  operating_system: "Windows",
  raw_payload: null,
  ...over,
});

let root: Root;
let box: HTMLDivElement;

beforeEach(() => {
  state.rpc.mockReset();
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});

afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  document.body.innerHTML = "";
});

/** Abre o painel e espera a resposta do banco. */
async function open(source: Parameters<typeof StepsPanel>[0]["source"]) {
  await act(async () => {
    root.render(<StepsPanel source={source} subtitle="Carros de 01/01/27" onClose={() => {}} />);
  });
  await act(async () => {});
  return document.body;
}

describe("painel Passos", () => {
  it("simulação: chama a RPC da simulação e mostra etapa, quem fez, tela e situação em texto", async () => {
    state.rpc.mockResolvedValue({
      data: {
        rows: [
          step({}),
          step({
            id: "2",
            origin: "fandi",
            event: "partner_session",
            status: "failed",
            reason: "partner_error",
            error_message: "Fandi respondeu HTTP 503, sem JSON.",
            http_status: 503,
          }),
        ],
      },
      error: null,
    });
    const page = await open({ kind: "simulation", simulationId: "sim-1" });
    expect(state.rpc).toHaveBeenCalledWith("get_backoffice_simulation_events", {
      p_simulation_id: "sim-1",
    });
    expect(page.textContent).toContain("Passos da simulação");
    expect(page.textContent).toContain("Pedido da simulação");
    expect(page.textContent).toContain("Abertura da sessão");
    expect(page.textContent).toContain("Fandi");
    expect(page.textContent).toContain("Sucesso");
    expect(page.textContent).toContain("Erro");
    // Fechado: o detalhe não aparece
    expect(page.textContent).not.toContain("HTTP 503, sem JSON");
  });

  it("a seta abre o motivo, a mensagem e o código HTTP; sem conteúdo do banco, não mostra o conteúdo do passo", async () => {
    state.rpc.mockResolvedValue({
      data: {
        rows: [
          step({
            origin: "fandi",
            event: "partner_session",
            status: "failed",
            reason: "partner_error",
            error_message: "Fandi respondeu HTTP 503, sem JSON.",
            http_status: 503,
          }),
        ],
      },
      error: null,
    });
    const page = await open({ kind: "simulation", simulationId: "sim-1" });
    const toggle = page.querySelector("button[aria-expanded]") as HTMLButtonElement;
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(page.textContent).toContain("Erro do parceiro");
    expect(page.textContent).toContain("Fandi respondeu HTTP 503, sem JSON.");
    expect(page.textContent).toContain("503");
    expect(page.textContent).toContain("Rio de Janeiro / RJ / BR");
    expect(page.textContent).not.toContain("Conteúdo do passo");
  });

  it("admin: o conteúdo do passo vem do banco e aparece no bloco que abre e fecha", async () => {
    state.rpc.mockResolvedValue({
      data: { rows: [step({ raw_payload: { call: "guid", http_status: 503 } })] },
      error: null,
    });
    const page = await open({ kind: "simulation", simulationId: "sim-1" });
    await act(async () =>
      (page.querySelector("button[aria-expanded]") as HTMLButtonElement).click(),
    );
    expect(page.textContent).toContain("Conteúdo do passo");
    expect(page.querySelector("pre")?.textContent).toContain('"call": "guid"');
  });

  it("consulta: chama a RPC da consulta pela atualização da visita", async () => {
    state.rpc.mockResolvedValue({ data: { rows: [] }, error: null });
    const page = await open({ kind: "consult", visitUpdateId: "upd-1" });
    expect(state.rpc).toHaveBeenCalledWith("get_backoffice_consult_events", {
      p_visit_update_id: "upd-1",
    });
    expect(page.textContent).toContain("Passos da consulta");
    expect(page.textContent).toContain("Nenhum passo gravado.");
  });

  it("fora do escopo ou erro do banco: mensagem, sem lista", async () => {
    state.rpc.mockResolvedValue({ data: { error: "not_found" }, error: null });
    const page = await open({ kind: "simulation", simulationId: "outra" });
    expect(page.textContent).toContain("Não foi possível carregar os passos.");
  });
});
