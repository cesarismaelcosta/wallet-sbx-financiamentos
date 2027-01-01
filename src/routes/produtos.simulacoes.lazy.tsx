/**
 * @fileoverview Rota: /produtos/simulacoes — Minhas simulações (cliente logado)
 * @path src/routes/produtos.simulacoes.lazy.tsx
 *
 * Lista as simulações do cliente da sessão sbX, por produto:
 * - Topo: carrossel de produtos logo abaixo do header (box azul com ícone, nome e a quantidade num retângulo).
 *   Aparecem todas as seções; a que o cliente não tem fica apagada, com 0 e sem clique. O carrossel fica no fluxo da página (desktop e celular) e sobe junto
 *   ao rolar, liberando espaço para os cards.
 * - Abas do grupo do produto (desenho da tela Bancos: nome + Badge com a quantidade): Financiamento e Cartão =
 *   Publicadas · Expiradas · Encerradas; Empréstimos = uma aba por produto que o cliente tem (Home Equity, Car Equity);
 *   Seguros = uma aba por produto, com as consultas (expirada não aparece).
 * - Sem nenhuma simulação: os boxes apagados, o aviso e "Ver produtos", que leva à home.
 * - Um card por produto, em `products/<tipo>/<produto>/simulations/`.
 * - "Simular novamente": CONSULT no orquestrador com o produto (e o lote, quando houver), como o "Simular" de
 *   produtos.ofertas; o orquestrador decide a rota (AGENTS.md §7).
 *
 * Exige login: fica fora do `isPublicPath` de produtos.lazy.tsx. Dados pela `sbx-simulation-query` em modo `full`, uma
 * página (24) por vez: a da seção e da aba abertas. As quantidades das seções e das abas vêm contadas do banco. Ao abrir
 * a tela, a função confere os lotes na Superbid antes de responder; ao trocar de página, aba ou seção, não.
 * Computador: Anterior e Próxima. Celular: carrega mais ao rolar, como a lista de ofertas. Regras em
 * `simulations/simulation-rules.ts`.
 * `?flow=<nome>` abre no produto, como na lista de ofertas (`SIMULATION_FLOWS`: Cartão, Veículos, Imóveis, Empréstimos, Home
 * Equity, Car Equity e Seguros); Home Equity e Car Equity, na aba deles. Sem `flow`, com nome desconhecido ou sem simulação no
 * produto: abre no primeiro que o cliente tem. Sem login, o layout pede o login e volta para cá com o mesmo `flow`.
 * Empréstimos (home e car equity) e seguros: cards verticais, até três por linha no computador, todos da
 * mesma altura; os demais, um por linha.
 *
 * Histórico:
 * - 01/01/2027: utm_source passa a ser a rota da página em que o cliente estava (antes, simulations).
 * - 29/12/2026: mancha cinza da home atrás dos desenhos dos quadros e de "Você ainda não tem simulações" (v182).
 * - 29/12/2026: carrossel de produtos no computador: o escolhido também fica 10% maior, sem empurrar os outros (v176).
 * - 29/12/2026: carrossel de produtos na faixa do carrossel de opções (`DragStrip`): no celular, o escolhido vai para o meio e fica
 *   maior na mesma proporção, com setas quando não cabe; cantos levemente arredondados (v175).
 * - 28/12/2026: passa o nome do cliente aos cards (`customerName`), para a mensagem do WhatsApp da FlowCredi (v165).
 * - 28/12/2026: o painel do lote diz que o valor é o simulado, com o rótulo da modalidade (`simulated`).
 * - 28/12/2026: seguros em cards verticais, com uma aba por produto; seção sem simulação fica apagada em vez de sumir; aviso com
 *   ilustração e "Ver produtos" para quem não tem nenhuma.
 * - 28/12/2026: a tela abre pelo `?flow=` (nome do produto), no lugar do `?produto=<id>`.
 * - 28/12/2026: selo de parceria pela aba aberta: no alto quando é o mesmo em todas as simulações dela; senão, em cada card.
 * - 28/12/2026: selo de parceria sempre em cada card; sai do alto da tela.
 * - 28/12/2026: selo de parceria no alto só quando a seção (nos empréstimos, a aba) tem um só; com selos diferentes, cada card
 *   mostra o seu.
 * - 28/12/2026: a tela de erro usa o fundo da página (`inline`) e não tenta de novo com a aba escondida.
 * - 27/12/2026: falha ao carregar (ao abrir ou ao trocar de página, aba ou produto) mostra a tela padrão de erro
 *   (`ErrorCountdown`), com "Tentar novamente" e o código técnico entre parênteses, no lugar da caixa vermelha.
 * - 27/12/2026: empréstimos com uma aba por produto, no lugar de "Em andamento".
 * - 27/12/2026: empréstimos em cards verticais e sem a aba Expirados.
 * - 27/12/2026: uma página por vez, com as quantidades contadas no banco; no celular, mais 24 ao rolar.
 * - 27/12/2026: no celular, o selo de parceria sai de cima das abas e vai para a linha de cima.
 * - 27/12/2026: "Ver detalhes" lê o que foi gravado, sem refazer a simulação; taxa com o índice informado pela
 *   FlowCredi; status que faltavam; resposta de cada banco à proposta.
 * - 26/12/2026: aba padrão = primeira COM conteúdo (não cai em aba vazia); grid 1 coluna (card horizontal) / 2 no xl; main sem scroll horizontal (overflow-x-clip).
 * - 26/12/2026: carrossel sobe/some aos poucos ao rolar (scroll-driven CSS, sem linha cinza, sem tremor), no desktop e no celular.
 * - 26/12/2026: carrossel rola junto com a página (sem sticky, não cobre as abas/cards); pílula cinza vira gradiente azul no hover da caixa (classe carousel-box/carousel-pill-idle).
 * - 26/12/2026: pílula da seção fica azul no hover (não selecionada).
 * - 26/12/2026: carrossel sempre visível (sticky, sem esconder ao rolar) — o esconde-ao-rolar sumia as seções; descrição do lote no painel (RPC e toOfferItem passam offer_detailed_description).
 * - 26/12/2026: carrossel sticky (não muda a altura da página) corrige o tremor ao rolar; lote encerrado também mostra Simular novamente.
 * - 26/12/2026: paginação no desktop (24 por página, padrão das ofertas); o painel lateral mostra o valor atual do lote (valor novo + data/hora).
 * - 26/12/2026: carrossel fixo que colapsa ao rolar (sobe devagar, cards alinham no header); imagens dos não selecionados em cinza, cor no hover; skeleton do carrossel com os 4 boxes iguais.
 * - 26/12/2026: carrossel no fluxo da página (sobe ao rolar); clicar na foto/título de uma publicada abre o painel lateral das ofertas (OfferPreviewSheet).
 * - 26/12/2026: carrossel por seção (como a /produtos: Cartão, Veículos, Imóveis, Empréstimos, Seguros), ilustrações da home, borda azul clara na selecionada e pílula cinza nas outras.
 * - 26/12/2026: cards e skeleton no padrão visual das ofertas (CardOfferV); carrossel de produtos fixo no
 * desktop (sticky, abaixo do header); skeleton-espelho por produto; abas com Badge azul (ativa) / cinza; sem título na página.
 * - 26/12/2026: criação.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/design-system/sbx-design-system-9f1c03/components/ui/badge";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { PanelHeader } from "@/features/financial-hub/components/layout/PanelHeader";
import { ErrorCountdown } from "@/features/financial-hub/components/shared/ErrorCountdown";
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { callOrchestrator } from "@/features/financial-hub/core/services/gateway";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { useIsMobile } from "@/hooks/use-mobile";
import { DragStrip } from "@/features/financial-hub/components/shared/simulations/OptionCarousel";
import { fetchSimulationsPage, type SimulationsPage } from "@/services/simulation";
import { appPath, buildSigninRedirect, HOME_ROUTE } from "@/config/routes";
import { clearSession } from "@/services/session";
import type { CaughtError } from "@/features/financial-hub/components/shared/types";
import {
  firstTabWithItems,
  isTabPerProduct,
  offerValueChanged,
  productsOfFlow,
  requestGroupsOf,
  tabsOf,
  totalOf,
  type CustomerOffer,
  type CustomerSimulation,
  type PartnerRedirect,
  type ScreenTab,
  type SimulationTab,
} from "@/features/financial-hub/simulations/simulation-rules";
import { BRL, formatDate } from "@/features/financial-hub/components/shared/formatters";
import { OfferPreviewSheet } from "@/features/financial-hub/components/shared/renderes/OfferPreviewSheet";
import type { CardOfferItem } from "@/features/financial-hub/components/shared/renderes/CardOfferV";
import { VeiculosSimulationCard } from "@/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCard";
import { ImoveisSimulationCard } from "@/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCard";
import { CardSimulationCard } from "@/features/financial-hub/components/products/financial/card/simulations/CardSimulationCard";
import { HomeEquitySimulationCard } from "@/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCard";
import { AutoEquitySimulationCard } from "@/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCard";
import { SeguroAutoSimulationCard } from "@/features/financial-hub/components/products/insurance/auto/simulations/SeguroAutoSimulationCard";
import { ImoveisSimulationCardSkeleton } from "@/features/financial-hub/components/products/financial/imoveis/simulations/ImoveisSimulationCardSkeleton";
import { VeiculosSimulationCardSkeleton } from "@/features/financial-hub/components/products/financial/veiculos/simulations/VeiculosSimulationCardSkeleton";
import { CardSimulationCardSkeleton } from "@/features/financial-hub/components/products/financial/card/simulations/CardSimulationCardSkeleton";
import { HomeEquitySimulationCardSkeleton } from "@/features/financial-hub/components/products/credit/home-equity/simulations/HomeEquitySimulationCardSkeleton";
import { AutoEquitySimulationCardSkeleton } from "@/features/financial-hub/components/products/credit/auto-equity/simulations/AutoEquitySimulationCardSkeleton";
import { SeguroAutoSimulationCardSkeleton } from "@/features/financial-hub/components/products/insurance/auto/simulations/SeguroAutoSimulationCardSkeleton";
import { ArtBlob, type ArtBlobName } from "@/features/financial-hub/components/shared/ArtBlob";
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";

export const Route = createLazyFileRoute("/produtos/simulacoes")({
  component: SimulationsPage,
});

/**
 * Seções do carrossel = as mesmas da página /produtos (ordem e agrupamento), com a ilustração da home.
 * Vários produtos numa seção (Veículos = carros/caminhões/máquinas; Empréstimos = home e car equity) para simplificar.
 */
