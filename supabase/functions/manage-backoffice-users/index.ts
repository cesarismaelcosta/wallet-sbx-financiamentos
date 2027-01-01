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
 * 2. Verificação de Privilégios: admin ativo, conferido pela RPC `is_backoffice_admin`. As RPCs de gravação conferem de novo.
 *    `backoffice_users`, `backoffice_user_details`, `backoffice_access_requests` e `allowed_email_domains` não têm acesso
 *    direto, nem pela chave secreta: aqui só por RPC. A chave secreta fica só para a conta de login (auth.admin).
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
 * 9. Quem criou e quem alterou: a RPC `save_backoffice_user` grava created_by e updated_by no cadastro e só updated_by na
 *    alteração, com o e-mail do admin. SQL da tabela backoffice_users em backoffice.users.lazy.tsx.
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
 * REVOKE ALL ON ... FROM public, anon, authenticated, service_role, db_edge_worker;   -- só por função do banco
 *
 * Na mesma migração: os admins de backoffice_users viram manager, menos cesar.costa e
 * joao.freitas (auditoria ROLE_CHANGE pela trigger); e o CHECK de context_type de
 * notification_outbox e notifications passa a aceitar 'BACKOFFICE_ACCESS'.
 * Parceiros e produtos (id e nome): `_shared/partner-product-names.ts`, pela RPC get_partner_product_names.
 *
 * Tabela `orchestrator_configs`: ninguém acessa direto, nem a chave secreta do Supabase; só por função do banco:
 *   revoke all on table public.orchestrator_configs from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [RPC] get_active_route_partners: parceiros com rota ativa em cada produto
 * -------------------------------------------------------------------------
 * create or replace function public.get_active_route_partners()
 *  returns jsonb
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select coalesce(jsonb_agg(jsonb_build_object('product_id', r.product_id, 'partner_id', r.partner_id) order by r.id), '[]'::jsonb)
 *     from (select c.id, c.partner_id,
 *                  case c.config_type when 'PRODUCT' then c.lookup_id when 'CATEGORY' then t.product_id end as product_id
 *             from public.orchestrator_configs c
 *             left join public.category_types t on c.config_type = 'CATEGORY' and t.id = c.lookup_id
 *            where c.is_active and c.partner_id is not null) r
 *    where r.product_id is not null;
 * $function$;
 * revoke execute on function public.get_active_route_partners() from public, anon, authenticated, service_role;
 * grant execute on function public.get_active_route_partners() to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] RPCs de usuários e pedidos de acesso (31/12/2026) — só db_edge_worker, chamadas só por esta Edge Function
 * -------------------------------------------------------------------------
 * create or replace function public.is_backoffice_admin(p_email text)
 *  returns boolean
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select exists (
 *     select 1 from public.backoffice_users
 *      where lower(email) = lower(btrim(coalesce(p_email, '')))
 *        and is_active = true
 *        and role = 'admin'
 *   );
 * $function$;
 * revoke execute on function public.is_backoffice_admin(p_email text) from public, anon, authenticated, service_role;
 * grant execute on function public.is_backoffice_admin(p_email text) to db_edge_worker;
 *
 * create or replace function public.get_backoffice_access_state(p_email text)
 *  returns jsonb
 *  language sql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 *   select jsonb_build_object(
 *     'domain_allowed', exists (
 *       select 1 from public.allowed_email_domains d
 *        where d.is_active and lower(btrim(d.domain)) = split_part(lower(btrim(p_email)), '@', 2)
 *     ),
 *     'registered', exists (select 1 from public.backoffice_users where lower(email) = lower(btrim(p_email))),
 *     'request', (
 *       select jsonb_build_object('id', r.id, 'status', r.status, 'partners', r.partners, 'products', r.products, 'reason', r.reason,
 *                'rejected_reason', r.rejected_reason, 'requested_at', r.requested_at, 'decided_at', r.decided_at)
 *         from public.backoffice_access_requests r
 *        where lower(r.email) = lower(btrim(p_email))
 *        order by r.requested_at desc
 *        limit 1
 *     )
 *   );
 * $function$;
 * revoke execute on function public.get_backoffice_access_state(p_email text) from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_access_state(p_email text) to db_edge_worker;
 *
 * create or replace function public.create_backoffice_access_request(p_email text, p_name text, p_products jsonb, p_reason text)
 *  returns jsonb
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_email text := lower(btrim(coalesce(p_email, '')));
 *   v_reason text := btrim(coalesce(p_reason, ''));
 *   v_state jsonb;
 * begin
 *   if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_email');
 *   end if;
 *   if p_products is null or jsonb_typeof(p_products) <> 'array' or jsonb_array_length(p_products) = 0 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_scope');
 *   end if;
 *   if length(v_reason) not between 1 and 500 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_reason');
 *   end if;
 *   v_state := public.get_backoffice_access_state(v_email);
 *   if (v_state->>'registered')::boolean then
 *     return jsonb_build_object('ok', false, 'error', 'already_registered');
 *   end if;
 *
 *   begin
 *     insert into public.backoffice_access_requests (email, name, partners, products, reason)
 *     values (v_email, nullif(left(btrim(coalesce(p_name, '')), 200), ''), '[]'::jsonb, p_products, v_reason);
 *   exception
 *     -- Um pedido pendente por e-mail (índice backoffice_access_requests_pending_key)
 *     when unique_violation then
 *       return jsonb_build_object('ok', false, 'error', 'request_pending');
 *   end;
 *
 *   return jsonb_build_object(
 *     'ok', true,
 *     'request', public.get_backoffice_access_state(v_email)->'request',
 *     'admin_emails', (select coalesce(jsonb_agg(u.email order by u.email), '[]'::jsonb)
 *                        from public.backoffice_users u where u.role = 'admin' and u.is_active)
 *   );
 * end;
 * $function$;
 * revoke execute on function public.create_backoffice_access_request(p_email text, p_name text, p_products jsonb, p_reason text) from public, anon, authenticated, service_role;
 * grant execute on function public.create_backoffice_access_request(p_email text, p_name text, p_products jsonb, p_reason text) to db_edge_worker;
 *
 * create or replace function public.get_backoffice_access_requests(p_actor text)
 *  returns jsonb
 *  language plpgsql
 *  stable security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * begin
 *   if not public.is_backoffice_admin(p_actor) then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   return jsonb_build_object('ok', true, 'requests', coalesce((
 *     select jsonb_agg(jsonb_build_object('id', r.id, 'email', r.email, 'name', r.name, 'partners', r.partners, 'products', r.products,
 *              'reason', r.reason, 'requested_at', r.requested_at) order by r.requested_at)
 *       from public.backoffice_access_requests r where r.status = 'pending'), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_backoffice_access_requests(p_actor text) from public, anon, authenticated, service_role;
 * grant execute on function public.get_backoffice_access_requests(p_actor text) to db_edge_worker;
 *
 * create or replace function public.reject_backoffice_access_request(p_actor text, p_id uuid, p_reason text)
 *  returns jsonb
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_reason text := btrim(coalesce(p_reason, ''));
 *   v_request public.backoffice_access_requests;
 * begin
 *   if not public.is_backoffice_admin(p_actor) then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   if length(v_reason) not between 1 and 500 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_reason');
 *   end if;
 *   update public.backoffice_access_requests
 *      set status = 'rejected', rejected_reason = v_reason, decided_at = now(), decided_by = lower(btrim(p_actor))
 *    where id = p_id and status = 'pending'
 *   returning * into v_request;
 *   if v_request.id is null then
 *     return jsonb_build_object('ok', false, 'error', 'request_not_found');
 *   end if;
 *   return jsonb_build_object('ok', true, 'request', jsonb_build_object('email', v_request.email, 'name', v_request.name));
 * end;
 * $function$;
 * revoke execute on function public.reject_backoffice_access_request(p_actor text, p_id uuid, p_reason text) from public, anon, authenticated, service_role;
 * grant execute on function public.reject_backoffice_access_request(p_actor text, p_id uuid, p_reason text) to db_edge_worker;
 *
 * create or replace function public.save_backoffice_user(p_actor text, p_payload jsonb)
 *  returns jsonb
 *  language plpgsql
 *  security definer
 *  set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_actor text := lower(btrim(coalesce(p_actor, '')));
 *   v_email text;
 *   v_name text;
 *   v_login text;
 *   v_before public.backoffice_users;
 *   v_user public.backoffice_users;
 *   v_request public.backoffice_access_requests;
 * begin
 *   if not public.is_backoffice_admin(v_actor) then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   -- Perfil: obrigatório no cadastro; na alteração, só quando vier
 *   if (p_payload ? 'role' or not p_payload ? 'id') and coalesce(p_payload->>'role', '') not in ('viewer', 'manager', 'admin') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_role');
 *   end if;
 *   v_login := nullif(btrim(coalesce(p_payload->>'sbx_login', '')), '');
 *   if v_login is not null and v_login !~ '^\S{2,100}$' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_sbx_login');
 *   end if;
 *   if (p_payload ? 'allowed_partners' and jsonb_typeof(p_payload->'allowed_partners') <> 'array')
 *      or (p_payload ? 'allowed_products' and jsonb_typeof(p_payload->'allowed_products') <> 'array') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *
 *   begin
 *     if p_payload ? 'id' then
 *       select * into v_before from public.backoffice_users where id = (p_payload->>'id')::uuid for update;
 *       if v_before.id is null then
 *         return jsonb_build_object('ok', false, 'error', 'user_not_found');
 *       end if;
 *       -- Só muda o que vier no payload; e-mail e nome não mudam depois do cadastro
 *       update public.backoffice_users set
 *         role = case when p_payload ? 'role' then (p_payload->>'role')::public.backofficerole else role end,
 *         is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
 *         sbx_login = case when p_payload ? 'sbx_login' then v_login else sbx_login end,
 *         allowed_partners = coalesce(p_payload->'allowed_partners', allowed_partners),
 *         allowed_products = coalesce(p_payload->'allowed_products', allowed_products),
 *         updated_by = v_actor
 *       where id = v_before.id
 *       returning * into v_user;
 *       return jsonb_build_object('ok', true, 'before', to_jsonb(v_before), 'user', to_jsonb(v_user));
 *     end if;
 *
 *     v_email := lower(btrim(coalesce(p_payload->>'email', '')));
 *     v_name := btrim(coalesce(p_payload->>'name', ''));
 *     -- Liberar um pedido: o e-mail é o do pedido, nunca o do payload
 *     if p_payload ? 'request_id' then
 *       select * into v_request from public.backoffice_access_requests
 *        where id = (p_payload->>'request_id')::uuid and status = 'pending' for update;
 *       if v_request.id is null then
 *         return jsonb_build_object('ok', false, 'error', 'request_not_found');
 *       end if;
 *       v_email := lower(v_request.email);
 *       v_name := coalesce(nullif(v_name, ''), v_request.name, '');
 *     end if;
 *     if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_email');
 *     end if;
 *
 *     insert into public.backoffice_users (name, email, sbx_login, role, is_active, allowed_partners, allowed_products, created_by, updated_by)
 *     values (nullif(left(v_name, 200), ''), v_email, v_login, (p_payload->>'role')::public.backofficerole, true,
 *             coalesce(p_payload->'allowed_partners', '["*"]'::jsonb), coalesce(p_payload->'allowed_products', '["*"]'::jsonb), v_actor, v_actor)
 *     returning * into v_user;
 *   exception
 *     when unique_violation then
 *       if sqlerrm like '%sbx_login%' then
 *         return jsonb_build_object('ok', false, 'error', 'sbx_login_in_use');
 *       end if;
 *       return jsonb_build_object('ok', false, 'error', 'email_in_use');
 *     when invalid_text_representation then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end;
 *
 *   -- Pedido pendente da mesma pessoa fica como liberado, também no cadastro direto
 *   update public.backoffice_access_requests
 *      set status = 'approved', decided_at = now(), decided_by = v_actor
 *    where lower(email) = v_email and status = 'pending';
 *   return jsonb_build_object('ok', true, 'before', null, 'user', to_jsonb(v_user));
 * end;
 * $function$;
 * revoke execute on function public.save_backoffice_user(p_actor text, p_payload jsonb) from public, anon, authenticated, service_role;
 * grant execute on function public.save_backoffice_user(p_actor text, p_payload jsonb) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_backoffice_users_data (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_backoffice_users_data()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * DECLARE
 *   v_result JSONB;
 *   v_actor RECORD;
 * BEGIN
 *   SELECT * INTO v_actor FROM public.current_backoffice_actor();
 *   IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
 *       RETURN jsonb_build_object('error', 'forbidden');
 *   END IF;
 *
 *   SELECT jsonb_build_object(
 *     'users', (
 *       SELECT COALESCE(jsonb_agg(row_to_json(bu)), '[]'::jsonb)
 *       FROM (SELECT * FROM backoffice_users ORDER BY created_at DESC) bu
 *     ),
 *     'domains', (
 *       SELECT COALESCE(jsonb_agg(d.domain), '[]'::jsonb)
 *       FROM allowed_email_domains d WHERE d.is_active = true
 *     ),
 *     'partners', (
 *       SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)), '[]'::jsonb)
 *       FROM partners p
 *     ),
 *     'products', (
 *       SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name)), '[]'::jsonb)
 *       FROM product_types pt
 *     )
 *   ) INTO v_result;
 *
 *   RETURN v_result;
 * END;
 * $function$;
 * revoke execute on function public.get_backoffice_users_data() from public, anon, service_role;
 * grant execute on function public.get_backoffice_users_data() to authenticated;
 * comment on function public.get_backoffice_users_data() is 'Backoffice: Usuários — usuários do backoffice e listas de apoio (parceiros, produtos). Só admin.';
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_users (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_users()
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * begin
 *   if not public.is_current_user_backoffice_admin() then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   return jsonb_build_object('ok', true, 'users', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *       'id', u.id, 'email', u.email, 'name', u.name, 'sbx_login', u.sbx_login, 'role', u.role,
 *       'is_active', u.is_active, 'granted_by', u.granted_by, 'granted_at', u.granted_at,
 *       'updated_at', u.updated_at, 'updated_by', u.updated_by) order by lower(u.email))
 *     from public.screening_users u), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_screening_users() from public, anon, service_role;
 * grant execute on function public.get_screening_users() to authenticated;
 * comment on function public.get_screening_users() is 'Screening: Usuários (só admin do backoffice): { ok, users[], searches[] } com os campos de envio do e-mail diário.';
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_user (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.save_screening_user(p_payload jsonb)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_admin text := lower(auth.jwt() ->> 'email');
 *   v_id uuid;
 *   v_email text;
 *   v_role text;
 *   v_login text;
 * begin
 *   if not public.is_current_user_backoffice_admin() then
 *     return jsonb_build_object('ok', false, 'error', 'forbidden');
 *   end if;
 *   if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   v_email := lower(btrim(coalesce(p_payload->>'email', '')));
 *   v_role := coalesce(nullif(p_payload->>'role', ''), 'viewer');
 *   v_login := nullif(btrim(coalesce(p_payload->>'sbx_login', '')), '');
 *   if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_email');
 *   end if;
 *   if v_role not in ('viewer', 'manager', 'admin') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_role');
 *   end if;
 *   if v_login is not null and v_login !~ '^\S{2,100}$' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_sbx_login');
 *   end if;
 *
 *   begin
 *     -- Fica ativo no Screening só quem tem cadastro ativo no backoffice (inativar continua permitido)
 *     if coalesce(
 *          (p_payload->>'is_active')::boolean,
 *          (select u.is_active from public.screening_users u where u.id = (p_payload->>'id')::uuid),
 *          true
 *        ) and not public.has_active_backoffice_user(v_email) then
 *       return jsonb_build_object('ok', false, 'error', 'backoffice_user_required');
 *     end if;
 *
 *     if p_payload ? 'id' then
 *       update public.screening_users set
 *         email = v_email,
 *         name = nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''),
 *         -- sem a chave, mantém o login da Superbid (a tela não mostra o campo)
 *         sbx_login = case when p_payload ? 'sbx_login' then v_login else sbx_login end,
 *         role = v_role,
 *         is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
 *         updated_by = v_admin
 *       where id = (p_payload->>'id')::uuid
 *       returning id into v_id;
 *       if v_id is null then
 *         return jsonb_build_object('ok', false, 'error', 'not_found');
 *       end if;
 *     else
 *       insert into public.screening_users (email, name, sbx_login, role, is_active, granted_by, created_by, updated_by)
 *       values (v_email, nullif(left(btrim(coalesce(p_payload->>'name', '')), 200), ''), v_login, v_role,
 *               coalesce((p_payload->>'is_active')::boolean, true), v_admin, v_admin, v_admin)
 *       returning id into v_id;
 *     end if;
 *   exception
 *     when unique_violation then
 *       if sqlerrm like '%sbx_login%' then
 *         return jsonb_build_object('ok', false, 'error', 'sbx_login_in_use');
 *       end if;
 *       return jsonb_build_object('ok', false, 'error', 'email_in_use');
 *     when invalid_text_representation or check_violation then
 *       return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end;
 *   return jsonb_build_object('ok', true, 'id', v_id);
 * end;
 * $function$;
 * revoke execute on function public.save_screening_user(jsonb) from public, anon, service_role;
 * grant execute on function public.save_screening_user(jsonb) to authenticated;
 * comment on function public.save_screening_user(jsonb) is 'Screening: Usuários (só admin do backoffice): cria (sem id) ou edita. Payload: { id?, email, name?, sbx_login?, role, email_enabled?, email_alerts?, search_ids?, send_days?, is_active? }; chave ausente mantém o valor (edição) ou usa o padrão (cadastro). Erros: forbidden, invalid_payload, invalid_email, invalid_role, invalid_sbx_login, invalid_alerts, invalid_days, invalid_searches, email_in_use, sbx_login_in_use, not_found, backoffice_user_required (só fica ativo quem tem cadastro ativo em backoffice_users).';
 *
 * Histórico:
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 31/12/2026: parceiros e produtos pela RPC `get_partner_product_names` (`_shared/partner-product-names.ts`), e não mais com a chave
 *   secreta (v227).
 * - 31/12/2026: parceiros de cada produto pela RPC `get_active_route_partners`, e não mais em `orchestrator_configs` e `category_types` com a
 *   chave secreta (v226).
 * - 31/12/2026: e-mails do pedido de acesso e destinatários dos alertas pela conexão direta (`_shared/notification-persist-data.ts` e
 *   `_shared/notification-hydrate-data.ts`), e não mais com a chave secreta (v224).
 * - 31/12/2026: domínio do e-mail conferido pela RPC `get_backoffice_access_state`, e não mais direto na tabela com a chave
 *   secreta. Falha do banco nessa conferência responde erro interno, e não mais "domínio não permitido" (v221).
 * - 31/12/2026: usuários e pedidos de acesso só por RPC, com o db_edge_worker; a chave secreta não toca mais nas tabelas deles. Usuário
 *   que não existe responde 404 (antes, 500) (v220).
 * - 31/12/2026: usuário do Screening lido pela RPC `get_screening_users`, e não mais direto na tabela com a chave secreta (v219).
 * - 29/12/2026: bibliotecas externas vêm de `_shared/deps/`, onde a versão é escrita uma vez só (v195).
 * - 25/12/2026: supabase-js 2.45.0 → 2.103.3, a mesma do site (alerta de segurança) (v118).
 * - 25/12/2026: created_by gravado ao cadastrar e ao liberar um pedido de acesso (v103).
 */

