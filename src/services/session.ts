/**
 * @fileoverview Serviço: Gerenciador Híbrido de Sessão (session.ts)
 * @path src/services/session.ts
 * @description Centraliza a estratégia de armazenamento e injeção de tokens.
 * Implementa o padrão "Híbrido Consciente" para garantir segurança máxima em produção
 * e fluidez no desenvolvimento local/Lovable, operando estritamente sob o princípio
 * de **Zero LocalStorage** para evitar persistência indelével de dados sensíveis ou de sessão.
 *
 * [RESPONSABILIDADES]:
 * 1. Detecção de Ambiente: Avalia se o contexto permite Cookies (Same-Site) ou exige fallback.
 * 2. Segurança (PROD): Bloqueia o acesso do JS ao token (Mitigação de XSS), delegando ao Cookie HttpOnly.
 * 3. DX (DEV): Gerencia o token e preferências em sessionStorage para suportar reloads (F5/HMR) sem deslogar.
 * 4. Sincronia: Persiste metadados temporários (Clock Drift e Preferência de Ambiente) estritamente no sessionStorage da aba.
 * 5. Upstream Config: Resolve e isola a definição do ambiente alvo (Staging/Prod da Superbid).
 *
 * Usado por: login do cliente, gate, produtos, ofertas, sbxpay, sandbox, Screening, gateway.ts e os serviços auth, event,
 * exchange, offer e systemNotification.
 *
 * Histórico:
 * - 30/12/2026: login por cookie: marcador da sessão para as telas e saída anotada até o servidor confirmar (v211).
 * - 25/12/2026: caminho do arquivo e quem usa, no cabeçalho (v114). Nada muda no funcionamento.
 */

// =========================================================================
// [ENVIRONMENT]: DETECÇÃO DE CONTEXTO E DOMÍNIO
// =========================================================================

/**
 * Verifica se o domínio do frontend e da API compartilham a mesma raiz (eTLD+1).
 * Exemplo: 'wallet.superbid.net' e 'api.superbid.net' -> true
 */
