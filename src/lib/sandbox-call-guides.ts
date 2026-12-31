/**
 * @fileoverview Guias "Código da chamada" do Sandbox (backoffice)
 * @path src/lib/sandbox-call-guides.ts
 *
 * Monta o conteúdo do painel lateral "Código da chamada" de cada botão do Sandbox, em 4 abas:
 * 1. Como funciona: o comportamento da chamada (formulário, fetch ou ponte /gate) e os erros.
 * 2. Como o Sandbox chama: o código que o botão envia, com os valores reais e a tabela de campos.
 * 3. Como a Superbid deve chamar: o código para o site, com os campos que existem lá (`access_token`
 *    da sessão da Superbid, `offerId` da página, `location.href`), de acordo com a jornada: botão
 *    "Simular" da oferta, banners (home e listas) e produtos diretos (empréstimos e seguros).
 * 4. Como testar: cenários felizes e de erro, com o código de Console pronto (mesmo formato do
 *    manual de homologação), usando o endereço do ambiente aberto.
 *
 * Também guarda os banners da Wallet SBX nos sites da SBX (`SBX_BANNERS`), os destinos de Minhas simulações
 * (`SIMULATION_CALLS`, montados de `SIMULATION_FLOWS`) e as UTMs padrão.
 * O token nunca aparece: sempre texto de exemplo (`TOKEN_PLACEHOLDER`).
 * A Ajuda (aba "Como a Superbid chama a Wallet") usa os mesmos campos, endereços e códigos daqui.
 *
 * Histórico:
 * - 30/12/2026: texto do `x-session-token` com o login por cookie (v211).
 * - 28/12/2026: destinos de Minhas simulações (`SIMULATION_CALLS`) e o guia deles (`buildSimulationsGuide`).
 * - 25/12/2026: endereço de produção igual em DEV e homologação: https://servicosfinanceiros.sbxos.com (v122).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { HOME_ROUTE } from "@/config/routes";
import { SIMULATION_FLOWS } from "@/features/financial-hub/simulations/simulation-rules";

// ============================================================================
// ENDEREÇOS, UTMs E TEXTOS DE EXEMPLO
// ============================================================================

/** Endereço de produção da Wallet SBX (o que vai no site da Superbid). */
export const PRODUCTION_ORIGIN = "https://servicosfinanceiros.sbxos.com";

/** UTMs dos banners da Wallet SBX nos sites da SBX. */
export const BANNER_UTM_SOURCE = "superbid";
export const BANNER_UTM_MEDIUM = "banner";

/** UTMs do botão "Simular financiamento" da página da oferta na Superbid. */
export const OFFER_BUTTON_UTM = {
  utm_source: "superbid",
  utm_medium: "botao_oferta",
  utm_campaign: "simular_financiamento",
} as const;

/** Texto de exemplo no lugar do token (o valor real nunca aparece na tela). */
export const TOKEN_PLACEHOLDER = "<token de acesso da Superbid>";

/** O que é cada campo das chamadas (tabela abaixo de cada código). */
export const CALL_FIELD_HELP: Record<string, string> = {
  auth_token:
    "Token de acesso da Superbid da pessoa logada. Vai só no corpo do formulário, nunca na URL. A função troca por uma sessão da Wallet.",
  "x-access-token": "Header com o token de acesso da Superbid (chamada fetch). Mesmo papel do auth_token do formulário.",
  environment:
    "Ambiente da Superbid onde a pessoa está logada: production ou staging. Sem ele, a ponte /gate usa o ambiente do app.",
  offer_id: "Lote (oferta) da Superbid que será simulado.",
  product_id:
    "Produto da Wallet (ex.: 2 Carros, 5 Caminhões, 6 Home Equity, 7 Car Equity, 8 Cartão, 9 Seguro Auto). Sem ele, o orquestrador descobre o produto pelo lote.",
  target_url: "Página da Wallet que abre depois de entrar (só caminho interno do app, ex.: /produtos/ofertas?flow=Veículos).",
  return_uri: "Página para onde a pessoa volta se der erro (normalmente a página onde estava o botão).",
  utm_source:
    "Origem do acesso: quem mandou a pessoa (ex.: superbid, sandbox). Na ponte /gate, sem UTMs, vira o domínio de quem chamou.",
  utm_medium: "Meio do acesso (ex.: banner, botao_oferta, referral). Na ponte /gate, sem UTMs, vira gate.",
  utm_campaign: "Campanha ou botão específico (ex.: wallet_veiculos). É o que separa cada banner ou botão no relatório de visitas.",
  flow:
    "Lista de ofertas a abrir (Veículos, Carros, Caminhões, Imóveis, Cartão). Em Minhas simulações, o produto a abrir (Cartão, Veículos, Imóveis, Empréstimos, Home Equity, Car Equity, Seguros).",
  "x-session-token":
    "Header com o token de sessão da Wallet (emitido no login). Com o site e a API no mesmo domínio, vai num cookie HttpOnly em vez do header.",
  Authorization: "Chave pública do projeto Supabase. Não é sessão: o servidor a ignora para identificar a pessoa.",
  username: "Login da Superbid (e-mail, login ou CPF) digitado no formulário do Sandbox.",
  password: "Senha da Superbid digitada no formulário. Vai só para a Superbid, nunca para a Wallet.",
  grant_type: "Tipo de login OAuth da Superbid (usuário e senha).",
  client_id: "Identificador do site na Superbid (o mesmo da loja da Superbid).",
  portalid: "Portal da Superbid (2 = Superbid Brasil).",
  "x-exchange-token": "Token de troca (60 segundos) devolvido na primeira chamada; trocado pela sessão na segunda.",
};

/** Problemas comuns nos testes (mesma tabela do manual de homologação). */
export const COMMON_PROBLEMS: { what: string; cause: string; fix: string }[] = [
  {
    what: "Abre a página antiga de financiamento da Superbid",
    cause: "A página recarregou e o código do Console se perdeu",
    fix: "Cole o código de novo e clique",
  },
  { what: "Vai para o login da Superbid", cause: "Não está logado na Superbid", fix: "Faça login e repita" },
  { what: "Esta oferta não está mais disponível", cause: "Oferta encerrada ou inexistente", fix: "Use uma oferta aberta" },
  {
    what: "Volta para a tela de login do Lovable",
    cause: "Homologação privada no Lovable (teste pela Superbid)",
    fix: "Use o teste pelo Sandbox, ou entre no Lovable com uma conta com acesso",
  },
  {
    what: "Erro \"Invalid or unexpected token\" no Console",
    cause: "Código copiado de um documento (aspas curvas)",
    fix: "Copie pelo botão \"Copiar código\" deste painel",
  },
  {
    what: "Nada acontece ao colar o código",
    cause: "O Chrome bloqueia colar no Console na primeira vez",
    fix: "Digite allow pasting, Enter, e cole de novo",
  },
  { what: "A aba nova não abre", cause: "Pop-up bloqueado", fix: "Libere pop-ups do site na barra de endereço" },
];