import { createClient } from "../_shared/deps/supabase.ts";
import { serve } from "../_shared/deps/http.ts";
import { withSecurity } from "../_shared/server.ts";
import { sql } from "../_shared/db.ts";
import { debugLog, logError } from "../_shared/logger.ts";
import { sendSystemAlert } from "../_shared/alert.ts";
import { ACCESS_GROUP_NOTICE, type AlertKey } from "../_shared/alert-catalog.ts";
import { queueAccessEmail } from "../_shared/backoffice-access-email.ts";
import { loadActiveAlertRecipients } from "../_shared/notification-hydrate-data.ts";
import { getPartnerProductNames } from "../_shared/partner-product-names.ts";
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

/** Nomes dos ids (para o e-mail); id sem nome fica como está. */
function namesOf(ids: string[], options: { id: string; name: string }[]) {
  return ids.map((id) => options.find((o) => o.id === id)?.name || id);
}

/** Produto → parceiros com rota ativa (orchestrator_configs PRODUCT, ou CATEGORY pela categoria do produto). */
async function partnersByProduct(): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  try {
    const [row] = (await sql`select public.get_active_route_partners() as result`) as unknown as { result: { product_id: number; partner_id: number }[] | null }[];
    for (const route of row?.result ?? []) {
      const product = String(route.product_id);
      if (!map.has(product)) map.set(product, new Set());
      map.get(product)!.add(String(route.partner_id));
    }
  } catch (error) {
    // Sem as rotas, a lista de pedidos abre do mesmo jeito, só sem os parceiros já marcados
    logError("manage-backoffice-users: parceiros com rota ativa", error);
  }
  return map;
}

