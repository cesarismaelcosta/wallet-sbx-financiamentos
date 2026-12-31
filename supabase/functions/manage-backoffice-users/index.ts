/**
 * @fileoverview GESTÃO DE USUÁRIOS DO BACKOFFICE (Admin Control Plane)
 * @path supabase/functions/manage-backoffice-users/index.ts
 * 
 * =========================================================================
 * [ARQUITETURA DE CONTROLE DE ACESSO - RBAC]
 * =========================================================================
 * Endpoint restrito e protegido estritamente para administradores do sistema.
 * 
 * RESPONSABILIDADES:
 * 1. Auditoria de Identidade: Validação criptográfica do JWT do solicitante.
 * 2. Verificação de Privilégios: Consulta cruzada na tabela `backoffice_users`.
 * 3. Gestão de Ciclo de Vida: Registro, alteração de papéis, permissões granulares e desativação 
 *    com encerramento forçado de sessão (Kill Switch).
 * 4. Login Superbid (`sbx_login`): login do usuário interno na Superbid; mostra o link "Backoffice"
 *    no menu do avatar do hub (ver `_shared/backoffice-access.ts`). Opcional, sem espaços,
 *    2 a 100 caracteres, único sem diferenciar maiúsculas (índice backoffice_users_sbx_login_key).
 * 4b. Só sessão de login GOOGLE (isGoogleSession: amr "oauth" + provider "google") em todas as
 *    ações, como nas funções do banco (migração 20261123140000).
 * 5. Pedido de acesso (tabela `backoffice_access_requests`, migração 20261123100000):
 *    - `my_access_request` / `request_access`: qualquer pessoa logada com GOOGLE, e-mail num domínio
 *      ativo de `allowed_email_domains` e fora de `backoffice_users`. Pede só PRODUTOS e o motivo
 *      (quem pede não conhece os parceiros); um pedido pendente por vez; e-mail aos admins ativos.
 *    - `list_requests` / `approve_request` / `reject_request`: só admin. A lista traz
 *      `product_partners` (produto → parceiros) e `suggested_partners`: parceiros com rota ativa (orchestrator_configs, PRODUCT ou CATEGORY via
 *      category_types.product_id) para os produtos pedidos; a tela de liberação já os marca. Liberar cria o usuário
 *      (mesma regra do `register`, e-mail do pedido) e avisa a pessoa; recusar exige motivo e avisa.
 *    E-mails: `_shared/backoffice-access-email.ts` (notification_outbox, context_type BACKOFFICE_ACCESS).
 * 6. Alertas do grupo Acesso [23/12/2026] (`_shared/alert.ts`): usuário do backoffice criado ou alterado
 *    (register, approve_request, set_active, set_role, update_permissions) e usuário do Screening criado ou
 *    alterado. Dizem quem fez, em quem e o que mudou, com os e-mails mascarados, e lembram do grupo Wallet
 *    Produtos. Gravação que não muda nada não gera alerta.
 * 7. `save_screening_user` [23/12/2026]: grava pela RPC de mesmo nome com a sessão de quem chamou (a RPC, versão 4,
 *    confere o admin de novo, exige cadastro ativo no backoffice e registra o autor) e dispara o alerta aqui, no servidor. Antes a tela chamava a RPC direto.
 *    A situação antes e depois, para o texto do alerta, vem da RPC `get_screening_users`, com a mesma sessão: a chave
 *    secreta não tem permissão nas tabelas `screening_*`.
 * 8. Inativar usuário inativa os alertas do mesmo e-mail [25/12/2026], no banco (gatilho inactivate_user_alerts; SQL em
 *    backoffice.users.lazy.tsx): do backoffice, os do sistema e os do Screening; do Screening, só os dele. O último
 *    destinatário ativo dos alertas do sistema continua ativo; nesse caso `set_active` devolve `alert_kept: true`
 *    e a tela avisa.
 * 9. Quem criou e quem alterou: register e approve_request gravam created_by e updated_by; as demais, só updated_by.
 *    SQL da tabela backoffice_users em backoffice.users.lazy.tsx.
 *
 * -------------------------------------------------------------------------
 * [BANCO] backoffice_access_requests — migração 20261123100000
 * -------------------------------------------------------------------------
 * CREATE TABLE public.backoffice_access_requests (
 *   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 *   email text NOT NULL,
 *   name text,
 *   partners jsonb NOT NULL DEFAULT '[]',   -- não usado no pedido (só produtos); fica []
 *   products jsonb NOT NULL DEFAULT '[]',   -- ids de product_types pedidos
 *   reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
 *   status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
 *   rejected_reason text,
 *   requested_at timestamptz NOT NULL DEFAULT now(),
 *   decided_at timestamptz,
 *   decided_by text                         -- e-mail do admin que liberou/recusou
 * );
 * CREATE UNIQUE INDEX backoffice_access_requests_pending_key ON ... (lower(email)) WHERE status = 'pending';
 * CREATE INDEX idx_backoffice_access_requests_email ON ... (lower(email), requested_at DESC);
 * ALTER TABLE ... ENABLE ROW LEVEL SECURITY;   -- navegador não lê nem grava
 * CREATE POLICY "Sem_Acesso_Direto" ON ... AS RESTRICTIVE FOR ALL TO anon, authenticated
 *   USING (false) WITH CHECK (false);         -- migração 20261123110000
 * REVOKE ALL ON ... FROM public, anon, authenticated;
 * GRANT ALL ON ... TO service_role;            -- só esta Edge Function (service_role)
 *
 * Na mesma migração: os admins de backoffice_users viram manager, menos cesar.costa e
 * joao.freitas (auditoria ROLE_CHANGE pela trigger); e o CHECK de context_type de
 * notification_outbox e notifications passa a aceitar 'BACKOFFICE_ACCESS'.
 * Lê também (service_role): orchestrator_configs (partner_id, config_type, lookup_id, is_active),
 * category_types (id, product_id), partners, product_types, allowed_email_domains.
 *
 * Histórico:
 * - 31/12/2026: usuário do Screening lido pela RPC `get_screening_users`, e não mais direto na tabela com a chave secreta (v219).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: supabase-js 2.45.0 → 2.103.3, a mesma do site (alerta de segurança) (v118).
 * - 25/12/2026: created_by gravado ao cadastrar e ao liberar um pedido de acesso (v103).
 */

