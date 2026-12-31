/**
 * @fileoverview Testes do login por cookie no site: quem está logado, outra aba, chegada com login e "Sair"
 * @path src/test/login-por-cookie.test.tsx
 *
 * Cobre `FinancialAuthContext.tsx`, `src/services/cookie-session.ts`, `exchange.ts` e `auth.ts` com o site e a API no mesmo
 * domínio (`USE_COOKIE` ligado). O servidor é simulado: guarda o cookie como o navegador e só o entrega a chamada com
 * `credentials: "include"`. Sem rede.
 *
 * Histórico:
 * - 30/12/2026: a Edge Function `sbx-session` passa a se chamar `wallet-session` (v214).
 * - 30/12/2026: criado com o login por cookie (v211).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FinancialAuthProvider, useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { useHandoffRedeem } from "@/features/financial-hub/core/hooks/useHandoffRedeem";
import { autenticateWalletsbX } from "@/services/auth";
import { authHeaders, getTokenForPayload } from "@/services/session";

vi.mock("@/services/session", async (original) => {
  const real = await original<typeof import("@/services/session")>();
  return {
    ...real,
    USE_COOKIE: true,
    fetchOptions: { credentials: "include" },
    sessionModeField: () => ({ session_mode: "cookie" }),
    authHeaders: () => ({}),
    getTokenForPayload: () => "",
  };
});

/** Quem está logado neste navegador (o cookie), ou null. */
let cookieOwner: string | null;
let backoffice: boolean;
/** Falhas seguidas que o servidor vai dar. */
let failures: number;
let calls: string[];
let bodies: string[];

/** Faz o papel do servidor e do navegador com o cookie. */
async function network(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const name = String(input).split("/functions/v1/")[1];
  calls.push(`${init?.method} ${name}`);
  bodies.push(String(init?.body ?? ""));
  expect(init?.credentials).toBe("include");
  if (failures > 0) {
    failures--;
    throw new TypeError("sem rede");
  }
  if (name === "wallet-session" && init?.method === "POST") {
    cookieOwner = null;
    return Response.json({ success: true });
  }
  if (name === "wallet-session") {
    return Response.json(cookieOwner ? { success: true, authenticated: true, user: { name: cookieOwner, login: cookieOwner.toLowerCase(), backoffice_access: backoffice } } : { success: true, authenticated: false });
  }
  if (name === "sbx-auth-exchange") {
    cookieOwner = "Ana";
    return Response.json({ success: true, environment: "production" });
  }
  if (name === "sbx-auth") {
    cookieOwner = "Ana";
    return Response.json({ success: true, userId: "1", user_profile: { name: "Ana", login: "ana", phone: "completo" } });
  }
  throw new Error(`Chamada inesperada: ${name}`);
}

let seen: string[];
/** Mostra o que as telas recebem do contexto. */
function Probe() {
  const { sessionToken, userProfile, isLoading, setSession, logout } = useFinancialAuth();
  const { isExchanging } = useHandoffRedeem();
  const text =
    isLoading || isExchanging ? "esperando" : sessionToken ? `logado:${userProfile?.name}:${userProfile?.backofficeAccess === true}` : "sem login";
  seen.push(text);
  return (
    <>
      <p>{text}</p>
      <button
        onClick={async () => {
          const reply = await autenticateWalletsbX("ana", "senha-de-teste", "production");
          setSession(reply.session_token, reply.userId, reply.user_profile);
        }}
      >
        Entrar
      </button>
      <button onClick={() => logout({ purgeEnv: true })}>Sair</button>
      <button onClick={() => logout()}>Vencer</button>
    </>
  );
}