/** Status HTTP dos erros de regra das RPCs de usuários e pedidos de acesso; os que não estão aqui são 400 (dado inválido). */
const RPC_ERROR_STATUS: Record<string, number> = {
  forbidden: 403,
  user_not_found: 404,
  request_not_found: 404,
  email_in_use: 409,
  sbx_login_in_use: 409,
  already_registered: 409,
  request_pending: 409,
  database_error: 500,
};

/** Erro de regra devolvido por uma RPC → resposta. */
const rpcError = (error: string) => ({ status: RPC_ERROR_STATUS[error] ?? 400, data: { error } });

/** Resposta `{ ok, … }` de uma RPC. Falha do banco vira `database_error` (a mensagem fica só no log, não vai ao navegador). */
async function rpcResult<T>(query: PromiseLike<readonly { result?: unknown }[]>): Promise<({ ok: true } & T) | { ok: false; error: string }> {
  try {
    const [row] = await query;
    return row.result as ({ ok: true } & T) | { ok: false; error: string };
  } catch (error) {
    debugLog("[manage-backoffice-users] Erro de banco:", (error as Error)?.message);
    return { ok: false, error: "database_error" };
  }
}

/** Cadastra ou altera um usuário pela RPC `save_backoffice_user`, que confere de novo se `actor` é admin ativo. */
const saveBackofficeUser = (actor: string, payload: Record<string, unknown>) =>
  rpcResult<{ before: UserState | null; user: UserState }>(sql`select public.save_backoffice_user(${actor}, ${payload as never}::jsonb) as result`);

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