// ============================================================================
// TIPOS DO PAINEL
// ============================================================================

/** Um bloco de código do painel: título, explicação, código e campos explicados. */
export interface GuideCode {
  title: string;
  text: string;
  code: string;
  /** Campos enviados (nome → valor), explicados em tabela abaixo do código. */
  fields?: Record<string, string>;
}

/** Um cenário de teste: feliz ou de erro, com passos, resultado esperado e código de Console. */
export interface GuideTest {
  title: string;
  kind: "feliz" | "erro";
  steps: string[];
  expected: string;
  /** Código para colar no Console (teste pela página da Superbid). */
  code?: string;
}

/** Conteúdo completo do painel "Código da chamada" (as 4 abas). */
export interface CallGuide {
  title: string;
  how: string[];
  sandbox: GuideCode[];
  superbid: GuideCode[];
  /** Observação quando a Superbid não faz essa chamada. */
  superbidNote?: string;
  tests: GuideTest[];
}

/** Dados do ambiente aberto, para montar os códigos. */
export interface GuideContext {
  /** Endereço do app aberto (homol, dev ou produção). */
  appOrigin: string;
  /** Endereço da Edge Function financial-gateway-gate deste ambiente. */
  gatewayUrl: string;
  /** Ambiente da Superbid escolhido no Sandbox. */
  environment: "staging" | "production";
  /** Página do Sandbox (return_uri dos botões). */
  returnUri: string;
}

// ============================================================================
// BANNERS DA WALLET SBX NOS SITES DA SBX
// ============================================================================

/** Banner da prateleira: imagem, destino no app e campanha (UTM). */
export interface SbxBanner {
  key: string;
  /** Texto do banner (texto alternativo da imagem). */
  alt: string;
  image: string;
  width: number;
  height: number;
  /** Destino no app, sem UTMs. */
  path: string;
  campaign: string;
  /** `wide`: largura toda; `half`: lado a lado. */
  layout: "wide" | "half";
  /** Seção da home do mesmo produto (`?secao=`): opção de destino em vez da lista de ofertas. */
  homeSection?: string;
}

/** Parâmetro da home com a seção a abrir rolada (`produtos.index.lazy.tsx`, `SECTION_PARAM`). */
export const HOME_SECTION_PARAM = "secao";

/** Banners da Wallet SBX (imagens em public/assets/banners). */
export const SBX_BANNERS: SbxBanner[] = [
  {
    key: "home",
    alt: "Mais facilidade para pagar suas compras na Superbid. Use seu saldo na Wallet SBX, Boleto Bancário, Transferência Bancária ou parcele no cartão em até 18x.",
    image: "/assets/banners/wallet-pagamento-1600.webp",
    width: 1600,
    height: 278,
    path: HOME_ROUTE,
    campaign: "wallet_home",
    layout: "wide",
  },
  {
    key: "veiculos",
    alt: "Financie seu veículo. Carros e Caminhões com opções sob medida para você. Faça uma simulação gratuita.",
    image: "/assets/banners/wallet-veiculos-678.webp",
    width: 678,
    height: 208,
    path: `${HOME_ROUTE}/ofertas?flow=Veículos`,
    campaign: "wallet_veiculos",
    layout: "half",
    homeSection: "veiculos",
  },
  {
    key: "cartao",
    alt: "Mais facilidade para pagar suas compras na Superbid. Parcele no cartão em até 18x.",
    image: "/assets/banners/wallet-cartao-465.webp",
    width: 465,
    height: 208,
    path: `${HOME_ROUTE}/ofertas?flow=Cartão`,
    campaign: "wallet_cartao",
    layout: "half",
    homeSection: "cartao",
  },
];

/** O que um link ou POST de página precisa: destino no app, sem UTMs, e a campanha. */
export type PageCall = Pick<SbxBanner, "key" | "path" | "campaign">;

/** Um destino de Minhas simulações: sem parâmetro ou um produto (`?flow=`). */
export interface SimulationCall extends PageCall {
  label: string;
  /** Onde a tela abre. */
  opens: string;
}

/** Destinos de Minhas simulações: a chamada sem parâmetro e uma por nome de `SIMULATION_FLOWS`. A campanha é uma só. */
export const SIMULATION_CALLS: SimulationCall[] = ["", ...SIMULATION_FLOWS.map((item) => item.flow)].map((flow) => ({
  key: `simulacoes_${flow}`,
  path: flow ? `${HOME_ROUTE}/simulacoes?flow=${flow}` : `${HOME_ROUTE}/simulacoes`,
  campaign: "wallet_minhas_simulacoes",
  label: flow || "Sem parâmetro",
  opens: !flow
    ? "Abre no primeiro produto em que a pessoa tem simulação."
    : flow === "Home Equity" || flow === "Car Equity"
      ? `Abre em Empréstimos, na aba ${flow}.`
      : `Abre em ${flow}.`,
}));

/** Caminho com as UTMs (sem domínio). */
function withUtm(path: string, utm: Record<string, string>): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  Object.entries(utm).forEach(([key, value]) => params.set(key, value));
  return `${base}?${params.toString()}`;
}

/** Destino do banner com as UTMs (caminho relativo, sem domínio). */
export function buildBannerPath(banner: PageCall): string {
  return withUtm(banner.path, {
    utm_source: BANNER_UTM_SOURCE,
    utm_medium: BANNER_UTM_MEDIUM,
    utm_campaign: banner.campaign,
  });
}

// ============================================================================
// GERADORES DE CÓDIGO
// ============================================================================

/** Campos de uma URL (query string), para explicar um link. */
export function urlFields(url: string): Record<string, string> {
  const query = url.split("?")[1] || "";
  return Object.fromEntries(new URLSearchParams(query).entries());
}

/** Código de um link `<a>` (o `&` vira `&amp;` no HTML). */
function linkCode(href: string, inner = "…", newTab = false): string {
  const target = newTab ? ' target="_blank" rel="noopener noreferrer"' : "";
  return `<a href="${href.replace(/&/g, "&amp;")}"${target}>\n  ${inner}\n</a>`;
}

