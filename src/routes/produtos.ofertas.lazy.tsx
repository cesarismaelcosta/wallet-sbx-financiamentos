/**
 * @fileoverview 🛍️ Componente: OfferDetailsProdutos (Vitrine Central de Ofertas / Prateleira Mid-Funnel)
 * @module routes
 * @path src/routes/produtos.ofertas.lazy.tsx
 *
 * =========================================================================
 * 🤖 PADRÃO GEMINI PRO ARQUITETURA: ZERO-TRUST, OLAP & NEUTRAL PURITY
 * =========================================================================
 * @description Vitrine central de ofertas atuando como Mid-Funnel institucional.
 * Integrada diretamente ao BFF de queries de ofertas (`sbx-offer-query`) para performance
 * máxima, filtros dinâmicos de categorias e preservação de cursor OLAP para simulação.
 *
 * [MECÂNICA ARQUITETURAL V3 - BLINDAGEM NEUTRA AUTOCONTIDA & SBX DESIGN SYSTEM]:
 * 1. {Bypass de Tokens Globais Contaminados}: Substitui tokens genéricos do tema
 *    (`bg-background`, `border-border`, `text-foreground`, `bg-muted`, `bg-popover`)
 *    por classes utilitárias neutras puras (`bg-white`, `border-neutral-200`,
 *    `text-neutral-900`, `bg-neutral-100`, `bg-neutral-50`), assegurando pureza visual.
 * 2. {Zero-Radius Strict Governance}: Aplica cantos retos estritos (`rounded-none`)
 *    em todos os elementos interativos: dropdowns de filtro/ordenação, botões de paginação,
 *    barras móveis, contêineres de aviso e cascas estruturais.
 * 3. {Primitivo Skeleton Autocontido}: O `OfferSkeletonLoader` descarta o componente
 *    global `<Skeleton />`, utilizando marcação crua neutra (`bg-neutral-100`, `bg-neutral-200/80`)
 *    para anular vazamentos de tons lavanda/lilás herdados do root.
 * 4. {Cart & Telemetry Preservation (OLAP)}: O método `handleSimulacao` mantém
 *    o repasse estrito de `visit_id` e `visit_update_id` no payload `CONSULT`,
 *    garantindo continuidade da jornada sem duplicar instâncias de visita.
 * 5. {Zero-Latency Fast Path}: Hidrata o cofre efêmero da RAM (`setFastPathState`)
 *    antes da transição SPA pelo TanStack Router, permitindo montagem instantânea do Wizard.
 * 6. {Sem login}: a lista abre sem sessão. Os lotes vêm da `public-gateway`
 *    (`fetchOffersQuery` com `isPublic`) e o botão "Simular" mostra um cadeado: no clique o
 *    servidor responde sem sessão (`UNAUTHORIZED`) com o destino assinado e a tela leva ao
 *    login; depois do login o cliente volta para esta lista. A faixa de valor de imóveis
 *    (config do produto) só é lida com sessão.
 * 7. {Veículos}: `flow=Veículos` (ou `Veiculos`) mostra a escolha entre Carros e Caminhões.
 *    Abre em Carros; se Carros não tiver lotes, abre em Caminhões. A opção sem lotes fica
 *    desabilitada com "Aguarde novos lotes" (quantidades lidas com `pageSize=1`).
 * 8. {Simulação depois do login}: no "Simular", a página de volta enviada ao servidor
 *    (`origin_url` do corpo, de onde sai o destino assinado, e `x-original-url`, opção
 *    `originPath` de `callOrchestrator`) leva o lote e o produto (`simulate_offer`/`simulate_product`)
 *    e, sem login, a assinatura da visita anônima guardada na aba (`visit_sig`, nunca na barra
 *    do navegador). Se o login for pedido (sem sessão ou sessão
 *    expirada), o destino assinado volta para esta lista com esses parâmetros; já logado, a tela
 *    os tira da URL e dispara a simulação do lote. Sem sessão, o login abre sem o aviso de
 *    sessão expirada (`signinUrlWithoutExpiredNotice`).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro (Architectural Mechanics)
 * @author Claude
 * @version 9.3.0 (Lista sem login e Veículos)
 */

import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, createLazyFileRoute } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, SlidersHorizontal, ArrowUpDown, Building2, MapPin, Car } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { PanelHeader } from "@/features/financial-hub/components/layout/PanelHeader";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";

import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { fetchOffersQuery } from "@/services/offer";
import { logSystemError } from "@/services/systemNotification";
import { clearSession } from "@/services/session";
import { callOrchestrator, callOrchestratorConfigs, signinUrlWithoutExpiredNotice, visitSignatureFor } from "@/features/financial-hub/core/services/gateway";
import { setFastPathState } from "@/features/financial-hub/core/services/fastPathCache";
import { CardOfferV } from "@/features/financial-hub/components/shared/renderes/CardOfferV";
import { CardOfferVSkeleton } from "@/features/financial-hub/components/shared/renderes/CardOfferVSkeleton";
import { HOME_ROUTE, buildSigninRedirect } from "@/config/routes";
import type { CaughtError } from "@/features/financial-hub/components/shared/types";
import type { LucideIcon } from "lucide-react";
import type { CardOfferItem } from "@/features/financial-hub/components/shared/renderes/CardOfferV";