import { createClient } from "../_shared/deps/supabase.ts";
import { serve } from "../_shared/deps/http.ts";
import { withSecurity } from "../_shared/server.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import { ACCESS_GROUP_NOTICE, type AlertKey } from "../_shared/alert-catalog.ts";
import { queueAccessEmail } from "../_shared/backoffice-access-email.ts";
import { getSupabasePublishableKey, getSupabaseSecretKey } from "../_shared/supabase-keys.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SECRET_KEY = getSupabaseSecretKey();
const PUBLISHABLE_KEY = getSupabasePublishableKey();

// Cliente administrativo restrito ao escopo do servidor
const adminClient = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Role = "admin" | "manager" | "viewer";

// ATUALIZADO: Adicionado suporte para as colunas JSONB nas Interfaces
interface RegisterPayload { 
  action: "register"; 
  email: string; 
  name: string; 
  role: Role; 
  allowed_partners?: string[]; 
  allowed_products?: string[]; 
  sbx_login?: string | null;
}
interface SetActivePayload { 
  action: "set_active"; 
  id: string; 
  is_active: boolean; 
}
interface SetRolePayload { 
  action: "set_role"; 
  id: string; 
  role: Role;
  allowed_partners?: string[]; 
  allowed_products?: string[]; 
}
// NOVA AÇÃO: Atualizar permissões na tabela
interface UpdatePermissionsPayload {
  action: "update_permissions";
  id: string;
  allowed_partners: string[];
  allowed_products: string[];
}
interface SetSbxLoginPayload {
  action: "set_sbx_login";
  id: string;
  sbx_login: string | null;
}
interface ListPayload { action: "list"; }
interface MyAccessRequestPayload { action: "my_access_request"; }
interface RequestAccessPayload {
  action: "request_access";
  products: string[];
  reason: string;
}
interface ListRequestsPayload { action: "list_requests"; }
interface ApproveRequestPayload {
  action: "approve_request";
  id: string;
  name: string;
  role: Role;
  allowed_partners?: string[];
  allowed_products?: string[];
  sbx_login?: string | null;
}
interface RejectRequestPayload { action: "reject_request"; id: string; reason: string; }
interface SaveScreeningUserPayload { action: "save_screening_user"; user: Record<string, unknown>; }

