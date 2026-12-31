/**
 * @fileoverview Testes da tela Minhas simulações em páginas (/produtos/simulacoes)
 * @path src/test/minhas-simulacoes-paginas.test.tsx
 *
 * Cobre `src/routes/produtos.simulacoes.lazy.tsx`: o que a tela pede ao abrir, ao trocar de seção, de aba e de página,
 * as quantidades vindas do banco, o carregar mais do celular sem repetir card, a falha com nova tentativa e o cliente
 * sem simulações. O serviço e os cards são simulados, sem rede; a conta das abas é da RPC e não é testada aqui.
 *
 * Histórico:
 * - 29/12/2026: carrossel de produtos no computador: só o escolhido cresce, e todos ocupam a mesma altura (v176).
 * - 29/12/2026: carrossel de produtos: o escolhido vai para o meio e fica maior; setas quando não cabe (v175).
 * - 28/12/2026: seguros com uma aba por produto; box sem simulação apagado e sem clique; aviso e "Ver produtos" para quem não tem nenhuma.
 * - 28/12/2026: a tela abre pelo `?flow=`: cada nome, sem parâmetro, nome desconhecido e produto sem simulação.
 * - 28/12/2026: selo de parceria pela aba: no alto ou em cada card, inclusive ao trocar de aba.
 * - 28/12/2026: selo de parceria sempre em cada card, nunca no alto.
 * - 28/12/2026: selo de parceria no alto (um só) ou em cada card (selos diferentes).
 * - 27/12/2026: falha ao carregar mostra a tela padrão de erro (código entre parênteses, sem o texto do servidor).
 * - 27/12/2026: empréstimos com uma aba por produto.
 * - 27/12/2026: empréstimos só com a aba Em andamento, em até três cards por linha, da mesma altura.
 * - 27/12/2026: criado com a tela em páginas.
 */
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/produtos.simulacoes.lazy";
import type { SimulationsPageQuery } from "@/services/simulation";