type UserState = { email: string; name?: string | null; role: string; is_active: boolean; allowed_partners?: unknown; allowed_products?: unknown };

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

/** Último pedido de acesso da pessoa, como a tela mostra. */
type AccessRequest = { id: string; status: string; partners: string[]; products: string[]; reason: string; rejected_reason: string | null; requested_at: string; decided_at: string | null };

/**
 * Quem pede acesso: sessão válida, login pelo GOOGLE, e-mail de domínio ativo em
 * `allowed_email_domains` e ainda fora de `backoffice_users`. O domínio e o cadastro vêm da RPC `get_backoffice_access_state`.
 */
async function ensureRequester(authHeader: string | null) {
  if (!authHeader) return { ok: false as const, status: 401, error: "missing_authorization" };
  const token = authHeader.replace(/bearer\s+/i, "").trim();
  const userClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error } = await userClient.auth.getUser(token);
  if (error || !user?.email) return { ok: false as const, status: 401, error: "unauthenticated" };
  if (!isGoogleSession(token)) return { ok: false as const, status: 403, error: "google_only" };

  const email = user.email.toLowerCase();
  const [row] = await sql`select public.get_backoffice_access_state(${email}) as state`;
  const access = row.state as { domain_allowed: boolean; registered: boolean; request: AccessRequest | null };
  if (access.domain_allowed !== true) return { ok: false as const, status: 403, error: "domain_not_allowed" };
  if (access.registered) return { ok: false as const, status: 409, error: "already_registered" };

  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const name = String(meta.full_name || meta.name || "").trim().slice(0, 200) || null;
  return { ok: true as const, email, name, request: access.request };
}

