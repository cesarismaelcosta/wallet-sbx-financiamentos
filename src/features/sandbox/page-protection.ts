/**
 * @fileoverview Teste da proteção das páginas (CSP e iframe) no navegador de quem clica: o que tem de passar e o que tem de falhar
 * @path src/features/sandbox/page-protection.ts
 *
 * Cada linha tenta uma ação e espera o navegador avisar o bloqueio (evento `securitypolicyviolation`). Só conta bloqueio
 * de verdade (`disposition` = "enforce"): em modo de aviso, a linha que deveria falhar aparece como erro.
 * - Tem de passar: Supabase, ViaCEP, IBGE, termos da FlowCredi e fotos dos lotes. Vale a ausência de bloqueio, não a
 *   resposta do serviço.
 * - Tem de falhar: script plantado, script de outro site, evento no HTML, imagem de fora e envio para fora.
 * - Iframe: provar no navegador exige um segundo site. A linha confere se a regra que o servidor mandou é a do ambiente.
 *
 * Nada do usuário é enviado: os pedidos vão sem cookie, sem sessão e sem dado. O endereço de fora é o `example.com`,
 * reservado para testes. No `vite dev` os cabeçalhos não saem, e tudo o que deveria falhar aparece como erro.
 *
 * A lista de endereços é a de `src/lib/security-headers.ts`. Usado por: PageProtectionTest.tsx.
 *
 * Histórico:
 * - 30/12/2026: criação (v208).
 */
import { frameAncestors } from "@/lib/security-headers";

/** Resultado de uma linha. `expected`: o que tinha de acontecer; `ok`: aconteceu. */
export interface ProtectionResult {
  label: string;
  expected: "passar" | "falhar";
  ok: boolean;
}

/** Endereço reservado para testes, fora da lista. */
const OUTSIDE = "https://example.com";

/** Espera máxima pelo aviso de bloqueio, em ms. */
const WAIT_MS = 1500;

/** Faz a ação e diz se o navegador a bloqueou. `match` separa o aviso desta ação dos de outras partes da página. */
export function wasBlocked(match: (event: SecurityPolicyViolationEvent) => boolean, action: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    /** Encerra a espera com a resposta. */
    const finish = (blocked: boolean) => {
      clearTimeout(timer);
      document.removeEventListener("securitypolicyviolation", listener);
      resolve(blocked);
    };
    /** Aviso do navegador: só conta o desta ação, e só se bloqueou de verdade. */
    const listener = (event: SecurityPolicyViolationEvent) => {
      if (event.disposition === "enforce" && match(event)) finish(true);
    };
    const timer = setTimeout(() => finish(false), WAIT_MS);
    document.addEventListener("securitypolicyviolation", listener);
    action();
  });
}

/** Pede um endereço sem mandar nada do usuário. */
const request = (url: string) => () => {
  fetch(url, { mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer" }).catch(() => undefined);
};

/** Pede uma imagem, sem mostrar. */
const image = (url: string) => () => {
  const picture = new Image();
  picture.referrerPolicy = "no-referrer";
  picture.src = url;
};

/** Põe um elemento na página e o tira logo depois. */
const plant = (build: () => HTMLElement) => () => {
  const element = build();
  document.body.appendChild(element);
  setTimeout(() => element.remove(), WAIT_MS);
};

/** O aviso é do endereço pedido (o navegador pode informar só a origem). */
const fromUrl = (url: string) => (event: SecurityPolicyViolationEvent) => event.blockedURI.startsWith(new URL(url).origin);

/** O que tem de passar: os endereços que as telas chamam. */
const allowedRequests = (supabaseUrl: string): [string, string, "chamada" | "imagem"][] => [
  ["Chamar o Supabase do ambiente", `${supabaseUrl}/functions/v1/`, "chamada"],
  ["Consultar o ViaCEP", "https://viacep.com.br/ws/01310100/json/", "chamada"],
  ["Consultar os municípios do IBGE", "https://servicodados.ibge.gov.br/api/v1/localidades/estados/AL/municipios", "chamada"],
  ["Ler os termos da FlowCredi", "https://api.staging.flowcredi.com.br/terms-service/v1/terms", "chamada"],
  ["Carregar foto de lote", "https://ms.sbwebservices.net/", "imagem"],
];

/** O que tem de falhar: o que um invasor tentaria. */
const attacks: [string, (event: SecurityPolicyViolationEvent) => boolean, () => void][] = [
  ["Rodar script plantado na página", (e) => e.effectiveDirective === "script-src-elem" && e.blockedURI === "inline",
    plant(() => Object.assign(document.createElement("script"), { textContent: "void 0" }))],
  ["Rodar script de outro site", (e) => e.effectiveDirective === "script-src-elem" && fromUrl(OUTSIDE)(e),
    plant(() => Object.assign(document.createElement("script"), { src: `${OUTSIDE}/teste.js` }))],
  ["Rodar evento escrito no HTML", (e) => e.effectiveDirective === "script-src-attr",
    plant(() => { const div = document.createElement("div"); div.setAttribute("onclick", "void 0"); return div; })],
  ["Carregar imagem de fora", (e) => e.effectiveDirective === "img-src" && fromUrl(OUTSIDE)(e), image(`${OUTSIDE}/teste.png`)],
  ["Enviar dados para fora", (e) => e.effectiveDirective === "connect-src" && fromUrl(OUTSIDE)(e), request(`${OUTSIDE}/teste`)],
];

/** O cabeçalho desta página só deixa abrir em iframe quem a regra permite. */
async function frameIsBlocked(): Promise<boolean> {
  const response = await fetch(window.location.pathname, { cache: "no-store" });
  const rules = (response.headers.get("content-security-policy") ?? "").split(";").map((rule) => rule.trim());
  return rules.includes(frameAncestors(window.location.hostname));
}

/** Roda todas as linhas, uma por vez (o aviso de uma não se confunde com o da outra), e devolve na ordem da tela. */
export async function runProtectionTest(supabaseUrl: string): Promise<ProtectionResult[]> {
  const results: ProtectionResult[] = [];
  for (const [label, url, kind] of allowedRequests(supabaseUrl)) {
    results.push({ label, expected: "passar", ok: !(await wasBlocked(fromUrl(url), (kind === "imagem" ? image : request)(url))) });
  }
  for (const [label, match, action] of attacks) {
    results.push({ label, expected: "falhar", ok: await wasBlocked(match, action) });
  }
  results.push({ label: "Outro site abrir a Wallet em iframe (regra do servidor)", expected: "falhar", ok: await frameIsBlocked().catch(() => false) });
  return results;
}