/** Código de um formulário POST (campos ocultos), como o Sandbox envia. */
export function formCallCode(action: string, fields: Record<string, string>, newTab = false): string {
  return [
    `<form method="POST" action="${action}"${newTab ? ' target="_blank"' : ""}>`,
    ...Object.entries(fields).map(([name, value]) => `  <input type="hidden" name="${name}" value="${value}">`),
    `</form>`,
  ].join("\n");
}

/** Código de uma chamada fetch (JSON), com o token no header `x-access-token`. */
export function fetchCallCode(url: string, body: Record<string, string>): string {
  return [
    `await fetch("${url}", {`,
    `  method: "POST",`,
    `  headers: {`,
    `    "Content-Type": "application/json",`,
    `    "x-access-token": "${TOKEN_PLACEHOLDER}",`,
    `  },`,
    `  body: JSON.stringify(${JSON.stringify(body, null, 2).replace(/\n/g, "\n  ")}),`,
    `});`,
  ].join("\n");
}

/**
 * Código que o site da Superbid roda no clique (botão ou banner): monta o formulário e posta na
 * ponte /gate da Wallet, numa aba nova, com o token da sessão (ou sem token, sem login na
 * Superbid). Os valores entre < > são do site.
 */
export function superbidGateClickCode(fields: Record<string, string>, expressions: Record<string, string>): string {
  const lines = Object.entries(fields).map(([name, value]) =>
    expressions[name] ? `  ${name}: ${expressions[name]},` : `  ${name}: ${JSON.stringify(value)},`,
  );
  return [
    `// No clique: com o token da sessão da Superbid; sem login lá, auth_token vazio`,
    `const form = document.createElement("form");`,
    `form.method = "POST";`,
    `form.action = "${PRODUCTION_ORIGIN}/gate";`,
    `form.target = "_blank";`,
    `const fields = {`,
    ...lines,
    `};`,
    `for (const [name, value] of Object.entries(fields)) {`,
    `  const input = document.createElement("input");`,
    `  input.type = "hidden"; input.name = name; input.value = value ?? "";`,
    `  form.appendChild(input);`,
    `}`,
    `document.body.appendChild(form); form.submit(); form.remove();`,
  ].join("\n");
}

/**
 * Código de teste para o Console de uma página do app (ex.: o Sandbox): posta os campos na ponte
 * /gate deste ambiente, numa aba nova. Usado no teste da ponte sem token.
 */
function gatePostConsoleCode(appOrigin: string, fields: Record<string, string>): string {
  return [
    `(() => {`,
    `  const form = document.createElement("form");`,
    `  form.method = "POST";`,
    `  form.action = "${appOrigin}/gate";`,
    `  form.target = "_blank";`,
    `  const fields = ${JSON.stringify(fields, null, 2).replace(/\n/g, "\n  ")};`,
    `  for (const [name, value] of Object.entries(fields)) {`,
    `    const input = document.createElement("input");`,
    `    input.type = "hidden"; input.name = name; input.value = value;`,
    `    form.appendChild(input);`,
    `  }`,
    `  document.body.appendChild(form); form.submit(); form.remove();`,
    `})();`,
  ].join("\n");
}

/**
 * Código de teste para o Console da página da oferta na Superbid (mesmo formato do manual):
 * troca o botão "Simular financiamento" para postar na ponte /gate deste ambiente.
 * `overrides` troca valores para simular erros (oferta inexistente, token inválido).
 */
function offerConsoleTestCode(
  appOrigin: string,
  campaign: string,
  overrides: { offerId?: string; authToken?: string } = {},
): string {
  const offerLine = overrides.offerId
    ? `    offer_id: "${overrides.offerId}", // oferta que não existe`
    : `    offer_id: u.searchParams.get("offerId"),`;
  const tokenLine = overrides.authToken
    ? `    auth_token: "${overrides.authToken}", // login inválido`
    : `    auth_token: u.searchParams.get("access_token"),`;
  return [
    `(() => {`,
    `  const APP = "${appOrigin}";`,
    `  const o = window.open;`,
    `  window.open = function (url, ...a) {`,
    `    const s = String(url || "");`,
    `    if (!/superbidpay|nagro/.test(s)) return o.call(this, url, ...a);`,
    `    const u = new URL(s.replace(/\\s+/g, ""));`,
    `    const f = document.createElement("form");`,
    `    f.method = "POST"; f.action = APP + "/gate"; f.target = "_blank";`,
    `    const d = {`,
    `    environment: "production",`,
    tokenLine,
    offerLine,
    `    return_uri: location.href,`,
    `    utm_source: "${OFFER_BUTTON_UTM.utm_source}", utm_medium: "${OFFER_BUTTON_UTM.utm_medium}", utm_campaign: "${campaign}",`,
    `    };`,
    `    for (const [k, v] of Object.entries(d)) {`,
    `      const i = document.createElement("input");`,
    `      i.type = "hidden"; i.name = k; i.value = v ?? ""; f.appendChild(i);`,
    `    }`,
    `    document.body.appendChild(f); f.submit(); f.remove();`,
    `    return null;`,
    `  };`,
    `  console.log("Botão trocado. Clique em Simular financiamento.");`,
    `})();`,
  ].join("\n");
}

// ============================================================================
// TEXTOS "COMO FUNCIONA"
// ============================================================================

/** Erros da chamada à financial-gateway-gate (comum a formulário, fetch e ponte). */
const GATE_ERRORS_TEXT =
  "Erros: token da Superbid vencido ou inválido → login da Wallet com o destino assinado; depois de entrar, a jornada segue direto (a oferta abre a simulação do lote, sem passar pela lista). Oferta inexistente, encerrada ou outra falha → tela /financialGatewayGate, que mostra a mensagem e volta para o return_uri em 5 segundos.";

const GATE_NO_TOKEN_TEXT =
  "Sem token (pessoa sem login na Superbid), a mesma chamada funciona: com página (target_url), a /gate abre a página sem login, com as UTMs; com oferta ou produto, vai para o login da Wallet e, depois de entrar, para a simulação ou o formulário.";

const HOW_FORM = [
  "O Sandbox monta um formulário (POST) e envia direto para a Edge Function financial-gateway-gate, no endereço do Supabase.",
  "A função confere o token na Superbid (/account/v2/user/me), cria a sessão da Wallet, monta o perfil e chama o orquestrador: CONSULT com a oferta (ou o produto) ou VISIT com a página (target_url). A visita nasce já com o dono.",
  "Responde com redirecionamento (302) para a jornada no app, levando a sessão num token de troca de 60 segundos no fragmento da URL (#xt=), que a tela troca pela sessão.",
  GATE_ERRORS_TEXT,
];

