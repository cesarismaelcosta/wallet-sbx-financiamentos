/**
 * @fileoverview Testes do bloco "Proteção das páginas" do Sandbox: acerta quando o navegador bloqueia e acusa quando não
 * @path src/test/protecao-no-sandbox.test.tsx
 *
 * O jsdom não aplica CSP: o teste faz o papel do navegador e dispara o aviso de bloqueio de cada ação. O bloqueio de
 * verdade é conferido no Sandbox, no navegador.
 *
 * Histórico:
 * - 31/12/2026: sem o ViaCEP e o IBGE, que o navegador não chama mais (v216).
 * - 30/12/2026: criação (v208).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageProtectionTest } from "@/features/sandbox/PageProtectionTest";
import { runProtectionTest } from "@/features/sandbox/page-protection";
import { frameAncestors } from "@/lib/security-headers";

const SUPABASE = "https://projeto.supabase.co";
type Mode = "enforce" | "report" | "off";
let mode: Mode;
let sent: { url: string; init?: RequestInit }[];
let root: Root | undefined;
let box: HTMLDivElement;

/** O navegador avisa que recusou `blockedURI` pela regra `effectiveDirective`. */
const warn = (effectiveDirective: string, blockedURI: string) => {
  if (mode === "off") return;
  const event = Object.assign(new Event("securitypolicyviolation"), { disposition: mode, effectiveDirective, blockedURI });
  document.dispatchEvent(event);
};

/** Resposta da própria página, com o cabeçalho do servidor. */
const ownPage = () => new Response("", {
  headers: mode === "enforce" ? { "content-security-policy": `default-src 'self'; ${frameAncestors(window.location.hostname)}` } : {},
});

/** Passa o tempo até a condição valer (a espera de cada linha é por relógio). */
const passUntil = async (done: () => boolean) => {
  for (let i = 0; i < 60 && !done(); i++) await vi.advanceTimersByTimeAsync(500);
};

/** Roda o teste inteiro sem a espera de verdade. */
const runAll = async () => {
  let results: Awaited<ReturnType<typeof runProtectionTest>> | undefined;
  void runProtectionTest(SUPABASE).then((value) => { results = value; });
  await passUntil(() => results !== undefined);
  return results!;
};

/** Mostra o bloco na tela. */
const show = () => {
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  act(() => root!.render(<PageProtectionTest />));
};

/** Botão do bloco. */
const button = () => box.querySelector("button")!;

/** Texto do resultado final, quando sai. */
const status = () => box.querySelector('[role="status"]')?.textContent;

/** Clica e espera o teste terminar. */
const runAndWait = async () => {
  act(() => button().click());
  for (let i = 0; i < 60 && button().disabled; i++) await act(() => vi.advanceTimersByTimeAsync(500));
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  mode = "enforce";
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/")) return ownPage();
    sent.push({ url, init });
    if (url.startsWith("https://example.com")) warn("connect-src", url);
    return new Response("");
  }));
  vi.stubGlobal("Image", class {
    set src(url: string) { if (url.startsWith("https://example.com")) warn("img-src", url); }
  });
  const append = document.body.appendChild.bind(document.body);
  vi.spyOn(document.body, "appendChild").mockImplementation(<T extends Node>(node: T): T => {
    if (node instanceof HTMLScriptElement) { warn("script-src-elem", node.src || "inline"); return document.createElement("i") as Node as T; }
    if (node instanceof HTMLElement && node.hasAttribute("onclick")) warn("script-src-attr", "inline");
    return append(node);
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("resultado de cada linha", () => {
  it("com a proteção valendo, as nove linhas dão certo", async () => {
    const results = await runAll();
    expect(results.filter((r) => r.expected === "passar")).toHaveLength(3);
    expect(results.filter((r) => r.expected === "falhar")).toHaveLength(6);
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });

  it.each(["report", "off"] as const)("sem bloquear de verdade (%s), as seis que deveriam falhar aparecem como erro", async (current) => {
    mode = current;
    const results = await runAll();
    expect(results.filter((r) => !r.ok).map((r) => r.expected)).toEqual(Array(6).fill("falhar"));
  });

  it("endereço nosso bloqueado por engano aparece como erro", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("terms-service")) warn("connect-src", url);
      return real(url, init);
    });
    expect((await runAll()).filter((r) => !r.ok).map((r) => r.label)).toEqual(["Ler os termos da FlowCredi"]);
  });

  it("nada do usuário vai junto: sem cookie, sem cabeçalho e sem corpo", async () => {
    await runAll();
    expect(sent).toHaveLength(3);
    for (const { init } of sent) {
      expect(init).toEqual({ mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer" });
    }
  });
});

describe("bloco na tela", () => {
  it("antes do clique não testa nada; depois mostra o resultado de cada linha", async () => {
    show();
    expect(sent).toEqual([]);
    expect(button().textContent).toBe("Testar proteção das páginas");
    act(() => button().click());
    expect(button().textContent).toBe("Testando...");
    expect(button().disabled).toBe(true);
    for (let i = 0; i < 60 && button().disabled; i++) await act(() => vi.advanceTimersByTimeAsync(500));
    expect(status()).toBe("Tudo certo: a proteção está funcionando.");
    expect(box.querySelectorAll("tbody tr")).toHaveLength(9);
    expect(box.textContent).not.toContain("Errado");
  });

  it("com erro, diz quantas linhas falharam", async () => {
    mode = "off";
    show();
    await runAndWait();
    expect(status()).toBe("6 de 9 com erro.");
  });
});