const SECTIONS: { key: number; name: string; products: number[]; image: ArtBlobName }[] = [
  { key: 8, name: "Cartão", products: [8], image: "cartao" },
  { key: 2, name: "Veículos", products: [2, 3, 4, 5], image: "financiamentoveiculos" },
  { key: 1, name: "Imóveis", products: [1], image: "financiamentoimoveis" },
  { key: 6, name: "Empréstimos", products: [6, 7], image: "carhomeequity" },
  { key: 9, name: "Seguros", products: [9, 10], image: "seguros" },
];

/** Seção que contém um produto (para abrir pela URL `?flow=<nome>`). */
const sectionOfProduct = (productId: number) => SECTIONS.find((sec) => sec.products.includes(productId)) ?? null;

/** Monta o lote da simulação no formato do card de ofertas, para abrir o mesmo painel lateral (`OfferPreviewSheet`). */
const toOfferItem = (offer: CustomerOffer): CardOfferItem => ({
  offer: {
    offer_id: offer.offer_id ?? undefined,
    offer_description: offer.offer_description ?? undefined,
    offer_detailed_description: offer.offer_detailed_description ?? undefined,
    offer_value: offer.offer_value ?? undefined,
    offer_type_id: offer.offer_type_id ?? undefined,
    is_shopping: offer.is_shopping ?? undefined,
    lot_number: offer.lot_number ?? undefined,
    price_formatted: offer.price_formatted ?? undefined,
    system_metric: offer.system_metric ?? undefined,
    photos: offer.photos ?? undefined,
    location: offer.location ? { city: offer.location.city ?? undefined, state: offer.location.state ?? undefined } : undefined,
    offer_status_sold: offer.offer_status_sold ?? undefined,
    category: offer.category ?? undefined,
    subcategory: offer.subcategory ?? undefined,
  },
  event: offer.event
    ? {
        event_end_date: offer.event.event_end_date ?? undefined,
        event_description: offer.event_description ?? undefined,
        modality_id: offer.event.modality_id ?? undefined,
        modality_desc: offer.event.modality_desc ?? undefined,
      }
    : {},
  seller: { trade_name: offer.seller?.trade_name ?? undefined },
  is_simulated: true,
});

