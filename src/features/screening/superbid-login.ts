/**
 * @fileoverview Screening — login da Superbid (Keycloak) para gravar no Webdesk em nome da pessoa
 * @path src/features/screening/superbid-login.ts
 *
 * Authorization Code + PKCE no cliente público `platform-client` (realm `sbws`), o mesmo do Webdesk.
 * A senha nunca passa pelo nosso sistema: a pessoa entra na tela da Superbid e volta para
 * `/screening/superbid-callback`; a troca do código pelo token é feita pela Edge Function
 * `screening-financing` (o Keycloak não libera CORS para o nosso domínio).
 * Token: só no sessionStorage desta aba (some ao fechar), renovado pela mesma Edge Function.
 * Ambiente da Superbid: escolhido na janela (os lotes do Screening são de produção; staging, para teste).
 * Login: numa janela pequena (`loginWithPopup`); a página de volta avisa o Screening por
 * BroadcastChannel e fecha, sem recarregar a tela. Popup bloqueado: login na própria página.
 * Sessão: fica ativa enquanto o Screening estiver aberto (`startSuperbidKeepAlive`, chamada pelo
 * ScreeningAuthContext, renova antes de vencer); "Sair" do Screening também sai da Superbid
 * (`superbidLogout`, encerra a sessão no Keycloak → sai do Webdesk). Sessão vencida que não renova
 * é apagada: a próxima ação de financiamento chama o login de novo (`requireSuperbidToken`).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { superbidToken } from "@/features/screening/screening-api";

export type SuperbidEnv = "staging" | "production";

const SSO: Record<SuperbidEnv, string> = {
  staging: "https://sso.stage.superbid.net/auth/realms/sbws/protocol/openid-connect",
  production: "https://sso.superbid.net/auth/realms/sbws/protocol/openid-connect",
};
const PENDING_KEY = "screening.superbid.pending";
const SESSION_KEY = "screening.superbid.session";

type Session = { access_token: string; refresh_token: string | null; expires_at: number; environment: SuperbidEnv; email: string | null };

const redirectUri = () => `${window.location.origin}/screening/superbid-callback`;

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function read<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null") as T | null;
  } catch {
    return null;
  }
}

/** Sessão atual da Superbid nesta aba (ou null). */
export function getSuperbidSession(): Session | null {
  return read<Session>(SESSION_KEY);
}

/** Esquece o login da Superbid nesta aba. */
export function clearSuperbidSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* aba sem storage */ }
}

/** Prepara o login (PKCE e state guardados nesta aba) e devolve o endereço do login da Superbid. */
async function authUrl(env: SuperbidEnv, returnTo: string, popup: boolean): Promise<string> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const back = returnTo.startsWith("/screening") && !returnTo.startsWith("//") ? returnTo : "/screening";
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, env, back, popup }));
  const q = new URLSearchParams({
    client_id: "platform-client", response_type: "code", scope: "openid", redirect_uri: redirectUri(),
    code_challenge: challenge, code_challenge_method: "S256", state,
  });
  return `${SSO[env]}/auth?${q}`;
}

/** Vai para o login da Superbid na própria página; volta em `returnTo` (reserva do popup bloqueado). */
export async function startSuperbidLogin(env: SuperbidEnv, returnTo: string) {
  window.location.assign(await authUrl(env, returnTo, false));
}

/** Canal entre a janelinha do login e o Screening (mesma origem; não depende de window.opener). */
export const LOGIN_CHANNEL = "screening-superbid-login";
export type LoginMessage = { type: "superbid-login"; code: string | null; state: string | null; error: string | null };

const POPUP_NAME = "superbid-login";
// state do login aberto no popup (localStorage: o popup não vê o sessionStorage da aba de origem).
// Só o state (não é segredo); apagado quando o login termina.
const POPUP_STATE_KEY = "screening.superbid.popup_state";

/** Esta janela é o popup do login? (state da volta = o guardado pela aba de origem, ou nome da janela). */
export function isPopupLogin(): boolean {
  let state: string | null = null;
  try { state = localStorage.getItem(POPUP_STATE_KEY); } catch { /* sem storage */ }
  const back = new URLSearchParams(window.location.search).get("state");
  return (!!state && state === back) || window.name === POPUP_NAME;
}

/**
 * Login da Superbid numa janela pequena (popup), sem sair do Screening. A página de volta manda
 * code/state por BroadcastChannel e fecha; aqui a troca pelo token é feita (finishSuperbidLogin).
 * true = logado; false = a pessoa fechou a janela. Erro "popup_blocked" = navegador bloqueou.
 */
