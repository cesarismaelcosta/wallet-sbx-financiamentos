/**
 * ============================================================================
 * @fileoverview Resultados: de-para das respostas dos parceiros para o nosso status (Backoffice)
 * @path src/routes/backoffice.results.lazy.tsx
 *
 * Só admin do backoffice (menu Configuração › Resultados). Grava em result_partner_types: `description` é o que o
 * parceiro mandou (a mensagem da Fandi e da SBX Pay, ou o código de status de cada banco da FlowCredi) e `status_id`
 * é o nosso status (status_types). A etapa vem do status. Mesmo desenho da tela Bancos.
 *
 * [SITUAÇÃO DA LINHA]
 * - Pendente: is_confirmed = false. Chegou do parceiro e ninguém confirmou. Com status_id = sugestão do código.
 * - Cadastrado: is_confirmed = true, com status_id.
 * - Ignorado: is_confirmed = true, sem status_id.
 *
 * [QUANDO A RESPOSTA CHEGA] supabase/functions/_shared/partner-results.ts
 * - Mensagem (financial-gateway/persist-data.ts): cadastrada → a simulação recebe o status da tabela; nova → recebe
 *   o status do código, que vira a sugestão da linha pendente.
 * - Código de banco (_shared/flowcredi-notice.ts): cadastrado → conta para o status da simulação;
 *   novo ou ignorado → não conta.
 * - Resposta nova manda um alerta (bank_status_unmapped), uma vez por resposta.
 * - Pré-aprovado e Com ofertas saem do campo de aprovação do parceiro: a tabela não transforma recusa em aprovação
 *   nem o contrário.
 * - CPF, CNPJ e e-mail que vierem na mensagem são mascarados antes de gravar.
 *
 * [ABAS] Cadastrados · Pendentes (com a data em que chegou e quantas simulações vieram com ela; ignoradas no fim,
 * fora da contagem). O botão de instruções muda com a aba: Como cadastrar, Como associar. "Novo resultado" só em
 * Cadastrados. O contador fica azul só quando há resposta pendente. Nas duas listas o parceiro é a primeira
 * coluna e a ordem é por parceiro e, dentro dele, pela resposta.
 *
 * [QUANDO O ADMIN ASSOCIA] a RPC corrige as simulações que chegaram com aquela resposta; a tela mostra quantas. A que
 * já andou para outro status não muda. Trocar o status de uma cadastrada vale só para as próximas. "Ignorar" só para
 * resposta sem sugestão.
 *
 * [ALERTA DA RESPOSTA] alert_enabled = a equipe recebe um e-mail quando a resposta chega; alert_group = o grupo que
 * recebe (Integração, Operação ou Segurança: PARTNER_RESULT_ALERT_GROUPS em _shared/alert-catalog.ts), obrigatório com o
 * alerta ligado; alert_action = o que a equipe deve fazer, no corpo do e-mail. Liga no painel de cadastro e edição, seção "3. Alerta";
 * na lista, um ícone ao lado da resposta. Quem envia é _shared/partner-results.ts (alertPartnerResult): mensagem,
 * um e-mail a cada vez que chega; código de banco, só quando o status daquele banco muda na simulação.
 *
 * [QUEM CRIOU E ALTEROU] created_by guarda o e-mail de quem cadastrou pela tela e updated_by o de quem salvou por
 * último (aparece na edição). Vazio = dado inicial ou linha criada sozinha.
 *
 * [REGRAS] Resultado não é apagado e o texto não muda (há simulações ligadas a ele). O texto é comparado exatamente
 * como veio, com maiúscula e acento.
 *
 * [QUEM MAIS LÊ A TABELA] PanelFlowcredi.tsx (status de cada banco) e get_backoffice_simulation_details (mensagem do
 * parceiro no detalhe da simulação).
 *
 * =========================================================================
 * [BANCO] nenhuma tabela é lida direto pela tela; só as RPCs abaixo
 * Estrutura em supabase/migrations/20261217210000_baseline.sql. Abaixo, o resultado final.
 * =========================================================================
 * -- Tabela
 * create table public.result_partner_types (
 *   id varchar not null,
 *   partner_id integer not null,
 *   status_id integer,
 *   description text not null,
 *   is_confirmed boolean not null default false,
 *   alert_enabled boolean not null default false,
 *   alert_group text,
 *   alert_action text,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   created_by text,
 *   updated_by text,
 *   constraint result_partner_types_pkey primary key (id),
 *   constraint unique_partner_message unique (partner_id, description),
 *   constraint result_partner_types_id_check check (length((id)::text) = 8),
 *   constraint result_partner_types_alert_group_check check (alert_group in ('INTEGRATION', 'OPERATION', 'SECURITY')),
 *   constraint result_partner_types_alert_group_required check (not alert_enabled or alert_group is not null),
 *   constraint result_partner_types_partner_id_fkey foreign key (partner_id) references public.partners (id),
 *   constraint result_partner_types_status_id_fkey foreign key (status_id) references public.status_types (id)
 * );
 * create index idx_result_partner_types_status_id on public.result_partner_types (status_id);
 *
 * alter table public.simulations add constraint simulations_result_partner_id_fkey
 *   foreign key (result_partner_id) references public.result_partner_types (id);
 * alter table public.simulation_updates add constraint simulation_updates_result_partner_id_fkey
 *   foreign key (result_partner_id) references public.result_partner_types (id);
 *
 * create trigger trg_updated_at_result_partner_types before update on public.result_partner_types
 *   for each row execute function public.handle_updated_at();
 *
 * comment on table public.result_partner_types is 'De-para: resposta do parceiro (partner_id + description) para o nosso status (status_id).';
 * comment on column public.result_partner_types.status_id is
 *   'Status nosso (status_types). Vazio e não confirmado = pendente; vazio e confirmado = ignorado.';
 * comment on column public.result_partner_types.is_confirmed is
 *   'false = pendente: a resposta chegou do parceiro e ninguém confirmou o status ainda.';
 * comment on column public.result_partner_types.alert_enabled is
 *   'true = a equipe recebe um e-mail quando esta resposta chega. Quem recebe: alert_group.';
 * comment on column public.result_partner_types.alert_group is
 *   'Grupo que recebe o alerta (notification_alert_recipients.alert_categories): INTEGRATION, OPERATION ou SECURITY. Obrigatório com alert_enabled.';
 * comment on column public.result_partner_types.alert_action is
 *   'O que a equipe deve fazer. Vai no corpo do e-mail do alerta.';
 * comment on column public.result_partner_types.created_by is
 *   'E-mail de quem cadastrou no backoffice. Vazio = dado inicial ou linha criada sozinha.';
 * comment on column public.result_partner_types.updated_by is
 *   'E-mail de quem alterou pela tela. Vazio = criado pelo sistema ou por migration.';
 *
 * alter table public.result_partner_types enable row level security;
 * create policy "Leitura_Staff" on public.result_partner_types
 *   for select to authenticated
 *   using (public.check_user_role(array['admin'::text, 'manager'::text, 'viewer'::text]));
 *
 * revoke all on table public.result_partner_types from public, anon, authenticated, service_role;
 * grant select, insert, update on table public.result_partner_types to db_edge_worker;
 *
 * -- Trava de ids das Edge Functions e da RPC de cadastro: pg_advisory_xact_lock(1000, partner_id)
 *
 * -- 1. Leitura da tela (só admin; os demais recebem listas vazias)
 * create or replace function public.get_backoffice_result_partner_types()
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
 *     return jsonb_build_object('results', '[]'::jsonb, 'statuses', '[]'::jsonb, 'partners', '[]'::jsonb);
 *   end if;
 *
 *   -- Simulações que chegaram com cada resposta pendente: gravadas com ela (result_partner_id) ou com ela em
 *   -- algum banco do último aviso do parceiro (simulation_updates.simulation_details.banks)
 *   with pending as (
 *     select r.id, r.partner_id, r.description from public.result_partner_types r where not r.is_confirmed
 *   ), last_notice as (
 *     select distinct on (u.simulation_id) u.simulation_id, s.partner_id, u.simulation_details -> 'banks' as banks
 *       from public.simulation_updates u
 *       join public.simulations s on s.id = u.simulation_id
 *      where s.partner_id in (select p.partner_id from pending p)
 *        and jsonb_typeof(u.simulation_details -> 'banks') = 'array'
 *      order by u.simulation_id, u.created_at desc
 *   ), waiting as (
 *     select p.id, s.id as simulation_id
 *       from pending p
 *       join public.simulations s on s.result_partner_id = p.id
 *     union
 *     select p.id, n.simulation_id
 *       from pending p
 *       join last_notice n on n.partner_id = p.partner_id
 *      where exists (select 1 from jsonb_array_elements(n.banks) b where btrim(b ->> 'status') = p.description)
 *   )
 *   select coalesce(jsonb_object_agg(t.id, t.total), '{}'::jsonb) into v_waiting
 *     from (select id, count(*) as total from waiting group by id) t;
 *
 *   return jsonb_build_object(
 *     'results', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', r.id, 'partner_id', r.partner_id, 'status_id', r.status_id, 'description', r.description,
 *         'is_confirmed', r.is_confirmed, 'alert_enabled', r.alert_enabled, 'alert_group', r.alert_group,
 *         'alert_action', r.alert_action,
 *         'created_at', r.created_at, 'updated_at', r.updated_at, 'updated_by', r.updated_by,
 *         'simulations_count', coalesce((v_waiting ->> r.id)::integer, 0)
 *       ) order by p.name, r.description)
 *         from public.result_partner_types r
 *         join public.partners p on p.id = r.partner_id), '[]'::jsonb),
 *     'statuses', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', st.id, 'name', st.name, 'stage_name', sg.name
 *       ) order by st.name)
 *         from public.status_types st
 *         left join public.stage_types sg on sg.id = st.stage_id), '[]'::jsonb),
 *     'partners', coalesce((
 *       select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
 *         from public.partners p), '[]'::jsonb)
 *   );
 * end;
 * $$;
 *
 * -- 2. Uso interno das RPCs abaixo: leva o status recém-confirmado às simulações que estavam esperando.
 * -- p_old_status_id = status sugerido enquanto a resposta estava pendente (vazio = não tinha).
 * create or replace function public.apply_result_partner_type(p_id varchar, p_old_status_id integer)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   -- Aprovação do parceiro (9 Com ofertas, 12 Pré-aprovado): vem da resposta dele, nunca do texto. A mesma
 *   -- regra está em _shared/partner-results.ts
 *   c_approval constant integer[] := array[9, 12];
 *   -- Do mais avançado para o menos avançado. Mesma ordem de PRIORITY em _shared/flowcredi-notice.ts
 *   c_priority constant integer[] := array[6, 5, 14, 1, 12, 4, 3, 11, 2, 13, 7, 8];
 *   -- Só recusas: o banco da simulação não muda (REFUSED no mesmo arquivo)
 *   c_refused constant integer[] := array[2, 13, 7, 8];
 *   v_result record;
 *   v_messages integer := 0;
 *   v_banks integer := 0;
 * begin
 *   select * into v_result from public.result_partner_types where id = p_id;
 *   if v_result.status_id is null then
 *     return 0;
 *   end if;
 *
 *   -- 2.1 A simulação foi gravada com esta resposta e o status sugerido. Se já andou para outro status, não muda
 *   if p_old_status_id is not null and p_old_status_id <> v_result.status_id
 *      and not (p_old_status_id = any (c_approval)) and not (v_result.status_id = any (c_approval)) then
 *     with changed as (
 *       update public.simulations s
 *          set status_id = v_result.status_id,
 *              stage_id = coalesce((select st.stage_id from public.status_types st where st.id = v_result.status_id), s.stage_id)
 *        where s.result_partner_id = p_id and s.status_id = p_old_status_id
 *       returning s.id
 *     ), changed_consults as (
 *       update public.simulation_consults c
 *          set status_id = v_result.status_id
 *         from changed
 *        where c.simulation_id = changed.id and c.is_selected and c.status_id = p_old_status_id
 *       returning c.id
 *     )
 *     select count(*) into v_messages from changed;
 *   end if;
 *
 *   -- 2.2 A resposta veio num banco do último aviso do parceiro: refaz a escolha do banco mais avançado, como o
 *   -- webhook. Se o status da simulação mudou depois do aviso, não muda
 *   with last_notice as (
 *     select distinct on (u.simulation_id) u.simulation_id, u.status_id, u.simulation_details -> 'banks' as banks
 *       from public.simulation_updates u
 *       join public.simulations s on s.id = u.simulation_id
 *      where s.partner_id = v_result.partner_id
 *        and jsonb_typeof(u.simulation_details -> 'banks') = 'array'
 *      order by u.simulation_id, u.created_at desc
 *   ), winner as (
 *     select n.simulation_id, w.*
 *       from last_notice n
 *       join public.simulations s on s.id = n.simulation_id and s.status_id is not distinct from n.status_id
 *       cross join lateral (
 *         select r.id as result_id, r.status_id,
 *                coalesce(nullif(btrim(b ->> 'bankCode'), ''), nullif(btrim(b ->> 'bankName'), '')) as bank_code
 *           from jsonb_array_elements(n.banks) b
 *           join public.result_partner_types r
 *             on r.partner_id = v_result.partner_id and r.description = btrim(b ->> 'status')
 *            and r.is_confirmed and r.status_id is not null
 *          order by array_position(c_priority, r.status_id) nulls last,
 *                   case when jsonb_typeof(b -> 'termMonths') = 'number' then (b ->> 'termMonths')::numeric end desc nulls last,
 *                   case when jsonb_typeof(b -> 'annualNominalRate') = 'number' then (b ->> 'annualNominalRate')::numeric end asc nulls last
 *          limit 1
 *       ) w
 *      where exists (select 1 from jsonb_array_elements(n.banks) b where btrim(b ->> 'status') = v_result.description)
 *   ), target as (
 *     select w.simulation_id, w.result_id, w.status_id, coalesce(st.stage_id, 3) as stage_id,
 *            case when w.status_id = any (c_refused) then null else w.bank_code end as bank_code,
 *            (select m.financial_institution_id from public.financial_institution_partners m
 *              where m.partner_id = v_result.partner_id and m.is_active
 *                and public.normalize_partner_description(m.description) = public.normalize_partner_description(w.bank_code)) as institution_id
 *       from winner w
 *       join public.status_types st on st.id = w.status_id
 *   ), changed as (
 *     update public.simulations s
 *        set status_id = t.status_id,
 *            stage_id = t.stage_id,
 *            result_partner_id = t.result_id,
 *            financial_institution_id = case when t.bank_code is null then s.financial_institution_id else t.institution_id end,
 *            simulation_details = case when t.bank_code is null then s.simulation_details
 *              else coalesce(s.simulation_details, '{}'::jsonb) || jsonb_build_object('financial_institution_partner_code', t.bank_code) end
 *       from target t
 *      where s.id = t.simulation_id
 *        and (s.status_id, s.result_partner_id) is distinct from (t.status_id, t.result_id)
 *     returning s.id
 *   )
 *   select count(*) into v_banks from changed;
 *
 *   return v_messages + v_banks;
 * end;
 * $$;
 *
 * -- 3. Cadastro pela tela. O id segue o padrão da tabela: parceiro (2) + status (2) + sequência (4)
 * create or replace function public.create_backoffice_result_partner_type(
 *   p_partner_id integer, p_description text, p_status_id integer,
 *   p_alert_enabled boolean default false, p_alert_group text default null, p_alert_action text default null)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_id varchar;
 *   v_prefix text;
 *   v_description text := btrim(coalesce(p_description, ''));
 *   v_alert_group text := nullif(btrim(coalesce(p_alert_group, '')), '');
 *   v_alert_action text := nullif(btrim(coalesce(p_alert_action, '')), '');
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if length(v_description) not between 1 and 500 then
 *     raise exception 'invalid_description';
 *   end if;
 *   if p_status_id is null or not exists (select 1 from public.status_types where id = p_status_id) then
 *     raise exception 'invalid_status';
 *   end if;
 *   if p_partner_id is null or not exists (select 1 from public.partners where id = p_partner_id) then
 *     raise exception 'invalid_partner';
 *   end if;
 *   if v_alert_group not in ('INTEGRATION', 'OPERATION', 'SECURITY') or (v_alert_group is null and p_alert_enabled) then
 *     raise exception 'invalid_alert_group';
 *   end if;
 *   if length(v_alert_action) > 500 then
 *     raise exception 'invalid_alert_action';
 *   end if;
 *
 *   -- Mesma trava das Edge Functions (_shared/partner-results.ts): um id novo por vez em cada parceiro
 *   perform pg_advisory_xact_lock(1000, p_partner_id);
 *   v_prefix := lpad(p_partner_id::text, 2, '0') || lpad(p_status_id::text, 2, '0');
 *   select v_prefix || lpad((coalesce(max(right(id, 4)::integer), 0) + 1)::text, 4, '0') into v_id
 *     from public.result_partner_types where left(id, 4) = v_prefix;
 *
 *   begin
 *     insert into public.result_partner_types
 *       (id, partner_id, status_id, description, is_confirmed, alert_enabled, alert_group, alert_action, created_by, updated_by)
 *     values (v_id, p_partner_id, p_status_id, v_description, true, coalesce(p_alert_enabled, false), v_alert_group,
 *             v_alert_action, lower(auth.email()), lower(auth.email()));
 *   exception
 *     when unique_violation then raise exception 'description_in_use';
 *   end;
 *   return public.apply_result_partner_type(v_id, null);
 * end;
 * $$;
 *
 * -- 4. Associa uma pendente (corrige as simulações que esperavam) ou troca o status de uma cadastrada (vale só
 * -- para as próximas). p_alert_enabled vazio = o alerta não muda (é o caso de "Associar"). Devolve quantas simulações
 * -- foram corrigidas
 * create or replace function public.update_backoffice_result_partner_type(
 *   p_id varchar, p_status_id integer, p_alert_enabled boolean default null, p_alert_group text default null,
 *   p_alert_action text default null)
 * returns integer
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_old record;
 *   v_alert_group text := nullif(btrim(coalesce(p_alert_group, '')), '');
 *   v_alert_action text := nullif(btrim(coalesce(p_alert_action, '')), '');
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   if p_status_id is null or not exists (select 1 from public.status_types where id = p_status_id) then
 *     raise exception 'invalid_status';
 *   end if;
 *   if v_alert_group not in ('INTEGRATION', 'OPERATION', 'SECURITY') or (v_alert_group is null and p_alert_enabled) then
 *     raise exception 'invalid_alert_group';
 *   end if;
 *   if length(v_alert_action) > 500 then
 *     raise exception 'invalid_alert_action';
 *   end if;
 *
 *   select status_id, is_confirmed into v_old from public.result_partner_types where id = p_id for update;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 *
 *   update public.result_partner_types
 *      set status_id = p_status_id, is_confirmed = true,
 *          alert_enabled = coalesce(p_alert_enabled, alert_enabled),
 *          alert_group = case when p_alert_enabled is null then alert_group else v_alert_group end,
 *          alert_action = case when p_alert_enabled is null then alert_action else v_alert_action end,
 *          updated_by = lower(auth.email())
 *    where id = p_id;
 *
 *   if v_old.is_confirmed then
 *     return 0;
 *   end if;
 *   return public.apply_result_partner_type(p_id, v_old.status_id);
 * end;
 * $$;
 *
 * -- 5. Ignorar (p_active = false) e voltar para Pendentes. Só para resposta sem status
 * create or replace function public.toggle_backoffice_result_partner_type(p_id varchar, p_active boolean)
 * returns void
 * language plpgsql security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_actor record;
 *   v_status integer;
 * begin
 *   select * into v_actor from public.current_backoffice_actor();
 *   if v_actor.role is null or v_actor.role != 'admin' then
 *     raise exception 'forbidden';
 *   end if;
 *   select status_id into v_status from public.result_partner_types where id = p_id for update;
 *   if not found then
 *     raise exception 'not_found';
 *   end if;
 *   if v_status is not null then
 *     raise exception 'has_status';
 *   end if;
 *   update public.result_partner_types
 *      set is_confirmed = not coalesce(p_active, false), updated_by = lower(auth.email())
 *    where id = p_id;
 * end;
 * $$;
 *
 * revoke all on function public.get_backoffice_result_partner_types() from public, anon, service_role;
 * revoke all on function public.apply_result_partner_type(varchar, integer) from public, anon, authenticated, service_role;
 * revoke all on function public.create_backoffice_result_partner_type(integer, text, integer, boolean, text, text) from public, anon, service_role;
 * revoke all on function public.update_backoffice_result_partner_type(varchar, integer, boolean, text, text) from public, anon, service_role;
 * revoke all on function public.toggle_backoffice_result_partner_type(varchar, boolean) from public, anon, service_role;
 * grant execute on function public.get_backoffice_result_partner_types() to authenticated;
 * grant execute on function public.create_backoffice_result_partner_type(integer, text, integer, boolean, text, text) to authenticated;
 * grant execute on function public.update_backoffice_result_partner_type(varchar, integer, boolean, text, text) to authenticated;
 * grant execute on function public.toggle_backoffice_result_partner_type(varchar, boolean) to authenticated;
 *
 * Histórico:
 * - 31/12/2026: result_partner_types sem acesso direto, nem do funcionário logado nem da chave secreta; o db_edge_worker segue lendo,
 *   incluindo e alterando (v227). Nada muda na tela.
 * - 29/12/2026: grupo que recebe o alerta (alert_group), com a explicação de cada grupo no painel; sai a coluna result_id, com a
 *   tabela result_types, que nunca foi usada (v180).
 * - 25/12/2026: o visitante (anon) perde a leitura de result_partner_types, que a política já não deixava usar (v113).
 *   Nada muda na tela.
 * - 25/12/2026: comentários nas funções que não tinham (v107). Nada muda na tela.
 * - 25/12/2026: alerta por resposta (alert_enabled e alert_action): seção "3. Alerta" no painel, ícone na lista e os
 *   dois campos nas RPCs de leitura, cadastro e edição.
 * - 25/12/2026: comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no
 *   lugar das migrations apagadas (v95).
 * ============================================================================
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { createLazyFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { BellRing, CircleCheck, Link2, ListChecks, Pencil, Plus, RefreshCw, ToggleLeft, ToggleRight } from "lucide-react";
import { toast } from "sonner";

import { FormSheet, FormSheetSection } from "@/components/backoffice/FormSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/design-system/sbx-design-system-9f1c03/components/ui/badge";
import { useAuth } from "@/integrations/auth/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { ALERT_GROUPS, PARTNER_RESULT_ALERT_GROUPS } from "../../supabase/functions/_shared/alert-catalog";

export const Route = createLazyFileRoute("/backoffice/results")({
  component: ResultsPage,
});

type Result = {
  id: string;
  partner_id: number;
  /** Vazio = sem status. Com a linha pendente, é a sugestão do sistema. */
  status_id: number | null;
  description: string;
  is_confirmed: boolean;
  /** A equipe recebe um e-mail quando esta resposta chega. */
  alert_enabled: boolean;
  /** Grupo que recebe o e-mail (código de ALERT_GROUPS). Vazio só com o alerta desligado. */
  alert_group: string | null;
  /** O que a equipe deve fazer (vai no e-mail). */
  alert_action: string | null;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  /** Simulações que chegaram com esta resposta (só enquanto está pendente). */
  simulations_count: number;
};
type Status = { id: number; name: string; stage_name: string | null };
type Partner = { id: number; name: string };
type PageData = { results: Result[]; statuses: Status[]; partners: Partner[] };

