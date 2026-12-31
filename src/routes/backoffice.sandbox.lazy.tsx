/**
 * @fileoverview Sandbox de Simulação de Jornadas (Topo de Funil / sbX - Stateless)
 * @path src/routes/backoffice.sandbox.lazy.tsx
 * @route /backoffice/sandbox
 * @description Painel de controle, debug e testes integrado com a API de Ofertas, Sessão
 * corporativa e Gateways de Borda.
 *
 * [ACESSO]: dentro do backoffice, só admin (checagens em `backoffice.lazy.tsx`: login do
 * backoffice + perfil admin; senão vai para /backoffice/login ou /backoffice). Aberto em
 * nova aba pelo menu lateral (Configuração), exibido sem o menu lateral. Como a raiz não
 * injeta a sessão do cliente nas rotas /backoffice, a tela é envolvida aqui pelo
 * `FinancialAuthProvider`. A sessão da Superbid de teste fica só nesta aba
 * (sessionStorage); expirada, limpa o Sandbox e mostra o formulário de login dele.
 *
 * [MUDANÇAS CRÍTICAS DA ARQUITETURA STATELESS]:
 * 1. Fim da rota `sbx-user`: O perfil cadastral completo do usuário é obtido
 *    e hidratado em uma única passada durante o OAuth Exchange (`sbx-auth-exchange`),
 *    sendo entregue de bandeja no payload de login.
 * 2. Hidratação Local Segura: O perfil é armazenado em `sessionStorage` e
 *    recuperado instantaneamente na montagem, eliminando roundtrips desnecessários.
 * 3. Zero Banco de Dados: Toda a validação de acesso depende exclusivamente do
 *    JWT assinado criptografamente em memória.
 * 4. Idle & Session Integrity Guard: Monitoramento de foco/visibilidade da aba para
 *    expurgar tokens expirados após longos períodos de inatividade.
 * 
 * [ATUALIZAÇÃO DE CONFORMIDADE VISUAL]:
 * - Aplicação estrita da governança Zero-Radius (`rounded-none`) em inputs,
 *   botões, cards e drawers.
 * - Neutral Purity: Remoção completa do `brandColor` (#B300FF/purple) em 
 *   favor da escala corporativa (neutral-900).
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 *
 * [PONTE /gate SEM TOKEN]: "Ir para produtos (ponte /gate sem token)" no card "Serviços Financeiros
 * SBX", "Ponte /gate sem token" em cada banner e no "simular erro" (token) das ofertas e dos produtos
 * diretos: a mesma chamada da Superbid com a pessoa sem login lá (`postToGateWithoutToken`,
 * `executeErrorSimulation(..., "notoken")`). Os botões de "simular erro" ficam 2 por linha.
 *
 * [HOME SEM LOGIN]: no card "Serviços Financeiros SBX", "Ir para produtos (sem login)" abre /produtos
 * numa aba nova, sem sessão e com UTMs do Sandbox (`handleOpenPublicHome`), para testar a home
 * pública, a visita anônima e o login a partir dela. Os dois botões com login continuam.
 *
 * [BANNERS DOS SITES DA SBX]: no fim da tela, depois das ofertas, a prateleira "Banners da Wallet SBX"
 * (`SBX_BANNERS`) mostra os banners da Wallet SBX e a chamada certa de cada um: página do produto
 * com as UTMs do banner (`buildBannerPath`). Clicar na imagem ou em "Abrir sem login" abre como um
 * visitante vindo do banner; "Abrir logado" passa pela ponte do app (`/gate`) com o mesmo
 * destino e UTMs; "Copiar link" copia a URL de produção do link; "Ver código" abre o painel "Código
 * da chamada". A chamada recomendada é o POST na ponte /gate (com o token da Superbid ou sem token,
 * sem login lá); o link abre sempre sem login. Os banners lado a lado têm a mesma altura (largura
 * proporcional à imagem, colunas em `fr` = largura / altura) e as linhas de cada banner são
 * compartilhadas entre as colunas (subgrid): os boxes ficam sempre na mesma altura. Veículos e Cartão têm o seletor "Destino":
 * lista de ofertas (padrão) ou home na seção do produto (`?secao=`, `bannerWithTarget`); a chamada e
 * as ações seguem o destino escolhido, e o "Ver código" mostra as duas opções.
 *
 * [MINHAS SIMULAÇÕES]: depois dos banners, o seletor "Destino" troca o exemplo entre a chamada sem parâmetro e a de cada
 * produto (`SIMULATION_CALLS`, `?flow=`). Mesma chamada e mesmas ações dos banners; a página exige login, então a ponte sem
 * token e o link passam pelo login da Wallet antes de abrir. "Ver código" usa `buildSimulationsGuide`.
 *
 * [CÓDIGO DA CHAMADA, v2]: o painel tem 4 abas (Como funciona, Como o Sandbox chama, Como a
 * Superbid deve chamar, Como testar), montadas em `src/lib/sandbox-call-guides.ts`. "Como testar"
 * segue o manual de homologação: cenários felizes e de erro, com código de Console pronto.
 *
 * [CÓDIGO DA CHAMADA]: nas ofertas, "ver código" embaixo de cada botão (Form, Nova Aba, Ponte /gate,
 * Debug) abre o mesmo painel lateral com o que o botão faz, para onde vai e o código com os valores
 * reais da oferta (`formCallCode`/`fetchCallCode`). Os botões dos cards de jornada (home, Seguros,
 * Car Equity) têm o mesmo "ver código" (`handleOpenJourneyCode`). Abaixo do código, uma tabela
 * explica cada campo enviado, inclusive as UTMs (`CALL_FIELD_HELP`). O token aparece sempre como
 * texto de exemplo. A consulta de oferta (/offer) e o card do perfil (login na Superbid e troca pela
 * sessão da Wallet) também têm "ver código" (`handleOpenOfferLookupCode`, `handleOpenLoginCode`).
 *
 * [CONSULTAR ROTA]: a gaveta mostra a linha inteira de `orchestrator_configs` pela RPC
 * `get_backoffice_route_config` (só backoffice; 2026-12-05). A Edge Function orchestrator-configs
 * (sessão do cliente) devolve só `rules` e não serve mais para esta gaveta.
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_backoffice_route_config — migração 20261205380000
 * -------------------------------------------------------------------------
 * create or replace function public.get_backoffice_route_config(
 *   p_event_id text default null,
 *   p_seller_id text default null,
 *   p_product_id text default null,
 *   p_category_id text default null,
 *   p_entity_type text default null
 * )
 * returns jsonb
 * language plpgsql
 * stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_profile text := case when upper(coalesce(p_entity_type, '')) in ('J', 'PJ') then 'PJ' else 'PF' end;
 *   v_step record;
 *   v_row public.orchestrator_configs%rowtype;
 * begin
 *   if not public.is_current_user_backoffice() then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   if coalesce(p_event_id, p_seller_id, p_product_id, p_category_id) is null then
 *     return jsonb_build_object('ok', false, 'error', 'missing_parameter');
 *   end if;
 *
 *   -- Cascata: a primeira que achar vale; perfil exato antes de PF+PJ
 *   for v_step in
 *     select * from (values (1, 'EVENT', p_event_id), (2, 'SELLER', p_seller_id),
 *                           (3, 'PRODUCT', p_product_id), (4, 'CATEGORY', p_category_id)) s(ord, kind, id)
 *     where nullif(btrim(s.id), '') is not null and s.id <> 'undefined' and btrim(s.id) ~ '^\d{1,18}$'
 *     order by s.ord
 *   loop
 *     select * into v_row
 *       from public.orchestrator_configs c
 *      where c.lookup_id = btrim(v_step.id)::bigint
 *        and c.config_type = v_step.kind
 *        and c.is_active
 *        and c.entity_type in (v_profile, 'PF+PJ')
 *      order by (c.entity_type = v_profile) desc
 *      limit 1;
 *     if found then
 *       return jsonb_build_object('ok', true, 'matched_by', v_step.kind, 'config', to_jsonb(v_row));
 *     end if;
 *   end loop;
 *
 *   return jsonb_build_object('ok', false, 'error', 'not_found');
 * end;
 * $$;
 *
 * revoke execute on function public.get_backoffice_route_config(text, text, text, text, text) from public, anon, service_role;
 * grant execute on function public.get_backoffice_route_config(text, text, text, text, text) to authenticated;
 *
 * [PROTEÇÃO DAS PÁGINAS]: no fim da tela, com ou sem o login da Superbid, o bloco `PageProtectionTest` testa no navegador a
 * CSP e o iframe do ambiente aberto (o que tem de passar e o que tem de falhar). Fica em `src/features/sandbox/`.
 *
 * Histórico:
 * - 30/12/2026: com `VITE_SBX_ENVIRONMENT` preenchida (homologação e produção), o login não mostra a escolha do ambiente (v212).
 * - 30/12/2026: bloco "Proteção das páginas" no fim da tela (v208).
 * - 28/12/2026: bloco "Minhas simulações" depois dos banners, com a chamada sem parâmetro e uma por produto.
 * - 28/12/2026: login sem a etiqueta STAGE, que repetia o ambiente já marcado no seletor, e sem o espaço extra acima do box.
 * - 25/12/2026: a RPC get_backoffice_route_config deixa de aceitar service_role (v100).
 */

import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useMemo, useRef, ReactNode } from "react";
import {
  Play,
  ShieldCheck,
  ExternalLink,
  Key,
  UserCheck,
  Search,
  RefreshCw,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  LogIn,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Home,
  AppWindow,
  X,
  FileText,
  HelpCircle,
  Layers,
  Info,
  Copy,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FinancialAuthProvider, useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { fetchEventDetails } from "@/services/event";
import { fetchOfferDetails, fetchOffersQuery } from "@/services/offer";
import { getDefaultSbxEnvironment, isEnvironmentLocked } from "@/services/session";
import { HOME_ROUTE } from "@/config/routes";
import {
  BANNER_UTM_MEDIUM,
  BANNER_UTM_SOURCE,
  COMMON_PROBLEMS,
  CALL_FIELD_HELP,
  PRODUCTION_ORIGIN,
  SBX_BANNERS,
  SIMULATION_CALLS,
  HOME_SECTION_PARAM,
  buildBannerGuide,
  buildBannerPath,
  buildJourneyGuide,
  buildLoginGuide,
  buildOfferGuide,
  buildOfferLookupGuide,
  buildSimulationsGuide,
  type CallGuide,
  type GuideContext,
  type PageCall,
  type SbxBanner,
} from "@/lib/sandbox-call-guides";
import { WalletLogo } from "@/components/brand/WalletLogo";
import { ThemeToggle } from "@/design-system/sbx-design-system-9f1c03/components/ThemeToggle";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { supabase } from "@/integrations/supabase/client";
import { ICON_MAP } from "@/features/financial-hub/components/shared/icons-map";

// Novos Componentes Compartilhados (Fábrica de Painéis)
import { PanelProduct } from "@/features/financial-hub/components/shared/renderes/PanelProduct";
import { PanelConsents } from "@/features/financial-hub/components/shared/renderes/PanelConsents";
import { PanelFAQ } from "@/features/financial-hub/components/shared/renderes/PanelFAQ";
import { PanelFooter } from "@/features/financial-hub/components/shared/renderes/PanelFooter";
import type { CaughtError } from "@/features/financial-hub/components/shared/types";
import type { BFFOfferDetails, ConsentConfig, FaqItem, IntegrationDetails, PageConfigs, ProductRules } from "@/features/financial-hub/components/shared/types";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import { PageProtectionTest } from "@/features/sandbox/PageProtectionTest";
import { publicKeyHeaders } from "@/lib/supabase-public-key";

/** Cards de fluxo: sem foto ou foto com erro. */
const SANDBOX_NOPHOTO = (
  <div className="absolute inset-0 bg-neutral-900 flex items-center justify-center">
    <div className="w-20 h-20 border border-neutral-700 bg-neutral-800 flex items-center justify-center relative shadow-inner">
      <svg
        className="w-9 h-9 text-neutral-500 dark:text-neutral-400"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center rotate-45 pointer-events-none">
        <div className="w-full h-0.5 bg-neutral-500" />
      </div>
    </div>
  </div>
);

/**
 * [CONTRATO DE PERFIL DO BFF]
 */
export interface BFFUserProfile {
  entity_id: string;
  entity_type: string;
  name: string;
  document: string;
  document_rg: string;
  email: string;
  phone: string;
  birth_date: string;
  gender: string;
  login: string;
  mothers_name: string;
  address: {
    street: string;
    number: string;
    complement: string;
    neighborhood: string;
    city: string;
    state: string;
    zip_code: string;
    country: string;
  } | null;
  metadata?: Record<string, unknown>;
}

/**
 * =========================================================================
 * [HELPERS]: Validação e Formatação de Documentos (CPF / CNPJ)
 * =========================================================================
 */
const isCPF = (str: string) => /^\d{11}$/.test(str.replace(/\D/g, ""));
const isCNPJ = (str: string) => /^\d{14}$/.test(str.replace(/\D/g, ""));
const formatCPF = (val: string) =>
  val
    .replace(/\D/g, "")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})/, "$1-$2")
    .slice(0, 14);
const formatCNPJ = (val: string) =>
  val
    .replace(/\D/g, "")
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})/, "$1-$2")
    .slice(0, 18);

const ENV_URLS = {
  production: "https://api.s4bdigital.net",
  staging: "https://stgapi.s4bdigital.net",
};

/**
 * =========================================================================
 * STEP 1 & 2: OAUTH2 & EXCHANGE (Motor de Autenticação Sandbox)
 * =========================================================================
 */