const state = vi.hoisted(() => ({ fetchPage: vi.fn(), mobile: false, search: {} as Record<string, string>, navigate: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  createLazyFileRoute: () => (options: object) => ({ options, useSearch: () => state.search }),
  useNavigate: () => state.navigate,
}));
vi.mock("@/services/simulation", () => ({ fetchSimulationsPage: state.fetchPage }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/integrations/auth/FinancialAuthContext", () => ({ useFinancialAuth: () => ({ sessionToken: "sessao", userProfile: null, logout: vi.fn() }) }));
vi.mock("@/design-system/sbx-design-system-9f1c03/components/ThemeProvider", () => ({ useTheme: () => ({ setTheme: vi.fn(), resolvedTheme: "light" }) }));
vi.mock("@/features/financial-hub/components/layout/PanelHeader", () => ({ PanelHeader: () => null }));
vi.mock("@/features/financial-hub/components/shared/renderes/OfferPreviewSheet", () => ({ OfferPreviewSheet: () => null }));
vi.mock("@/features/financial-hub/core/services/gateway", () => ({ callOrchestrator: vi.fn() }));
vi.mock("@/features/financial-hub/components/products/financial/card/simulations/CardSimulationCard", () => ({
  CardSimulationCard: ({ simulation, partnership }: { simulation: { id: string }; partnership?: { name: string } | null }) => (
    <article data-partner={partnership?.name}>{simulation.id}</article>
  ),
}));
vi.mock("@/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCard", () => ({
  HomeEquitySimulationCard: ({ simulation, partnership }: { simulation: { id: string }; partnership?: { name: string } | null }) => (
    <article data-partner={partnership?.name}>{simulation.id}</article>
  ),
}));

vi.mock("@/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCard", () => ({
  AutoEquitySimulationCard: ({ simulation }: { simulation: { id: string } }) => <article>car-{simulation.id}</article>,
}));

/** 50 simulações de cartão publicadas, 3 encerradas, 2 de home equity e 30 de car equity em andamento. */
const COUNTS = [
  { product_id: 8, tab: "published", total: 50, current: 50 },
  { product_id: 8, tab: "closed", total: 3, current: 0 },
  { product_id: 6, tab: "active", total: 2, current: 2 },
  { product_id: 7, tab: "active", total: 30, current: 30 },
];

/** Responde como o servidor: primeira seção com simulação, aba pedida ou a primeira com itens, 24 por página. */
async function serve({ sections, tab, page }: SimulationsPageQuery) {
  const products = sections.find((s) => COUNTS.some((c) => s.includes(c.product_id))) ?? sections[0];
  const count = COUNTS.find((c) => products.includes(c.product_id) && (!tab || c.tab === tab));
  const total = count?.total ?? 0;
  const size = Math.max(0, Math.min(24, total - (page - 1) * 24));
  return {
    offers_refreshed: true, counts: COUNTS, products, tab: count?.tab ?? tab, page, page_size: 24, total, partnership: null, partner_redirects: [],
    simulations: Array.from({ length: size }, (_, i) => ({ id: `${count?.tab}-${(page - 1) * 24 + i + 1}`, product_id: products[0], offer: null })),
  };
}

/** Componente da rota. */
const Page = (Route.options as unknown as { component: ComponentType }).component;

let root: Root;
let box: HTMLElement;

/** Abre a tela e espera a primeira resposta. */
async function open() {
  await act(async () => { root.render(<Page />); });
}
/** Ids dos cards na tela. */
const cards = () => [...box.querySelectorAll("article")].map((e) => e.textContent);
/** Clica no botão que começa com o texto. */
async function click(text: string) {
  const button = [...box.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(text) || b.textContent?.includes(`${text} `));
  if (!button) throw new Error(`Sem o botão ${text}`);
  await act(async () => { button.click(); });
}
/** Último pedido feito ao serviço. */
const lastQuery = () => state.fetchPage.mock.calls.at(-1)?.[0] as SimulationsPageQuery;
/** Rola a página até o fim. */
const scrollToEnd = () => act(async () => { window.dispatchEvent(new Event("scroll")); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  state.mobile = false;
  state.search = {};
  state.navigate.mockReset();
  state.fetchPage.mockReset().mockImplementation(serve);
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

describe("Minhas simulações: abrir", () => {
  it("pede todas as seções conferindo os lotes e mostra só a primeira página, com as quantidades do banco", async () => {
    await open();
    expect(state.fetchPage).toHaveBeenCalledTimes(1);
    expect(lastQuery()).toEqual({ sections: [[8], [2, 3, 4, 5], [1], [6], [7], [9], [10]], tab: null, page: 1, refresh: true });
    expect(cards()).toHaveLength(24);
    expect(box.textContent).toContain("Publicadas50");
    expect(box.textContent).toContain("Encerradas3");
    expect(box.textContent).toContain("53Cartão");
    expect(box.textContent).toContain("32Empréstimos");
    expect(box.textContent).toContain("Página 1 de 3");
  });

  it("com ?flow=Car Equity, abre em Empréstimos na aba dele", async () => {
    state.search = { flow: "Car Equity" };
    await open();
    expect(lastQuery().sections.slice(0, 2)).toEqual([[7], [6]]);
    expect(lastQuery().sections).toHaveLength(7);
    expect(cards()).toHaveLength(24);
    expect(cards()[0]).toBe("car-active-1");
    await click("Próxima");
    expect(lastQuery()).toEqual({ sections: [[7]], tab: "active", page: 2, refresh: false });
  });

  it.each([
    ["Cartão", [8]], ["Veículos", [2, 3, 4, 5]], ["Carros", [2, 3, 4, 5]], ["Caminhões", [2, 3, 4, 5]], ["Imóveis", [1]],
    ["Empréstimos", [6]], ["Home Equity", [6]], ["Car Equity", [7]], ["Seguros", [9]],
  ])("?flow=%s pede o produto dele na frente", async (flow, first) => {
    state.search = { flow };
    await open();
    expect(lastQuery().sections[0]).toEqual(first);
    expect(lastQuery().sections).toHaveLength(7);
  });

  it.each([[undefined], ["Barcos"], ["constructor"], ["8"]])("flow %s: abre no primeiro produto que o cliente tem", async (flow) => {
    state.search = flow ? { flow } : {};
    await open();
    expect(lastQuery().sections).toEqual([[8], [2, 3, 4, 5], [1], [6], [7], [9], [10]]);
    expect(cards()[0]).toBe("published-1");
  });

  it("produto pedido sem simulação: abre no primeiro que o cliente tem", async () => {
    state.search = { flow: "Imóveis" };
    await open();
    expect(cards()[0]).toBe("published-1");
    expect(box.querySelector('[aria-pressed="true"]')?.textContent).toContain("Cartão");
  });

  /** Boxes do carrossel: texto e se está desabilitado. */
  const boxes = () => [...box.querySelectorAll<HTMLButtonElement>(".carousel-box")].map((b) => [b.textContent, b.disabled]);

  it("produto sem simulação: o box fica no lugar, apagado, com 0 e sem clique", async () => {
    await open();
    expect(boxes()).toEqual([["53Cartão", false], ["0Veículos", true], ["0Imóveis", true], ["32Empréstimos", false], ["0Seguros", true]]);
    await click("0Veículos");
    expect(state.fetchPage).toHaveBeenCalledTimes(1);
    expect(box.querySelector('[aria-pressed="true"]')?.textContent).toContain("Cartão");
  });

  it("nenhuma simulação: todos os boxes apagados, sem abas, e \"Ver produtos\" leva à home na mesma visita", async () => {
    state.search = { flow: "Cartão", visit_id: "visita-1", visit_update_id: "acesso-1" };
    state.fetchPage.mockResolvedValue({ ...(await serve({ sections: [[8]], tab: null, page: 1, refresh: true })), counts: [], simulations: [], total: 0 });
    await open();
    expect(boxes()).toHaveLength(5);
    expect(boxes().every(([text, disabled]) => String(text).startsWith("0") && disabled)).toBe(true);
    expect(box.querySelector('[aria-pressed="true"]')).toBeNull();
    expect(box.textContent).not.toContain("Publicadas");
    expect(box.textContent).toContain("Você ainda não tem simulações");
    expect(box.textContent).toContain("Escolha um produto e faça a sua primeira simulação.");
    await click("Ver produtos");
    expect(state.navigate).toHaveBeenCalledWith({ to: "/produtos", search: { visit_id: "visita-1", visit_update_id: "acesso-1" } });
  });

  it("seguros: uma aba por produto, cards verticais, e o selo no alto ou em cada card", async () => {
    state.search = { flow: "Seguros" };
    const redirect = (id: string, name: string) => ({
      id, created_at: "2026-12-20T12:00:00Z", product_id: 9, product_name: "Seguro Auto", partner_id: 1, partner_name: name, page_url: null,
      redirected: false, whatsapp: null, partnership: { label: "Parceria com:", name },
    });
    const answer = {
      offers_refreshed: true, products: [9], tab: "all", page: 1, page_size: 24, total: 2, simulations: [],
      counts: [{ product_id: 9, tab: "all", total: 2, current: 2 }, { product_id: 10, tab: "all", total: 1, current: 1 }],
      partnership: { label: "Parceria com:", name: "Parceiro A" }, partner_redirects: [redirect("a", "Parceiro A"), redirect("b", "Parceiro A")],
    };
    state.fetchPage.mockResolvedValue(answer);
    await open();
    expect(box.textContent).toContain("Seguro Auto2Seguro Residencial1");
    expect(cards()).toHaveLength(2);
    expect(box.querySelector("article")?.parentElement?.className).toContain("md:grid-cols-2 xl:grid-cols-3");
    expect(box.textContent?.match(/Parceiro A/g)).toHaveLength(1);
    state.fetchPage.mockResolvedValue({ ...answer, products: [10], partnership: null, partner_redirects: [redirect("c", "Parceiro A"), redirect("d", "Parceiro B")] });
    await click("Seguro Residencial");
    expect(lastQuery()).toEqual({ sections: [[10]], tab: "all", page: 1, refresh: false });
    expect(cards()[0]).toContain("Parceiro A");
    expect(cards()[1]).toContain("Parceiro B");
  });
});

describe("Minhas simulações: carrossel de produtos", () => {
  const scrollTo = vi.fn();
  /** Produtos com a classe de largura de cada um. */
  const widths = () => [...box.querySelectorAll(".carousel-box")].map((b) => (b.className.includes("w-[141px]") ? "maior" : "normal"));

  /** Medidas que o jsdom não calcula: faixa de 343 px com boxes de 141 px a cada 140 px; `content`: largura de tudo. */
  const measure = (content: number) => {
    scrollTo.mockReset();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(343);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(content);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(141);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const index = [...box.querySelectorAll("[data-option]")].indexOf(this);
      return { left: index < 0 ? 0 : index * 140 } as DOMRect;
    });
    HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof HTMLElement.prototype.scrollTo;
  };
  afterEach(() => vi.restoreAllMocks());

  it("não cabe: aparece a seta; o escolhido desliza para o meio e só ele fica maior", async () => {
    measure(701);
    await open();
    expect(widths()).toEqual(["maior", "normal", "normal", "normal", "normal"]);
    expect(box.querySelector('[aria-label="Próximas opções"]')).not.toBeNull();
    await click("32Empréstimos");
    expect(widths()).toEqual(["normal", "normal", "normal", "maior", "normal"]);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 3 * 140 - (343 - 141) / 2, behavior: "smooth" });
  });

  it("aberto pelo ?flow=: já começa com o produto no meio, sem deslizar", async () => {
    measure(701);
    state.search = { flow: "Home Equity" };
    await open();
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 3 * 140 - (343 - 141) / 2, behavior: "auto" });
  });

  it("computador: só o escolhido cresce, e todos ocupam o mesmo espaço", async () => {
    await open();
    await click("32Empréstimos");
    const all = [...box.querySelectorAll(".carousel-box")];
    expect(all.map((b) => b.className.includes("md:scale-110"))).toEqual([false, false, false, true, false]);
    expect(all.every((b) => b.className.includes("md:h-[105px]") && /(^| )(md:)?w-32( |$)/.test(b.className))).toBe(true);
  });

  it("cabe tudo: sem setas e a faixa não se mexe", async () => {
    measure(343);
    await open();
    await click("32Empréstimos");
    expect(box.querySelector('[aria-label="Próximas opções"]')).toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("Minhas simulações: selo de parceria", () => {
  const FLOW = { label: "Parceria com:", name: "FlowCredi" };
  const CREDITAS = { label: "Crédito oferecido por:", name: "Creditas" };
  /** Selo da aba, como a RPC devolve: só quando é o mesmo em todas. */
  const sameIn = (each: (typeof FLOW | null)[]) => (new Set(each.map((p) => p?.name)).size === 1 ? each[0] : null);
  /** Responde com os selos de cada aba, na ordem das simulações dela. */
  const answerWith = (byTab: Record<string, (typeof FLOW | null)[]>) =>
    state.fetchPage.mockImplementation(async (query: SimulationsPageQuery) => {
      const page = await serve(query);
      const each = byTab[String(page.tab)];
      return { ...page, partnership: sameIn(each), simulations: page.simulations.map((s, i) => ({ ...s, partnership: each[i % each.length] })) };
    });
  /** Selo que cada card recebeu. */
  const inCards = () => [...box.querySelectorAll("article")].map((e) => e.getAttribute("data-partner"));
  /** Nome no selo do alto. */
  const onTop = () => box.querySelector("strong")?.textContent ?? null;

  it("o mesmo selo na aba: fica uma vez no alto e nenhum card repete", async () => {
    state.search = { flow: "Home Equity" };
    answerWith({ active: [FLOW, FLOW] });
    await open();
    expect(onTop()).toBe("FlowCredi");
    expect(inCards()).toEqual([null, null]);
  });

  it("selos diferentes na aba, ou alguma sem selo: nada no alto e cada card mostra o seu", async () => {
    state.search = { flow: "Home Equity" };
    answerWith({ active: [CREDITAS, null] });
    await open();
    expect(onTop()).toBeNull();
    expect(inCards()).toEqual(["Creditas", null]);
  });

  it("cada aba decide a sua, e o selo de uma não aparece enquanto a outra carrega", async () => {
    answerWith({ published: [FLOW], closed: [FLOW, CREDITAS, FLOW] });
    await open();
    expect(onTop()).toBe("FlowCredi");
    const answer = state.fetchPage.getMockImplementation() as typeof serve;
    let release = () => {};
    const wait = new Promise<void>((done) => { release = done; });
    state.fetchPage.mockImplementationOnce(async (query: SimulationsPageQuery) => { await wait; return answer(query); });
    await click("Encerradas");
    expect(onTop()).toBeNull();
    await act(async () => release());
    expect(onTop()).toBeNull();
    expect(inCards()).toEqual(["FlowCredi", "Creditas", "FlowCredi"]);
    await click("Publicadas");
    expect(onTop()).toBe("FlowCredi");
  });
});

describe("Minhas simulações: computador", () => {
  it("Próxima e Anterior trocam a página, sem conferir os lotes de novo", async () => {
    await open();
    await click("Próxima");
    expect(lastQuery()).toEqual({ sections: [[8]], tab: "published", page: 2, refresh: false });
    expect(cards()[0]).toBe("published-25");
    expect(cards()).toHaveLength(24);
    await click("Próxima");
    expect(cards()).toEqual(["published-49", "published-50"]);
    await click("←");
    expect(box.textContent).toContain("Página 2 de 3");
  });

  it("aba e seção abrem na primeira página", async () => {
    await open();
    await click("Próxima");
    await click("Encerradas");
    expect(lastQuery()).toEqual({ sections: [[8]], tab: "closed", page: 1, refresh: false });
    expect(cards()).toHaveLength(3);
    expect(box.querySelector("article")?.parentElement?.className).not.toContain("xl:grid-cols-3");
    await click("32Empréstimos");
    expect(box.textContent).not.toContain("Expirad");
    expect(box.querySelector("article")?.parentElement?.className).toContain("md:auto-rows-fr md:grid-cols-2 xl:grid-cols-3");
    expect(lastQuery()).toEqual({ sections: [[6], [7]], tab: null, page: 1, refresh: false });
    expect(cards()).toEqual(["active-1", "active-2"]);
    expect(box.textContent).not.toContain("Em andamento");
    expect(box.textContent).toContain("Home Equity2Car Equity30");
    await click("Car Equity");
    expect(lastQuery()).toEqual({ sections: [[7]], tab: "active", page: 1, refresh: false });
    expect(cards()).toHaveLength(24);
  });

  it("falha ao trocar de página: tela padrão com o código entre parênteses, sem o texto do servidor, e tenta de novo", async () => {
    await open();
    state.fetchPage.mockRejectedValueOnce({ code: "NETWORK_ERROR", message: "Falha de conexão." });
    await click("Próxima");
    expect(box.textContent).toContain("Não foi possível carregar as suas simulações. (NETWORK_ERROR)");
    expect(box.textContent).not.toContain("Falha de conexão.");
    expect(box.querySelector(".bg-red-50")).toBeNull();
    await click("Tentar Novamente Agora");
    expect(lastQuery().page).toBe(2);
    expect(cards()[0]).toBe("published-25");
  });
});

describe("Minhas simulações: erro ao abrir", () => {
  it("sem dados: tela padrão (não caixa vermelha); limite aparece como indisponibilidade, sem falar em limite", async () => {
    state.fetchPage.mockRejectedValueOnce({ code: "SERVICE_UNAVAILABLE", message: "Serviço indisponível no momento." });
    await open();
    expect(box.textContent).toContain("Ops! Tivemos um problema");
    expect(box.textContent).toContain("(SERVICE_UNAVAILABLE)");
    expect(box.textContent).not.toMatch(/requisi|limite|RATE/i);
    expect(box.querySelector(".bg-red-50")).toBeNull();
    await click("Tentar Novamente Agora");
    expect(cards().length).toBeGreaterThan(0);
  });
});

describe("Minhas simulações: celular", () => {
  it("rolar carrega mais 24 embaixo, sem repetir, até a última página", async () => {
    state.mobile = true;
    await open();
    await scrollToEnd();
    expect(lastQuery()).toMatchObject({ page: 2, refresh: false });
    expect(cards()).toHaveLength(48);
    await scrollToEnd();
    expect(cards()).toHaveLength(50);
    expect(new Set(cards()).size).toBe(50);
    await scrollToEnd();
    expect(state.fetchPage).toHaveBeenCalledTimes(3);
    expect(box.textContent).toContain("Você viu todas as simulações.");
  });

  it("falha ao carregar mais: tela padrão, a rolagem não insiste, e ao tentar de novo os cards voltam com os novos", async () => {
    state.mobile = true;
    await open();
    state.fetchPage.mockRejectedValueOnce({ code: "NETWORK_ERROR" });
    await scrollToEnd();
    await scrollToEnd();
    expect(state.fetchPage).toHaveBeenCalledTimes(2);
    expect(box.textContent).toContain("(NETWORK_ERROR)");
    await click("Tentar Novamente Agora");
    expect(cards()).toHaveLength(48);
  });

  it("simulação que mudou de página não aparece duas vezes", async () => {
    state.mobile = true;
    await open();
    const next = await serve({ sections: [[8]], tab: "published", page: 2, refresh: false });
    state.fetchPage.mockResolvedValueOnce({ ...next, simulations: [{ id: "published-24", product_id: 8, offer: null }, ...next.simulations] });
    await scrollToEnd();
    expect(cards().filter((id) => id === "published-24")).toHaveLength(1);
  });
});