/** Painel de cadastro e edição. `result` = edição. */
type Draft = { result?: Result; partnerId: string; description: string; statusId: string; alertEnabled: boolean; alertGroup: string; alertAction: string };

/** Abas e o botão de instruções de cada uma. */
const TABS = [
  { key: "registered", label: "Cadastrados", guide: "Como cadastrar" },
  { key: "pending", label: "Pendentes", guide: "Como associar" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const EMPTY: PageData = { results: [], statuses: [], partners: [] };
const NONE = "none";
const FIELD = "rounded-none border-border text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-1 focus-visible:ring-foreground";
const TRIGGER = "rounded-none border-border text-xs focus:ring-1 focus:ring-foreground";
const OUTLINE = "rounded-none border-border text-foreground shadow-xs text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary";
const ROW_BUTTON = "h-8 px-2 text-xs rounded-none hover:bg-accent text-foreground font-medium";

/** Códigos de erro das RPCs → texto. */
const RPC_ERRORS: Record<string, string> = {
  forbidden: "Só administradores podem alterar os resultados.",
  invalid_description: "Preencha a resposta do parceiro, com até 500 letras.",
  invalid_status: "Escolha o status.",
  invalid_partner: "Escolha o parceiro.",
  invalid_alert_group: "Escolha quem recebe o alerta.",
  invalid_alert_action: "Escreva o que a equipe deve fazer com até 500 letras.",
  description_in_use: "Este parceiro já tem esta resposta. Procure em \"Cadastrados\" ou em \"Pendentes\".",
  has_status: "Esta resposta já tem um status e não pode ser ignorada. Use \"Associar\".",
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
 * Busca tudo o que a tela mostra, em uma chamada só (RPC get_backoffice_result_partner_types): as respostas dos parceiros,
 * os nossos status e a lista de parceiros. Se o banco não devolver nada, a tela abre com as listas vazias.
 */
const fetchPage = async () =>
  (await callRpc<PageData | null>("get_backoffice_result_partner_types", {}, "Não foi possível carregar os resultados.")) ?? EMPTY;

/** Final do aviso de sucesso, com quantas simulações foram corrigidas. Vazio quando nenhuma foi. */
const fixedText = (count: number) => (count > 0 ? ` ${count === 1 ? "1 simulação corrigida" : `${count} simulações corrigidas`}.` : "");
/** Data e hora no padrão do Brasil (dd/mm/aaaa hh:mm), usada em "Chegou em" e em "Alterado em". */
const formatDateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
/** Nome do status com a etapa entre parênteses, na lista de escolha. Sem etapa, só o nome. */
const statusLabel = (s: Status) => (s.stage_name ? `${s.name} (${s.stage_name})` : s.name);

/**
 * Tela Resultados, com duas abas. "Cadastrados": respostas confirmadas e com o nosso status.
 * "Pendentes": as que ainda não foram confirmadas ou estão sem status; as ignoradas ficam no fim e fora do contador.
 * Associar um status a uma pendente corrige as simulações que já tinham chegado com ela; o aviso diz quantas foram.
 */
function ResultsPage() {
  const { backofficeUser } = useAuth();
  const isAdmin = backofficeUser?.role?.toLowerCase() === "admin";

  const [data, setData] = useState<PageData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("registered");
  const [saving, setSaving] = useState(false);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [linking, setLinking] = useState<Result | null>(null);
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
  const statusOf = (id: number | null) => data.statuses.find((s) => s.id === id);

  const registered = data.results.filter((r) => r.is_confirmed && r.status_id !== null);
  // Primeiro as pendentes, depois as ignoradas (que não entram na contagem da aba)
  const waiting = data.results.filter((r) => !r.is_confirmed || r.status_id === null).sort((a, b) => Number(a.is_confirmed) - Number(b.is_confirmed));
  const counts: Record<TabKey, number> = { registered: registered.length, pending: waiting.filter((r) => !r.is_confirmed).length };
  const guideTitle = TABS.find((t) => t.key === tab)?.guide ?? "";

  function openLink(r: Result) {
    setLinkTo(r.status_id === null ? NONE : String(r.status_id));
    setLinking(r);
  }

  /** Cadastra uma resposta nova ou troca o status de uma cadastrada (vale só para as próximas simulações). */
  async function handleSave(d: Draft) {
    if (!d.partnerId) return void toast.error(RPC_ERRORS.invalid_partner);
    if (!d.description.trim()) return void toast.error(RPC_ERRORS.invalid_description);
    if (d.statusId === NONE) return void toast.error(RPC_ERRORS.invalid_status);
    if (d.alertEnabled && d.alertGroup === NONE) return void toast.error(RPC_ERRORS.invalid_alert_group);
    setSaving(true);
    const alertArgs = {
      p_alert_enabled: d.alertEnabled,
      p_alert_group: d.alertGroup === NONE ? null : d.alertGroup,
      p_alert_action: d.alertAction.trim() || null,
    };
    try {
      const fixed = d.result
        ? await callRpc<number>("update_backoffice_result_partner_type", { p_id: d.result.id, p_status_id: Number(d.statusId), ...alertArgs }, "Erro ao salvar o resultado.")
        : await callRpc<number>("create_backoffice_result_partner_type",
          { p_partner_id: Number(d.partnerId), p_description: d.description.trim(), p_status_id: Number(d.statusId), ...alertArgs }, "Erro ao cadastrar o resultado.");
      toast.success(`${d.result ? "Resultado atualizado" : "Resultado cadastrado"}.${fixedText(fixed)}`);
      setDraft(null);
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleLink(r: Result) {
    if (linkTo === NONE) return void toast.error(RPC_ERRORS.invalid_status);
    setSaving(true);
    try {
      const fixed = await callRpc<number>("update_backoffice_result_partner_type", { p_id: r.id, p_status_id: Number(linkTo) }, "Erro ao associar o status.");
      toast.success(`Resposta associada: ${statusOf(Number(linkTo))?.name ?? ""}.${fixedText(fixed)}`);
      setLinking(null);
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(r: Result) {
    try {
      await callRpc("toggle_backoffice_result_partner_type", { p_id: r.id, p_active: r.is_confirmed }, "Erro ao atualizar.");
      toast.success(r.is_confirmed ? "Resposta de volta em \"Pendentes\"." : "Resposta ignorada.");
      void load();
    } catch (caught: unknown) {
      toast.error((caught as Error).message);
    }
  }

  const statusSelect = (value: string, onChange: (value: string) => void) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Nosso status" className={TRIGGER}><SelectValue /></SelectTrigger>
      <SelectContent className="rounded-none border-border">
        <SelectItem value={NONE} className="rounded-none text-xs">Escolha o status</SelectItem>
        {data.statuses.map((s) => (
          <SelectItem key={s.id} value={String(s.id)} className="rounded-none text-xs">{statusLabel(s)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-header-title">Resultados</h1>
          <p className="text-sm text-muted-foreground">As respostas dos parceiros e o nosso status para cada uma.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setGuideOpen(true)} className={OUTLINE}>
            <ListChecks className="mr-2 h-4 w-4" /> {guideTitle}
          </Button>
          {isAdmin && tab === "registered" && (
            <Button variant="outline" size="sm" onClick={() => setDraft({ partnerId: "", description: "", statusId: NONE, alertEnabled: false, alertGroup: NONE, alertAction: "" })} className={OUTLINE}>
              <Plus className="mr-2 h-4 w-4" /> Novo resultado
            </Button>
          )}
          <Button size="sm" onClick={() => void load()} disabled={loading} className="cta-gradient border-0 rounded-none text-white text-xs">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </div>

      {/* Abas: mesmo desenho da tela Bancos; contador azul só quando há resposta pendente */}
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

      {/* Pendentes: respostas que os parceiros mandaram e ninguém confirmou (as ignoradas ficam no fim) */}
      {tab === "pending" && (
        <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
          <div className="w-full overflow-x-auto pb-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Parceiro</th>
                  <th className="min-w-[240px] px-4 py-2.5">Resposta do parceiro</th>
                  <th className="px-4 py-2.5">Chegou em</th>
                  <th className="px-4 py-2.5">Simulações</th>
                  <th className="px-4 py-2.5">Sugestão</th>
                  <th className="w-[100px] px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {waiting.length === 0 && !loading && (
                  <tr><td colSpan={7} className="p-8 text-center text-xs text-muted-foreground">Nenhuma resposta pendente.</td></tr>
                )}
                {waiting.map((r) => (
                  <tr key={r.id} className={`border-b border-border transition-colors hover:bg-muted ${r.is_confirmed ? "opacity-60" : ""}`}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-foreground">{partnerName(r.partner_id)}</td>
                    <td className="px-4 py-2.5 text-foreground [overflow-wrap:anywhere]">
                      {r.description}
                      {r.alert_enabled && (
                        <span title="Avisa a equipe" className="ml-1.5 inline-flex align-middle text-muted-foreground">
                          <BellRing aria-label="Avisa a equipe" className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{formatDateTime(r.created_at)}</td>
                    <td className="px-4 py-2.5 text-foreground">{r.simulations_count.toLocaleString("pt-BR")}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{statusOf(r.status_id)?.name ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className={`inline-flex items-center rounded-none px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${r.is_confirmed ? "bg-muted text-muted-foreground" : "bg-warning/10 text-warning"}`}>
                        {r.is_confirmed ? "Ignorado" : "Pendente"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {isAdmin && (
                        <div className="flex justify-end gap-1">
                          {!r.is_confirmed && (
                            <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => openLink(r)}>
                              <Link2 className="mr-1 h-3.5 w-3.5" /> Associar
                            </Button>
                          )}
                          {/* Com sugestão não se ignora: a simulação já está com aquele status */}
                          {r.status_id === null && (
                            <Button variant="ghost" size="sm" className={ROW_BUTTON} onClick={() => void handleToggle(r)}>
                              {r.is_confirmed ? <><ToggleRight className="mr-1 h-4 w-4 text-success" /> Voltar</> : <><ToggleLeft className="mr-1 h-4 w-4 text-destructive" /> Ignorar</>}
                            </Button>
                          )}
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

      {tab === "registered" && (
        <div className="flex flex-col overflow-hidden rounded-none border border-border bg-card shadow-xs">
          <div className="w-full overflow-x-auto pb-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="whitespace-nowrap border-b border-border bg-accent text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5">Parceiro</th>
                  <th className="min-w-[240px] px-4 py-2.5">Resposta do parceiro</th>
                  <th className="px-4 py-2.5">Nosso status</th>
                  <th className="px-4 py-2.5">Etapa</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {registered.length === 0 && !loading && (
                  <tr><td colSpan={5} className="p-8 text-center text-xs text-muted-foreground">Nenhum resultado cadastrado.</td></tr>
                )}
                {registered.map((r) => (
                  <tr key={r.id} className="border-b border-border transition-colors hover:bg-muted">
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-foreground">{partnerName(r.partner_id)}</td>
                    <td className="px-4 py-2.5 text-foreground [overflow-wrap:anywhere]">
                      {r.description}
                      {r.alert_enabled && (
                        <span title="Avisa a equipe" className="ml-1.5 inline-flex align-middle text-muted-foreground">
                          <BellRing aria-label="Avisa a equipe" className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className="inline-flex items-center rounded-none bg-accent px-2 py-0.5 text-[10px] font-medium text-foreground">{statusOf(r.status_id)?.name ?? "—"}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{statusOf(r.status_id)?.stage_name ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className={ROW_BUTTON}
                          onClick={() => setDraft({
                            result: r, partnerId: String(r.partner_id), description: r.description, statusId: String(r.status_id),
                            alertEnabled: r.alert_enabled, alertGroup: r.alert_group ?? NONE, alertAction: r.alert_action ?? "",
                          })}
                        >
                          <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Instruções da aba aberta (só leitura) */}
      <FormSheet open={guideOpen} onClose={() => setGuideOpen(false)} section="Configuração" title={guideTitle} description="Passo a passo desta aba.">
        {tab === "registered" && (
          <>
            <FormSheetSection title="1. Resposta do parceiro" icon={<Link2 className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Novo resultado", escolha o parceiro e escreva a resposta exatamente como ele manda, com as mesmas maiúsculas e acentos. Uma resposta que ainda não está aqui entra sozinha em "Pendentes" quando chega.</p>
            </FormSheetSection>
            <FormSheetSection title="2. Nosso status" icon={<CircleCheck className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Escolha o status que a simulação deve receber. A etapa vem junto com ele. Pré-aprovado e Com ofertas saem do campo de aprovação do parceiro: a mensagem não aprova nem reprova uma simulação.</p>
            </FormSheetSection>
            <FormSheetSection title="3. Trocar o status" icon={<Pencil className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Editar". O status novo vale para as próximas simulações; as antigas ficam como estão.</p>
            </FormSheetSection>
            <FormSheetSection title="4. Avisar a equipe" icon={<BellRing className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">No cadastro ou em "Editar", ligue "Avisa a equipe", escolha quem recebe e escreva o que a equipe deve fazer. Quando a resposta chegar, sai um e-mail para o grupo escolhido. A resposta com alerta tem um sino ao lado.</p>
            </FormSheetSection>
          </>
        )}
        {tab === "pending" && (
          <>
            <FormSheetSection title="O que é um pendente" icon={<ListChecks className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">É uma resposta que o parceiro mandou pela primeira vez e que ninguém confirmou. Sai um alerta por e-mail, uma vez por resposta.</p>
            </FormSheetSection>
            <FormSheetSection title="1. Com sugestão" icon={<CircleCheck className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">É uma mensagem. A simulação já foi gravada com o status da coluna "Sugestão". Clique em "Associar" e confirme, ou escolha outro status.</p>
            </FormSheetSection>
            <FormSheetSection title="2. Sem sugestão" icon={<Link2 className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">É um código de status de banco. Ele não conta para o status da simulação até ser associado. Se não souber o que significa, pergunte ao parceiro antes.</p>
            </FormSheetSection>
            <FormSheetSection title="3. Simulações que já chegaram" icon={<RefreshCw className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Ao associar, elas são corrigidas na hora. A simulação que já andou para outro status não muda.</p>
            </FormSheetSection>
            <FormSheetSection title="4. Não interessa" icon={<ToggleLeft className="h-3.5 w-3.5" />}>
              <p className="text-muted-foreground">Clique em "Ignorar" (só para o que não tem sugestão). A resposta sai da contagem e vai para o fim da lista. "Voltar" desfaz.</p>
            </FormSheetSection>
          </>
        )}
      </FormSheet>

      {/* Associar uma resposta que chegou do parceiro */}
      <FormSheet
        open={!!linking}
        onClose={() => setLinking(null)}
        section="Configuração"
        title="Associar resultado"
        description="Escolha o nosso status. As simulações que já chegaram com esta resposta são corrigidas na hora."
        saving={saving}
        submitLabel="Associar"
        submitDisabled={linkTo === NONE}
        onSubmit={() => linking && void handleLink(linking)}
      >
        {linking && (
          <>
            <FormSheetSection title="O que o parceiro mandou" icon={<Link2 className="h-3.5 w-3.5" />}>
              <p className="text-foreground [overflow-wrap:anywhere]">
                {partnerName(linking.partner_id)}: <b className="font-medium">{linking.description}</b>
              </p>
            </FormSheetSection>
            <FormSheetSection title="Nosso status" icon={<CircleCheck className="h-3.5 w-3.5" />}>
              {linking.status_id !== null && (
                <p className="text-[11px] text-muted-foreground">Já vem com a sugestão do sistema. Confirme ou escolha outro.</p>
              )}
              {statusSelect(linkTo, setLinkTo)}
            </FormSheetSection>
          </>
        )}
      </FormSheet>

      {/* Cadastro e edição */}
      <FormSheet
        open={!!draft}
        onClose={() => setDraft(null)}
        section="Configuração"
        title={draft?.result ? "Editar resultado" : "Novo resultado"}
        description="A resposta do parceiro, o nosso status para ela e o alerta."
        saving={saving}
        submitLabel={draft?.result ? "Salvar" : "Cadastrar"}
        onSubmit={() => draft && void handleSave(draft)}
      >
        {draft && (
          <>
            <FormSheetSection title="1. Resposta do parceiro" icon={<Link2 className="h-3.5 w-3.5" />}>
              <div className="space-y-1">
                <Label className="text-xs text-foreground">Parceiro *</Label>
                <Select value={draft.partnerId} disabled={!!draft.result} onValueChange={(v) => setDraft({ ...draft, partnerId: v })}>
                  <SelectTrigger aria-label="Parceiro" className={TRIGGER}><SelectValue placeholder="Escolha o parceiro" /></SelectTrigger>
                  <SelectContent className="rounded-none border-border">
                    {data.partners.map((p) => <SelectItem key={p.id} value={String(p.id)} className="rounded-none text-xs">{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="result-description" className="text-xs text-foreground">Resposta *</Label>
                <Input
                  id="result-description"
                  maxLength={500}
                  value={draft.description}
                  disabled={!!draft.result}
                  placeholder="Ex.: EM_ANALISE"
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className={FIELD}
                />
                <p className="text-[11px] text-muted-foreground">
                  {draft.result
                    ? "O parceiro e a resposta não mudam depois de cadastrados, porque as simulações apontam para eles."
                    : "Exatamente como o parceiro manda, com as mesmas maiúsculas e acentos."}
                </p>
              </div>
            </FormSheetSection>
            <FormSheetSection title="2. Nosso status" icon={<CircleCheck className="h-3.5 w-3.5" />}>
              {statusSelect(draft.statusId, (v) => setDraft({ ...draft, statusId: v }))}
              {draft.result && (
                <>
                  <p className="text-[11px] text-muted-foreground">Vale para as próximas simulações. As antigas ficam como estão.</p>
                  <p className="text-[11px] text-muted-foreground">Alterado em {formatDateTime(draft.result.updated_at)}{draft.result.updated_by ? ` por ${draft.result.updated_by}` : ""}</p>
                </>
              )}
            </FormSheetSection>
            <FormSheetSection title="3. Alerta" icon={<BellRing className="h-3.5 w-3.5" />}>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="result-alert" className="text-xs text-foreground">Avisa a equipe</Label>
                <Switch id="result-alert" checked={draft.alertEnabled} onCheckedChange={(v) => setDraft({ ...draft, alertEnabled: v })} />
              </div>
              {draft.alertEnabled && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs text-foreground">Quem recebe *</Label>
                    <Select value={draft.alertGroup} onValueChange={(v) => setDraft({ ...draft, alertGroup: v })}>
                      <SelectTrigger aria-label="Quem recebe" className={TRIGGER}><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-none border-border">
                        <SelectItem value={NONE} className="rounded-none text-xs">Escolha o grupo</SelectItem>
                        {PARTNER_RESULT_ALERT_GROUPS.map((g) => (
                          <SelectItem key={g} value={g} className="rounded-none text-xs">{ALERT_GROUPS[g].label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {/* O que cada grupo recebe: o mesmo texto da tela Alertas, para escolher antes de salvar */}
                    {PARTNER_RESULT_ALERT_GROUPS.map((g) => (
                      <p key={g} className="text-[11px] text-muted-foreground">
                        <b className="font-medium text-foreground">{ALERT_GROUPS[g].label}:</b> {ALERT_GROUPS[g].description}
                      </p>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="result-alert-action" className="text-xs text-foreground">O que a equipe deve fazer</Label>
                    <Textarea
                      id="result-alert-action"
                      maxLength={500}
                      rows={3}
                      value={draft.alertAction}
                      onChange={(e) => setDraft({ ...draft, alertAction: e.target.value })}
                      className={FIELD}
                    />
                  </div>
                </>
              )}
            </FormSheetSection>
          </>
        )}
      </FormSheet>
    </div>
  );
}