const HOW_FETCH = [
  "O Sandbox chama a financial-gateway-gate por fetch, com o corpo em JSON e o token no header x-access-token. É o mesmo contrato que a ponte /gate usa por dentro.",
  "A função faz o mesmo que no formulário, mas responde em JSON: success, redirect_url, environment e, fora do mesmo domínio, session_token. O Sandbox mostra a resposta no painel de debug, sem navegar.",
  "Erros também voltam em JSON (code, message). Token da Superbid vencido ou inválido: code SESSION_EXPIRED com fallback_url (login com o destino assinado).",
];

const HOW_GATE = [
  "O site posta o formulário na rota /gate do app, nunca no endereço do Supabase. A /gate só aceita origem superbid.net ou o próprio app.",
  "A /gate guarda os campos na aba (uso único; o token nunca vai na URL) e o navegador da pessoa chama a financial-gateway-gate por fetch, com o IP real. Recebe a sessão, grava na aba e abre a jornada, sempre no domínio do app.",
  "Sem environment, vale o ambiente do app. Sem nenhuma UTM, utm_source vira o domínio de quem chamou (ex.: www.superbid.net) e utm_medium vira gate.",
  GATE_NO_TOKEN_TEXT,
  GATE_ERRORS_TEXT,
];

const HOW_PUBLIC = [
  "Link comum, aberto numa aba nova, sem sessão: é o caminho de quem chega pelo banner sem estar logado.",
  "A página grava a visita anônima com as UTMs do link e tira as UTMs da URL. A assinatura da visita fica só nessa aba.",
  "O login só é pedido ao simular ou abrir um produto; depois de entrar, a pessoa vai direto para a simulação ou o formulário, com a mesma visita.",
];

// ============================================================================
// GUIAS POR TIPO DE BOTÃO
// ============================================================================

/** Teste feliz pelo Sandbox (comum a todos os botões). */
function sandboxTest(button: string, expected: string): GuideTest {
  return {
    title: "Teste A: pelo Sandbox",
    kind: "feliz",
    steps: ["Faça login no Sandbox com a sua conta Superbid.", `Clique em ${button}.`],
    expected,
  };
}

/** Bloco "Como a Superbid deve chamar" do botão Simular da oferta. */
function superbidOfferButton(): GuideCode {
  const fields = {
    environment: "production",
    auth_token: TOKEN_PLACEHOLDER,
    offer_id: "<offerId da página>",
    return_uri: "<location.href>",
    ...OFFER_BUTTON_UTM,
  };
  return {
    title: "Botão \"Simular financiamento\" da página da oferta",
    text: "Hoje o botão abre a página antiga da Superbid (window.open com access_token e offerId na URL). O novo deve postar na ponte /gate da Wallet, numa aba nova, com o token da sessão da Superbid e o lote da página. Vale para financiamento e cartão: o orquestrador descobre o produto pelo lote.",
    code: superbidGateClickCode(fields, {
      auth_token: "<access_token da sessão da Superbid>",
      offer_id: "<offerId da página>",
      return_uri: "location.href",
    }),
    fields,
  };
}

/** Testes da ponte /gate pela página da oferta na Superbid (feliz e erros), como no manual. */
function superbidOfferTests(ctx: GuideContext): GuideTest[] {
  const consoleSteps = [
    "Na Superbid, abra uma oferta aberta que aceite financiamento e espere carregar.",
    "Aperte F12 e abra a aba Console. Na primeira vez nesse Chrome, digite allow pasting e Enter.",
    "Cole o código abaixo e aperte Enter. Deve aparecer \"Botão trocado\".",
    "Clique em Simular financiamento com o mouse.",
  ];
  return [
    {
      title: "Teste B: pela página da oferta na Superbid",
      kind: "feliz",
      steps: consoleSteps,
      expected:
        "Abre uma aba nova com a tela de carregamento e, em seguida, a simulação da oferta já logada. A página da oferta na Superbid continua aberta na aba original. A visita fica com utm_source=superbid, utm_medium=botao_oferta.",
      code: offerConsoleTestCode(ctx.appOrigin, "teste_console"),
    },
    {
      title: "Teste C1: oferta inválida",
      kind: "erro",
      steps: consoleSteps,
      expected:
        "Tela \"Ops! Algo deu errado.\" com \"Esta oferta não está mais disponível para simulação.\". Conta 5 segundos e volta para a oferta na Superbid (ou na hora, pelo botão \"Retornar agora\").",
      code: offerConsoleTestCode(ctx.appOrigin, "teste_console_oferta_invalida", { offerId: "9999" }),
    },
    {
      title: "Teste C2: login inválido (token da Superbid vencido)",
      kind: "erro",
      steps: consoleSteps,
      expected:
        "Vai para o login da Wallet (sem o aviso de sessão expirada). Depois de entrar com a conta Superbid, abre direto a simulação do lote, sem passar pela lista. A visita fica com as UTMs do teste.",
      code: offerConsoleTestCode(ctx.appOrigin, "teste_console_login_invalido", { authToken: "token-invalido-de-teste" }),
    },
    {
      title: "Teste C3: Superbid deslogada",
      kind: "erro",
      steps: ["Saia da sua conta na Superbid.", "Abra uma oferta e clique em Simular financiamento."],
      expected: "A Superbid pede o login dela antes de seguir (comportamento do site da Superbid).",
    },
  ];
}

/**
 * Guia dos botões dos cards de oferta: formulário (mesma aba ou nova), ponte /gate ou fetch.
 * Os campos são os mesmos que os botões enviam (`handleSimulateOfferForm`/`Ajax`).
 */
