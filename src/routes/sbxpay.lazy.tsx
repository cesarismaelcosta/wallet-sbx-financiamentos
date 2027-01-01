/**
 * @fileoverview Conta SBX Pay — como funciona (página pública)
 * @path src/routes/sbxpay.lazy.tsx
 *
 * Explica a conta de pagamento SBX Pay dentro da Wallet SBX: o que é, como abrir,
 * adicionar saldo, pagar um arremate, retirar, encerrar, segurança e perguntas frequentes.
 * Substitui o guia do blog da Superbid.
 *
 * - Página pública: abre com ou sem login. Usa o cabeçalho padrão (`PanelHeader`), com "Voltar"
 *   para a home (`backTo`); com sessão, mostra o avatar e o sol/lua.
 * - Layout no padrão da home: conteúdo `max-w-7xl px-6` abaixo do cabeçalho fixo e rodapé
 *   institucional (#1D1D1B), com a orientação de consulta no site do Banco Central.
 * - Ícones: public/assets/sbxpay/*.webp (versão clara e `-dark`).
 * - Acesso: botão "Como funciona a conta", ao lado de "Entrar na conta", na home (/produtos).
 * - Visita: chegando pela home, a URL já traz `visit_id`/`visit_update_id`. Sem login e sem
 *   visita na URL (link direto, Google, banner), grava a visita anônima pela `public-gateway`
 *   (`callPublicVisit`, com as UTMs da URL) e coloca os ids no início da URL, sem as UTMs.
 *   Sem login, a visita da URL só vale se esta aba guardou a assinatura dela; senão, grava uma nova.
 * - Visita com login [2026-12-17]: MESMO CAMINHO do layout de /produtos (`produtos.lazy.tsx`,
 *   STEP 2 e item 9 do topo). Logado e sem visita na URL (favorito, link colado), pede a visita
 *   ao orquestrador (`VISIT`); se ele responder `PROFILE_UNAVAILABLE` (só cria visita nova com o
 *   login), pede o login com o destino assinado desta página (`callPublicSignin`), apaga a sessão e
 *   vai para o login: depois dele, a pessoa volta para a /sbxpay. Antes, logado sem visita nada era
 *   gravado e o logo, o "Início" e o "Voltar" do cabeçalho esperavam 5 s a visita que nunca vinha
 *   (`waitForPageVisit` em `PanelHeader.tsx`). Enquanto vai para o login, a visita anônima não é gravada.
 * - Falha ao gravar a visita, com login: só apaga a sessão quando o erro é de sessão (`needsLogin`). Com
 *   queda de rede ou erro do servidor, o login continua e a página abre, igual ao layout de /produtos.
 * - "Ainda com dúvidas?": "Fale Conosco (SAC)" abre o portal de suporte da SBX em outra aba.
 * - Textos para o Google em `sbxpay.tsx`.
 *
 * Histórico:
 * - 01/01/2027: visita aberta direto na página grava `utm_source` `sbxpay_direct` (antes, `direct`, o mesmo do padrão sem UTM),
 *   para o gráfico Origem do acesso mostrar "SBX Pay na Wallet".
 * - 30/12/2026: login por cookie: o cabeçalho espera a resposta do servidor, sem mostrar "Entrar" a quem está logado (v211).
 * - 29/12/2026: mancha cinza atrás do desenho da abertura, a mesma da Conta na home (`ArtBlob`) (v189).
 * - 29/12/2026: a fonte dos títulos em itálico é pedida com prioridade (`preloadSerif`), para não trocar na frente do cliente (v177).
 * - 27/12/2026: comentário da tabela de tarifas do cartão: onde fica a tarifa da simulação. Nada muda na tela.
 * - 27/12/2026: queda de rede ou erro do servidor ao abrir a página não apaga mais o login.
 * - 25/12/2026: `as any` trocado por `as never`; comentário de cada classe de estilo em cima dela (v120). Nada muda na tela.
 * - 25/12/2026: comentário de SbxPayPage de volta para cima da função (v110). Nada muda na tela.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute, useNavigate } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PanelHeader } from "@/features/financial-hub/components/layout/PanelHeader";
import { ArtBlob } from "@/features/financial-hub/components/shared/ArtBlob";
import { useFinancialAuth } from "@/integrations/auth/FinancialAuthContext";
import { callOrchestrator, callPublicSignin, callPublicVisit, needsLogin, utmFromUrl, visitSearch, visitSignatureFor } from "@/features/financial-hub/core/services/gateway";
import { getDefaultSbxEnvironment } from "@/services/session";
import { SIGNIN_ROUTE } from "@/config/routes";
import type { CaughtError } from "@/features/financial-hub/components/shared/types";
import { preloadSerif } from "@/lib/fonts";
import { useTheme } from "@/design-system/sbx-design-system-9f1c03/components/ThemeProvider";

export const Route = createLazyFileRoute("/sbxpay")({
  component: SbxPayPage,
});

// =========================================================================
// [CONTEÚDO] Textos da página
// =========================================================================

/** Consulta de instituições autorizadas no site do Banco Central. */
const BCB_URL = "https://www.bcb.gov.br/meubc/encontreinstituicao";

