/**
 * @fileoverview Ajuda do Sandbox — como o sistema funciona (documentação técnica)
 * @path src/routes/backoffice.sandbox_.help.lazy.tsx
 * @route /backoffice/sandbox/help (dentro do backoffice, só admin — ver backoffice.lazy.tsx)
 *
 * Página de consulta para quem mantém o sistema: rotas e telas, login e sessão, páginas sem
 * login (visita anônima), Edge Functions, gravação no banco, segredos, orquestrador e
 * parceiros, banco de dados e Screening (pré-seleção de lotes). A aba Segredos é o manual de
 * configuração: lista completa (Secrets, Vault e .env, com os espelhos) e o roteiro de um ambiente novo. As regras oficiais do repositório ficam no `AGENTS.md`.
 *
 * - Texto no padrão do app: frases curtas, nomes reais de arquivos, funções e tabelas.
 * - Visual: tons neutros e cantos retos (`rounded-none`), como o resto do backoffice.
 * - Abas em carrossel (`HelpTabsCarousel`): ícone em cima e nome embaixo; arrasta com o mouse ou o dedo, e as
 *   setas só aparecem quando há mais abas naquele lado. Mesmo funcionamento do `DragStrip` (DetailSheet da FlowCredi).
 * - "PDF" em cada bloco (`HelpCard`; ícone e texto, sem moldura de botão): imprime só aquele bloco, com todas as respostas abertas, o
 *   nome do app e a data. Mesmo `handlePrintSheet` de Simulações, Consultas e Rotas (iframe escondido; a
 *   pessoa salva como PDF na impressão do navegador). Bloco novo já nasce com ele.
 * - Conteúdo revisado em 05/12/2026 (inclui home e ofertas sem login, `public-gateway`,
 *   assinatura da visita anônima, simulação retomada depois do login e o módulo Screening). Em 16/12/2026:
 *   prévia da home enquanto os botões carregam, cabeçalho do celular (logo no alto que some ao rolar e
 *   barra embaixo), cliques que esperam a visita da página e volta do login para o destino do clique de
 *   navegação (VISIT) com a sessão vencida; link direto sem visita com login de outra aba pede o
 *   login com volta para a mesma página; localização "N/A" nas Edge Functions (o `cf-ipcountry` só
 *   chega ao banco). Em 17/12/2026: localização de volta pelo ipgeolocation.io,
 *   trava de envio dos e-mails e assinaturas internas. Em 23/12/2026: tela Origem
 *   (/backoffice/origin), tela Rate limit (/backoffice/rate-limit) e telas novas na log_access_event,
 *   PDF em cada bloco e abas em carrossel.
 *
 * @author César Ismael Pereira da Costa
 * @author Gemini Pro
 * @author Claude
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createLazyFileRoute } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  Database,
  FileDown,
  Filter,
  Globe,
  KeyRound,
  Layers,
  LifeBuoy,
  Lock,
  ServerCrash,
  ShieldCheck,
  TerminalSquare,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ThemeToggle } from "@/design-system/sbx-design-system-9f1c03/components/ThemeToggle";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createLazyFileRoute("/backoffice/sandbox_/help")({
  component: SandboxHelpPage,
});

// ============================================================================
// TIPOS E COMPONENTES DE APOIO
// ============================================================================

/** Uma pergunta da ajuda: resposta curta e, se precisar, a lista de detalhes. */
interface HelpItem {
  q: string;
  a: ReactNode;
  bullets?: ReactNode[];
}

/** Classe do trecho de código (nome de arquivo, função, tabela) dentro do texto. */
const codeBadge =
  "bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 px-1 py-0.5 rounded-none font-mono text-[10px]";

/** Trecho de código dentro do texto. */
function Code({ children }: { children: ReactNode }) {
  return <code className={codeBadge}>{children}</code>;
}