// =========================================================================
// [TAXONOMIA VISUAL]: Dicionário Estático de Categorias Oficiais
// =========================================================================
const SUPERBID_CATEGORY_FILTERS = [
  { name: "Todas", filterValue: null, active: true },
  { name: "Imóveis", filterValue: "imoveis", active: true },
  { name: "Carros & Motos", filterValue: "carros-motos", active: true },
  { name: "Caminhões & Ônibus", filterValue: "caminhoes-onibus", active: true },
  { name: "Máquinas Pesadas & Agrícolas", filterValue: "maquinas-pesadas-agricolas", active: true },
  { name: "Movimentação & Transporte", filterValue: "movimentacao-transporte", active: true },
  { name: "Industrial, Máquinas & Equipamentos", filterValue: "industrial-maquinas-equipamentos", active: true },
  { name: "Animais", filterValue: "animais", active: false },
  { name: "Tecnologia", filterValue: "tecnologia", active: true },
  { name: "Móveis e Decoração", filterValue: "moveis-e-decoracao", active: true },
  { name: "Bolsas, Canetas, Joias", filterValue: "bolsas-canetas-joias-e-relogios", active: true },
  { name: "Sucatas , Materiais & Resíduos", filterValue: "sucatas-materiais-residuos", active: true },
  { name: "Eletrodomésticos", filterValue: "eletrodomesticos", active: true },
  { name: "Materiais Para Construção Civil", filterValue: "materiais-para-construcao-civil", active: true },
];

const FILTER_OPTIONS = [
  { label: "Todas", value: "" },
  ...SUPERBID_CATEGORY_FILTERS.filter((c) => c.active && c.filterValue).map((c) => ({
    label: c.name,
    value: c.filterValue || "",
  })),
];

const SORT_OPTIONS = [
  { label: "Relevância", value: "relevancia" },
  { label: "Maior Valor", value: "maior_valor" },
  { label: "Menor Valor", value: "menor_valor" },
  { label: "Mais Visitados", value: "mais_visitados" },
  { label: "Encerramento", value: "encerramento_proximo" },
];

// Imóveis: filtros da vitrine (o sbx-offer-query converte para os filtros da Superbid)
const PROPERTY_CATEGORY_OPTIONS = [
  { label: "Todos os tipos", value: "" },
  { label: "Residenciais", value: "residenciais" },
  { label: "Comerciais", value: "comerciais" },
  { label: "Industriais", value: "industriais" },
  { label: "Rurais", value: "rurais" },
];

const UF_OPTIONS = [
  { label: "Todos os estados", value: "" },
  ...[
    ["AC", "Acre"], ["AL", "Alagoas"], ["AP", "Amapá"], ["AM", "Amazonas"], ["BA", "Bahia"],
    ["CE", "Ceará"], ["DF", "Distrito Federal"], ["ES", "Espírito Santo"], ["GO", "Goiás"],
    ["MA", "Maranhão"], ["MT", "Mato Grosso"], ["MS", "Mato Grosso do Sul"], ["MG", "Minas Gerais"],
    ["PA", "Pará"], ["PB", "Paraíba"], ["PR", "Paraná"], ["PE", "Pernambuco"], ["PI", "Piauí"],
    ["RJ", "Rio de Janeiro"], ["RN", "Rio Grande do Norte"], ["RS", "Rio Grande do Sul"],
    ["RO", "Rondônia"], ["RR", "Roraima"], ["SC", "Santa Catarina"], ["SP", "São Paulo"],
    ["SE", "Sergipe"], ["TO", "Tocantins"],
  ].map(([uf, name]) => ({ label: name, value: uf })),
];

// =========================================================================
// [CONFIGURAÇÃO DE FLUXOS E PRODUTOS]
// =========================================================================
const FLOW_MAP: Record<string, { product_id: number; category_id?: number }> = {
  Carros: { product_id: 2 },
  Caminhões: { product_id: 5 },
  Imóveis: { product_id: 1, category_id: 13 },
  Cartão: { product_id: 8 },
  MaquinasAgricolas: { product_id: 3 },
  MaquinasAmarelas: { product_id: 4 },
};

// Veículos: lista com a escolha entre Carros e Caminhões (os dois produtos de FLOW_MAP)
const VEHICLE_FLOW_KEYS = ["Veículos", "Veiculos"];
type VehicleKey = "Carros" | "Caminhões";
const VEHICLE_KEYS: VehicleKey[] = ["Carros", "Caminhões"];
const NO_LOTS_HINT = "Aguarde novos lotes";

// Simulação pedida antes do login: lote e produto na URL de volta (tirados da URL ao voltar)
const RESUME_OFFER_PARAM = "simulate_offer";
const RESUME_PRODUCT_PARAM = "simulate_product";

function OfferDetailsSBXPage() {
  const params = new URLSearchParams(window.location.search);
  const flow = params.get("flow") || "Carros";
  return <OfferDetailsProdutos flowKey={flow} />;
}

export const Route = createLazyFileRoute("/produtos/ofertas")({
  component: OfferDetailsSBXPage,
  pendingComponent: OfferSkeletonLoader,
});

// =========================================================================
// [COMPONENTE DROPDOWN DESKTOP - SBX DESIGN SYSTEM]
// =========================================================================
/** Opção dos menus de filtro. `disabled` + `hint`: opção visível, mas sem clique. */
interface FilterOption {
  label: string;
  value: string;
  disabled?: boolean;
  hint?: string;
}

interface DesktopDropdownProps {
  icon?: LucideIcon;
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  align?: "left" | "right";
}