/** Fale Conosco (SAC) da SBX, o mesmo do site da Superbid. */
const SAC_URL = "https://suporte.sbxos.com/portal/";

/** Caminho do ícone em public/assets/sbxpay, com a versão `-dark` no modo noturno. */
const iconSrc = (name: string, dark: boolean) => `/assets/sbxpay/${name}${dark ? "-dark" : ""}.webp`;

/** Características da conta. */
const FEATURES = [
  { icon: "conta_pre_paga", title: "Pré-paga", text: "Você só movimenta o saldo que colocou na conta." },
  { icon: "conta_uma_finalidade", title: "Uma finalidade", text: "Serve para pagar e receber valores de negociações na Superbid." },
  { icon: "conta_titularidade_unica", title: "Titularidade única", text: "Só pode ser usada pelo próprio titular." },
  { icon: "conta_sem_custo", title: "Sem custo", text: "Abertura e manutenção sem custo. O saldo parado não rende juros." },
  { icon: "conta_regulada", title: "Regulada", text: "Emitida pela SBX Pay Instituição de Pagamento Ltda., autorizada pelo Banco Central." },
];

/** Ciclo da conta, em passos. */
const STEPS = [
  {
    title: "Abrir a conta",
    summary: "A conta é criada no cadastro da Superbid, ao aceitar os Termos e Condições de Uso.",
    details: [
      "Pessoa física: maior de 18 anos e residente no Brasil.",
      "Pessoa jurídica: CNPJ ativo, representada por quem tem poderes (sócio, diretor ou procurador).",
      "Prova de vida: verificação facial por foto ou vídeo do rosto.",
      "Depois da aprovação, o acesso é liberado em até 1 dia útil.",
    ],
  },
  {
    title: "Adicionar saldo",
    summary: "Transferência, boleto ou cartão de crédito, conforme as opções de cada evento.",
    details: [
      "O valor só fica disponível depois da compensação: não deixe para a última hora.",
      "O aporte pode ter tarifa conforme a forma escolhida (veja as tarifas nas perguntas frequentes).",
    ],
  },
  {
    title: "Pagar o arremate",
    summary: "Todo pagamento é feito pela conta SBX Pay, em \"Minha Conta\". Nunca por fora nem direto ao vendedor.",
    details: [
      "Leia as Condições de Venda e Pagamento antes do lance: prazo, formas aceitas, comissão e encargos.",
      "Com saldo suficiente, a confirmação é imediata.",
      "Sem saldo total, o checkout permite completar com outra forma disponível.",
      "Fora do prazo, a compra é cancelada e valem as penalidades do evento.",
    ],
  },
  {
    title: "Retirar dinheiro",
    summary: "Em \"Minha Conta\" › \"Retirar dinheiro\", informe o valor e confirme.",
    details: [
      "Só para conta bancária no seu nome, com o mesmo CPF ou CNPJ.",
      "Valores reservados para pagar um arremate só são liberados depois da quitação.",
    ],
  },
  {
    title: "Encerrar a conta",
    summary: "A qualquer momento, sem justificar e sem custo.",
    details: [
      "No site da Superbid: \"Entrar\" › iniciais do nome › \"Minha Conta\" › \"Meu Cadastro\" › \"Encerrar conta\".",
      "Esqueceu a senha? Troque na hora para entrar na conta, sem esforço, pelo computador ou pelo celular, validando sua identidade com biometria facial.",
      "O Registrato do Banco Central pode levar até 30 dias para atualizar.",
      "Encerrar a conta também encerra o acesso à plataforma.",
    ],
  },
];