/** Resposta de uma pergunta, com a lista de detalhes: a mesma na tela e no PDF. */
function HelpAnswer({ item }: { item: HelpItem }) {
  return (
    <>
      <div className="mb-2 text-neutral-600 dark:text-neutral-400">{item.a}</div>
      {item.bullets && item.bullets.length > 0 && (
        <div className="space-y-2 mt-3">
          {item.bullets.map((bullet, idx) => (
            <div key={idx} className="flex gap-2 items-start">
              <span className="text-neutral-900 dark:text-neutral-100 font-bold mt-0.5">•</span>
              <span className="text-neutral-600 dark:text-neutral-400 flex-1">{bullet}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Lista de perguntas que abrem e fecham (várias abertas ao mesmo tempo). */
function HelpAccordion({ items }: { items: HelpItem[] }) {
  if (!items || items.length === 0) return null;

  return (
    <Accordion type="multiple" className="w-full space-y-3">
      {items.map((item, i) => (
        <AccordionItem
          key={i}
          value={`help-item-${i}`}
          className="border border-neutral-200 dark:border-neutral-800 rounded-none px-4 bg-white dark:bg-neutral-950 shadow-sm transition-all focus-within:border-neutral-900"
        >
          <AccordionTrigger className="text-left font-bold text-sm text-neutral-800 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors py-4 leading-snug">
            {item.q}
          </AccordionTrigger>
          <AccordionContent className="text-neutral-500 dark:text-neutral-400 text-xs leading-relaxed pb-4 border-t border-neutral-200 dark:border-neutral-800 pt-3">
            <HelpAnswer item={item} />
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

/** Conteúdo do PDF de um bloco: nome do app, título, data e todas as respostas abertas. */
function HelpPrintSheet({ title, description, items, printedAt }: HelpCardProps & { printedAt: string }) {
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-6 border-b border-neutral-200 pb-4 mb-4">
        <div>
          <span className="text-xs font-semibold text-neutral-900 uppercase">Wallet SBX Serviços Financeiros</span>
          <h1 className="text-2xl font-bold text-neutral-950">{title}</h1>
          <p className="text-xs text-neutral-500 mt-1">{description}</p>
        </div>
        <div className="shrink-0 text-right text-xs text-neutral-500">
          Ajuda do Sandbox
          <br />
          {printedAt}
        </div>
      </div>
      {items.map((item, i) => (
        <div key={i} className="border-b border-neutral-200 pb-4 text-xs leading-relaxed">
          <h2 className="text-sm font-bold text-neutral-900 mb-2 break-after-avoid">{item.q}</h2>
          <HelpAnswer item={item} />
        </div>
      ))}
    </div>
  );
}

interface HelpCardProps {
  title: string;
  description: ReactNode;
  items: HelpItem[];
}

/** Card de um assunto: título, "PDF" no canto, uma linha de resumo e as perguntas. */
function HelpCard({ title, description, items }: HelpCardProps) {
  const printRef = useRef<HTMLDivElement>(null);
  /** Data do PDF. Só tem valor durante o clique: fora dele, o conteúdo do PDF não fica na página. */
  const [printedAt, setPrintedAt] = useState<string | null>(null);

  const handlePrintSheet = () => {
    flushSync(() => setPrintedAt(new Date().toLocaleDateString("pt-BR")));
    const reportHTML = printRef.current?.innerHTML;
    setPrintedAt(null);
    if (!reportHTML) return;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed"; iframe.style.right = "0"; iframe.style.bottom = "0"; iframe.style.width = "0"; iframe.style.height = "0"; iframe.style.border = "0";
    document.body.appendChild(iframe);
    const iframeDoc = iframe.contentWindow?.document;
    if (!iframeDoc) { document.body.removeChild(iframe); return; }
    iframeDoc.open();
    iframeDoc.write(`<!DOCTYPE html><html lang="pt-BR"><head>${document.head.innerHTML}<style>@page { margin: 15mm; } body { background-color: white !important; color: #0f172a !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }</style></head><body>${reportHTML}</body></html>`);
    iframeDoc.close();
    setTimeout(() => { if (iframe.contentWindow) { iframe.contentWindow.focus(); iframe.contentWindow.print(); } setTimeout(() => { document.body.removeChild(iframe); }, 1000); }, 500);
  };

  return (
    <Card className="border-neutral-200 dark:border-neutral-800 shadow-sm rounded-none">
      <CardHeader className="bg-white dark:bg-neutral-950 rounded-none border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <div className="flex items-start justify-between gap-4">
          <CardTitle className="text-lg text-neutral-800 dark:text-neutral-200">{title}</CardTitle>
          <button type="button" onClick={handlePrintSheet} aria-label={`PDF: ${title}`} className="shrink-0 flex items-center gap-1.5 py-1 text-xs font-medium text-[#2246A7] hover:opacity-70 transition-opacity"><FileDown className="h-4 w-4 shrink-0" /> PDF</button>
        </div>
        <CardDescription className="text-neutral-500 dark:text-neutral-400">{description}</CardDescription>
      </CardHeader>
      <CardContent className="pt-6 bg-neutral-50 dark:bg-neutral-900">
        <HelpAccordion items={items} />
      </CardContent>
      {printedAt && (
        <div className="hidden">
          <div ref={printRef}>
            <HelpPrintSheet title={title} description={description} items={items} printedAt={printedAt} />
          </div>
        </div>
      )}
    </Card>
  );
}

// ============================================================================
// ABAS
// ============================================================================

/** Abas da ajuda, na ordem do menu. */
const TABS = [
  { value: "frontend", label: "Telas e rotas", icon: Layers },
  { value: "auth", label: "Login e sessão", icon: KeyRound },
  { value: "public", label: "Páginas sem login", icon: Globe },
  { value: "edge", label: "Edge Functions", icon: ServerCrash },
  { value: "data", label: "Gravação e proteção dos dados", icon: Lock },
  { value: "secrets", label: "Segredos", icon: ShieldCheck },
  { value: "orchestrator", label: "Orquestrador e parceiros", icon: TerminalSquare },
  { value: "database", label: "Banco de dados", icon: Database },
  { value: "screening", label: "Screening", icon: Filter },
] as const;

type TabValue = (typeof TABS)[number]["value"];

/** Classe dos botões das abas: ícone em cima, nome embaixo. */
const tabTriggerClass =
  "shrink-0 w-36 h-20 flex-col gap-2 whitespace-normal text-center leading-tight rounded-none px-2 font-semibold text-xs cursor-[inherit] data-[state=active]:bg-neutral-100 data-[state=active]:text-neutral-900";

/** Classe das setas do carrossel (como as do DragStrip, no DetailSheet da FlowCredi). */
const tabArrowClass =
  "absolute top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full bg-[#2246A7]/70 backdrop-blur-sm text-white shadow-md flex items-center justify-center hover:bg-[#2246A7]/90 transition-colors";

/** Menu das abas em carrossel: arrasta com o mouse ou o dedo, sem barra de rolagem, com setas nas pontas. */
function HelpTabsCarousel({ onSelect }: { onSelect: (value: TabValue) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, moved: false, startX: 0, startLeft: 0 });
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 2);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [update]);

  const scrollByPage = (direction: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  };

  // Arrastar com o mouse (no toque o navegador já rola sozinho)
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || !ref.current) return;
    drag.current = { active: true, moved: false, startX: e.clientX, startLeft: ref.current.scrollLeft };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d.active || !ref.current) return;
    const dx = e.clientX - d.startX;
    if (Math.abs(dx) > 4) d.moved = true;
    ref.current.scrollLeft = d.startLeft - dx;
  };
  const endDrag = () => {
    drag.current.active = false;
  };
  // Depois de arrastar, o clique não troca de aba
  const onClickCapture = (e: MouseEvent) => {
    if (!drag.current.moved) return;
    e.stopPropagation();
    e.preventDefault();
    drag.current.moved = false;
  };

  // Com mais abas do que cabe na tela, as setas ganham espaço próprio e não cobrem os nomes
  const hasArrows = canLeft || canRight;

  return (
    <div className={`relative bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 shadow-sm ${hasArrows ? "px-10" : ""}`}>
      <div
        ref={ref}
        onScroll={update}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onClickCapture={onClickCapture}
        className="overflow-x-auto select-none cursor-grab active:cursor-grabbing scrollbar-none"
      >
        <TabsList className="w-max min-w-full h-auto flex justify-start gap-1 bg-transparent p-1 rounded-none">
          {TABS.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              // A aba troca no clique, e não ao apertar o mouse: senão, arrastar trocaria de aba
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                onSelect(value);
                e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
              }}
              className={tabTriggerClass}
            >
              <Icon className="w-5 h-5 shrink-0" /> {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {canLeft && (
        <button type="button" aria-label="Abas anteriores" onClick={() => scrollByPage(-1)} className={`${tabArrowClass} left-1`}>
          <ChevronLeft className="h-4 w-4" strokeWidth={2.5} />
        </button>
      )}
      {canRight && (
        <button type="button" aria-label="Próximas abas" onClick={() => scrollByPage(1)} className={`${tabArrowClass} right-1`}>
          <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}

/** Classe do conteúdo de cada aba. */
const tabContentClass = "space-y-6 animate-in fade-in duration-300";

// ============================================================================
// PÁGINA
// ============================================================================

function SandboxHelpPage() {
  const [tab, setTab] = useState<TabValue>("frontend");

  return (
    <div className="bg-neutral-50 dark:bg-neutral-900 min-h-screen pt-12 pb-24 px-6 md:px-12">
      <div className="max-w-6xl mx-auto space-y-6 font-sans">
        {/* CABEÇALHO */}
        <div className="flex justify-end">
          <ThemeToggle />
        </div>
        <div className="flex flex-col gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-6">
          <h1 className="text-3xl font-black tracking-tight text-neutral-900 dark:text-neutral-100 flex items-center gap-3">
            <LifeBuoy className="h-8 w-8 text-[#2246A7]" />
            Como o sistema funciona
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
            Guia técnico da Wallet SBX Serviços Financeiros: telas, login, páginas abertas sem login, Edge Functions,
            gravação no banco, segredos, orquestrador e parceiros.
          </p>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
            As regras oficiais do repositório (padrões de código, segurança, migrations, telas) estão no{" "}
            <Code>AGENTS.md</Code>, na raiz. Esta página foi revisada em 05/12/2026.
          </p>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-4xl leading-relaxed">
            O PDF no canto de cada bloco abre a impressão só daquele bloco, com todas as respostas abertas: escolha
            "Salvar como PDF".
          </p>
        </div>

        {/* MENU DAS ABAS */}
        <Tabs value={tab} onValueChange={(value) => setTab(value as TabValue)} className="flex flex-col w-full">
          <HelpTabsCarousel onSelect={setTab} />

          <div className="mt-4">
            {/* ================================================================ */}
            {/* TELAS E ROTAS                                                    */}
            {/* ================================================================ */}
            <TabsContent value="frontend" className={tabContentClass}>
              <HelpCard
                title="Rotas e telas"
                description="Onde fica cada tela e como o projeto está organizado."
                items={[
                  {
                    q: "Como as telas são organizadas?",
                    a: <>Cada tela é um arquivo em <Code>src/routes/</Code> (TanStack Router). O arquivo <Code>x.lazy.tsx</Code> tem a tela, carregada só quando é aberta; o <Code>x.tsx</Code>, quando existe, tem só o título e a descrição da aba (SEO).</>,
                    bullets: [
                      <><b>Hub do cliente:</b> home <Code>/produtos</Code> e lista de ofertas <Code>/produtos/ofertas</Code> (<Code>produtos.*.lazy.tsx</Code>), dentro do layout <Code>produtos.lazy.tsx</Code>. As duas abrem sem login (aba "Páginas sem login").</>,
                      <><b>Conta SBX Pay:</b> <Code>/sbxpay</Code>, página pública que explica a conta.</>,
                      <><b>Jornadas:</b> <Code>emprestimos.*</Code> (Home Equity, Car Equity), <Code>financiamentos.*</Code> (Imóveis, Veículos, Simulação), <Code>parcelamento.*</Code> (Cartão) e <Code>seguros.*</Code> (Seguro Auto). Estas exigem login.</>,
                      <><b>Login do cliente:</b> <Code>/accounts/signin</Code>.</>,
                      <><b>Backoffice:</b> <Code>backoffice.*.lazy.tsx</Code> (alertas, auditoria, configurações, domínios, origem, rate limit, relatórios, rotas, simulações, usuários).</>,
                      <><b>Sandbox e esta ajuda:</b> <Code>/backoffice/sandbox</Code> e <Code>/backoffice/sandbox/help</Code>, só para admin do backoffice. Abrem em nova aba pelo menu Configuração.</>,
                      <>O arquivo <Code>src/routeTree.gen.ts</Code> é gerado pelo <Code>npm run dev</Code>; rota nova ou apagada só aparece depois dele.</>,
                    ],
                  },
                  {
                    q: "Onde ficam os componentes e a lógica das jornadas?",
                    a: <>Em <Code>src/features/financial-hub/</Code>:</>,
                    bullets: [
                      <><b>Layout:</b> <Code>PanelHeader.tsx</Code> (cabeçalho: logo que leva à home, "Voltar" opcional, sol/lua, avatar com Início, Backoffice e Sair; sem login, "Entrar" e "ou abrir conta"), <Code>PanelFAQ.tsx</Code>, <Code>PanelFooter.tsx</Code>, <Code>DynamicConsents.tsx</Code>, <Code>ButtonWhatsApp.tsx</Code>.</>,
                      <><b>Cabeçalho no celular (abaixo de 768px):</b> como no app da Superbid. No alto, só a logo da Wallet, fixa: some ao rolar para baixo e volta ao rolar para cima. O estado vai para <Code>{'<html data-mobile-logo="shown|hidden">'}</Code>, para barras fixas das páginas acompanharem (ex.: Filtrar/Ordenar nas ofertas). Embaixo, barra fixa: Início (casa), Voltar (com <Code>backTo</Code>) ou a lista das seções (com <Code>links</Code>, rótulo <Code>linksLabel</Code>; na home, "Produtos"), Tema e Entrar ou Conta (menu do avatar). O 2º espaço fica reservado para os itens não mudarem de lugar quando os links chegam depois.</>,
                      <><b>Clique antes da visita:</b> logo, Início, Voltar e Entrar esperam a visita da página (<Code>visit_id</Code> na URL) por até 5s (<Code>waitForPageVisit</Code>), com os cliques bloqueados. Um toque logo ao abrir a página não cria uma segunda visita, solta.</>,
                      <><b>Passos das jornadas:</b> cada produto tem seus passos (ex.: Car Equity, <Code>Step1Vehicle.tsx</Code> a <Code>Step6Confirm.tsx</Code>), montados pelo <Code>WizardEngine.tsx</Code>, que na troca de passo volta ao topo e foca o primeiro campo.</>,
                      <><b>Estado e navegação:</b> hooks <Code>useOrchestrator.ts</Code>, <Code>useNavigation.ts</Code>, <Code>useOrchestratorHistorySync.ts</Code> (botão voltar do navegador) e <Code>useHandoffRedeem.ts</Code>.</>,
                      <><b>Chamadas ao servidor:</b> <Code>core/services/gateway.ts</Code> (orquestrador, configurações e <Code>public-gateway</Code>) e <Code>src/services/offer.ts</Code> (lotes).</>,
                      <><b>Cards de lote:</b> <Code>CardOfferV.tsx</Code>; sem login, o botão de simular mostra um cadeado no lugar da seta (prop <Code>requiresLogin</Code>).</>,
                    ],
                  },
                  {
                    q: "Como funciona a lista de ofertas?",
                    a: <>Tela <Code>produtos.ofertas.lazy.tsx</Code>, aberta com <Code>?flow=</Code> (Carros, Caminhões, Imóveis, Cartão):</>,
                    bullets: [
                      <>Os lotes vêm de <Code>fetchOffersQuery</Code>: com login, pela <Code>sbx-offer-query</Code>; sem login, pela <Code>public-gateway</Code> (<Code>action=offers</Code>), com a mesma consulta (<Code>_shared/offer-query.ts</Code>).</>,
                      <><b>Veículos</b> (<Code>flow=Veículos</Code> ou <Code>Veiculos</Code>): mostra a escolha entre Carros e Caminhões. Abre em Carros; se Carros não tiver lotes, abre em Caminhões. A opção sem lotes fica desabilitada com "Aguarde novos lotes" (as quantidades são lidas com <Code>pageSize=1</Code>).</>,
                      <>Imóveis: a faixa de valor financiável (config do produto) só é lida com login; sem login, os cards ficam sem essa marcação e o servidor continua validando a faixa.</>,
                      <>"Simular" sem login leva ao login e, depois dele, a simulação do lote abre sozinha (aba "Páginas sem login").</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Sandbox"
                description="Tela de testes do backoffice: entra com um login da Superbid e abre as jornadas como um cliente."
                items={[
                  {
                    q: "Quem pode abrir o Sandbox?",
                    a: <>Só admin do backoffice:</>,
                    bullets: [
                      <>Sem login do backoffice, vai para <Code>/backoffice/login</Code>; usuário do backoffice que não é admin volta para <Code>/backoffice</Code>.</>,
                      <>A tela (e o login da Superbid de teste) só aparece depois dessas duas checagens, feitas em <Code>backoffice.lazy.tsx</Code>.</>,
                      <>O Sandbox não tem função própria no servidor: ele faz as mesmas chamadas que um cliente faz pelo site.</>,
                    ],
                  },
                  {
                    q: "Como o Sandbox abre a home?",
                    a: <>No card "Serviços Financeiros SBX":</>,
                    bullets: [
                      <><b>Ir para produtos (form):</b> envia o token da Superbid para a <Code>financial-gateway-gate</Code> num formulário (como a Superbid faz) e abre a home já logado.</>,
                      <><b>Ir para produtos (fetch - debug):</b> a mesma chamada, mas mostra a resposta da função na tela em vez de navegar.</>,
                      <><b>Ir para produtos (sem login):</b> abre <Code>/produtos</Code> numa aba nova, sem sessão, com as UTMs do Sandbox. Serve para testar a home pública, a visita anônima e o login a partir dela.</>,
                      <><b>Ir para produtos (ponte /gate sem token):</b> posta na ponte <Code>/gate</Code> sem <Code>auth_token</Code>, como a Superbid faria com a pessoa sem login lá. A ponte abre a home sem login, com as UTMs do Sandbox, sem chamar a <Code>financial-gateway-gate</Code>. Os banners têm o mesmo link ("Ponte /gate sem token"), e o "simular erro" das ofertas e dos produtos diretos tem o botão "Ponte /gate sem token" (login e, depois dele, a simulação ou o formulário).</>,
                    ],
                  },
                  {
                    q: "Para que serve a prateleira de banners?",
                    a: <>No fim do Sandbox, "Banners da Wallet SBX nos sites da SBX" mostra os banners da Wallet e a chamada certa de cada um (lista <Code>SBX_BANNERS</Code>):</>,
                    bullets: [
                      <>Banner da Wallet (largura toda): home <Code>/produtos</Code>. "Financie seu veículo": <Code>/produtos/ofertas?flow=Veículos</Code>. Cartão: <Code>/produtos/ofertas?flow=Cartão</Code>.</>,
                      <>UTMs: <Code>utm_source=superbid</Code>, <Code>utm_medium=banner</Code> e <Code>utm_campaign</Code> por banner (<Code>wallet_home</Code>, <Code>wallet_veiculos</Code>, <Code>wallet_cartao</Code>).</>,
                      <>Clicar na imagem ou em "Abrir sem login": aba nova, como um visitante vindo do banner. "Abrir logado": pela ponte do app (<Code>/gate</Code>, como a Superbid), com o mesmo destino e UTMs; a ponte aceita o destino de página (<Code>target_url</Code>), só caminho interno do app. "Copiar link": a URL de produção que deveria ir no site.</>,
                      <>"Ver código" abre o painel "Código da chamada": o link do banner (visitante sem login) e o formulário da ponte <Code>/gate</Code> (pessoa já logada na Superbid, com o token de acesso no corpo, nunca na URL).</>,
                      <>Nas ofertas, "ver código" embaixo de cada botão (Form, Nova Aba, Ponte /gate, Debug) abre o mesmo painel, com o que o botão faz, para onde vai (Edge Function no Supabase ou ponte <Code>/gate</Code>) e o código com os valores reais da oferta. O token aparece sempre como texto de exemplo.</>,
                      <>Todo botão do Sandbox tem "ver código" (cards da home, Seguros e Car Equity, consulta de oferta, login e perfil, ofertas e banners). O painel tem 4 abas, montadas em <Code>src/lib/sandbox-call-guides.ts</Code>: <b>Como funciona</b> (formulário, fetch ou ponte <Code>/gate</Code>, e os erros); <b>Como o Sandbox chama</b> (código e tabela de campos, inclusive UTMs); <b>Como a Superbid deve chamar</b> (código para o site, com os campos de lá: botão "Simular" da oferta, banners e produtos diretos, no endereço de produção); <b>Como testar</b> (cenários felizes e de erro, com código de Console pronto, como no manual de homologação, e a tabela de problemas comuns).</>,
                      <>Hoje, no site da Superbid, esses banners levam à busca da própria Superbid ou ao Exchange, e não à Wallet.</>,
                      <>Imagens em <Code>public/assets/banners/</Code>.</>,
                    ],
                  },
                  {
                    q: "O que acontece quando a sessão de teste vence?",
                    a: <>A rotina <Code>checkAndHandleSessionError</Code> trata a resposta:</>,
                    bullets: [
                      <>Com <Code>SESSION_EXPIRED</Code> ou 401, <Code>handleExpiredSession()</Code> limpa a sessão da aba e mostra de novo o login do próprio Sandbox, sem sair do backoffice.</>,
                      <>A sessão de teste fica só no <Code>sessionStorage</Code> da aba do Sandbox; o login do backoffice continua valendo nas outras abas.</>,
                      <>Ao voltar para a aba (<Code>visibilitychange</Code>/<Code>pageshow</Code>), a tela confere se o token já venceu.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            {/* ================================================================ */}
            {/* LOGIN E SESSÃO                                                   */}
            {/* ================================================================ */}
            <TabsContent value="auth" className={tabContentClass}>
              <HelpCard
                title="Login do cliente e sessão"
                description="O sistema não guarda sessão em tabela: o token assinado é a prova de que a pessoa entrou."
                items={[
                  {
                    q: "Como funciona o login do cliente, do começo ao fim?",
                    a: <>Do formulário até cada chamada seguinte:</>,
                    bullets: [
                      <><b>1. Login na Superbid:</b> a <Code>sbx-auth</Code> envia usuário e senha ao OAuth da Superbid (<Code>/account/oauth/token</Code>). O token que volta é da Superbid e só prova que o login bateu.</>,
                      <><b>2. Nosso token de sessão:</b> a função monta o perfil e chama <Code>generateSessionToken()</Code> (<Code>_shared/jwt.ts</Code>), que assina com HS256 e o segredo <Code>SIGNING_SECRET</Code> os dados <Code>{"{ typ: 'session', environment, userId, userName, login, backofficeAccess? }"}</Code>. Vale 2 horas (<Code>7200s</Code>).</>,
                      <><b>3. Ambiente lacrado:</b> o <Code>environment</Code> (staging ou production) vai dentro da assinatura. Mudar o ambiente por fora invalida o token.</>,
                      <><b>4. Onde o token fica:</b> em produção, quando site e API estão no mesmo domínio (<Code>isSameSite()</Code> em <Code>src/services/session.ts</Code>), vai num cookie <b>HttpOnly</b>, que o JavaScript não lê. Fora disso (dev, preview do Lovable), fica no <Code>sessionStorage</Code> da aba e vai no header <Code>x-session-token</Code>.</>,
                      <><b>5. Conferência em cada chamada:</b> <Code>_shared/auth.ts</Code> lê o token (<Code>x-session-token</Code>, depois <Code>Authorization: Bearer</Code>, depois o cookie) e <Code>verifySessionToken()</Code> confere a assinatura e a validade em memória, sem consultar o banco.</>,
                      <><b>Chave pública não é sessão:</b> toda chamada leva a chave pública do projeto em <Code>Authorization</Code>. A <Code>_shared/auth.ts</Code> a reconhece (JWT com <Code>role: "anon"</Code> ou chave <Code>sb_publishable_</Code>) e ignora. Sem sessão, a resposta é <Code>UNAUTHORIZED</Code> (sem login), não <Code>SESSION_EXPIRED</Code>.</>,
                      <>A antiga tabela <Code>session_tokens</Code> não existe mais; o tipo dela em <Code>src/integrations/supabase/types.ts</Code> é só resto de geração antiga.</>,
                    ],
                  },
                  {
                    q: "O que acontece quando a sessão vence ou a pessoa não está logada?",
                    a: <>Quem trata é <Code>_shared/session-guard.ts</Code>, chamado pelo <Code>withSecurity</Code> antes da função rodar:</>,
                    bullets: [
                      <>Responde 401 com <Code>fallback_url</Code>: a URL do login com o destino assinado (<Code>handoff_token</Code>), que leva a visita, o update, a página de volta e a origem. O token é assinado com <Code>signSigninParameters</Code> (<Code>_shared/s2s.ts</Code>) e vale 15 minutos.</>,
                      <>Sessão vencida (<Code>SESSION_EXPIRED</Code>): a URL leva também <Code>reason=session_expired</Code> e o login mostra "Sua sessão expirou". Sem login (<Code>UNAUTHORIZED</Code>): o login abre sem esse aviso.</>,
                      <>No login, a <Code>sbx-auth</Code> lê o destino assinado e volta exatamente para onde a pessoa estava (detalhes na aba "Páginas sem login").</>,
                      <><b>Clique de navegação (<Code>VISIT</Code>):</b> botões de ofertas e da conta na home, logo, Início, Voltar e o "voltar" do navegador. A página de volta é o destino do clique (<Code>target_url</Code>), não a página de onde a pessoa clicou: com a sessão vencida, quem clicou em "Ver carros financiados" na home entra de novo e cai nas ofertas de carros. Só vale para caminho interno de outra página; com o mesmo caminho (ex.: a abertura da home), fica a origem, com a URL completa (ex.: <Code>?secao=</Code>).</>,
                      <><b>Ação pedida (<Code>CONSULT</Code>):</b> "Simular" e botões com cadeado. O destino leva a ação, e a <Code>sbx-auth</Code> a refaz depois do login: a pessoa vai direto para a simulação ou o formulário.</>,
                      <><b>Link direto sem visita, já logado:</b> página aberta sem <Code>visit_id</Code> na URL (link colado, favorito) com o login de outra aba. Só o login cria visita nova, então o orquestrador responde <Code>PROFILE_UNAVAILABLE</Code>. A tela pede o login com o destino assinado da própria página (<Code>callPublicSignin</Code>, o mesmo do "Entrar"), apaga a sessão e abre o login; depois dele, a pessoa volta para a página que abriu. Vale para as páginas de <Code>/produtos</Code> e, desde 17/12/2026, para a <Code>/sbxpay</Code>, que segue o mesmo caminho (antes, logada e sem visita, não gravava nada e o logo, o "Início" e o "Voltar" esperavam 5 s). Qualquer outro erro do orquestrador nessa hora também apaga a sessão e abre o login, nas duas. Atualizar (F5) uma página que já tem <Code>visit_id</Code> mantém o login. No modo de desenvolvimento (o <Code>preview--</Code> do Lovable e o DEV) o React roda a abertura da tela duas vezes; desde 17/12/2026 a <Code>/produtos</Code> trata o <Code>PROFILE_UNAVAILABLE</Code> da rodada descartada (antes a tela ficava logada, sem visita, e os cliques não funcionavam). Teste que precisa valer como produção: usar o site publicado, sem <Code>preview--</Code>.</>,
                    ],
                  },
                  {
                    q: "Existem outros tokens além do de sessão?",
                    a: <>Sim, todos curtos e com uso restrito:</>,
                    bullets: [
                      <><b>Token de troca entre domínios:</b> <Code>generateExchangeToken()</Code> (<Code>typ: "exchange"</Code>, 60 segundos) leva a pessoa da ponte para o site. Vai no fragmento da URL (<Code>#xt=</Code>), que não chega ao servidor nem aos logs, e é resgatado por <Code>useHandoffRedeem.ts</Code>. Leva o hash do navegador (<Code>uah</Code>): aberto em outro navegador, é recusado (<Code>EXCHANGE_HIJACK_DETECTED</Code>).</>,
                      <><b>Perfil assinado entre funções:</b> depois do login, a <Code>sbx-auth</Code> assina o perfil com <Code>signS2SEntity()</Code> (1 minuto) e manda para o orquestrador (<Code>s2s_signed_entity</Code>), que confere com <Code>verifyS2SEntity()</Code> e <Code>assertS2SEntity()</Code>.</>,
                      <><b>Destino do login:</b> o <Code>handoff_token</Code> (15 minutos), descrito na pergunta anterior.</>,
                      <><b>Assinatura da visita anônima:</b> <Code>visit_sig</Code> (aba "Páginas sem login").</>,
                      <><Code>_shared/s2s.ts</Code> não sobe sem <Code>SIGNING_SECRET</Code>: prefere derrubar a função a assinar sem segredo.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Login do backoffice"
                description="Separado do login do cliente: é o Google Workspace, pelo Supabase Auth."
                items={[
                  {
                    q: "Como um funcionário entra no backoffice?",
                    a: <>Em três etapas, em <Code>src/integrations/auth/AuthContext.tsx</Code>:</>,
                    bullets: [
                      <><b>1. Google:</b> <Code>signInWithGoogle()</Code> chama <Code>supabase.auth.signInWithOAuth({"{ provider: 'google' }"})</Code>. Quem guarda a sessão é o Supabase Auth.</>,
                      <><b>2. Autorização:</b> <Code>validateUserAccess()</Code> chama a RPC <Code>get_backoffice_session()</Code>, que lê o e-mail do próprio token (<Code>auth.jwt()</Code>), busca em <Code>backoffice_users</Code> e devolve o perfil (cargo, parceiros e produtos) ou o erro (<Code>user_does_not_exist</Code>/<Code>user_inactive</Code>).</>,
                      <><b>3. Sem acesso direto à tabela:</b> a tela nunca lê <Code>backoffice_users</Code> direto; só pela RPC.</>,
                      <>E-mail do Google que não está (ou está inativo) em <Code>backoffice_users</Code> é deslogado e vê a mensagem de erro.</>,
                    ],
                  },
                  {
                    q: "Por que a validação não se repete a cada troca de tela?",
                    a: <>O <Code>AuthProvider</Code> é montado uma vez no layout <Code>backoffice.lazy.tsx</Code>; trocar de tela troca só o conteúdo interno. Além disso:</>,
                    bullets: [
                      <><Code>sessionStorage['auth_validated_once']</Code> marca que a aba já validou.</>,
                      <><Code>backofficeUserRef</Code>: se o e-mail é o mesmo e a aba já validou, só atualiza o token renovado.</>,
                      <>A tela de carregamento só aparece na primeira validação; ao voltar para a aba, a tela continua montada.</>,
                      <>É isso que separa, na auditoria, um <Code>login</Code> de um <Code>refresh</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a auditoria de acesso?",
                    a: <>Cada evento vira uma linha em <Code>login_history</Code>, pela RPC <Code>log_access_event</Code>:</>,
                    bullets: [
                      <><b>Login e refresh</b> (com sucesso ou não): em <Code>validateUserAccess()</Code>, uma vez por validação.</>,
                      <><b>Logout:</b> em <Code>signOut()</Code>, antes de encerrar a sessão.</>,
                      <><b>Troca de tela</b> (<Code>page_view</Code>): efeito próprio em <Code>backoffice.lazy.tsx</Code>, ligado só ao endereço da tela, que chama <Code>logLoginHistoryEvent()</Code> (<Code>src/lib/login-history.ts</Code>). Ignora <Code>/backoffice/login</Code> e não registra a mesma tela duas vezes.</>,
                      <>A RPC identifica a pessoa por <Code>auth.email()</Code>; a tela nunca manda e-mail.</>,
                      <>Detalhes (eventos aceitos, limite de chamadas, aparelho e sistema) na aba "Banco de dados".</>,
                    ],
                  },
                  {
                    q: "Que cuidado ter com supabase.rpc(...)?",
                    a: <><Code>supabase.rpc(...)</Code> devolve um objeto que só tem <Code>.then()</Code>, não uma Promise completa. Chamar <Code>.catch()</Code> nele quebra na hora e já travou o backoffice em carregamento infinito.</>,
                    bullets: [
                      <>Use <Code>{"supabase.rpc(...).then(({ error }) => { if (error) console.error(error); })"}</Code>.</>,
                      <><Code>supabase.functions.invoke(...)</Code> e <Code>fetch()</Code> devolvem Promise de verdade e aceitam <Code>.catch()</Code>.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Link do backoffice no hub"
                description="Como um funcionário vê o link Backoffice no menu do avatar."
                items={[
                  {
                    q: "Como o link aparece?",
                    a: <>O admin cadastra o login da Superbid do funcionário em Backoffice › Usuários (<Code>backoffice_users.sbx_login</Code>). No login do hub:</>,
                    bullets: [
                      <>As funções que emitem a sessão (<Code>sbx-auth</Code>, <Code>sbx-auth-exchange</Code>, <Code>financial-gateway-gate</Code>) chamam <Code>hasBackofficeAccess(login)</Code> (<Code>_shared/backoffice-access.ts</Code>).</>,
                      <>Ela usa a função do banco <Code>has_backoffice_access(login)</Code>, que devolve só sim ou não para usuário ativo.</>,
                      <>Com sim, o token leva <Code>backofficeAccess: true</Code> e o <Code>PanelHeader</Code> mostra o link.</>,
                      <>A marca não dá acesso a nada: o backoffice continua exigindo o login próprio. Mudança no cadastro vale no próximo login.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            {/* ================================================================ */}
            {/* PÁGINAS SEM LOGIN                                                */}
            {/* ================================================================ */}
            <TabsContent value="public" className={tabContentClass}>
              <HelpCard
                title="Home, ofertas e /sbxpay sem login"
                description="A pessoa navega sem entrar; o login só é pedido quando ela escolhe um produto ou simula."
                items={[
                  {
                    q: "O que abre sem login?",
                    a: <>A home <Code>/produtos</Code>, a lista <Code>/produtos/ofertas</Code> e a página <Code>/sbxpay</Code>. As jornadas (formulários de simulação) continuam exigindo login.</>,
                    bullets: [
                      <>O layout <Code>produtos.lazy.tsx</Code> libera só essas duas páginas sem sessão (<Code>isPublicPath</Code>); as outras vão para o login.</>,
                      <>No cabeçalho sem login: sol/lua, "Entrar" e "ou abrir conta" (cadastro na Superbid, em outra aba). No celular, Tema e "Entrar" ficam na barra de baixo.</>,
                      <>Na home: o estado dos botões vem da <Code>public-gateway</Code>; botões que levam direto ao formulário (empréstimos e seguros) mostram cadeado; o botão da conta vira "Consultar ou abrir conta".</>,
                      <>Na lista: cadeado no "Simular".</>,
                    ],
                  },
                  {
                    q: "O que é a Edge Function public-gateway?",
                    a: <>A porta das páginas sem login (<Code>supabase/functions/public-gateway/index.ts</Code>), registrada como <Code>authMode: 'public'</Code> com limite de 30 chamadas por minuto por IP. Não lê nem devolve dado de cliente:</>,
                    bullets: [
                      <><Code>GET ?action=home</Code>: estado dos botões da home (mesmo cálculo da <Code>orchestrator-configs</Code>, em <Code>_shared/home-products.ts</Code>).</>,
                      <><Code>GET ?action=offers</Code>: lotes da lista (mesma consulta da <Code>sbx-offer-query</Code>, em <Code>_shared/offer-query.ts</Code>), no máximo 60 por página.</>,
                      <><Code>POST ?action=visit</Code>: grava a visita anônima (abaixo).</>,
                      <><Code>POST ?action=signin</Code>: devolve a URL do login com o destino assinado da página atual (botão "Entrar").</>,
                      <>Configurações (<Code>orchestrator_configs</Code>, <Code>category_types</Code>) são lidas com service role, só leitura; visitas, pelo <Code>db_edge_worker</Code>.</>,
                    ],
                  },
                  {
                    q: "Como a visita sem login é gravada?",
                    a: <>Ao abrir uma página pública sem <Code>visit_id</Code> válido, a tela chama <Code>callPublicVisit</Code>:</>,
                    bullets: [
                      <>A função grava <Code>visits</Code> e <Code>visit_updates</Code> com <Code>action_description = 'PUBLIC_VISIT'</Code>, as UTMs da URL (ex.: banner da Superbid), IP (<Code>cf-connecting-ip</Code>) e navegador.</>,
                      <>A URL fica com <Code>visit_id</Code> e <Code>visit_update_id</Code> no início e sem as UTMs (<Code>visitSearch</Code>), que já estão gravadas na visita. Também sai o <Code>redirect_uri</Code>, que só vale na URL do login.</>,
                      <>Logo, "Voltar" e botões da home continuam a mesma visita.</>,
                    ],
                  },
                  {
                    q: "O que aparece enquanto a home carrega (prévia)?",
                    a: <>Até chegar o estado dos botões, a home mostra uma prévia (<Code>preview</Code> em <Code>produtos.index.lazy.tsx</Code>). O layout <Code>produtos.lazy.tsx</Code> já abre a home direto, sem a tela de carregamento:</>,
                    bullets: [
                      <>No HTML do servidor (o que o Google lê) e no 1º desenho do navegador: as seções de <Code>PREVIEW_SECTIONS</Code> (Cartão, Veículos, Imóveis, Empréstimos e Seguros), lista fixa, sem consulta ao banco. Seção oculta no banco sai quando o estado chega.</>,
                      <>Textos e etiquetas em cinza piscando devagar (desligado com "reduzir movimento" do sistema) e os botões como blocos cinza (<Code>PreviewButton</Code>). O menu do cabeçalho fica sem links.</>,
                      <>A rolagem vai só até o fim da seção Cartão; abaixo disso aparece "Carregando produtos…". Com <Code>?secao=</Code> na URL não trava.</>,
                      <>Dura até a resposta chegar, sem limite de tempo. Com erro na busca: página normal, com os botões desabilitados.</>,
                    ],
                  },
                  {
                    q: "Como a visita anônima é protegida contra quem copia o link?",
                    a: <>Com a assinatura da visita (<Code>visit_sig</Code>), em <Code>_shared/visit-signature.ts</Code>:</>,
                    bullets: [
                      <>Ao abrir a visita, o servidor assina o <Code>visit_id</Code> (HMAC-SHA256 com <Code>SIGNING_SECRET</Code> e o prefixo <Code>visit:</Code>, 22 caracteres) e devolve a assinatura só no corpo da resposta.</>,
                      <>A tela guarda a assinatura no <Code>sessionStorage</Code> da aba (<Code>saveVisitSignature</Code>/<Code>visitSignatureFor</Code> em <Code>gateway.ts</Code>). Ela nunca vai na URL.</>,
                      <>Só com a assinatura a visita continua (<Code>action=visit</Code>) ou vai para o login (<Code>action=signin</Code>, "Simular").</>,
                      <>Link copiado (mesmo inteiro), colado em outra aba ou aberto em outro navegador não tem a assinatura: abre uma visita nova e a visita original fica intocada.</>,
                      <>A assinatura não tem prazo próprio: some ao fechar a aba. "Duplicar guia" no Chrome copia o <Code>sessionStorage</Code> e continua a visita (mesma pessoa, mesmo navegador).</>,
                    ],
                  },
                  {
                    q: "O que acontece no login a partir de uma página sem login?",
                    a: <>A pessoa volta para a mesma página, com a mesma visita, agora com ela como dona:</>,
                    bullets: [
                      <><b>"Entrar" do cabeçalho:</b> <Code>callPublicSignin</Code> pede à <Code>public-gateway</Code> o login com o destino assinado da página atual. Os ids da visita só entram se a assinatura conferir e a visita não tiver dono.</>,
                      <><b>"Simular" ou botão com cadeado:</b> o servidor responde sem sessão (<Code>UNAUTHORIZED</Code>) com o destino assinado; a página de volta leva a assinatura da visita (só no destino, não na barra do navegador).</>,
                      <><b>No login (<Code>sbx-auth</Code>):</b> confere o dono da visita do destino. Visita do próprio cliente: mantém. Visita sem dono e com a assinatura certa: o orquestrador grava o cliente como dono. Sem assinatura ou inexistente: abre uma visita nova. De outra pessoa: descarta e vai para a home. A assinatura sai do destino antes de seguir.</>,
                      <>Um dono por visita: índice único <Code>visit_entities_visit_id_key</Code>, e o orquestrador grava com <Code>ON CONFLICT (visit_id) DO NOTHING</Code>.</>,
                      <>A gravação do dono é feita antes de o login responder (<Code>orchestrator</Code> v3.1.3). Assim a próxima chamada da tela já encontra a visita como do cliente.</>,
                    ],
                  },
                  {
                    q: "Como funciona a ponte /gate (botão e banners da Superbid)?",
                    a: <>A Superbid posta o formulário em <Code>/gate</Code> do app (<Code>src/routes/gate.ts</Code>), nunca no endereço do Supabase:</>,
                    bullets: [
                      <>A <Code>/gate</Code> só aceita origem <Code>superbid.net</Code> ou o próprio app, guarda os campos na aba (uso único; o token nunca vai na URL) e o navegador chama a <Code>financial-gateway-gate</Code> com o IP real.</>,
                      <>Sem <Code>environment</Code>, vale o ambiente do app (<Code>getDefaultSbxEnvironment</Code>). Sem nenhuma UTM, <Code>utm_source</Code> = domínio de quem chamou (ex.: <Code>www.superbid.net</Code>) e <Code>utm_medium</Code> = <Code>gate</Code>.</>,
                      <>Destino: com <Code>offer_id</Code>, a simulação da oferta; com <Code>target_url</Code> (banners), a página; com <Code>product_id</Code>, o formulário do produto. Abre sempre só o caminho, no domínio do app.</>,
                      <>Home numa seção: <Code>target_url=/produtos?secao=cartao</Code> (ou no link, <Code>/produtos?secao=cartao</Code>) abre a home rolada até a seção. Valores: os ids do menu da home (<Code>seguranca</Code>, <Code>cartao</Code>, <Code>veiculos</Code>, <Code>imoveis</Code>, <Code>emprestimos</Code>, <Code>seguros</Code>). Os banners de Veículos e Cartão mostram essa opção no "ver código", em vez da lista de ofertas.</>,
                      <>Sem token (pessoa sem login na Superbid), a mesma chamada funciona: com <Code>target_url</Code>, a <Code>/gate</Code> abre a página sem login, com as UTMs (se a página exigir login, ela mesma pede); com oferta ou produto, vai para o login da Wallet e, depois de entrar, direto para a simulação ou o formulário.</>,
                      <>Token da Superbid vencido ou inválido: vai para o login da Wallet (sem aviso de sessão expirada) com o destino assinado, e a jornada segue direto depois de entrar. Os outros erros vão para <Code>/financialGatewayGate</Code>, que volta para o <Code>return_uri</Code>.</>,
                    ],
                  },
                  {
                    q: "Como a simulação continua depois do login?",
                    a: <>O destino assinado do login leva a ação pedida, e o <Code>sbx-auth</Code> a refaz depois de entrar:</>,
                    bullets: [
                      <>No "Simular" da lista ou num produto da home sem sessão, o <Code>session-guard</Code> assina no destino a ação (<Code>CONSULT</Code>), o lote, o produto e as UTMs do clique. Na ponte <Code>/gate</Code> (token ausente, vencido ou inválido), a <Code>financial-gateway-gate</Code> assina o mesmo.</>,
                      <>Depois do login, o <Code>sbx-auth</Code> refaz o <Code>CONSULT</Code> no orquestrador, que decide a rota: a pessoa vai direto para a simulação ou o formulário, sem passar pela lista, com a mesma visita.</>,
                      <>Se o <Code>CONSULT</Code> falhar (ex.: lote vendido), o login vale e a pessoa vai para <Code>/financialGatewayGate</Code> com o código do erro, que volta para a página de origem.</>,
                      <>Link de uma simulação aberto sem login: a página pede o login com o destino assinado e, depois de entrar, volta para a simulação se a visita for de quem entrou; de outra pessoa, vai para a home.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            {/* ================================================================ */}
            {/* EDGE FUNCTIONS                                                   */}
            {/* ================================================================ */}
            <TabsContent value="edge" className={tabContentClass}>
              <HelpCard
                title="Proteção de cada Edge Function: registry.ts e server.ts"
                description="Cada função declara como é autenticada, e o wrapper aplica isso antes de ela rodar."
                items={[
                  {
                    q: "Como o registry.ts evita função sem proteção?",
                    a: <><Code>_shared/registry.ts</Code> é a lista (<Code>FUNCTION_CONFIGS</Code>) de como cada função é autenticada, com limite de chamadas e métodos aceitos. O <Code>withSecurity</Code> (<Code>_shared/server.ts</Code>) aplica:</>,
                    bullets: [
                      <>Função fora da lista: bloqueada com 500 antes de rodar. Esquecer de registrar quebra a função em vez de deixá-la aberta.</>,
                      <><Code>authMode</Code> é obrigatório: o TypeScript não compila uma função nova sem ele.</>,
                    ],
                  },
                  {
                    q: "Quais tipos de autenticação existem?",
                    a: <>Cada <Code>authMode.type</Code> cobre um caso real:</>,
                    bullets: [
                      <><Code>session</Code>: cliente logado, pelo token de sessão. Ex.: <Code>orchestrator</Code>, <Code>sbx-offer</Code>, <Code>sbx-offer-query</Code>.</>,
                      <><Code>secret</Code>: outra função com segredo fixo no próprio ambiente. Hoje nenhuma função usa.</>,
                      <><Code>hmac</Code>: chamador que não pode guardar segredo em texto (job do <Code>pg_cron</Code>). Ex.: <Code>notification-dispatcher</Code>, <Code>log-access</Code>. Também a <Code>notification-gateway</Code>, chamada só pela <Code>notification-dispatcher</Code> com assinatura <Code>notify:</Code> do <Code>SIGNING_SECRET</Code> sobre a hora e o corpo, conferida no próprio handler.</>,
                      <><Code>sbx-access-token</Code>: recebe o token da Superbid e emite a nossa sessão. Ex.: <Code>sbx-auth</Code>, <Code>financial-gateway-gate</Code>.</>,
                      <><Code>staff-google-auth</Code>: funcionário do backoffice pelo Google. Ex.: <Code>manage-backoffice-users</Code>.</>,
                      <><Code>public</Code>: sem credencial, com o motivo (<Code>reason</Code>) escrito. Ex.: <Code>public-gateway</Code>.</>,
                      <><Code>custom</Code>: mecanismo único de uma função só, também com <Code>reason</Code>.</>,
                      <><Code>enforcement</Code> diz quem confere: <Code>wrapper</Code> (o <Code>withSecurity</Code>, preferido) ou <Code>manual</Code> (o próprio <Code>index.ts</Code>).</>,
                    ],
                  },
                  {
                    q: "O que fica em _shared?",
                    a: <>Código usado por várias funções:</>,
                    bullets: [
                      <><Code>server.ts</Code> (CORS e <Code>withSecurity</Code>), <Code>registry.ts</Code>, <Code>session-guard.ts</Code> (sessão e destino do login), <Code>rate-limit.ts</Code>.</>,
                      <><Code>jwt.ts</Code> e <Code>auth.ts</Code> (emitir e conferir a sessão), <Code>s2s.ts</Code> (tokens entre funções e destino do login), <Code>visit-signature.ts</Code> (assinatura da visita anônima).</>,
                      <><Code>gateKeeper.ts</Code> e <Code>hydrate-data.ts</Code> (quem pode acessar o quê), <Code>db.ts</Code> (conexão com o banco), <Code>logger.ts</Code>.</>,
                      <><Code>home-products.ts</Code> e <Code>offer-query.ts</Code> (botões da home e consulta de lotes, usados com e sem login).</>,
                      <>Mudou um arquivo de <Code>_shared</Code>: publique de novo as funções que o usam.</>,
                    ],
                  },
                  {
                    q: "Como a financial-gateway-gate recebe o token da Superbid?",
                    a: <>Por dois caminhos:</>,
                    bullets: [
                      <>Header <Code>x-access-token</Code> (chamada com <Code>fetch</Code>).</>,
                      <>Campo <Code>auth_token</Code> de um formulário (<Code>{"<form method=\"POST\">"}</Code>), como faz a Superbid.</>,
                      <>Logo depois de ler, o <Code>auth_token</Code> é apagado do payload, para não seguir para o orquestrador.</>,
                      <>O destino abre sempre no domínio do app: vem da origem da chamada quando é o próprio app (ponte <Code>/gate</Code> ou Sandbox), de <Code>FRONTEND_URL</Code>, da URL do orquestrador ou do <Code>target_url</Code>. Nunca do <Code>return_uri</Code>, que é a página do parceiro e serve só para voltar em erro.</>,
                      <>Sem <Code>environment</Code>, vale <Code>production</Code> (a ponte <Code>/gate</Code> já manda o ambiente do app).</>,
                      <>Token da Superbid vencido ou inválido: responde 401 <Code>SESSION_EXPIRED</Code> com <Code>fallback_url</Code> = login com o destino assinado. Sem token: responde 401 <Code>UNAUTHORIZED</Code> com o mesmo <Code>fallback_url</Code> e sem alerta de sistema. Depois do login a jornada segue: página → a própria página; oferta e/ou produto → o <Code>sbx-auth</Code> refaz o <Code>CONSULT</Code> e abre a simulação ou o formulário. As UTMs vão junto e o login grava a visita com elas. Sem aviso de sessão expirada. Os outros erros vão para <Code>/financialGatewayGate</Code>.</>,
                    ],
                  },
                  {
                    q: "Como o IP do cliente é obtido?",
                    a: <>Regra SBXW-17, igual nas funções e no banco:</>,
                    bullets: [
                      <>Primeiro <Code>cf-connecting-ip</Code>, definido pela Cloudflare, que o navegador não consegue forjar.</>,
                      <>Entre funções, o IP vai assinado (<Code>_shared/client-ip.ts</Code>: <Code>x-client-ip</Code> e <Code>x-client-ip-sig</Code>); sem assinatura válida, é ignorado.</>,
                      <><Code>x-forwarded-for</Code> e <Code>x-real-ip</Code> só valem como reserva.</>,
                    ],
                  },
                  {
                    q: "Como o CORS e as comparações de segredo são protegidos?",
                    a: <>Em <Code>_shared/security.ts</Code> e <Code>server.ts</Code>:</>,
                    bullets: [
                      <><Code>getSafeCorsOrigin()</Code> nunca usa <Code>*</Code>: confere o <Code>Origin</Code> contra a lista de domínios aceitos (localhost, prévias <Code>.lovable.app</Code>, <Code>superbid.net</Code>, que inclui o domínio de produção da Wallet, <Code>servicosfinanceiros.superbid.net</Code>) e devolve a origem exata. Origem desconhecida, <Code>"null"</Code> ou ausente recebe vazio e o navegador bloqueia.</>,
                      <><Code>getSafeRedirectUrl()</Code> reduz a caminho interno qualquer endereço de fora da lista (evita redirecionamento para site externo).</>,
                      <>Segredos e assinaturas são comparados com <Code>safeCompare()</Code>, em tempo constante, para o tempo de resposta não revelar a chave.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            {/* ================================================================ */}
            {/* GRAVAÇÃO E PROTEÇÃO DOS DADOS                                    */}
            {/* ================================================================ */}
            <TabsContent value="data" className={tabContentClass}>
              <HelpCard
                title="O que a tela manda e de onde vem a verdade"
                description="A tela manda só identificadores e o que a pessoa digitou; o resto o servidor busca no banco."
                items={[
                  {
                    q: "O que a tela pode mandar ao servidor?",
                    a: <><Code>toThinPayload()</Code> (<Code>gateway.ts</Code>) só deixa passar as chaves da lista <Code>THIN_KEYS</Code>, a mesma do <Code>pickThin</Code> no servidor:</>,
                    bullets: [
                      <>Identificadores da jornada: <Code>visit_id</Code>, <Code>visit_update_id</Code>, <Code>offer_id</Code>, <Code>product_id</Code>, <Code>simulation_id</Code>.</>,
                      <>Ação, URLs de origem e destino, UTMs, o que a pessoa digitou (<Code>simulation_details</Code>) e os aceites (<Code>consents</Code>).</>,
                      <>Dados de cliente, vendedor, oferta ou evento nunca saem da tela; o servidor busca.</>,
                    ],
                  },
                  {
                    q: "De onde o servidor tira os dados?",
                    a: <><Code>hydrateVisitContext()</Code> (<Code>_shared/hydrate-data.ts</Code>) lê no banco a partir dos identificadores:</>,
                    bullets: [
                      <>Reconstrói o cliente, a oferta, o evento e o vendedor confiáveis, que são os únicos dados usados daí em diante.</>,
                      <>Confere o dono da visita (<Code>visit_entities</Code>) contra o usuário da sessão.</>,
                      <>Oferta atualizada há menos de 5 minutos é reaproveitada do banco, sem nova consulta à Superbid.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Quem pode acessar o quê (gateKeeper)"
                description="_shared/gateKeeper.ts: conferido antes de qualquer simulação ou gravação."
                items={[
                  {
                    q: "O que é conferido?",
                    a: <>Duas checagens:</>,
                    bullets: [
                      <><Code>validateOfferAccess</Code>: em memória, compara o usuário da sessão com o cliente e a oferta já lidos do banco.</>,
                      <><Code>validateSimulationIntegrity</Code>: busca a simulação por <Code>id</Code> e <Code>visit_id</Code> juntos para confirmar que ela é daquela visita e daquele cliente. Diferente: <Code>INVALID_RELATIONSHIP</Code>.</>,
                    ],
                  },
                  {
                    q: "E se alguém tentar usar a visita ou a oferta de outra pessoa?",
                    a: <>A checagem pergunta: o usuário da sessão é o cliente? O cliente é dono da visita? A visita é dessa oferta?</>,
                    bullets: [
                      <>Qualquer "não": a chamada é recusada antes de chegar ao motor de crédito ou ao banco.</>,
                      <>Nada é gravado e desfeito depois: a checagem vem antes.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Gravação no banco"
                description="Como as Edge Functions gravam e por que não usam RLS."
                items={[
                  {
                    q: "Com que usuário as funções gravam?",
                    a: <>Pela conexão do Transaction Pooler (<Code>DB_POOLER_URL</Code>, <Code>_shared/db.ts</Code>), com o papel <Code>db_edge_worker</Code>, que não é administrador:</>,
                    bullets: [
                      <>Permissão só de <Code>SELECT</Code>, <Code>INSERT</Code> e <Code>UPDATE</Code> nas tabelas das jornadas (visitas, simulações, consentimentos, notificações, domínio). Nunca <Code>DELETE</Code> nem <Code>ALL PRIVILEGES</Code>.</>,
                      <>Não lê tabelas do backoffice, <Code>orchestrator_configs</Code>, <Code>category_types</Code> nem <Code>edge_rate_limits</Code>. Quando precisa de algo de lá, usa uma função <Code>security definer</Code> que devolve só o necessário (ex.: <Code>has_backoffice_access</Code>). Não ampliar essas permissões.</>,
                      <>Tem <Code>BYPASSRLS</Code> porque as políticas de RLS dependem do token de um usuário do backoffice, que uma conexão direta não tem. As permissões de tabela é que limitam o que ele faz.</>,
                    ],
                  },
                  {
                    q: "Como a gravação garante consistência?",
                    a: <><Code>persist-data.ts</Code> (orquestrador) grava tudo numa transação (<Code>sql.begin</Code>):</>,
                    bullets: [
                      <><Code>UPDATE</Code> que não altera nenhuma linha (ex.: visita apagada) usa <Code>RETURNING id</Code>; voltando vazio, a transação inteira é desfeita.</>,
                      <>Números sequenciais por parceiro usam <Code>pg_advisory_xact_lock(1000, partnerId)</Code> para dois pedidos ao mesmo tempo não pegarem o mesmo número.</>,
                      <><Code>buildAuditPayload()</Code> monta o <Code>raw_payload</Code> sem repetir dados pessoais.</>,
                    ],
                  },
                  {
                    q: "Quando o orquestrador responde antes de gravar?",
                    a: <>Para não fazer a pessoa esperar:</>,
                    bullets: [
                      <>Navegação (<Code>VISIT</Code>, <Code>CONTACT</Code>) numa visita que já existe: responde na hora e grava em segundo plano (<Code>EdgeRuntime.waitUntil</Code>).</>,
                      <>Exceção: quando a chamada grava o dono da visita (perfil assinado do login), grava primeiro e responde depois (v3.1.3). Sem isso, a simulação retomada logo após o login chegava antes de o dono estar gravado e era recusada.</>,
                      <>A atualização da oferta com dados da Superbid (<Code>syncHydratedOffer</Code>) também roda em segundo plano.</>,
                    ],
                  },
                  {
                    q: "Por que a proteção do cliente é no código e não no RLS?",
                    a: <>Decisão de arquitetura, por três motivos:</>,
                    bullets: [
                      <>O código já confere a sessão e o dono de cada dado antes de gravar (gateKeeper); repetir no banco não acrescenta proteção.</>,
                      <>Para o RLS valer por cliente numa conexão compartilhada, seria preciso trocar o usuário em cada transação (<Code>set_config</Code>); com várias gravações em paralelo, uma conexão reaproveitada poderia rodar no contexto de outra pessoa.</>,
                      <>As checagens do RLS em cada gravação deixariam a resposta mais lenta sob carga.</>,
                      <>Resumo: cliente = Edge Functions com <Code>db_edge_worker</Code> e checagem no código; backoffice = RPCs e RLS.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            {/* ================================================================ */}
            {/* SEGREDOS                                                         */}
            {/* ================================================================ */}
            <TabsContent value="secrets" className={tabContentClass}>
              <HelpCard
                title="Onde ficam os segredos"
                description="Nenhum segredo fica em arquivo do repositório. São três cofres, e cada um só é lido por quem o usa."
                items={[
                  {
                    q: "Quais são os três lugares?",
                    a: <>Cada valor fica em um só lugar, exceto os segredos dos crons, que ficam em dois:</>,
                    bullets: [
                      <><b>Secrets das Edge Functions</b> (painel: Edge Functions → Secrets, ou <Code>supabase secrets set</Code>): lidos com <Code>Deno.env.get()</Code> quando a função roda.</>,
                      <><b>Vault do banco</b> (<Code>vault.create_secret</Code>): lidos só pelos jobs do <Code>pg_cron</Code>, por <Code>vault.decrypted_secrets</Code>.</>,
                      <><b>.env do front</b>: só configuração pública (endereço e chave pública do projeto, ambiente). Nada secreto vai no <Code>.env</Code>.</>,
                      <>Nunca em arquivo versionado, zip, SQL de migração ou comentário, nem como valor de exemplo real. Quem configura gera o valor no próprio computador ou no SQL Editor, e não manda por mensagem.</>,
                    ],
                  },
                  {
                    q: "Por que os crons precisam do segredo em dois lugares (espelho)?",
                    a: <>O job do <Code>pg_cron</Code> e a Edge Function rodam em lugares diferentes e não enxergam o cofre um do outro:</>,
                    bullets: [
                      <>O comando do job aparece no SQL Editor, então o segredo não pode estar nele: fica no Vault.</>,
                      <>Uma chave só para os três jobs: <Code>CRON_SIGNING_SECRET</Code> nos Secrets e <Code>cron_signing_secret</Code> no Vault (desde 17/12/2026). Fica separada do <Code>SIGNING_SECRET</Code> porque precisa estar no Vault.</>,
                      <>A cada disparo, o SQL do job assina <Code>{"cron:v1|<nome-da-função>|<horário>"}</Code> (HMAC-SHA256) com a chave do Vault; só o horário e a assinatura vão nos headers <Code>x-timestamp</Code> e <Code>x-signature</Code>. O nome da função na assinatura impede que a assinatura de um job sirva em outra função.</>,
                      <>A função confere a assinatura com o <b>mesmo valor</b>, guardado nos Secrets dela (<Code>_shared/hmac.ts</Code>, pelo wrapper). A assinatura vale 15 s.</>,
                      <>Valor diferente nos dois cofres = a função responde 401 e o job não faz nada. Para conferir sem expor o valor: compare <Code>{"encode(sha256(decrypted_secret::bytea), 'hex')"}</Code> do Vault com o digest mostrado no painel de Secrets.</>,
                      <>Usado por <Code>notification-dispatcher</Code>, <Code>log-access</Code> e <Code>screening-daily</Code>, e pela continuação da busca do Screening (<Code>signCronCall</Code>).</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Lista completa"
                description="Todos os valores que o sistema lê fora do código: onde ficam, para que servem e o cuidado ao trocar."
                items={[
                  {
                    q: "Criados pelo próprio Supabase (não configurar)",
                    a: <>Já existem em toda Edge Function:</>,
                    bullets: [
                      <><Code>SUPABASE_URL</Code>: endereço da API do projeto.</>,
                      <><Code>SUPABASE_SECRET_KEYS</Code>: chave secreta nova (<Code>sb_secret_...</Code>), em JSON; usamos a <Code>"default"</Code>. Acesso total, ignora RLS: o segredo mais crítico. Lida só em <Code>_shared/supabase-keys.ts</Code>. Nunca vai para log nem para o navegador.</>,
                      <><Code>SUPABASE_PUBLISHABLE_KEYS</Code>: chave pública nova (<Code>sb_publishable_...</Code>), em JSON; usamos a <Code>"default"</Code>. Confere o login do backoffice (<Code>auth.getUser</Code>) e vai no cabeçalho <Code>apikey</Code> quando uma função chama outra. Lida só em <Code>_shared/supabase-keys.ts</Code>.</>,
                      <><Code>SUPABASE_ANON_KEY</Code> e <Code>SUPABASE_SERVICE_ROLE_KEY</Code>: chaves antigas, descontinuadas pelo Supabase (fim previsto para o início de 2027). Nem as funções nem o front usam mais. Podem ser desligadas no painel (Project Settings → API Keys, aba das chaves antigas).</>,
                      <><Code>SUPABASE_DB_URL</Code>: conexão direta como postgres. Sem uso (o código usa <Code>DB_POOLER_URL</Code>).</>,
                    ],
                  },
                  {
                    q: "Secrets das Edge Functions (configurar em cada ambiente)",
                    a: <>Nome · para que serve · quem usa · cuidado:</>,
                    bullets: [
                      <><Code>DB_POOLER_URL</Code>: conexão pelo Transaction Pooler como <Code>db_edge_worker</Code> (não como postgres). Usado por <Code>_shared/db.ts</Code> (gravações da simulação, public-gateway, sbx-auth, screening). Como montar: "Roteiro de um ambiente novo", itens 1 e 1.1.</>,
                      <><Code>SIGNING_SECRET</Code> (lido só em <Code>_shared/signing-secret.ts</Code>): assina a sessão do cliente (<Code>_shared/jwt.ts</Code>), o destino do login e o perfil entre funções (<Code>_shared/s2s.ts</Code>) e a visita anônima (<Code>_shared/visit-signature.ts</Code>, prefixo <Code>visit:</Code>) e o IP do usuário entre funções (<Code>_shared/client-ip.ts</Code>, prefixo <Code>client-ip:v1</Code>) e a chamada da <Code>notification-dispatcher</Code> para a <Code>notification-gateway</Code> (<Code>_shared/internal-signature.ts</Code>, prefixo <Code>notify:</Code>: assina a hora e o corpo, vale 60 s). Precisa estar cadastrado antes de publicar as funções. Trocar o valor desloga todo mundo e invalida as visitas anônimas em andamento: só com suspeita de vazamento.</>,
                      <><Code>CRON_SIGNING_SECRET</Code> (<Code>_shared/hmac.ts</Code>): chave única dos jobs do cron (envio de e-mails, geo dos acessos, busca diária do Screening e a continuação dela). Assina <Code>{"cron:v1|<função>|<horário>"}</Code>. <b>Espelho no Vault:</b> <Code>cron_signing_secret</Code>.</>,
                      <><Code>WEBHOOK_MASTER_SECRET</Code>: assina a URL de retorno enviada à Fandi (<Code>fandi-service.ts</Code>) e confere a volta (<Code>financial-gateway-webhook</Code>). A assinatura vai no caminho da URL.</>,
                      <><Code>FANDI_API_KEY</Code>: fornecida pela Fandi.</>,
                      <><Code>IP_GEOLOCATION_API_KEY</Code>: chave do ipgeolocation.io (painel do serviço), usada pela <Code>resolveGeoFallback</Code> (<Code>_shared/infrastructure.ts</Code>) na gravação de visitas, simulações e consentimentos e no job de geo do login (<Code>log-access</Code>). O serviço só aceita a chave na URL: a URL nunca vai para log. Criar direto no painel da Supabase (criar pelo Lovable regrava a lista antiga de secrets dele).</>,
                      <><Code>FLOWCREDI_API_KEY</Code>: token do Portal Parceiro da FlowCredi (Staging em dev/homol, Produção em produção). Tem validade: renovar antes de vencer. Como criar: card "Roteiro de um ambiente novo", item 2.1.</>,
                      <><Code>FLOWCREDI_WEBHOOK_SECRET</Code>: confere a assinatura (<Code>X-Flowcredi-Signature</Code>) dos avisos da FlowCredi. Diferente por ambiente. É o segredo cadastrado no webhook do Portal Parceiro (item 2.1).</>,
                      <><Code>GOOGLE_WORKSPACE_SMTP_USER</Code> e <Code>GOOGLE_WORKSPACE_APP_PASSWORD</Code>: envio de e-mail pela <Code>notification-gateway</Code> (remetente "Wallet SBX Serviços Financeiros"). A senha de app é segredo.</>,
                    ],
                  },
                  {
                    q: "Configurações nos Secrets (não são segredo)",
                    a: <>Ficam no mesmo cofre, mas o valor pode ser visto:</>,
                    bullets: [
                      <><Code>FRONTEND_URL</Code>: endereço do front (sem barra no fim). Usado pelo <Code>financial-gateway-gate</Code> (origem permitida e redirecionamento) e pelos links dos e-mails de acesso ao backoffice. Opcional: sem ele, o gate usa as outras origens e os e-mails saem sem link. Se preencher, tem que ser exatamente o domínio do front do ambiente.</>,
                      <><Code>DEBUG_MODE</Code>: liga os logs detalhados (<Code>_shared/logger.ts</Code>). Desligado em produção.</>,
                    ],
                  },
                  {
                    q: "Vault do banco",
                    a: <>Lidos só pelos jobs do <Code>pg_cron</Code>:</>,
                    bullets: [
                      <><Code>project_self_url</Code>: URL deste mesmo projeto (<Code>https://&lt;ref&gt;.supabase.co</Code>). Os três crons chamam as funções por ela; uma vez por projeto. Copiar o SQL de outro ambiente sem trocar a URL faz o cron chamar o projeto errado sem erro aparente.</>,
                      <><Code>cron_signing_secret</Code>: espelho do Secret <Code>CRON_SIGNING_SECRET</Code>, com o mesmo valor. Os três jobs usam essa mesma chave.</>,
                    ],
                  },
                  {
                    q: ".env do front",
                    a: <>Configuração pública, lida no build do Vite:</>,
                    bullets: [
                      <><Code>VITE_SUPABASE_URL</Code>, <Code>VITE_SUPABASE_SB_PUBLISHABLE_KEY</Code> e <Code>VITE_SUPABASE_PROJECT_ID</Code>: projeto do ambiente (painel: Project Settings → API Keys). A chave é a publishable (<Code>sb_publishable_...</Code>, a <Code>"default"</Code>), lida só por <Code>src/lib/supabase-public-key.ts</Code>. Nome próprio porque o Lovable grava a chave antiga em <Code>VITE_SUPABASE_PUBLISHABLE_KEY</Code> e <Code>VITE_SUPABASE_ANON_KEY</Code>, que não são mais usadas.</>,
                      <><Code>VITE_SBX_ENVIRONMENT</Code>: trava o ambiente da Superbid no login do cliente (<Code>getDefaultSbxEnvironment</Code> e <Code>isEnvironmentLocked</Code>, <Code>src/services/session.ts</Code>). <b>Dev e homologação: não usar</b>, para poder testar staging e produção. <b>Produção: obrigatório, com <Code>production</Code></b>; preenchida, o login usa esse ambiente e não deixa trocar. O Sandbox sempre pergunta o ambiente, de propósito: é a ferramenta de teste.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Domínios e rotas cadastrados"
                description="Listas no código e cadastros no Supabase que dependem do endereço de cada ambiente."
                items={[
                  {
                    q: "Domínios permitidos no código (revisar para produção)",
                    a: <>Quatro listas; hoje todas aceitam <Code>superbid.net</Code> (inclui <Code>servicosfinanceiros.superbid.net</Code>):</>,
                    bullets: [
                      <><Code>supabase/functions/_shared/security.ts</Code> → <Code>ALLOWED_DOMAIN_SUFFIXES</Code>: origens aceitas no CORS e destinos aceitos no redirecionamento das funções (<Code>getSafeCorsOrigin</Code>, <Code>getSafeRedirectUrl</Code>). Também aceita <Code>localhost</Code>, <Code>127.0.0.1</Code>, <Code>lovable.app</Code>, <Code>lovableproject.com</Code> e <Code>lovable.dev</Code>.</>,
                      <><Code>src/routes/financialGatewayGate.tsx</Code> → <Code>ALLOWED_RETURN_DOMAINS</Code>: para onde a página de erro do gate pode voltar (mesma lista do item acima; <Code>https</Code>, e <Code>http</Code> só em localhost).</>,
                      <><Code>src/config/routes.ts</Code> → <Code>PARTNER_ORIGIN_DOMAINS</Code> e <Code>supabase/functions/financial-gateway-gate/index.ts</Code> → <Code>PARTNER_DOMAINS</Code>: quem pode postar na ponte <Code>/gate</Code> (só <Code>superbid.net</Code>; o domínio do próprio app entra sozinho).</>,
                      <><b>Produção:</b> tirar <Code>localhost</Code>, <Code>127.0.0.1</Code> e os domínios do Lovable das duas primeiras listas. Qualquer pessoa pode publicar um site em <Code>*.lovable.app</Code>, então manter esses domínios em produção permite CORS e redirecionamento para sites de terceiros.</>,
                    ],
                  },
                  {
                    q: "Rotas cadastradas no Supabase Auth",
                    a: <>Painel: Authentication → URL Configuration. Sem elas, o login volta para o lugar errado ou é recusado:</>,
                    bullets: [
                      <><b>Site URL:</b> o endereço do front do ambiente.</>,
                      <><b>Redirect URLs:</b> <Code>{"<front>/backoffice/login"}</Code> (login do backoffice, <Code>AuthContext.tsx</Code>) e <Code>{"<front>/backoffice/screening/login"}</Code> (login do Screening, <Code>ScreeningAuthContext.tsx</Code>).</>,
                      <>O provedor do login (Google ou SAML) é configurado em Authentication → Providers / SSO, com os mesmos endereços de retorno.</>,
                    ],
                  },
                  {
                    q: "Login SAML (homologação e produção)",
                    a: <>Dev usa Google (OAuth). Homologação e produção usam SAML com o <b>Google Workspace</b> como provedor de identidade, ligado ao domínio <Code>superbid.net</Code>. Como está em homologação:</>,
                    bullets: [
                      <><b>Provedor (Google Workspace):</b> app SAML no Google Admin. Entity ID do provedor <Code>{"https://accounts.google.com/o/saml2?idpid=C027mhdad"}</Code>. Metadados enviados ao Supabase como arquivo XML (não por endereço).</>,
                      <><b>No Google, endereços do Supabase do ambiente</b> (Service Provider): Entity ID <Code>{"https://<ref>.supabase.co/auth/v1/sso/saml/metadata"}</Code> e ACS <Code>{"https://<ref>.supabase.co/auth/v1/sso/saml/acs"}</Code>. Homologação: <Code>ref = qadgbfhjtgufioxtyamq</Code>.</>,
                      <><b>No Supabase:</b> cadastro SSO criado em 30/11/2026 (id <Code>d656d3b0-23e6-477b-a7cf-017b0fa833fc</Code>), domínio <Code>superbid.net</Code>. Comando (aproximado; o exato não ficou registrado): <Code>{"supabase sso add --project-ref <ref> --type saml --metadata-file <metadata-google.xml> --domains superbid.net --attribute-mapping-file <mapping.json>"}</Code>.</>,
                      <><b>Mapeamento de campos:</b> <Code>email</Code> de <Code>email</Code>, <Code>mail</Code> ou <Code>…/claims/emailaddress</Code>; <Code>first_name</Code> de <Code>first_name</Code>, <Code>givenName</Code> ou <Code>…/claims/givenname</Code>; <Code>last_name</Code> de <Code>last_name</Code>, <Code>surname</Code> ou <Code>…/claims/surname</Code>.</>,
                      <><b>Redirect URLs</b> (Authentication → URL Configuration): <Code>{"<origem>/backoffice/login"}</Code> e <Code>{"<origem>/backoffice/screening/login"}</Code>. Conferir no painel: é o que mais quebra o login.</>,
                      <><b>Front:</b> <Code>AuthContext.tsx</Code> e <Code>ScreeningAuthContext.tsx</Code> chamam <Code>{'signInWithSSO({ domain: "superbid.net" })'}</Code> e voltam para <Code>/backoffice/login</Code> e <Code>/backoffice/screening/login</Code>; as telas de login falam de SSO (sem o logo do Google). Erro <Code>saml_only</Code> em <Code>screening-api.ts</Code>.</>,
                      <><b>Edge Functions:</b> <Code>manage-backoffice-users</Code>, <Code>screening-run</Code>, <Code>fipe-lookup</Code> e <Code>screening-financing</Code> usam <Code>isSamlSession</Code> (em dev, <Code>isGoogleSession</Code>).</>,
                      <><b>Banco:</b> exigem <Code>{'amr @> [{"method":"sso/saml"}]'}</Code> as funções <Code>check_user_role</Code>, <Code>current_backoffice_actor</Code>, <Code>get_backoffice_session</Code>, <Code>is_current_user_backoffice</Code>, <Code>is_current_user_backoffice_admin</Code> (SQL 30/11/2026), <Code>current_screening_actor</Code> e <Code>get_screening_session</Code> (pacote do Screening). Em dev exigem Google (<Code>oauth</Code>).</>,
                    ],
                  },
                  {
                    q: "Login SAML: novo ambiente (ex.: produção) com o Google Workspace que já existe",
                    a: <>O provedor (Google Workspace da superbid.net) é o mesmo; o que muda é o projeto Supabase, e com ele os endereços. Nada do cadastro de homologação vale no projeto novo:</>,
                    bullets: [
                      <>1. Google Admin (Apps → Web e apps para dispositivos móveis → app SAML personalizado): um app SAML <b>por projeto Supabase</b>, porque cada app tem um só Entity ID e ACS. Criar um app novo (ex.: "Wallet SBX — produção") com Entity ID <Code>{"https://<ref-novo>.supabase.co/auth/v1/sso/saml/metadata"}</Code> e ACS <Code>{"https://<ref-novo>.supabase.co/auth/v1/sso/saml/acs"}</Code>, ID do nome = e-mail principal, os mesmos atributos (e-mail, nome, sobrenome) e ligar o acesso ao app para as mesmas unidades/grupos do app de homologação (conferir no Google Admin, em "Acesso do usuário" do app).</>,
                      <>2. Baixar o XML de metadados do provedor nesse app. O provedor é o mesmo (idpid <Code>C027mhdad</Code>), então o XML costuma ser igual ao de homologação; baixar de novo garante o certificado atual.</>,
                      <>3. Supabase do projeto novo: <Code>{"supabase sso add --project-ref <ref-novo> --type saml --metadata-file <xml> --domains superbid.net --attribute-mapping-file <mapping.json>"}</Code> (mesmo mapeamento de homologação). Conferir com <Code>supabase sso list --project-ref {"<ref-novo>"}</Code>.</>,
                      <>3.1. Redirect URLs (Authentication → URL Configuration): <Code>{"<domínio-novo>/backoffice/login"}</Code> e <Code>{"<domínio-novo>/backoffice/screening/login"}</Code>; Site URL = domínio do front.</>,
                      <>4. Banco, backoffice: o SQL do login SAML das cinco funções do backoffice é a migração <Code>20261130123546_…</Code> do repositório de homologação (cópia em <Code>Claude outputs/20261130120000_backoffice_login_saml.sql</Code>); vai no <Code>db push</Code>. Dev não tem essa migração (usa Google).</>,
                      <>4.1. Banco, Screening: em homologação as SQLs do Screening (tabelas <Code>screening_*</Code>, <Code>current_screening_actor</Code>, <Code>get_screening_session</Code> e demais RPCs) foram aplicadas pelo SQL Editor e <b>não estão em <Code>supabase/migrations</Code></b>. Num ambiente novo, aplicar essas SQLs, na versão SAML, <b>antes</b> do <Code>db push</Code> (como no pacote <Code>screening_homol_2026-12-05</Code>); senão a migração dos alertas por e-mail falha, porque precisa de <Code>screening_users</Code> e <Code>current_screening_actor</Code>. Alternativa definitiva: passar essas SQLs para as migrações.</>,
                      <>4.2. Não voltar para Google: depois da versão SAML, não rodar o <Code>db push</Code> de dev nem as SQLs do Screening de dev; as duas trazem a versão Google das funções (backoffice e <Code>current_screening_actor</Code> / <Code>get_screening_session</Code>).</>,
                      <>5. Edge Functions: publicar <Code>manage-backoffice-users</Code>, <Code>screening-run</Code> e <Code>screening-daily</Code>, com <Code>verify_jwt = false</Code> no <Code>config.toml</Code> para as três (em homologação, <Code>screening-run</Code> também está assim: ela confere o login no próprio código).</>,
                      <>6. Publicar o front com as telas de login SAML.</>,
                      <>7. Conferir se os e-mails de <Code>backoffice_users</Code> e <Code>screening_users</Code> batem com os que o Google devolve.</>,
                      <>8. Testar o login de ponta a ponta (backoffice e Screening) e que um e-mail fora dos cadastros é recusado. Sessões Google antigas deixam de dar acesso.</>,
                    ],
                  },
                  {
                    q: "Rotas da jornada (orchestrator_configs)",
                    a: <>Cada botão da home e cada jornada precisa de uma linha ativa em <Code>orchestrator_configs</Code> no ambiente. Em dev (05/12/2026):</>,
                    bullets: [
                      <><Code>carros</Code>: CATEGORY 10, PF e PJ (uma linha cada) → <Code>/financiamentos/veiculos</Code>.</>,
                      <><Code>caminhoes</Code>: CATEGORY 11, PF e PJ → <Code>/financiamentos/veiculos</Code>.</>,
                      <><Code>imoveis</Code>: CATEGORY 13, PF+PJ → <Code>/financiamentos/imoveis</Code>.</>,
                      <><Code>cartao</Code>: PRODUCT 8, PF+PJ → <Code>/parcelamento/cartao</Code>.</>,
                      <><Code>equityCarro</Code>: PRODUCT 7, PF+PJ → <Code>/emprestimos/auto-equity</Code>.</>,
                      <><Code>equityImovel</Code>: PRODUCT 6, PF+PJ → <Code>/emprestimos/home-equity</Code>.</>,
                      <><Code>seguroAuto</Code>: PRODUCT 9, PF+PJ → <Code>/seguros/auto</Code>.</>,
                      <><Code>seguroResidencial</Code>: PRODUCT 10, PF+PJ, inativa (sem página).</>,
                      <>Os códigos de categoria vêm da Superbid; os de produto, de <Code>product_types</Code>. Cada linha leva também o parceiro, <Code>rules</Code>, textos, aceites, FAQ, <Code>integration_details</Code> (por ambiente: <Code>partner_environment</Code>, URLs do parceiro) e, para a home, <Code>home_status</Code>, <Code>home_order</Code>, <Code>home_offer_filter</Code> e <Code>offer_query_keyword</Code>. Conferir no Sandbox ("Consultar rota") depois de cadastrar.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Roteiro de um ambiente novo"
                description="O que configurar fora do código, na ordem. Nenhum valor real aparece aqui: gere cada um na hora."
                items={[
                  {
                    q: "1. Banco: estrutura e usuário das funções (db_edge_worker)",
                    a: <>Todo SQL deste roteiro roda no <b>SQL Editor do projeto do ambiente</b>: menu lateral → SQL Editor → New query → colar → Run. Antes de rodar, confira se o endereço do navegador mostra o ref do ambiente certo. Não salve como snippet as consultas que têm senha ou chave, e apague o texto depois.</>,
                    bullets: [
                      <>1.1. Criar a estrutura do banco: o <Code>supabase db push</Code> roda, em ordem, os arquivos SQL da pasta <Code>supabase/migrations</Code>. O primeiro é o baseline (<Code>20261217210000_baseline.sql</Code>, tirado de homologação em 17/12/2026): cria tabelas, funções, políticas, gatilhos, permissões, extensões e o usuário <Code>db_edge_worker</Code>. Esse usuário nasce <b>sem senha</b> (senha não fica em arquivo); os passos 1.2 e 1.3 completam.</>,
                      <>Como rodar o 1.1: a CLI 3 recusa o <Code>supabase/config.toml</Code> do projeto (seção <Code>[inbucket]</Code>). Crie uma pasta temporária fora do projeto com <Code>supabase/config.toml</Code> contendo só <Code>{'project_id = "<ref>"'}</Code> e uma cópia da pasta <Code>supabase/migrations</Code>; dentro dela rode <Code>{"supabase db push --project-ref <ref>"}</Code>. Sem a CLI: abrir o arquivo do baseline, copiar tudo e rodar no SQL Editor.</>,
                      <>1.2. Gerar a senha: <Code>{"select encode(gen_random_bytes(24), 'hex') as senha;"}</Code> e copiar o resultado (48 letras e números, sem símbolo: não precisa tratar nada na URL).</>,
                      <>1.3. Dar a senha ao usuário: <Code>{"alter role db_edge_worker with password '<senha>';"}</Code></>,
                      <>1.4. Conferir: <Code>{"select rolcanlogin, rolbypassrls from pg_roles where rolname = 'db_edge_worker';"}</Code> mostra os dois <Code>true</Code>. O BYPASSRLS é obrigatório: sem ele as funções não gravam visitas nem simulações. Se vier <Code>false</Code>: <Code>{"alter role db_edge_worker bypassrls;"}</Code></>,
                      <>1.5. Dados das tabelas de parâmetros: rodar <Code>supabase/seed.sql</Code> (só em banco vazio). O arquivo é igual em todos os ambientes: ambiente do parceiro, CNPJ da loja, endereços, logos e domínio do backoffice vêm com valor de exemplo. Preencher os valores reais no banco com o SQL do topo do arquivo [22/12/2026]. O seed não traz <Code>screening_municipalities</Code> (cidades do IBGE): sem ela, a distância até a capital fica vazia no Screening.</>,
                      <>Chaves do Supabase: não criar nada. Todo projeto já traz <Code>SUPABASE_SECRET_KEYS</Code> e <Code>SUPABASE_PUBLISHABLE_KEYS</Code> (chaves novas, que as funções usam). Conferir: painel → Project Settings → API Keys mostra uma chave publishable e uma secret chamadas <Code>default</Code>, e <Code>{"supabase secrets list --project-ref <ref>"}</Code> mostra os dois nomes. Sem elas as funções param com erro claro (não voltam para as chaves antigas).</>,
                      <>Conferir no <Code>supabase/config.toml</Code> o <Code>verify_jwt = false</Code> de <Code>financial-gateway-gate</Code>, <Code>financial-gateway-webhook</Code>, <Code>manage-backoffice-users</Code> e <Code>screening-daily</Code>.</>,
                    ],
                  },
                  {
                    q: "1.1. DB_POOLER_URL (como as funções entram no banco)",
                    a: <>Secret das Edge Functions, sem espelho no Vault. Formato: <Code>{"postgresql://db_edge_worker.<ref>:<senha>@<host-do-pooler>:6543/postgres"}</Code></>,
                    bullets: [
                      <>Onde pegar o host: no painel do projeto, botão <b>Connect</b> (topo) → Connection string → Method: <b>Transaction pooler</b>. Copie a linha.</>,
                      <>Na linha copiada: troque <Code>{"postgres.<ref>"}</Code> por <Code>{"db_edge_worker.<ref>"}</Code> e <Code>[YOUR-PASSWORD]</Code> pela senha do item 1.2. Host e porta 6543 ficam como vieram. Nunca copie de outro ambiente: cada projeto tem ref e host próprios.</>,
                      <>Gravar como <Code>DB_POOLER_URL</Code> (item 2). Vale na próxima chamada, sem publicar de novo.</>,
                      <>Não clique em "Reset database password" nessa tela: ele troca a senha do <Code>postgres</Code>, não a do <Code>db_edge_worker</Code>.</>,
                      <>Trocar a senha depois: rodar o <Code>alter role</Code> do item 1.3 com a senha nova e atualizar o secret logo em seguida. Até atualizar, as funções não conectam.</>,
                    ],
                  },
                  {
                    q: "2. Secrets das Edge Functions: como criar",
                    a: <>Criar todos da lista "Secrets das Edge Functions" (card "Lista completa"). Cada ambiente tem os seus valores: nunca copiar de outro ambiente.</>,
                    bullets: [
                      <>Pelo painel: menu lateral → Edge Functions → Secrets → Add new secret → Name (exatamente como na lista) e Value → Save. Para trocar, editar o existente. Vale na próxima chamada, sem publicar de novo.</>,
                      <>Pela CLI (opcional): criar, <b>fora da pasta do projeto</b>, um arquivo de texto com uma linha por secret (<Code>NOME=valor</Code>), rodar <Code>{"supabase secrets set --env-file <arquivo> --project-ref <ref>"}</Code> e apagar o arquivo. Não usar <Code>supabase secrets set NOME=valor</Code> direto: o valor fica no histórico do terminal.</>,
                      <>Conferir: <Code>{"supabase secrets list --project-ref <ref>"}</Code> (mostra só os nomes) ou a lista no painel.</>,
                      <>Não criar pelo Lovable: ele regrava no Supabase a lista antiga de secrets dele. Nunca colar valor em chat, e-mail ou arquivo do repositório.</>,
                      <>Formato: <Code>SIGNING_SECRET</Code>, <Code>WEBHOOK_MASTER_SECRET</Code> e <Code>CRON_SIGNING_SECRET</Code>: gerar cada um com <Code>{"select encode(gen_random_bytes(32), 'hex');"}</Code> (64 letras e números), um valor diferente para cada. A <Code>CRON_SIGNING_SECRET</Code> é a única com espelho no Vault (item 3).</>,
                      <><Code>DB_POOLER_URL</Code>: item 1.1. <Code>FANDI_API_KEY</Code>: chave que a Fandi entrega para o ambiente. <Code>FLOWCREDI_API_KEY</Code> e <Code>FLOWCREDI_WEBHOOK_SECRET</Code>: item 2.1. <Code>IP_GEOLOCATION_API_KEY</Code>: chave do painel do ipgeolocation.io.</>,
                      <><Code>GOOGLE_WORKSPACE_SMTP_USER</Code>: e-mail da conta que envia. <Code>GOOGLE_WORKSPACE_APP_PASSWORD</Code>: senha de app gerada nessa conta Google (não é a senha normal).</>,
                      <><Code>FRONTEND_URL</Code>: <Code>{"https://<domínio-do-front>"}</Code>, sem barra no fim. <Code>DEBUG_MODE</Code>: <Code>true</Code> liga os logs detalhados; sem a secret (ou com outro valor) fica desligado. Em produção, não criar.</>,
                    ],
                  },
                  {
                    q: "2.1. FlowCredi: token e webhook (Portal Parceiro)",
                    a: <>No Portal Parceiro (<Code>parceiro.flowcredi.com.br</Code>), menu Documentação. Cada projeto Supabase tem o seu token e o seu webhook. <b>Produção é outro projeto Supabase</b> (outro ref, outra URL): nada de dev ou homologação vale lá.</>,
                    bullets: [
                      <>Token: Documentação → Tokens → Criar novo token, escolhendo o ambiente. Copiar o valor na hora (ele não aparece de novo) e gravar em <Code>FLOWCREDI_API_KEY</Code> (Edge Functions → Secrets). Vale 3 meses: anotar a data de vencimento e trocar antes.</>,
                      <>Use o seu navegador: na janela de navegador do Claude o botão de copiar não funciona.</>,
                      <>A lista de tokens fica só no navegador onde o token foi criado (em outro navegador ela aparece vazia). Excluir da lista <b>não revoga</b> o token: ele continua valendo até vencer. Token vazado: pedir a revogação à FlowCredi.</>,
                      <>Webhook: Documentação → Webhooks → Cadastrar webhook. URL <Code>{"https://<ref>.supabase.co/functions/v1/financial-gateway-webhook/flowcredi"}</Code>, ambiente do token e um segredo novo (mínimo de 16 caracteres). Gravar o mesmo segredo em <Code>FLOWCREDI_WEBHOOK_SECRET</Code>. O portal não mostra o segredo depois.</>,
                      <>Um webhook por projeto, cada um com o seu segredo: dev (<Code>ldzutiojmcawhwdhojlo</Code>) e homologação (<Code>qadgbfhjtgufioxtyamq</Code>) com ambiente <b>Staging</b>, cadastrados em 06/12/2026; produção, quando existir, com o ref do projeto de produção e ambiente <b>Produção</b>.</>,
                      <>Produção: token novo com ambiente Produção (o de Staging não serve) em <Code>FLOWCREDI_API_KEY</Code> do projeto de produção; webhook novo com a URL do projeto de produção, ambiente Produção e segredo próprio em <Code>FLOWCREDI_WEBHOOK_SECRET</Code> de produção. As rotas da FlowCredi em produção com <Code>integration_details.partner_environment = production</Code>.</>,
                      <>Todo aviso de Staging vai para todos os webhooks de Staging (dev e homologação). Cada projeto só grava processos que ele mesmo criou (<Code>simulations.external_operation_id</Code>) e ignora os outros.</>,
                      <>A lista de webhooks fica na FlowCredi (aparece em qualquer navegador), ao contrário da de tokens. Pausar ou trocar URL e segredo: na própria lista.</>,
                      <>Conferir o nosso lado sem segredo: um POST sem assinatura na URL do webhook deve responder 401 "Assinatura inválida" (503 = falta o secret).</>,
                      <>Conferir o token: uma simulação de uma rota da FlowCredi, começando por um lote da vitrine, deve voltar com ofertas (gravada como "Com ofertas").</>,
                      <>O aviso só chega quando a FlowCredi muda o status de um banco num processo nosso (proposta enviada até o fim). Pedir a ela para movimentar um processo de teste.</>,
                    ],
                  },
                  {
                    q: "3. Vault (o cofre lido pelo cron)",
                    a: <>O Vault fica dentro do banco e só os jobs do cron leem. As funções não leem o Vault e o cron não lê os Secrets. Só dois valores ficam lá. Rodar no SQL Editor do ambiente:</>,
                    bullets: [
                      <><Code>project_self_url</Code> (só existe no Vault): <Code>{"select vault.create_secret('https://<ref>.supabase.co', 'project_self_url', 'URL deste projeto, usada pelos crons');"}</Code></>,
                      <><Code>cron_signing_secret</Code> (espelho da <Code>CRON_SIGNING_SECRET</Code>, com o <b>mesmo valor</b>): <Code>{"select vault.create_secret('<mesmo valor>', 'cron_signing_secret', 'Chave HMAC única dos jobs do cron');"}</Code></>,
                      <>Se já existir, para trocar: <Code>{"select vault.update_secret(id, '<valor novo>') from vault.secrets where name = '<nome>';"}</Code></>,
                      <>Conferir só os nomes: <Code>{"select name, updated_at from vault.secrets order by name;"}</Code></>,
                      <>Ao trocar a <Code>CRON_SIGNING_SECRET</Code>: trocar nos dois cofres, um logo depois do outro. Enquanto estiverem diferentes, os jobs respondem 401 e os e-mails e a geolocalização do login param.</>,
                    ],
                  },
                  {
                    q: "4. Crons do banco",
                    a: <>O comando de cada job está no cabeçalho da função que ele chama (seção SETUP):</>,
                    bullets: [
                      <><Code>processar-notificacoes-pendentes</Code> (a cada minuto): <Code>notification-dispatcher/index.ts</Code>.</>,
                      <><Code>resolver-geo-login-history</Code> (a cada 5 min): <Code>log-access/index.ts</Code>.</>,
                      <><Code>screening-daily</Code> (20h de Brasília = <Code>0 23 * * *</Code> UTC): <Code>screening-daily/index.ts</Code>.</>,
                      <>Limpezas diárias (<Code>edge_rate_limits_cleanup</Code> em <Code>_shared/rate-limit.ts</Code>, e as de <Code>cron.job_run_details</Code> e <Code>net._http_response</Code>): copiar do ambiente de referência com <Code>select jobname, schedule, command from cron.job;</Code></>,
                      <>Testar cada um: <Code>{"do $$ begin execute (select command from cron.job where jobname = '<nome>'); end $$;"}</Code> e ver a resposta em <Code>net._http_response</Code> (401 = segredo diferente nos dois cofres).</>,
                    ],
                  },
                  {
                    q: "5. Login, Storage e painel",
                    a: <>Configurações do Supabase fora do SQL:</>,
                    bullets: [
                      <>Login do backoffice: provedor do ambiente (Google em dev; SAML em homologação e produção, card "Domínios e rotas cadastrados", item "Login SAML": provedor na CLI, Entity ID e ACS do projeto cadastrados no provedor da empresa, funções do banco na versão SAML), domínios em <Code>allowed_email_domains</Code> e ao menos um admin ativo em <Code>backoffice_users</Code>.</>,
                      <>Storage: a logo dos e-mails em <Code>logos/wallet-sbx-header-email.png</Code> (anexada por cid em todos os e-mails).</>,
                      <>Authentication → URL Configuration: Site URL e as Redirect URLs de <Code>/backoffice/login</Code> e <Code>/backoffice/screening/login</Code> (card "Domínios e rotas cadastrados").</>,
                      <>Authentication → Policies: ligar a proteção contra senhas vazadas.</>,
                    ],
                  },
                  {
                    q: "6. Front e publicação",
                    a: <>Por último:</>,
                    bullets: [
                      <><b>Chave pública do front (<Code>VITE_SUPABASE_SB_PUBLISHABLE_KEY</Code>):</b></>,
                      <>6.1. Abrir <Code>{"https://supabase.com/dashboard/project/<ref>/settings/api-keys"}</Code>, aba "Publishable and secret API keys".</>,
                      <>6.2. No quadro "Publishable key", copiar o valor da linha <Code>default</Code> (começa com <Code>sb_publishable_</Code>). <b>Nunca</b> copiar o quadro "Secret keys" (<Code>sb_secret_</Code>): essa dá acesso total ao banco.</>,
                      <>6.3. Colar no chat do Lovable pedindo: "grave no <Code>.env</Code> a <Code>VITE_SUPABASE_SB_PUBLISHABLE_KEY</Code> com este valor". A chave é pública, pode ir no chat. Cada ambiente usa a do seu próprio projeto: nunca copiar de outro ambiente.</>,
                      <>6.4. Não usar <Code>VITE_SUPABASE_PUBLISHABLE_KEY</Code> nem <Code>VITE_SUPABASE_ANON_KEY</Code>: o Lovable regrava as duas com a chave antiga.</>,
                      <>6.5. Conferir: publicar, abrir o site, F12 → Rede. As chamadas ao Supabase devem levar <Code>apikey: sb_publishable_...</Code>.</>,
                      <>Demais itens do <Code>.env</Code>: seção ".env do front" (card "Lista completa"). <b>Em produção, não esquecer</b> <Code>VITE_SBX_ENVIRONMENT=production</Code>.</>,
                      <>Cadastrar as rotas da jornada em <Code>orchestrator_configs</Code> (card "Domínios e rotas cadastrados"). <b>Em produção</b>, tirar localhost e Lovable das listas de domínios do código antes de publicar.</>,
                      <>Publicar todas as Edge Functions e regenerar <Code>src/integrations/supabase/types.ts</Code>.</>,
                      <>Conferir: login do cliente e do backoffice, uma simulação com e-mail, o Sandbox e uma busca do Screening.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            {/* ================================================================ */}
            {/* ORQUESTRADOR E PARCEIROS                                         */}
            {/* ================================================================ */}
            <TabsContent value="orchestrator" className={tabContentClass}>
              <HelpCard
                title="Orquestrador"
                description="A Edge Function orchestrator decide para onde cada clique vai e grava a jornada."
                items={[
                  {
                    q: "O que o orquestrador faz?",
                    a: <>Recebe a ação da tela e devolve para onde ir, já com a visita gravada:</>,
                    bullets: [
                      <><b>Navegação</b> (<Code>VISIT</Code>, <Code>CONSULT</Code>, <Code>CONTACT</Code>): cria um novo registro em <Code>visit_updates</Code>.</>,
                      <><b>Conversão</b> (<Code>SIMULATE</Code>, <Code>REDIRECT</Code>): atualiza o registro atual; exige <Code>visit_update_id</Code>.</>,
                      <><Code>CONSULT</Code>, <Code>SIMULATE</Code> e <Code>REDIRECT</Code> buscam a configuração da rota (<Code>orchestrator_configs</Code>) e devolvem a página do produto com regras, textos, FAQs e aceites.</>,
                      <>O usuário vem do token de sessão já conferido pelo wrapper; visita que não existe mais é recriada na navegação e recusada na conversão.</>,
                      <>Com <Code>GET</Code>, devolve os dados da visita para a tela montar o formulário (a mesma hidratação, conferindo o dono).</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Configuração das rotas (orchestrator_configs)"
                description="Onde ficam regras, textos e aceites de cada produto, e onde se edita."
                items={[
                  {
                    q: "O que fica em cada coluna?",
                    a: <>Uma linha por rota (parceiro e produto, ou um recorte mais específico):</>,
                    bullets: [
                      <><Code>rules</Code>: limites e elegibilidade (valores, percentuais, prazos, UFs, tipos bloqueados, banco fixo, parcelamento). Telas e servidor leem daqui; nada fixo no código.</>,
                      <><Code>integration_details</Code>: canais e ambiente (<Code>partner_environment</Code>: <Code>staging</Code> ou <Code>production</Code>; ausente = produção), CNPJ, WhatsApp, URL de redirecionamento, e-mail.</>,
                      <><Code>page_configs</Code>, <Code>page_faqs</Code> e <Code>consent_configs</Code>: textos, FAQs e aceites (links "Termo oficial (API)" com <Code>terms_url</Code> e <Code>terms_type</Code>).</>,
                      <>Ordem de prioridade: EVENTO, VENDEDOR, PRODUTO, SUBCATEGORIA, CATEGORIA. Caso específico é uma linha nova, não uma chave nova.</>,
                      <>Botões da home: <Code>home_*</Code> (visível, em breve, sem lotes), calculados em <Code>_shared/home-products.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Onde essas regras são editadas?",
                    a: <>Backoffice › Rotas › editar › aba "Regras & Integração":</>,
                    bullets: [
                      <>1. Credenciais & Canais (inclui "Ambiente do parceiro").</>,
                      <>2. Regras de parcelamento (cartão).</>,
                      <>3. Regras de valores, prazos e elegibilidade (campo vazio = sem regra).</>,
                      <>Proibido nome de parceiro em chave de regra (<Code>fixed_bank</Code>, não <Code>flowcredi_bank</Code>). Chave nova entra no editor, em <Code>ProductRules</Code>/<Code>IntegrationDetails</Code> e no cabeçalho de <Code>backoffice.routes.lazy.tsx</Code>.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Avisos dos parceiros (webhooks)"
                description="financial-gateway-webhook: recebe as atualizações dos parceiros e confere que vieram deles."
                items={[
                  {
                    q: "Como um aviso da Fandi é conferido?",
                    a: <>A função lê o parceiro na URL e passa para o módulo dele (<Code>fandi-service.ts</Code>, <Code>flowcredi-service.ts</Code>); parceiro desconhecido recebe 404. No caso da Fandi:</>,
                    bullets: [
                      <><b>Assinatura no caminho da URL:</b> <Code>{".../fandi/{simulationId}/{simulationUpdateId}/{timestamp}/{signature}"}</Code>. A função recalcula a assinatura com <Code>WEBHOOK_MASTER_SECRET</Code> e compara com <Code>safeCompare</Code>.</>,
                      <><b>Validade de 5 minutos:</b> URL antiga reenviada é recusada mesmo com assinatura certa.</>,
                      <><b>Parceiro certo:</b> a simulação precisa ser do parceiro 2 (MeResolve/Fandi).</>,
                      <><b>Sem repetição:</b> <Code>simulationUpdateId</Code> já processado responde sucesso sem gravar de novo.</>,
                      <><b>Gravação junta:</b> <Code>simulation_updates</Code> e o status em <Code>simulations</Code> numa transação; se uma falhar, nenhuma fica.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Integração FlowCredi (Imóveis, Home Equity, Car Equity)"
                description="Parceiro 3, pelo produto: 1 Imóveis (FINANCIAMENTO), 6 Home Equity (CGI), 7 Car Equity (CGA)."
                items={[
                  {
                    q: "Como funciona a simulação?",
                    a: <>Pelo simulador da FlowCredi (<Code>POST /simulador</Code>), em <Code>financial-gateway/flowcredi-service.ts</Code>:</>,
                    bullets: [
                      <>Todas as condições (banco × produto × seguradora) são gravadas; a tela mostra uma por banco (imóveis) ou todas (Home Equity e Car Equity).</>,
                      <>Car Equity [21/12/2026]: a etapa de ofertas é configurável no backoffice (Rotas › Regras & Integração › Jornada › "Etapa de ofertas", chave <Code>show_offers_step</Code>) e vem <b>desligada</b> (sem a chave = desligada). Desligada: Seu veículo · Seu crédito (botão "Continuar") · Sua renda · Seus dados · Solicitação enviada, sem simulação; o servidor recusa simulação nesse caso. Ligada: simula como os outros produtos (<Code>tipoCredito</Code> CGA, com o valor do veículo no lugar do valor do imóvel, como no exemplo da doc), com Seu crédito (botão "Simular crédito") · Ofertas · Sua renda · Seus dados · Solicitação enviada; a renda é opcional na simulação e exigida no envio; o e-mail da simulação sai com o texto de veículo. Motivo: no teste em homol o simulador CGA devolveu também Crédito Pessoal e Cheque Especial, e nenhuma condição veio com as parcelas.</>,
                      <>Limite de Imóveis [22/12/2026]: até 80% do valor do imóvel no geral e no residencial, em até 420 meses (site da FlowCredi; antes 90%). Comercial, terreno e demais: 70%, a confirmar com a FlowCredi. Valores em <Code>rules.max_financing_percentage</Code> e <Code>rules.subcategory_limits</Code> (Rotas › Regras & Integração); sem a chave, vale 80%.</>,
                      <>Parcelas mês a mês [21/12/2026]: pedidas com banco + produto + seguradora, para vir uma condição só. Se a resposta vier de outra condição (outro banco, produto ou seguradora), é descartada: no card o banco fica sem a tabela; na gaveta de detalhe aparece o erro.</>,
                      <>Entrada, valor financiado e prazo [21/12/2026]: a tela, a gaveta e o e-mail mostram os que a FlowCredi devolveu para a condição (<Code>valorEntrada</Code> = imóvel − subsídio − financiado). Se a entrada muda de banco para banco, o texto geral não mostra entrada. Simulações antigas (sem esses campos) mostram os valores pedidos.</>,
                    ],
                  },
                  {
                    q: "Como o lead é enviado?",
                    a: <>Pela API de Processos (<Code>POST /processos</Code>), em <Code>financial-gateway/flowcredi-*-service.ts</Code>:</>,
                    bullets: [
                      <>Primeiro os aceites na API de Termos (<Code>/acceptances/batch</Code>, com IP, navegador, a versão do texto exibido e <Code>metadata.refId</Code> quando há simulação). A versão é obrigatória: se o texto oficial não carregou na tela, o envio para antes [21/12/2026].</>,
                      <>Aceito = 201 (gravado), 200 (já existia) ou 207 com todos os itens "ok"/"alreadyAccepted" [21/12/2026]. Recusado (207 com recusa, erro ou sem resposta): nenhum processo; o registro fica como Falha (8) com o detalhe.</>,
                      <>Textos dos aceites [21/12/2026]: Política de Privacidade e SCR usam o texto do checkbox e o nome do link oficiais da FlowCredi (<Code>checkboxLabel</Code>/<Code>linkLabel</Code> da API de termos), gravados em <Code>orchestrator_configs.consent_configs</Code>; o Termo de Uso mantém o nosso (a FlowCredi não publica). Aceites já dados continuam valendo. No texto oficial, <Code>---</Code> vira separador e <Code>&gt;</Code> vira citação; erro ao carregar aparece como veio (ex.: HTTP 500).</>,
                      <>Processo criado (só 201, como na doc): <Code>processoId</Code> em <Code>external_operation_id</Code>, retorno em <Code>simulations.raw_payload.gateway_response</Code>, status Enviado (11). Qualquer outra resposta (400 dados inválidos, 409 processo já existe ou CPF duplicado) vira Falha; <Code>code</Code> e <Code>details</Code> ficam em <Code>raw.detail.process</Code>. 201 sem <Code>processoId</Code> também vira Falha, com alerta interno [22/12/2026]. Falha no envio (termos, processo, rede ou token): o cliente vê só "Não conseguimos enviar sua proposta agora. Tente novamente em instantes."; a mensagem original fica em <Code>raw.detail.message</Code> [22/12/2026]. Antes do envio conferimos os limites da doc: nome 3 a 200, e-mail até 200, celular com DDD (10 ou 11 dígitos), cidade do imóvel até 100, prazo mínimo do Home Equity 12 meses quando a configuração não tiver.</>,
                      <>Home Equity, CEP do imóvel [21/12/2026]: a 1ª tela pede o CEP (obrigatório) e o servidor manda em <Code>dados_imovel.cep_imovel</Code> (00000-000). A doc só exige o tipo do imóvel no CGI, mas o banco Bari recusava sem o CEP. Fica gravado em <Code>simulation_collateral_home.collateral_details.zip_code</Code> e aparece em Garantia no backoffice (tela e PDF).</>,
                      <>Home Equity, estado e cidade pelo CEP [22/12/2026]: com o CEP completo, a 1ª tela busca no ViaCEP (<Code>src/services/viacep.ts</Code>, direto do navegador; só o CEP é enviado) e preenche estado e cidade, que ficam travados (para mudar, o cliente troca o CEP). Durante a consulta todos os campos ficam bloqueados, com o ícone girando no CEP. CEP não encontrado, ViaCEP fora ou mais de 5 s: os dois campos abrem para o cliente escolher, com a lista de cidades do IBGE. Trocar o CEP refaz a busca e substitui os dois. "Não sei o CEP" abre um painel lateral (<Code>CepSearchSheet.tsx</Code>) que acha o CEP por estado, cidade e rua, também no ViaCEP. Abreviações (Av., Prof., Dr.) são completadas; o número, opcional, filtra a lista pela faixa de cada CEP e não é enviado. O ViaCEP devolve no máximo 50 CEPs por busca; depois de toda busca aparece o link do site dos Correios. O endereço digitado ali não é gravado. Ordem dos campos: tipo, CEP, estado, cidade, valor, quitado e saldo devedor.</>,
                      <>Ambiente pela config (<Code>integration_details.partner_environment</Code>); token em <Code>FLOWCREDI_API_KEY</Code>.</>,
                      <>Backoffice e telas [21/12/2026]: o número do processo aparece como "Processo FlowCredi" (antes "Referência (refId)"; o refId é o id da simulação); "Tempo na ocupação" saiu (não é mais pedido e nenhum parceiro usa); UFs e motivos do Car Equity em ordem alfabética, "Outros" no fim; o <Code>seed.sql</Code> não bloqueia mais Galpão no Home Equity ("pode ser qualquer galpão", e-mail da FlowCredi de 26/11).</>,
                      <>Alertas internos por e-mail [21/12/2026], como na Fandi: token recusado (401/403 na API de Termos ou de Processos) e proposta recusada por dado inválido (400, com a mensagem e o <Code>code</Code> da FlowCredi) e processo criado sem <Code>processoId</Code> [22/12/2026]. No webhook: assinatura inválida e token ausente ou recusado na API de Bancos (no máximo um por hora por tipo em cada instância).</>,
                    ],
                  },
                  {
                    q: "Como funciona o aviso de status?",
                    a: <>Rota <Code>financial-gateway-webhook/flowcredi</Code>, evento <Code>bank.status_changed</Code>:</>,
                    bullets: [
                      <>Assinatura HMAC-SHA256 de <Code>{"{timestamp}.{corpo}"}</Code> com <Code>FLOWCREDI_WEBHOOK_SECRET</Code>: horário em segundos e assinatura com o prefixo <Code>sha256=</Code>, como na doc (hexadecimal ou base64, a doc não diz) [22/12/2026]. Limite: 20 chamadas por minuto por IP (429 acima disso; a FlowCredi reenvia). Sem prazo de validade (a doc não define; até 21/12/2026 recusava aviso com mais de 5 minutos). Inválida: 401 e alerta interno; segredo ausente: 503.</>,
                      <>Respostas [21/12/2026]: aviso com defeito (corpo grande, JSON inválido, sem <Code>processId</Code>): 400. Tipo diferente de <Code>bank.status_changed</Code>: 200, ignorado. <Code>processId</Code> que não é nosso: 200 e log. Aviso repetido (mesmo <Code>id</Code>): 200, ignorado. Sem limite de avisos por hora e sem formato exigido para o <Code>processId</Code> (o exemplo da doc é "proc-1").</>,
                      <>Não grava o status do aviso: confirma na Process Bank API. Nosso token ausente ou recusado (401/403): 503 e alerta interno; processo não encontrado (404): 200, ignorado.</>,
                      <>Só grava quando o quadro dos bancos muda (status, etapa, valores, taxas, proposta; a hora sozinha não conta) [21/12/2026]: uma linha em <Code>simulation_updates</Code> e o status da simulação. Dois avisos ao mesmo tempo do mesmo processo são feitos um de cada vez. Erros vão ao log com <Code>logError</Code>.</>,
                      <>Consulta a Process Bank API no ambiente gravado na própria simulação (<Code>raw_payload.partner_environment</Code>, gravado no envio). Sem o campo: produção. As simulações de homologação anteriores a 21/12/2026 receberam <Code>staging</Code> por SQL em 22/12/2026; dev precisa do mesmo SQL. Até 21/12 o ambiente vinha de <Code>orchestrator_configs</Code> e a etapa do status de <Code>status_types</Code>, tabelas que o <Code>db_edge_worker</Code> não pode ler: todo aviso respondia 500 e nenhum status era atualizado. Hoje a etapa vem de <Code>STAGE_OF_STATUS</Code> (<Code>_shared/types.ts</Code>), e o webhook só lê e grava <Code>simulations</Code> e <Code>simulation_updates</Code>.</>,
                      <>A FlowCredi manda o aviso a todos os webhooks cadastrados (dev e homologação). O ambiente onde a simulação não existe responde 200 e ignora.</>,
                      <>De-para do status de cada banco [22/12/2026]: tabela <Code>result_partner_types</Code> (<Code>partner_id</Code> 3, <Code>description</Code> = código da FlowCredi). Cadastrados os 12 status que a FlowCredi informou: NAO_ENVIADO, ENVIANDO, ENVIADO e AGUARDANDO_RETORNO → Enviado; EM_ANALISE, PENDENTE e APROVADO_CONDICIONAL → Em análise; PRE_APROVADO → Pré-aprovado; APROVADO → Aprovada; REPROVADO → Recusada (até 22/12/2026: Negado); CANCELADO → Cancelada; ERRO → Falha. Código sem linha na tabela não conta para o status e gera alerta interno por e-mail ("status de banco sem de-para"); basta cadastrar a linha, sem mudar código. O id da linha que decidiu o status vai em <Code>result_partner_id</Code>.</>,
                      <>Status da simulação = o mais avançado entre os bancos com de-para (ex.: um banco aprovado e outro com erro → Aprovada). Regra nossa: a FlowCredi mandou a lista de status, mas não define qual banco prevalece. Empate (ex.: dois aprovados) [21/12/2026]: o de maior prazo e, nele, a menor taxa de juros; na simulação, a condição principal gravada segue a mesma regra. Provisório: o critério pedido é o CET, que a FlowCredi não informa em nenhuma API. Nenhum banco com de-para → a simulação fica com o status que tinha. A etapa da FlowCredi (<Code>stage</Code>) não é usada: a nossa etapa sai do nosso status.</>,
                      <>Retorno por banco [21/12/2026]: o detalhe da simulação (backoffice) mostra o quadro <b>Retorno dos bancos</b> com o último aviso: banco, <b>Status</b> (o nosso, pelo de-para <Code>result_partner_types</Code> → <Code>status_types</Code>, mesmo padrão da Fandi; código sem de-para → "Sem de-para"), <b>Status/Etapa parceiro</b> (o que a FlowCredi mandou, ex. APROVADO/PRE_ANALISE), valor aprovado, prazo, taxa, nº da proposta no banco, atualizado em e a caixa <b>Retorno do Parceiro / Motivo</b> (igual à Fandi). A tradução é feita na tela, então vale também para avisos antigos. O webhook grava a resposta inteira de cada banco e o aviso inteiro, sem segredos (<Code>raw_payload.event</Code>), desde 21/12/2026; avisos anteriores só têm o resumo. Vem de <Code>simulation_updates.simulation_details.banks</Code>, que <Code>get_backoffice_simulation_details</Code> devolve no histórico (migration genérica <Code>20261221170000</Code>). Sem logo: a FlowCredi devolve bancos que não estão em <Code>financial_institutions</Code>.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            {/* ================================================================ */}
            {/* BANCO DE DADOS                                                   */}
            {/* ================================================================ */}
            <TabsContent value="database" className={tabContentClass}>
              <HelpCard
                title="Tabelas, RLS e migrations"
                description="Como o banco é protegido e como mudar a estrutura sem abrir brecha."
                items={[
                  {
                    q: "Como o RLS protege as tabelas?",
                    a: <>Todas as tabelas de <Code>public</Code> têm RLS ligado: sem política, ninguém lê nem grava. Hoje as políticas são só de leitura; toda gravação passa por Edge Functions (<Code>db_edge_worker</Code>) ou RPCs <Code>security definer</Code>:</>,
                    bullets: [
                      <><Code>Leitura_Staff</Code>: leitura para usuário logado no backoffice cujo cargo (<Code>backoffice_users.role</Code>) está na lista, conferido por <Code>check_user_role(ARRAY[...])</Code>.</>,
                      <><Code>Acesso_Admin_Total</Code>: só admin (domínios permitidos, auditoria de usuários, histórico de login).</>,
                      <>Tabela sem política (ex.: <Code>edge_rate_limits</Code>) só é acessada pelo servidor. Tabela nova: nada para <Code>anon</Code>/<Code>authenticated</Code>; leitura do backoffice por RPC.</>,
                    ],
                  },
                  {
                    q: "Como escrever uma migration sem perder segurança?",
                    a: <>Regras completas no <Code>AGENTS.md</Code> (seção Migrations):</>,
                    bullets: [
                      <>Tabela nova ou recriada declara RLS, políticas, permissões (<Code>revoke all … from anon, authenticated</Code> e depois só o necessário), triggers, chaves estrangeiras e índices.</>,
                      <>Recriar tabela (ex.: <Code>backoffice_users.sbx_login</Code> em 20/11/2026): copiar os dados antes dos triggers, mesmos nomes, tudo entre <Code>begin</Code> e <Code>commit</Code>.</>,
                      <>Funções <Code>security definer</Code> sempre com <Code>search_path</Code> fixo; o SQL vai no comentário <Code>[BANCO]</Code> do arquivo que usa a função.</>,
                      <>O SQL fica em <Code>Claude outputs/</Code> com nome datado e é rodado em cada ambiente; depois, conferir dados, colunas, políticas, triggers, índices e permissões.</>,
                    ],
                  },
                  {
                    q: "Como as visitas se separam das simulações?",
                    a: <>Dois grupos de tabelas:</>,
                    bullets: [
                      <><b>Visitas:</b> <Code>visits</Code>, <Code>visit_updates</Code>, <Code>visit_entities</Code> (dono da visita, um só: índice único <Code>visit_entities_visit_id_key</Code>, de 28/11/2026) e <Code>visit_consents</Code>. Guardam UTMs, IP, navegador e cada passo. Visita sem login fica sem linha em <Code>visit_entities</Code> até o login.</>,
                      <><b>Simulações:</b> <Code>simulations</Code> e as tabelas ligadas a ela (atualizações, garantias, auditoria).</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="RPCs e jobs do banco"
                description="Funções que rodam dentro do Postgres, chamadas pela tela (RPC) ou pelo próprio banco num horário (pg_cron)."
                items={[
                  {
                    q: "O que é uma RPC aqui, e quando usar?",
                    a: <>Uma função do Postgres chamada pela tela (<Code>supabase.rpc('nome', {"{...}"})</Code> ou <Code>POST /rest/v1/rpc/nome</Code>). As do backoffice (<Code>get_backoffice_*</Code>, <Code>save_*</Code>, <Code>create_*</Code>, <Code>toggle_*</Code>) são <Code>security definer</Code>, com <Code>search_path</Code> fixo, e conferem usuário, cargo e escopo:</>,
                    bullets: [
                      <>Uma etapa a menos (tela direto no banco, sem Edge Function no meio).</>,
                      <>Já sabe quem chamou (<Code>auth.jwt()</Code>/<Code>auth.email()</Code>).</>,
                      <>Serve para ler, conferir e gravar algo simples. HMAC, chamada a outro serviço ou processamento em lote ficam em Edge Function.</>,
                    ],
                  },
                  {
                    q: "O que faz a get_backoffice_session()?",
                    a: <>Autoriza o funcionário no backoffice (chamada por <Code>AuthContext.tsx</Code>):</>,
                    bullets: [
                      <>Lê o e-mail de <Code>{"auth.jwt() ->> 'email'"}</Code>, nunca de um parâmetro.</>,
                      <>Busca em <Code>backoffice_users</Code> por <Code>LOWER(email)</Code> e devolve <Code>{"{ error: 'user_does_not_exist' | 'user_inactive' }"}</Code> ou o perfil (<Code>role</Code>, <Code>allowed_partners</Code>, <Code>allowed_products</Code>).</>,
                      <>É o único jeito de a tela ver essa tabela.</>,
                    ],
                  },
                  {
                    q: "O que faz a log_access_event(...)?",
                    a: <>Grava uma linha em <Code>login_history</Code> (de 17/09/2026, que substituiu a antiga Edge Function de mesmo papel):</>,
                    bullets: [
                      <>Parâmetros: <Code>p_event</Code>, <Code>p_success</Code>, <Code>p_origin_page</Code>, <Code>p_origin_function</Code>, <Code>p_failure_reason</Code>. A pessoa vem de <Code>auth.email()</Code>.</>,
                      <>Só aceita eventos da lista (<Code>login</Code>, <Code>refresh</Code>, <Code>logout</Code>, <Code>failed_attempt</Code>, <Code>blocked</Code>, <Code>page_view</Code>, <Code>ui_error</Code>) e páginas da lista (inclui as do Sandbox, desde 20/11/2026, e, desde 23/12/2026, Origem, Rate limit e as de Alertas e Usuários do Screening). Tela nova do backoffice precisa entrar nessa lista; fora dela, a Auditoria grava <Code>/backoffice/unknown_route</Code>.</>,
                      <>Tem limite de chamadas, confere se é funcionário, corta textos longos e identifica aparelho e sistema pelo navegador.</>,
                      <>IP pela regra SBXW-17 e navegador limitado a 500 caracteres (20/11/2026). Execução só para <Code>authenticated</Code>.</>,
                    ],
                  },
                  {
                    q: "O que faz a has_backoffice_access(login)?",
                    a: <>Usada no login do hub para a marca <Code>backofficeAccess</Code> (de 20/11/2026):</>,
                    bullets: [
                      <>Devolve só sim ou não: existe usuário ativo em <Code>backoffice_users</Code> com esse <Code>sbx_login</Code> (sem diferenciar maiúsculas).</>,
                      <><Code>security definer</Code>, <Code>search_path</Code> fixo; execução só para <Code>db_edge_worker</Code>.</>,
                    ],
                  },
                  {
                    q: "De onde vem a localização das visitas e simulações?",
                    a: <>Desde 17/12/2026, na própria gravação: a <Code>captureInfrastructure</Code> chama a <Code>resolveGeoFallback</Code> (<Code>_shared/infrastructure.ts</Code>), que consulta o ipgeolocation.io (secret <Code>IP_GEOLOCATION_API_KEY</Code>):</>,
                    bullets: [
                      <>A tela nunca fica presa: espera de no máximo 2 s; depois de uma falha (sem resposta, recusa, limite do dia) as consultas pausam por 60 s; respostas ficam 1 h na memória da função por IP.</>,
                      <>Sem resposta, sem a chave ou IP local: grava "N/A" e segue. Se o serviço souber só o país, grava o país e "N/A" no estado e na cidade.</>,
                      <>Plano gratuito: 1.000 consultas por dia (zera 00:00 UTC). Passou disso, grava "N/A" até virar o dia.</>,
                      <>O <Code>cf-ipcountry</Code> só chega ao banco. Nas Edge Functions chegam só <Code>cf-connecting-ip</Code>, <Code>cf-ray</Code>, <Code>cf-visitor</Code>, <Code>cf-worker</Code>, <Code>cf-ew-via</Code> e <Code>x-forwarded-*</Code> (diagnóstico de 16/12).</>,
                      <>De 29/11/2026 às 18:39 até 17/12 as gravações ficaram com "N/A" (o serviço anterior não permitia uso comercial).</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Origem?",
                    a: <>Menu Segurança → Origem (<Code>/backoffice/origin</Code>), só admin. Mostra as visitas ao site (<Code>visits</Code>, com e sem login) por país, UF e município, pela RPC <Code>get_backoffice_visit_origins</Code>. Os acessos ao backoffice ficam de fora.</>,
                    bullets: [
                      <><b>Filtro:</b> mês de referência, do mês atual até o da primeira visita. Datas no horário de São Paulo.</>,
                      <><b>Gráficos diários (Pareto 70/30):</b> uma barra por dia, empilhada por origem, com o total em cima. Têm cor própria as origens que, da maior para a menor, somam 70% das visitas do período; o resto fica em "Outros". Usam o mês inteiro ou, no mês em andamento, os últimos 31 dias.</>,
                      <><b>Tabelas mensais:</b> todas as origens, com os 6 meses até o mês de referência, da maior para a menor pelo mês de referência.</>,
                      <><b>Escolha de país e de UF:</b> começa na origem identificada com mais visitas. Gráficos e tabelas têm escolhas separadas.</>,
                      <><b>"Não identificado":</b> visita gravada com "N/A" (pergunta acima). Conta no Pareto e nas tabelas, mas não aparece nas escolhas.</>,
                      <>A RPC devolve só totais, sem IP nem documento. O SQL, explicado e com a versão, fica no topo de <Code>backoffice.origin.lazy.tsx</Code>.</>,
                    ],
                  },
                  {
                    q: "Como funciona a tela Rate limit?",
                    a: <>Menu Segurança → Rate limit (<Code>/backoffice/rate-limit</Code>), só admin, no formato da Auditoria. Mostra as chamadas barradas (erro 429) por passar do limite de cada Edge Function, do site e do backoffice, gravadas em <Code>edge_rate_limit_blocks</Code>.</>,
                    bullets: [
                      <><b>Uma linha</b> por função, IP e janela estourada, com a quantidade de chamadas barradas, o limite e o último bloqueio.</>,
                      <><b>Filtros:</b> período (pelo último bloqueio) e busca por função ou IP. Os cartões do alto seguem os filtros.</>,
                      <><b>Clique na linha:</b> painel com todas as visitas ao site e os acessos ao backoffice daquele IP, numa lista só, por data.</>,
                      <>Os bloqueios ficam 90 dias (job <Code>edge_rate_limits_cleanup</Code>). O limite de cada função fica em <Code>_shared/registry.ts</Code>.</>,
                      <>RPCs <Code>get_backoffice_rate_limit_blocks</Code> e <Code>get_backoffice_ip_transactions</Code>; o SQL, explicado e com a versão, fica no topo de <Code>backoffice.rate-limit.lazy.tsx</Code>.</>,
                    ],
                  },
                  {
                    q: "O que é o job resolver-geo-login-history?",
                    a: <>Job do <Code>pg_cron</Code> que roda a cada 5 minutos:</>,
                    bullets: [
                      <>A <Code>log_access_event</Code> grava o acesso na hora; país, estado e cidade a partir do IP são preenchidos depois, em lote, para não atrasar o login.</>,
                      <>O job chama a Edge Function <Code>log-access</Code> com HMAC (chave única dos jobs, <Code>cron_signing_secret</Code> no Vault).</>,
                      <>A cada execução pega até 30 linhas de <Code>login_history</Code> com cidade "N/A" e consulta cada IP pela <Code>resolveGeoFallback</Code> (ipgeolocation.io). Sem resposta, a linha continua "N/A" e volta na próxima execução.</>,
                      <>Religado em 17/12/2026; de 29/11 a 17/12 ficou desativado (o serviço anterior não permitia uso comercial).</>,
                      <>O país do login do backoffice continua certo: a <Code>log_access_event</Code> roda no banco e lá o <Code>cf-ipcountry</Code> chega.</>,
                      <>Para conferir: <Code>select * from cron.job;</Code> e <Code>select * from cron.job_run_details order by start_time desc;</Code>.</>,
                      <>SQL de configuração do job no topo de <Code>log-access/index.ts</Code>.</>,
                    ],
                  },
                  {
                    q: "Como um e-mail sai da fila (notification_outbox)?",
                    a: <>O job <Code>processar-notificacoes-pendentes</Code> chama a <Code>notification-dispatcher</Code> a cada minuto (SQL no topo de <Code>notification-dispatcher/index.ts</Code>):</>,
                    bullets: [
                      <>Status na fila: <Code>pending</Code> (aguardando) → <Code>processing</Code> (o dispatcher pegou) → <Code>sending</Code> (o gateway travou e está enviando). Enviado, sai da fila e vai para <Code>notifications</Code> com <Code>sent</Code>.</>,
                      <>O dispatcher chama a <Code>notification-gateway</Code> assinando com o <Code>SIGNING_SECRET</Code> (prefixo <Code>notify:</Code>, vale 60 s). Desde 17/12/2026 o corpo leva só o <Code>id</Code>: destinatário, assunto e conteúdo o gateway lê do banco, então nenhum dado do cliente trafega na chamada.</>,
                      <>Trava de envio (17/12/2026): antes de enviar, o gateway passa de <Code>processing</Code> para <Code>sending</Code> numa única operação. Uma chamada repetida, mesmo capturada e reenviada, não consegue travar e responde 409 sem enviar.</>,
                      <>Erro antes do envio terminar (anexo, SMTP): volta para <Code>pending</Code> e tenta de novo; esgotadas as tentativas, <Code>dead_letter</Code> com alerta.</>,
                      <>Enviado mas sem conseguir arquivar: fica em <Code>sending</Code> com "Enviada; falha ao arquivar" em <Code>error_message</Code> e não é reenviado.</>,
                    ],
                  },
                  {
                    q: "Quem recebe os alertas do sistema?",
                    a: <>Desde 23/12/2026, cada alerta vai só para os destinatários ativos do grupo dele. Cadastro em <Code>/backoffice/alerts</Code> (só admin); "Ver grupos" lista os alertas de cada um. Catálogo único: <Code>supabase/functions/_shared/alert-catalog.ts</Code>.</>,
                    bullets: [
                      <><b>Acesso:</b> usuário do backoffice ou do Screening criado ou alterado. Diz quem fez e o que mudou, com os e-mails mascarados.</>,
                      <><b>Integração:</b> token recusado ou ausente, e-mail em <Code>dead_letter</Code>, erro na busca de ofertas e falhas do gate (<Code>SBX_LOADER_FAIL_*</Code>, <Code>ORCHESTRATOR_FAIL_*</Code>, <Code>CONFIG_ERROR</Code>, <Code>GENERIC_ERROR</Code>).</>,
                      <><b>Operação:</b> código FIPE ou Molicar inválido, vendedor não cadastrado, proposta recusada por dado inválido ou sem número de processo, status de banco sem de-para e gate com <Code>OFFER_NOT_FOUND</Code>, <Code>OFFER_NOT_AVAILABLE</Code> ou <Code>BAD_REQUEST</Code>.</>,
                      <><b>Segurança:</b> gate com <Code>SESSION_EXPIRED</Code> ou <Code>GATE_ORIGIN_NOT_ALLOWED</Code>, webhook com assinatura inválida e limite de chamadas ultrapassado (no máximo um por hora para cada função e IP; a tela Rate limit mostra todos).</>,
                      <>Grupo sem destinatário ativo: o alerta vai para todos os ativos, com um aviso no e-mail. O último destinatário ativo não pode ser inativado nem excluído.</>,
                      <>Para conferir: <Code>raw_payload</Code> de <Code>notification_outbox</Code> e <Code>notifications</Code> traz <Code>alert_key</Code> e <Code>alert_group</Code>.</>,
                      <><b>Grupo Wallet Produtos:</b> para entrar no backoffice, a pessoa precisa estar cadastrada e incluída nesse grupo (login pelo Google SAML). A inclusão é pedida pelo formulário de CDA (Controle de Acesso da SBX). Para entrar no Screening, precisa também estar cadastrada no backoffice.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>

            <TabsContent value="screening" className={tabContentClass}>
              <HelpCard
                title="Acesso e perfis"
                description="Quem entra no módulo /backoffice/screening e o que cada perfil pode fazer."
                items={[
                  {
                    q: "Quem entra no Screening?",
                    a: <>Mesmo login do backoffice (Google; em homol, SAML), e só quem está ativo em <Code>screening_users</Code> e em <Code>backoffice_users</Code> (desde 23/12/2026). Inativar a pessoa no backoffice tira também o acesso ao Screening. A sessão vem de <Code>get_screening_session()</Code>.</>,
                    bullets: [
                      <><b>Visualizador</b> (<Code>viewer</Code>): só consulta.</>,
                      <><b>Gerente</b> (<Code>manager</Code>): aprova, retira e dispara a busca diária.</>,
                      <><b>Administrador</b> (<Code>admin</Code>): também altera buscas e filtros e dispara a busca completa.</>,
                    ],
                  },
                  {
                    q: "Onde cadastro os usuários?",
                    a: <>No backoffice, menu Screening → Usuários (<Code>/backoffice/screening-users</Code>), só admin do backoffice. RPCs <Code>get_screening_users</Code> e <Code>save_screening_user</Code> (a gravação passa pela Edge Function <Code>manage-backoffice-users</Code>, que manda o alerta do grupo Acesso). Só fica ativo quem já tem cadastro ativo em Usuários do backoffice. O mesmo diálogo configura o e-mail diário da pessoa. Quem só recebe o e-mail fica em Screening → Alertas. O item "Abrir" do menu abre o Screening (<Code>/backoffice/screening</Code>) em outra aba para quem tem perfil.</>,
                  },
                  {
                    q: "Como a tela lê e grava os dados?",
                    a: <>Só por RPC <Code>security definer</Code> (<Code>get_screening_*</Code>, <Code>save_screening_*</Code>), que conferem o perfil e devolvem erro em código (<Code>{"{ ok: false, error }"}</Code>). As tabelas <Code>screening_*</Code> têm RLS sem acesso direto.</>,
                  },
                ]}
              />

              <HelpCard
                title="Busca na Superbid"
                description="Como os lotes chegam: busca diária no horário, ou manual pelo botão do cabeçalho."
                items={[
                  {
                    q: "Quando a busca roda?",
                    a: <>Todo dia às 20h de Brasília, pelo job <Code>screening-daily</Code> do <Code>pg_cron</Code> (<Code>0 23 * * *</Code> UTC), sempre a Busca completa; e quando um manager ou admin clica em "Buscar na Superbid" (incremental) ou um admin em "Busca completa".</>,
                    bullets: [
                      <>O job chama a Edge Function <Code>screening-daily</Code> com HMAC: chave única dos jobs no Vault (<Code>cron_signing_secret</Code>) e o mesmo valor no secret <Code>CRON_SIGNING_SECRET</Code>. <Code>verify_jwt = false</Code> no <Code>config.toml</Code>.</>,
                      <>O botão chama a Edge Function <Code>screening-run</Code>. Só uma busca por vez (<Code>start_screening_run</Code>).</>,
                      <>Para conferir: <Code>{"select jobname, schedule, active from cron.job where jobname = 'screening-daily';"}</Code></>,
                    ],
                  },
                  {
                    q: "Qual a diferença entre incremental e completa?",
                    a: <>A completa relê todos os lotes (preço, agente, prazo, financiamento) e roda sozinha todo dia às 20h; pelo botão, só admin. A incremental traz só lotes novos, os que passaram a aceitar financiamento e os encerrados, e roda só pelo botão.</>,
                  },
                  {
                    q: "Como a FIPE entra no Screening?",
                    a: <>Carros e caminhões. O valor fica no nosso banco (<Code>screening_offers.fipe_*</Code>); o Código Fipe vai para o Webdesk ao habilitar o financiamento. Serve para o corte "Valor mínimo em % da FIPE" da busca (abaixo disso, Fora dos filtros com o motivo "Abaixo da FIPE": provável sinistro).</>,
                    bullets: [
                      <>Motor: no fim da busca, consulta os pré-selecionados e aprovados ainda sem FIPE (até 60 por execução), pelo título e ano (<Code>_shared/fipe.ts</Code>).</>,
                      <>Fonte: <Code>fipe.parallelum.com.br</Code>, gratuita, 500 consultas por dia sem token (sem secret); reserva: site oficial da FIPE.</>,
                      <>Botão "Consultar FIPE" (só na aba Pré-selecionados: aprovado já tem FIPE): lotes da página ainda sem FIPE, pela Edge Function <Code>fipe-lookup</Code>, para não passar das 500 por dia.</>,
                      <>Mais de uma versão: link "FIPE: escolher versão (N)" na linha do lote. "FIPE não encontrada": link para consultar de novo ou informar o Código Fipe (valor pelo código e o ano do lote). Implementos (ex.: semirreboque) não têm tabela FIPE.</>,
                      <>A busca tenta a tabela da busca e, se não achar, a outra (caminhões ↔ carros; ex.: Kia Bongo na busca Caminhões). Modelo sem a 1ª palavra no nome da FIPE é procurado pelo número (ex.: "Delivery 11.180" → "11-180"). Tração do título ou da descrição (4x2, 4x4…) tira as versões com outra tração; palavras da descrição desempatam (migração de 06/12/2026).</>,
                      <>"Tabela FIPE" da busca (Configuração: Nenhuma, Carros ou Caminhões; <Code>screening_searches.fipe_vehicle_type</Code>, migração de 06/12/2026). Definida: o motor e o botão consultam a FIPE nessa tabela, e o lote só pode ser aprovado com FIPE encontrada (Aprovar desabilitado; o banco recusa com <Code>fipe_required</Code>). Implementos sem tabela FIPE ficam sem aprovação nessa busca. O "Valor mínimo em % da FIPE" é só o corte.</>,
                      <>Sem lotes pendentes na página, o botão vira "Reconsultar FIPE" (lotes com mais de uma versão ou não encontrados). A janela da FIPE mostra a descrição do lote, com tração, E5/E6, eixos e cabine em negrito.</>,
                    ],
                  },
                  {
                    q: "Como funciona o financiamento na Superbid (Habilitar, Voltar, Retirar)?",
                    a: <>Manager ou admin entra na Superbid com o próprio usuário (mesmo login do Webdesk) e o Screening grava o produto no Webdesk em nome da pessoa (Edge Function <Code>screening-financing</Code>).</>,
                    bullets: [
                      <>Aprovados → Habilitar: palavra de financiamento da rota na descrição, Código Fipe e "Aceita financiamento" = Sim. O lote vai para Habilitados. "Habilitar todos (N)" (aba Aprovados): painel lateral com o andamento (total, habilitados, com erro, faltam e os erros); um login para todos os aprovados abertos da busca, um por um.</>,
                      <>Habilitados → Voltar (para Aprovados) ou Retirar (com motivo): tira a palavra da descrição e grava "Aceita financiamento" = Não.</>,
                      <>Financiamento ligado na Superbid = palavra na descrição ou "Aceita financiamento" = Sim; qualquer lote lido nessa situação vai sozinho para Habilitados, mesmo se estava em outra aba. Completo (palavra + Sim + Código Fipe; o código só em carros e caminhões) = Habilitado; faltando algum = Habilitado com erro, com a tag "Falta: …". Nenhum dos dois = Desligado. Habilitado mantém os alertas de Fora dos filtros (AV, vendedor, regras).</>,
                      <>Habilitado com erro → Corrigir (completa no Webdesk palavra, Sim e Código Fipe da FIPE do Screening; sem FIPE encontrada, abre a FIPE antes) ou Retirar (tira a palavra, "Aceita financiamento" = Não, com motivo).</>,
                      <>Ambiente na janela: Produção (os lotes do Screening são de produção) ou Staging (teste).</>,
                      <>Sessão do Webdesk: só nesta aba do navegador, renovada enquanto o Screening está aberto. Login na página toda; na volta, a janela de financiamento reabre por cima da lista, mostra "Entrando no Webdesk…" e continua a ação se ela já tinha sido pedida. Erro da Superbid aparece dentro da janela. "Sair" do Screening sai do Webdesk também.</>,
                      <>Nenhum secret: o login usa o cliente público da Superbid (<Code>platform-client</Code>, PKCE); o token nunca é gravado no banco.</>,
                    ],
                  },
                  {
                    q: "Como o motor funciona?",
                    a: <>Em <Code>_shared/screening-run.ts</Code>, em etapas curtas que se encadeiam (o andamento fica em <Code>screening_runs.progress</Code>):</>,
                    bullets: [
                      <>Lê as páginas de cada busca ativa e grava os lotes (<Code>save_screening_offers</Code>).</>,
                      <>Marca os lotes com a palavra de financiamento, que vem de <Code>orchestrator_configs.offer_query_keyword</Code> (<Code>home_key</Code> = <Code>search_key</Code>).</>,
                      <>Busca completa lida inteira e sem erro: lote que sumiu da listagem vira encerrado ("Encerrado: saiu do site" no histórico). Pela data de fim, encerra sem consultar a Superbid. Depois fecha a execução (<Code>finish_screening_run</Code>). Sem avançar por 5 minutos, a execução é tida como parada.</>,
                      <>O <Code>db_edge_worker</Code> não lê as tabelas <Code>screening_*</Code>: usa só as RPCs do motor.</>,
                    ],
                  },
                ]}
              />

              <HelpCard
                title="Filtros e motivos de exclusão"
                description="Por que um lote fica pré-selecionado ou fora dos filtros."
                items={[
                  {
                    q: "Onde ficam os filtros?",
                    a: <>Em cada busca (<Code>screening_searches</Code>), alterados na tela Buscas e filtros (só admin). Agentes de vendas liberados ficam em <Code>screening_managers</Code> e vendedores rejeitados em <Code>screening_blocked_sellers</Code>.</>,
                  },
                  {
                    q: "Quais são os motivos de exclusão?",
                    a: <>Lote que não passa em algum filtro fica <Code>excluded</Code>, com os motivos em <Code>exclusion_reasons</Code>:</>,
                    bullets: [
                      <>Agente de vendas não liberado; vendedor rejeitado.</>,
                      <>Idade acima do limite; km acima do máximo; valor abaixo do mínimo.</>,
                      <>Subcategoria fora da lista; termo no título ou na descrição.</>,
                      <>Avarias acima do limite; motor ruim no laudo.</>,
                      <>Canal do evento não permitido (<Code>channel_not_allowed</Code>, tag "Canal: GOV"): a API traz todos os canais e a busca define os aceitos (1 Corporativo, 3 Judicial, 4 PME, 5 GOV; vazio = todos) e se evento sem canal passa (ex.: Auto Arremate). O canal fica em <Code>offer_data.channel</Code>. Na lista, o filtro <b>Origem</b> tem 3 opções: AV (AV não liberado), Canal (canal não aceito) e Vendedor (vendedor bloqueado), com quantos lotes cada regra retirou; o clique no aviso "Canal: …" do card filtra pelo canal.</>,
                    ],
                  },
                  {
                    q: "O que acontece quando mudo um filtro?",
                    a: <>A busca é recalculada (<Code>recalculate_screening_search</Code>): cada lote volta a ser pré-selecionado ou excluído com as regras novas. O resumo de cada busca já feita não muda.</>,
                  },
                ]}
              />

              <HelpCard
                title="E-mail diário"
                description="Resumo enviado depois da busca agendada, configurado por pessoa (migração de 07/12/2026)."
                items={[
                  {
                    q: "Quem recebe?",
                    a: <>Duas listas, ambas editadas só por admin do backoffice:</>,
                    bullets: [
                      <>Usuários do Screening ativos com <b>Recebe o e-mail diário</b> ligado (<Code>screening_users.email_enabled</Code>). Desligado, não recebe nada e a configuração fica guardada; o acesso ao módulo não muda. Tela Screening → Usuários.</>,
                      <>Destinatários sem acesso ao módulo (gestores, listas de e-mail): tabela <Code>screening_recipients</Code>, tela Screening → Alertas (<Code>/backoffice/screening-alerts</Code>). Sem exclusão: desativar.</>,
                      <>Mesmo e-mail nas duas listas: um e-mail só, com os alertas somados (com fotos vence só o total e vale a maior quantidade; buscas e dias somados).</>,
                    ],
                  },
                  {
                    q: "O que cada pessoa configura?",
                    a: <>No mesmo editor nas duas telas (<Code>AlertSettingsEditor</Code>):</>,
                    bullets: [
                      <><b>Dias de envio</b> (<Code>send_days</Code>, 1 = seg … 7 = dom, horário de Brasília). Padrão: todos os dias para usuário, seg a sex para destinatário.</>,
                      <><b>Buscas</b> (<Code>search_ids</Code>, vazio = todas). Sem FK (é array): o save valida; busca apagada ou inativa é ignorada.</>,
                      <><b>8 alertas</b> (<Code>email_alerts</Code>, jsonb validado por <Code>screening_valid_email_alerts</Code>): Pré-selecionados novos, Pré-selecionados que já existiam, Novos fora dos filtros, Habilitados novos, Habilitados com erro e Total de habilitados, cada um "Não enviar", "Só a quantidade" ou "Com fotos" (5, 10, 20, 30 ou todos, até 500); e os avisos Busca com falha e Busca sem alterações.</>,
                    ],
                  },
                  {
                    q: "Quais são as regras de envio?",
                    a: <>Só a busca agendada (20h) envia; a manual não.</>,
                    bullets: [
                      <><b>Novos desde o último envio</b> da pessoa (<Code>last_digest_sent_at</Code>); no primeiro, desde o início da execução.</>,
                      <><b>Busca com falha</b>: sai todo dia, mesmo fora dos dias marcados, e não conta como envio.</>,
                      <><b>Sem nada novo e sem pré-selecionado aberto</b>: com o aviso Busca sem alterações ligado, sai esse aviso; sem ele, nada. Não conta como envio.</>,
                      <>Grupo com fotos que não cabe: a contagem vai no título, ex. <i>Pré-selecionados novos (10 de 47)</i>; quando cabe, <i>Habilitados novos (3)</i>.</>,
                      <>Card igual ao da tela (modalidade, encerramento, lote, título, busca, ano, visitas, cidade, vendedor, evento, valor, FIPE, agente, motivos e "Falta"), com <b>Ver na Superbid</b>. <b>Abrir no Screening</b> só aparece se o secret <Code>FRONTEND_URL</Code> (https) existir no projeto.</>,
                    ],
                  },
                  {
                    q: "Como é montado e enviado?",
                    a: <><Code>_shared/screening-email.ts</Code> (chamado pela <Code>screening-daily</Code>/<Code>screening-run</Code> no fim da busca agendada):</>,
                    bullets: [
                      <><Code>get_screening_daily_digest(run_id)</Code>: quem recebe, com <Code>send_today</Code> (calculado no banco, no fuso de Brasília) e <Code>since</Code>.</>,
                      <><Code>get_screening_digest_sections(run_id, since, search_ids)</Code>: as seções de uma janela (até 30 cards por lista; card de <Code>screening_digest_card</Code>).</>,
                      <>Grava na <Code>notification_outbox</Code> (<Code>SCREENING</Code>) e só depois <Code>mark_screening_digest_sent(alvos, generated_at)</Code>. Se gravar falhar, o envio não é marcado e o próximo pega a janela inteira.</>,
                      <>As três funções são só do <Code>db_edge_worker</Code>/<Code>service_role</Code>; as telas usam <Code>get/save_screening_users</Code> e <Code>get/save_screening_recipient(s)</Code>. O envio é do <Code>notification-gateway</Code>. Falha no e-mail não falha a busca.</>,
                    ],
                  },
                ]}
              />
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </div>
  );
}
