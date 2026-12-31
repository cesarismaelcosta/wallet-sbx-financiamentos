/**
 * @fileoverview Quem fez a chamada e o que ela pedia, para o e-mail de alerta
 * @path supabase/functions/_shared/alert-request.ts
 *
 * Usado no alerta de limite de chamadas (`_shared/rate-limit.ts`) e na busca de ofertas sem login (`public-gateway`).
 * No limite, a chamada foi barrada antes de a sessão ser conferida: a conferência é feita aqui, só para o e-mail.
 *
 * [QUEM]
 * - Sessão com assinatura válida: login e código do usuário (o e-mail vem da visita, em `_shared/alert-details.ts`).
 * - Tela de login (`sbx-auth`): só o que foi digitado no campo de login. A senha nunca é lida.
 * - Funcionário (backoffice e Screening): e-mail do login do Google, conferido no Supabase.
 * - Sem nada disso: não há pessoa, e o e-mail mostra as contas que usaram o IP.
 *
 * Visita, simulação e oferta vêm da própria chamada, sem conferência: vão com `untrustedIds` (regra 5 de
 * `_shared/alert-details.ts`).
 *
 * Histórico:
 * - 31/12/2026: `recentAccounts` lê o banco pela conexão direta e não recebe mais o cliente (v223).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 29/12/2026: criação (v190).
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import type { SupabaseClient } from "./deps/supabase.ts";
import { validateRequest } from "./auth.ts";
import { verifySessionToken } from "./jwt.ts";
import { FUNCTION_CONFIGS } from "./registry.ts";
import { type AlertDetails, type AlertIds, type AlertPerson, originFromRequest, recentAccounts } from "./alert-details.ts";

/** O que cada passo ou ação quer dizer, em português. Fora da lista, a linha não aparece. */
const DOING: Record<string, string> = {
  EXECUTE_SIMULATION: "Simulando",
  CHOOSE_CONDITION: "Escolhendo a condição",
  SUBMIT_LEAD: "Enviando a proposta",
  CONSULT: "Abrindo a simulação de uma oferta",
  VISIT: "Abrindo uma página",
  OFFERS: "Abrindo a lista de ofertas",
  HOME: "Abrindo a página inicial",
  SIGNIN: "Indo para o login",
};

/** Tamanho máximo do corpo lido para o alerta. */
const MAX_BODY = 200_000;

/** Corpo da chamada (JSON ou formulário). Grande demais, ilegível ou já lido: vazio. */
async function readBody(req: Request): Promise<Record<string, unknown>> {
  if (req.method !== "POST" || req.bodyUsed || Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return {};
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return {};
    const body = (req.headers.get("content-type") ?? "").includes("form-urlencoded")
      ? Object.fromEntries(new URLSearchParams(text))
      : JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  } catch {
    return {};
  }
}

/** Pessoa da sessão, ou funcionário nas funções internas. Sem sessão válida: `null`. */
async function personOf(client: SupabaseClient, functionName: string, req: Request): Promise<AlertPerson | null> {
  const mode = FUNCTION_CONFIGS[functionName]?.authMode?.type;
  try {
    if (mode === "session") {
      const { session_token } = await validateRequest(req);
      const { data } = await verifySessionToken(session_token);
      return data ? { login: data.login, userId: data.userId } : null;
    }
    if (mode === "staff-google-auth") {
      const token = (req.headers.get("authorization") ?? "").replace(/^bearer\s+/i, "");
      if (!token || token.startsWith("sb_")) return null;
      const { data } = await client.auth.getUser(token);
      return data?.user?.email ? { email: data.user.email } : null;
    }
  } catch { /* sessão ausente, vencida ou inválida: sem pessoa */ }
  return null;
}

/** Parâmetros da página de origem (cabeçalho `x-original-url` ou, sem ele, o `referer`). */
function pageOf(req: Request): { page: string; params: URLSearchParams } {
  const page = req.headers.get("x-original-url") || req.headers.get("referer") || "";
  try {
    return { page, params: new URL(page, "https://app.local").searchParams };
  } catch {
    return { page: "", params: new URLSearchParams() };
  }
}

/**
 * Junta o que a chamada conta: pessoa, visita, página, produto, oferta, origem e contas do IP. Só chamar quando o alerta
 * for mesmo sair: lê o corpo e consulta o banco. Nunca lança.
 */
export async function requestDetails(
  client: SupabaseClient,
  functionName: string,
  req: Request,
  ip: string,
): Promise<{ ids: AlertIds; details: AlertDetails }> {
  const { page, params } = pageOf(req);
  let query = new URLSearchParams();
  try { query = new URL(req.url).searchParams; } catch { /* sem endereço */ }

  const isLogin = functionName === "sbx-auth";
  const body = await readBody(req);
  /** Valor simples pedido na chamada: corpo, endereço da função ou página de origem. */
  const pick = (name: string): string | null => {
    const value = body[name] ?? query.get(name) ?? params.get(name);
    return typeof value === "string" || typeof value === "number" ? String(value).slice(0, 100) : null;
  };

  const who = await personOf(client, functionName, req);
  const [origin, ipAccounts] = await Promise.all([originFromRequest(req, ip), recentAccounts(ip, who?.userId)]);
  // `step` só existe na financial-gateway; sem ele, ela simula
  const step = pick("step") ?? (functionName === "financial-gateway" && req.method === "POST" ? "EXECUTE_SIMULATION" : pick("action"));
  return {
    ids: { visitId: pick("visit_id"), visitUpdateId: pick("visit_update_id"), simulationId: pick("simulation_id") },
    details: {
      who,
      typedLogin: isLogin && typeof body.username === "string" ? body.username.slice(0, 200) : null,
      doing: isLogin ? "Tentando entrar" : DOING[String(step ?? "").toUpperCase()] ?? null,
      page,
      productId: pick("product_id"),
      partnerId: pick("partner_id"),
      offer: { id: pick("offer_id") },
      origin,
      ipAccounts,
      untrustedIds: true,
    },
  };
}