/** Formas de aporte. */
const DEPOSIT_METHODS = [
  {
    method: "Transferência bancária",
    how: "De uma conta bancária sua para a conta SBX Pay, com os dados informados na Wallet SBX.",
    note: "Só da conta com o mesmo CPF ou CNPJ. Faça com pelo menos 1 dia útil de antecedência do vencimento.",
  },
  {
    method: "Boleto bancário",
    how: "Gere o boleto na plataforma e pague no seu banco.",
    note: "Gere sempre dentro da plataforma, em \"Minha Conta\".",
  },
  {
    method: "Cartão de crédito",
    how: "Visa ou Mastercard do próprio titular, em até 18x quando disponível no evento.",
    note: "O cartão precisa estar no nome do titular da conta.",
  },
];

/** O que a SBX Pay nunca faz. */
const NEVER_ASKS = [
  "Pede senha, dados de cartão ou dados bancários por e-mail, telefone ou outro canal.",
  "Solicita Pix ou pagamento de boleto por WhatsApp.",
  "Envia boleto ou QR Code fora da plataforma.",
];

/** O que o cliente deve fazer. */
const YOUR_PART = [
  "Confira se o endereço é o oficial: www.superbid.net.",
  "Não compartilhe login e senha.",
  "Evite redes Wi-Fi públicas para acessar a conta.",
  "Acompanhe o extrato e avise o atendimento se notar algo que não reconhece.",
];

/** Tarifas por operação (pergunta "Quais são as tarifas da conta SBX Pay?"). */
const TARIFFS = [
  { label: "Pix (QR Code)", value: "Grátis" },
  { label: "Pagamento com saldo", value: "Grátis" },
  { label: "Transferência para adicionar saldo", value: "Grátis" },
  { label: "Transferência para retirar", value: "Grátis" },
  { label: "Boleto para adicionar saldo", value: "R$ 4,90" },
];

/**
 * Acréscimo do pagamento com cartão de crédito, por faixa de parcelas. A simulação do cartão mostra a tarifa cadastrada
 * em Backoffice → Rotas (`rules.payment_fees`): mudou aqui, mudar lá. `tarifa-do-cartao.test.ts` confere o seed.
 */
const CARD_FEES = [
  { installments: "1x", fee: "3%" },
  { installments: "2x a 3x", fee: "10%" },
  { installments: "4x a 6x", fee: "15%" },
  { installments: "7x a 12x", fee: "19%" },
  { installments: "13x a 15x", fee: "22%" },
  { installments: "16x a 18x", fee: "26%" },
];