/** Card de cada produto com simulação (o seguro usa o card de consulta, em `renderRedirect`). */
const SIMULATION_CARDS: Record<number, (props: ProductSimulationCardProps) => ReactElement> = {
  1: ImoveisSimulationCard,
  2: VeiculosSimulationCard,
  3: VeiculosSimulationCard,
  4: VeiculosSimulationCard,
  5: VeiculosSimulationCard,
  6: HomeEquitySimulationCard,
  7: AutoEquitySimulationCard,
  8: CardSimulationCard,
};

/** Skeleton-espelho de cada produto (mesma lógica do card real: um por produto). */
const SIMULATION_CARD_SKELETONS: Record<number, () => ReactElement> = {
  1: ImoveisSimulationCardSkeleton,
  2: VeiculosSimulationCardSkeleton,
  3: VeiculosSimulationCardSkeleton,
  4: VeiculosSimulationCardSkeleton,
  5: VeiculosSimulationCardSkeleton,
  6: HomeEquitySimulationCardSkeleton,
  7: AutoEquitySimulationCardSkeleton,
  8: CardSimulationCardSkeleton,
  9: SeguroAutoSimulationCardSkeleton,
  10: SeguroAutoSimulationCardSkeleton,
};

/** Erro de uma tentativa de "Simular novamente", mostrado dentro do card. */
const SIMULATE_ERROR = "Não foi possível abrir a simulação. Tente de novo.";