const roots: Root[] = [];
/** Abre uma aba do mesmo navegador. */
async function openTab(url = "/produtos") {
  window.history.replaceState(null, "", url);
  const box = document.createElement("div");
  const root = createRoot(box);
  roots.push(root);
  await act(async () => root.render(<FinancialAuthProvider><Probe /></FinancialAuthProvider>));
  return {
    text: () => box.querySelector("p")!.textContent,
    click: (label: string) => act(async () => [...box.querySelectorAll("button")].find((b) => b.textContent === label)!.click()),
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", network);
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
  sessionStorage.clear();
  cookieOwner = null;
  backoffice = false;
  failures = 0;
  calls = [];
  bodies = [];
  seen = [];
});
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Quem está logado", () => {
  it("ninguém entrou: a página abre sem login, depois da resposta do servidor", async () => {
    const tab = await openTab();
    expect(tab.text()).toBe("sem login");
    expect(seen[0]).toBe("esperando");
  });

  it("entrou em outra aba: a aba nova já abre com o nome e o link do backoffice", async () => {
    cookieOwner = "Ana";
    backoffice = true;
    const tab = await openTab();
    expect(tab.text()).toBe("logado:Ana:true");
    expect(seen).not.toContain("sem login");
  });

  it("uma falha de rede é tentada de novo; duas abrem sem login e nada é apagado", async () => {
    cookieOwner = "Ana";
    failures = 1;
    expect((await openTab()).text()).toBe("logado:Ana:false");
    failures = 2;
    expect((await openTab()).text()).toBe("sem login");
    expect(cookieOwner).toBe("Ana");
  });

  it("\"Voltar\" do navegador com outra pessoa logada: mostra a pessoa certa", async () => {
    cookieOwner = "Ana";
    const tab = await openTab();
    cookieOwner = "Bia";
    await act(async () => { window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); });
    expect(tab.text()).toBe("logado:Bia:false");
  });
});

describe("Entrar", () => {
  it("login na tela: logado sem o token no corpo, com o link do backoffice, e nada guardado na aba", async () => {
    backoffice = true;
    const tab = await openTab();
    await tab.click("Entrar");
    expect(tab.text()).toBe("logado:Ana:true");
    expect(JSON.parse(bodies[calls.indexOf("POST sbx-auth")])).toMatchObject({ session_mode: "cookie" });
    expect(sessionStorage.getItem("session_token")).toBeNull();
    expect(authHeaders()).toEqual({});
    expect(getTokenForPayload()).toBe("");
  });

  it("chegada com login da Superbid (#xt=): nunca passa por \"sem login\" e limpa o endereço", async () => {
    const tab = await openTab("/produtos#xt=token-de-teste");
    expect(tab.text()).toBe("logado:Ana:false");
    expect(seen).not.toContain("sem login");
    expect(window.location.hash).toBe("");
    expect(JSON.parse(bodies[calls.indexOf("POST sbx-auth-exchange")])).toEqual({ session_mode: "cookie" });
  });
});

describe("Sair", () => {
  it("apaga no servidor: a outra aba, ao abrir a página, também está sem login", async () => {
    cookieOwner = "Ana";
    const tab = await openTab();
    await tab.click("Sair");
    expect(tab.text()).toBe("sem login");
    expect(cookieOwner).toBeNull();
    expect((await openTab()).text()).toBe("sem login");
  });

  it("sem rede na hora de sair: a próxima página termina a saída antes de perguntar quem está logado", async () => {
    cookieOwner = "Ana";
    const tab = await openTab();
    failures = 1;
    await tab.click("Sair");
    expect(cookieOwner).toBe("Ana");
    seen = [];
    expect((await openTab()).text()).toBe("sem login");
    expect(seen).not.toContain("logado:Ana:false");
    expect(cookieOwner).toBeNull();
  });

  it("entrou de novo depois de uma saída sem rede: continua logado", async () => {
    cookieOwner = "Ana";
    const tab = await openTab();
    failures = 1;
    await tab.click("Sair");
    await tab.click("Entrar");
    expect((await openTab()).text()).toBe("logado:Ana:false");
  });

  it("sessão vencida numa aba limpa só a tela: não chama o \"Sair\" do servidor", async () => {
    cookieOwner = "Ana";
    const tab = await openTab();
    await tab.click("Vencer");
    expect(tab.text()).toBe("sem login");
    expect(calls).not.toContain("POST wallet-session");
  });
});