const autenticarAccountsSBX = async (username: string, password: string, environment: "staging" | "production") => {
  const sbxBaseUrl = ENV_URLS[environment];
  const details = new URLSearchParams();
  details.append("username", username.trim());
  details.append("password", password.trim());
  details.append("grant_type", "password");
  details.append("client_id", "dzqC3VodSoXukD45BQKg3NQU6-faststore");
  details.append("portalid", "2");

  const sbxLoginResponse = await fetch(`${sbxBaseUrl}/account/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: details.toString(),
  });

  const rawResponse = await sbxLoginResponse.text();
  if (!sbxLoginResponse.ok) {
    throw new Error(`Credenciais inválidas ou erro na API: ${sbxLoginResponse.status}`);
  }
  const sbxData = JSON.parse(rawResponse);

  return {
    success: true,
    access_token: sbxData.access_token,
    userId: sbxData.userId,
    raw_oauth: sbxData,
  };
};

/** Item da vitrine do sandbox (produto/oferta de teste). */
type SandboxFlowItem = {
  key?: string;
  label?: string;
  title?: string;
  product_id?: number | string;
  flowKey?: string;
  offerId?: string;
  disabled?: boolean;
  variant?: string;
};

/** Configuração de rota devolvida pela RPC get_backoffice_route_config (linha de orchestrator_configs). */
type SandboxRouteConfig = {
  id?: string | number;
  config_type?: string;
  entity_type?: string;
  lookup_id?: string | number;
  page_url?: string;
  integration_method?: string;
  integration_details?: IntegrationDetails | null;
  rules?: ProductRules | null;
  page_configs?: PageConfigs | null;
  consent_configs?: ConsentConfig[] | null;
  page_faqs?: FaqItem[] | null;
};

/**
 * [PERFIL APÓS F5]: o FinancialAuthContext apaga o `user_profile` do storage a cada
 * carga (zero PII no storage). Aqui o Sandbox busca o perfil de novo só com o salto
 * "issue" do sbx-auth-exchange (mesma chamada do login), sem gravar no storage. Uma chamada por
 * token (`profileRequestedForRef`); se falhar (ex.: token da Superbid vencido), o card do perfil
 * mostra o aviso para entrar de novo em vez de "Carregando...".
 */
const buscarPerfilSbx = async (
  sbxAccessToken: string,
  environment: "staging" | "production",
): Promise<BFFUserProfile | null> => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const res = await fetch(`${supabaseUrl}/functions/v1/sbx-auth-exchange`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...publicKeyHeaders(),
      "x-access-token": sbxAccessToken,
    },
    body: JSON.stringify({ environment }),
  });
  const data = await res.json().catch(() => ({}));
  return res.ok && data?.success && data.user_profile ? (data.user_profile as BFFUserProfile) : null;
};

/**
 * =========================================================================
 * [LOGIN DO SANDBOX EM DOIS SALTOS — MESMO CONTRATO DO HANDOFF]
 * =========================================================================
 */
const trocarTokenNaEdgeFunction = async (rawTokenPayload: { access_token?: string; [key: string]: unknown }, environment: "staging" | "production") => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const sbxAccessToken = rawTokenPayload?.access_token || "";

  if (!sbxAccessToken) {
    throw new Error("BAD_REQUEST: Access token ausente no payload OAuth.");
  }

  const endpoint = `${supabaseUrl}/functions/v1/sbx-auth-exchange`;
  const baseHeaders = {
    "Content-Type": "application/json",
    ...publicKeyHeaders(),
  };

  // ---- SALTO 1: issue ----
  const issueRes = await fetch(endpoint, {
    method: "POST",
    headers: {
      ...baseHeaders,
      "x-access-token": sbxAccessToken,
    },
    body: JSON.stringify({
      environment,
    }),
  });

  const issueData = await issueRes.json();
  if (!issueRes.ok || !issueData.success || !issueData.exchange_token) {
    throw new Error(issueData.message || `Erro HTTP no issue: ${issueRes.status}`);
  }

  // ---- SALTO 2: redeem ----
  const redeemRes = await fetch(endpoint, {
    method: "POST",
    credentials: "include",
    headers: {
      ...baseHeaders,
      "x-exchange-token": issueData.exchange_token,
    },
    body: JSON.stringify({}),
  });

  const redeemData = await redeemRes.json();
  if (!redeemRes.ok || !redeemData.success || !redeemData.session_token) {
    throw new Error(redeemData.message || `Erro HTTP no redeem: ${redeemRes.status}`);
  }

  return { ...redeemData, user_profile: issueData.user_profile };
};

/**
 * =========================================================================
 * COMPONENTE PRINCIPAL: SandboxPage
 * =========================================================================
 */
function SandboxPage() {
  const navigate = useNavigate();
  const { sessionToken, logout, setSession } = useFinancialAuth();

  const [isScrolled, setIsScrolled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);

  const [customOfferId, setCustomOfferId] = useState("4755461");
  const [tempOfferId, setTempOfferId] = useState("4755461");
  const [apiOfferData, setApiOfferData] = useState<BFFOfferDetails | null>(null);
  const [userData, setUserData] = useState<BFFUserProfile | null>(null);
  // Perfil não recarregado depois do F5 (ex.: token da Superbid vencido): mostra o aviso
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);
  // Token da Superbid cujo perfil já foi pedido: uma chamada só por token
  const profileRequestedForRef = useRef<string | null>(null);
  const [vitrineOffers, setVitrineOffers] = useState<Record<string, BFFOfferDetails>>({});

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [selectedOfferPayload, setSelectedOfferPayload] = useState<BFFOfferDetails | null>(null);
  const [selectedEventPayload, setSelectedEventPayload] = useState<Record<string, unknown> | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerOfferId, setDrawerOfferId] = useState("");

  const [isRouteDrawerOpen, setIsRouteDrawerOpen] = useState(false);
  const [routeConfigData, setRouteConfigData] = useState<SandboxRouteConfig | null>(null);
  const [routeDrawerLoading, setRouteDrawerLoading] = useState(false);
  const [routeDrawerTitle, setRouteDrawerTitle] = useState("");

  const [isErrorDrawerOpen, setIsErrorDrawerOpen] = useState(false);
  const [errorDrawerConfig, setErrorDrawerConfig] = useState<{ type: "offer" | "direct"; title: string; item?: SandboxFlowItem } | null>(null);
  const [simulationResult, setSimulationResult] = useState<{ status: number; ok?: boolean; data: unknown } | null>(null);
  const [simulating, setSimulating] = useState(false);

  const handleExpiredSession = () => {
    sessionStorage.removeItem("access_token_sbx");
    sessionStorage.removeItem("user_profile");
    sessionStorage.removeItem("session_token");

    setAccessTokenSBX("");
    setUserData(null);
    setApiOfferData(null);
    setVitrineOffers({});

    if (logout) {
      logout({ purgeEnv: true });
    }
  };

  const validateSessionBeforeAction = () => {
    const token = sessionStorage.getItem("access_token_sbx");
    if (!token) {
      handleExpiredSession();
      return false;
    }

    try {
      const payloadBase64 = token.split(".")[1];
      if (payloadBase64) {
        const payloadJson = JSON.parse(atob(payloadBase64));
        if (payloadJson.exp) {
          const expirationTime = payloadJson.exp * 1000;
          if (Date.now() >= expirationTime) {
            handleExpiredSession();
            return false;
          }
        }
      }
    } catch (e) {
      // Ignora erro de parsing em tokens opacos puros
    }

    return true;
  };

  const checkAndHandleSessionError = (errMessage: string, errorCode?: string) => {
    const msg = (errMessage || "").toLowerCase();
    const code = (errorCode || "").toUpperCase();

    if (
      code === "SESSION_EXPIRED" ||
      code === "UNAUTHORIZED" ||
      code === "TOKEN_EXPIRED" ||
      code === "SBX_LOADER_FAIL_USER" ||
      msg.includes("401") ||
      msg.includes("403") ||
      msg.includes("unauthorized") ||
      msg.includes("session") ||
      msg.includes("expired") ||
      msg.includes("upstream_user_error") ||
      msg.includes("falha de autenticação")
    ) {
      handleExpiredSession();
      return true;
    }
    return false;
  };

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        validateSessionBeforeAction();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- registrado uma vez por sessão
  }, [sessionToken]);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || window.performance?.navigation?.type === 2) {
        setLoadingAction(null);
        validateSessionBeforeAction();
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    const handleFocus = () => {
      setLoadingAction(null);
      validateSessionBeforeAction();
    };
    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("focus", handleFocus);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- registrado uma vez por sessão
  }, [sessionToken]);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 20);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const [ambienteAtivo, setAmbienteAtivo] = useState<"staging" | "production">(() => {
    // Ambiente fixo pelo `.env`: o guardado na aba não vale
    if (typeof window !== "undefined" && !isEnvironmentLocked()) {
      const savedEnv = sessionStorage.getItem("sandbox_active_env");
      if (savedEnv === "staging" || savedEnv === "production") {
        return savedEnv;
      }
    }
    return (getDefaultSbxEnvironment() as "staging" | "production") || "staging";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("sandbox_active_env", ambienteAtivo);
    }
  }, [ambienteAtivo]);

  const [accessTokenSBX, setAccessTokenSBX] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem("access_token_sbx") || "";
    }
    return "";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const storedToken = sessionStorage.getItem("access_token_sbx");
      if (storedToken && !accessTokenSBX) {
        setAccessTokenSBX(storedToken);
      }

      const storedProfile = sessionStorage.getItem("user_profile");
      if (storedProfile && !userData) {
        try {
          setUserData(JSON.parse(storedProfile));
        } catch (e) {
          console.error("Erro ao parsear perfil armazenado:", e);
        }
      } else if (!storedProfile && !userData && storedToken && profileRequestedForRef.current !== storedToken) {
        // Após F5 o perfil foi purgado pelo FinancialAuthContext: busca de novo (uma vez por token)
        profileRequestedForRef.current = storedToken;
        setProfileLoadFailed(false);
        buscarPerfilSbx(storedToken, ambienteAtivo)
          .then((perfil) => {
            if (perfil) setUserData(perfil);
            else setProfileLoadFailed(true);
          })
          .catch((e) => {
            console.error("Erro ao recarregar o perfil da sbX:", e);
            setProfileLoadFailed(true);
          });
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- carrega só quando a sessão muda
  }, [sessionToken]);

  const [tipoPessoa, setTipoPessoa] = useState<"F" | "J">("F");
  const [loginCred, setLoginCred] = useState("");
  const [passwordCred, setPasswordCred] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [generalError, setGeneralError] = useState("");

  const FLOW_OFFERS = [
    {
      key: "Cartão",
      label: "Cartão em até 18x",
      title: "Parcelamento com Cartão",
      product_id: 8,
      flowKey: "Cartão",
      disabled: false,
      variant: "bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs rounded-none",
    },
    {
      key: "Carros",
      label: "Financiar em até 60x",
      title: "Financiamento de Carros",
      product_id: 2,
      flowKey: "Carros",
      disabled: false,
      variant: "bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs rounded-none",
    },
    {
      key: "Caminhões",
      label: "Financiar em até 48x",
      title: "Financiamento de Caminhões",
      product_id: 5,
      flowKey: "Caminhões",
      disabled: false,
      variant: "bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs rounded-none",
    },
    {
      key: "Imóveis",
      label: "Financiar em até 420x",
      title: "Financiamento de Imóveis",
      product_id: 1,
      flowKey: "Imóveis",
      disabled: true,
      variant: "bg-neutral-50 dark:bg-neutral-900 text-neutral-400 border border-neutral-200 dark:border-neutral-800 cursor-not-allowed opacity-60 font-medium text-xs rounded-none",
    },
  ];

  const activeToken =
    accessTokenSBX || (typeof window !== "undefined" ? sessionStorage.getItem("access_token_sbx") : null);

  useEffect(() => {
    const loadSandboxData = async () => {
      const tokenToUse = activeToken;
      if (!tokenToUse) return;

      if (!validateSessionBeforeAction()) return;

      setLoading(true);
      setError(null);

      try {
        // ✨ [PERFORMANCE]: fetchOfferDetails e a query da vitrine (FLOW_OFFERS) não dependem
        // uma da outra — dispara as duas ao mesmo tempo em vez de esperar a primeira terminar
        // para só então começar a segunda.
        const [offerResult, vitrineResults] = await Promise.all([
          fetchOfferDetails(customOfferId).catch((e) => {
            console.error("Erro na inspeção principal:", e);
            return null;
          }),
          Promise.all(
            FLOW_OFFERS.map(async (item) => {
              if (item.disabled || !item.product_id) return { key: item.key, data: null };

              try {
                const data = await fetchOffersQuery({
                  productId: item.product_id,
                  sort: "relevancia",
                  pageNumber: 1,
                  pageSize: 1,
                });

                const firstOffer = data?.offers?.[0] || null;
                return { key: item.key, data: firstOffer };
              } catch (caught: unknown) {
                const err = caught as CaughtError;
                console.error(`Falha na query de ${item.key}:`, err);
                return { key: item.key, data: null };
              }
            }),
          ),
        ]);

        if (offerResult) {
          setApiOfferData(offerResult);
        }

        const newVitrine: Record<string, BFFOfferDetails> = {};
        vitrineResults.forEach((res) => {
          if (res && res.data) {
            newVitrine[res.key] = res.data;
          }
        });

        setVitrineOffers(newVitrine);
      } catch (caught: unknown) {
        const err = caught as CaughtError;
        if (!checkAndHandleSessionError(err.message)) {
          setError(err.message || "Erro ao carregar dados do sandbox.");
        }
      } finally {
        setLoading(false);
      }
    };

    loadSandboxData();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- carrega só quando token/oferta/ambiente mudam
  }, [activeToken, sessionToken, customOfferId, ambienteAtivo]);

  const handleInspectOffer = async () => {
    if (!validateSessionBeforeAction()) return;

    if (!activeToken) {
      alert("Autentique-se primeiro no formulário abaixo.");
      return;
    }

    setCustomOfferId(tempOfferId);
    setLoading(true);
    setError(null);
    setApiOfferData(null);

    try {
      const offer = await fetchOfferDetails(tempOfferId);
      setApiOfferData(offer);
    } catch (caught: unknown) {
      const err = caught as CaughtError;
      if (!checkAndHandleSessionError(err.message)) {
        setError(err.message || `Oferta não encontrada (Lote: ${tempOfferId}).`);
      }
      setApiOfferData(null);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenConsultarOferta = async (targetOfferId: string) => {
    if (!validateSessionBeforeAction()) return;

    if (!activeToken) {
      alert("Faça o login primeiro!");
      return;
    }
    setDrawerOfferId(targetOfferId);
    setIsDrawerOpen(true);
    setDrawerLoading(true);
    setSelectedOfferPayload(null);
    setSelectedEventPayload(null);

    try {
      const offerData = await fetchOfferDetails(targetOfferId);
      setSelectedOfferPayload(offerData);

      const eventId = offerData?.event?.event_id;
      if (eventId) {
        const eventData = await fetchEventDetails(eventId);
        setSelectedEventPayload(eventData);
      }
    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[DRAWER_FETCH_ERROR]:", err);
      checkAndHandleSessionError(err.message);
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleOpenConsultarRota = async (item: SandboxFlowItem) => {
    if (!item) return;

    if (!validateSessionBeforeAction()) return;

    if (!sessionToken) {
      alert("Faça o login primeiro!");
      return;
    }

    setRouteDrawerTitle(item.title || "Detalhes da Configuração");
    setIsRouteDrawerOpen(true);
    setRouteDrawerLoading(true);
    setRouteConfigData(null);

    try {
      const contextParams: Record<string, unknown> = {};

      if (item.offerId) {
        try {
          const offerPayload = await fetchOfferDetails(item.offerId);
          if (offerPayload?.event?.event_id) contextParams.event_id = offerPayload.event.event_id;
          if (offerPayload?.seller?.seller_id) contextParams.seller_id = offerPayload.seller.seller_id;
          if (offerPayload?.offer?.category_id) contextParams.category_id = offerPayload.offer.category_id;
        } catch (e) {
          console.warn("Erro ao buscar detalhes da offer para montar cascata:", e);
        }
      }

      if (item.product_id) {
        contextParams.product_id = item.product_id;
      }

      // Configuração completa só pela RPC do backoffice (a orchestrator-configs devolve só rules)
      const args = {
        p_event_id: contextParams.event_id != null ? String(contextParams.event_id) : null,
        p_seller_id: contextParams.seller_id != null ? String(contextParams.seller_id) : null,
        p_product_id: contextParams.product_id != null ? String(contextParams.product_id) : null,
        p_category_id: contextParams.category_id != null ? String(contextParams.category_id) : null,
        p_entity_type: userData?.entity_type ?? null,
      };
      // Chamada sem tipo até o types.ts ser regerado com a RPC nova
      const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string, a: object) => Promise<{ data: unknown; error: { message?: string } | null }>;
      const { data, error } = await rpc("get_backoffice_route_config", args);
      if (error) throw new Error("Não foi possível consultar a rota.");
      const result = (data ?? {}) as { ok?: boolean; error?: string; config?: SandboxRouteConfig };
      if (result.ok !== true) {
        throw new Error(result.error === "not_found" ? "Nenhuma configuração ativa para este contexto." : "Não foi possível consultar a rota.");
      }
      setRouteConfigData(result.config ?? null);
    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[ROUTE_CONFIG_ERROR]:", err);
      checkAndHandleSessionError(err.message);
    } finally {
      setRouteDrawerLoading(false);
    }
  };

  const handleOpenSimularErro = (type: "offer" | "direct", item?: SandboxFlowItem) => {
    if (!validateSessionBeforeAction()) return;

    setSimulationResult(null);
    setErrorDrawerConfig({
      type,
      title:
        type === "offer"
          ? `Simulação de Erros: ${item?.title || "Oferta"}`
          : `Simulação de Erros: ${item?.title || "Acesso Direto"}`,
      item,
    });
    setIsErrorDrawerOpen(true);
  };

  // method "ponte": mesmo payload do Form, postado na rota /gate do app (caminho do botão da Superbid)
  // "notoken": mesma chamada sem auth_token (pessoa sem login na Superbid), só pela ponte /gate
  const executeErrorSimulation = async (method: "form" | "fetch" | "ponte", errorTarget: "offer" | "token" | "product" | "notoken") => {
    if (!validateSessionBeforeAction()) return;

    setSimulating(true);
    setSimulationResult(null);

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
    const gatewayUrl = `${supabaseUrl}/functions/v1/financial-gateway-gate`;

    // Lote real do card (o "simular erro" do card recebe a oferta mostrada nele)
    const invalidOfferId = errorTarget === "offer" ? "9999" : errorDrawerConfig!.item?.offerId || "";
    const invalidToken =
      errorTarget === "token"
        ? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalid_token_payload_test.signature"
        : errorTarget === "notoken"
          ? undefined
          : accessTokenSBX || sessionStorage.getItem("access_token_sbx");
    const invalidProductId = errorTarget === "product" ? "999" : errorDrawerConfig!.item?.product_id || "8";

    const payload = {
      environment: ambienteAtivo,
      auth_token: invalidToken,
      offer_id: errorDrawerConfig!.type === "offer" ? invalidOfferId : undefined,
      product_id: errorDrawerConfig!.type === "direct" ? invalidProductId : errorDrawerConfig!.item?.product_id || "",
      return_uri: window.location.origin + window.location.pathname,
      utm_source: "sandbox_error_simulation",
      utm_medium: "debug",
      utm_campaign: `error_${errorTarget}_${method}`,
    };

    if (method === "fetch") {
      try {
        const { auth_token, ...bodyPayload } = payload;

        const res = await fetch(gatewayUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            ...(auth_token ? { "x-access-token": String(auth_token) } : {}),
          },
          body: JSON.stringify(bodyPayload),
        });

        const data = await res.json();
        setSimulationResult({
          status: res.status,
          ok: res.ok,
          data,
        });
      } catch (caught: unknown) {
        const err = caught as CaughtError;
        setSimulationResult({
          status: 500,
          ok: false,
          data: { error: err.message || "Erro de rede ao comunicar com a borda." },
        });
      } finally {
        setSimulating(false);
      }
    } else {
      const form = document.createElement("form");
      form.method = "POST";
      form.action = method === "ponte" ? `${window.location.origin}/gate` : gatewayUrl;
      // Ponte /gate: abre em nova aba, como o botão "Ponte /gate" do card (o Sandbox fica aberto)
      const opensNewTab = method === "ponte";
      if (opensNewTab) form.target = "_blank";

      Object.entries(payload).forEach(([key, value]) => {
        if (value !== undefined) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = key;
          input.value = String(value);
          form.appendChild(input);
        }
      });

      document.body.appendChild(form);
      try {
        form.submit();
        // Nova aba: esta página continua, então o formulário sai e o botão é liberado
        if (opensNewTab) {
          document.body.removeChild(form);
          setSimulating(false);
        }
      } catch (caught: unknown) {
        const err = caught as CaughtError;
        setSimulationResult({ status: 500, data: { error: err.message } });
        setSimulating(false);
        document.body.removeChild(form);
      }
    }
  };

  const handleSandboxLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setPasswordError("");
    setGeneralError("");
    setError(null);

    let hasError = false;
    if (!loginCred.trim()) {
      setLoginError(
        tipoPessoa === "F" ? "O e-mail ou login devem ser informados" : "O CNPJ ou login devem ser informados",
      );
      hasError = true;
    }
    if (!passwordCred.trim()) {
      setPasswordError("A senha deve ser informada");
      hasError = true;
    }

    const cleanLogin = loginCred.replace(/\D/g, "");
    if (cleanLogin.length > 0) {
      if (tipoPessoa === "F" && cleanLogin.length === 11 && !isCPF(cleanLogin)) {
        setLoginError("CPF inválido");
        hasError = true;
      } else if (tipoPessoa === "J" && cleanLogin.length === 14 && !isCNPJ(cleanLogin)) {
        setLoginError("CNPJ inválido");
        hasError = true;
      }
    }

    if (hasError) return;
    setIsLoggingIn(true);

    try {
      const loginResponse = await autenticarAccountsSBX(loginCred, passwordCred, ambienteAtivo);
      if (loginResponse?.success && loginResponse.access_token) {
        const exchangeResponse = await trocarTokenNaEdgeFunction(loginResponse.raw_oauth, ambienteAtivo);

        if (exchangeResponse?.success && exchangeResponse.session_token) {
          sessionStorage.setItem("access_token_sbx", loginResponse.access_token);
          setAccessTokenSBX(loginResponse.access_token);

          if (exchangeResponse.user_profile) {
            sessionStorage.setItem("user_profile", JSON.stringify(exchangeResponse.user_profile));
            setUserData(exchangeResponse.user_profile);
          }

          if (setSession) {
            setSession(
              exchangeResponse.session_token,
              exchangeResponse.userId || exchangeResponse.user_id || loginResponse.userId,
            );
          }
        } else {
          throw new Error("Falha ao gerar o token interno na exchange.");
        }
      } else {
        setPasswordError("Usuário ou senha inválidos.");
      }
    } catch (caught: unknown) {
      const err = caught as CaughtError;
      setGeneralError(err.message || "Erro de comunicação ao autenticar na SBX.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSandboxLogout = () => {
    setLoadingAction("logout");

    setTimeout(() => {
      setAccessTokenSBX("");
      sessionStorage.removeItem("access_token_sbx");
      sessionStorage.removeItem("user_profile");
      setError(null);
      setGeneralError("");

      setUserData(null);
      setApiOfferData(null);
      setVitrineOffers({});

      if (logout) logout({ purgeEnv: true });

      setLoadingAction(null);
    }, 50);
  };

  const handleSimulateOfferForm = (
    flowKey: string, 
    offerId: string, 
    productId: string, 
    isDisabled?: boolean, 
    openInNewTab: boolean = false,
    viaPonte: boolean = false
  ) => {
    if (isDisabled) return;
    if (!validateSessionBeforeAction()) return;

    const tokenToUse = activeToken;
    if (!tokenToUse) {
      alert(`Token de autenticação não encontrado.`);
      return;
    }

    setLoadingAction(`${flowKey}_form`);
    setError(null);

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
    const gatewayUrl = `${supabaseUrl}/functions/v1/financial-gateway-gate`;

    const form = document.createElement("form");
    form.method = "POST";
    // [PONTE /gate]: simula o botão da Superbid -- posta na rota /gate do app,
    // que repassa ao gate pelo navegador (IP real, sem expor o Supabase).
    form.action = viaPonte ? `${window.location.origin}/gate` : gatewayUrl;
    
    if (openInNewTab) {
      form.target = "_blank";
    }

    const searchPayload: Record<string, string> = {
      environment: ambienteAtivo,
      auth_token: tokenToUse,
      offer_id: String(offerId),
      // Pela ponte vai como a Superbid mandaria: sem product_id (o orchestrator resolve pela oferta)
      product_id: viaPonte ? "" : String(productId || ""),
      return_uri: window.location.origin + window.location.pathname,
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: `flow_${flowKey.toLowerCase()}_${viaPonte ? "ponte" : "form"}`,
    };

    Object.entries(searchPayload).forEach(([key, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = key;
      input.value = String(value);
      form.appendChild(input);
    });

    document.body.appendChild(form);
    
    try {
      form.submit();
    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[FORM_POST_ERROR]:", err);
      setError(`Erro ao submeter formulário: ${err.message}`);
      setLoadingAction(null);
    } finally {
      setTimeout(() => {
        if (document.body.contains(form)) document.body.removeChild(form);
        setLoadingAction(null);
      }, 800);
    }
  };

  /**
   * =========================================================================
   * [MODO DEBUG CORPORATIVO]: handleSimulateOfferAjax
   * =========================================================================
   */
  const handleSimulateOfferAjax = async (flowKey: string, offerId: string, productId: string, isDisabled?: boolean) => {
    if (isDisabled) return;
    if (!validateSessionBeforeAction()) return;

    const tokenToUse = activeToken;
    if (!tokenToUse) {
      alert(`Token de autenticação não encontrado. Faça o login primeiro.`);
      return;
    }

    setLoadingAction(`${flowKey}_ajax`);
    setError(null);
    setSimulationResult(null);

    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
      const gatewayUrl = `${supabaseUrl}/functions/v1/financial-gateway-gate`;

      const res = await fetch(gatewayUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "x-access-token": tokenToUse,
        },
        body: JSON.stringify({
          environment: ambienteAtivo,
          offer_id: String(offerId),
          product_id: String(productId || ""),
          return_uri: window.location.origin + window.location.pathname,
          utm_source: "sandbox",
          utm_medium: "referral",
          utm_campaign: `flow_${flowKey.toLowerCase()}_ajax_debug`,
        }),
      });

      const data = await res.json();
      
      setSimulationResult({
        status: res.status,
        ok: res.ok,
        data,
      });
      setIsErrorDrawerOpen(true);

    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[AJAX_GATEWAY_ERROR]:", err);
      setSimulationResult({
        status: 500,
        ok: false,
        data: { error: err.message || "Erro de rede ao comunicar com a borda." }
      });
      setIsErrorDrawerOpen(true);
    } finally {
      setLoadingAction(null);
    }
  };

  /**
   * Abre a home sem login numa aba nova (`noopener`: a aba nova não leva a sessão desta).
   * As UTMs identificam o teste na visita anônima.
   */
  const handleOpenPublicHome = () => {
    const query = new URLSearchParams({
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: "flow_produtos_sem_login",
    });
    window.open(`${HOME_ROUTE}?${query.toString()}`, "_blank", "noopener,noreferrer");
  };

  /**
   * Posta na ponte /gate do app, numa aba nova, SEM o token: é a chamada do site da Superbid com a
   * pessoa sem login lá. Com `target_url`, a ponte abre a página sem login (não precisa do login do
   * Sandbox).
   */
  const postToGateWithoutToken = (fields: Record<string, string>) => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = `${window.location.origin}/gate`;
    form.target = "_blank";
    Object.entries(fields).forEach(([name, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.appendChild(input);
    });
    document.body.appendChild(form);
    form.submit();
    document.body.removeChild(form);
  };

  /** Home pela ponte /gate sem token (card "Serviços Financeiros SBX"): abre a home sem login. */
  const handleGateNoTokenHome = () =>
    postToGateWithoutToken({
      environment: ambienteAtivo,
      target_url: HOME_ROUTE,
      return_uri: window.location.origin + window.location.pathname,
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: "flow_produtos_ponte_sem_token",
    });

  /** Banner pela ponte /gate sem token: abre a página do banner sem login, com as UTMs dele. */
  const handleOpenBannerGateNoToken = (banner: PageCall) =>
    postToGateWithoutToken({
      environment: ambienteAtivo,
      target_url: banner.path,
      return_uri: window.location.origin + window.location.pathname,
      utm_source: BANNER_UTM_SOURCE,
      utm_medium: BANNER_UTM_MEDIUM,
      utm_campaign: banner.campaign,
    });

  /** Abre o destino do banner sem login, numa aba nova, como um visitante vindo do site. */
  const handleOpenBannerPublic = (banner: PageCall) => {
    window.open(buildBannerPath(banner), "_blank", "noopener,noreferrer");
  };

  /**
   * Abre o destino do banner já logado, numa aba nova, pela ponte do app (`/gate`), como a
   * Superbid faz: o formulário vai para o app, nunca para o endereço do Supabase.
   */
  const handleOpenBannerLogged = (banner: PageCall) => {
    if (!validateSessionBeforeAction()) return;

    const tokenToUse: string | null =
      accessTokenSBX || (typeof window !== "undefined" ? sessionStorage.getItem("access_token_sbx") : null);
    if (!tokenToUse) {
      alert("Token bruto da Superbid não encontrado. Faça o login primeiro.");
      handleExpiredSession();
      return;
    }

    const form = document.createElement("form");
    form.method = "POST";
    form.action = `${window.location.origin}/gate`;
    form.target = "_blank";

    const fields: Record<string, string> = {
      environment: ambienteAtivo,
      auth_token: tokenToUse,
      target_url: banner.path,
      return_uri: window.location.origin + window.location.pathname,
      utm_source: BANNER_UTM_SOURCE,
      utm_medium: BANNER_UTM_MEDIUM,
      utm_campaign: banner.campaign,
    };
    Object.entries(fields).forEach(([name, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.appendChild(input);
    });

    document.body.appendChild(form);
    form.submit();
    // O formulário leva o token: sai da página logo depois do envio
    setTimeout(() => {
      if (document.body.contains(form)) document.body.removeChild(form);
    }, 800);
  };

  // ==========================================================================
  // PAINEL LATERAL "CÓDIGO DA CHAMADA" (4 abas, conteúdo em src/lib/sandbox-call-guides.ts)
  // ==========================================================================
  const [callGuide, setCallGuide] = useState<CallGuide | null>(null);
  const [callGuideTab, setCallGuideTab] = useState<"how" | "sandbox" | "superbid" | "tests">("how");
  const [copiedCodeKey, setCopiedCodeKey] = useState<string | null>(null);

  /** Dados do ambiente aberto, para montar os códigos do painel. */
  const guideContext = (): GuideContext => ({
    appOrigin: window.location.origin,
    gatewayUrl: `${import.meta.env.VITE_SUPABASE_URL || ""}/functions/v1/financial-gateway-gate`,
    environment: ambienteAtivo,
    returnUri: window.location.origin + window.location.pathname,
  });

  /** Abre o painel na primeira aba ("Como funciona"). */
  const openCallGuide = (guide: CallGuide) => {
    setCallGuide(guide);
    setCallGuideTab("how");
  };

  /** Copia um código do painel (chave = aba e posição, para mostrar "Copiado"). */
  const handleCopyCallCode = async (code: string, key: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeKey(key);
      setTimeout(() => setCopiedCodeKey(null), 2000);
    } catch {
      alert("Não foi possível copiar o código. Selecione e copie pelo painel.");
    }
  };

  /** "Ver código" de um banner da prateleira. */
  const handleOpenBannerCode = (banner: SbxBanner) => openCallGuide(buildBannerGuide(banner, guideContext()));

  /** "Ver código" de um botão do card de oferta (Form, Nova Aba, Ponte /gate, Debug). */
  const handleOpenOfferCode = (
    kind: "form" | "newTab" | "ponte" | "ajax",
    flowKey: string,
    label: string,
    offerId: string,
    productId: string,
  ) => openCallGuide(buildOfferGuide(kind, guideContext(), { flowKey, label, offerId, productId }));

  /** Texto dos botões dos cards de jornada (usado nos passos de teste). */
  const JOURNEY_BUTTONS: Record<string, string> = {
    "Serviços Financeiros SBX|form": "Ir para produtos (form)",
    "Serviços Financeiros SBX|ajax": "Ir para produtos (fetch - debug)",
    "Serviços Financeiros SBX|public": "Ir para produtos (sem login)",
    "Serviços Financeiros SBX|gateNoToken": "Ir para produtos (ponte /gate sem token)",
    "Seguros de Veículos|form": "Acessar Seguros Auto (form)",
    "Seguros de Veículos|ajax": "Acessar Seguros Auto (fetch - debug)",
    "Car Equity|form": "Simular Car Equity (form)",
    "Car Equity|ajax": "Simular Car Equity (fetch - debug)",
  };

  /** "Ver código" de um botão dos cards de jornada (home, Seguros, Car Equity). */
  const handleOpenJourneyCode = (
    kind: "form" | "ajax" | "public" | "gateNoToken",
    title: string,
    campaign: string,
    target: { productId?: string; targetUrl?: string },
  ) =>
    openCallGuide(
      buildJourneyGuide(kind, guideContext(), {
        title,
        button: JOURNEY_BUTTONS[`${title}|${kind}`] || title,
        campaign,
        ...target,
      }),
    );

  /** "Ver código" da consulta de oferta (/offer). */
  const handleOpenOfferLookupCode = (offerId: string) =>
    openCallGuide(buildOfferLookupGuide(guideContext(), import.meta.env.VITE_SUPABASE_URL || "", offerId));

  /** "Ver código" do login e do perfil. */
  const handleOpenLoginCode = () =>
    openCallGuide(buildLoginGuide(guideContext(), import.meta.env.VITE_SUPABASE_URL || "", ENV_URLS[ambienteAtivo]));

  // Banner cujo link acabou de ser copiado (mostra "Copiado" por 2 s)
  const [copiedBannerKey, setCopiedBannerKey] = useState<string | null>(null);
  // Linhas de cada banner na grade (imagem, destino, chamada, link, ações): mesmas linhas nas colunas
  const BANNER_GRID_ROWS = 5;
  // Destino escolhido nos banners com seção na home: lista de ofertas (padrão) ou home na seção
  const [bannerTargets, setBannerTargets] = useState<Record<string, "ofertas" | "secao">>({});
  // Destino escolhido no bloco Minhas simulações: sem parâmetro (padrão) ou um produto
  const [simulationCall, setSimulationCall] = useState(SIMULATION_CALLS[0]);

  /** O banner com o destino escolhido no seletor (só muda o `path`). */
  const bannerWithTarget = (banner: SbxBanner): SbxBanner =>
    banner.homeSection && bannerTargets[banner.key] === "secao"
      ? { ...banner, path: `${HOME_ROUTE}?${HOME_SECTION_PARAM}=${banner.homeSection}` }
      : banner;

  /** Copia a URL de produção do banner (a que deveria ir no site). */
  const handleCopyBannerLink = async (banner: PageCall) => {
    try {
      await navigator.clipboard.writeText(`${PRODUCTION_ORIGIN}${buildBannerPath(banner)}`);
      setCopiedBannerKey(banner.key);
      setTimeout(() => setCopiedBannerKey(null), 2000);
    } catch {
      alert("Não foi possível copiar o link. Copie pelo texto da chamada.");
    }
  };

  const handleSbxPayGatewayForm = () => {
    if (!validateSessionBeforeAction()) return;

    const tokenToUse: string | null =
      accessTokenSBX || (typeof window !== "undefined" ? sessionStorage.getItem("access_token_sbx") : null);

    if (!tokenToUse) {
      alert("Token bruto da Superbid não encontrado. Faça o login primeiro.");
      handleExpiredSession();
      return;
    }

    setLoadingAction("sbxpay_form");
    setError(null);

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
    const gatewayUrl = `${supabaseUrl}/functions/v1/financial-gateway-gate`;

    const form = document.createElement("form");
    form.method = "POST";
    form.action = gatewayUrl;

    const searchPayload: Record<string, string> = {
      environment: ambienteAtivo,
      auth_token: tokenToUse,
      target_url: HOME_ROUTE,
      return_uri: window.location.origin + window.location.pathname,
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: "flow_produtos_form",
    };

    Object.entries(searchPayload).forEach(([key, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = key;
      input.value = String(value);
      form.appendChild(input);
    });

    document.body.appendChild(form);

    try {
      form.submit();
    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[FORM_POST_ERROR]:", err);
      setError(`Erro ao submeter formulário: ${err.message}`);
      setLoadingAction(null);
    } finally {
      setTimeout(() => {
        if (document.body.contains(form)) document.body.removeChild(form);
        setLoadingAction(null);
      }, 800);
    }
  };

  /**
   * =========================================================================
   * [MODO DEBUG CORPORATIVO]: handleSbxPayGatewayAjax
   * =========================================================================
   */
  const handleSbxPayGatewayAjax = async () => {
    if (!validateSessionBeforeAction()) return;

    const tokenToUse: string | null =
      accessTokenSBX || (typeof window !== "undefined" ? sessionStorage.getItem("access_token_sbx") : null);

    if (!tokenToUse) {
      alert("Token bruto da Superbid não encontrado. Faça o login primeiro.");
      handleExpiredSession();
      return;
    }

    setLoadingAction("sbxpay_ajax");
    setError(null);
    setSimulationResult(null);

    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
      const gatewayUrl = `${supabaseUrl}/functions/v1/financial-gateway-gate`;

      const res = await fetch(gatewayUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "x-access-token": tokenToUse,
        },
        body: JSON.stringify({
          environment: ambienteAtivo,
          target_url: HOME_ROUTE,
          return_uri: window.location.origin + window.location.pathname,
          utm_source: "sandbox",
          utm_medium: "referral",
          utm_campaign: "flow_produtos_ajax_debug",
        }),
      });

      const data = await res.json();
      
      setSimulationResult({
        status: res.status,
        ok: res.ok,
        data,
      });
      setIsErrorDrawerOpen(true);

    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[AJAX_GATEWAY_ERROR]:", err);
      setSimulationResult({
        status: 500,
        ok: false,
        data: { error: err.message || "Erro de rede ao comunicar com a borda." }
      });
      setIsErrorDrawerOpen(true);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleDirectGatewayForm = (flowKey: string, productId: string) => {
    if (!validateSessionBeforeAction()) return;

    const tokenToUse: string | null =
      accessTokenSBX || (typeof window !== "undefined" ? sessionStorage.getItem("access_token_sbx") : null);

    if (!tokenToUse) {
      alert("Token bruto da Superbid não encontrado. Faça o login primeiro.");
      handleExpiredSession();
      return;
    }

    setLoadingAction(`${flowKey}_form`);
    setError(null);

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
    const gatewayUrl = `${supabaseUrl}/functions/v1/financial-gateway-gate`;

    const form = document.createElement("form");
    form.method = "POST";
    form.action = gatewayUrl;

    const searchPayload: Record<string, string> = {
      environment: ambienteAtivo,
      auth_token: tokenToUse,
      product_id: String(productId),
      return_uri: window.location.origin + window.location.pathname,
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: `flow_${flowKey.toLowerCase()}_form`,
    };

    Object.entries(searchPayload).forEach(([key, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = key;
      input.value = String(value);
      form.appendChild(input);
    });

    document.body.appendChild(form);

    try {
      form.submit();
    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[FORM_POST_ERROR]:", err);
      setError(`Erro ao submeter formulário: ${err.message}`);
      setLoadingAction(null);
    } finally {
      setTimeout(() => {
        if (document.body.contains(form)) document.body.removeChild(form);
        setLoadingAction(null);
      }, 800);
    }
  };

  /**
   * =========================================================================
   * [MODO DEBUG CORPORATIVO]: handleDirectGatewayAjax
   * =========================================================================
   */
  const handleDirectGatewayAjax = async (flowKey: string, productId: string) => {
    if (!validateSessionBeforeAction()) return;

    const tokenToUse: string | null =
      accessTokenSBX || (typeof window !== "undefined" ? sessionStorage.getItem("access_token_sbx") : null);

    if (!tokenToUse) {
      alert("Token bruto da Superbid não encontrado. Faça o login primeiro.");
      handleExpiredSession();
      return;
    }

    setLoadingAction(`${flowKey}_ajax`);
    setError(null);
    setSimulationResult(null);

    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
      const gatewayUrl = `${supabaseUrl}/functions/v1/financial-gateway-gate`;

      const res = await fetch(gatewayUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "x-access-token": tokenToUse,
        },
        body: JSON.stringify({
          environment: ambienteAtivo,
          product_id: String(productId),
          return_uri: window.location.origin + window.location.pathname,
          utm_source: "sandbox",
          utm_medium: "referral",
          utm_campaign: `flow_${flowKey.toLowerCase()}_ajax_debug`,
        }),
      });

      const data = await res.json();
      
      setSimulationResult({
        status: res.status,
        ok: res.ok,
        data,
      });
      setIsErrorDrawerOpen(true);

    } catch (caught: unknown) {
      const err = caught as CaughtError;
      console.error("[AJAX_GATEWAY_ERROR]:", err);
      setSimulationResult({
        status: 500,
        ok: false,
        data: { error: err.message || "Erro de rede ao comunicar com a borda." }
      });
      setIsErrorDrawerOpen(true);
    } finally {
      setLoadingAction(null);
    }
  };

  const formatTokenSnippet = (token: string | null) => {
    if (!token) return "vazio";
    return token.length > 38 ? `${token.substring(0, 38)}...` : token;
  };

  const drawerImagens = useMemo(() => {
    if (!selectedOfferPayload?.offer?.photos) return [];
    return [...selectedOfferPayload.offer.photos]
      .sort((a, b) => (a.highlight === b.highlight ? 0 : a.highlight ? -1 : 1))
      .map((p) => p.link)
      .filter((l): l is string => !!l);
  }, [selectedOfferPayload]);

  const ghostBtn =
    "border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100 transition-all rounded-none px-4 py-2 text-xs font-bold";
  const loginLabelText = tipoPessoa === "F" ? "E-mail, login ou CPF" : "CNPJ ou login";

  return (
    <div className="bg-white dark:bg-neutral-950 text-slate-900 dark:text-neutral-100 antialiased font-sans overflow-x-hidden relative min-h-screen pb-24 md:pb-10">
      <style>{`
        .glass { background: rgba(255, 255, 255, 0.85); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); }
        .dark .glass { background: rgba(10, 10, 10, 0.85); }
      `}</style>

      {/* HEADER INSTITUCIONAL */}
      <header
        className={`fixed top-0 left-0 w-full z-50 glass border-b border-neutral-200 dark:border-neutral-800 transition-all duration-300 ${isScrolled ? "shadow-sm py-2" : "py-3"}`}
      >
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between">
          <a href="#" className="flex items-center">
            <WalletLogo size="md" withTagline followTheme />
          </a>

          <div className="hidden md:flex flex-col items-start">
            <div className="flex items-center space-x-3 text-[13px] font-semibold text-slate-600 dark:text-neutral-400">
              <span className="text-neutral-900 dark:text-neutral-100 font-bold">Painel de Sandbox</span>
              <span className="text-neutral-300">|</span>
              <span className="text-neutral-500 dark:text-neutral-400 uppercase text-[11px] font-bold tracking-wide">
                Ambiente: {ambienteAtivo}
              </span>
            </div>
            <div className="flex flex-col font-mono text-[10px] text-neutral-500 dark:text-neutral-400 mt-1 space-y-0.5">
              <span>
                <b>access_token_sbx:</b> {formatTokenSnippet(accessTokenSBX)}
              </span>
              <span>
                <b>session_token:</b> {formatTokenSnippet(sessionToken)}
              </span>
            </div>
          </div>

          <div className="hidden md:flex items-center space-x-3">
            <ThemeToggle />
            <a
              href="/backoffice/sandbox/help"
              target="_blank"
              rel="noopener noreferrer"
              className={`flex items-center gap-1.5 ${ghostBtn}`}
            >
              <HelpCircle className="w-4 h-4 text-[#2246A7]" /> Ajuda
            </a>
            {activeToken ? (
              <button
                onClick={handleSandboxLogout}
                disabled={loadingAction === "logout"}
                className={`flex items-center gap-2 ${ghostBtn} ${loadingAction === "logout" ? "opacity-70 cursor-not-allowed" : ""}`}
              >
                {loadingAction === "logout" ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" /> Saindo...
                  </>
                ) : (
                  <>
                    Sair <LogOut className="w-3 h-3 text-[#2246A7]" />
                  </>
                )}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL DA ROTA */}
      <main className="max-w-7xl mx-auto px-6 pt-28 md:pt-32 space-y-8">
        {error && (
          <div className="bg-destructive/10 p-4 text-destructive rounded-none border border-destructive/30 text-sm font-medium">{error}</div>
        )}

        {!activeToken ? (
          <div className="flex items-center justify-center pb-10">
            <div className="w-full max-w-[440px] bg-white dark:bg-neutral-950 rounded-none shadow-sm border border-neutral-200 dark:border-neutral-800 p-8 sm:p-10">
              {!isEnvironmentLocked() && (
                <div className="mb-4">
                  <p className="text-[11px] uppercase font-bold text-neutral-500 dark:text-neutral-400 mb-2 text-center tracking-wide">
                    Selecione o ambiente de destino:
                  </p>
                  <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-none border border-neutral-200 dark:border-neutral-800">
                    <button
                      type="button"
                      onClick={() => setAmbienteAtivo("staging")}
                      className={`flex-1 py-1.5 text-xs font-bold rounded-none transition-all border ${
                        ambienteAtivo === "staging"
                          ? "bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] shadow-sm"
                          : "text-neutral-500 dark:text-neutral-400 border-transparent hover:text-neutral-700 dark:hover:text-neutral-300"
                      }`}
                    >
                      STAGE
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmbienteAtivo("production")}
                      className={`flex-1 py-1.5 text-xs font-bold rounded-none transition-all border ${
                        ambienteAtivo === "production"
                          ? "bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] shadow-sm"
                          : "text-neutral-500 dark:text-neutral-400 border-transparent hover:text-neutral-700 dark:hover:text-neutral-300"
                      }`}
                    >
                      PRODUÇÃO
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleSandboxLogin} className="flex flex-col gap-5" noValidate>
                <div className="flex w-full border-b border-neutral-200 dark:border-neutral-800 mb-2">
                  <button
                    type="button"
                    disabled={isLoggingIn}
                    onClick={() => {
                      setTipoPessoa("F");
                      setLoginCred("");
                      setLoginError("");
                      setPasswordError("");
                    }}
                    className={`flex-1 text-sm font-semibold py-3 transition-all border-b-2 outline-none ${tipoPessoa === "F" ? "text-[#2246A7] border-[#2246A7]" : "text-neutral-400 border-transparent"}`}
                  >
                    Pessoa Física
                  </button>
                  <button
                    type="button"
                    disabled={isLoggingIn}
                    onClick={() => {
                      setTipoPessoa("J");
                      setLoginCred("");
                      setLoginError("");
                      setPasswordError("");
                    }}
                    className={`flex-1 text-sm font-semibold py-3 transition-all border-b-2 outline-none ${tipoPessoa === "J" ? "text-[#2246A7] border-[#2246A7]" : "text-neutral-400 border-transparent"}`}
                  >
                    Pessoa Jurídica
                  </button>
                </div>

                {generalError && (
                  <div className="bg-destructive/10 text-destructive text-sm p-3 rounded-none border border-destructive/20 text-center font-medium">
                    {generalError}
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <input
                    type="text"
                    disabled={isLoggingIn}
                    value={loginCred}
                    onChange={(e) => {
                      const rawValue = e.target.value;
                      const isNumeric = /^\d+$/.test(rawValue.replace(/\D/g, ""));
                      setLoginCred(
                        isNumeric ? (tipoPessoa === "F" ? formatCPF(rawValue) : formatCNPJ(rawValue)) : rawValue,
                      );
                      if (loginError) setLoginError("");
                    }}
                    className={`w-full h-12 border rounded-none px-5 text-sm outline-none transition-all ${loginError ? "border-destructive" : "border-neutral-300 dark:border-neutral-700 focus:border-[#2246A7]"}`}
                    placeholder={loginLabelText}
                  />
                  {loginError && <span className="text-destructive text-[11px] pl-5 font-medium mt-1">{loginError}</span>}
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="relative flex items-center w-full">
                    <input
                      type={showPassword ? "text" : "password"}
                      disabled={isLoggingIn}
                      value={passwordCred}
                      onChange={(e) => {
                        setPasswordCred(e.target.value);
                        if (passwordError) setPasswordError("");
                      }}
                      className={`w-full h-12 border rounded-none pl-5 pr-12 text-sm outline-none transition-all ${passwordError ? "border-destructive" : "border-neutral-300 dark:border-neutral-700 focus:border-[#2246A7]"}`}
                      placeholder="Senha"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
                    >
                      {showPassword ? <Eye size={18} /> : <EyeOff size={18} />}
                    </button>
                  </div>
                  {passwordError && (
                    <span className="text-destructive text-[11px] pl-5 font-medium mt-1">{passwordError}</span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className={`w-full h-10 cta-gradient font-semibold text-sm rounded-none flex items-center justify-center gap-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${isLoggingIn ? "opacity-70 cursor-wait" : ""}`}
                >
                  {isLoggingIn ? (
                    <>
                      <Loader2 className="animate-spin" size={20} /> Processando...
                    </>
                  ) : (
                    "Entrar"
                  )}
                </button>
              </form>
            </div>
          </div>
        ) : (
          <>
            {/* INSPEÇÃO DE OFERTA E PERFIL */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="rounded-none border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center gap-2 text-neutral-900 dark:text-neutral-100">
                    <Search className="h-4 w-4 text-[#2246A7]" /> Consulta de Oferta (/offer)
                  </CardTitle>
                  <CardDescription className="text-xs text-neutral-500 dark:text-neutral-400">
                    Edge Function autenticada com token interno que chama /offer na SBX.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="flex gap-2">
                    <Input
                      value={tempOfferId}
                      onChange={(e) => setTempOfferId(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleInspectOffer();
                      }}
                      className="rounded-none font-mono text-xs border-neutral-300 dark:border-neutral-700 placeholder:text-neutral-400 focus-visible:ring-neutral-900"
                    />
                    <Button
                      onClick={handleInspectOffer}
                      disabled={loading}
                      size="sm"
                      className="rounded-none bg-[#2246A7] text-white hover:bg-[#1b3a8c]"
                    >
                      {loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : "Buscar"}
                    </Button>
                    <Button
                      onClick={() => handleOpenConsultarOferta(customOfferId)}
                      variant="outline"
                      size="sm"
                      className="rounded-none bg-white dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 focus-visible:ring-neutral-900"
                    >
                      <Info className="h-3.5 w-3.5 mr-1 text-[#2246A7]" /> Detalhes
                    </Button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenOfferLookupCode(tempOfferId)}
                    className="-mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  {loading ? (
                    <div className="bg-neutral-50 dark:bg-neutral-900 rounded-none border border-neutral-200 dark:border-neutral-800 flex items-center gap-6 overflow-hidden">
                      <div className="relative h-24 w-32 bg-neutral-900 shrink-0 overflow-hidden flex items-center justify-center">
                        <div className="w-8 h-8 rounded-none border border-neutral-700 bg-neutral-800 flex items-center justify-center">
                          <Loader2 className="animate-spin text-white" size={16} />
                        </div>
                      </div>

                      <div className="py-2 pr-4 flex flex-col justify-center space-y-1 overflow-hidden flex-1">
                        <p className="font-bold text-sm text-neutral-900 dark:text-neutral-100">Carregando lote #{tempOfferId}...</p>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">Buscando dados na API da Superbid...</p>
                      </div>
                    </div>
                  ) : apiOfferData ? (
                    (() => {
                      const rawPhotos = apiOfferData?.offer?.photos || [];
                      const sortedPhotos = [...rawPhotos]
                        .sort((a, b) => {
                          if (a.highlight && !b.highlight) return -1;
                          if (!a.highlight && b.highlight) return 1;
                          return 0;
                        })
                        .map((p) => p.link)
                        .filter((l): l is string => !!l);


                      const catName =
                        apiOfferData?.offer?.category_name ||
                        apiOfferData?.offer?.category ||
                        "Categoria não informada";
                      const formattedValue = apiOfferData?.offer?.offer_value
                        ? `R$ ${apiOfferData.offer.offer_value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
                        : "Valor sob consulta";

                      const eventId = apiOfferData?.event?.event_id || "";
                      const eventDesc =
                        apiOfferData?.event?.event_description || apiOfferData?.offer?.event_description || "";

                      return (
                        <div className="bg-neutral-50 dark:bg-neutral-900 rounded-none border border-neutral-200 dark:border-neutral-800 flex items-center gap-6 overflow-hidden">
                          <div className="relative h-24 w-32 bg-black shrink-0 overflow-hidden">
                            <PhotoCarousel
                              photos={sortedPhotos}
                              alt="Lote"
                              emptyContent={<div className="absolute inset-0 bg-neutral-900 flex items-center justify-center text-white text-[10px] font-bold">Sem foto</div>}
                              errorContent={<div className="absolute inset-0 bg-neutral-900 flex items-center justify-center text-white text-[10px] font-bold">Sem foto</div>}
                              prevIcon={<ChevronLeft size={12} />}
                              nextIcon={<ChevronRight size={12} />}
                              buttonClassName="bg-black/60 hover:bg-black/80 text-white p-1"
                              edge="sm"
                            />
                          </div>

                          <div className="py-2 pr-4 flex flex-col justify-center space-y-1 overflow-hidden flex-1">
                            <p
                              className="font-bold text-sm text-neutral-900 dark:text-neutral-100 truncate"
                              title={apiOfferData.offer?.offer_description}
                            >
                              Lote #{customOfferId} - {apiOfferData.offer?.offer_description || "Oferta sem descrição"}
                            </p>

                            {eventId && (
                              <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate font-normal">
                                EVENTO #{eventId} {eventDesc ? `- ${eventDesc}` : ""}
                              </p>
                            )}

                            <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                              {catName} • <strong className="text-neutral-900 dark:text-neutral-100">{formattedValue}</strong>
                            </p>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <div className="p-3 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 text-center italic rounded-none">
                      Nenhuma oferta carregada. Insira um ID válido e clique em Buscar.
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="rounded-none border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center gap-2 text-neutral-900 dark:text-neutral-100">
                    <UserCheck className="h-4 w-4 text-[#2246A7]" /> Perfil Carregado da SBX (Unificado)
                  </CardTitle>
                  <CardDescription className="text-xs text-neutral-500 dark:text-neutral-400">
                    Perfil hidratado diretamente no login (Zero chamadas adicionais de rede).{" "}
                    <button
                      type="button"
                      onClick={handleOpenLoginCode}
                      className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                    >
                      ver código
                    </button>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {userData ? (
                    <div className="p-3 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2 text-xs rounded-none">
                      <div className="border-b border-neutral-200 dark:border-neutral-800 pb-2">
                        <p className="font-bold text-sm text-neutral-900 dark:text-neutral-100">{userData.name || "Usuário Identificado"}</p>
                        <p className="text-neutral-500 dark:text-neutral-400 font-mono mt-0.5">{userData.email || "—"}</p>
                      </div>

                      <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 pt-0.5 font-mono text-[11px]">
                        <div>
                          <span className="text-neutral-500 dark:text-neutral-400 uppercase text-[10px] block font-sans">
                            Documento:
                          </span>
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100">{userData.document || "—"}</span>
                        </div>

                        <div>
                          <span className="text-neutral-500 dark:text-neutral-400 uppercase text-[10px] block font-sans">Telefone:</span>
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100">{userData.phone || "—"}</span>
                        </div>

                        <div>
                          <span className="text-neutral-500 dark:text-neutral-400 uppercase text-[10px] block font-sans">
                            Entity ID:
                          </span>
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100">{userData.entity_id || "—"}</span>
                        </div>

                        <div>
                          <span className="text-neutral-500 dark:text-neutral-400 uppercase text-[10px] block font-sans">
                            Tipo (Entity):
                          </span>
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100 uppercase">
                            {userData.entity_type === "J"
                              ? "Pessoa Jurídica (PJ)"
                              : userData.entity_type === "F"
                                ? "Pessoa Física (PF)"
                                : userData.entity_type || "—"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400 italic text-center rounded-none">
                      {profileLoadFailed
                        ? "Não foi possível carregar o perfil. O token da Superbid pode ter vencido: saia e entre de novo no Sandbox."
                        : "Carregando dados do perfil..."}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* GRID DE JORNADAS DE ACESSO VIA GATEWAY */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <Card className="rounded-none border-neutral-200 dark:border-neutral-800 hover:shadow-md transition-shadow flex flex-col justify-start bg-white dark:bg-neutral-950">
                <CardHeader>
                  <div className="h-20 w-20 flex items-center justify-center mb-1 overflow-hidden">
                    <img src="/assets/home/conta-240.webp" alt="Conta SBX Pay" className="h-full w-full object-contain relative dark:hidden" /><img src="/assets/home/conta-dark-240.webp" alt="Conta SBX Pay" className="h-full w-full object-contain relative hidden dark:block" />
                  </div>
                  <CardTitle className="text-lg text-neutral-900 dark:text-neutral-100">Serviços Financeiros SBX</CardTitle>
                  <CardDescription className="min-h-[2.5rem] text-xs text-neutral-500 dark:text-neutral-400">
                    Acesso ao hub de produtos e serviços financeiros (Via Gateway).
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0 space-y-2">
                  <Button
                    onClick={handleSbxPayGatewayForm}
                    disabled={loadingAction === "sbxpay_form"}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    {loadingAction === "sbxpay_form" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-neutral-900 dark:text-neutral-100" /> Processando...
                      </>
                    ) : (
                      <>
                        <ExternalLink className="h-4 w-4 text-[#2246A7]" /> Ir para produtos (form)
                      </>
                    )}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("form", "Serviços Financeiros SBX", "flow_produtos_form", { targetUrl: HOME_ROUTE })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  <Button
                    onClick={handleSbxPayGatewayAjax}
                    disabled={loadingAction === "sbxpay_ajax"}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    <ExternalLink className="h-4 w-4 text-[#2246A7]" />{" "}
                    {loadingAction === "sbxpay_ajax" ? "Processando..." : "Ir para produtos (fetch - debug)"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("ajax", "Serviços Financeiros SBX", "flow_produtos_ajax_debug", { targetUrl: HOME_ROUTE })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  <Button
                    onClick={handleOpenPublicHome}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    <ExternalLink className="h-4 w-4 text-[#2246A7]" /> Ir para produtos (sem login)
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("public", "Serviços Financeiros SBX", "flow_produtos_sem_login", { targetUrl: HOME_ROUTE })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  <Button
                    onClick={handleGateNoTokenHome}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-[#2246A7] border border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    <ExternalLink className="h-4 w-4 text-[#2246A7]" /> Ir para produtos (ponte /gate sem token)
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("gateNoToken", "Serviços Financeiros SBX", "flow_produtos_ponte_sem_token", { targetUrl: HOME_ROUTE })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>
                </CardContent>
              </Card>

              <Card className="rounded-none border-neutral-200 dark:border-neutral-800 hover:shadow-md transition-shadow flex flex-col justify-start bg-white dark:bg-neutral-950">
                <CardHeader>
                  <div className="h-20 w-20 flex items-center justify-center mb-1 overflow-hidden">
                    <img
                      src="/assets/home/seguros-240.webp"
                      alt="Seguros de Veículos"
                      className="h-full w-full object-contain relative dark:hidden"
                    />
                    <img
                      src="/assets/home/seguros-dark-240.webp"
                      alt="Seguros de Veículos"
                      className="h-full w-full object-contain relative hidden dark:block"
                    />
                  </div>
                  <CardTitle className="text-lg text-neutral-900 dark:text-neutral-100">Seguros de Veículos</CardTitle>
                  <CardDescription className="min-h-[2.5rem] text-xs text-neutral-500 dark:text-neutral-400">Disparo direto ao gateway (Product ID: 9)</CardDescription>
                </CardHeader>
                <CardContent className="pt-0 space-y-2">
                  <Button
                    onClick={() => handleDirectGatewayForm("SeguroAuto", "9")}
                    disabled={loadingAction === "SeguroAuto_form"}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    {loadingAction === "SeguroAuto_form" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-neutral-900 dark:text-neutral-100" /> Processando...
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-4 w-4 text-[#2246A7]" /> Acessar Seguros Auto (form)
                      </>
                    )}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("form", "Seguros de Veículos", "flow_seguroauto_form", { productId: "9" })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  <Button
                    onClick={() => handleDirectGatewayAjax("SeguroAuto", "9")}
                    disabled={loadingAction === "SeguroAuto_ajax"}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#2246A7]" />{" "}
                    {loadingAction === "SeguroAuto_ajax" ? "Processando..." : "Acessar Seguros Auto (fetch - debug)"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("ajax", "Seguros de Veículos", "flow_seguroauto_ajax_debug", { productId: "9" })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  <div className="flex justify-center items-center gap-2 pt-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                    <button
                      type="button"
                      onClick={() => handleOpenConsultarRota({ product_id: "9", title: "Seguros de Veículos" })}
                      className="hover:underline bg-transparent border-none cursor-pointer p-0"
                    >
                      consultar rota
                    </button>
                    <span className="text-neutral-300">•</span>
                    <button
                      type="button"
                      onClick={() => handleOpenSimularErro("direct", { product_id: "9", title: "Seguros de Veículos" })}
                      className="hover:underline bg-transparent border-none cursor-pointer p-0 text-neutral-500 dark:text-neutral-400"
                    >
                      simular erro
                    </button>
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-none border-neutral-200 dark:border-neutral-800 hover:shadow-md transition-shadow flex flex-col justify-start bg-white dark:bg-neutral-950">
                <CardHeader>
                  <div className="h-20 w-20 flex items-center justify-center mb-1 overflow-hidden">
                    <img
                      src="/assets/home/carhomeequity-240.webp"
                      alt="Car Equity"
                      className="h-full w-full object-contain relative dark:hidden"
                    />
                    <img
                      src="/assets/home/carhomeequity-dark-240.webp"
                      alt="Car Equity"
                      className="h-full w-full object-contain relative hidden dark:block"
                    />
                  </div>
                  <CardTitle className="text-lg text-neutral-900 dark:text-neutral-100">Car Equity</CardTitle>
                  <CardDescription className="min-h-[2.5rem] text-xs text-neutral-500 dark:text-neutral-400">Disparo direto ao gateway (Product ID: 7)</CardDescription>
                </CardHeader>
                <CardContent className="pt-0 space-y-2">
                  <Button
                    onClick={() => handleDirectGatewayForm("AutoEquity", "7")}
                    disabled={loadingAction === "AutoEquity_form"}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    {loadingAction === "AutoEquity_form" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-neutral-900 dark:text-neutral-100" /> Processando...
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current text-[#2246A7]" /> Simular Car Equity (form)
                      </>
                    )}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("form", "Car Equity", "flow_autoequity_form", { productId: "7" })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  <Button
                    onClick={() => handleDirectGatewayAjax("AutoEquity", "7")}
                    disabled={loadingAction === "AutoEquity_ajax"}
                    variant="outline"
                    className="w-full rounded-none gap-2 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs shadow-sm"
                  >
                    <Play className="h-4 w-4 fill-current text-[#2246A7]" />{" "}
                    {loadingAction === "AutoEquity_ajax" ? "Processando..." : "Simular Car Equity (fetch - debug)"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenJourneyCode("ajax", "Car Equity", "flow_autoequity_ajax_debug", { productId: "7" })}
                    className="block mx-auto -mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                  >
                    ver código
                  </button>

                  <div className="flex justify-center items-center gap-2 pt-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                    <button
                      type="button"
                      onClick={() => handleOpenConsultarRota({ product_id: "7", title: "Car Equity" })}
                      className="hover:underline bg-transparent border-none cursor-pointer p-0"
                    >
                      consultar rota
                    </button>
                    <span className="text-neutral-300">•</span>
                    <button
                      type="button"
                      onClick={() => handleOpenSimularErro("direct", { product_id: "7", title: "Car Equity" })}
                      className="hover:underline bg-transparent border-none cursor-pointer p-0 text-neutral-500 dark:text-neutral-400"
                    >
                      simular erro
                    </button>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* SEÇÃO: VITRINE DE LOTES & OFERTAS */}
            <div className="space-y-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">Parcelamentos e Financiamentos nas Ofertas</h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Chamada da Edge Function de borda do gateway com access token da SBX por form.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {FLOW_OFFERS.map((item) => {
                  const data = vitrineOffers[item.key];
                  const resolvedOfferId = (data?.offer?.offer_id || data?.offer_id || data?.id || "") as string;

                  const rawPhotos = data?.offer?.photos || data?.photos || [];
                  const sortedPhotos = [...rawPhotos]
                    .sort((a, b) => {
                      if (a.highlight && !b.highlight) return -1;
                      if (!a.highlight && b.highlight) return 1;
                      return 0;
                    })
                    .map((p) => p.link)
                    .filter((l): l is string => !!l);

                  const offerDesc = data?.offer?.offer_description || data?.offer_description || item.title;
                  const offerValueNum = data?.offer?.offer_value ?? data?.offer_value;
                  const offerVal = offerValueNum
                    ? `R$ ${Number(offerValueNum).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
                    : data
                      ? "Valor indisponível"
                      : "Carregando...";
                  const sellerName =
                    data?.seller?.trade_name || data?.seller_name || (data ? "Superbid" : "Carregando...");
                  const rawEventDate = data?.event?.event_start_date || data?.event_start_date;
                  const eventDate = rawEventDate ? new Date(rawEventDate).toLocaleDateString("pt-BR") : "—";

                  return (
                    <div
                      key={item.key}
                      className="rounded-none border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 overflow-hidden shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between group"
                    >
                      <div>
                        <div className="relative h-44 w-full bg-black overflow-hidden">
                          <PhotoCarousel
                            photos={sortedPhotos}
                            alt={offerDesc}
                            emptyContent={SANDBOX_NOPHOTO}
                            errorContent={SANDBOX_NOPHOTO}
                            prevIcon={<ChevronLeft size={16} />}
                            nextIcon={<ChevronRight size={16} />}
                            buttonClassName="bg-black/60 hover:bg-black/80 text-white p-1.5 transition-all opacity-0 group-hover:opacity-100 focus-visible:opacity-100 shadow-md"
                            showCounter
                            counterSeparator="/"
                            counterClassName="absolute bottom-2 right-2 bg-black/70 backdrop-blur-sm text-white px-2 py-0.5 rounded-none text-[10px] font-mono z-10"
                          />

                          <span className="absolute bottom-2 left-2 bg-black/75 backdrop-blur-sm text-white text-[10px] font-bold px-2 py-0.5 rounded-none z-10 shadow">
                            Lote #{resolvedOfferId || "—"}
                          </span>

                        </div>

                        <div className="p-4 space-y-2">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">Início: {eventDate}</div>
                          <h3 className="font-bold text-sm text-neutral-900 dark:text-neutral-100 line-clamp-2">{offerDesc}</h3>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{sellerName}</div>
                          <div className="pt-2">
                            <div className="text-[10px] text-neutral-500 dark:text-neutral-400 uppercase font-semibold">
                              Valor da Oferta:
                            </div>
                            <div className="text-lg font-extrabold text-neutral-900 dark:text-neutral-100">{offerVal}</div>
                          </div>
                        </div>
                      </div>

                      <div className="p-4 pt-0 space-y-2">
                        {/* Botão 1: Mesmo Tab */}
                        <Button
                          onClick={() => handleSimulateOfferForm(item.flowKey, resolvedOfferId, String(item.product_id ?? ""), item.disabled, false)}
                          disabled={item.disabled || !resolvedOfferId || loadingAction === `${item.flowKey}_form`}
                          variant="outline"
                          className={`w-full shadow-sm ${item.variant}`}
                        >
                          {loadingAction === `${item.flowKey}_form` ? "Processando..." : `${item.label} (Form)`}
                        </Button>
                        <button
                          type="button"
                          onClick={() => handleOpenOfferCode("form", item.flowKey, item.label, resolvedOfferId, String(item.product_id ?? ""))}
                          disabled={!resolvedOfferId}
                          className="-mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0 disabled:opacity-50"
                        >
                          ver código
                        </button>

                        {/* Botão 2: NOVA ABA */}
                        <Button
                          onClick={() => handleSimulateOfferForm(item.flowKey, resolvedOfferId, String(item.product_id ?? ""), item.disabled, true)}
                          disabled={item.disabled || !resolvedOfferId}
                          variant="outline"
                          className={`w-full rounded-none shadow-sm bg-[#2246A7] text-white border-[#2246A7] hover:bg-[#1b3a8c] font-bold text-xs`}
                        >
                          <ExternalLink className="h-3 w-3 mr-2" /> (Nova Aba)
                        </Button>
                        <button
                          type="button"
                          onClick={() => handleOpenOfferCode("newTab", item.flowKey, item.label, resolvedOfferId, String(item.product_id ?? ""))}
                          disabled={!resolvedOfferId}
                          className="-mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0 disabled:opacity-50"
                        >
                          ver código
                        </button>

                        {/* Botão 2b: PONTE /gate (simula o botão da Superbid, em nova aba) */}
                        <Button
                          onClick={() => handleSimulateOfferForm(item.flowKey, resolvedOfferId, String(item.product_id ?? ""), item.disabled, true, true)}
                          disabled={item.disabled || !resolvedOfferId}
                          variant="outline"
                          className={`w-full rounded-none shadow-sm bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 font-bold text-xs`}
                        >
                          <ExternalLink className="h-3 w-3 mr-2 text-[#2246A7]" /> Ponte /gate (Nova Aba)
                        </Button>
                        <button
                          type="button"
                          onClick={() => handleOpenOfferCode("ponte", item.flowKey, item.label, resolvedOfferId, String(item.product_id ?? ""))}
                          disabled={!resolvedOfferId}
                          className="-mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0 disabled:opacity-50"
                        >
                          ver código
                        </button>

                        {/* Botão 3: Debug */}
                        <Button
                          onClick={() => handleSimulateOfferAjax(item.flowKey, resolvedOfferId, String(item.product_id ?? ""), item.disabled)}
                          disabled={item.disabled || !resolvedOfferId || loadingAction === `${item.flowKey}_ajax`}
                          variant="outline"
                          className={`w-full rounded-none shadow-sm bg-neutral-50 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium text-xs`}
                        >
                          {loadingAction === `${item.flowKey}_ajax` ? "Processando..." : `Debug (Fetch)`}
                        </Button>
                        <button
                          type="button"
                          onClick={() => handleOpenOfferCode("ajax", item.flowKey, item.label, resolvedOfferId, String(item.product_id ?? ""))}
                          disabled={!resolvedOfferId}
                          className="-mt-1 text-[10px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0 disabled:opacity-50"
                        >
                          ver código
                        </button>

                        <div className="flex flex-wrap justify-center items-center gap-x-1.5 gap-y-1 text-center pt-3 border-t border-neutral-200 dark:border-neutral-800 mt-2">
                          <button
                            type="button"
                            onClick={() => handleOpenConsultarOferta(resolvedOfferId)}
                            disabled={!resolvedOfferId}
                            className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0 disabled:opacity-50"
                          >
                            consultar oferta
                          </button>
                          <span className="text-neutral-300">•</span>
                          <button
                            type="button"
                            onClick={() => handleOpenConsultarRota(item)}
                            className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                          >
                            consultar rota
                          </button>
                          <span className="text-neutral-300">•</span>
                          <button
                            type="button"
                            onClick={() => handleOpenSimularErro("offer", { ...item, offerId: resolvedOfferId })}
                            disabled={!resolvedOfferId}
                            className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-300 hover:underline bg-transparent border-none cursor-pointer p-0"
                          >
                            simular erro
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SEÇÃO: BANNERS DA WALLET SBX NOS SITES DA SBX */}
            <div className="space-y-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                  Banners da Wallet SBX nos sites da SBX
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
                  Como cada banner deve chamar a Wallet SBX: a página do produto, com as UTMs do banner. Hoje, no site
                  da Superbid, esses banners levam à busca da própria Superbid (
                  <code className="font-mono text-[11px]">superbid.net/busca/financiamentosuperbidpay</code>) ou ao
                  Exchange, e não chegam à Wallet.
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
                  Chamada recomendada: um POST na ponte <code className="font-mono text-[11px]">/gate</code>, sempre a
                  mesma. Logada na Superbid, a pessoa vai com o token da sessão e entra logada, sem pedir login. Sem
                  login na Superbid, o site manda sem token e a pessoa entra na página sem login. O link comum também
                  funciona, mas abre sempre sem login.
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
                  Sem login, a pessoa navega na Wallet e a visita é gravada com as UTMs do banner. O login só é pedido
                  ao simular ou abrir um produto, e depois dele a pessoa vai direto para a simulação ou o formulário,
                  com a mesma visita. UTMs:{" "}
                  <code className="font-mono text-[11px]">utm_source={BANNER_UTM_SOURCE}</code>,{" "}
                  <code className="font-mono text-[11px]">utm_medium={BANNER_UTM_MEDIUM}</code> e{" "}
                  <code className="font-mono text-[11px]">utm_campaign</code> por banner.
                </p>
              </div>

              {/*
                Banners lado a lado (grade): a largura de cada coluna é proporcional à imagem (mesma
                altura de imagem) e as linhas de cada banner (imagem, destino, chamada, link, ações)
                são compartilhadas entre as colunas (subgrid): os boxes ficam sempre na mesma altura.
                O banner largo ocupa a linha toda. No celular, um embaixo do outro.
              */}
              <div
                className="flex flex-col gap-6 md:grid md:gap-x-6 md:gap-y-3"
                style={{
                  gridTemplateColumns: SBX_BANNERS.filter((item) => item.layout !== "wide")
                    .map((item) => `${item.width / item.height}fr`)
                    .join(" "),
                }}
              >
                {SBX_BANNERS.map((baseBanner) => {
                  // Chamada e ações seguem o destino escolhido; "Ver código" mostra as duas opções
                  const banner = bannerWithTarget(baseBanner);
                  const target = bannerTargets[baseBanner.key] || "ofertas";
                  return (
                  <div
                    key={banner.key}
                    className={`space-y-3 min-w-0 ${banner.layout === "wide" ? "md:mb-3" : "md:grid md:space-y-0"}`}
                    style={
                      banner.layout === "wide"
                        ? { gridColumn: "1 / -1" }
                        : { gridRow: `span ${BANNER_GRID_ROWS}`, gridTemplateRows: "subgrid" }
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenBannerPublic(banner)}
                      className="block w-full bg-transparent border-none p-0 cursor-pointer"
                      title="Abrir sem login"
                    >
                      <img
                        src={banner.image}
                        alt={banner.alt}
                        width={banner.width}
                        height={banner.height}
                        className="w-full h-auto rounded-none"
                        loading="lazy"
                      />
                    </button>

                    {/* Seletor de destino (Veículos e Cartão): lista de ofertas ou home na seção do produto */}
                    {baseBanner.homeSection && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">Destino</p>
                        <div className="inline-flex border border-neutral-300 dark:border-neutral-700 rounded-none">
                          {(["ofertas", "secao"] as const).map((option) => (
                            <button
                              key={option}
                              type="button"
                              onClick={() => setBannerTargets((prev) => ({ ...prev, [baseBanner.key]: option }))}
                              className={`px-3 py-1 text-[11px] font-bold border-none cursor-pointer rounded-none ${
                                target === option
                                  ? "bg-[#2246A7] text-white"
                                  : "bg-white dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                              }`}
                            >
                              {option === "ofertas" ? "Lista de ofertas" : "Home na seção"}
                            </button>
                          ))}
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {target === "ofertas"
                            ? "Abre a lista de ofertas do produto (padrão)."
                            : `Abre a home rolada até a seção do produto (${HOME_SECTION_PARAM}=${baseBanner.homeSection}).`}
                        </p>
                      </div>
                    )}
                    {/* Sem seletor, a linha do destino fica vazia (as linhas seguem alinhadas na grade) */}
                    {!baseBanner.homeSection && banner.layout !== "wide" && <div aria-hidden="true" />}

                    <div className="flex flex-col gap-1">
                      <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                        Chamada recomendada: POST na ponte /gate
                      </p>
                      <code className="flex-1 block break-all bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 px-2 py-1.5 rounded-none font-mono text-[11px]">
                        POST {PRODUCTION_ORIGIN}/gate · target_url={banner.path} · utm_source={BANNER_UTM_SOURCE} ·
                        utm_medium={BANNER_UTM_MEDIUM} · utm_campaign={banner.campaign} · auth_token=&lt;token da
                        Superbid, vazio sem login&gt;
                      </code>
                    </div>

                    <div className="flex flex-col gap-1">
                      <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                        Link (sempre sem login)
                      </p>
                      <code className="flex-1 block break-all bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 px-2 py-1.5 rounded-none font-mono text-[11px]">
                        {PRODUCTION_ORIGIN}
                        {buildBannerPath(banner)}
                      </code>
                    </div>

                    {/* Ações: abrir (3) na primeira linha; copiar e ver código na segunda; tudo centralizado */}
                    <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                      <button
                        type="button"
                        onClick={() => handleOpenBannerPublic(banner)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                      >
                        <ExternalLink className="h-3 w-3 text-[#2246A7]" /> Abrir sem login
                      </button>
                      <span className="text-neutral-300">•</span>
                      <button
                        type="button"
                        onClick={() => handleOpenBannerLogged(banner)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                      >
                        <LogIn className="h-3 w-3 text-[#2246A7]" /> Abrir logado
                      </button>
                      <span className="text-neutral-300">•</span>
                      <button
                        type="button"
                        onClick={() => handleOpenBannerGateNoToken(banner)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                      >
                        <ExternalLink className="h-3 w-3 text-[#2246A7]" /> Ponte /gate sem token
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                      <button
                        type="button"
                        onClick={() => handleCopyBannerLink(banner)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                      >
                        <Copy className="h-3 w-3 text-[#2246A7]" /> {copiedBannerKey === banner.key ? "Copiado" : "Copiar link"}
                      </button>
                      <span className="text-neutral-300">•</span>
                      <button
                        type="button"
                        onClick={() => handleOpenBannerCode(baseBanner)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                      >
                        <FileText className="h-3 w-3 text-[#2246A7]" /> Ver código
                      </button>
                    </div>
                    </div>

                  </div>
                  );
                })}
              </div>
            </div>

            {/* SEÇÃO: MINHAS SIMULAÇÕES (chamada sem parâmetro e uma por produto) */}
            <div className="space-y-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">Minhas simulações</h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
                  Como a Superbid abre as simulações da pessoa: a mesma chamada dos banners. Escolha o destino para ver o
                  exemplo. Esta página exige login: sem login na Superbid, a Wallet pede o login e depois abre as simulações.
                </p>
              </div>

              <div className="space-y-1">
                <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">Destino</p>
                <div className="inline-flex flex-wrap border border-neutral-300 dark:border-neutral-700 rounded-none">
                  {SIMULATION_CALLS.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={simulationCall.key === option.key}
                      onClick={() => setSimulationCall(option)}
                      className={`px-3 py-1 text-[11px] font-bold border-none cursor-pointer rounded-none ${
                        simulationCall.key === option.key
                          ? "bg-[#2246A7] text-white"
                          : "bg-white dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{simulationCall.opens}</p>
              </div>

              <div className="flex flex-col gap-1">
                <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                  Chamada recomendada: POST na ponte /gate
                </p>
                <code className="flex-1 block break-all bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 px-2 py-1.5 rounded-none font-mono text-[11px]">
                  POST {PRODUCTION_ORIGIN}/gate · target_url={simulationCall.path} · utm_source={BANNER_UTM_SOURCE} ·
                  utm_medium={BANNER_UTM_MEDIUM} · utm_campaign={simulationCall.campaign} · auth_token=&lt;token da
                  Superbid, vazio sem login&gt;
                </code>
              </div>

              <div className="flex flex-col gap-1">
                <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">Link (pede o login da Wallet)</p>
                <code className="flex-1 block break-all bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 px-2 py-1.5 rounded-none font-mono text-[11px]">
                  {PRODUCTION_ORIGIN}
                  {buildBannerPath(simulationCall)}
                </code>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => handleOpenBannerLogged(simulationCall)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                >
                  <LogIn className="h-3 w-3 text-[#2246A7]" /> Abrir logado
                </button>
                <span className="text-neutral-300">•</span>
                <button
                  type="button"
                  onClick={() => handleOpenBannerGateNoToken(simulationCall)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                >
                  <ExternalLink className="h-3 w-3 text-[#2246A7]" /> Ponte /gate sem token
                </button>
                <span className="text-neutral-300">•</span>
                <button
                  type="button"
                  onClick={() => handleOpenBannerPublic(simulationCall)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                >
                  <ExternalLink className="h-3 w-3 text-[#2246A7]" /> Abrir pelo link
                </button>
                <span className="text-neutral-300">•</span>
                <button
                  type="button"
                  onClick={() => handleCopyBannerLink(simulationCall)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                >
                  <Copy className="h-3 w-3 text-[#2246A7]" /> {copiedBannerKey === simulationCall.key ? "Copiado" : "Copiar link"}
                </button>
                <span className="text-neutral-300">•</span>
                <button
                  type="button"
                  onClick={() => openCallGuide(buildSimulationsGuide(simulationCall, guideContext()))}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                >
                  <FileText className="h-3 w-3 text-[#2246A7]" /> Ver código
                </button>
              </div>
            </div>
          </>
        )}

        {/* SEÇÃO: PROTEÇÃO DAS PÁGINAS (CSP e iframe), com ou sem login */}
        <PageProtectionTest />
      </main>

      {/* PAINEL LATERAL (DRAWER) DE CONSULTA DE OFERTA */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-all">
          <div className="w-full max-w-lg bg-white dark:bg-neutral-950 h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-300">
            <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-none bg-[#2246A7]" />
                <h3 className="text-sm font-black uppercase text-neutral-900 dark:text-neutral-100">Consulta de Oferta #{drawerOfferId}</h3>
              </div>
              <button
                onClick={() => setIsDrawerOpen(false)}
                className="p-1 rounded-none text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {drawerLoading ? (
                <div className="flex flex-col items-center justify-center py-24 space-y-3">
                  <Loader2 className="animate-spin text-neutral-900 dark:text-neutral-100" size={32} />
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">Carregando detalhes da oferta...</p>
                </div>
              ) : selectedOfferPayload ? (
                <div className="space-y-6">
                  <div className="bg-white dark:bg-neutral-950 p-4 rounded-none shadow-sm border border-neutral-200 dark:border-neutral-800">
                    <h2 className="text-xs font-black uppercase text-neutral-900 dark:text-neutral-100 mb-2">Oferta Relacionada</h2>
                    <p className="font-bold text-sm mb-4 text-neutral-900 dark:text-neutral-100">
                      {selectedOfferPayload.offer?.offer_description}
                    </p>

                    {drawerImagens.length > 0 && (
                      <div className="relative w-full aspect-video bg-black rounded-none overflow-hidden mb-4">
                        <PhotoCarousel
                          photos={drawerImagens}
                          alt="Ativo"
                          imgClassName="object-contain"
                          prevIcon={<ChevronLeft size={16} />}
                          nextIcon={<ChevronRight size={16} />}
                          buttonClassName="bg-black/60 text-white p-1.5 text-xs"
                          showCounter
                          counterSeparator="/"
                          counterClassName="absolute bottom-2 right-2 bg-black/70 text-white px-2 py-0.5 rounded-none text-[9px] font-mono"
                        />
                      </div>
                    )}

                    <div className="mt-4">
                      <p className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 uppercase mb-1">
                        Payload JSON (Oferta / Manager / Event / Seller):
                      </p>
                      <pre className="font-mono text-[10px] bg-neutral-50 dark:bg-neutral-900 p-3 rounded-none border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap break-all">
                        {JSON.stringify(selectedOfferPayload, null, 2)}
                      </pre>
                    </div>

                    <div className="mt-6 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                      <h2 className="text-xs font-black uppercase text-neutral-900 dark:text-neutral-100 mb-2">Evento / Leilão Consolidado</h2>
                      <p className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 uppercase mb-1">Payload JSON (sbx-event):</p>
                      {selectedEventPayload ? (
                        <pre className="font-mono text-[10px] bg-neutral-50 dark:bg-neutral-900 p-3 rounded-none border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap break-all">
                          {JSON.stringify(selectedEventPayload, null, 2)}
                        </pre>
                      ) : (
                        <p className="text-xs text-neutral-400 italic">
                          Nenhum evento vinculado a esta oferta ou falha ao carregar.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-12 text-neutral-400 text-xs">
                  Nenhuma informação encontrada para esta oferta.
                </div>
              )}
            </div>

            <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex justify-end flex-shrink-0">
              <Button
                onClick={() => setIsDrawerOpen(false)}
                className="bg-[#2246A7] hover:bg-[#1b3a8c] text-white text-xs rounded-none px-5"
              >
                Fechar Painel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PAINEL LATERAL (DRAWER) DE CONSULTA DE ROTA */}
      {isRouteDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-all">
          <div className="w-full max-w-2xl bg-white dark:bg-neutral-950 h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-300">
            <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-none bg-[#2246A7]" />
                <h3 className="text-sm font-black uppercase text-neutral-900 dark:text-neutral-100">Consulta de Rota: {routeDrawerTitle}</h3>
              </div>
              <button
                onClick={() => setIsRouteDrawerOpen(false)}
                className="p-1 rounded-none text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {routeDrawerLoading ? (
                <div className="flex flex-col items-center justify-center py-24 space-y-3">
                  <Loader2 className="animate-spin text-neutral-900 dark:text-neutral-100" size={32} />
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">Buscando configurações da rota no banco...</p>
                </div>
              ) : routeConfigData ? (
                <div className="space-y-6">
                  <div className="bg-neutral-50 dark:bg-neutral-900 p-4 rounded-none border border-neutral-200 dark:border-neutral-800 text-xs space-y-1.5 font-mono text-neutral-800 dark:text-neutral-200">
                    <p>
                      <b>ID Config:</b> {routeConfigData.id} | <b>Lookup ID:</b> {routeConfigData.lookup_id}
                    </p>
                    <p>
                      <b>Tipo:</b> {routeConfigData.config_type} ({routeConfigData.entity_type})
                    </p>
                    <p>
                      <b>URL:</b> {routeConfigData.page_url}
                    </p>
                    <p>
                      <b>Método:</b> {routeConfigData.integration_method}
                    </p>
                  </div>

                  {routeConfigData.page_configs && (
                    <PanelProduct
                      config={
                        typeof routeConfigData.page_configs === "string"
                          ? JSON.parse(routeConfigData.page_configs)
                          : routeConfigData.page_configs
                      }
                    />
                  )}

                  <div className="flex flex-col gap-4 my-4">
                    {routeConfigData.integration_details &&
                      Object.keys(routeConfigData.integration_details).length > 0 && (
                        <div className="bg-neutral-50 dark:bg-neutral-900 p-4 rounded-none border border-neutral-200 dark:border-neutral-800 text-xs overflow-hidden">
                          <h4 className="font-bold text-neutral-900 dark:text-neutral-100 mb-2 uppercase text-[10px] tracking-wide">
                            Integration Details
                          </h4>
                          <pre className="font-mono text-[9px] text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap break-all overflow-x-auto">
                            {JSON.stringify(routeConfigData.integration_details, null, 2)}
                          </pre>
                        </div>
                      )}
                    {routeConfigData.rules && Object.keys(routeConfigData.rules).length > 0 && (
                      <div className="bg-neutral-50 dark:bg-neutral-900 p-4 rounded-none border border-neutral-200 dark:border-neutral-800 text-xs overflow-hidden">
                        <h4 className="font-bold text-neutral-900 dark:text-neutral-100 mb-2 uppercase text-[10px] tracking-wide">
                          Rules / Installments
                        </h4>
                        <pre className="font-mono text-[9px] text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap break-all overflow-x-auto">
                          {JSON.stringify(routeConfigData.rules, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>

                  {routeConfigData.consent_configs && routeConfigData.consent_configs.length > 0 && (
                    <PanelConsents configs={routeConfigData.consent_configs} />
                  )}

                  {routeConfigData.page_faqs && routeConfigData.page_faqs.length > 0 && (
                    <PanelFAQ faqs={routeConfigData.page_faqs} isPrint={false} />
                  )}

                  {routeConfigData.page_configs?.footer && (
                    <div className="pt-2 break-inside-avoid">
                      <PanelFooter footer={routeConfigData.page_configs.footer} />
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-12 text-neutral-400 text-xs">
                  Configuração não encontrada para esta rota.
                </div>
              )}
            </div>

            <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex justify-end flex-shrink-0">
              <Button
                onClick={() => setIsRouteDrawerOpen(false)}
                className="bg-[#2246A7] hover:bg-[#1b3a8c] text-white text-xs rounded-none px-5"
              >
                Fechar Painel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PAINEL LATERAL (DRAWER) DE CÓDIGO DA CHAMADA (4 abas) */}
      {callGuide && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-all">
          <div className="w-full max-w-3xl bg-white dark:bg-neutral-950 h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-300">
            <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-none bg-[#2246A7]" />
                <h3 className="text-sm font-black uppercase text-neutral-900 dark:text-neutral-100">
                  Código da chamada: {callGuide.title}
                </h3>
              </div>
              <button
                onClick={() => setCallGuide(null)}
                className="p-1 rounded-none text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              >
                <X size={18} />
              </button>
            </div>

            {/* Abas */}
            <div className="flex border-b border-neutral-200 dark:border-neutral-800 flex-shrink-0 overflow-x-auto">
              {(
                [
                  ["how", "Como funciona"],
                  ["sandbox", "Como o Sandbox chama"],
                  ["superbid", "Como a Superbid deve chamar"],
                  ["tests", "Como testar"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setCallGuideTab(value)}
                  className={`px-4 py-3 text-xs font-bold whitespace-nowrap border-b-2 bg-transparent cursor-pointer ${
                    callGuideTab === value
                      ? "border-[#2246A7] text-neutral-900 dark:text-neutral-100"
                      : "border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* ABA: COMO FUNCIONA */}
              {callGuideTab === "how" && (
                <div className="space-y-3">
                  {callGuide.how.map((paragraph, index) => (
                    <p key={index} className="text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
                      {paragraph}
                    </p>
                  ))}
                </div>
              )}

              {/* ABAS: COMO O SANDBOX CHAMA / COMO A SUPERBID DEVE CHAMAR */}
              {(callGuideTab === "sandbox" || callGuideTab === "superbid") && (
                <>
                  {callGuideTab === "superbid" && callGuide.superbidNote && (
                    <p className="text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">{callGuide.superbidNote}</p>
                  )}
                  {callGuideTab === "superbid" && callGuide.superbid.length > 0 && (
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Endereço de produção: <code className="font-mono">{PRODUCTION_ORIGIN}</code>. Valores entre &lt; &gt; vêm do site da Superbid.
                    </p>
                  )}
                  {(callGuideTab === "sandbox" ? callGuide.sandbox : callGuide.superbid).map((section, index) => {
                    const copyKey = `${callGuideTab}-${index}`;
                    return (
                      <div key={copyKey} className="space-y-2">
                        <p className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{section.title}</p>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">{section.text}</p>
                        <pre className="overflow-x-auto bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-3 rounded-none font-mono text-[11px] text-neutral-900 dark:text-neutral-100 whitespace-pre">
                          {section.code}
                        </pre>
                        <button
                          type="button"
                          onClick={() => handleCopyCallCode(section.code, copyKey)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                        >
                          <Copy className="h-3 w-3 text-[#2246A7]" /> {copiedCodeKey === copyKey ? "Copiado" : "Copiar código"}
                        </button>
                        {section.fields && (
                          <table className="w-full text-[11px] border border-neutral-200 dark:border-neutral-800">
                            <thead>
                              <tr className="bg-neutral-50 dark:bg-neutral-900 text-left text-neutral-700 dark:text-neutral-300">
                                <th className="p-2 font-bold">Campo</th>
                                <th className="p-2 font-bold">Valor</th>
                                <th className="p-2 font-bold">O que é</th>
                              </tr>
                            </thead>
                            <tbody>
                              {Object.entries(section.fields).map(([name, value]) => (
                                <tr key={name} className="border-t border-neutral-200 dark:border-neutral-800 align-top">
                                  <td className="p-2 font-mono text-neutral-900 dark:text-neutral-100">{name}</td>
                                  <td className="p-2 font-mono text-neutral-700 dark:text-neutral-300 break-all">{value}</td>
                                  <td className="p-2 text-neutral-500 dark:text-neutral-400">{CALL_FIELD_HELP[name] || "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    );
                  })}
                </>
              )}

              {/* ABA: COMO TESTAR */}
              {callGuideTab === "tests" && (
                <div className="space-y-6">
                  {callGuide.tests.map((test, index) => {
                    const copyKey = `tests-${index}`;
                    return (
                      <div key={copyKey} className="space-y-2 border border-neutral-200 dark:border-neutral-800 p-4 rounded-none">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-none ${
                              test.kind === "feliz"
                                ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                                : "bg-neutral-200 text-neutral-800 dark:bg-neutral-700 dark:text-neutral-100"
                            }`}
                          >
                            {test.kind === "feliz" ? "Cenário feliz" : "Cenário de erro"}
                          </span>
                          <p className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{test.title}</p>
                        </div>
                        <ol className="list-decimal pl-5 space-y-1 text-xs text-neutral-700 dark:text-neutral-300">
                          {test.steps.map((step, stepIndex) => (
                            <li key={stepIndex}>{step}</li>
                          ))}
                        </ol>
                        {test.code && (
                          <>
                            <pre className="overflow-x-auto bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-3 rounded-none font-mono text-[11px] text-neutral-900 dark:text-neutral-100 whitespace-pre">
                              {test.code}
                            </pre>
                            <button
                              type="button"
                              onClick={() => handleCopyCallCode(test.code as string, copyKey)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 hover:underline bg-transparent border-none cursor-pointer p-0"
                            >
                              <Copy className="h-3 w-3 text-[#2246A7]" /> {copiedCodeKey === copyKey ? "Copiado" : "Copiar código"}
                            </button>
                          </>
                        )}
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          <b>Resultado esperado:</b> {test.expected}
                        </p>
                      </div>
                    );
                  })}

                  <div className="space-y-2">
                    <p className="text-xs font-bold text-neutral-900 dark:text-neutral-100">Problemas comuns</p>
                    <table className="w-full text-[11px] border border-neutral-200 dark:border-neutral-800">
                      <thead>
                        <tr className="bg-neutral-50 dark:bg-neutral-900 text-left text-neutral-700 dark:text-neutral-300">
                          <th className="p-2 font-bold">O que aparece</th>
                          <th className="p-2 font-bold">Causa</th>
                          <th className="p-2 font-bold">O que fazer</th>
                        </tr>
                      </thead>
                      <tbody>
                        {COMMON_PROBLEMS.map((problem) => (
                          <tr key={problem.what} className="border-t border-neutral-200 dark:border-neutral-800 align-top">
                            <td className="p-2 text-neutral-900 dark:text-neutral-100">{problem.what}</td>
                            <td className="p-2 text-neutral-600 dark:text-neutral-400">{problem.cause}</td>
                            <td className="p-2 text-neutral-600 dark:text-neutral-400">{problem.fix}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Segurança: não compartilhe endereços que contenham __lovable_token: eles dão acesso ao projeto em seu nome.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex justify-end flex-shrink-0">
              <Button
                onClick={() => setCallGuide(null)}
                className="bg-[#2246A7] hover:bg-[#1b3a8c] text-white text-xs rounded-none px-5"
              >
                Fechar Painel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PAINEL LATERAL (DRAWER) DE SIMULAÇÃO DE ERROS & CONSOLE AJAX */}
      {isErrorDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-all">
          <div className="w-full max-w-xl bg-white dark:bg-neutral-950 h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-300">
            <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-800 flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-none bg-[#2246A7]" />
                <h3 className="text-sm font-black uppercase text-neutral-900 dark:text-neutral-100">{errorDrawerConfig?.title || "Painel de Testes & Simulação de Erros"}</h3>
              </div>
              <button
                onClick={() => setIsErrorDrawerOpen(false)}
                className="p-1 rounded-none text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs text-neutral-700 dark:text-neutral-300">
              <div className="bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-4 rounded-none space-y-2">
                <h4 className="font-bold text-neutral-900 dark:text-neutral-100 uppercase text-[11px]">
                  Guia de Testes e Resiliência (Developer Guide)
                </h4>
                <p className="text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Este painel simula cenários de falha na borda (
                  <code className="bg-neutral-200 px-1 py-0.5 rounded-none text-neutral-900 dark:text-neutral-100">financial-gateway-gate</code>).
                  Você pode testar a resiliência disparando via <b>Fetch (AJAX)</b> para inspecionar o contrato de erro
                  JSON diretamente aqui na aba, via <b>Form POST (Nativo)</b> para validar o redirecionamento com
                  spinner de erro do front-end, ou via <b>Ponte /gate</b>, o mesmo caminho do botão da Superbid.
                  Todo erro do gate dispara o alerta de sistema por e-mail.
                </p>
              </div>

              {errorDrawerConfig?.type === "offer" ? (
                <div className="space-y-4">
                  <div className="border border-neutral-200 dark:border-neutral-800 p-4 rounded-none space-y-3 bg-white dark:bg-neutral-950 shadow-sm">
                    <h5 className="font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-none bg-[#2246A7]" /> 1. Simular Oferta Inválida (ID: 9999)
                    </h5>
                    <p className="text-neutral-500 dark:text-neutral-400">
                      Envia um ID inexistente para a API upstream da Superbid. A borda deve interceptar o erro e
                      disparar <code className="bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 px-1 py-0.5 rounded-none">OFFER_NOT_FOUND</code>.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <Button
                        onClick={() => executeErrorSimulation("fetch", "offer")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none bg-white dark:bg-neutral-950 text-xs border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 focus-visible:ring-neutral-900 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Fetch (JSON)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("form", "offer")}
                        disabled={simulating}
                        size="sm"
                        className="rounded-none text-xs bg-[#2246A7] hover:bg-[#1b3a8c] text-white w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Form (redireciona)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("ponte", "offer")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none text-xs bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Ponte /gate
                      </Button>
                    </div>
                  </div>

                  <div className="border border-neutral-200 dark:border-neutral-800 p-4 rounded-none space-y-3 bg-white dark:bg-neutral-950 shadow-sm">
                    <h5 className="font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-none bg-[#2246A7]" /> 2. Simular Token de Acesso Inválido / Expirado / Ausente
                    </h5>
                    <p className="text-neutral-500 dark:text-neutral-400">
                      Substitui o token ativo por uma credencial corrompida. A borda disparará o erro de sessão expirada
                      ou não autorizada (<code className="bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 px-1 py-0.5 rounded-none">SESSION_EXPIRED</code>).
                      "Ponte /gate sem token" envia a mesma chamada sem <code className="bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 px-1 py-0.5 rounded-none">auth_token</code>, como
                      a Superbid faria com a pessoa sem login lá (<code className="bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 px-1 py-0.5 rounded-none">UNAUTHORIZED</code>): login
                      e, depois dele, a simulação.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <Button
                        onClick={() => executeErrorSimulation("fetch", "token")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none bg-white dark:bg-neutral-950 text-xs border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 focus-visible:ring-neutral-900 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating ? <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" /> : null} Fetch (JSON)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("form", "token")}
                        disabled={simulating}
                        size="sm"
                        className="rounded-none text-xs bg-[#2246A7] hover:bg-[#1b3a8c] text-white w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Form (redireciona)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("ponte", "token")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none text-xs bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Ponte /gate
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("ponte", "notoken")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none text-xs bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 w-full h-9 whitespace-nowrap flex items-center justify-center"
                        title="Mesma chamada sem auth_token (pessoa sem login na Superbid)"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Ponte /gate sem token
                      </Button>
                    </div>
                  </div>
                </div>
              ) : errorDrawerConfig?.type === "direct" ? (
                <div className="space-y-4">
                  <div className="border border-neutral-200 dark:border-neutral-800 p-4 rounded-none space-y-3 bg-white dark:bg-neutral-950 shadow-sm">
                    <h5 className="font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-none bg-[#2246A7]" /> 1. Simular Produto Estrutural Inválido (ID: 999)
                    </h5>
                    <p className="text-neutral-500 dark:text-neutral-400">
                      Envia um ID de produto sem correspondência no orquestrador de rotas para testar a validação de
                      destino.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <Button
                        onClick={() => executeErrorSimulation("fetch", "product")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none bg-white dark:bg-neutral-950 text-xs border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 focus-visible:ring-neutral-900 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Fetch (JSON)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("form", "product")}
                        disabled={simulating}
                        size="sm"
                        className="rounded-none text-xs bg-[#2246A7] hover:bg-[#1b3a8c] text-white w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Form (redireciona)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("ponte", "product")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none text-xs bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Ponte /gate
                      </Button>
                    </div>
                  </div>

                  <div className="border border-neutral-200 dark:border-neutral-800 p-4 rounded-none space-y-3 bg-white dark:bg-neutral-950 shadow-sm">
                    <h5 className="font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-none bg-[#2246A7]" /> 2. Simular Token Inválido ou Ausente na Chamada Direta
                    </h5>
                    <p className="text-neutral-500 dark:text-neutral-400">
                      Valida o comportamento de segurança da borda ao receber requisições estruturais sem autenticação
                      válida. "Ponte /gate sem token" envia a chamada sem <code className="bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 px-1 py-0.5 rounded-none">auth_token</code>
                      (pessoa sem login na Superbid): login e, depois dele, o formulário do produto.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <Button
                        onClick={() => executeErrorSimulation("fetch", "token")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none bg-white dark:bg-neutral-950 text-xs border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 focus-visible:ring-neutral-900 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating ? <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" /> : null} Fetch (JSON)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("form", "token")}
                        disabled={simulating}
                        size="sm"
                        className="rounded-none text-xs bg-[#2246A7] hover:bg-[#1b3a8c] text-white w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Form (redireciona)
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("ponte", "token")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none text-xs bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 w-full h-9 whitespace-nowrap flex items-center justify-center"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Ponte /gate
                      </Button>
                      <Button
                        onClick={() => executeErrorSimulation("ponte", "notoken")}
                        disabled={simulating}
                        size="sm"
                        variant="outline"
                        className="rounded-none text-xs bg-white dark:bg-neutral-950 text-[#2246A7] border-[#2246A7] hover:bg-neutral-100 dark:hover:bg-neutral-800 w-full h-9 whitespace-nowrap flex items-center justify-center"
                        title="Mesma chamada sem auth_token (pessoa sem login na Superbid)"
                      >
                        {simulating && <Loader2 className="animate-spin h-3.5 w-3.5 mr-1" />}
                        Ponte /gate sem token
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* CONSOLE DE RETORNO DO FETCH (DEBUG DE BOTÕES AJAX) */}
              {simulationResult && (
                <div className="mt-4 p-4 rounded-none border border-neutral-800 bg-neutral-900 text-neutral-100 space-y-2 font-mono text-[11px]">
                  <div className="flex justify-between items-center border-b border-neutral-700 pb-2">
                    <span className="font-bold text-neutral-300">Retorno do Serviço (Fetch Debug):</span>
                    <span
                      className={`px-2 py-0.5 rounded-none border text-[10px] ${simulationResult.ok ? "bg-neutral-800 text-neutral-300 border-neutral-600" : "bg-neutral-800 text-neutral-400 border-neutral-600"}`}
                    >
                      HTTP Status: {simulationResult.status}
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap break-all overflow-x-auto text-[10px] text-neutral-300">
                    {JSON.stringify(simulationResult.data, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex justify-end flex-shrink-0">
              <Button
                onClick={() => setIsErrorDrawerOpen(false)}
                className="bg-[#2246A7] hover:bg-[#1b3a8c] text-white text-xs rounded-none px-5"
              >
                Fechar Painel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MOBILE NAVIGATION TAB BAR */}
      <div className="fixed bottom-0 left-0 w-full bg-white dark:bg-neutral-950 border-t border-neutral-200 dark:border-neutral-800 z-50 flex justify-around items-center pt-2 pb-4 md:hidden shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
        <a href={HOME_ROUTE} className="flex flex-col items-center justify-center text-neutral-900 dark:text-neutral-100 min-w-[70px] gap-1">
          <Home className="w-6 h-6 text-[#2246A7]" strokeWidth={1.5} />
          <span className="text-[10px] font-bold">Início</span>
        </a>

        <a href="/backoffice/sandbox" className="flex flex-col items-center justify-center text-neutral-900 dark:text-neutral-100 min-w-[70px] gap-1">
          <AppWindow className="w-6 h-6 text-[#2246A7]" strokeWidth={1.5} />
          <span className="text-[10px] font-bold">Sandbox</span>
        </a>

        {activeToken ? (
          <button
            onClick={handleSandboxLogout}
            disabled={loadingAction === "logout"}
            className={`flex flex-col items-center justify-center min-w-[70px] gap-1 transition-all ${loadingAction === "logout" ? "text-neutral-400" : "text-neutral-900 dark:text-neutral-100"}`}
          >
            {loadingAction === "logout" ? (
              <Loader2 className="w-6 h-6 animate-spin" strokeWidth={1.5} />
            ) : (
              <LogOut className="w-6 h-6 text-[#2246A7]" strokeWidth={1.5} />
            )}
            <span className="text-[10px] font-medium">{loadingAction === "logout" ? "Saindo..." : "Sair"}</span>
          </button>
        ) : (
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex flex-col items-center justify-center text-neutral-400 min-w-[70px] gap-1"
          >
            <LogIn className="w-6 h-6 text-[#2246A7]" strokeWidth={1.5} />
            <span className="text-[10px] font-medium">Entrar</span>
          </button>
        )}
      </div>
    </div>
  );
}

/** Sandbox com a sessão do cliente (a raiz não injeta o FinancialAuthProvider em /backoffice). */
function SandboxRoute() {
  return (
    <FinancialAuthProvider>
      <SandboxPage />
    </FinancialAuthProvider>
  );
}

export const Route = createLazyFileRoute("/backoffice/sandbox")({
  component: SandboxRoute,
});