export function buildOfferGuide(
  kind: "form" | "newTab" | "ponte" | "ajax",
  ctx: GuideContext,
  offer: { flowKey: string; label: string; offerId: string; productId: string },
): CallGuide {
  const flow = offer.flowKey.toLowerCase();
  const errorTest: GuideTest = {
    title: "Telas de erro pelo Sandbox",
    kind: "erro",
    steps: ["No mesmo card, clique em \"simular erro\" e escolha o erro."],
    expected: "A tela de erro correspondente aparece, como apareceria para o cliente.",
  };

  if (kind === "ajax") {
    const body = {
      environment: ctx.environment,
      offer_id: offer.offerId,
      product_id: offer.productId,
      return_uri: ctx.returnUri,
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: `flow_${flow}_ajax_debug`,
    };
    return {
      title: `${offer.label}: Debug (Fetch)`,
      how: HOW_FETCH,
      sandbox: [
        {
          title: "Chamada direta à Edge Function (fetch)",
          text: "O botão envia esta chamada e mostra a resposta no painel de debug.",
          code: fetchCallCode(ctx.gatewayUrl, body),
          fields: { "x-access-token": TOKEN_PLACEHOLDER, ...body },
        },
      ],
      superbid: [superbidOfferButton()],
      tests: [
        sandboxTest(
          "Debug (Fetch)",
          "Abre o painel de debug com a resposta: success true e redirect_url com a página da simulação. Nada navega.",
        ),
        errorTest,
      ],
    };
  }

  if (kind === "ponte") {
    const fields = {
      auth_token: TOKEN_PLACEHOLDER,
      environment: ctx.environment,
      offer_id: offer.offerId,
      return_uri: ctx.returnUri,
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: `flow_${flow}_ponte`,
    };
    return {
      title: `${offer.label}: Ponte /gate`,
      how: HOW_GATE,
      sandbox: [
        {
          title: "Formulário para a ponte /gate (nova aba)",
          text: "O botão posta como a Superbid postaria: sem product_id (o orquestrador descobre pelo lote).",
          code: formCallCode(`${ctx.appOrigin}/gate`, fields, true),
          fields,
        },
      ],
      superbid: [superbidOfferButton()],
      tests: [
        sandboxTest(
          "Ponte /gate (Nova Aba)",
          "Abre uma aba nova com a tela de carregamento e, em seguida, a simulação da oferta já logada.",
        ),
        ...superbidOfferTests(ctx),
      ],
    };
  }

  const fields = {
    auth_token: TOKEN_PLACEHOLDER,
    environment: ctx.environment,
    offer_id: offer.offerId,
    product_id: offer.productId,
    return_uri: ctx.returnUri,
    utm_source: "sandbox",
    utm_medium: "referral",
    utm_campaign: `flow_${flow}_form`,
  };
  const newTab = kind === "newTab";
  return {
    title: `${offer.label}: ${newTab ? "Nova Aba" : "Form"}`,
    how: HOW_FORM,
    sandbox: [
      {
        title: `Formulário direto para a Edge Function (${newTab ? "nova aba" : "mesma aba"})`,
        text: "O botão posta direto na financial-gateway-gate, no endereço do Supabase (a Superbid usa a ponte /gate).",
        code: formCallCode(ctx.gatewayUrl, fields, newTab),
        fields,
      },
    ],
    superbid: [superbidOfferButton()],
    tests: [
      sandboxTest(
        newTab ? "(Nova Aba)" : `${offer.label} (Form)`,
        `${newTab ? "Abre uma aba nova" : "Sai do Sandbox nesta aba"} e mostra a simulação da oferta já logada.`,
      ),
      errorTest,
    ],
  };
}

/** Blocos "Como a Superbid deve chamar" de um banner (ponte /gate, com ou sem token, e link). */
function superbidBannerCodes(
  path: string,
  campaign: string,
  alt: string,
  size?: { width: number; height: number },
  homeSection?: string,
): GuideCode[] {
  const utm = { utm_source: BANNER_UTM_SOURCE, utm_medium: BANNER_UTM_MEDIUM, utm_campaign: campaign };
  const linkPath = withUtm(path, utm);
  const sizeAttr = size ? ` width="${size.width}" height="${size.height}"` : "";
  const formFields = {
    environment: "production",
    auth_token: TOKEN_PLACEHOLDER,
    target_url: path,
    return_uri: "<location.href>",
    ...utm,
  };
  return [
    {
      title: "Recomendada: formulário para a ponte /gate (com ou sem login)",
      text: "No clique, o site posta na ponte /gate. Logada na Superbid, a pessoa vai com o token da sessão e a Wallet abre a página já logada, sem pedir login. Sem login na Superbid, o site manda sem token e a Wallet abre a mesma página sem login, com as UTMs.",
      code: superbidGateClickCode(formFields, {
        auth_token: "<access_token da sessão da Superbid, ou vazio sem login>",
        return_uri: "location.href",
      }),
      fields: formFields,
    },
    {
      title: "Alternativa sem formulário: link no banner",
      text: "Link comum para a página da Wallet, com as UTMs. Abre sempre sem login, mesmo com a pessoa logada na Superbid.",
      code: linkCode(`${PRODUCTION_ORIGIN}${linkPath}`, `<img src="<imagem do banner>" alt="${alt}"${sizeAttr}>`),
      fields: urlFields(linkPath),
    },
    ...(homeSection ? homeSectionCodes(homeSection, utm, alt, sizeAttr) : []),
  ];
}

/**
 * Opção de destino do banner: a home rolada até a seção do produto (`?secao=`), em vez da lista
 * de ofertas. Mesma chamada (POST na ponte /gate ou link); muda só o `target_url`.
 */
function homeSectionCodes(section: string, utm: Record<string, string>, alt: string, sizeAttr: string): GuideCode[] {
  const sectionPath = `${HOME_ROUTE}?${HOME_SECTION_PARAM}=${section}`;
  const sectionLink = withUtm(sectionPath, utm);
  const formFields = {
    environment: "production",
    auth_token: TOKEN_PLACEHOLDER,
    target_url: sectionPath,
    return_uri: "<location.href>",
    ...utm,
  };
  return [
    {
      title: `Opção: home na seção "${section}" (POST na ponte /gate)`,
      text: `Em vez da lista de ofertas, a home abre rolada até a seção do produto (${HOME_SECTION_PARAM}=${section}). Mesmo formulário: só o target_url muda. Com token, abre logado; sem token, sem login.`,
      code: superbidGateClickCode(formFields, {
        auth_token: "<access_token da sessão da Superbid, ou vazio sem login>",
        return_uri: "location.href",
      }),
      fields: formFields,
    },
    {
      title: `Opção: home na seção "${section}" (link)`,
      text: "O mesmo destino como link comum (sempre sem login).",
      code: linkCode(`${PRODUCTION_ORIGIN}${sectionLink}`, `<img src="<imagem do banner>" alt="${alt}"${sizeAttr}>`),
      fields: urlFields(sectionLink),
    },
  ];
}