function isSameSite(frontendHost: string, apiHost: string) {
  const eTLDplus1 = (h: string) => h.split(".").slice(-2).join(".");
  return eTLDplus1(frontendHost) === eTLDplus1(apiHost);
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
const apiHost = supabaseUrl ? new URL(supabaseUrl).hostname : "";
const currentHostname = typeof window !== "undefined" ? window.location.hostname : "";

// [STATE]: Flag global que dita o comportamento de toda a camada de rede.
// Ativa o modo seguro (Cookie) APENAS se for build de Produção E estiver no mesmo domínio pai.
export const USE_COOKIE = import.meta.env.PROD && currentHostname ? isSameSite(currentHostname, apiHost) : false;

// Padronizado estritamente como 'session_token' para bater com o cookie e a tabela do banco
const TOKEN_KEY = "session_token";

/**
 * No login por cookie, o valor de `sessionToken` nas telas: diz só que há login. Não é credencial e não vai em chamada
 * nenhuma; o login de verdade está no cookie, que o navegador manda sozinho.
 */
export const COOKIE_SESSION = "cookie";

/** "Sair" pedido nesta aba e ainda não confirmado pelo servidor (`cookie-session.ts`). */
export const SIGN_OUT_PENDING_KEY = "sbx_sign_out_pending";

// =========================================================================
// [STORAGE]: GERENCIAMENTO DO TOKEN (TRANSPORTE)
// =========================================================================

/**
 * Armazena o JWT recebido apenas se estivermos em modo de fallback (DEV).
 * Chamada também no login por cookie, sem token: um login novo cancela a saída que estava anotada na aba.
 * @param token JWT interno emitido pela Edge Function (BFF).
 */
export function setSessionToken(token?: string | null) {
  if (typeof window !== "undefined") sessionStorage.removeItem(SIGN_OUT_PENDING_KEY);
  // [SECURITY]: Em PROD, ignoramos o token pois a Edge Function já enviou via 'Set-Cookie'.
  if (USE_COOKIE || !token || typeof window === "undefined") return;
  sessionStorage.setItem(TOKEN_KEY, token);
}

// =========================================================================
// [METADATA]: GERENCIAMENTO DE TEMPO E ESTADO LOCAL (ZERO LOCALSTORAGE)
// =========================================================================

// [F27]: `setSessionMetadata`/`getTimeDelta` (logoff proativo) removidos — eram
// código morto: o sbx-auth nunca devolveu `expires_at`/`server_now_ms` e nada
// lia esses valores. A expiração é tratada pelo SessionGuard (401 + handoff).

/**
 * Purgador universal de sessão (Usado no Logoff ou Expiração).
 * @description Garante a limpeza atômica de todas as chaves de sessão e preferências
 * associadas no sessionStorage, cumprindo o escopo estrito de Zero LocalStorage.
 *
 * [ZERO RESÍDUO]: além do transporte da sessão, purga todo o rastro do usuário
 * anterior na mesma aba (identificador, hash de throttle, fila de telemetria e
 * snapshot de proponente legado). Sem isso, um resíduo sobrevive à troca de conta.
 */
export function clearSession() {
  if (typeof window === "undefined") return;

  // Transporte e metadados temporais da sessão
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem("session_expires_at");
  sessionStorage.removeItem("time_delta");

  // Rastro do usuário anterior (identificador e telemetria local)
  sessionStorage.removeItem("user_id");
  sessionStorage.removeItem("sbx.login.last");
  sessionStorage.removeItem("sbx.login.queue");

  // Resíduos legados de PII (jornadas antigas) — purga defensiva
  sessionStorage.removeItem("sbx.proponent");
  sessionStorage.removeItem("user_profile");
  sessionStorage.removeItem("access_token_sbx");
}

/**
 * @fileoverview Purgador completo para Logout Manual intencional (Limpa tudo, incluindo o ambiente).
 */
export function manualLogout() {
  if (typeof window === "undefined") return;
  clearSession();
  sessionStorage.removeItem("sbx_env_pref"); // 👈 Só apaga a preferência no clique do botão de sair
}

// =========================================================================
// [NETWORK]: INJEÇÃO NAS REQUISIÇÕES HTTP
// =========================================================================

/**
 * Constrói os cabeçalhos dinâmicos de autenticação para o Client HTTP.
 * @returns Headers contendo o token (DEV) ou um objeto vazio (PROD, onde o browser age sozinho).
 */
export function authHeaders(): HeadersInit {
  if (USE_COOKIE || typeof window === "undefined") return {}; // O navegador anexa o cookie automaticamente

  const token = sessionStorage.getItem(TOKEN_KEY);
  return token ? { "x-session-token": token } : {};
}

/**
 * Configuração base exportada para qualquer requisição `fetch` da aplicação.
 * @description Garante que requisições de Produção levem a flag 'credentials: include'.
 */
export const fetchOptions: RequestInit = {
  credentials: USE_COOKIE ? "include" : "omit",
};

// =========================================================================
// [UPSTREAM_ENV]: RESOLUÇÃO DE AMBIENTE ALVO (SUPERBID - ZERO LOCALSTORAGE)
// =========================================================================

/**
 * Aviso do login por cookie no corpo das chamadas que criam a sessão: o servidor grava o cookie e não devolve o token.
 */
export const sessionModeField = (): { session_mode?: "cookie" } => (USE_COOKIE ? { session_mode: "cookie" } : {});

/**
 * Determina o ambiente inicial que deve ser assumido para a autenticação.
 * @description Abstrai a lógica de fallback da interface, aplicando a hierarquia:
 * 1. Variável de ambiente (Hard lock)
 * 2. Preferência salva no sessionStorage da aba (Memória de DX isolada)
 * 3. 'production' (Fallback padrão configurado)
 * @returns {"staging" | "production"}
 */
export function getDefaultSbxEnvironment(): "staging" | "production" {
  const envConfig = import.meta.env.VITE_SBX_ENVIRONMENT;
  if (envConfig === "production" || envConfig === "staging") {
    return envConfig;
  }

  if (typeof window === "undefined") {
    return "production";
  }

  // [SECURITY & DX]: Lido do sessionStorage para evitar persistência em disco (Zero LocalStorage)
  const savedPref = sessionStorage.getItem("sbx_env_pref");
  if (savedPref === "production" || savedPref === "staging") {
    return savedPref;
  }

  return "production";
}

/**
 * Avalia se o ambiente de destino foi imposto pelas variáveis de build.
 * @description Usado pela interface gráfica para decidir se exibe ou bloqueia
 * os controles de alteração de ambiente para o usuário.
 * @returns {boolean} `true` se o ambiente não pode ser alterado via UI.
 */
export function isEnvironmentLocked(): boolean {
  return !!import.meta.env.VITE_SBX_ENVIRONMENT;
}

/**
 * Persiste a seleção manual do ambiente no client-side.
 * @description Melhora a DX mantendo a escolha do desenvolvedor/QA ativa após reloads da aba (F5),
 * mas respeitando o isolamento do sessionStorage (purgado no logout ou fechamento da aba).
 * Não tem efeito se `isEnvironmentLocked()` for verdadeiro.
 * @param env {"staging" | "production"}
 */
export function setSbxEnvironmentPreference(env: "staging" | "production") {
  if (typeof window === "undefined") return;
  sessionStorage.setItem("sbx_env_pref", env);
}

/**
 * Recupera o token para injeção manual em payloads (Ex: Form POST invisível).
 * @returns {string} O token em DEV/Lovable, ou vazio em PROD (onde o Cookie age sozinho).
 */
export function getTokenForPayload(): string {
  if (USE_COOKIE || typeof window === "undefined") return ""; // Bloqueio de segurança: deixa o Cookie fazer o trabalho.
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

/**
 * Recupera o ambiente
 * @returns {boolean}
 */
export const hasSbxEnvironmentPreference = (): boolean => {
  if (typeof window === "undefined") return false; // Proteção contra SSR
  return !!sessionStorage.getItem("sbx_env_pref");
};
