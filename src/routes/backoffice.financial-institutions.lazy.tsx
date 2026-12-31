/**
 * ============================================================================
 * @fileoverview Bancos: cadastro, logo e de-para dos parceiros (Backoffice)
 * @path src/routes/backoffice.financial-institutions.lazy.tsx
 *
 * Só admin do backoffice (menu Configuração › Bancos). A tela grava nas duas tabelas:
 * - financial_institutions: o NOSSO banco. `id` = código COMPE (Banco Central) ou número interno a partir de
 *   9001, quando o banco não tem COMPE. É o que fica em simulations e simulation_consults.
 * - financial_institution_partners: o de-para. Como cada parceiro chama o banco (`description`) e a qual banco
 *   nosso ele corresponde (`financial_institution_id`; vazio = "a associar").
 *
 * [POR QUE EXISTE O DE-PARA]
 * O código do parceiro não é COMPE: na Fandi, 326 é o BV (COMPE 413). A FlowCredi manda só o nome na simulação
 * ("Itaú") e um código em texto no retorno ("SANTANDER"). O código da Fandi ia direto para
 * simulations.financial_institution_id: caía no banco errado ou, fora da tabela, a chave estrangeira recusava a
 * gravação da simulação inteira.
 *
 * [QUANDO A SIMULAÇÃO CHEGA] supabase/functions/_shared/financial-institutions.ts
 * 1. Texto já associado → grava o nosso banco.
 * 2. Texto desconhecido → cria a linha "a associar", manda um alerta (financial_institution_unmapped, uma vez por
 *    banco) e grava a simulação com o banco vazio. Nunca bloqueia a simulação.
 * 3. O texto do parceiro fica em simulation_details.financial_institution_partner_code.
 * O nome da própria FlowCredi (Home e Car Equity) não é banco e não entra no de-para.
 *
 * [ABAS] Cadastrados (todos) · Pendentes (códigos sem banco, com a data em que chegaram e quantas simulações estão
 * sem banco por causa deles; ignorados no fim, fora da contagem) · Sem logo (recorte de Cadastrados). O botão de
 * instruções muda com a aba: Como cadastrar, Como associar, Como atualizar. "Novo banco" só em Cadastrados. O contador fica azul só
 * quando há código pendente. "Associar" abre o painel: escolher um banco já cadastrado ou cadastrar um novo com o
 * código preenchido.
 *
 * [QUANDO O ADMIN ASSOCIA] a RPC atualiza as simulações e consultas que chegaram com aquele texto; a tela mostra
 * quantas. Trocar a associação leva as simulações junto; desassociar deixa o banco delas vazio. "Ignorar" tira da
 * contagem de "Pendentes" o que não é banco.
 *
 * [QUEM CRIOU E ALTEROU] created_by guarda o e-mail de quem cadastrou pela tela e updated_by o de quem salvou por
 * último (aparece na edição do banco). Vazio = dado inicial ou linha criada sozinha.
 *
 * [WEBHOOKS] supabase/functions/financial-gateway-webhook
 * - FlowCredi: grava em simulations o banco de status mais avançado (o mesmo que define o status). Só recusas →
 *   o banco não muda. Banco sem associação → vazio, com o texto guardado.
 * - Fandi: CodigoBacen só é gravado se existir em financial_institutions; senão, vazio e alerta. Não entra no
 *   de-para, que é dos códigos internos da Fandi.
 *
 * [LOGO] src/lib/bank-logo.ts e src/components/backoffice/BankLogoEditor.tsx
 * Uma imagem gera duas versões no bucket logos: <banco>_400_400.png (telas; é o logo_url) e
 * <banco>_email_96.png (e-mails, que acham o arquivo trocando o final do nome). A da tela é quadrada (o CSS arredonda);
 * a de e-mail já vai com o canto arredondado e transparente. Primeiro sobem as duas imagens,
 * depois o cadastro é salvo. O nome do arquivo não muda quando o banco é renomeado; logo trocada pode levar até
 * 1 hora para aparecer (cache). Dois bancos podem usar o mesmo logo (ex.: BV
 * 413 e 655); ao trocar a imagem de um, ele ganha um arquivo só dele e o outro não muda.
 * O endereço gravado é o da API do ambiente (VITE_SUPABASE_URL): supabase.co ou o domínio próprio, em sbxos.com ou
 * superbid.net. Outro endereço é recusado (invalid_logo).
 *
 * [REGRAS] Banco não é apagado, só inativado (há simulações ligadas a ele); o código não muda depois de
 * cadastrado. O salvar grava primeiro o banco e depois os códigos; se um código falhar, o painel fica aberto.
 *
 * [HISTÓRICO]
 * - 2026-12-30: o logo aceita também o domínio próprio da API (sbxos.com ou superbid.net), além de supabase.co (v214).
 * - 2026-12-25: comentários nas funções que não tinham (v107). Nada muda na tela.
 * - 2026-12-24: criada; abas com contador, painel "Associar", created_by e updated_by.
 * - 2026-12-25: comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no lugar das migrations apagadas (v95).
 * - 2026-12-31: comentário das permissões: o funcionário logado não lê mais as tabelas de bancos direto (v225). A tela não muda.
 *
 * =========================================================================
 * [BANCO] nenhuma tabela é lida direto pela tela; só as RPCs abaixo
 * Estrutura em supabase/migrations/20261217210000_baseline.sql. Abaixo, o resultado final.
 * =========================================================================
 * create table public.financial_institutions (  -- já existia; created_by e updated_by são novas
 *   id integer not null primary key,
 *   name text not null,
 *   logo_url text,
 *   is_active boolean default true,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,  -- e-mail de quem cadastrou no backoffice
 *   updated_by text  -- e-mail de quem alterou por último no backoffice
 * );
 *
 * -- 1. Texto do parceiro sem acento, sem maiúscula e sem espaço nas pontas ("Itaú" = "ITAU")
 * create or replace function public.normalize_partner_description(p_text text)
 * returns text
 * language sql immutable strict parallel safe
 * set search_path to 'public', 'pg_temp'
 * as $$
 *   select lower(translate(btrim(p_text),
 *     'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
 *     'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'));
 * $$;
 * revoke all on function public.normalize_partner_description(text) from public, anon, authenticated;
 * grant execute on function public.normalize_partner_description(text) to db_edge_worker, service_role;
 *
 * -- 2. Tabela
 * create table public.financial_institution_partners (
 *   id uuid not null default gen_random_uuid(),
 *   partner_id bigint not null,
 *   financial_institution_id integer,
 *   description text not null,
 *   partner_name text,
 *   is_active boolean not null default true,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,  -- e-mail de quem cadastrou no backoffice
 *   updated_by text,  -- e-mail de quem alterou por último no backoffice
 *   constraint financial_institution_partners_pkey primary key (id),
 *   constraint financial_institution_partners_partner_id_fkey
 *     foreign key (partner_id) references public.partners (id),
 *   constraint financial_institution_partners_financial_institution_id_fkey
 *     foreign key (financial_institution_id) references public.financial_institutions (id),
 *   constraint financial_institution_partners_description_check
 *     check (length(btrim(description)) between 1 and 200)
 * );
 * create unique index financial_institution_partners_partner_description_key
 *   on public.financial_institution_partners (partner_id, public.normalize_partner_description(description));
 * create index idx_financial_institution_partners_financial_institution_id
 *   on public.financial_institution_partners (financial_institution_id);
 *
 * create trigger trg_updated_at_financial_institution_partners
 *   before update on public.financial_institution_partners
 *   for each row execute function public.handle_updated_at();
 *
 * comment on table public.financial_institution_partners is
 *   'De-para dos bancos: como cada parceiro chama o banco e a qual financial_institutions ele corresponde.';
 * comment on column public.financial_institution_partners.financial_institution_id is
 *   'Banco nosso. Vazio = a associar (linha criada sozinha quando chega um banco novo).';
 * comment on column public.financial_institution_partners.description is
 *   'O que o parceiro mandou: o código, ou o nome quando só vem o nome.';
 * comment on column public.financial_institution_partners.partner_name is
 *   'Nome do banco no parceiro, quando vem junto com o código.';
 *
 * alter table public.financial_institution_partners enable row level security;
 * create policy "Leitura_Staff" on public.financial_institution_partners
 *   for select to authenticated
 *   using (public.check_user_role(array['admin', 'manager', 'viewer']));
 *
 * revoke all on table public.financial_institution_partners from public, anon, authenticated, service_role;
 * grant select, insert on table public.financial_institution_partners to db_edge_worker;
 * -- [31/12/2026, v225]: o funcionário logado não lê mais a tabela direto (nem financial_institutions): esta tela usa só função do banco
 *
 * -- 3. RPCs da tela (só admin)
 * create or replace function public.get_backoffice_financial_institutions()
 * returns jsonb
 * language plpgsql stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_waiting jsonb;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     return jsonb_build_object('institutions', '[]'::jsonb, 'mappings', '[]'::jsonb, 'partners', '[]'::jsonb);
 *   end if;
 *
 *   -- Simulações sem banco por causa de cada código a associar (na simulação ou em alguma consulta dela)
 *   with pending as (
 *     select m.id, m.partner_id, public.normalize_partner_description(m.description) as code
 *       from public.financial_institution_partners m
 *      where m.financial_institution_id is null
 *   ), waiting as (
 *     select p.id, s.id as simulation_id
 *       from pending p
 *       join public.simulations s on s.partner_id = p.partner_id
 *      where s.financial_institution_id is null
 *        and public.normalize_partner_description(s.simulation_details ->> 'financial_institution_partner_code') = p.code
 *     union
 *     select p.id, s.id
 *       from pending p
 *       join public.simulations s on s.partner_id = p.partner_id
 *       join public.simulation_consults c on c.simulation_id = s.id
 *      where c.financial_institution_id is null
 *        and public.normalize_partner_description(c.simulation_details ->> 'financial_institution_partner_code') = p.code
 *   )
 *   select coalesce(jsonb_object_agg(t.id, t.total), '{}'::jsonb) into v_waiting
 *     from (select id, count(*) as total from waiting group by id) t;
 *
 *   return jsonb_build_object(
 *     'institutions', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', fi.id, 'name', fi.name, 'logo_url', fi.logo_url, 'is_active', coalesce(fi.is_active, false),
 *         'updated_at', fi.updated_at, 'updated_by', fi.updated_by
 *       ) order by fi.name, fi.id) from public.financial_institutions fi), '[]'::jsonb),
 *     'mappings', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', m.id, 'partner_id', m.partner_id, 'financial_institution_id', m.financial_institution_id,
 *         'description', m.description, 'partner_name', m.partner_name, 'is_active', m.is_active,
 *         'created_at', m.created_at,
 *         'simulations_count', coalesce((v_waiting ->> m.id::text)::integer, 0)
 *       ) order by m.partner_id, m.description) from public.financial_institution_partners m), '[]'::jsonb),
 *     'partners', coalesce((
 *       select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
 *         from public.partners p), '[]'::jsonb)
 *   );
 * end;
 * $$;
 *
 * create or replace function public.create_backoffice_financial_institution(p_id integer, p_name text, p_logo_url text)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_id integer := p_id;
 *   v_name text := btrim(coalesce(p_name, ''));
 *   v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 1 and 120 then
 *     raise exception 'invalid_name';
 *   end if;
 *   if v_id is not null and v_id not between 1 and 999 then
 *     raise exception 'invalid_code';
 *   end if;
 *   -- Logo só do nosso bucket: endereço do projeto no Supabase ou domínio próprio da API
 *   if v_logo is not null and v_logo !~ '^https://([a-z0-9-]+\.supabase\.co|[a-z0-9.-]+\.(sbxos\.com|superbid\.net))/storage/v1/object/public/logos/[a-z0-9_]+_400_400\.png$' then
 *     raise exception 'invalid_logo';
 *   end if;
 *
 *   -- Sem COMPE: próximo número interno, a partir de 9001 (um cadastro por vez)
 *   if v_id is null then
 *     lock table public.financial_institutions in share row exclusive mode;
 *     select greatest(coalesce(max(id), 0), 9000) + 1 into v_id from public.financial_institutions;
 *   end if;
 *
 *   begin
 *     insert into public.financial_institutions (id, name, logo_url, is_active, created_by, updated_by)
 *     values (v_id, v_name, v_logo, true, lower(auth.email()), lower(auth.email()));
 *   exception
 *     when unique_violation then raise exception 'code_in_use';
 *   end;
 *   return v_id;
 * end;
 * $$;
 *
 * create or replace function public.update_backoffice_financial_institution(p_id integer, p_name text, p_logo_url text)
 * returns void
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_name text := btrim(coalesce(p_name, ''));
 *   v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_name) not between 1 and 120 then
 *     raise exception 'invalid_name';
 *   end if;
 *   -- Logo só do nosso bucket: endereço do projeto no Supabase ou domínio próprio da API
 *   if v_logo is not null and v_logo !~ '^https://([a-z0-9-]+\.supabase\.co|[a-z0-9.-]+\.(sbxos\.com|superbid\.net))/storage/v1/object/public/logos/[a-z0-9_]+_400_400\.png$' then
 *     raise exception 'invalid_logo';
 *   end if;
 *
 *   update public.financial_institutions set name = v_name, logo_url = v_logo, updated_by = lower(auth.email()) where id = p_id;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 * end;
 * $$;
 *
 * create or replace function public.toggle_backoffice_financial_institution(p_id integer, p_active boolean)
 * returns void
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   update public.financial_institutions set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 * end;
 * $$;
 *
 * -- Uso interno das duas RPCs abaixo: corrige o banco das simulações que já chegaram com esse texto.
 * -- O texto do parceiro fica em simulation_details.financial_institution_partner_code: em cada consulta
 * -- (simulation_consults) e na simulação (o banco principal, também quando vem do webhook).
 * -- Só mexe em quem ainda está com a ligação anterior (p_old_id; vazio = a associar).
 * create or replace function public.apply_financial_institution_partner(p_id uuid, p_old_id integer)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_map record;
 *   v_key text;
 *   v_count integer;
 * begin
 *   select * into v_map from public.financial_institution_partners where id = p_id;
 *   if v_map.financial_institution_id is not distinct from p_old_id then
 *     return 0;
 *   end if;
 *   v_key := public.normalize_partner_description(v_map.description);
 *
 *   with changed_consults as (
 *     update public.simulation_consults c
 *        set financial_institution_id = v_map.financial_institution_id
 *       from public.simulations s
 *      where s.id = c.simulation_id
 *        and s.partner_id = v_map.partner_id
 *        and c.financial_institution_id is not distinct from p_old_id
 *        and public.normalize_partner_description(c.simulation_details ->> 'financial_institution_partner_code') = v_key
 *     returning c.simulation_id
 *   ), changed_simulations as (
 *     update public.simulations s
 *        set financial_institution_id = v_map.financial_institution_id
 *      where s.partner_id = v_map.partner_id
 *        and s.financial_institution_id is not distinct from p_old_id
 *        and public.normalize_partner_description(s.simulation_details ->> 'financial_institution_partner_code') = v_key
 *     returning s.id
 *   )
 *   select count(*) into v_count
 *     from (select simulation_id from changed_consults union select id from changed_simulations) t;
 *   return v_count;
 * end;
 * $$;
 *
 * create or replace function public.create_backoffice_financial_institution_partner(
 *   p_partner_id bigint, p_description text, p_partner_name text, p_financial_institution_id integer)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_id uuid;
 *   v_description text := btrim(coalesce(p_description, ''));
 *   v_partner_name text := nullif(btrim(coalesce(p_partner_name, '')), '');
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_description) not between 1 and 200 then
 *     raise exception 'invalid_description';
 *   end if;
 *   if length(v_partner_name) > 200 then
 *     raise exception 'invalid_partner_name';
 *   end if;
 *   if p_financial_institution_id is null then
 *     raise exception 'invalid_institution';
 *   end if;
 *
 *   begin
 *     insert into public.financial_institution_partners
 *       (partner_id, financial_institution_id, description, partner_name, created_by, updated_by)
 *     values (p_partner_id, p_financial_institution_id, v_description, v_partner_name, lower(auth.email()), lower(auth.email()))
 *     returning id into v_id;
 *   exception
 *     when unique_violation then raise exception 'description_in_use';
 *     when foreign_key_violation or not_null_violation then raise exception 'not_found';
 *   end;
 *   return public.apply_financial_institution_partner(v_id, null);
 * end;
 * $$;
 *
 * create or replace function public.update_backoffice_financial_institution_partner(
 *   p_id uuid, p_partner_name text, p_financial_institution_id integer)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_old integer;
 *   v_partner_name text := nullif(btrim(coalesce(p_partner_name, '')), '');
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_partner_name) > 200 then
 *     raise exception 'invalid_partner_name';
 *   end if;
 *
 *   select financial_institution_id into v_old
 *     from public.financial_institution_partners where id = p_id for update;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 *
 *   begin
 *     update public.financial_institution_partners
 *        set partner_name = v_partner_name, financial_institution_id = p_financial_institution_id,
 *            updated_by = lower(auth.email())
 *      where id = p_id;
 *   exception
 *     when foreign_key_violation then raise exception 'not_found';
 *   end;
 *   return public.apply_financial_institution_partner(p_id, v_old);
 * end;
 * $$;
 *
 * create or replace function public.toggle_backoffice_financial_institution_partner(p_id uuid, p_active boolean)
 * returns void
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   update public.financial_institution_partners set is_active = coalesce(p_active, false), updated_by = lower(auth.email()) where id = p_id;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 * end;
 * $$;
 *
 * -- 4. Logos: quem pode gravar e em qual arquivo. Só admin; só <banco>_400_400.png e
 * -- <banco>_email_96.png; nunca por cima da logo de um parceiro (partners.logo_url).
 * create or replace function public.can_write_bank_logo(p_name text)
 * returns boolean
 * language sql stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 *   select public.is_current_user_backoffice_admin()
 *      and coalesce(p_name, '') ~ '^[a-z0-9_]{1,80}_(400_400|email_96)\.png$'
 *      and not exists (
 *        select 1 from public.partners p
 *         where p.logo_url like '%/logos/' || replace(regexp_replace(p_name, '_(400_400|email_96)\.png$', ''), '_', '\_') || '\_400\_400.png'
 *      );
 * $$;
 *
 * revoke all on function public.get_backoffice_financial_institutions() from public, anon;
 * revoke all on function public.create_backoffice_financial_institution(integer, text, text) from public, anon;
 * revoke all on function public.update_backoffice_financial_institution(integer, text, text) from public, anon;
 * revoke all on function public.toggle_backoffice_financial_institution(integer, boolean) from public, anon;
 * revoke all on function public.apply_financial_institution_partner(uuid, integer) from public, anon, authenticated, service_role;
 * revoke all on function public.create_backoffice_financial_institution_partner(bigint, text, text, integer) from public, anon;
 * revoke all on function public.update_backoffice_financial_institution_partner(uuid, text, integer) from public, anon;
 * revoke all on function public.toggle_backoffice_financial_institution_partner(uuid, boolean) from public, anon;
 * revoke all on function public.can_write_bank_logo(text) from public, anon;
 * grant execute on function public.get_backoffice_financial_institutions() to authenticated;
 * grant execute on function public.create_backoffice_financial_institution(integer, text, text) to authenticated;
 * grant execute on function public.update_backoffice_financial_institution(integer, text, text) to authenticated;
 * grant execute on function public.toggle_backoffice_financial_institution(integer, boolean) to authenticated;
 * grant execute on function public.create_backoffice_financial_institution_partner(bigint, text, text, integer) to authenticated;
 * grant execute on function public.update_backoffice_financial_institution_partner(uuid, text, integer) to authenticated;
 * grant execute on function public.toggle_backoffice_financial_institution_partner(uuid, boolean) to authenticated;
 * grant execute on function public.can_write_bank_logo(text) to authenticated;
 *
 * -- Bucket logos: só PNG de até 1 MB (vale para arquivo novo; os que já existem ficam como estão)
 * update storage.buckets set file_size_limit = 1048576, allowed_mime_types = array['image/png'] where id = 'logos';
 *
 * drop policy if exists "Logos_Banco_Leitura_Admin" on storage.objects;
 * drop policy if exists "Logos_Banco_Inserir_Admin" on storage.objects;
 * drop policy if exists "Logos_Banco_Alterar_Admin" on storage.objects;
 * create policy "Logos_Banco_Leitura_Admin" on storage.objects for select to authenticated
 *   using (bucket_id = 'logos' and public.can_write_bank_logo(name));
 * create policy "Logos_Banco_Inserir_Admin" on storage.objects for insert to authenticated
 *   with check (bucket_id = 'logos' and public.can_write_bank_logo(name));
 * create policy "Logos_Banco_Alterar_Admin" on storage.objects for update to authenticated
 *   using (bucket_id = 'logos' and public.can_write_bank_logo(name))
 *   with check (bucket_id = 'logos' and public.can_write_bank_logo(name));
 * ============================================================================
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { CircleCheck, CircleX, ImageUp, Landmark, Link2, ListChecks, Pencil, Plus, RefreshCw, ToggleLeft, ToggleRight } from "lucide-react";
import { toast } from "sonner";

import { BankLogoEditor } from "@/components/backoffice/BankLogoEditor";
import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/design-system/sbx-design-system-9f1c03/components/ui/badge";
import { useAuth } from "@/integrations/auth/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  draftFromFile, draftFromUrl, emailLogoUrl, LOGO_ACCEPT, LOGO_BUCKET, LOGO_VARIANT_KEYS, LOGO_VARIANTS, logoSlug, renderLogo, slugOfUrl,
  type LogoDraft, type LogoVariant,
} from "@/lib/bank-logo";

export const Route = createLazyFileRoute("/backoffice/financial-institutions")({
  component: FinancialInstitutionsPage,
});

type Institution = { id: number; name: string; logo_url: string | null; is_active: boolean; updated_at: string; updated_by: string | null };
type Mapping = {
  id: string;
  partner_id: number;
  financial_institution_id: number | null;
  description: string;
  partner_name: string | null;
  is_active: boolean;
  created_at: string;
  /** Simulações sem banco por causa deste código (só enquanto está pendente). */
  simulations_count: number;
};
type Partner = { id: number; name: string };
type PageData = { institutions: Institution[]; mappings: Mapping[]; partners: Partner[] };