/** Guia de um banner da prateleira (link sem login e formulário da ponte com login). */
export function buildBannerGuide(banner: SbxBanner, ctx: GuideContext): CallGuide {
  const bannerPath = buildBannerPath(banner);
  const sandboxFields = {
    auth_token: TOKEN_PLACEHOLDER,
    environment: ctx.environment,
    target_url: banner.path,
    return_uri: ctx.returnUri,
    utm_source: BANNER_UTM_SOURCE,
    utm_medium: BANNER_UTM_MEDIUM,
    utm_campaign: banner.campaign,
  };
  // Mesma chamada sem o token (pessoa sem login na Superbid)
  const { auth_token: _token, ...noTokenFields } = sandboxFields;
  return {
    title: `Banner: ${banner.campaign}`,
    how: ["Pela ponte /gate (chamada recomendada, com ou sem login na Superbid):", ...HOW_GATE, "Pelo link, sem login:", ...HOW_PUBLIC],
    sandbox: [
      {
        title: "Abrir sem login (clique na imagem)",
        text: "Abre o link numa aba nova, sem sessão.",
        code: linkCode(`${ctx.appOrigin}${bannerPath}`, "…", true),
        fields: urlFields(bannerPath),
      },
      {
        title: "Abrir logado (ponte /gate, nova aba)",
        text: "Posta na ponte /gate do app com o token da sessão do Sandbox.",
        code: formCallCode(`${ctx.appOrigin}/gate`, sandboxFields, true),
        fields: sandboxFields,
      },
      {
        title: "Ponte /gate sem token (nova aba)",
        text: "Posta na ponte /gate do app sem o token, como o site faria com a pessoa sem login na Superbid.",
        code: formCallCode(`${ctx.appOrigin}/gate`, noTokenFields, true),
        fields: noTokenFields,
      },
    ],
    superbid: superbidBannerCodes(banner.path, banner.campaign, banner.alt, banner, banner.homeSection),
    tests: [
      {
        title: "Teste A: sem login",
        kind: "feliz",
        steps: ["Clique na imagem do banner (ou em \"Abrir sem login\")."],
        expected:
          "Abre a página numa aba nova, sem login. Depois de carregar, a URL fica só com visit_id e visit_update_id (sem UTMs). A visita aparece no backoffice com utm_source=superbid, utm_medium=banner e a campanha do banner.",
      },
      {
        title: "Teste B: logado",
        kind: "feliz",
        steps: ["Faça login no Sandbox.", "Clique em \"Abrir logado\"."],
        expected: "Abre uma aba nova com a tela de carregamento e, em seguida, a mesma página já logada.",
      },
      {
        title: "Teste C: link copiado em outra aba",
        kind: "erro",
        steps: ["Abra sem login, copie a URL da página aberta e cole em outra aba."],
        expected: "A outra aba abre uma visita nova: a visita da primeira aba não é adotada (a assinatura fica só nela).",
      },
      {
        title: "Teste D: ponte /gate sem token (sem login na Superbid)",
        kind: "feliz",
        steps: [
          "Clique em \"Ponte /gate sem token\" no banner.",
          "Ou, nesta página do Sandbox, aperte F12, abra a aba Console, cole o código abaixo e aperte Enter.",
        ],
        expected:
          "Abre uma aba nova com a página do banner sem login. A visita aparece no backoffice com utm_source=superbid, utm_medium=banner e a campanha do banner.",
        code: gatePostConsoleCode(ctx.appOrigin, noTokenFields),
      },
      ...(banner.homeSection
        ? [
            {
              title: `Teste E: home na seção "${banner.homeSection}"`,
              kind: "feliz" as const,
              steps: [
                "Nesta página do Sandbox, aperte F12, abra a aba Console, cole o código abaixo e aperte Enter (ponte /gate sem token, destino na seção da home).",
              ],
              expected: `Abre uma aba nova com a home sem login e, depois de carregar, rola até a seção "${banner.homeSection}". A visita fica com as UTMs do banner.`,
              code: gatePostConsoleCode(ctx.appOrigin, {
                ...noTokenFields,
                target_url: `${HOME_ROUTE}?${HOME_SECTION_PARAM}=${banner.homeSection}`,
              }),
            },
          ]
        : []),
    ],
  };
}

/**
 * Guia de Minhas simulações (sem parâmetro ou de um produto). A página exige login: com o token da Superbid, abre logada; sem
 * ele, ou pelo link, a Wallet pede o login e depois volta para a mesma página.
 */
export function buildSimulationsGuide(call: SimulationCall, ctx: GuideContext): CallGuide {
  const linkPath = buildBannerPath(call);
  const utm = { utm_source: BANNER_UTM_SOURCE, utm_medium: BANNER_UTM_MEDIUM, utm_campaign: call.campaign };
  const sandboxFields = {
    auth_token: TOKEN_PLACEHOLDER,
    environment: ctx.environment,
    target_url: call.path,
    return_uri: ctx.returnUri,
    ...utm,
  };
  // Mesma chamada sem o token (pessoa sem login na Superbid)
  const { auth_token: _token, ...noTokenFields } = sandboxFields;
  const superbidFields = {
    environment: "production",
    auth_token: TOKEN_PLACEHOLDER,
    target_url: call.path,
    return_uri: "<location.href>",
    ...utm,
  };
  return {
    title: `Minhas simulações: ${call.label}`,
    how: [
      `${call.opens} Sem simulação no produto pedido, ou com um flow desconhecido, abre no primeiro produto em que a pessoa tem.`,
      "Com o token da Superbid, a Wallet confere a pessoa, cria a sessão, grava a visita com as UTMs e abre as simulações já logada, sem pedir login.",
      "Sem o token (pessoa sem login na Superbid) ou pelo link, a Wallet pede o login e, depois dele, abre a mesma página, no mesmo produto. A visita é gravada depois do login, com as mesmas UTMs.",
      ...HOW_GATE.slice(0, 3),
    ],
    sandbox: [
      {
        title: "Abrir logado (ponte /gate, nova aba)",
        text: "Posta na ponte /gate do app com o token da sessão do Sandbox.",
        code: formCallCode(`${ctx.appOrigin}/gate`, sandboxFields, true),
        fields: sandboxFields,
      },
      {
        title: "Ponte /gate sem token (nova aba)",
        text: "Posta na ponte /gate do app sem o token, como o site faria com a pessoa sem login na Superbid.",
        code: formCallCode(`${ctx.appOrigin}/gate`, noTokenFields, true),
        fields: noTokenFields,
      },
      {
        title: "Abrir pelo link",
        text: "Abre o link numa aba nova, sem sessão: a Wallet pede o login.",
        code: linkCode(`${ctx.appOrigin}${linkPath}`, "Minhas simulações", true),
        fields: urlFields(linkPath),
      },
    ],
    superbid: [
      {
        title: "Recomendada: formulário para a ponte /gate (com ou sem login)",
        text: `${call.opens} Logada na Superbid, a pessoa vai com o token da sessão e entra direto. Sem login na Superbid, o site manda sem token, a Wallet pede o login e depois abre as simulações.`,
        code: superbidGateClickCode(superbidFields, {
          auth_token: "<access_token da sessão da Superbid, ou vazio sem login>",
          return_uri: "location.href",
        }),
        fields: superbidFields,
      },
      {
        title: "Alternativa sem formulário: link",
        text: "Link comum, com as UTMs. Pede sempre o login da Wallet, mesmo com a pessoa logada na Superbid.",
        code: linkCode(`${PRODUCTION_ORIGIN}${linkPath}`, "Minhas simulações"),
        fields: urlFields(linkPath),
      },
    ],
    tests: [
      sandboxTest('"Abrir logado"', `Abre uma aba nova já logada, sem pedir login. ${call.opens} A visita aparece no backoffice com a pessoa e a campanha ${call.campaign}.`),
      {
        title: "Teste B: ponte /gate sem token (sem login na Superbid)",
        kind: "feliz",
        steps: [
          'Clique em "Ponte /gate sem token".',
          "Ou, nesta página do Sandbox, aperte F12, abra a aba Console, cole o código abaixo e aperte Enter.",
          "Entre com a sua conta Superbid.",
        ],
        expected: `Abre o login da Wallet e, depois de entrar, as simulações. ${call.opens}`,
        code: gatePostConsoleCode(ctx.appOrigin, noTokenFields),
      },
      {
        title: "Teste C: link",
        kind: "feliz",
        steps: ['Clique em "Abrir pelo link".', "Entre com a sua conta Superbid."],
        expected: `Abre o login da Wallet e, depois de entrar, as simulações. ${call.opens}`,
      },
    ],
  };
}