/** Perguntas frequentes. `tariffs` mostra a tabela de tarifas abaixo do texto. */
const FAQ: { q: string; a: string; tariffs?: boolean }[] = [
  { q: "A SBX Pay é a mesma coisa que a Superbid Pay?", a: "Sim. A Superbid Pay mudou de nome para SBX Pay Instituição de Pagamento Ltda. A empresa, o CNPJ e a conta são os mesmos." },
  { q: "A conta SBX Pay é segura?", a: "Sim. É emitida por instituição de pagamento autorizada pelo Banco Central, exige verificação de identidade com prova de vida e todas as transações acontecem dentro da plataforma." },
  { q: "Não lembro de ter aberto uma conta. Isso é golpe?", a: "Não. A conta é criada junto com o cadastro na Superbid, mesmo que você nunca tenha dado um lance. Se não pretende usar a plataforma, pode encerrá-la quando quiser." },
  { q: "Quais são as tarifas da conta SBX Pay?", a: "A abertura e a manutenção da conta não têm custo. Cada operação tem a tarifa abaixo.", tariffs: true },
  { q: "A conta SBX Pay é uma conta corrente?", a: "Não. É uma conta de pagamento pré-paga, só para pagar e receber valores de negociações na Superbid. Não oferece crédito e o saldo não rende juros." },
  { q: "Posso pagar um arremate direto para o vendedor?", a: "Não. Todos os pagamentos são feitos pela conta SBX Pay, dentro da plataforma. Desconfie de qualquer pedido de pagamento por fora." },
  { q: "Posso transferir dinheiro da conta de outra pessoa?", a: "Não. Transferências e retiradas só são aceitas entre contas com o mesmo CPF ou CNPJ do titular." },
  { q: "Fiz uma transferência e o saldo não apareceu. E agora?", a: "O valor só fica disponível após a compensação bancária. Faça a transferência com pelo menos 1 dia útil de antecedência do vencimento. Se o prazo já passou, fale com o atendimento." },
  { q: "Por que não consigo retirar todo o meu saldo?", a: "Provavelmente parte dele está reservada para pagar um arremate. Esse valor é liberado depois que a compra é quitada. Confira no extrato da Wallet SBX." },
  { q: "Tive um erro na hora de pagar o lote. O que faço?", a: "Tente novamente mais tarde e, se continuar, fale com o atendimento antes do vencimento, informando o número do evento e do lote. Nunca pague por boleto ou Pix recebido fora da plataforma." },
  { q: "A conta fica ativa para sempre?", a: "Não. A conta fica ativa por 6 meses a partir da última transação. Depois disso, é inativada, com aviso prévio." },
  { q: "Por que a SBX Pay aparece no meu Registrato?", a: "Porque a conta é criada com o cadastro e, como toda conta em instituição regulada, é informada ao Banco Central. Pode aparecer como SBX Pay Instituição de Pagamento Ltda. ou Superbid Pay IP Ltda., CNPJ 35.084.163/0001-84." },
  { q: "Encerrei a conta, mas ela ainda aparece no Registrato.", a: "O Banco Central pode levar até 30 dias para atualizar a data de término. Depois desse prazo, a conta aparece como encerrada." },
];

// =========================================================================
// [ESTILO] Classes repetidas (mesmo padrão da home)
// =========================================================================

/** Título de bloco em caixa-alta. */
const blockTitleClass = "font-mono text-[11px] md:text-[13px] uppercase tracking-[0.18em] text-neutral-900 dark:text-neutral-100";
/** Caixa cinza dos cartões. */
const boxClass = "bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-none";

// =========================================================================
// [PÁGINA]
// =========================================================================

