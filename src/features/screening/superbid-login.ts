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

/** Vai para o login da Superbid; volta em `returnTo` (caminho do Screening). */
export async function startSuperbidLogin(env: SuperbidEnv, returnTo: string) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const back = returnTo.startsWith("/screening") && !returnTo.startsWith("//") ? returnTo : "/screening";
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, env, back }));
  const q = new URLSearchParams({
    client_id: "platform-client", response_type: "code", scope: "openid", redirect_uri: redirectUri(),
    code_challenge: challenge, code_challenge_method: "S256", state,
  });
  window.location.assign(`${SSO[env]}/auth?${q}`);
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
  const pending = read<{ verifier: string; state: string; env: SuperbidEnv; back: string }>(PENDING_KEY);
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