type Payload = RegisterPayload | SetActivePayload | SetRolePayload | UpdatePermissionsPayload | SetSbxLoginPayload | ListPayload
  | MyAccessRequestPayload | RequestAccessPayload | ListRequestsPayload | ApproveRequestPayload | RejectRequestPayload | SaveScreeningUserPayload;

/** Ações de quem ainda não é usuário do backoffice (pedido de acesso). */
const REQUESTER_ACTIONS = new Set(["my_access_request", "request_access"]);

/** Lista de ids (texto), só os que existem em `valid`, sem repetir. */
function pickIds(value: unknown, valid: Set<string>): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => String(v)).filter((v) => valid.has(v)))];
}

/** Parceiros e produtos (id + nome) para a tela do pedido e para os e-mails. */
async function loadCatalog() {
  const [{ data: partners }, { data: products }] = await Promise.all([
    adminClient.from("partners").select("id, name").order("name"),
    adminClient.from("product_types").select("id, name").order("name"),
  ]);
  const toOptions = (rows: { id: number | string; name: string }[] | null) =>
    (rows || []).map((r) => ({ id: String(r.id), name: r.name }));
  return { partners: toOptions(partners), products: toOptions(products) };
}

/** Nomes dos ids (para o e-mail); id sem nome fica como está. */
function namesOf(ids: string[], options: { id: string; name: string }[]) {
  return ids.map((id) => options.find((o) => o.id === id)?.name || id);
}

/** Produto → parceiros com rota ativa (orchestrator_configs PRODUCT, ou CATEGORY pela categoria do produto). */
async function partnersByProduct(): Promise<Map<string, Set<string>>> {
  const [{ data: configs }, { data: categories }] = await Promise.all([
    adminClient.from("orchestrator_configs").select("partner_id, config_type, lookup_id").eq("is_active", true),
    adminClient.from("category_types").select("id, product_id"),
  ]);
  const categoryProduct = new Map((categories || []).map((c: { id: number; product_id: number | null }) => [String(c.id), String(c.product_id ?? "")]));
  const map = new Map<string, Set<string>>();
  for (const c of (configs || []) as { partner_id: number | null; config_type: string; lookup_id: number | null }[]) {
    if (c.partner_id == null || c.lookup_id == null) continue;
    const product = c.config_type === "PRODUCT" ? String(c.lookup_id)
      : c.config_type === "CATEGORY" ? categoryProduct.get(String(c.lookup_id)) || "" : "";
    if (!product) continue;
    if (!map.has(product)) map.set(product, new Set());
    map.get(product)!.add(String(c.partner_id));
  }
  return map;
}

/** E-mail para `ilike` exato (sem curingas % e _). */
const likeExact = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/** Conta de login (auth.users) pelo e-mail, percorrendo as páginas da listagem de usuários. */
async function findAuthUserByEmail(email: string): Promise<{ id: string } | null> {
  const target = String(email || "").toLowerCase();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = data.users.find((u: { id: string; email?: string }) => (u.email || "").toLowerCase() === target);
    if (found) return { id: found.id };
    if (data.users.length < 200) return null;
  }
  return null;
}

const ROLE_LABELS: Record<string, string> = { admin: "Administrador", manager: "Gerente", viewer: "Visualizador" };
const roleLabel = (role: unknown) => ROLE_LABELS[String(role)] || String(role);

/** E-mail mascarado para o alerta: c***@dominio.com. O caractere invisível antes do ponto evita que o Gmail vire o domínio em link. */
function maskEmail(email: unknown): string {
  const [user, domain] = String(email || "").split("@");
  return domain ? `${user.slice(0, 1)}***@${domain.replaceAll(".", "\u200B.")}` : "***";
}

type UserState = { email: string; role: string; is_active: boolean; allowed_partners?: unknown; allowed_products?: unknown };
const USER_STATE = "email, role, is_active, allowed_partners, allowed_products";