/**
 * Guia dos botões dos cards de jornada (home e produtos diretos), com os campos que os botões
 * enviam (`handleSbxPayGatewayForm`/`Ajax`, `handleDirectGatewayForm`/`Ajax`, `handleOpenPublicHome`).
 */
export function buildJourneyGuide(
  kind: "form" | "ajax" | "public" | "gateNoToken",
  ctx: GuideContext,
  journey: { title: string; button: string; campaign: string; productId?: string; targetUrl?: string },
): CallGuide {
  const isProduct = Boolean(journey.productId);
  // Exemplo para o site: banner da jornada (home) ou do produto direto
  const siteCampaign = isProduct ? `wallet_produto_${journey.productId}` : "wallet_home";
  const superbid: GuideCode[] = isProduct
    ? [
        {
          title: "Alternativa: link para a home (sempre sem login)",
          text: "Empréstimos e seguros exigem login: sem login, o banner leva à home, onde o botão do produto aparece com cadeado e pede o login no clique.",
          code: linkCode(
            `${PRODUCTION_ORIGIN}${withUtm(HOME_ROUTE, { utm_source: BANNER_UTM_SOURCE, utm_medium: BANNER_UTM_MEDIUM, utm_campaign: siteCampaign })}`,
            `<img src="<imagem do banner>" alt="<texto do banner>">`,
          ),
          fields: { utm_source: BANNER_UTM_SOURCE, utm_medium: BANNER_UTM_MEDIUM, utm_campaign: siteCampaign },
        },
        (() => {
          const fields = {
            environment: "production",
            auth_token: TOKEN_PLACEHOLDER,
            product_id: journey.productId as string,
            return_uri: "<location.href>",
            utm_source: BANNER_UTM_SOURCE,
            utm_medium: BANNER_UTM_MEDIUM,
            utm_campaign: siteCampaign,
          };
          return {
            title: "Recomendada: formulário para a ponte /gate (com ou sem login)",
            text: "No clique, o site posta na ponte /gate com o produto (sem oferta). Com o token da sessão da Superbid, a Wallet abre o formulário do produto já logado. Sem login na Superbid (sem token), a Wallet pede o login e, depois de entrar, abre o formulário.",
            code: superbidGateClickCode(fields, {
              auth_token: "<access_token da sessão da Superbid, ou vazio sem login>",
              return_uri: "location.href",
            }),
            fields,
          };
        })(),
      ]
    : superbidBannerCodes(HOME_ROUTE, "wallet_home", "<texto do banner>");

  if (kind === "public") {
    const path = withUtm(journey.targetUrl || HOME_ROUTE, {
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: journey.campaign,
    });
    return {
      title: `${journey.title}: sem login`,
      how: HOW_PUBLIC,
      sandbox: [
        {
          title: "Link comum, sem login (aba nova)",
          text: "O botão abre este link numa aba nova, sem sessão.",
          code: linkCode(`${ctx.appOrigin}${path}`, "…", true),
          fields: urlFields(path),
        },
      ],
      superbid,
      tests: [
        sandboxTest(
          journey.button,
          "Abre a home numa aba nova, sem login: cabeçalho com \"Entrar\", cadeado nos botões que exigem login. A URL fica só com os ids da visita.",
        ),
        {
          title: "Teste C: link copiado em outra aba",
          kind: "erro",
          steps: ["Copie a URL da aba aberta e cole em outra aba."],
          expected: "A outra aba abre uma visita nova (a assinatura da visita fica só na primeira aba).",
        },
      ],
    };
  }

  if (kind === "gateNoToken") {
    const fields = {
      environment: ctx.environment,
      target_url: journey.targetUrl || HOME_ROUTE,
      return_uri: ctx.returnUri,
      utm_source: "sandbox",
      utm_medium: "referral",
      utm_campaign: journey.campaign,
    };
    return {
      title: `${journey.title}: ponte /gate sem token`,
      how: HOW_GATE,
      sandbox: [
        {
          title: "Formulário para a ponte /gate, sem auth_token (aba nova)",
          text: "O botão posta na ponte /gate do app sem o token, como o site da Superbid faria com a pessoa sem login lá.",
          code: formCallCode(`${ctx.appOrigin}/gate`, fields, true),
          fields,
        },
      ],
      superbid,
      tests: [
        sandboxTest(
          journey.button,
          "Abre a home numa aba nova, sem login: cabeçalho com \"Entrar\", cadeado nos botões que exigem login. A visita fica com utm_source=sandbox e a campanha do botão. A financial-gateway-gate não é chamada (a /gate abre a página direto).",
        ),
      ],
    };
  }

  const base = {
    environment: ctx.environment,
    ...(journey.productId ? { product_id: journey.productId } : {}),
    ...(journey.targetUrl ? { target_url: journey.targetUrl } : {}),
    return_uri: ctx.returnUri,
    utm_source: "sandbox",
    utm_medium: "referral",
    utm_campaign: journey.campaign,
  };
  const destination = isProduct ? "o formulário do produto" : "a home";

  if (kind === "ajax") {
    return {
      title: `${journey.title}: fetch (debug)`,
      how: HOW_FETCH,
      sandbox: [
        {
          title: "Chamada direta à Edge Function (fetch)",
          text: "O botão envia esta chamada e mostra a resposta no painel de debug.",
          code: fetchCallCode(ctx.gatewayUrl, base),
          fields: { "x-access-token": TOKEN_PLACEHOLDER, ...base },
        },
      ],
      superbid,
      tests: [
        sandboxTest(
          journey.button,
          `Abre o painel de debug com success true e redirect_url apontando para ${destination}. Nada navega.`,
        ),
      ],
    };
  }

  const fields = { auth_token: TOKEN_PLACEHOLDER, ...base };
  return {
    title: `${journey.title}: form`,
    how: HOW_FORM,
    sandbox: [
      {
        title: "Formulário direto para a Edge Function (mesma aba)",
        text: "O botão posta direto na financial-gateway-gate, no endereço do Supabase (a Superbid usa a ponte /gate).",
        code: formCallCode(ctx.gatewayUrl, fields),
        fields,
      },
    ],
    superbid,
    tests: [
      sandboxTest(journey.button, `Sai do Sandbox nesta aba e abre ${destination} já logado.`),
      {
        title: "Tela de erro pelo Sandbox",
        kind: "erro",
        steps: ["No mesmo card, clique em \"simular erro\"."],
        expected: "A tela de erro correspondente aparece, como apareceria para o cliente.",
      },
    ],
  };
}