/**
 * O que a tela pede: seção (nula ao abrir: a função escolhe), produto (só nos empréstimos, que têm uma aba por produto; nulo:
 * o primeiro que o cliente tem), aba (nula: a primeira com simulação) e página.
 */
interface PageRequest {
  sectionKey: number | null;
  product: number | null;
  tab: SimulationTab | null;
  page: number;
}

/** Itens na tela. No celular, junta as páginas já carregadas. */
interface LoadedItems {
  simulations: CustomerSimulation[];
  redirects: PartnerRedirect[];
}

/** Junta a página nova no fim, sem repetir quem já está na tela (uma simulação nova empurra as outras de página). */
const appendNew = <T extends { id: string }>(current: T[], next: T[]): T[] => {
  const ids = new Set(current.map((item) => item.id));
  return [...current, ...next.filter((item) => !ids.has(item.id))];
};

/** Tela Minhas simulações. */
function SimulationsPage() {
  const { sessionToken, userProfile, logout } = useFinancialAuth();
  const navigate = useNavigate();
  const search = Route.useSearch() as { visit_id?: string; visit_update_id?: string; flow?: string };
  const { setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  const isMobile = useIsMobile();
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;

  // Produto da URL (`?flow=<nome>`; nulo sem ele): só vale ao abrir a tela
  const [urlProduct] = useState<number | null>(() => productsOfFlow(search.flow)[0] ?? null);
  // Última página recebida: quantidades, total e selo. Os cards ficam em `items`
  const [data, setData] = useState<SimulationsPage | null>(null);
  const [items, setItems] = useState<LoadedItems>({ simulations: [], redirects: [] });
  const [request, setRequest] = useState<PageRequest>({ sectionKey: null, product: null, tab: null, page: 1 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Os lotes não puderam ser conferidos na Superbid ao abrir a tela
  const [offersOutdated, setOffersOutdated] = useState(false);
  // Já recebeu a primeira resposta: daí em diante não confere os lotes de novo
  const openedRef = useRef(false);
  const [simulatingId, setSimulatingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ item: CardOfferItem; simulation: CustomerSimulation } | null>(null);

  // Busca a página pedida. Ao abrir, manda todas as seções (a da URL primeiro) e a função escolhe a primeira que o
  // cliente tem; depois, só a seção aberta.
  useEffect(() => {
    const controller = new AbortController();
    const opening = !openedRef.current;
    const wanted = opening ? (urlProduct === null ? null : sectionOfProduct(urlProduct)) : SECTIONS.find((sec) => sec.key === request.sectionKey);
    const others = opening ? SECTIONS.filter((sec) => sec !== wanted) : [];
    // Empréstimo pedido por aba: só o produto dela. Ao abrir ou trocar de seção, a função escolhe o primeiro com simulação
    const groups = request.product !== null ? [[request.product]] : [...(wanted ? [wanted] : []), ...others].flatMap((sec) => requestGroupsOf(sec.products, urlProduct));
    setLoading(true);
    setLoadError(null);
    fetchSimulationsPage(
      { sections: groups, tab: request.tab, page: request.page, refresh: opening },
      { signal: controller.signal },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        openedRef.current = true;
        if (opening) setOffersOutdated(result.offers_refreshed === false);
        const append = request.page > 1 && isMobileRef.current;
        setItems((current) => ({
          simulations: append ? appendNew(current.simulations, result.simulations) : result.simulations,
          redirects: append ? appendNew(current.redirects, result.partner_redirects) : result.partner_redirects,
        }));
        setData(result);
        setLoading(false);
      })
      .catch((caught: CaughtError) => {
        if (controller.signal.aborted) return;
        // Só o código técnico (ex.: NETWORK_ERROR), nunca o texto do servidor: vai entre parênteses na tela padrão
        setLoadError(caught?.code ? String(caught.code) : "LOAD_FAILED");
        setLoading(false);
      });
    return () => controller.abort();
  }, [request, urlProduct]);

  // Todas as seções (na ordem da /produtos), com a quantidade de cada uma; `owned`: as que o cliente tem.
  const sections = useMemo(() => {
    if (!data) return [];
    return SECTIONS.map((sec) => ({ ...sec, total: totalOf(data.counts, sec.products) }));
  }, [data]);
  const owned = sections.filter((sec) => sec.total > 0);

  // Seção aberta: a escolhida pelo cliente; ao abrir, a que a função devolveu
  const openSection = data ? sectionOfProduct(data.products[0]) : null;
  const selectedSection = owned.find((sec) => sec.key === (request.sectionKey ?? openSection?.key)) ?? owned[0] ?? null;
  const tabs = data && selectedSection ? tabsOf(data.counts, selectedSection.products) : [];
  // Aba aberta: a escolhida pelo cliente; senão a primeira COM conteúdo (não cai numa aba vazia, ex.: "Publicadas" 0
  // com 15 em Expiradas); se tudo zero, a primeira.
  const currentTab = request.tab ?? (data && selectedSection ? firstTabWithItems(data.counts, selectedSection.products) : null);
  // Empréstimos e seguros: produto da aba aberta (o escolhido; senão o que a função devolveu; ao trocar de seção, o primeiro)
  const currentProduct =
    tabs.length > 0 && tabs[0].product !== null
      ? request.product ?? (openSection?.key === selectedSection?.key ? data?.products[0] ?? null : tabs[0].product)
      : null;
  // Selo "Parceria com:" da aba aberta, uma vez, na linha das abas. Nulo com selos diferentes: vai em cada card. Enquanto outra aba
  // carrega, `data` ainda é da anterior: não mostra o selo dela
  const isOpenTab = !!data && openSection?.key === selectedSection?.key && data.tab === currentTab && (currentProduct === null || data.products[0] === currentProduct);
  const tabPartnership = isOpenTab ? data.partnership : null;
  const totalPages = data ? Math.max(Math.ceil(data.total / data.page_size), 1) : 1;
  // Celular: a página nova entra embaixo, sem apagar os cards que já estão na tela
  const appending = isMobile && request.page > 1;
  const showSkeleton = !data || (loading && !appending);
  // Produto da lista (ao abrir, o da URL). Empréstimo e seguro têm card vertical: até três por linha, todos da mesma altura
  // (auto-rows-fr); no celular, um por linha, cada um com a sua. Os demais produtos, um por linha
  const listProduct = currentProduct ?? selectedSection?.products[0] ?? urlProduct ?? SECTIONS[0].products[0];
  const listGrid = `grid grid-cols-1 gap-4 ${isTabPerProduct(listProduct) ? "md:auto-rows-fr md:grid-cols-2 xl:grid-cols-3" : ""}`;

  /** Abre uma aba da seção atual, na primeira página. */
  const openTab = (tab: ScreenTab) => setRequest({ sectionKey: selectedSection?.key ?? null, product: tab.product, tab: tab.key, page: 1 });

  /** Computador: abre outra página e volta ao topo da lista. */
  const openPage = (page: number) => {
    setRequest({ sectionKey: selectedSection?.key ?? null, product: currentProduct, tab: currentTab, page });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** "Ver produtos" (sem nenhuma simulação): a home, na mesma visita. */
  const openProducts = () => {
    const visit = { ...(search.visit_id ? { visit_id: search.visit_id } : {}), ...(search.visit_update_id ? { visit_update_id: search.visit_update_id } : {}) };
    navigate({ to: HOME_ROUTE as never, search: visit as never });
  };

  /** "Simular novamente": CONSULT com o produto e o lote (o orquestrador decide a rota). */
  const handleSimulateAgain = useCallback(
    async (itemId: string, simulationProductId: number, offerId: string | null) => {
      setSimulatingId(itemId);
      setErrorId(null);
      try {
        const currentHref = window.location.href;
        const response = await callOrchestrator(
          {
            action: "CONSULT",
            product_id: String(simulationProductId),
            ...(search.visit_id ? { visit_id: search.visit_id } : {}),
            ...(search.visit_update_id ? { visit_update_id: search.visit_update_id } : {}),
            ...(offerId ? { offer_id: offerId } : {}),
            origin_url: currentHref,
            interaction_context: { origin_url: currentHref, utm_source: "/produtos/simulacoes", utm_medium: "referral", utm_campaign: "simulate_again" },
          },
          "POST",
          { originPath: window.location.pathname + window.location.search },
        );
        if (!response?.url) throw new Error("URL de redirecionamento ausente.");
        if (response.state) setFastPathState(response.state);
        const target = new URL(response.url, window.location.origin);
        if (target.origin === window.location.origin) {
          navigate({ to: target.pathname as never, search: Object.fromEntries(target.searchParams.entries()) as never });
        } else {
          window.location.href = response.url;
        }
      } catch (caught: unknown) {
        const error = caught as CaughtError;
        if (error?.code === "SESSION_EXPIRED" || error?.code === "UNAUTHORIZED" || error?.status === 401) {
          clearSession();
          window.location.href = appPath(error?.fallback_url || buildSigninRedirect(window.location.pathname + window.location.search));
          return;
        }
        setSimulatingId(null);
        setErrorId(itemId);
      }
    },
    [navigate, search.visit_id, search.visit_update_id],
  );

  /** Card de uma simulação da seção aberta. Publicada (lote ainda em negócio): a foto/título abrem o painel. */
  const renderSimulation = (simulation: CustomerSimulation) => {
    const Card = SIMULATION_CARDS[simulation.product_id] ?? VeiculosSimulationCard;
    const published = !!simulation.offer && simulation.offer.offer_available !== false;
    return (
      <Card
        key={simulation.id}
        simulation={simulation}
        partnership={tabPartnership ? null : simulation.partnership}
        simulating={simulatingId === simulation.id}
        error={errorId === simulation.id ? SIMULATE_ERROR : null}
        customerName={userProfile?.name}
        onSimulateAgain={() => handleSimulateAgain(simulation.id, simulation.product_id, simulation.offer?.offer_id ?? null)}
        onOpenDetail={published && simulation.offer ? () => setDetail({ item: toOfferItem(simulation.offer!), simulation }) : undefined}
      />
    );
  };

  /** Card de uma consulta de seguro. */
  const renderRedirect = (redirect: PartnerRedirect) => (
    <SeguroAutoSimulationCard
      key={redirect.id}
      redirect={redirect}
      partnership={tabPartnership ? null : redirect.partnership}
      simulating={simulatingId === redirect.id}
      error={errorId === redirect.id ? SIMULATE_ERROR : null}
      onSimulateAgain={() => handleSimulateAgain(redirect.id, redirect.product_id, null)}
    />
  );

  // Celular: pede mais 24 quando a rolagem chega perto do fim (mesma medida da lista de ofertas)
  const sectionOpenKey = selectedSection?.key ?? null;
  const loadedPage = data?.page ?? 1;
  useEffect(() => {
    if (!isMobile) return;
    /** Perto do fim da página e com mais para mostrar: pede a próxima. */
    const handleScroll = () => {
      if (loading || loadError || loadedPage >= totalPages) return;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 400) {
        setRequest({ sectionKey: sectionOpenKey, product: currentProduct, tab: currentTab, page: loadedPage + 1 });
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [isMobile, loading, loadError, loadedPage, totalPages, sectionOpenKey, currentProduct, currentTab]);

  /** Falha ao carregar (ao abrir ou ao trocar de página, aba ou produto): tela padrão de erro, que tenta de novo sozinha
   *  em 5 segundos (ou no botão) com o mesmo pedido. No celular cobre a lista; os cards já carregados voltam depois. */
  const pageError = loadError && (
    <ErrorCountdown
      inline
      message="Não foi possível carregar as suas simulações."
      detail={loadError}
      onRetry={() => setRequest((current) => ({ ...current }))}
    />
  );

  /** Lista de seções: horizontal no celular (topo), coluna vertical no desktop (esquerda). No celular usa a faixa do carrossel
   *  de opções: a escolhida vai para o meio e fica 10% maior (box, desenho e nome). A altura da faixa é fixa, para as abas não
   *  se mexerem ao trocar. No desktop todos já aparecem, então nada rola: a escolhida cresce os mesmos 10% com `scale`, que
   *  não muda o espaço ocupado, e as outras não se mexem. */
  const selectedIndex = sections.findIndex((sec) => sec.key === selectedSection?.key);
  const productBoxes = (
    <DragStrip selected={selectedIndex >= 0 ? selectedIndex : undefined} className="flex h-[131px] items-center gap-3 md:h-auto md:flex-col md:gap-3 md:overflow-x-visible md:py-[5px]">
      {sections.map((sec) => {
        const active = selectedSection?.key === sec.key;
        return (
          <button
            key={sec.key}
            type="button"
            data-option
            onClick={() => setRequest({ sectionKey: sec.key, product: null, tab: null, page: 1 })}
            aria-pressed={active}
            disabled={sec.total === 0}
            className={`carousel-box group/box relative flex shrink-0 flex-col items-center overflow-hidden rounded-[4px] border bg-white dark:bg-neutral-900 transition-[color,background-color,border-color,scale] duration-200 md:h-[105px] ${
              active
                ? "w-[141px] border-2 border-[#64A1E7] md:w-32 md:scale-110"
                : `w-32 border border-neutral-200 dark:border-neutral-700 ${sec.total === 0 ? "cursor-not-allowed opacity-40" : "hover:border-[#64A1E7]/60"}`
            }`}
          >
            <span className={`absolute right-1.5 top-1.5 z-10 min-w-5 rounded-full px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums transition-colors ${active ? "fill-gradient text-white" : "carousel-pill-idle bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300"}`}>
              {sec.total.toLocaleString("pt-BR")}
            </span>
            <div className={`relative flex w-full items-center justify-center ${active ? "h-[87px] p-[13px] md:h-20 md:p-3" : "h-20 p-3"}`}>
              <ArtBlob art={sec.image} className="h-[105%]" />
              <img
                src={nightMode ? `/assets/home/${sec.image}-dark-240.webp` : `/assets/home/${sec.image}-240.webp`}
                alt=""
                loading="lazy"
                className={`relative max-h-full w-auto object-contain transition-all duration-300 ${active ? "" : `grayscale ${sec.total === 0 ? "" : "group-hover/box:grayscale-0"}`}`}
              />
            </div>
            <span className={`w-full px-2 pb-2 text-center font-semibold leading-tight ${active ? "text-[13px] text-[#2246A7] md:text-xs dark:text-neutral-100" : "text-xs text-neutral-700 dark:text-neutral-300"}`}>
              {sec.name}
            </span>
          </button>
        );
      })}
    </DragStrip>
  );

  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100 pt-16 pb-20 rounded-none transition-colors">
      <PanelHeader
        showNav={false}
        showAuth={true}
        sessionToken={sessionToken}
        userData={userProfile}
        onLogout={() => logout({ purgeEnv: true })}
        onNavigate={(path) => navigate({ to: path as never })}
        nightMode={nightMode}
        onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")}
        backTo={HOME_ROUTE}
      />

      <main className="mx-auto max-w-[1600px] px-4 pt-4 pb-8">
        {/* Grid: abas (coluna direita, linha de cima) · carrossel (esquerda) e cards (direita) na linha de baixo.
            Assim as abas ficam SÓ sobre os cards e o carrossel começa alinhado ao primeiro card. */}
        <div className="md:grid md:grid-cols-[9rem_minmax(0,1fr)] md:gap-x-6">
          {/* Carrossel de produtos: horizontal no topo (celular); coluna esquerda, alinhada aos cards (desktop). */}
          <aside className="mb-2 md:mb-0 md:col-start-1 md:row-start-2">
              <div className="carousel-scroll-fade">
                {!data ? (
                  <div className="flex h-[131px] items-center gap-3 overflow-hidden animate-pulse md:h-auto md:flex-col md:gap-3 md:py-[5px]">
                    {SECTIONS.map((sec) => (
                      <div
                        key={sec.key}
                        className="flex w-32 shrink-0 flex-col items-center gap-2 rounded-[4px] border border-neutral-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900"
                      >
                        <div className="h-14 w-16 bg-neutral-100 dark:bg-neutral-800" />
                        <div className="h-3 w-16 bg-neutral-100 dark:bg-neutral-800" />
                      </div>
                    ))}
                  </div>
                ) : (
                  productBoxes
                )}
              </div>
          </aside>

          {/* Abas: só sobre os cards (coluna direita, linha de cima). */}
          <div className="md:col-start-2 md:row-start-1">
            {!data && !loadError && (
              <div className="mb-4 flex gap-5 border-b border-neutral-200 dark:border-neutral-800 animate-pulse">
                <div className="mb-3 h-5 w-28 bg-neutral-100 dark:bg-neutral-800" />
                <div className="mb-3 h-5 w-24 bg-neutral-100 dark:bg-neutral-800" />
              </div>
            )}
            {data && owned.length > 0 && (
              // Celular: o selo de parceria fica na linha de cima, para não cobrir as abas; desktop: na mesma linha, à direita
              <div className="mb-4 flex flex-col-reverse items-start gap-2 border-b border-neutral-200 dark:border-neutral-800 md:flex-row md:items-center md:justify-between md:gap-4">
                <div className="flex max-w-full gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {tabs.map((t) => {
                    const active = t.product !== null ? currentProduct === t.product : currentTab === t.key;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => openTab(t)}
                        className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-3 py-3 text-xs transition-colors ${
                          active ? "border-[#2246A7] font-semibold text-neutral-900 dark:text-neutral-100" : "border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                        }`}
                      >
                        <span>{t.label}</span>
                        <Badge variant={active ? "default" : "secondary"} className="min-w-6 justify-center px-2 text-[10px]">
                          {t.total.toLocaleString("pt-BR")}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
                {/* Selo de parceria da aba (no desktop à direita, alinhado com as abas; no celular acima delas, com a letra menor na tela estreita) */}
                {tabPartnership?.name && (
                  <div className="mb-1 flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-none border border-neutral-200 bg-neutral-50 px-3 py-1.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800">
                    {tabPartnership.label && (
                      <span className="font-mono text-[clamp(8px,2.7vw,10px)] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        {tabPartnership.label}
                      </span>
                    )}
                    <strong className="truncate text-[clamp(9px,3vw,12px)] font-medium text-neutral-900 dark:text-neutral-100">{tabPartnership.name}</strong>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="min-w-0 md:col-start-2 md:row-start-2">
            {loadError ? (
          pageError
        ) : data && owned.length === 0 ? (
          // Mesmo desenho do "Nenhuma oferta disponível" dos passos: ilustração, título, texto e botão
          <div className="flex flex-col items-center space-y-6 py-8 text-center md:py-16">
            <div className="relative flex h-36 w-36 items-center justify-center">
              <ArtBlob art="financiamentoveiculos" />
              <img
                src={nightMode ? "/assets/home/financiamentocreditonegada-dark-320.webp" : "/assets/home/financiamentocreditonegada-320.webp"}
                alt=""
                className="relative h-full w-full object-contain"
              />
            </div>
            <div className="mx-auto max-w-xs space-y-2">
              <h3 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">Você ainda não tem simulações</h3>
              <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">Escolha um produto e faça a sua primeira simulação.</p>
            </div>
            <Button
              onClick={openProducts}
              variant="outline"
              className="group flex h-10 w-full max-w-xs cursor-pointer items-center justify-center gap-2 rounded-none border border-neutral-200 bg-white text-[13px] font-medium text-neutral-900 shadow-xs transition-all duration-300 ease-out hover:border-neutral-900 hover:bg-neutral-900 hover:text-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-white dark:hover:bg-white dark:hover:text-neutral-900"
            >
              <span>Ver produtos</span>
              <ArrowRight size={15} strokeWidth={1.5} className="transition-transform duration-300 group-hover:translate-x-1" />
            </Button>
          </div>
        ) : showSkeleton ? (
          <>
            {/* Cards fantasma, do produto da seção aberta (ao abrir, o da URL) */}
            <div className={listGrid}>
              {(() => {
                const SkeletonCard = SIMULATION_CARD_SKELETONS[listProduct] ?? ImoveisSimulationCardSkeleton;
                return [0, 1, 2, 3].map((i) => <SkeletonCard key={i} />);
              })()}
            </div>
          </>
        ) : (
          <>
            {offersOutdated && (
              <p className="mb-3 text-[11px] text-neutral-500 dark:text-neutral-400">Não foi possível conferir os lotes agora; os dados são da última consulta.</p>
            )}

            <div className={listGrid}>
              {items.simulations.map(renderSimulation)}
              {items.redirects.map(renderRedirect)}
            </div>

            {/* Paginação no desktop e fim da lista no celular (mesmo padrão das ofertas). */}
            {totalPages > 1 && (
              <>
                <div className="hidden md:flex items-center justify-center gap-3 py-8 mt-2">
                  <button
                    type="button"
                    disabled={loadedPage === 1}
                    onClick={() => openPage(Math.max(loadedPage - 1, 1))}
                    className="group flex items-center gap-1 rounded-none border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-900 transition-colors hover:border-[#2246A7] hover:bg-[#2246A7] hover:text-white disabled:border-neutral-100 disabled:bg-white disabled:text-neutral-300 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:disabled:border-neutral-800 dark:disabled:bg-neutral-900 dark:disabled:text-neutral-700"
                  >
                    <span className="inline-block transition-transform duration-300 group-hover:-translate-x-1">←</span> Anterior
                  </button>
                  <span className="px-2 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">Página {loadedPage} de {totalPages}</span>
                  <button
                    type="button"
                    disabled={loadedPage >= totalPages}
                    onClick={() => openPage(Math.min(loadedPage + 1, totalPages))}
                    className="group flex items-center gap-1 rounded-none border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-900 transition-colors hover:border-[#2246A7] hover:bg-[#2246A7] hover:text-white disabled:border-neutral-100 disabled:bg-white disabled:text-neutral-300 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:disabled:border-neutral-800 dark:disabled:bg-neutral-900 dark:disabled:text-neutral-700"
                  >
                    Próxima <span className="inline-block transition-transform duration-300 group-hover:translate-x-1">→</span>
                  </button>
                </div>
                <div className="md:hidden py-8 text-center">
                  {loading && <span className="text-xs text-neutral-500 dark:text-neutral-400">Carregando mais simulações...</span>}
                  {!loading && !loadError && loadedPage >= totalPages && (
                    <span className="text-xs text-neutral-400 dark:text-neutral-500">Você viu todas as simulações.</span>
                  )}
                </div>
              </>
            )}

            {data.total === 0 && (
              <p className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">Nenhuma simulação nesta aba.</p>
            )}
          </>
        )}
          </div>
        </div>
      </main>

      {/* Painel lateral do lote (mesmo das ofertas), aberto ao clicar na foto/título de uma publicada. */}
      <OfferPreviewSheet
        item={detail?.item ?? null}
        simulated
        idx={-1}
        isCartao={detail?.simulation.product_id === 8}
        loading={detail ? simulatingId === detail.simulation.id : false}
        disabled={simulatingId !== null}
        hasError={detail ? errorId === detail.simulation.id : false}
        onSimulate={() => {
          if (detail) handleSimulateAgain(detail.simulation.id, detail.simulation.product_id, detail.simulation.offer?.offer_id ?? null);
        }}
        onClose={() => setDetail(null)}
        requiresLogin={false}
        currentValueNote={
          detail && offerValueChanged(detail.simulation.offer) && detail.simulation.offer?.offer_current_value != null
            ? `Valor atual: ${BRL(detail.simulation.offer.offer_current_value)} em ${formatDate(detail.simulation.offer.offer_checked_at).d} ${formatDate(detail.simulation.offer.offer_checked_at).h}. O valor pode mudar até o fim do evento.`
            : undefined
        }
      />
    </div>
  );
}