const sameList = (a: unknown, b: unknown) =>
  JSON.stringify([...(Array.isArray(a) ? a : [])].map(String).sort()) === JSON.stringify([...(Array.isArray(b) ? b : [])].map(String).sort());

/** O que mudou, em texto. Sem `before` = cadastro. Vazio = nada mudou. */
function describeChanges(before: UserState | null, after: UserState): string[] {
  if (!before) return [`Cadastro com perfil ${roleLabel(after.role)}`];
  const changes: string[] = [];
  if (before.email !== after.email) changes.push(`E-mail: ${maskEmail(before.email)} → ${maskEmail(after.email)}`);
  if (before.role !== after.role) changes.push(`Perfil: ${roleLabel(before.role)} → ${roleLabel(after.role)}`);
  if (before.is_active !== after.is_active) changes.push(after.is_active ? "Usuário ativado" : "Usuário inativado");
  if (!sameList(before.allowed_partners, after.allowed_partners)) changes.push("Parceiros permitidos alterados");
  if (!sameList(before.allowed_products, after.allowed_products)) changes.push("Produtos permitidos alterados");
  return changes;
}

/** Alerta do grupo Acesso. Não lança e não muda a resposta (`sendSystemAlert`). */
async function alertUserChange(alert: Extract<AlertKey, "backoffice_user_changed" | "screening_user_changed">, actorEmail: string, before: UserState | null, after: UserState) {
  const changes = describeChanges(before, after);
  if (!changes.length) return;
  const where = alert === "backoffice_user_changed" ? "backoffice" : "Screening";
  await sendSystemAlert(adminClient, {
    alert,
    context: `usuários do ${where}`,
    subject: `Alerta de Acesso: usuário do ${where} ${before ? "alterado" : "criado"}`,
    message: [
      `Usuário: ${maskEmail(after.email)}`,
      `Feito por: ${maskEmail(actorEmail)}`,
      ...changes,
      "",
      alert === "backoffice_user_changed" ? ACCESS_GROUP_NOTICE.backoffice : ACCESS_GROUP_NOTICE.screening,
    ].join("\n"),
    rawPayload: { operation: before ? "UPDATE" : "CREATE", timestamp: new Date().toISOString() },
  });
}

/** Situação atual de um usuário do backoffice, para comparar no alerta. */
async function backofficeUserState(id: string): Promise<UserState | null> {
  const { data } = await adminClient.from("backoffice_users").select(USER_STATE).eq("id", id).maybeSingle();
  return (data as UserState | null) ?? null;
}

/** E-mails dos admins ativos (destinatários do pedido). */
async function adminEmails(): Promise<string[]> {
  const { data } = await adminClient.from("backoffice_users").select("email").eq("role", "admin").eq("is_active", true);
  return (data || []).map((r: { email: string }) => r.email);
}

/**
 * Quem pede acesso: sessão válida, login pelo GOOGLE, e-mail de domínio ativo em
 * `allowed_email_domains` e ainda fora de `backoffice_users`.
 */
async function ensureRequester(authHeader: string | null) {
  if (!authHeader) return { ok: false as const, status: 401, error: "missing_authorization" };
  const token = authHeader.replace(/bearer\s+/i, "").trim();
  const userClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await userClient.auth.getUser(token);
  if (error || !user?.email) return { ok: false as const, status: 401, error: "unauthenticated" };
  if (!isGoogleSession(token)) return { ok: false as const, status: 403, error: "google_only" };

  const email = user.email.toLowerCase();
  const domain = email.split("@")[1] || "";
  const { data: domainRow } = await adminClient
    .from("allowed_email_domains").select("domain").eq("domain", domain).eq("is_active", true).maybeSingle();
  if (!domainRow) return { ok: false as const, status: 403, error: "domain_not_allowed" };

  const { data: existing } = await adminClient
    .from("backoffice_users").select("id").ilike("email", likeExact(email)).maybeSingle();
  if (existing) return { ok: false as const, status: 409, error: "already_registered" };

  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const name = String(meta.full_name || meta.name || "").trim().slice(0, 200) || null;
  return { ok: true as const, email, name };
}

/** Login Superbid normalizado: vazio = null; inválido (espaço, tamanho) = undefined. */
function normalizeSbxLogin(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  const login = String(value).trim();
  if (!login) return null;
  return /^\S{2,100}$/.test(login) ? login : undefined;
}