export async function loginWithPopup(env: SuperbidEnv, returnTo: string): Promise<boolean> {
  // Abre já (no clique), senão o navegador bloqueia; o endereço do login vem logo depois
  const w = window.open("", POPUP_NAME, "popup,width=520,height=680");
  if (!w) throw new Error("popup_blocked");
  const url = await authUrl(env, returnTo, true);
  try { localStorage.setItem(POPUP_STATE_KEY, new URL(url).searchParams.get("state") ?? ""); } catch { /* sem storage */ }
  w.location.href = url;
  return await new Promise<boolean>((resolve, reject) => {
    const channel = new BroadcastChannel(LOGIN_CHANNEL);
    let done = false;
    // Recebeu a volta do login: a troca pelo token pode demorar mais que o popup fechar
    let received = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      window.clearInterval(timer);
      channel.close();
      try { localStorage.removeItem(POPUP_STATE_KEY); } catch { /* sem storage */ }
      fn();
    };
    channel.onmessage = (e: MessageEvent<LoginMessage>) => {
      if (e.data?.type !== "superbid-login") return;
      received = true;
      if (e.data.error || !e.data.code) return finish(() => reject(new Error("superbid_login_failed")));
      const params = new URLSearchParams({ code: e.data.code, state: e.data.state ?? "" });
      finishSuperbidLogin(params).then(() => finish(() => resolve(true)), (err) => finish(() => reject(err)));
    };
    // Janela fechada sem login
    const timer = window.setInterval(() => {
      if (w.closed && !received) window.setTimeout(() => { if (!received) finish(() => resolve(false)); }, 1500);
    }, 500);
  });
}

/**
 * Token válido no ambiente pedido; sem sessão, vencida ou de outro ambiente, abre o login no popup
 * e continua. null = a pessoa fechou o login. Popup bloqueado: login na própria página (sai daqui).
 */
export async function ensureSuperbidToken(env: SuperbidEnv, returnTo: string, beforeRedirect?: () => void): Promise<string | null> {
  const s = getSuperbidSession();
  const token = s && s.environment === env ? await validSuperbidToken() : null;
  if (token) return token;
  clearSuperbidSession();
  try {
    if (!(await loginWithPopup(env, returnTo))) return null;
  } catch (err) {
    if ((err as Error).message !== "popup_blocked") throw err;
    beforeRedirect?.();
    await startSuperbidLogin(env, returnTo);
    return null;
  }
  return getSuperbidSession()?.access_token ?? null;
}

// Volta do login em andamento (pelo code): a mesma volta processada de novo (ex.: efeito do React
// rodando 2 vezes em desenvolvimento) reaproveita o resultado, sem trocar o código de novo.
let finishing: { code: string; promise: Promise<string> } | null = null;

/** Na volta do login: confere o state, troca o código e guarda a sessão. Devolve o caminho de volta. */
export function finishSuperbidLogin(params: URLSearchParams): Promise<string> {
  const code = params.get("code") ?? "";
  if (finishing && finishing.code === code) return finishing.promise;
  const promise = exchangeOnce(params);
  finishing = { code, promise };
  return promise;
}

async function exchangeOnce(params: URLSearchParams): Promise<string> {
  const pending = read<{ verifier: string; state: string; env: SuperbidEnv; back: string; popup?: boolean }>(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY);
  const code = params.get("code");
  if (!pending || !code || params.get("state") !== pending.state) throw new Error("superbid_login_failed");
  const t = await superbidToken({ action: "login", environment: pending.env, code, verifier: pending.verifier, redirect_uri: redirectUri() });
  save(t);
  return pending.back;
}

function save(t: { access_token: string; refresh_token: string | null; expires_in: number; environment: SuperbidEnv; email: string | null }) {
  const s: Session = { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + t.expires_in * 1000, environment: t.environment, email: t.email };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

/** Token válido por pelo menos `minMs` (renova se preciso); null = precisa entrar de novo. */
export async function validSuperbidToken(minMs = 30_000): Promise<string | null> {
  const s = getSuperbidSession();
  if (!s) return null;
  if (s.expires_at - Date.now() > minMs) return s.access_token;
  if (!s.refresh_token) return null;
  try {
    const t = await superbidToken({ action: "refresh", environment: s.environment, refresh_token: s.refresh_token });
    save(t);
    return t.access_token;
  } catch {
    clearSuperbidSession();
    return null;
  }
}

/**
 * Token da Superbid no ambiente pedido. Sem sessão, em outro ambiente ou vencida sem renovar:
 * apaga a sessão e vai para o login (a página sai daqui; devolve null). `returnTo` = caminho do
 * Screening para voltar; quem chama guarda antes o que precisa reabrir.
 */
export async function requireSuperbidToken(env: SuperbidEnv, returnTo: string): Promise<string | null> {
  const s = getSuperbidSession();
  const token = s && s.environment === env ? await validSuperbidToken() : null;
  if (token) return token;
  clearSuperbidSession();
  await startSuperbidLogin(env, returnTo);
  return null;
}

/** Sai da Superbid: encerra a sessão no Keycloak (sai do Webdesk) e apaga a desta aba. Não lança. */
export async function superbidLogout(): Promise<void> {
  const s = getSuperbidSession();
  clearSuperbidSession();
  if (!s?.refresh_token) return;
  try {
    await superbidToken({ action: "logout", environment: s.environment, refresh_token: s.refresh_token });
  } catch {
    // sessão já vencida na Superbid: nada a fazer
  }
}

/** Mantém a sessão da Superbid ativa enquanto o Screening estiver aberto. Devolve a função que para. */
export function startSuperbidKeepAlive(intervalMs = 60_000): () => void {
  const tick = () => { if (getSuperbidSession()) void validSuperbidToken(intervalMs + 30_000); };
  tick();
  const id = window.setInterval(tick, intervalMs);
  return () => window.clearInterval(id);
}