/** Guia da consulta de oferta (Edge Function sbx-offer). */
export function buildOfferLookupGuide(ctx: GuideContext, supabaseUrl: string, offerId: string): CallGuide {
  const id = offerId || "<id do lote>";
  const url = `${supabaseUrl}/functions/v1/sbx-offer?offer_id=${id}`;
  const fields = {
    offer_id: id,
    Authorization: "Bearer <chave pública do projeto>",
    "x-session-token": "<token de sessão da Wallet>",
  };
  return {
    title: "Consulta de oferta",
    how: [
      "Chamada GET à Edge Function sbx-offer com a sessão da Wallet. O servidor busca o lote na Superbid e devolve os dados resumidos da oferta, do evento e do vendedor que as telas usam.",
      "Sem sessão ou com sessão vencida, a função responde 401 e o Sandbox volta para o login dele.",
    ],
    sandbox: [
      {
        title: "Consulta do lote (GET)",
        text: "O botão Buscar envia esta chamada.",
        code: [
          `await fetch("${url}", {`,
          `  method: "GET",`,
          `  headers: {`,
          `    Authorization: "Bearer <chave pública do projeto>",`,
          `    "x-session-token": "<token de sessão da Wallet>",`,
          `  },`,
          `});`,
        ].join("\n"),
        fields,
      },
    ],
    superbid: [],
    superbidNote: "A Superbid não faz esta chamada: ela é interna da Wallet (as telas consultam o lote depois que a pessoa entra).",
    tests: [
      {
        title: "Teste A: lote válido",
        kind: "feliz",
        steps: ["Digite o número de um lote aberto e clique em Buscar."],
        expected: "O card mostra foto, lote, evento, categoria e valor.",
      },
      {
        title: "Teste B: lote inexistente",
        kind: "erro",
        steps: ["Digite 9999 e clique em Buscar."],
        expected: "Aparece a mensagem de oferta não encontrada; o card fica vazio.",
      },
    ],
  };
}

/** Guia do login do Sandbox (OAuth da Superbid e troca pela sessão da Wallet). */
export function buildLoginGuide(ctx: GuideContext, supabaseUrl: string, sbxApiUrl: string): CallGuide {
  const exchangeUrl = `${supabaseUrl}/functions/v1/sbx-auth-exchange`;
  const loginFields = {
    username: "<login da Superbid>",
    password: "<senha da Superbid>",
    grant_type: "password",
    client_id: "dzqC3VodSoXukD45BQKg3NQU6-faststore",
    portalid: "2",
  };
  return {
    title: "Login e perfil",
    how: [
      "1. O formulário do Sandbox envia usuário e senha direto à Superbid (OAuth). A resposta traz o token de acesso da Superbid, que só prova que o login bateu.",
      "2. A Wallet confere esse token, monta o perfil completo (o que aparece no card) e devolve um token de troca de 60 segundos (sbx-auth-exchange, issue).",
      "3. O token de troca vira o token de sessão da Wallet (2 horas), guardado só nesta aba (sbx-auth-exchange, redeem). O perfil já veio no passo 2: nenhuma chamada a mais.",
    ],
    sandbox: [
      {
        title: "1. Login na Superbid (OAuth)",
        text: "Usuário e senha vão só para a Superbid.",
        code: [
          `await fetch("${sbxApiUrl}/account/oauth/token", {`,
          `  method: "POST",`,
          `  headers: { "Content-Type": "application/x-www-form-urlencoded" },`,
          `  body: new URLSearchParams(${JSON.stringify(loginFields, null, 2).replace(/\n/g, "\n  ")}),`,
          `});`,
        ].join("\n"),
        fields: loginFields,
      },
      {
        title: "2. Token de troca (sbx-auth-exchange, issue)",
        text: "Confere o token da Superbid e devolve o perfil e o token de troca.",
        code: fetchCallCode(exchangeUrl, { environment: ctx.environment }),
        fields: { "x-access-token": TOKEN_PLACEHOLDER, environment: ctx.environment },
      },
      {
        title: "3. Sessão da Wallet (sbx-auth-exchange, redeem)",
        text: "Troca o token de troca pela sessão.",
        code: [
          `await fetch("${exchangeUrl}", {`,
          `  method: "POST",`,
          `  credentials: "include",`,
          `  headers: {`,
          `    "Content-Type": "application/json",`,
          `    "x-exchange-token": "<token de troca do passo 2>",`,
          `  },`,
          `  body: "{}",`,
          `});`,
        ].join("\n"),
        fields: { "x-exchange-token": "<token de troca do passo 2>" },
      },
    ],
    superbid: [],
    superbidNote:
      "A Superbid não faz este login: a pessoa já está logada lá. Para trazer a pessoa logada, o site usa a ponte /gate com o token da sessão dele (ver os botões de oferta e os banners).",
    tests: [
      {
        title: "Teste A: login válido",
        kind: "feliz",
        steps: ["Escolha o ambiente, digite login e senha da Superbid e entre."],
        expected: "O card do perfil mostra nome, e-mail, documento, telefone, entity ID e tipo (PF ou PJ).",
      },
      {
        title: "Teste B: senha errada",
        kind: "erro",
        steps: ["Digite uma senha errada e entre."],
        expected: "Aparece a mensagem de credenciais inválidas e o Sandbox continua no formulário de login.",
      },
    ],
  };
}