/**
 * Erro de gravação → resposta. Login já usado = 409 sbx_login_in_use; e-mail já cadastrado =
 * 409 email_in_use. Demais: 500 genérico (a mensagem do banco fica só no log, não vai ao navegador).
 */
function writeError(error: { code?: string; message: string }) {
  if (error.code === "23505" && /sbx_login/.test(error.message)) {
    return { status: 409, data: { error: "sbx_login_in_use" } };
  }
  if (error.code === "23505" && /email/.test(error.message)) {
    return { status: 409, data: { error: "email_in_use" } };
  }
  debugLog("[manage-backoffice-users] Erro de banco:", error.message);
  return { status: 500, data: { error: "database_error" } };
}

/**
 * Sessão de login GOOGLE: o token (já validado por auth.getUser) tem amr com método "oauth" e
 * app_metadata.providers com "google". Mesma regra das funções do banco (migração 20261123140000).
 */
function isGoogleSession(token: string): boolean {
  try {
    const part = token.split(".")[1] || "";
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    const amr = Array.isArray(json?.amr) ? json.amr : [];
    const providers = Array.isArray(json?.app_metadata?.providers) ? json.app_metadata.providers : [];
    return amr.some((m: { method?: string }) => m?.method === "oauth") && providers.includes("google");
  } catch (_) {
    return false;
  }
}

/**
 * Valida se o solicitante possui privilégios administrativos ativos.
 * @param {string | null} authHeader - Token JWT enviado no header Authorization.
 * @returns {Promise<{ ok: true } | { ok: false; error: string }>}
 */
async function ensureAdmin(authHeader: string | null) {
  debugLog("DEBUG [ensureAdmin]: Iniciando verificação de privilégios...");

  if (!authHeader) {
    debugLog("DEBUG [ensureAdmin]: Erro -> missing_authorization");
    return { ok: false as const, error: "missing_authorization" };
  }
  
  const token = authHeader.replace(/bearer\s+/i, "").trim();
  
  const userClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  
  const { data: { user }, error: authError } = await userClient.auth.getUser(token);
  
  if (authError || !user?.email) {
    debugLog("DEBUG [ensureAdmin]: Erro Auth ->", authError);
    return { ok: false as const, error: "unauthenticated" };
  }

  if (!isGoogleSession(token)) {
    debugLog("DEBUG [ensureAdmin]: Sessão não é de login Google.");
    return { ok: false as const, error: "forbidden" };
  }

  debugLog("DEBUG [ensureAdmin]: Usuário autenticado ->", user.email);

  // Consulta restrita na tabela de confiança do Backoffice
  const { data: profile, error } = await adminClient
    .from("backoffice_users")
    .select("role")
    .eq("email", user.email.toLowerCase())
    .eq("is_active", true)
    .single();

  if (error || !profile || profile.role !== 'admin') {
    debugLog("DEBUG [ensureAdmin]: Acesso negado. Perfil não é admin ou está inativo.");
    return { ok: false as const, error: "forbidden" };
  }
  
  debugLog("DEBUG [ensureAdmin]: Administrador validado com sucesso.");
  // [AUDITORIA]: e-mail do admin vai em `updated_by` -> trigger grava backoffice_user_details.
  return { ok: true as const, email: user.email.toLowerCase() };
}

