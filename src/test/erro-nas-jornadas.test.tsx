/**
 * @fileoverview Testes do erro nas jornadas: o que a tela mostra e para onde o cliente volta
 * @path src/test/erro-nas-jornadas.test.tsx
 *
 * Cobre `shared/error-view.ts` (texto e código de cada erro), `core/services/gateway.ts` (limite de uso e servidor fora
 * voltam para a mesma página; sessão vencida vai para o login), `shared/ErrorCountdown.tsx` (contagem, aba escondida,
 * dentro de outra tela) e `WizardEngine` com um passo que não existe. Rede e relógio simulados.
 *
 * Histórico:
 * - 28/12/2026: criação.
 */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));
vi.mock("@/features/financial-hub/components/shared/WizardProvider", () => ({ useWizard: () => ({ state: { meta: { step: 9 } } }) }));

import { ErrorCountdown } from "@/features/financial-hub/components/shared/ErrorCountdown";
import { errorView, UNAVAILABLE_MESSAGE } from "@/features/financial-hub/components/shared/error-view";
import { WizardEngine } from "@/features/financial-hub/components/shared/WizardEngine";
import { callOrchestrator, callSimulation, type GatewayErrorResponse } from "@/features/financial-hub/core/services/gateway";

/** Caminho da jornada aberta durante os testes. */
const PAGE = "/financiamentos/veiculos?visit_id=v1&visit_update_id=u1";

/** Erro que a chamada ao servidor lança quando ele responde com este status e corpo. */
async function errorFor(status: number, body: string): Promise<GatewayErrorResponse> {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status })));
  return callSimulation({ visit_id: "v1" }).then(
    () => { throw new Error("A chamada deveria falhar"); },
    (error: GatewayErrorResponse) => error,
  );
}

let root: Root;
let box: HTMLElement;

/** Desenha o componente na página de teste. */
function show(element: ReactElement) {
  act(() => { root.render(element); });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState({}, "", PAGE);
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("para onde o cliente volta", () => {
  const unavailable = JSON.stringify({ success: false, code: "SERVICE_UNAVAILABLE", message: UNAVAILABLE_MESSAGE });

  it.each([429, 503, 500])("status %i sem endereço do servidor: a mesma página, nunca o login", async (status) => {
    const error = await errorFor(status, unavailable);
    expect(error.fallback_url).toBe(PAGE);
    expect(error.message).toBe(UNAVAILABLE_MESSAGE);
  });

  it("queda de rede: a mesma página", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(callOrchestrator({ action: "VISIT" }, "POST")).rejects.toMatchObject({ code: "NETWORK_ERROR", fallback_url: PAGE });
  });

  it("sessão vencida sem endereço do servidor: o login", async () => {
    const error = await errorFor(401, JSON.stringify({ success: false, code: "SESSION_EXPIRED", message: "Sua sessão expirou." }));
    expect(error.fallback_url).toContain("/accounts/signin");
  });

  it("endereço mandado pelo servidor vale mais que o padrão", async () => {
    const error = await errorFor(500, JSON.stringify({ success: false, code: "X", message: "Y", fallback_url: "/produtos" }));
    expect(error.fallback_url).toBe("/produtos");
  });
});

describe("o que o cliente lê", () => {
  it("resposta em inglês da plataforma: só a indisponibilidade e o código", async () => {
    const error = await errorFor(546, JSON.stringify({ code: "WORKER_LIMIT", message: "Function failed due to not having enough compute resources" }));
    expect(errorView(error)).toMatchObject({ message: UNAVAILABLE_MESSAGE, detail: "WORKER_LIMIT" });
  });

  it("resposta que não é JSON: a indisponibilidade, sem o número do status no texto", async () => {
    const error = await errorFor(502, "<html>Bad Gateway</html>");
    expect(errorView(error).message).toBe(UNAVAILABLE_MESSAGE);
  });

  it("erro do navegador: nunca o texto técnico, só o nome entre parênteses", () => {
    expect(errorView(new TypeError("Cannot read properties of undefined"))).toEqual({ message: UNAVAILABLE_MESSAGE, detail: "TypeError" });
  });

  it("regra de valor, sessão e oferta: o texto do servidor, sem código", () => {
    expect(errorView({ code: "BUSINESS_ERROR", message: "Informe a placa do veículo." })).toEqual({ title: undefined, message: "Informe a placa do veículo.", detail: undefined });
    expect(errorView({ code: "SESSION_EXPIRED", message: "Sua sessão expirou." })).toMatchObject({ title: "Sessão Expirada", detail: undefined });
    expect(errorView({ code: "OFFER_NOT_AVAILABLE", message: "Oferta fora." })).toMatchObject({ title: "Oferta Indisponível", detail: undefined });
  });
});

describe("tela padrão de erro", () => {
  it("conta 5 segundos e tenta de novo; com a aba escondida, a contagem para", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    show(<ErrorCountdown message="Falhou." onRetry={retry} />);
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(box.textContent).toContain("Tentando novamente em 5s");
    expect(retry).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    for (let second = 0; second < 5; second++) act(() => { vi.advanceTimersByTime(1000); });
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("avisa o leitor de tela; dentro de outra tela não ocupa a altura toda", () => {
    show(<ErrorCountdown message="Falhou." onRetry={() => {}} />);
    expect(box.querySelector("[role=alert]")?.className).toContain("min-h-screen");
    show(<ErrorCountdown inline message="Falhou." onRetry={() => {}} />);
    expect(box.querySelector("[role=alert]")?.className).not.toContain("min-h-screen");
  });

  it("passo que não existe na jornada: a tela padrão, com o passo entre parênteses", () => {
    show(<WizardEngine manifest={{ steps: {} } as never} />);
    expect(box.textContent).toContain("Não foi possível abrir esta etapa. (passo 9 não encontrado)");
    expect(box.textContent).toContain("Retornar agora");
  });
});
