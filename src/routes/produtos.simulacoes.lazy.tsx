/**
 * @fileoverview Rota: /produtos/simulacoes — Minhas simulações (cliente logado)
 * @path src/routes/produtos.simulacoes.lazy.tsx
 *
 * Lista as simulações do cliente da sessão sbX, por produto:
 * - Topo: carrossel de produtos logo abaixo do header (box azul com ícone, nome e a quantidade num retângulo).
 *   Só aparecem os produtos que o cliente tem. No celular fica preso abaixo da logo e sobe quando ela some ao rolar
 *   (`html[data-mobile-logo=hidden]`), como a barra de filtros de produtos.ofertas.
 * - Abas do grupo do produto (desenho da tela Bancos: nome + Badge com a quantidade): Financiamento e Cartão =
 *   Publicadas · Encerradas; Crédito = Em andamento · Expirados; Seguro = idas ao parceiro.
 * - Um card por produto, em `products/<tipo>/<produto>/simulations/`.
 * - "Simular novamente": CONSULT no orquestrador com o produto (e o lote, quando houver), como o "Simular" de
 *   produtos.ofertas; o orquestrador decide a rota (AGENTS.md §7).
 *
 * Exige login: fica fora do `isPublicPath` de produtos.lazy.tsx. Dados pela `sbx-simulation-query` em modo `full`
 * (confere os lotes na Superbid antes de responder). Regras em `simulations/simulation-rules.ts`.
 * `?produto=<id>` abre no produto (botão "Minhas simulações" da home).
 *
 * Histórico:
 * - 26/12/2026: carrossel de produtos com as ilustrações da home (card quadrado, nome embaixo, selecionado com borda); contador em pílula.
 * - 26/12/2026: cards e skeleton no padrão visual das ofertas (CardOfferV); carrossel de produtos fixo no
 * desktop (sticky, abaixo do header); skeleton-espelho por produto; abas com Badge azul (ativa) / cinza; sem título na página.
 * - 26/12/2026: criação.
 */

import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { CreditCard } from "lucide-react";
import { Badge } from "@/design-system/sbx-design-system-9f1c03/components/ui/badge";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";
import { PanelHeader } from "@/features/financial-hub/components/layout/PanelHeader";
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { callOrchestrator } from "@/features/financial-hub/core/services/gateway";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { fetchSimulationsQuery, type SimulationsQueryResult } from "@/services/simulation";
import { appPath, buildSigninRedirect, HOME_ROUTE } from "@/config/routes";
import { clearSession } from "@/services/session";
import type { CaughtError } from "@/features/financial-hub/components/shared/types";
import {
  groupOf,
  productsWithTotals,
  tabOf,
  TABS_BY_GROUP,
  type CustomerSimulation,
  type PartnerRedirect,
  type SimulationTab,
} from "@/features/financial-hub/simulations/simulation-rules";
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
import type { ProductSimulationCardProps } from "@/features/financial-hub/components/shared/simulations/types";

export const Route = createLazyFileRoute("/produtos/simulacoes")({
  component: SimulationsPage,
});

/** Ilustração do box de cada produto (as mesmas da home, em public/assets/home). */
const PRODUCT_IMAGE: Record<number, string> = {
  1: "financiamentoimoveis",
  2: "financiamentoveiculos",
  3: "financiamentoveiculos",
  4: "financiamentoveiculos",
  5: "financiamentoveiculos",
  6: "carhomeequity",
  7: "carhomeequity",
  8: "cartao",
  9: "seguros",
  10: "seguros",
};

/** Card de cada produto com simulação (o seguro usa o card de ida ao parceiro). */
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