/** Linha do de-para no painel. `id` = já existe; `linked` = associada a este banco ao salvar. */
type MappingDraft = { key: string; id?: string; partnerId: string; description: string; partnerName: string; linked: boolean };
/** Painel do banco. `id` = edição. */
type Draft = { id?: number; code: string; noCode: boolean; name: string; logoUrl: string | null; mappings: MappingDraft[] };

/** Primeiro número interno: banco sem COMPE (o mesmo da RPC de cadastro). */
const FIRST_INTERNAL_ID = 9001;
/** Abas e o botão de instruções de cada uma. "Sem logo" é um recorte de "Cadastrados": o mesmo banco aparece nas duas. */
const TABS = [
  { key: "banks", label: "Cadastrados", guide: "Como cadastrar" },
  { key: "pending", label: "Pendentes", guide: "Como associar" },
  { key: "no_logo", label: "Sem logo", guide: "Como atualizar" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const EMPTY: PageData = { institutions: [], mappings: [], partners: [] };
const NONE = "none";
const FIELD = "rounded-none border-border text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-1 focus-visible:ring-foreground";
const TRIGGER = "rounded-none border-border text-xs focus:ring-1 focus:ring-foreground";
const OUTLINE = "rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary";
const ROW_BUTTON = "h-8 px-2 text-xs rounded-none hover:bg-accent text-foreground font-medium";

/** Códigos de erro das RPCs → texto. */
const RPC_ERRORS: Record<string, string> = {
  forbidden: "Só administradores podem alterar os bancos.",
  invalid_name: "Preencha o nome do banco.",
  invalid_code: "O código COMPE vai de 1 a 999.",
  invalid_logo: "O endereço do logo não é do nosso bucket.",
  code_in_use: "Já existe um banco com este código COMPE. Edite o que está na lista.",
  invalid_description: "Preencha o código ou o nome que o parceiro manda.",
  invalid_partner_name: "O nome no parceiro passa de 200 letras.",
  invalid_institution: "Escolha o banco.",
  description_in_use: "Este parceiro já tem este código cadastrado. Procure em \"Cadastrados\" ou em \"Pendentes\".",
  not_found: "O registro não existe mais. Atualize a lista.",
};

/** RPC da tela; lança com o texto do erro (a mensagem do banco não aparece). */
async function callRpc<T = void>(name: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc(name, args);
  if (error) throw new Error(RPC_ERRORS[error.message] || fallback);
  return data as T;
}
/**
 * Busca tudo o que a tela mostra, em uma chamada só (RPC get_backoffice_financial_institutions): os bancos, os códigos
 * dos parceiros e a lista de parceiros. Se o banco de dados não devolver nada, a tela abre com as listas vazias.
 */
const fetchPage = async () =>
  (await callRpc<PageData | null>("get_backoffice_financial_institutions", {}, "Não foi possível carregar os bancos.")) ?? EMPTY;

/** Final do aviso de sucesso, com quantas simulações foram corrigidas. Vazio quando nenhuma foi. */
const fixedText = (count: number) => (count > 0 ? ` ${count === 1 ? "1 simulação corrigida" : `${count} simulações corrigidas`}.` : "");
/** Data e hora no padrão do Brasil (dd/mm/aaaa hh:mm), usada em "Chegou em" e em "Alterado em". */
const formatDateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
/**
 * Código do banco como aparece na tela: COMPE com 3 dígitos (ex.: "001"). De 9001 em diante o número é interno nosso,
 * de banco que não tem COMPE, e por isso aparece "Sem COMPE" no lugar dele.
 */
const codeLabel = (id: number) => (id >= FIRST_INTERNAL_ID ? "Sem COMPE" : String(id).padStart(3, "0"));
/**
 * Código de parceiro já salvo → linha editável do painel. O `id` diz a saveMappings que é para atualizar, e não criar.
 * `linked` começa ligado; desligado, o código é separado do banco ao salvar.
 */
const toMappingDraft = (m: Mapping): MappingDraft => ({
  key: m.id, id: m.id, partnerId: String(m.partner_id), description: m.description, partnerName: m.partner_name ?? "", linked: true,
});

/**
 * Logo do banco na lista. Sem logo, mostra as 3 primeiras letras do nome.
 * `version` vai no fim do endereço porque o arquivo novo pode ter o mesmo nome do antigo: sem isso, o navegador
 * continuaria mostrando a imagem guardada no cache.
 */
function BankLogo({ url, name, version }: { url: string | null; name: string; version: number }) {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[6px]">
      {url ? (
        <img src={version ? `${url}?v=${version}` : url} alt={name} className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center bg-accent text-[10px] font-bold uppercase text-foreground">{name.slice(0, 3)}</span>
      )}
    </div>
  );
}

/** Versão que já está no bucket; avisa quando o arquivo não existe. */
function SavedLogo({ url, variant, version }: { url: string; variant: LogoVariant; version: number }) {
  const [missing, setMissing] = useState(false);
  const { label, dimensions } = LOGO_VARIANTS[variant];
  return (
    <div className="space-y-1 text-center">
      {missing ? (
        <div className="flex h-24 w-24 items-center justify-center border border-dashed border-border p-2 text-[10px] text-muted-foreground">Falta esta versão</div>
      ) : (
        <img src={`${url}?v=${version}`} alt={`Logo atual: ${label}`} onError={() => setMissing(true)} className="h-24 w-24 object-cover" />
      )}
      <p className="text-[10px] text-muted-foreground">{label} ({dimensions})</p>
    </div>
  );
}

/**
 * Tela Bancos, com três abas: cadastrados, pendentes (códigos de parceiro sem banco) e bancos sem logo.
 * Em pendentes, os ignorados ficam no fim da lista e não entram no contador da aba.
 * Ao salvar, a ordem é: logo, banco e, por último, os códigos dos parceiros. Se o logo falhar, o cadastro não muda. Se um
 * código falhar, o banco já está salvo: o painel continua aberto, em edição, só com o que faltou.
 */
function FinancialInstitutionsPage() {
  const { backofficeUser } = useAuth();
  const isAdmin = backofficeUser?.role?.toLowerCase() === "admin";

  const [data, setData] = useState<PageData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("banks");
  const [saving, setSaving] = useState(false);
  /** Muda a cada logo salva, para o navegador não mostrar a imagem antiga do cache. */
  const [version, setVersion] = useState(0);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [logo, setLogo] = useState<LogoDraft | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);
  const [linking, setLinking] = useState<Mapping | null>(null);
  const [linkTo, setLinkTo] = useState(NONE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchPage());
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const partnerName = (id: number) => data.partners.find((p) => p.id === id)?.name ?? `Parceiro ${id}`;
  // Sem banco: primeiro os pendentes, depois os ignorados (que não entram na contagem da aba)
  const unlinked = data.mappings.filter((m) => m.financial_institution_id === null).sort((a, b) => Number(b.is_active) - Number(a.is_active));

  const guideTitle = TABS.find((t) => t.key === tab)?.guide ?? "";
  const banks = tab === "no_logo" ? data.institutions.filter((i) => !i.logo_url) : data.institutions;
  const counts: Record<TabKey, number> = {
    banks: data.institutions.length,
    pending: unlinked.filter((m) => m.is_active).length,
    no_logo: data.institutions.filter((i) => !i.logo_url).length,
  };
  const editing = data.institutions.find((i) => i.id === draft?.id);

  function openDraft(next: Draft) {
    setLogo(null);
    setLinking(null);
    setDraft(next);
  }

  const newDraft = (from?: Mapping): Draft => ({
    code: "", noCode: false,
    name: from?.partner_name ?? (from && !/^\d+$/.test(from.description) ? from.description : ""),
    logoUrl: null, mappings: from ? [toMappingDraft(from)] : [],
  });

  const editDraft = (i: Institution): Draft => ({
    id: i.id, code: i.id >= FIRST_INTERNAL_ID ? "" : String(i.id), noCode: i.id >= FIRST_INTERNAL_ID, name: i.name, logoUrl: i.logo_url,
    mappings: data.mappings.filter((m) => m.financial_institution_id === i.id).map(toMappingDraft),
  });

  const patchMapping = (key: string, patch: Partial<MappingDraft>) =>
    setDraft((d) => d && { ...d, mappings: d.mappings.map((m) => (m.key === key ? { ...m, ...patch } : m)) });

  async function pickLogo(source: File | string) {
    try {
      setLogo(typeof source === "string" ? await draftFromUrl(source) : await draftFromFile(source));
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    }
  }

  /** Nome do arquivo: o que só este banco usa; senão, um novo com o nome dele. Nunca o de outro banco. */
  function fileSlug(d: Draft): string {
    const used = new Set(data.institutions.filter((i) => i.id !== d.id).map((i) => slugOfUrl(i.logo_url)));
    const current = slugOfUrl(d.logoUrl);
    if (current && !used.has(current)) return current;
    const base = logoSlug(d.name) || "banco";
    let slug = base;
    for (let n = 2; used.has(slug); n += 1) slug = `${base}_${n}`;
    return slug;
  }

  /** Gera e envia as duas versões. Só devolve o endereço quando as duas subiram. */
  async function uploadLogo(d: Draft, image: LogoDraft): Promise<string> {
    const slug = fileSlug(d);
    const files = await Promise.all(LOGO_VARIANT_KEYS.map(async (variant) => ({
      path: slug + LOGO_VARIANTS[variant].suffix, blob: await renderLogo(image, variant),
    })));
    for (const file of files) {
      const { error } = await supabase.storage.from(LOGO_BUCKET)
        .upload(file.path, file.blob, { contentType: "image/png", upsert: true, cacheControl: "3600" });
      if (error) throw new Error("Não foi possível enviar o logo. O cadastro não foi alterado; tente de novo.");
    }
    return supabase.storage.from(LOGO_BUCKET).getPublicUrl(slug + LOGO_VARIANTS.screen.suffix).data.publicUrl;
  }

  /** Salva as associações do banco. Devolve quantas simulações foram corrigidas. */
  async function saveMappings(mappings: MappingDraft[], institutionId: number): Promise<number> {
    let fixed = 0;
    for (const m of mappings) {
      const name = m.partnerName.trim() || null;
      if (!m.id) {
        fixed += await callRpc<number>("create_backoffice_financial_institution_partner", {
          p_partner_id: Number(m.partnerId), p_description: m.description.trim(), p_partner_name: name, p_financial_institution_id: institutionId,
        }, "Erro ao salvar o código do parceiro.");
        continue;
      }
      const target = m.linked ? institutionId : null;
      const before = data.mappings.find((x) => x.id === m.id);
      if (before && before.financial_institution_id === target && before.partner_name === name) continue;
      fixed += await callRpc<number>("update_backoffice_financial_institution_partner", {
        p_id: m.id, p_partner_name: name, p_financial_institution_id: target,
      }, "Erro ao salvar o código do parceiro.");
    }
    return fixed;
  }

  /** O banco foi salvo e um código não: mantém o painel aberto, já em edição, com o que faltou. */
  async function reopenAfterPartialSave(saved: Draft, message: string) {
    const fresh = await fetchPage().catch(() => data);
    const done = fresh.mappings.filter((m) => m.financial_institution_id === saved.id);
    const isDone = (m: MappingDraft) =>
      done.some((x) => x.id === m.id || (String(x.partner_id) === m.partnerId && x.description === m.description.trim()));
    setData(fresh);
    setDraft({ ...saved, mappings: [...done.map(toMappingDraft), ...saved.mappings.filter((m) => m.linked && !isDone(m))] });
    toast.error(`O banco foi salvo, mas um código de parceiro não: ${message}`);
  }

  /** Salva o banco (financial_institutions) e as associações (financial_institution_partners). */
  async function handleSave(d: Draft) {
    const code = Number(d.code);
    const name = d.name.trim();
    if (!d.id && !d.noCode && !(code >= 1 && code <= 999)) return void toast.error("Informe o código COMPE (1 a 999) ou marque \"Este banco não tem COMPE\".");
    if (!d.id && !d.noCode && data.institutions.some((i) => i.id === code)) return void toast.error(RPC_ERRORS.code_in_use);
    if (!name) return void toast.error(RPC_ERRORS.invalid_name);
    if (d.mappings.some((m) => !m.partnerId || !m.description.trim())) return void toast.error("Em cada código novo, escolha o parceiro e preencha o que ele manda.");
    setSaving(true);
    let saved: Draft | null = null;
    try {
      const logoUrl = logo ? await uploadLogo(d, logo) : d.logoUrl;
      let id = d.id;
      if (id) await callRpc("update_backoffice_financial_institution", { p_id: id, p_name: name, p_logo_url: logoUrl }, "Erro ao salvar o banco.");
      else id = await callRpc<number>("create_backoffice_financial_institution", { p_id: d.noCode ? null : code, p_name: name, p_logo_url: logoUrl }, "Erro ao cadastrar o banco.");
      saved = { ...d, id, name, logoUrl };
      if (logo) {
        setLogo(null);
        setVersion(Date.now());
      }
      const fixed = await saveMappings(d.mappings, id);
      toast.success(`${d.id ? "Banco atualizado" : "Banco cadastrado"}: ${name}.${fixedText(fixed)}`);
      setDraft(null);
      void load();
    } catch (caught: unknown) {
      const message = (caught as Error).message;
      if (saved) await reopenAfterPartialSave(saved, message);
      else toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleLink(m: Mapping) {
    if (linkTo === NONE) return void toast.error(RPC_ERRORS.invalid_institution);
    setSaving(true);
    try {
      const fixed = await callRpc<number>("update_backoffice_financial_institution_partner",
        { p_id: m.id, p_partner_name: m.partner_name, p_financial_institution_id: Number(linkTo) }, "Erro ao associar o banco.");
      toast.success(`Código associado: ${m.partner_name || m.description}.${fixedText(fixed)}`);
      setLinking(null);
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function runToggle(rpc: string, id: number | string, active: boolean, message: string) {
    try {
      await callRpc(rpc, { p_id: id, p_active: active }, "Erro ao atualizar.");
      toast.success(message);
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    }
  }

  const withLogo = data.institutions.filter((i) => i.logo_url && i.id !== draft?.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Bancos</h1>
          <p className="text-sm text-muted-foreground">Cadastro dos bancos, logos e o código de cada banco nos parceiros.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setGuideOpen(true)} className={OUTLINE}>
            <ListChecks className="mr-2 h-4 w-4" /> {guideTitle}
          </Button>
          {isAdmin && tab === "banks" && (
            <Button variant="outline" size="sm" onClick={() => openDraft(newDraft())} className={OUTLINE}>
              <Plus className="mr-2 h-4 w-4" /> Novo banco
            </Button>
          )}
          <Button size="sm" onClick={() => void load()} disabled={loading} className="cta-gradient border-0 rounded-none text-white text-xs">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      {/* Abas: mesmo desenho das situações do Screening; contador azul só quando há código pendente */}
      <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`-mb-px flex cursor-pointer items-center gap-2 border-b-2 px-3 py-3 text-xs transition-colors ${
              tab === t.key ? "border-brand-accent font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {/* Antes de carregar: só o nome (piscando), sem "0" */}
            <span className={data === EMPTY ? "animate-pulse" : ""}>{t.label}</span>
            {data !== EMPTY && (
              <Badge variant={t.key === "pending" && counts.pending > 0 ? "default" : "secondary"} className="min-w-6 justify-center px-2 text-[10px]">
                {counts[t.key].toLocaleString("pt-BR")}
              </Badge>
            )}
          </button>
        ))}
      </div>

      {/* Pendentes: códigos que os parceiros mandaram e ainda não têm banco (os ignorados ficam no fim) */}
      {tab === "pending" && (
        <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
          <div className="w-full overflow-x-auto pb-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="w-[240px] px-4 py-2.5">Código no parceiro</th>
                  <th className="px-4 py-2.5">Parceiro</th>
                  <th className="px-4 py-2.5">Chegou em</th>
                  <th className="px-4 py-2.5">Simulações</th>
                  <th className="w-[100px] px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {unlinked.length === 0 && !loading && (
                  <tr><td colSpan={6} className="p-8 text-center text-xs text-muted-foreground">Nenhum código pendente.</td></tr>
                )}
                {unlinked.map((m) => (
                  <tr key={m.id} className={`border-b border-border transition-colors hover:bg-muted ${m.is_active ? "" : "opacity-60"}`}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-foreground">{m.description}</div>
                      {m.partner_name && <div className="text-[11px] text-muted-foreground">{m.partner_name}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-foreground">{partnerName(m.partner_id)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{formatDateTime(m.created_at)}</td>
                    <td className="px-4 py-2.5 text-foreground">{m.simulations_count.toLocaleString("pt-BR")}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className={`inline-flex items-center rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${m.is_active ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground"}`}>
                        {m.is_active ? "Pendente" : "Ignorado"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {isAdmin && (
                        <div className="flex justify-end gap-1">
                          {m.is_active && (
                            <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => { setLinkTo(NONE); setLinking(m); }}>
                              <Link2 className="mr-1 h-3.5 w-3.5" /> Associar
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => void runToggle("toggle_backoffice_financial_institution_partner", m.id, !m.is_active, m.is_active ? "Código ignorado." : "Código de volta em \"Pendentes\".")}>
                            {m.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Ignorar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Voltar</>}
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab !== "pending" && (
        <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
          <div className="w-full overflow-x-auto pb-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="w-[240px] px-4 py-2.5">Banco</th>
                  <th className="w-[110px] px-4 py-2.5">COMPE</th>
                  <th className="px-4 py-2.5">Código nos parceiros</th>
                  <th className="w-[100px] px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {banks.length === 0 && !loading && (
                  <tr><td colSpan={5} className="p-8 text-center text-xs text-muted-foreground">{tab === "no_logo" ? "Todos os bancos têm logo." : "Nenhum banco cadastrado."}</td></tr>
                )}
                {banks.map((i) => {
                  const mappings = data.mappings.filter((m) => m.financial_institution_id === i.id);
                  return (
                    <tr key={i.id} className="border-b border-border transition-colors hover:bg-muted">
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <BankLogo url={i.logo_url} name={i.name} version={version} />
                          <div>
                            <div className="font-medium text-foreground">{i.name}</div>
                            {!i.logo_url && <div className="text-[11px] text-muted-foreground">Sem logo</div>}
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-foreground">
                        {codeLabel(i.id)}
                        {i.id >= FIRST_INTERNAL_ID && <div className="text-[11px] text-muted-foreground">Interno {i.id}</div>}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          {mappings.length === 0 && <span className="inline-flex items-center rounded-none bg-accent px-2 py-0.5 text-[10px] font-medium text-muted-foreground">Nenhum</span>}
                          {mappings.map((m) => (
                            <span key={m.id} className="inline-flex items-center rounded-none bg-accent px-2 py-0.5 text-[10px] font-medium text-foreground">
                              {partnerName(m.partner_id)}: {m.description}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span className={`inline-flex items-center gap-1.5 rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${i.is_active ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                          {i.is_active ? <CircleCheck className="h-3 w-3" /> : <CircleX className="h-3 w-3" />}
                          {i.is_active ? "Ativo" : "Inativo"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {isAdmin && (
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => openDraft(editDraft(i))}>
                              <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                            </Button>
                            <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => void runToggle("toggle_backoffice_financial_institution", i.id, !i.is_active, `Banco ${i.is_active ? "inativado" : "ativado"}: ${i.name}.`)}>
                              {i.is_active ? <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Inativar</> : <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Ativar</>}
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Instruções da aba aberta (só leitura) */}
      <FormSheet open={guideOpen} onClose={() => setGuideOpen(false)} section="Configuração" title={guideTitle} description="Passo a passo desta aba.">
        {tab === "banks" && (
          <>
            <FormSheetSection title="1. Banco" icon={<Landmark className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Novo banco". Preencha o código COMPE (o número do banco no Banco Central) e o nome. Se o banco não tem COMPE, marque a opção e o sistema dá um número interno, a partir de {FIRST_INTERNAL_ID}.</p>
            </FormSheetSection>
            <FormSheetSection title="2. Logo" icon={<ImageUp className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Uma imagem gera duas versões: {LOGO_VARIANTS.screen.dimensions} para as telas e {LOGO_VARIANTS.email.dimensions} para os e-mails. Ajuste tamanho, borda e cor de fundo e confira a prévia antes de salvar. Logo trocado pode levar até 1 hora para aparecer para todos.</p>
            </FormSheetSection>
            <FormSheetSection title="3. Código nos parceiros" icon={<Link2 className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Cada parceiro chama o banco do seu jeito, por um código dele ou só pelo nome. Cadastre esse texto no banco certo. Não é o COMPE.</p>
            </FormSheetSection>
          </>
        )}
        {tab === "pending" && (
          <>
            <FormSheetSection title="O que é um pendente" icon={<ListChecks className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">É um código que o parceiro mandou e que ainda não tem banco nosso. A simulação é gravada sem banco e sai um alerta por e-mail.</p>
            </FormSheetSection>
            <FormSheetSection title="1. Banco já cadastrado" icon={<Link2 className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Associar" na linha, escolha o banco na lista e confirme. As simulações que já chegaram com este código são corrigidas na hora.</p>
            </FormSheetSection>
            <FormSheetSection title="2. Banco novo" icon={<Plus className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Se o banco não está na lista, use "Cadastrar banco novo" no mesmo painel. O código do parceiro já vem preenchido.</p>
            </FormSheetSection>
            <FormSheetSection title="3. Não é banco" icon={<ToggleLeft className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Ignorar". O código sai da contagem e vai para o fim da lista. "Voltar" desfaz.</p>
            </FormSheetSection>
          </>
        )}
        {tab === "no_logo" && (
          <>
            <FormSheetSection title="1. Abra o banco" icon={<Pencil className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Editar" na linha do banco.</p>
            </FormSheetSection>
            <FormSheetSection title="2. Escolha a imagem" icon={<ImageUp className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">PNG, JPG ou WebP, de até 5 MB. Se outro banco já usa o mesmo logo, escolha em "Ou use o logo de outro banco".</p>
            </FormSheetSection>
            <FormSheetSection title="3. Confira e salve" icon={<CircleCheck className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Uma imagem gera duas versões: {LOGO_VARIANTS.screen.dimensions} para as telas e {LOGO_VARIANTS.email.dimensions} para os e-mails. Ajuste tamanho, borda e cor de fundo e confira a prévia antes de salvar. Logo trocado pode levar até 1 hora para aparecer para todos. Ao salvar, o banco sai desta aba.</p>
            </FormSheetSection>
          </>
        )}
      </FormSheet>

      {/* Associar um código que chegou do parceiro */}
      <FormSheet
        open={!!linking}
        onClose={() => setLinking(null)}
        section="Configuração"
        title="Associar banco"
        description="Escolha o banco na lista ou cadastre um novo. As simulações que já chegaram com este código são corrigidas na hora."
        saving={saving}
        submitLabel="Associar"
        submitDisabled={linkTo === NONE}
        onSubmit={() => linking && void handleLink(linking)}
      >
        {linking && (
          <>
            <FormSheetSection title="O que o parceiro mandou" icon={<Link2 className="h-3.5 w-3.5" />}>
              <p className="text-foreground">
                {partnerName(linking.partner_id)}: <b className="font-medium">{linking.description}</b>{linking.partner_name ? ` · ${linking.partner_name}` : ""}
              </p>
            </FormSheetSection>
            <FormSheetSection title="Banco já cadastrado" icon={<Landmark className="h-3.5 w-3.5" />}>
              <Select value={linkTo} onValueChange={setLinkTo}>
                <SelectTrigger aria-label="Nosso banco" className={TRIGGER}><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-none border-border">
                  <SelectItem value={NONE} className="rounded-none text-xs">Escolha o banco</SelectItem>
                  {data.institutions.map((i) => (
                    <SelectItem key={i.id} value={String(i.id)} className="rounded-none text-xs">{i.name} ({codeLabel(i.id)})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormSheetSection>
            <FormSheetSection title="O banco não está na lista?" icon={<Plus className="h-3.5 w-3.5" />}>
              <p className="text-[11px] text-muted-foreground">Abre o cadastro com este código já preenchido. Preencha o COMPE, confira o nome e envie o logo.</p>
              <Button type="button" variant="outline" size="sm" className={OUTLINE} onClick={() => openDraft(newDraft(linking))}>
                <Plus className="mr-2 h-4 w-4" /> Cadastrar banco novo
              </Button>
            </FormSheetSection>
          </>
        )}
      </FormSheet>

      {/* Cadastro e edição: banco, logo e códigos nos parceiros */}
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Configuração"
        title={draft?.id ? "Editar banco" : "Novo banco"}
        description="Banco, logo e o código dele em cada parceiro. Um único botão salva tudo."
        saving={saving}
        submitLabel={draft?.id ? "Salvar" : "Cadastrar"}
        onSubmit={() => draft && void handleSave(draft)}
      >
        {draft && (
          <>
            <FormSheetSection title="1. Banco" icon={<Landmark className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label htmlFor="bank-code" className="text-xs text-foreground">Código COMPE{draft.noCode ? "" : " *"}</Label>
                <Input
                  id="bank-code"
                  inputMode="numeric"
                  maxLength={3}
                  value={draft.noCode ? "" : draft.code}
                  disabled={!!draft.id || draft.noCode}
                  placeholder={!draft.noCode ? "Ex.: 341" : draft.id ? `Número interno ${draft.id}` : "O sistema dá um número interno"}
                  onChange={(e) => setDraft({ ...draft, code: e.target.value.replace(/\D/g, "") })}
                  className={FIELD}
                />
                <p className="text-[11px] text-muted-foreground">
                  {draft.id
                    ? "O código não muda depois de cadastrado, porque as simulações apontam para ele."
                    : "É o número do banco no Banco Central, com até 3 dígitos. Não é o código que o parceiro usa."}
                </p>
              </div>
              {!draft.id && (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="bank-no-code"
                    checked={draft.noCode}
                    onCheckedChange={(c) => setDraft({ ...draft, noCode: c === true })}
                    className={`rounded-none border ${draft.noCode ? "border-transparent fill-gradient" : "border-neutral-300 dark:border-neutral-600"}`}
                  />
                  <Label htmlFor="bank-no-code" className="cursor-pointer text-xs font-normal text-foreground">Este banco não tem COMPE</Label>
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor="bank-name" className="text-xs text-foreground">Nome *</Label>
                <Input id="bank-name" maxLength={120} value={draft.name} placeholder="Ex.: Itaú" onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={FIELD} />
              </div>
              {editing && (
                <p className="text-[11px] text-muted-foreground">Alterado em {formatDateTime(editing.updated_at)}{editing.updated_by ? ` por ${editing.updated_by}` : ""}</p>
              )}
            </FormSheetSection>

            <FormSheetSection title="2. Logo" icon={<ImageUp className="h-3.5 w-3.5" />}>
              <p className="text-[11px] text-muted-foreground">
                Escolha uma imagem PNG, JPG ou WebP, de até 5 MB. Ela gera duas versões, uma para as telas e outra para os e-mails. Ajuste e confira as duas antes de salvar. O logo pode ficar para depois.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm" className={OUTLINE}>
                  <label className="cursor-pointer">
                    <ImageUp className="mr-2 h-4 w-4" /> {draft.logoUrl || logo ? "Trocar imagem" : "Escolher imagem"}
                    <input
                      type="file"
                      accept={LOGO_ACCEPT.join(",")}
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void pickLogo(file);
                      }}
                    />
                  </label>
                </Button>
                {draft.logoUrl && !logo && (
                  <Button type="button" variant="outline" size="sm" className={OUTLINE} onClick={() => draft.logoUrl && void pickLogo(draft.logoUrl)}>Ajustar o logo atual</Button>
                )}
                {logo && <Button type="button" variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => setLogo(null)}>Cancelar imagem</Button>}
              </div>
              {logo && <BankLogoEditor draft={logo} onChange={setLogo} />}
              {!logo && draft.logoUrl && (
                <div className="flex gap-4">
                  <SavedLogo key={`s${draft.logoUrl}${version}`} url={draft.logoUrl} variant="screen" version={version} />
                  <SavedLogo key={`e${draft.logoUrl}${version}`} url={emailLogoUrl(draft.logoUrl)} variant="email" version={version} />
                </div>
              )}
              {!logo && withLogo.length > 0 && (
                <div className="space-y-1">
                  <Label className="text-xs text-foreground">Ou use o logo de outro banco</Label>
                  <Select
                    value={withLogo.find((i) => i.logo_url === draft.logoUrl)?.id.toString() ?? NONE}
                    onValueChange={(v) => {
                      const original = data.institutions.find((i) => i.id === draft.id)?.logo_url ?? null;
                      setDraft({ ...draft, logoUrl: v === NONE ? original : withLogo.find((i) => String(i.id) === v)?.logo_url ?? original });
                    }}
                  >
                    <SelectTrigger aria-label="Logo de outro banco" className={TRIGGER}><SelectValue /></SelectTrigger>
                    <SelectContent className="rounded-none border-border">
                      <SelectItem value={NONE} className="rounded-none text-xs">Não usar</SelectItem>
                      {withLogo.map((i) => <SelectItem key={i.id} value={String(i.id)} className="rounded-none text-xs">{i.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </FormSheetSection>

            <FormSheetSection title="3. Código nos parceiros" icon={<Link2 className="h-3.5 w-3.5" />}>
              <p className="text-[11px] text-muted-foreground">
                Escreva como o parceiro manda: o código dele (ex.: 326) ou, se só vier o nome, o nome (ex.: SANTANDER). Maiúscula e acento não fazem diferença.
              </p>
              {draft.mappings.map((m) => (
                <div key={m.key} className="space-y-2 border border-border p-3">
                  <div className={`grid grid-cols-1 gap-2 sm:grid-cols-3 ${m.linked ? "" : "opacity-60"}`}>
                    <Select value={m.partnerId} disabled={!!m.id} onValueChange={(v) => patchMapping(m.key, { partnerId: v })}>
                      <SelectTrigger aria-label="Parceiro" className={TRIGGER}><SelectValue placeholder="Parceiro *" /></SelectTrigger>
                      <SelectContent className="rounded-none border-border">
                        {data.partners.map((p) => <SelectItem key={p.id} value={String(p.id)} className="rounded-none text-xs">{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Input aria-label="Código ou nome que o parceiro manda" placeholder="Código ou nome *" maxLength={200} value={m.description} disabled={!!m.id} onChange={(e) => patchMapping(m.key, { description: e.target.value })} className={FIELD} />
                    <Input aria-label="Nome do banco no parceiro" placeholder="Nome no parceiro" maxLength={200} value={m.partnerName} onChange={(e) => patchMapping(m.key, { partnerName: e.target.value })} className={FIELD} />
                  </div>
                  <button
                    type="button"
                    className="cursor-pointer text-[11px] text-foreground underline"
                    onClick={() => (m.id
                      ? patchMapping(m.key, { linked: !m.linked })
                      : setDraft({ ...draft, mappings: draft.mappings.filter((x) => x.key !== m.key) }))}
                  >
                    {!m.id ? "Remover" : m.linked ? "Desassociar deste banco" : "Manter associado"}
                  </button>
                  {m.id && !m.linked && (
                    <p className="text-[11px] text-foreground">Ao salvar, este código volta para "Pendentes" e as simulações dele ficam sem banco até a nova associação.</p>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={OUTLINE}
                onClick={() => setDraft({ ...draft, mappings: [...draft.mappings, { key: crypto.randomUUID(), partnerId: "", description: "", partnerName: "", linked: true }] })}
              >
                <Plus className="mr-2 h-4 w-4" /> Adicionar código
              </Button>
            </FormSheetSection>
          </>
        )}
      </FormSheet>
    </div>
  );
}