/** Login Superbid normalizado: vazio = null; inválido (espaço, tamanho) = undefined. */
function normalizeSbxLogin(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  const login = String(value).trim();
  if (!login) return null;
  return /^\S{2,100}$/.test(login) ? login : undefined;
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

/** Cliente do banco com a sessão de quem chamou: a RPC confere o login e o perfil da pessoa. */
const callerClient = (req: Request) =>
  createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });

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

  // Cadastro ativo com perfil admin, conferido pelo banco. Sem resposta do banco, nega
  const isAdmin = await sql`select public.is_backoffice_admin(${user.email.toLowerCase()}) as ok`
    .then((rows: readonly { ok?: unknown }[]) => rows[0]?.ok === true)
    .catch((error: Error) => {
      debugLog("DEBUG [ensureAdmin]: Erro de banco ->", error.message);
      return false;
    });

  if (!isAdmin) {
    debugLog("DEBUG [ensureAdmin]: Acesso negado. Perfil não é admin ou está inativo.");
    return { ok: false as const, error: "forbidden" };
  }
  
  debugLog("DEBUG [ensureAdmin]: Administrador validado com sucesso.");
  // [AUDITORIA]: e-mail do admin vai para a RPC, que grava `updated_by` -> trigger grava backoffice_user_details.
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

    const catalog = await getPartnerProductNames();
    const last = requester.request;

    if (payload.action === "my_access_request") {
      return { status: 200, data: { email: requester.email, name: requester.name, request: last, products: catalog.products } };
    }

    // request_access
    if (last?.status === "pending") return { status: 409, data: { error: "request_pending" } };
    const p = payload as RequestAccessPayload;
    const products = pickIds(p.products, new Set(catalog.products.map((o) => o.id)));
    const reason = String(p.reason ?? "").trim();
    if (!products.length) return { status: 400, data: { error: "invalid_scope" } };
    if (reason.length < 1 || reason.length > 500) return { status: 400, data: { error: "invalid_reason" } };

    const created = await rpcResult<{ request: AccessRequest; admin_emails: string[] }>(
      sql`select public.create_backoffice_access_request(${requester.email}, ${requester.name}, ${products as never}::jsonb, ${reason}) as result`,
    );
    if (!created.ok) return rpcError(created.error);

    await queueAccessEmail({
      kind: "pedido",
      to: created.admin_emails,
      name: requester.name,
      email: requester.email,
      partners: [],
      products: namesOf(products, catalog.products),
      reason,
    });
    return { status: 200, data: { request: created.request } };
  }

  // Barreira de segurança global para todas as ações administrativas
  const adminCheck = await ensureAdmin(req.headers.get("Authorization"));
  if (!adminCheck.ok) {
    const statusCode = adminCheck.error === "forbidden" ? 403 : 401;
    return { status: statusCode, data: { error: adminCheck.error } };
  }

  switch (payload.action) {
    // Lista de usuários pela RPC da tela (SQL em backoffice.users.lazy.tsx), com a sessão do admin
    case "list": {
      const { data, error } = await callerClient(req).rpc("get_backoffice_users_data");
      const { users, error: denied } = (data ?? {}) as { users?: UserState[]; error?: string };
      if (error || denied) return rpcError(denied ?? "database_error");
      return { status: 200, data: { users } };
    }

    case "register": {
      if (!["admin", "manager", "viewer"].includes(payload.role)) {
          return { status: 400, data: { error: "invalid_role" } };
      }
      const sbxLogin = normalizeSbxLogin(payload.sbx_login);
      if (sbxLogin === undefined) return { status: 400, data: { error: "invalid_sbx_login" } };
      
      // Cadastro direto de quem tinha pedido pendente: a RPC deixa o pedido como liberado
      const saved = await saveBackofficeUser(adminCheck.email, {
        email: payload.email,
        name: payload.name,
        sbx_login: sbxLogin,
        role: payload.role,
        // ATUALIZADO: Salva as permissões já na criação
        allowed_partners: payload.allowed_partners || ["*"],
        allowed_products: payload.allowed_products || ["*"],
      });
      if (!saved.ok) return rpcError(saved.error);

      await alertUserChange("backoffice_user_changed", adminCheck.email, null, saved.user);
      return { status: 200, data: { user: saved.user } };
    }

    // Login Superbid do usuário interno (null remove). Auditoria: SBX_LOGIN_CHANGE (trigger).
    case "set_sbx_login": {
      const sbxLogin = normalizeSbxLogin(payload.sbx_login);
      if (sbxLogin === undefined) return { status: 400, data: { error: "invalid_sbx_login" } };

      const saved = await saveBackofficeUser(adminCheck.email, { id: payload.id, sbx_login: sbxLogin });
      if (!saved.ok) return rpcError(saved.error);
      return { status: 200, data: { user: saved.user } };
    }

    case "set_active": {
      const saved = await saveBackofficeUser(adminCheck.email, { id: payload.id, is_active: payload.is_active });
      if (!saved.ok) return rpcError(saved.error);
      const { email, is_active: isActive } = saved.user;

      // [KILL SWITCH]: desativar bloqueia a conta de login (ban) -> o Supabase recusa renovar a
      // sessão e entrar de novo; reativar tira o bloqueio. Antes chamava auth.admin.signOut(id),
      // que espera o TOKEN da sessão (não o id) e falhava calado. O token já emitido vale até expirar
      // (~1 h), mas sem efeito: as funções do backoffice conferem is_active a cada chamada.
      try {
        const targetUser = await findAuthUserByEmail(email);
        if (targetUser) {
          const { error: banError } = await adminClient.auth.admin.updateUserById(targetUser.id, {
            ban_duration: isActive === false ? "876000h" : "none",
          });
          if (banError) logError("manage-backoffice-users: falha ao (des)bloquear login", banError);
        }
      } catch (e) {
        logError("manage-backoffice-users: falha ao (des)bloquear login", e);
      }

      await alertUserChange("backoffice_user_changed", adminCheck.email, saved.before, saved.user);

      // O banco inativa os alertas da pessoa, menos o último destinatário ativo: a tela precisa avisar
      let alertKept = false;
      if (isActive === false) {
        try {
          alertKept = (await loadActiveAlertRecipients()).some((recipient) => recipient.email.toLowerCase() === email.toLowerCase());
        } catch (e) {
          // O usuário já foi desativado: a falha aqui só tira o aviso da tela
          logError("manage-backoffice-users: falha ao conferir os alertas da pessoa", e);
        }
      }
      return { status: 200, data: { user: saved.user, alert_kept: alertKept } };
    }

    case "set_role": {
      if (!["admin", "manager", "viewer"].includes(payload.role)) {
          return { status: 400, data: { error: "invalid_role" } };
      }
      
      // Admin/Manager: a tela manda também as permissões limpas; sem elas, a RPC mantém as atuais
      const saved = await saveBackofficeUser(adminCheck.email, {
        id: payload.id,
        role: payload.role,
        ...(payload.allowed_partners ? { allowed_partners: payload.allowed_partners } : {}),
        ...(payload.allowed_products ? { allowed_products: payload.allowed_products } : {}),
      });
      if (!saved.ok) return rpcError(saved.error);
      await alertUserChange("backoffice_user_changed", adminCheck.email, saved.before, saved.user);
      return { status: 200, data: { user: saved.user } };
    }

    // NOVA AÇÃO: Atualizar diretamente as permissões JSONB na tabela
    case "update_permissions": {
      const saved = await saveBackofficeUser(adminCheck.email, {
        id: payload.id,
        allowed_partners: payload.allowed_partners,
        allowed_products: payload.allowed_products,
      });
      if (!saved.ok) return rpcError(saved.error);
      await alertUserChange("backoffice_user_changed", adminCheck.email, saved.before, saved.user);
      return { status: 200, data: { user: saved.user } };
    }

    // Pedidos de acesso pendentes (mais antigos primeiro)
    case "list_requests": {
      const pending = await rpcResult<{ requests: { products: string[] }[] }>(sql`select public.get_backoffice_access_requests(${adminCheck.email}) as result`);
      if (!pending.ok) return rpcError(pending.error);
      const byProduct = await partnersByProduct();
      const requests = pending.requests.map((r) => {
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

      const fullScope = payload.role === "admin" || payload.role === "manager";
      const allowed_partners = fullScope ? ["*"] : (payload.allowed_partners || []);
      const allowed_products = fullScope ? ["*"] : (payload.allowed_products || []);

      // O e-mail é o do pedido, lido pela RPC, que também marca o pedido como liberado
      const saved = await saveBackofficeUser(adminCheck.email, {
        request_id: payload.id,
        name: payload.name,
        sbx_login: sbxLogin,
        role: payload.role,
        allowed_partners,
        allowed_products,
      });
      if (!saved.ok) return rpcError(saved.error);
      const { user } = saved;

      const catalog = await getPartnerProductNames();
      await queueAccessEmail({
        kind: "liberado",
        to: [user.email],
        name: user.name ?? null,
        email: user.email,
        role: payload.role,
        partners: namesOf(allowed_partners, catalog.partners),
        products: namesOf(allowed_products, catalog.products),
      });
      await alertUserChange("backoffice_user_changed", adminCheck.email, null, user);
      return { status: 200, data: { user } };
    }

    // Recusa com motivo e avisa a pessoa (ela pode pedir de novo)
    case "reject_request": {
      const reason = String(payload.reason ?? "").trim();
      if (reason.length < 1 || reason.length > 500) return { status: 400, data: { error: "invalid_reason" } };

      const rejected = await rpcResult<{ request: { email: string; name: string | null } }>(
        sql`select public.reject_backoffice_access_request(${adminCheck.email}, ${payload.id}::uuid, ${reason}) as result`,
      );
      if (!rejected.ok) return rpcError(rejected.error);
      const { request } = rejected;

      await queueAccessEmail({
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
      const caller = callerClient(req);
      /** Situação do usuário do Screening, para comparar no alerta. Lida com a sessão do admin; sem resposta, null. */
      const state = async (id: string): Promise<UserState | null> => {
        const { data } = await caller.rpc("get_screening_users");
        const { users } = (data ?? {}) as { users?: (UserState & { id: string })[] };
        return users?.find((user) => user.id === id) ?? null;
      };
      const isEdit = input.id !== undefined;
      const before = isEdit ? await state(String(input.id)) : null;

      const { data, error } = await caller.rpc("save_screening_user", { p_payload: input });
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