/** Tela Minhas simulações. */
function SimulationsPage() {
  const { sessionToken, userProfile, logout } = useFinancialAuth();
  const navigate = useNavigate();
  const search = Route.useSearch() as { visit_id?: string; visit_update_id?: string; produto?: string };
  const { setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  const [data, setData] = useState<SimulationsQueryResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [productId, setProductId] = useState<number | null>(search.produto ? Number(search.produto) : null);
  const [tab, setTab] = useState<SimulationTab | null>(null);
  const [simulatingId, setSimulatingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchSimulationsQuery("full", { signal: controller.signal })
      .then((result) => setData(result))
      .catch((caught: CaughtError) => {
        if (controller.signal.aborted) return;
        setLoadError(caught?.code ? `${caught.code}${caught.message ? `: ${caught.message}` : ""}` : "Falha ao carregar as simulações.");
      });
    return () => controller.abort();
  }, []);

  const products = useMemo(() => (data ? productsWithTotals(data.simulations, data.partner_redirects) : []), [data]);

  // Produto aberto: o da URL, se o cliente tiver; senão o primeiro
  const selectedProduct = products.find((p) => p.productId === productId) ?? products[0] ?? null;
  const group = selectedProduct ? groupOf(selectedProduct.productId) : null;
  const tabs = group ? TABS_BY_GROUP[group] : [];
  const currentTab = tabs.find((t) => t.key === tab)?.key ?? tabs[0]?.key ?? null;

  const productSimulations = useMemo(
    () => (data && selectedProduct ? data.simulations.filter((s) => s.product_id === selectedProduct.productId) : []),
    [data, selectedProduct],
  );
  const productRedirects = useMemo(
    () => (data && selectedProduct ? data.partner_redirects.filter((r) => r.product_id === selectedProduct.productId) : []),
    [data, selectedProduct],
  );

  /** Quantidade de cada aba do produto aberto. */
  const tabCounts = useMemo(() => {
    const counts: Partial<Record<SimulationTab, number>> = {};
    for (const s of productSimulations) counts[tabOf(s)] = (counts[tabOf(s)] ?? 0) + 1;
    if (productRedirects.length > 0) counts.all = (counts.all ?? 0) + productRedirects.length;
    return counts;
  }, [productSimulations, productRedirects]);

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
            interaction_context: { origin_url: currentHref, utm_source: "simulations", utm_medium: "referral", utm_campaign: "simulate_again" },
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

  /** Card de uma simulação do produto aberto. */
  const renderSimulation = (simulation: CustomerSimulation) => {
    const Card = SIMULATION_CARDS[simulation.product_id] ?? VeiculosSimulationCard;
    return (
      <Card
        key={simulation.id}
        simulation={simulation}
        simulating={simulatingId === simulation.id}
        error={errorId === simulation.id ? SIMULATE_ERROR : null}
        onSimulateAgain={() => handleSimulateAgain(simulation.id, simulation.product_id, simulation.offer?.offer_id ?? null)}
      />
    );
  };

  /** Card de uma ida ao site do parceiro (seguro). */
  const renderRedirect = (redirect: PartnerRedirect) => (
    <SeguroAutoSimulationCard
      key={redirect.id}
      redirect={redirect}
      simulating={simulatingId === redirect.id}
      error={errorId === redirect.id ? SIMULATE_ERROR : null}
      onSimulateAgain={() => handleSimulateAgain(redirect.id, redirect.product_id, null)}
    />
  );

  const visibleSimulations = productSimulations.filter((s) => tabOf(s) === currentTab);

  /** Carrossel de produtos (box azul: ícone, nome e quantidade). */
  const productBoxes = (
    <div className="flex gap-3 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {products.map((p) => {
        const base = PRODUCT_IMAGE[p.productId];
        const active = selectedProduct?.productId === p.productId;
        return (
          <button
            key={p.productId}
            type="button"
            onClick={() => {
              setProductId(p.productId);
              setTab(null);
            }}
            aria-pressed={active}
            className={`relative flex w-32 shrink-0 flex-col items-center overflow-hidden rounded-none border bg-white dark:bg-neutral-900 transition-colors ${
              active ? "border-2 border-[#2246A7]" : "border border-neutral-200 hover:border-[#2246A7]/60 dark:border-neutral-700"
            }`}
          >
            <span className="absolute right-1.5 top-1.5 z-10 min-w-5 rounded-full fill-gradient px-1.5 py-0.5 text-center text-[10px] font-bold text-white tabular-nums">
              {p.total.toLocaleString("pt-BR")}
            </span>
            <div className="flex h-20 w-full items-center justify-center p-2">
              {base ? (
                <img
                  src={nightMode ? `/assets/home/${base}-dark-240.webp` : `/assets/home/${base}-240.webp`}
                  alt=""
                  loading="lazy"
                  className="h-full w-auto object-contain"
                />
              ) : (
                <CreditCard className="h-8 w-8 text-neutral-400" />
              )}
            </div>
            <span className={`w-full px-2 pb-2 text-center text-xs font-semibold leading-tight ${active ? "text-[#2246A7] dark:text-neutral-100" : "text-neutral-700 dark:text-neutral-300"}`}>
              {p.name}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100 pb-20 md:pt-16 rounded-none transition-colors">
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

      {/* Celular: carrossel preso abaixo da logo (60px); quando a logo some ao rolar, cola no alto */}
      {products.length > 0 && (
        <div className="md:hidden fixed top-[60px] [html[data-mobile-logo=hidden]_&]:top-0 transition-[top] duration-300 left-0 w-full bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-700 shadow-xs z-40">
          {productBoxes}
        </div>
      )}

      {/* Desktop: carrossel fixo abaixo do header (h-16); os cards passam por baixo ao rolar */}
      {products.length > 0 && (
        <div className="hidden md:block sticky top-16 z-30 bg-white/70 dark:bg-neutral-950/70 backdrop-blur-md">
          <div className="max-w-7xl mx-auto">{productBoxes}</div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 pt-[124px] md:pt-6 pb-8">
        {loadError ? (
          <p className="border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">{loadError}</p>
        ) : !data ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {(() => {
              const SkeletonCard = (productId && SIMULATION_CARD_SKELETONS[productId]) || ImoveisSimulationCardSkeleton;
              return [0, 1, 2, 3].map((i) => <SkeletonCard key={i} />);
            })()}
          </div>
        ) : products.length === 0 ? (
          <div className="bg-neutral-50 dark:bg-neutral-900 p-12 text-center border border-neutral-200 dark:border-neutral-700 my-12">
            <p className="text-neutral-500 dark:text-neutral-400 text-sm">Você ainda não tem simulações.</p>
          </div>
        ) : (
          <>
            {!data.offers_refreshed && (
              <p className="mb-3 text-[11px] text-neutral-500 dark:text-neutral-400">Não foi possível conferir os lotes agora; os dados são da última consulta.</p>
            )}

            {/* Abas do grupo: mesmo desenho da tela Bancos */}
            <div className="mb-5 flex gap-1 overflow-x-auto whitespace-nowrap border-b border-neutral-200 dark:border-neutral-800 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-3 py-3 text-xs transition-colors ${
                    currentTab === t.key ? "border-[#2246A7] font-semibold text-neutral-900 dark:text-neutral-100" : "border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                  }`}
                >
                  <span>{t.label}</span>
                  <Badge variant={currentTab === t.key ? "default" : "secondary"} className="min-w-6 justify-center px-2 text-[10px]">
                    {(tabCounts[t.key] ?? 0).toLocaleString("pt-BR")}
                  </Badge>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {group === "insurance" ? productRedirects.map(renderRedirect) : visibleSimulations.map(renderSimulation)}
            </div>

            {(group === "insurance" ? productRedirects.length : visibleSimulations.length) === 0 && (
              <p className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">Nenhuma simulação nesta aba.</p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