/** Resposta da pergunta de tarifas: operações e cartão em duas colunas (uma no celular), com linhas finas. */
function TariffsTable() {
  const rowClass =
    "flex items-center justify-between gap-4 py-2 border-b border-neutral-200 dark:border-neutral-800 last:border-b-0 text-[13px] md:text-sm";
  const valueClass = "text-neutral-900 dark:text-neutral-100 whitespace-nowrap";
  return (
    <div className="pb-5 space-y-4">
      <div className="grid gap-6 md:grid-cols-2 md:gap-10">
        <div>
          <p className={`${blockTitleClass} mb-1`}>Operações</p>
          <dl className="text-neutral-600 dark:text-neutral-400">
            {TARIFFS.map((t) => (
              <div key={t.label} className={rowClass}>
                <dt>{t.label}</dt>
                <dd className={valueClass}>{t.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <p className={`${blockTitleClass} mb-1`}>Cartão de crédito</p>
          <dl className="text-neutral-600 dark:text-neutral-400">
            {CARD_FEES.map((c) => (
              <div key={c.installments} className={rowClass}>
                <dt>{c.installments}</dt>
                <dd className={valueClass}>+{c.fee}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <p className="text-[12px] md:text-[13px] text-neutral-500 dark:text-neutral-400">
        Exemplo: R$ 1.000 em 12x são 12 parcelas de R$ 99,17.
      </p>
    </div>
  );
}

/** Página pública "Conta SBX Pay: como funciona". */
function SbxPayPage() {
  preloadSerif();
  const navigate = useNavigate();
  const { sessionToken, userProfile, logout, isLoading } = useFinancialAuth();
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const nightMode = mounted && resolvedTheme === "dark";

  // Visita da página (uma vez por abertura): sem login, a anônima; com login, a do orquestrador,
  // no mesmo caminho do layout de /produtos (ver o topo do arquivo)
  const visitRequested = useRef(false);
  // Indo para o login: não grava mais nada nesta abertura (nem a visita anônima)
  const isRedirecting = useRef(false);
  useEffect(() => {
    if (!mounted || isLoading || visitRequested.current || isRedirecting.current) return;
    const searchParams = new URLSearchParams(window.location.search);

    if (sessionToken) {
      // Com login: a visita da URL (ids completos) vale; sem ela, pede ao orquestrador
      const visitId = searchParams.get("visit_id");
      if (visitId && searchParams.get("visit_update_id")) return;
      visitRequested.current = true;
      const currentHref = window.location.href;
      callOrchestrator(
        {
          action: "VISIT",
          environment: getDefaultSbxEnvironment(),
          target_url: "/sbxpay",
          origin_url: currentHref,
          ...(visitId ? { visit_id: visitId } : {}),
          interaction_context: {
            origin_url: currentHref,
            ...utmFromUrl({ utm_source: "sbxpay_direct", utm_medium: "organic", utm_campaign: "sbxpay_direct" }),
          },
        },
        "POST",
      )
        .then((postData) => {
          if (postData?.url) {
            // Visita gravada: ids no início da URL e UTMs fora (já estão na visita)
            const visitUrl = new URL(postData.url, window.location.origin);
            navigate({ to: visitUrl.pathname as never, search: visitSearch(postData.url) as never, replace: true });
          } else if (postData?.fallback_url) {
            // O servidor exigiu login: só pathname+search (nunca outro site)
            const fallbackUrl = new URL(postData.fallback_url, window.location.origin);
            navigate({
              to: fallbackUrl.pathname as never,
              search: Object.fromEntries(fallbackUrl.searchParams.entries()) as never,
              replace: true,
            });
          }
        })
        .catch(async (caught: unknown) => {
          const err = caught as CaughtError;
          if (isRedirecting.current) return;
          // Falha que não é de sessão: mantém o login e a página aberta; nova tentativa na próxima abertura
          if (!needsLogin(err)) {
            visitRequested.current = false;
            console.error("[SBX Pay] Falha ao gravar a visita; o login continua:", err?.code || "sem código");
            return;
          }
          isRedirecting.current = true;
          // Logado sem visita na URL: login com volta para esta página. O destino assinado é
          // pedido antes de apagar a sessão (a `public-gateway` não usa sessão).
          if (err?.code === "PROFILE_UNAVAILABLE") {
            try {
              const signinUrl = new URL(
                await callPublicSignin({ target_url: window.location.pathname + window.location.search }),
                window.location.origin,
              );
              logout();
              navigate({
                to: signinUrl.pathname as never,
                search: Object.fromEntries(signinUrl.searchParams.entries()) as never,
                replace: true,
              });
              return;
            } catch (signinErr: unknown) {
              // Sem o destino assinado, segue o caminho de sempre (abaixo). Só o código do erro.
              console.error("[SBX Pay] Falha ao pedir o login com volta:", (signinErr as CaughtError)?.code || "sem código");
            }
          }
          // Erro de sessão, mesmo fim do layout de /produtos: apaga a sessão e vai para o login do servidor
          logout();
          const fallbackUrl = err?.fallback_url || err?.response?.data?.fallback_url || err?.data?.fallback_url;
          if (fallbackUrl) {
            const fallbackUrlObj = new URL(fallbackUrl, window.location.origin);
            navigate({
              to: fallbackUrlObj.pathname as never,
              search: Object.fromEntries(fallbackUrlObj.searchParams.entries()) as never,
              replace: true,
            });
          } else {
            navigate({ to: SIGNIN_ROUTE, replace: true });
          }
        });
      return;
    }

    // Sem login: visita anônima só vale se esta aba guardou a assinatura dela; senão, grava uma nova
    if (searchParams.get("visit_update_id") && visitSignatureFor(searchParams.get("visit_id"))) return;
    visitRequested.current = true;
    callPublicVisit({
      target_url: "/sbxpay",
      origin_url: window.location.href,
      visit_id: searchParams.get("visit_id"),
      interaction_context: utmFromUrl({ utm_source: "sbxpay_direct", utm_medium: "organic", utm_campaign: "sbxpay_direct" }),
    })
      .then((visit) => {
        // Visita gravada: ids no início da URL e UTMs fora (já estão na visita)
        navigate({ to: "/sbxpay", search: visitSearch(visit.url) as never, replace: true });
      })
      .catch(() => {
        // A página continua funcionando sem visita; nova tentativa na próxima abertura
        visitRequested.current = false;
      });
  }, [mounted, isLoading, sessionToken, navigate, logout]);

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 antialiased font-sans overflow-x-hidden rounded-none transition-colors">
      {/* Cabeçalho padrão do app (logo leva à home; avatar e sol/lua com sessão) */}
      <PanelHeader
        showNav={false}
        showAuth={true}
        backTo="/produtos"
        sessionToken={mounted ? sessionToken : undefined}
        authPlaceholder={mounted && isLoading}
        userData={userProfile}
        onLogout={() => logout({ purgeEnv: true })}
        onNavigate={(path) => navigate({ to: path as never })}
        nightMode={nightMode}
        onToggleNightMode={() => setTheme(nightMode ? "light" : "dark")}
      />

      <main className="max-w-7xl mx-auto px-6 pt-28 pb-14 md:pt-32 md:pb-20 space-y-14 md:space-y-20">
        {/* 1. Abertura */}
        <section className="flex flex-col lg:flex-row items-center gap-8">
          <div className="flex-1 space-y-4 text-center lg:text-left">
            <div className="inline-flex items-center space-x-2 fill-gradient px-3 py-1 rounded-full text-white text-[10px] font-bold uppercase tracking-wider">
              <span>AUTORIZADA PELO BANCO CENTRAL</span>
            </div>
            <h1 className="text-2xl md:text-4xl font-bold tracking-tight leading-[1.15]">
              Conta SBX Pay: <span className="serif font-normal">como funciona.</span>
            </h1>
            <p className="text-sm md:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed max-w-2xl mx-auto lg:mx-0">
              É por ela que passam todos os pagamentos feitos na Superbid, dentro da Wallet SBX. Veja como abrir,
              adicionar saldo, pagar uma compra, retirar dinheiro e, se quiser, encerrar a conta.
            </p>
          </div>
          <div className="relative w-56 md:w-64 shrink-0">
            <ArtBlob art="conta" className="h-[105%]" />
            {/* `dark:invisible` e `key`: no escuro, o desenho claro (o HTML do servidor não sabe o tema) não aparece sobre a mancha */}
            <img
              key={nightMode ? "dark" : "light"}
              src={nightMode ? "/assets/home/conta-dark-240.webp" : "/assets/home/conta-240.webp"}
              width={240}
              height={222}
              alt="Conta SBX Pay"
              decoding="async"
              className={nightMode ? "relative w-full h-auto object-contain" : "relative mix-blend-multiply dark:invisible w-full h-auto object-contain"}
            />
          </div>
        </section>

        {/* 2. Wallet x conta */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className={`${boxClass} p-5 space-y-2`}>
            <h2 className={blockTitleClass}>Wallet SBX</h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              O ambiente financeiro da SBX, onde você acompanha pagamentos, saldo e o histórico das suas negociações.
            </p>
          </div>
          <div className={`${boxClass} p-5 space-y-2`}>
            <h2 className={blockTitleClass}>Conta SBX Pay</h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              A conta de pagamento que funciona dentro da Wallet, emitida pela SBX Pay Instituição de Pagamento Ltda.
              (antiga Superbid Pay), autorizada pelo Banco Central do Brasil.
            </p>
          </div>
        </section>

        {/* 3. Características */}
        <section className="space-y-5">
          <h2 className="text-xl md:text-2xl font-bold tracking-tight">
            O que você <span className="serif font-normal">precisa saber.</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {FEATURES.map(({ icon, title, text }) => (
              <div key={title} className={`${boxClass} p-4 space-y-2`}>
                {/* Ícones com a mesma altura (48px); a largura acompanha o desenho (o "Sem custo" é mais largo) */}
                <img src={iconSrc(icon, nightMode)} height={48} alt="" aria-hidden="true" decoding="async" className="h-12 w-auto" />
                <h3 className="text-sm font-semibold">{title}</h3>
                <p className="text-[13px] text-neutral-600 dark:text-neutral-400 leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Ciclo em 5 passos */}
        <section className="space-y-5">
          <h2 className="text-xl md:text-2xl font-bold tracking-tight">
            Da <span className="serif font-normal">abertura</span> ao <span className="serif font-normal">encerramento.</span>
          </h2>
          <ol className="space-y-3">
            {STEPS.map((p, i) => (
              <li key={p.title}>
                <details className={`${boxClass} group`}>
                  <summary className="flex items-start gap-4 p-4 cursor-pointer list-none">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full fill-gradient text-white text-sm font-bold">
                      {i + 1}
                    </span>
                    <span className="flex-1">
                      <span className="block text-sm md:text-base font-semibold">{p.title}</span>
                      <span className="block text-[13px] text-neutral-600 dark:text-neutral-400 mt-0.5">{p.summary}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 mt-1 text-neutral-500 transition-transform group-open:rotate-180" strokeWidth={1.5} />
                  </summary>
                  <ul className="px-4 pb-4 pl-16 space-y-1.5 list-disc text-[13px] text-neutral-600 dark:text-neutral-400 leading-relaxed">
                    {p.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ol>
        </section>

        {/* 5. Como adicionar saldo */}
        <section className="space-y-5">
          <h2 className="text-xl md:text-2xl font-bold tracking-tight">
            Como adicionar <span className="serif font-normal">saldo.</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {DEPOSIT_METHODS.map((a) => (
              <div key={a.method} className={`${boxClass} p-4 space-y-3`}>
                <h3 className={blockTitleClass}>{a.method}</h3>
                <p className="text-[13px] text-neutral-600 dark:text-neutral-400 leading-relaxed">{a.how}</p>
                <p className="text-[12px] text-neutral-900 dark:text-neutral-100 border-l-2 border-[#2246A7] pl-2 leading-relaxed">
                  {a.note}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 6. Saldo reservado */}
        <section className={`${boxClass} p-5 md:p-6 flex gap-4`}>
          <img src={iconSrc("conta_saldo_reservado", nightMode)} width={40} height={40} alt="" aria-hidden="true" decoding="async" className="w-10 h-10 shrink-0" />
          <div className="space-y-2">
            <h2 className="text-base md:text-lg font-bold">Por que parte do saldo fica reservada depois do arremate?</h2>
            <p className="text-[13px] md:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Ao arrematar, o valor da compra, das comissões e dos encargos fica reservado automaticamente; o restante
              continua livre. É uma garantia para o vendedor, liberada assim que a compra é quitada. Acompanhe em
              "Minha Conta" › "Acessar conta digital" › "Extrato".
            </p>
          </div>
        </section>

        {/* 7. Segurança */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 rounded-none p-5 space-y-3">
            <div className="flex items-center gap-2">
              <img src={iconSrc("conta_sbxpay_nunca", nightMode)} width={40} height={40} alt="" aria-hidden="true" decoding="async" className="w-10 h-10" />
              <h2 className={blockTitleClass}>A SBX Pay nunca</h2>
            </div>
            <ul className="space-y-2 text-[13px] text-neutral-700 dark:text-neutral-300 leading-relaxed list-disc pl-5">
              {NEVER_ASKS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <p className="text-[12px] text-neutral-600 dark:text-neutral-400">
              Recebeu algo assim? Não responda e denuncie pelo Canal de Ética do Grupo Superbid.
            </p>
          </div>
          <div className={`${boxClass} p-5 space-y-3`}>
            <div className="flex items-center gap-2">
              <img src={iconSrc("conta_sua_parte", nightMode)} width={40} height={40} alt="" aria-hidden="true" decoding="async" className="w-10 h-10" />
              <h2 className={blockTitleClass}>Faça a sua parte</h2>
            </div>
            <ul className="space-y-2 text-[13px] text-neutral-600 dark:text-neutral-400 leading-relaxed list-disc pl-5">
              {YOUR_PART.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* 8. Perguntas frequentes */}
        <section className="space-y-5">
          <h2 className="text-xl md:text-2xl font-bold tracking-tight">
            Perguntas <span className="serif font-normal">frequentes.</span>
          </h2>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border-y border-neutral-200 dark:border-neutral-800">
            {FAQ.map((f) => (
              <details key={f.q} className="group">
                <summary className="flex items-center justify-between gap-4 py-4 cursor-pointer list-none text-sm md:text-[15px] font-medium">
                  {f.q}
                  <ChevronDown className="w-4 h-4 shrink-0 text-neutral-500 transition-transform group-open:rotate-180" strokeWidth={1.5} />
                </summary>
                <p className="pb-4 text-[13px] md:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">{f.a}</p>
                {f.tariffs && <TariffsTable />}
              </details>
            ))}
          </div>
        </section>

        {/* 9. Ajuda */}
        <section className={`${boxClass} p-5 md:p-6`}>
          <div className="flex gap-4">
            <img src={iconSrc("conta_duvidas", nightMode)} width={40} height={40} alt="" aria-hidden="true" decoding="async" className="w-10 h-10 shrink-0" />
            <div className="space-y-1">
              <h2 className="text-base md:text-lg font-bold">Ainda com dúvidas?</h2>
              <p className="text-[13px] md:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                Comece pelo{" "}
                <a
                  href={SAC_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-neutral-900 dark:text-neutral-100 underline underline-offset-2 decoration-neutral-400 hover:decoration-neutral-900 dark:hover:decoration-neutral-100"
                >
                  Fale Conosco (SAC)
                </a>
                . Se já foi atendido e o problema não foi resolvido, fale com a
                Ouvidoria SBX Pay: <strong className="text-neutral-900 dark:text-neutral-100 whitespace-nowrap">0800 800 0044</strong>, em dias
                úteis, das 9h às 17h, com o protocolo do último atendimento.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Rodapé institucional (#1D1D1B), mesmo da home, com a orientação do Banco Central */}
      <footer className="w-full py-10 mt-auto bg-[#1D1D1B] border-t border-neutral-800 text-white rounded-none">
        <div className="container mx-auto px-6 flex flex-col items-center gap-4 text-center">
          <img
            src="/assets/home/sbx-e-trade-white.png"
            alt="SBX e-trade"
            loading="lazy"
            decoding="async"
            className="h-16 w-16 md:h-20 md:w-20 object-contain"
          />
          <div className="flex flex-col gap-1 max-w-xl text-[11px] font-mono text-neutral-400">
            <p className="font-medium text-white">&copy; 2026 SBX Pay. Todos os direitos reservados.</p>
            <p className="leading-relaxed">
              SBX Pay Instituição de Pagamento Ltda. é uma instituição autorizada e regulada pelo Banco Central do
              Brasil.
            </p>
            <p className="leading-relaxed">
              Em caso de dúvida, confira no site do Banco Central, em{" "}
              <a
                href={BCB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-white underline underline-offset-2 decoration-neutral-500 hover:decoration-white"
              >
                Encontre uma instituição
              </a>
              : procure por "SBX Pay".
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