serve(withSecurity('manage-backoffice-users', async (req: Request) => {
  if (req.method !== "POST") {
      return { status: 405, data: { error: "method_not_allowed" } };
  }

  let payload: Payload;
  try { 
    payload = (await req.json()) as Payload; 
  } catch { 
    return { status: 400, data: { error: "invalid_json" } };
  }

  // Pedido de acesso: quem ainda não é usuário do backoffice
  if (REQUESTER_ACTIONS.has(payload.action)) {
    const requester = await ensureRequester(req.headers.get("Authorization"));
    if (!requester.ok) return { status: requester.status, data: { error: requester.error } };

    const catalog = await loadCatalog();
    const { data: last } = await adminClient
      .from("backoffice_access_requests")
      .select("id, status, partners, products, reason, rejected_reason, requested_at, decided_at")
      .ilike("email", likeExact(requester.email))
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (payload.action === "my_access_request") {
      return { status: 200, data: { email: requester.email, name: requester.name, request: last || null, products: catalog.products } };
    }

    // request_access
    if (last?.status === "pending") return { status: 409, data: { error: "request_pending" } };
    const p = payload as RequestAccessPayload;
    const products = pickIds(p.products, new Set(catalog.products.map((o) => o.id)));
    const reason = String(p.reason ?? "").trim();
    if (!products.length) return { status: 400, data: { error: "invalid_scope" } };
    if (reason.length < 1 || reason.length > 500) return { status: 400, data: { error: "invalid_reason" } };

    const { data: created, error } = await adminClient
      .from("backoffice_access_requests")
      .insert({ email: requester.email, name: requester.name, partners: [], products, reason })
      .select("id, status, partners, products, reason, rejected_reason, requested_at, decided_at")
      .single();
    if (error) {
      if (error.code === "23505") return { status: 409, data: { error: "request_pending" } };
      return { status: 500, data: { error: "request_failed" } };
    }

    await queueAccessEmail(adminClient, {
      kind: "pedido",
      to: await adminEmails(),
      name: requester.name,
      email: requester.email,
      partners: [],
      products: namesOf(products, catalog.products),
      reason,
    });
    return { status: 200, data: { request: created } };
  }

  // Barreira de segurança global para todas as ações administrativas
  const adminCheck = await ensureAdmin(req.headers.get("Authorization"));
  if (!adminCheck.ok) {
    const statusCode = adminCheck.error === "forbidden" ? 403 : 401;
    return { status: statusCode, data: { error: adminCheck.error } };
  }

  switch (payload.action) {
    case "list": {
      const { data, error } = await adminClient
        .from("backoffice_users")
        .select("*")
        .order("created_at", { ascending: false });
        
      if (error) return writeError(error);
      return { status: 200, data: { users: data } };
    }

    case "register": {
      const email = payload.email.trim().toLowerCase();
      if (!["admin", "manager", "viewer"].includes(payload.role)) {
          return { status: 400, data: { error: "invalid_role" } };
      }
      const sbxLogin = normalizeSbxLogin(payload.sbx_login);
      if (sbxLogin === undefined) return { status: 400, data: { error: "invalid_sbx_login" } };
      
      const { data, error } = await adminClient
        .from("backoffice_users")
        .insert({ 
          email, 
          name: payload.name, 
          sbx_login: sbxLogin,
          role: payload.role, 
          is_active: true,
          created_by: adminCheck.email,
          updated_by: adminCheck.email,
          // ATUALIZADO: Salva as permissões já na criação
          allowed_partners: payload.allowed_partners || ["*"],
          allowed_products: payload.allowed_products || ["*"]
        })
        .select().single();
        
      if (error) return writeError(error);

      // Cadastro direto de quem tinha pedido pendente: o pedido fica como liberado
      await adminClient
        .from("backoffice_access_requests")
        .update({ status: "approved", decided_at: new Date().toISOString(), decided_by: adminCheck.email })
        .ilike("email", likeExact(email))
        .eq("status", "pending");

      await alertUserChange("backoffice_user_changed", adminCheck.email, null, data as UserState);
      return { status: 200, data: { user: data } };
    }

    // Login Superbid do usuário interno (null remove). Auditoria: SBX_LOGIN_CHANGE (trigger).
    case "set_sbx_login": {
      const sbxLogin = normalizeSbxLogin(payload.sbx_login);
      if (sbxLogin === undefined) return { status: 400, data: { error: "invalid_sbx_login" } };

      const { data, error } = await adminClient
        .from("backoffice_users")
        .update({ sbx_login: sbxLogin, updated_by: adminCheck.email })
        .eq("id", payload.id)
        .select().single();

      if (error) return writeError(error);
      return { status: 200, data: { user: data } };
    }

    case "set_active": {
      const { data: userRecord, error: fetchErr } = await adminClient
        .from("backoffice_users")
        .select(USER_STATE)
        .eq("id", payload.id)
        .single();

      if (fetchErr) return writeError(fetchErr);

      const { data, error } = await adminClient
        .from("backoffice_users")
        .update({ is_active: payload.is_active, updated_by: adminCheck.email })
        .eq("id", payload.id)
        .select().single();
        
      if (error) return writeError(error);

      // [KILL SWITCH]: desativar bloqueia a conta de login (ban) -> o Supabase recusa renovar a
      // sessão e entrar de novo; reativar tira o bloqueio. Antes chamava auth.admin.signOut(id),
      // que espera o TOKEN da sessão (não o id) e falhava calado. O token já emitido vale até expirar
      // (~1 h), mas sem efeito: as funções do backoffice conferem is_active a cada chamada.
      try {
        const targetUser = await findAuthUserByEmail(userRecord.email);
        if (targetUser) {
          const { error: banError } = await adminClient.auth.admin.updateUserById(targetUser.id, {
            ban_duration: payload.is_active === false ? "876000h" : "none",
          });
          if (banError) logError("manage-backoffice-users: falha ao (des)bloquear login", banError);
        }
      } catch (e) {
        logError("manage-backoffice-users: falha ao (des)bloquear login", e);
      }

      await alertUserChange("backoffice_user_changed", adminCheck.email, userRecord as UserState, data as UserState);

      // O banco inativa os alertas da pessoa, menos o último destinatário ativo: a tela precisa avisar
      let alertKept = false;
      if (payload.is_active === false) {
        const { data: kept } = await adminClient
          .from("notification_alert_recipients").select("id").ilike("email", likeExact(userRecord.email)).eq("is_active", true).limit(1);
        alertKept = (kept || []).length > 0;
      }
      return { status: 200, data: { user: data, alert_kept: alertKept } };
    }

    case "set_role": {
      if (!["admin", "manager", "viewer"].includes(payload.role)) {
          return { status: 400, data: { error: "invalid_role" } };
      }
      
      // ATUALIZADO: Prepara o objeto de atualização com a Role
      const updateData: Record<string, unknown> = { role: payload.role, updated_by: adminCheck.email };
      
      // Se houver instruções de limpar JSONB (Admin/Manager), acopla no update
      if (payload.allowed_partners) updateData.allowed_partners = payload.allowed_partners;
      if (payload.allowed_products) updateData.allowed_products = payload.allowed_products;

      const before = await backofficeUserState(payload.id);
      const { data, error } = await adminClient
        .from("backoffice_users")
        .update(updateData)
        .eq("id", payload.id)
        .select().single();
        
      if (error) return writeError(error);
      if (before) await alertUserChange("backoffice_user_changed", adminCheck.email, before, data as UserState);
      return { status: 200, data: { user: data } };
    }

    // NOVA AÇÃO: Atualizar diretamente as permissões JSONB na tabela
    case "update_permissions": {
      const before = await backofficeUserState(payload.id);
      const { data, error } = await adminClient
        .from("backoffice_users")
        .update({ 
          allowed_partners: payload.allowed_partners,
          allowed_products: payload.allowed_products,
          updated_by: adminCheck.email,
        })
        .eq("id", payload.id)
        .select().single();
        
      if (error) return writeError(error);
      if (before) await alertUserChange("backoffice_user_changed", adminCheck.email, before, data as UserState);
      return { status: 200, data: { user: data } };
    }

    // Pedidos de acesso pendentes (mais antigos primeiro)
    case "list_requests": {
      const { data, error } = await adminClient
        .from("backoffice_access_requests")
        .select("id, email, name, partners, products, reason, requested_at")
        .eq("status", "pending")
        .order("requested_at", { ascending: true });
      if (error) return { status: 500, data: { error: "list_requests_failed" } };
      const byProduct = await partnersByProduct();
      const requests = (data || []).map((r: { products: string[] }) => {
        // Por produto pedido: parceiros com rota ativa (a tela de liberação marca juntos)
        const product_partners: Record<string, string[]> = {};
        for (const id of r.products || []) product_partners[String(id)] = [...(byProduct.get(String(id)) || [])];
        return {
          ...r,
          product_partners,
          suggested_partners: [...new Set(Object.values(product_partners).flat())],
        };
      });
      return { status: 200, data: { requests } };
    }

    // Libera: cria o usuário com o e-mail do pedido (mesma regra do register) e avisa a pessoa
    case "approve_request": {
      if (!["admin", "manager", "viewer"].includes(payload.role)) {
        return { status: 400, data: { error: "invalid_role" } };
      }
      const sbxLogin = normalizeSbxLogin(payload.sbx_login);
      if (sbxLogin === undefined) return { status: 400, data: { error: "invalid_sbx_login" } };

      const { data: request } = await adminClient
        .from("backoffice_access_requests").select("*").eq("id", payload.id).eq("status", "pending").maybeSingle();
      if (!request) return { status: 404, data: { error: "request_not_found" } };

      const fullScope = payload.role === "admin" || payload.role === "manager";
      const allowed_partners = fullScope ? ["*"] : (payload.allowed_partners || []);
      const allowed_products = fullScope ? ["*"] : (payload.allowed_products || []);

      const { data: user, error } = await adminClient
        .from("backoffice_users")
        .insert({
          email: String(request.email).toLowerCase(),
          name: String(payload.name || request.name || "").trim() || null,
          sbx_login: sbxLogin,
          role: payload.role,
          is_active: true,
          created_by: adminCheck.email,
          updated_by: adminCheck.email,
          allowed_partners,
          allowed_products,
        })
        .select().single();
      if (error) {
        return writeError(error);
      }

      await adminClient
        .from("backoffice_access_requests")
        .update({ status: "approved", decided_at: new Date().toISOString(), decided_by: adminCheck.email })
        .eq("id", request.id);

      const catalog = await loadCatalog();
      await queueAccessEmail(adminClient, {
        kind: "liberado",
        to: [request.email],
        name: user.name,
        email: request.email,
        role: payload.role,
        partners: namesOf(allowed_partners, catalog.partners),
        products: namesOf(allowed_products, catalog.products),
      });
      await alertUserChange("backoffice_user_changed", adminCheck.email, null, user as UserState);
      return { status: 200, data: { user } };
    }

    // Recusa com motivo e avisa a pessoa (ela pode pedir de novo)
    case "reject_request": {
      const reason = String(payload.reason ?? "").trim();
      if (reason.length < 1 || reason.length > 500) return { status: 400, data: { error: "invalid_reason" } };

      const { data: request, error } = await adminClient
        .from("backoffice_access_requests")
        .update({ status: "rejected", rejected_reason: reason, decided_at: new Date().toISOString(), decided_by: adminCheck.email })
        .eq("id", payload.id)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();
      if (error) return { status: 500, data: { error: "reject_failed" } };
      if (!request) return { status: 404, data: { error: "request_not_found" } };

      await queueAccessEmail(adminClient, {
        kind: "recusado",
        to: [request.email],
        name: request.name,
        email: request.email,
        partners: [],
        products: [],
        reason,
      });
      return { status: 200, data: { ok: true } };
    }

    // Usuário do Screening: grava pela RPC, com a sessão do admin, e avisa o grupo Acesso
    case "save_screening_user": {
      const input = payload.user;
      if (!input || typeof input !== "object" || Array.isArray(input)) return { status: 400, data: { ok: false, error: "invalid_payload" } };
      const callerClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      });
      /** Situação do usuário do Screening, para comparar no alerta. Lida com a sessão do admin; sem resposta, null. */
      const state = async (id: string): Promise<UserState | null> => {
        const { data } = await callerClient.rpc("get_screening_users");
        const { users } = (data ?? {}) as { users?: (UserState & { id: string })[] };
        return users?.find((user) => user.id === id) ?? null;
      };
      const isEdit = input.id !== undefined;
      const before = isEdit ? await state(String(input.id)) : null;

      const { data, error } = await callerClient.rpc("save_screening_user", { p_payload: input });
      if (error) {
        debugLog("[manage-backoffice-users] Erro na save_screening_user:", error.message);
        return { status: 500, data: { ok: false, error: "request_failed" } };
      }
      const result = data as { ok?: boolean; id?: string; error?: string } | null;
      if (result?.ok === true && result.id) {
        const after = await state(result.id);
        if (after && (before || !isEdit)) await alertUserChange("screening_user_changed", adminCheck.email, before, after);
      }
      return { status: 200, data: result };
    }

    default:
      return { status: 400, data: { error: "unknown_action" } };
  }
}));
