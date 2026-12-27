/**
 * @fileoverview Testes do login ao usar o "Voltar" do navegador e na falha ao abrir a página
 * @path src/test/voltar-do-navegador.test.tsx
 *
 * Cobre `src/integrations/auth/FinancialAuthContext.tsx` (página de volta da memória do navegador lê de novo a sessão
 * da aba) e `needsLogin` do `gateway.ts` (só erro de sessão pede login). Login falso, sem rede; o "Voltar" é o evento
 * `pageshow` com `persisted`, o mesmo que o navegador dispara.
 *
 * Histórico:
 * - 27/12/2026: criado com a correção do "Voltar" que perdia o login.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FinancialAuthProvider, useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { needsLogin } from "@/features/financial-hub/core/services/gateway";

/** Token falso com o nome da pessoa, no formato que o contexto lê. */
const fakeToken = (userName: string) => `x.${btoa(JSON.stringify({ userName, login: "teste" }))}.x`;

/** Mostra o que as telas recebem do contexto. */
function Probe() {
  const { sessionToken, userProfile, setSession } = useFinancialAuth();
  return (
    <button onClick={() => setSession(fakeToken("Ana"), "1", { name: "Ana", phone: "completo" })}>
      {sessionToken ? `logado:${userProfile?.name}:${userProfile?.phone ?? ""}` : "sem login"}
    </button>
  );
}

let root: Root;
let box: HTMLElement;

/** O navegador devolve a página: da memória (`persisted`) ou aberta de novo. */
const pageShow = (persisted: boolean) =>
  act(async () => {
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
  });

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sessionStorage.clear();
  box = document.createElement("div");
  root = createRoot(box);
  await act(async () => root.render(<FinancialAuthProvider><Probe /></FinancialAuthProvider>));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("Voltar do navegador", () => {
  it("lista aberta sem login, login feito em outra página da aba: volta logada", async () => {
    expect(box.textContent).toBe("sem login");
    sessionStorage.setItem("session_token", fakeToken("Ana"));
    await pageShow(true);
    expect(box.textContent).toBe("logado:Ana:");
  });

  it("saiu da conta em outra página: volta sem login", async () => {
    await act(async () => box.querySelector("button")!.click());
    expect(box.textContent).toBe("logado:Ana:completo");
    sessionStorage.clear();
    await pageShow(true);
    expect(box.textContent).toBe("sem login");
  });

  it("entrou com outra conta: volta com a conta nova", async () => {
    await act(async () => box.querySelector("button")!.click());
    sessionStorage.setItem("session_token", fakeToken("Bia"));
    await pageShow(true);
    expect(box.textContent).toBe("logado:Bia:");
  });

  it("mesmo login: não mexe no perfil que está na memória", async () => {
    await act(async () => box.querySelector("button")!.click());
    await pageShow(true);
    expect(box.textContent).toBe("logado:Ana:completo");
  });

  it("página aberta normalmente (não veio da memória): nada muda", async () => {
    sessionStorage.setItem("session_token", fakeToken("Ana"));
    await pageShow(false);
    expect(box.textContent).toBe("sem login");
  });
});

describe("falha ao abrir a página, com login", () => {
  it("só erro de sessão pede login", () => {
    expect(["SESSION_EXPIRED", "UNAUTHORIZED", "PROFILE_UNAVAILABLE"].every((code) => needsLogin({ code }))).toBe(true);
    expect(needsLogin({ code: "GATEWAY_ERROR", status: 401 })).toBe(true);
  });

  it("rede, tempo esgotado e erro do servidor mantêm o login", () => {
    expect(needsLogin({ code: "NETWORK_ERROR", status: 0 })).toBe(false);
    expect(needsLogin({ code: "GATEWAY_TIMEOUT", status: 504 })).toBe(false);
    expect(needsLogin({ code: "UPSTREAM_CONNECTION_ERROR", status: 500 })).toBe(false);
    expect([null, undefined, {}].map((e) => needsLogin(e))).toEqual([false, false, false]);
  });
});