function DesktopDropdown({ icon: Icon, label, value, options, onChange, align = "left" }: DesktopDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const displayLabel = options.find((o) => o.value === value)?.label || label;

  return (
    <div className="relative" ref={ref}>
      <div
        className="flex items-center justify-between gap-2 px-3.5 py-2 border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 min-w-[160px] rounded-none shadow-xs cursor-pointer transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-2">
          {Icon && <Icon size={14} className="text-neutral-500" />}
          <span className="text-xs font-medium select-none">{displayLabel}</span>
        </div>
        <ChevronDown size={14} className={`text-neutral-500 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
      </div>

      {isOpen && (
        <div
          className={`absolute top-[calc(100%+4px)] ${
            align === "right" ? "right-0" : "left-0"
          } min-w-full w-max max-h-[60vh] overflow-y-auto bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-none shadow-md py-1 z-50`}
        >
          {options.map((opt) => (
            <div
              key={opt.value}
              aria-disabled={opt.disabled || undefined}
              className={`px-3.5 py-2 text-xs transition-colors ${
                opt.disabled
                  ? "flex items-center justify-between gap-4 cursor-not-allowed text-neutral-400 dark:text-neutral-600"
                  : value === opt.value
                    ? "cursor-pointer bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-semibold"
                    : "cursor-pointer text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              }`}
              onClick={() => {
                if (opt.disabled) return;
                onChange(opt.value);
                setIsOpen(false);
              }}
            >
              {opt.label}
              {opt.disabled && opt.hint && <span className="text-[11px] font-normal">{opt.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// [ESQUELETO ESTRUTURAL DA PRATELEIRA: NEUTRAL BYPASS]
// =========================================================================
function OfferSkeletonLoader() {
  // Usa o MESMO tema global do resto do app (useTheme/ThemeProvider) --
  // a offer não tem mais uma preferência própria, então nunca diverge da
  // produtos.index ou de qualquer outra rota.
  const { theme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  return (
    <div className="max-w-7xl mx-auto px-6 py-28 space-y-8 animate-pulse bg-white dark:bg-neutral-950 transition-colors">
      <div className="flex justify-between items-center">
        <div className="h-8 w-48 bg-neutral-200/80 dark:bg-neutral-700/80 rounded-none" />
        <div className="h-8 w-28 bg-neutral-100 dark:bg-neutral-800 rounded-none" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 pt-6">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <CardOfferVSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

// =========================================================================
// [COMPONENTE PRINCIPAL]: OfferDetailsProdutos
// =========================================================================
export function OfferDetailsProdutos({ flowKey }: { flowKey?: string }) {
  const { userId, sessionToken, userProfile, logout } = useFinancialAuth();
  const navigate = useNavigate();
  const searchParams = Route.useSearch() as { visit_id?: string; visit_update_id?: string; redirect_uri?: string; return_uri?: string };

  // Veículos: o produto da lista é o veículo escolhido (Carros ou Caminhões)
  const isVehicles = VEHICLE_FLOW_KEYS.includes(flowKey || "");
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleKey>("Carros");
  // Quantidade de lotes de cada veículo (null = ainda carregando)
  const [vehicleCounts, setVehicleCounts] = useState<Partial<Record<VehicleKey, number>> | null>(null);

  const currentFlow = isVehicles
    ? FLOW_MAP[selectedVehicle]
    : FLOW_MAP[flowKey || "Carros"] || FLOW_MAP["Carros"];
  const isCartao = currentFlow.product_id === 8;
  const isImoveis = currentFlow.product_id === 1;
  // Faixa de valor financiável do produto (rules.min_property_value / max_property_value da config):
  // fora dela, o card mostra "Fora da faixa" e não tem botão de simular.
  const [valueRange, setValueRange] = useState<{ min?: number; max?: number } | undefined>(undefined);
  useEffect(() => {
    // Sem sessão não há config do produto: os cards seguem sem a tag de faixa
    if (!isImoveis || !sessionToken) return;
    let cancelled = false;
    callOrchestratorConfigs({ product_id: currentFlow.product_id, category_id: currentFlow.category_id })
      .then((res) => {
        const rules = (res?.rules ?? {}) as { min_property_value?: number; max_property_value?: number };
        if (!cancelled && (rules.min_property_value || rules.max_property_value)) {
          setValueRange({ min: rules.min_property_value, max: rules.max_property_value });
        }
      })
      .catch(() => {
        // Sem a config, os cards seguem sem a tag (o servidor continua validando a faixa)
      });
    return () => {
      cancelled = true;
    };
  }, [isImoveis, sessionToken, currentFlow.product_id, currentFlow.category_id]);

  const isMobile = useIsMobile();
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;

  const [loading, setLoading] = useState(true);
  const [simulatingIndex, setSimulatingIndex] = useState<number | null>(null);
  // Índice do card com falha na última simulação -- CardOfferV mostra a barra
  // de preenchimento passivo (5s) nesse índice até o usuário tentar de novo
  // ou o tempo esgotar (onErrorTimeout limpa este estado).
  const [errorIndex, setErrorIndex] = useState<number | null>(null);
  const [offersList, setOffersList] = useState<CardOfferItem[]>([]);
  const [totalElements, setTotalElements] = useState<number>(0);
  const [fetchError, setFetchError] = useState<"TECHNICAL_INSTABILITY" | null>(null);
  const [countdown, setCountdown] = useState(5);

  const [pageNumber, setPageNumber] = useState<number>(1);
  const pageSize = 24;

  const [currentSort, setCurrentSort] = useState<string>("relevancia");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedPropertyCategory, setSelectedPropertyCategory] = useState<string>(""); // imóveis
  const [selectedState, setSelectedState] = useState<string>(""); // imóveis (UF)

  // Mobile Menu States
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [typeMenuOpen, setTypeMenuOpen] = useState(false); // imóveis
  const [stateMenuOpen, setStateMenuOpen] = useState(false); // imóveis
  const [vehicleMenuOpen, setVehicleMenuOpen] = useState(false); // veículos
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  // 🌙 Tema global compartilhado com o resto do app (useTheme/ThemeProvider) --
  // a offer segue exatamente o mesmo tema da produtos.index e de qualquer outra
  // rota; não existe mais uma preferência isolada que possa divergir.
  const { theme, setTheme, resolvedTheme } = useTheme();
  const nightMode = resolvedTheme === "dark";

  const totalPages = Math.max(Math.ceil(totalElements / pageSize), 1);

  // 🧭 [FIX: Cursor de Visita Resiliente]: guarda o último visit_id/visit_update_id
  // válido visto pelo componente (via searchParams do router). handleSimulacao lê
  // daqui em vez de reparsear window.location.search na hora do clique — evita que
  // uma URL momentaneamente sem esses params (ex: navegação intermediária, retry
  // após erro) derrube o payload do CONSULT e estoure PROFILE_UNAVAILABLE no Edge.
  const visitCursorRef = useRef<{ visitId: string | null; visitUpdateId: string | null }>({
    visitId: null,
    visitUpdateId: null,
  });

  useEffect(() => {
    if (searchParams?.visit_id) visitCursorRef.current.visitId = String(searchParams.visit_id);
    if (searchParams?.visit_update_id) visitCursorRef.current.visitUpdateId = String(searchParams.visit_update_id);
  }, [searchParams?.visit_id, searchParams?.visit_update_id]);

  // 🧭 [FIX: Retorno com Contexto Preservado]: dynamicReturnUri não pode mais
  // devolver o usuário pra uma origem "limpa" (sem visit_id/visit_update_id) só
  // porque redirect_uri/return_uri não vieram na URL. Sempre que o cursor de
  // visita tiver IDs válidos, eles são anexados ao destino — a visita continua
  // viva mesmo quando o retorno (auto ou manual) acontece.
  const dynamicReturnUri = (() => {
    const base = searchParams.redirect_uri || searchParams.return_uri || HOME_ROUTE;
    try {
      const url = new URL(base, window.location.origin);
      const { visitId, visitUpdateId } = visitCursorRef.current;
      if (visitId && !url.searchParams.has("visit_id")) url.searchParams.set("visit_id", visitId);
      if (visitUpdateId && !url.searchParams.has("visit_update_id")) url.searchParams.set("visit_update_id", visitUpdateId);
      return `${url.pathname}${url.search}`;
    } catch {
      return base;
    }
  })();

  const mainPaddingTop = isMobile && (isCartao || isImoveis || isVehicles) ? "pt-[136px]" : "pt-[80px]";

  const handleSortChange = (value: string) => {
    setCurrentSort(value);
    setOffersList([]);
    setPageNumber(1);
  };

  const handleCategoryChange = (value: string) => {
    setSelectedCategory(value);
    setOffersList([]);
    setPageNumber(1);
  };

  const handlePropertyCategoryChange = (value: string) => {
    setSelectedPropertyCategory(value);
    setOffersList([]);
    setPageNumber(1);
  };

  const handleStateChange = (value: string) => {
    setSelectedState(value);
    setOffersList([]);
    setPageNumber(1);
  };

  /** Troca o veículo da lista (Carros/Caminhões); a opção sem lotes não chega aqui. */
  const handleVehicleChange = (value: string) => {
    setSelectedVehicle(value as VehicleKey);
    setOffersList([]);
    setPageNumber(1);
  };

  // Opções do menu de veículos: a que não tem lotes fica desabilitada
  const vehicleOptions: FilterOption[] = VEHICLE_KEYS.map((key) => ({
    label: key,
    value: key,
    disabled: vehicleCounts?.[key] === 0,
    hint: NO_LOTS_HINT,
  }));

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(event.target as Node)) {
        setFilterMenuOpen(false);
        setSortMenuOpen(false);
        setTypeMenuOpen(false);
        setStateMenuOpen(false);
        setVehicleMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    setSimulatingIndex(null);

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setSimulatingIndex(null);
        setLoading(false);
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  // Veículos: lê a quantidade de lotes de Carros e Caminhões (1 lote por consulta) e escolhe
  // a lista inicial: Carros; se Carros não tiver lotes, Caminhões.
  useEffect(() => {
    if (!isVehicles) return;
    const controller = new AbortController();

    /** Quantidade de lotes do veículo; sem resposta, fica indefinida (opção habilitada). */
    const countLots = (key: VehicleKey) =>
      fetchOffersQuery(
        { productId: FLOW_MAP[key].product_id, pageNumber: 1, pageSize: 1 },
        { signal: controller.signal, isPublic: !sessionToken },
      )
        .then((data) => data?.total ?? 0)
        .catch(() => undefined);

    Promise.all(VEHICLE_KEYS.map(countLots)).then(([carsTotal, trucksTotal]) => {
      if (controller.signal.aborted) return;
      setVehicleCounts({ Carros: carsTotal, Caminhões: trucksTotal });
      setSelectedVehicle(carsTotal === 0 && (trucksTotal ?? 0) > 0 ? "Caminhões" : "Carros");
    });

    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- conta só ao abrir a lista de veículos
  }, [isVehicles]);

  useEffect(() => {
    // Veículos: espera as quantidades para saber qual lista abrir
    if (isVehicles && vehicleCounts === null) return;
    const controller = new AbortController();

    const loadOffers = async () => {
      setLoading(true);
      setFetchError(null);

      try {
        const data = await fetchOffersQuery(
          {
            productId: currentFlow.product_id,
            sort: currentSort,
            pageNumber,
            pageSize,
            categoryFilter: selectedCategory || null,
            propertyCategory: isImoveis ? selectedPropertyCategory || null : null,
            state: isImoveis ? selectedState || null : null,
          },
          // Sem login: lista pela public-gateway
          { signal: controller.signal, isPublic: !sessionToken },
        );

        if (!controller.signal.aborted) {
          const newOffers = data?.offers || [];
          setOffersList((prev) => (pageNumber === 1 || !isMobileRef.current ? newOffers : [...prev, ...newOffers]));
          setTotalElements(data?.total || 0);
          if (pageNumber === 1 || !isMobileRef.current) window.scrollTo({ top: 0, behavior: "smooth" });
        }
      } catch (caught: unknown) {
        const error = caught as CaughtError;
        if (error.name === "AbortError" || controller.signal.aborted) return;
        logSystemError({
          context: "produtos/ofertas",
          subject: `Erro na Busca de Ofertas (${flowKey})`,
          message: error?.message || "Erro desconhecido",
          raw_payload: { user_id: userId || "UNAUTHENTICATED", flow_key: flowKey },
        });
        setFetchError("TECHNICAL_INSTABILITY");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    loadOffers();
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando os filtros/página mudam
  }, [currentFlow.product_id, currentSort, pageNumber, sessionToken, flowKey, selectedCategory, selectedPropertyCategory, selectedState, vehicleCounts]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (fetchError) {
      if (countdown > 0) {
        timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
      } else {
        navigate({ to: dynamicReturnUri as any });
      }
    }
    return () => clearTimeout(timer);
  }, [fetchError, countdown, dynamicReturnUri, navigate]);

  useEffect(() => {
    if (!isMobile) return;
    const handleScroll = () => {
      if (loading || pageNumber >= totalPages) return;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 400) {
        setPageNumber((prev) => prev + 1);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [isMobile, loading, pageNumber, totalPages]);

  // 🚀 [PERFORMANCE]: useCallback — precisa chegar estável em CardOfferV pra
  // que o React.memo do card funcione (ver CardOfferV.tsx). Sem isso, cada
  // render do pai criava uma função nova e o memo nunca "pegava".
  const handleSimulacao = useCallback(async (offerItem: CardOfferItem, idx: number, productIdOverride?: number) => {
    setSimulatingIndex(idx);
    setErrorIndex(null);

    try {
      const currentHref = window.location.href;
      const productId = productIdOverride || currentFlow.product_id;

      const cartVisitId = visitCursorRef.current.visitId;
      const cartVisitUpdateId = visitCursorRef.current.visitUpdateId;

      const rawOffer = offerItem?.offer || offerItem;
      const targetOfferId = rawOffer?.offer_id || rawOffer?.id;

      // URL de volta com o lote e o produto: se o login for pedido, a simulação continua depois dele
      const resumeUrl = new URL(currentHref);
      resumeUrl.searchParams.delete(RESUME_OFFER_PARAM);
      resumeUrl.searchParams.delete(RESUME_PRODUCT_PARAM);
      resumeUrl.searchParams.delete("visit_sig");
      // Sem login: a assinatura da visita (guardada nesta aba) vai só no destino do login, que o
      // servidor assina; o login confere e só então grava o cliente como dono da visita
      const visitSignature = sessionToken ? null : visitSignatureFor(cartVisitId);
      if (visitSignature) resumeUrl.searchParams.set("visit_sig", visitSignature);
      if (targetOfferId) {
        resumeUrl.searchParams.set(RESUME_OFFER_PARAM, String(targetOfferId));
        resumeUrl.searchParams.set(RESUME_PRODUCT_PARAM, String(productId));
      }

      const payload = {
        action: "CONSULT",
        ...(productId && { product_id: String(productId) }),
        ...(cartVisitId ? { visit_id: cartVisitId } : {}),
        ...(cartVisitUpdateId ? { visit_update_id: cartVisitUpdateId } : {}),
        ...(targetOfferId ? { offer_id: String(targetOfferId) } : {}),
        // Página de volta com o lote: é dela que o servidor monta o destino assinado do login
        origin_url: resumeUrl.toString(),
        interaction_context: {
          origin_url: currentHref,
          utm_source: "offer_list",
          utm_medium: "referral",
          utm_campaign: `flow_${flowKey?.toLowerCase()}`,
        },
      };

      const response = await callOrchestrator(payload, "POST", {
        originPath: resumeUrl.pathname + resumeUrl.search,
      });

      if (response?.url) {
        if (response.state) {
          setFastPathState(response.state);
        }

        const urlObj = new URL(response.url, window.location.origin);

        if (urlObj.origin === window.location.origin) {
          navigate({ 
            to: urlObj.pathname as any,
            search: Object.fromEntries(urlObj.searchParams.entries()) as any,
          });
        } else {
          window.location.href = response.url;
        }
      } else {
        throw new Error("URL de redirecionamento ausente.");
      }
    } catch (caught: unknown) {
      const error = caught as CaughtError;
      // Sem sessão (ou sessão expirada): o servidor devolve o login com o destino assinado
      if (error?.code === "SESSION_EXPIRED" || error?.code === "UNAUTHORIZED" || error?.status === 401 || error?.code === 401) {
        clearSession();
        const currentPath = typeof window !== "undefined" ? window.location.pathname + window.location.search : HOME_ROUTE;
        const rawFallback = error?.fallback_url || buildSigninRedirect(currentPath);
        const safeUrl = new URL(rawFallback, window.location.origin);
        // Sem sessão não há sessão expirada: o login abre sem esse aviso
        window.location.href = sessionToken
          ? safeUrl.pathname + safeUrl.search
          : signinUrlWithoutExpiredNotice(safeUrl.pathname + safeUrl.search);
        return;
      }
      setSimulatingIndex(null);
      setErrorIndex(idx);
    }
  }, [currentFlow.product_id, flowKey, navigate, sessionToken]);

  // Volta do login com uma simulação pedida antes dele: tira lote e produto da URL e simula
  const hasResumedSimulation = useRef(false);
  useEffect(() => {
    if (!sessionToken || hasResumedSimulation.current) return;
    const params = new URLSearchParams(window.location.search);
    const offerId = params.get(RESUME_OFFER_PARAM);
    if (!offerId) return;
    hasResumedSimulation.current = true;

    const productId = Number(params.get(RESUME_PRODUCT_PARAM)) || undefined;
    params.delete(RESUME_OFFER_PARAM);
    params.delete(RESUME_PRODUCT_PARAM);
    navigate({ to: window.location.pathname as any, search: Object.fromEntries(params.entries()) as any, replace: true });

    // Sem card na tela para esse lote: índice -1 (os cards ficam bloqueados enquanto simula)
    handleSimulacao({ offer: { offer_id: offerId } } as CardOfferItem, -1, productId);
  }, [sessionToken, handleSimulacao, navigate]);

  // =========================================================================
  // RENDERIZAÇÃO: Estado Crítico (Catastrófico)
  // =========================================================================
  if (fetchError) {
    // 🌙 [DARK MODE FIX]: antes essa tela era sempre bg-white/text-neutral-900
    // fixos, mesmo com `nightMode` já disponível no componente (usado no toggle
    // do header). Segue o mesmo padrão do resto do app: fundo casando com a
    // imagem (branco/error.webp vs preto/error-dark.webp).
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-white dark:bg-black p-6 text-center text-neutral-900 dark:text-neutral-100 rounded-none">
        <img
          src={nightMode ? "/assets/error/error-dark-320.webp" : "/assets/error/error-320.webp"}
          alt="Erro"
          className="w-34 h-34 object-contain mb-6 saturate-[10%]"
        />
        <p className="text-neutral-900 dark:text-neutral-100 font-semibold text-lg mb-2">Ops! Falha ao carregar ofertas.</p>
        <p className="text-neutral-500 dark:text-neutral-400 font-normal text-sm mb-4">Redirecionando em {countdown}s...</p>
        <Button
          variant="outline"
          onClick={() => navigate({ to: dynamicReturnUri as any })}
          className="border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-none"
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Retornar agora
        </Button>
      </div>
    );
  }

  const formattedTotal = totalElements.toLocaleString("pt-BR");

  return (
    <div className="min-h-screen bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100 pb-20 relative rounded-none transition-colors">

      {/* 1. HEADER */}
      <PanelHeader 
        showNav={false} 
        showAuth={true} 
        sessionToken={sessionToken}
        userData={userProfile}
        onLogout={() => logout({ purgeEnv: true })}
        onNavigate={(path) => navigate({ to: path as any })}
        nightMode={nightMode}
        onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")}
      />

      {/* 2. BARRA FLUTUANTE MOBILE FIXA */}
      <div
        className="md:hidden fixed top-[60px] left-0 w-full h-[48px] bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-700 shadow-xs z-40 rounded-none transition-colors"
        ref={mobileMenuRef}
      >
        <div className="flex items-center w-full h-full divide-x divide-neutral-200 dark:divide-neutral-700">
          {/* 2A. Filtrar (Mobile) */}
          {isCartao && (
            <div
              className="flex-1 h-full flex items-center justify-center gap-2 cursor-pointer text-neutral-900 dark:text-neutral-100 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
              onClick={() => {
                setFilterMenuOpen(!filterMenuOpen);
                setSortMenuOpen(false);
              }}
            >
              <SlidersHorizontal size={15} className="text-neutral-500" />
              <span className="text-xs font-medium select-none">Filtrar</span>
            </div>
          )}

          {/* 2A''. Veículo (Mobile · veículos) */}
          {isVehicles && (
            <div
              className="flex-1 h-full flex items-center justify-center gap-2 cursor-pointer text-neutral-900 dark:text-neutral-100 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
              onClick={() => {
                setVehicleMenuOpen(!vehicleMenuOpen);
                setSortMenuOpen(false);
              }}
            >
              <Car size={15} className="text-neutral-500" />
              <span className="text-xs font-medium select-none">{selectedVehicle}</span>
            </div>
          )}

          {/* 2A'. Tipo e Estado (Mobile · imóveis) */}
          {isImoveis && (
            <>
              <div
                className="flex-1 h-full flex items-center justify-center gap-2 cursor-pointer text-neutral-900 dark:text-neutral-100 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
                onClick={() => {
                  setTypeMenuOpen(!typeMenuOpen);
                  setStateMenuOpen(false);
                  setSortMenuOpen(false);
                }}
              >
                <Building2 size={15} className="text-neutral-500" />
                <span className="text-xs font-medium select-none">
                  {PROPERTY_CATEGORY_OPTIONS.find((o) => o.value === selectedPropertyCategory && o.value)?.label || "Tipo"}
                </span>
              </div>
              <div
                className="flex-1 h-full flex items-center justify-center gap-2 cursor-pointer text-neutral-900 dark:text-neutral-100 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
                onClick={() => {
                  setStateMenuOpen(!stateMenuOpen);
                  setTypeMenuOpen(false);
                  setSortMenuOpen(false);
                }}
              >
                <MapPin size={15} className="text-neutral-500" />
                <span className="text-xs font-medium select-none">{selectedState || "Estado"}</span>
              </div>
            </>
          )}

          {/* 2B. Ordenar (Mobile) */}
          <div
            className="flex-1 h-full flex items-center justify-center gap-2 cursor-pointer text-neutral-900 dark:text-neutral-100 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
            onClick={() => {
              setSortMenuOpen(!sortMenuOpen);
              setFilterMenuOpen(false);
              setTypeMenuOpen(false);
              setStateMenuOpen(false);
              setVehicleMenuOpen(false);
            }}
          >
            <ArrowUpDown size={15} className="text-neutral-500 dark:text-neutral-400" />
            <span className="text-xs font-medium select-none">Ordenar</span>
          </div>
        </div>

        {/* Menus Dropdown (Mobile) */}
        {isCartao && filterMenuOpen && (
          <div className="absolute top-[48px] left-0 w-full bg-white dark:bg-neutral-900 shadow-lg border-b border-neutral-200 dark:border-neutral-700 max-h-[75vh] overflow-y-auto z-40 rounded-none">
            {FILTER_OPTIONS.map((opt, idx) => (
              <div
                key={idx}
                className={`px-5 py-3 text-xs border-b border-neutral-100 dark:border-neutral-800 last:border-0 cursor-pointer ${
                  selectedCategory === opt.value
                    ? "text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 font-semibold"
                    : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
                onClick={() => {
                  handleCategoryChange(opt.value);
                  setFilterMenuOpen(false);
                }}
              >
                {opt.label}
              </div>
            ))}
          </div>
        )}

        {isVehicles && vehicleMenuOpen && (
          <div className="absolute top-[48px] left-0 w-full bg-white dark:bg-neutral-900 shadow-lg border-b border-neutral-200 dark:border-neutral-700 max-h-[75vh] overflow-y-auto z-40 rounded-none">
            {vehicleOptions.map((opt) => (
              <div
                key={opt.value}
                aria-disabled={opt.disabled || undefined}
                className={`px-5 py-3 text-xs border-b border-neutral-100 dark:border-neutral-800 last:border-0 ${
                  opt.disabled
                    ? "flex items-center justify-between gap-4 cursor-not-allowed text-neutral-400 dark:text-neutral-600"
                    : selectedVehicle === opt.value
                      ? "cursor-pointer text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 font-semibold"
                      : "cursor-pointer text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
                onClick={() => {
                  if (opt.disabled) return;
                  handleVehicleChange(opt.value);
                  setVehicleMenuOpen(false);
                }}
              >
                {opt.label}
                {opt.disabled && opt.hint && <span className="text-[11px] font-normal">{opt.hint}</span>}
              </div>
            ))}
          </div>
        )}

        {isImoveis && typeMenuOpen && (
          <div className="absolute top-[48px] left-0 w-full bg-white dark:bg-neutral-900 shadow-lg border-b border-neutral-200 dark:border-neutral-700 max-h-[75vh] overflow-y-auto z-40 rounded-none">
            {PROPERTY_CATEGORY_OPTIONS.map((opt) => (
              <div
                key={opt.value || "todos"}
                className={`px-5 py-3 text-xs border-b border-neutral-100 dark:border-neutral-800 last:border-0 cursor-pointer ${
                  selectedPropertyCategory === opt.value
                    ? "text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 font-semibold"
                    : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
                onClick={() => {
                  handlePropertyCategoryChange(opt.value);
                  setTypeMenuOpen(false);
                }}
              >
                {opt.label}
              </div>
            ))}
          </div>
        )}

        {isImoveis && stateMenuOpen && (
          <div className="absolute top-[48px] left-0 w-full bg-white dark:bg-neutral-900 shadow-lg border-b border-neutral-200 dark:border-neutral-700 max-h-[75vh] overflow-y-auto z-40 rounded-none">
            {UF_OPTIONS.map((opt) => (
              <div
                key={opt.value || "todos"}
                className={`px-5 py-3 text-xs border-b border-neutral-100 dark:border-neutral-800 last:border-0 cursor-pointer ${
                  selectedState === opt.value
                    ? "text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 font-semibold"
                    : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
                onClick={() => {
                  handleStateChange(opt.value);
                  setStateMenuOpen(false);
                }}
              >
                {opt.label}
              </div>
            ))}
          </div>
        )}

        {sortMenuOpen && (
          <div className="absolute top-[48px] left-0 w-full bg-white dark:bg-neutral-900 shadow-lg border-b border-neutral-200 dark:border-neutral-700 max-h-[60vh] overflow-y-auto z-40 rounded-none">
            {SORT_OPTIONS.map((opt, idx) => (
              <div
                key={idx}
                className={`px-5 py-3.5 text-xs border-b border-neutral-100 dark:border-neutral-800 last:border-0 cursor-pointer ${
                  currentSort === opt.value
                    ? "text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 font-semibold"
                    : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }`}
                onClick={() => {
                  handleSortChange(opt.value);
                  setSortMenuOpen(false);
                }}
              >
                {opt.label}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ÁREA ÚTIL DE CONTEÚDO */}
      <main className={`max-w-7xl mx-auto px-4 ${mainPaddingTop} pb-8`}>
        {/* DESKTOP BARRA DE FILTRO E ORDENAÇÃO */}
        <div className="hidden md:flex w-full items-center justify-between gap-4 pt-2 pb-6">
          <div className="flex items-center">
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 m-0 tabular-nums">{formattedTotal} anúncios</p>
          </div>

          <div className="flex items-center gap-3">
            {isCartao && (
              <DesktopDropdown
                icon={SlidersHorizontal}
                label="Filtrar"
                value={selectedCategory}
                options={FILTER_OPTIONS}
                onChange={handleCategoryChange}
                align="left"
              />
            )}

            {isVehicles && (
              <DesktopDropdown
                icon={Car}
                label="Veículo"
                value={selectedVehicle}
                options={vehicleOptions}
                onChange={handleVehicleChange}
                align="left"
              />
            )}

            {isImoveis && (
              <>
                <DesktopDropdown
                  icon={Building2}
                  label="Tipo de imóvel"
                  value={selectedPropertyCategory}
                  options={PROPERTY_CATEGORY_OPTIONS}
                  onChange={handlePropertyCategoryChange}
                  align="left"
                />
                <DesktopDropdown
                  icon={MapPin}
                  label="Estado"
                  value={selectedState}
                  options={UF_OPTIONS}
                  onChange={handleStateChange}
                  align="left"
                />
              </>
            )}

            <DesktopDropdown
              icon={ArrowUpDown}
              label="Ordenar"
              value={currentSort}
              options={SORT_OPTIONS}
              onChange={handleSortChange}
              align="right"
            />
          </div>
        </div>

        {/* MOBILE: QUANTIDADE DE ANÚNCIOS */}
        <div className="md:hidden mb-4">
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 m-0 tabular-nums">{formattedTotal} anúncios</p>
        </div>

        {/* ENGINE DE CARDS */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
              <CardOfferVSkeleton key={i} />
            ))}
          </div>
        ) : offersList.length === 0 ? (
          <div className="bg-neutral-50 dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 p-12 text-center border border-neutral-200 dark:border-neutral-700 rounded-none shadow-xs my-12">
            <p className="text-neutral-500 dark:text-neutral-400 font-normal text-sm">
              Nenhuma oferta encontrada para esta categoria no momento.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 animate-in fade-in duration-300">
            {offersList.map((item, idx) => (
              <CardOfferV
                key={item?.offer?.offer_id || idx}
                item={item}
                idx={idx}
                isCartao={isCartao}
                loading={simulatingIndex === idx}
                disabled={simulatingIndex !== null}
                hasError={errorIndex === idx}
                onErrorTimeout={() => setErrorIndex(null)}
                onSimulate={handleSimulacao}
                valueRange={valueRange}
                requiresLogin={!sessionToken}
              />
            ))}
          </div>
        )}

        {/* PAGINAÇÃO DESKTOP / SCROLL MOBILE */}
        {totalElements > 0 && (
          <>
            {totalPages > 1 && (
              <div className="hidden md:flex items-center justify-center gap-3 py-8 mt-6">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pageNumber === 1 || loading}
                  onClick={() => setPageNumber((p) => Math.max(p - 1, 1))}
                  className="group bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-[#2246A7] hover:text-white hover:border-[#2246A7] disabled:opacity-100 disabled:bg-white dark:disabled:bg-neutral-900 disabled:text-neutral-300 dark:disabled:text-neutral-700 disabled:border-neutral-100 dark:disabled:border-neutral-800 text-xs rounded-none"
                >
                  <span className="inline-block transition-transform duration-300 group-hover:-translate-x-1">←</span> Anterior
                </Button>
                <span className="text-xs text-neutral-500 dark:text-neutral-400 px-2 font-normal tabular-nums">
                  Página {pageNumber} de {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pageNumber >= totalPages || loading}
                  onClick={() => setPageNumber((p) => Math.min(p + 1, totalPages))}
                  className="group bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-[#2246A7] hover:text-white hover:border-[#2246A7] disabled:opacity-100 disabled:bg-white dark:disabled:bg-neutral-900 disabled:text-neutral-300 dark:disabled:text-neutral-700 disabled:border-neutral-100 dark:disabled:border-neutral-800 text-xs rounded-none"
                >
                  Próxima <span className="inline-block transition-transform duration-300 group-hover:translate-x-1">→</span>
                </Button>
              </div>
            )}

            <div className="md:hidden py-8 text-center">
              {loading && pageNumber > 1 && (
                <span className="text-xs text-neutral-500 dark:text-neutral-400">Carregando mais ofertas...</span>
              )}
              {!loading && pageNumber >= totalPages && (
                <span className="text-xs text-neutral-400 dark:text-neutral-500">Você viu todas as ofertas.</span>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}