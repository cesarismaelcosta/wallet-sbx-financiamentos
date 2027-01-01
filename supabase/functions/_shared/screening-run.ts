/**
 * @fileoverview Screening — busca de lotes da Superbid para pré-seleção de financiamento (motor)
 * @path supabase/functions/_shared/screening-run.ts
 *
 * Usado por `screening-daily` (cron e continuação, HMAC) e `screening-run` (itens "Buscar na
 * Superbid" e "Busca completa" do menu).
 *
 * [MODOS] (`screening_runs.mode`)
 * - incremental (botão "Busca incremental"; não roda no cron): só o que mudou.
 *   Lotes novos (listagem por id decrescente; para na primeira página sem lote novo), lotes com a
 *   palavra de financiamento, Habilitados (e com erro) relidos pelo id e encerrados pela data de
 *   fim gravada.
 * - full (completa; cron todo dia às 20h e botão "Busca completa", só admin): relê todos os lotes (maior
 *   valor primeiro), atualizando preço, agente, prazo e financiamento; lote que saiu da listagem
 *   lida inteira (sem erro) vira encerrado ("Encerrado: saiu do site").
 * Mudança de configuração não precisa de busca: o banco recalcula os lotes gravados
 * (`recalculate_screening_search`, chamada pelas funções de cadastro).
 *
 * [POR QUE EM ETAPAS] A Edge Function tem limite de tempo por chamada (~150 s no plano atual).
 * Em 05/12 a busca lia todas as páginas antes de gravar e foi derrubada no meio, sem gravar nada.
 * Agora:
 * - cada página da Superbid (60 lotes) é gravada logo depois de lida, numa chamada só ao banco
 *   (`save_screening_offers`);
 * - o andamento fica na execução (`screening_runs.progress`, via `save_screening_progress`):
 *   busca, fase, página e total de páginas, palavra de financiamento já lida e contagens;
 * - perto de `STEP_BUDGET_MS`, a etapa chama `screening-daily` com `{ run_id }` (assinatura HMAC
 *   com a chave única do cron, `signCronCall` em `_shared/hmac.ts`) e a próxima etapa continua de onde parou;
 * - execução que fica 5 min sem avançar é solta pelo banco (`start_screening_run`).
 *
 * [FLUXO POR BUSCA] (fases em `progress.phase`)
 * 1. keyword: listagem completa com a palavra de financiamento (has_financing_keyword).
 * 1b. recheck (só incremental): Habilitados e Habilitados com erro abertos que não vieram na lista
 *    da palavra (`get_screening_enabled_offers`) → relidos pelo id (situação atual do financiamento).
 * 2. list: completa = todas as páginas (maior valor primeiro); diária = mais novos primeiro, para
 *    na primeira página sem lote novo (`save_screening_offers` conta "new").
 * 3. closed (só completa, e só com a listagem lida inteira: até MAX_PAGES páginas, sem parar
 *    antes): lotes não vistos nesta execução (`get_screening_missing_offers`) → gravados como
 *    encerrados com closed_reason "not_listed", depois de consultados pelo id: o que ainda está
 *    aberto (ex.: a Superbid mudou o tipo) é regravado e segue aberto.
 * [FINANCIAMENTO] (itens A/F, migração 20261206170000) cada lote lido manda a palavra
 * (has_financing_keyword), "Aceita financiamento" (accepts_financing: grupo financiamento,
 * aceitafinanciamento = Sim) e o Código Fipe da Superbid (superbid_fipe_code: codigofipe). O banco
 * decide: ligado (palavra ou Sim) e completo → Habilitado; ligado e incompleto → Habilitado com
 * erro; Habilitado sem os dois → Desligado. A API de ofertas não filtra por aceitafinanciamento
 * (testado em 06/12: o filtro é ignorado), por isso a incremental relê os habilitados pelo id.
 * 4. expire: data de fim vencida (`close_screening_expired_offers`), sem chamar a Superbid:
 *    Pré-selecionado e Fora dos filtros somem da tela; Habilitado vira "Habilitado encerrado".
 * 5. FIPE (depois da última busca, no tempo que sobrou da etapa; até FIPE_BATCH lotes):
 *    pré-selecionados, aprovados e habilitados (20261206200000) ainda sem consulta → `_shared/fipe.ts` (resolveFipe; com Código Fipe da Superbid, por ele) →
 *    `save_screening_offer_fipe`. Pré-selecionado com valor abaixo do % mínimo da FIPE da busca
 *    (`min_fipe_percent`) vai para Fora dos filtros (below_fipe). Falha não derruba a execução; o
 *    que ficar pendente sai na próxima ou no botão "Consultar FIPE" (Edge Function fipe-lookup).
 * Depois disso, fecha a execução (`finish_screening_run`). Busca agendada (cron): e-mail diário
 * sempre, com falha, sem alterações ou com alterações (`queueScreeningDailyEmail`).
 *
 * [API DA SUPERBID] filtro da busca + `statusId:1` (inclui evento privado), `orderBy=price:desc`.
 * A API recusa chamadas em sequência rápida (503): cada página tem até 3 tentativas (espera 2 s
 * e 5 s). Sem resposta, a execução fecha como "failed" com a página que falhou.
 * Sempre a API de produção (os lotes reais), em todos os ambientes do hub.
 *
 * [DADOS] offer_data = card do lote no formato da vitrine (`buildOfferCard` de `offer-query.ts`),
 * com `offer.product_id` (número do produto da Superbid, para o Habilitar ir direto ao Webdesk).
 * Nada de dado pessoal no log: só ids de lote, página e contagens.
 *
 * Funções do banco (todas `security definer`, `search_path` fixo; só o db_edge_worker
 * executa; ninguém tem permissão nas tabelas screening_*, nem a chave secreta). Tabelas: migrações
 * 20261205120000, 20261205170000 (progress, closed_at) e 20261205180000 (screening_runs.mode).
 *
 * -------------------------------------------------------------------------
 * [BANCO] tabela screening_runs (execuções da busca)
 * -------------------------------------------------------------------------
 * create table public.screening_runs (
 *   id uuid not null default gen_random_uuid(),
 *   trigger_type text not null,
 *   mode text not null default 'full'::text,
 *   triggered_by text not null,
 *   search_ids uuid[] not null default '{}'::uuid[],
 *   status text not null default 'running'::text,
 *   started_at timestamptz not null default now(),
 *   finished_at timestamptz,
 *   progress jsonb not null default '{}'::jsonb,
 *   counts jsonb not null default '{}'::jsonb,
 *   error_message text,
 *   created_at timestamptz not null default now(),
 *   updated_at timestamptz not null default now(),
 *   constraint screening_runs_pkey PRIMARY KEY (id),
 *   constraint screening_runs_error_message_check CHECK (((error_message IS NULL) OR (length(error_message) <= 1000))),
 *   constraint screening_runs_mode_check CHECK ((mode = ANY (ARRAY['incremental'::text, 'full'::text]))),
 *   constraint screening_runs_progress_check CHECK ((jsonb_typeof(progress) = 'object'::text)),
 *   constraint screening_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text]))),
 *   constraint screening_runs_trigger_type_check CHECK ((trigger_type = ANY (ARRAY['schedule'::text, 'manual'::text])))
 * );
 *
 * CREATE INDEX idx_screening_runs_created_at_desc ON public.screening_runs USING btree (created_at DESC);
 * CREATE UNIQUE INDEX screening_runs_running_key ON public.screening_runs USING btree ((true)) WHERE (status = 'running'::text);
 * CREATE TRIGGER trg_updated_at_screening_runs BEFORE UPDATE ON public.screening_runs FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
 *
 * alter table public.screening_runs enable row level security;
 * create policy "Sem_Acesso_Direto" on public.screening_runs as restrictive for all to anon, authenticated
 *   using (false)
 *   with check (false);
 *
 * revoke all on table public.screening_runs from public, anon, authenticated, service_role, db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] start_screening_run — migrações 20261205180000 e 20261205390000 (agendada 1x a cada 20 h)
 * -------------------------------------------------------------------------
 * create or replace function public.start_screening_run(
 *   p_trigger_type text,
 *   p_triggered_by text,
 *   p_search_ids uuid[] default '{}',
 *   p_mode text default 'full'
 * )
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_search_ids uuid[] := coalesce(p_search_ids, '{}');
 *   v_run_id uuid;
 *   v_running record;
 * begin
 *   if p_trigger_type is null or p_trigger_type not in ('schedule', 'manual') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_trigger_type');
 *   end if;
 *   if p_mode is null or p_mode not in ('incremental', 'full') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_mode');
 *   end if;
 *   if p_trigger_type = 'schedule' and p_triggered_by is distinct from 'system' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
 *   end if;
 *   if p_trigger_type = 'manual'
 *      and (p_triggered_by is null or p_triggered_by !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_triggered_by) > 200) then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
 *   end if;
 *   if cardinality(v_search_ids) > 20 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_search_ids');
 *   end if;
 *   -- Busca pedida tem que existir e estar ativa
 *   if cardinality(v_search_ids) > 0 and exists (
 *     select 1 from unnest(v_search_ids) as s(id)
 *     where not exists (select 1 from public.screening_searches ss where ss.id = s.id and ss.is_active)
 *   ) then
 *     return jsonb_build_object('ok', false, 'error', 'search_not_active');
 *   end if;
 *   if cardinality(v_search_ids) = 0 and not exists (select 1 from public.screening_searches where is_active) then
 *     return jsonb_build_object('ok', false, 'error', 'no_active_search');
 *   end if;
 *
 *   -- Agendada: no máximo uma (rodando ou concluída) a cada 20 h; repetição da chamada não roda de novo
 *   if p_trigger_type = 'schedule' and exists (
 *     select 1 from public.screening_runs r
 *      where r.trigger_type = 'schedule'
 *        and r.status in ('running', 'success')
 *        and r.started_at > now() - interval '20 hours'
 *   ) then
 *     return jsonb_build_object('ok', false, 'error', 'scheduled_already_ran');
 *   end if;
 *
 *   -- Libera a execução presa: 5 min sem avançar (cada página gravada atualiza updated_at)
 *   update public.screening_runs
 *      set status = 'failed', finished_at = now(),
 *          error_message = 'Execução interrompida: ficou 5 minutos sem avançar.'
 *    where status = 'running' and updated_at < now() - interval '5 minutes';
 *
 *   begin
 *     insert into public.screening_runs (trigger_type, triggered_by, search_ids, mode)
 *     values (p_trigger_type, p_triggered_by, v_search_ids, p_mode)
 *     returning id into v_run_id;
 *   exception when unique_violation then
 *     select id, started_at, triggered_by into v_running
 *       from public.screening_runs where status = 'running' limit 1;
 *     return jsonb_build_object('ok', false, 'error', 'run_in_progress',
 *                               'running_since', v_running.started_at,
 *                               'running_triggered_by', v_running.triggered_by);
 *   end;
 *
 *   return jsonb_build_object('ok', true, 'run_id', v_run_id);
 * end;
 * $$;
 * revoke execute on function public.start_screening_run(text, text, uuid[], text) from public, anon, authenticated, service_role;
 * grant execute on function public.start_screening_run(text, text, uuid[], text) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_run_config — migração 20261205300000
 * -------------------------------------------------------------------------
 * create or replace function public.get_screening_run_config(p_run_id uuid)
 * returns jsonb
 * language plpgsql
 * stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_run public.screening_runs%rowtype;
 * begin
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *
 *   return jsonb_build_object(
 *     'ok', true,
 *     'run_id', v_run.id,
 *     'trigger_type', v_run.trigger_type,
 *     'mode', v_run.mode,
 *     'started_at', v_run.started_at,
 *     'progress', v_run.progress,
 *     'searches', coalesce((
 *       select jsonb_agg(jsonb_build_object(
 *         'id', s.id,
 *         'search_key', s.search_key,
 *         'name', s.name,
 *         'offer_filter', s.offer_filter,
 *         -- Palavra de financiamento da rota (orchestrator_configs.offer_query_keyword, home_key = search_key)
 *         'financing_keyword', (select min(oc.offer_query_keyword) from public.orchestrator_configs oc where oc.home_key = s.search_key and nullif(btrim(oc.offer_query_keyword), '') is not null),
 *         'max_age_years', s.max_age_years,
 *         'allowed_subcategory_ids', to_jsonb(s.allowed_subcategory_ids),
 *         'alert_terms', to_jsonb(s.alert_terms),
 *         'max_capital_distance_km', s.max_capital_distance_km,
 *         'manager_ids', coalesce((
 *           select jsonb_agg(m.manager_id order by m.manager_id)
 *           from public.screening_managers m where m.search_id = s.id and m.is_active), '[]'::jsonb),
 *         'blocked_seller_ids', coalesce((
 *           select jsonb_agg(b.seller_id order by b.seller_id)
 *           from public.screening_blocked_sellers b where b.search_id = s.id and b.is_active), '[]'::jsonb)
 *       ) order by s.search_key)
 *       from public.screening_searches s
 *       where s.is_active
 *         and (cardinality(v_run.search_ids) = 0 or s.id = any (v_run.search_ids))
 *     ), '[]'::jsonb)
 *   );
 * end;
 * $$;
 * revoke execute on function public.get_screening_run_config(uuid) from public, anon, authenticated, service_role;
 * grant execute on function public.get_screening_run_config(uuid) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_offers — migração 20261205180000 (na 20261206170000 conta enabled_error)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.save_screening_offers(p_run_id uuid, p_search_id uuid, p_offers jsonb)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_item jsonb;
 *   v_result jsonb;
 *   v_counts jsonb := jsonb_build_object('saved', 0, 'new', 0, 'preselected', 0, 'excluded', 0, 'enabled', 0, 'enabled_error', 0,
 *                                        'disabled', 0, 'reopened', 0, 'hidden', 0, 'errors', 0);
 *   v_key text;
 * begin
 *   if p_offers is null or jsonb_typeof(p_offers) <> 'array' or jsonb_array_length(p_offers) > 200 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offers');
 *   end if;
 *   for v_item in select value from jsonb_array_elements(p_offers) loop
 *     v_result := public.save_screening_offer(p_run_id, p_search_id, v_item);
 *     if coalesce((v_result->>'ok')::boolean, false) is false then
 *       if v_result->>'error' in ('run_not_running', 'search_not_in_run') then
 *         return jsonb_build_object('ok', false, 'error', v_result->>'error');
 *       end if;
 *       v_counts := jsonb_set(v_counts, '{errors}', to_jsonb((v_counts->>'errors')::int + 1));
 *       continue;
 *     end if;
 *     v_counts := jsonb_set(v_counts, '{saved}', to_jsonb((v_counts->>'saved')::int + 1));
 *     if coalesce((v_result->>'is_new')::boolean, false) then
 *       v_counts := jsonb_set(v_counts, '{new}', to_jsonb((v_counts->>'new')::int + 1));
 *     end if;
 *     v_key := case v_result->>'operation'
 *                when 'PRESELECT' then 'preselected' when 'EXCLUDE' then 'excluded' when 'ENABLE' then case when v_result->>'status' = 'enabled_error' then 'enabled_error' else 'enabled' end
 *                when 'DISABLE' then 'disabled' when 'REOPEN' then 'reopened' end;
 *     if v_key is not null then
 *       v_counts := jsonb_set(v_counts, array[v_key], to_jsonb((v_counts->>v_key)::int + 1));
 *     end if;
 *     if coalesce((v_result->>'hidden')::boolean, false) then
 *       v_counts := jsonb_set(v_counts, '{hidden}', to_jsonb((v_counts->>'hidden')::int + 1));
 *     end if;
 *   end loop;
 *   return jsonb_build_object('ok', true, 'counts', v_counts);
 * end;
 * $function$;
 * revoke execute on function public.save_screening_offers(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
 * grant execute on function public.save_screening_offers(uuid, uuid, jsonb) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_offer (texto inteiro abaixo, igual ao do banco):
 *   lote que vem aberto em outra busca passa para ela e, se estava encerrado, reabre.
 * -------------------------------------------------------------------------
 * create or replace function public.save_screening_offer(p_run_id uuid, p_search_id uuid, p_offer jsonb)
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $function$
 * declare
 *   v_run public.screening_runs%rowtype;
 *   v_search public.screening_searches%rowtype;
 *   v_old public.screening_offers%rowtype;
 *   v_exists boolean;
 *   v_offer_id bigint;
 *   v_manager_id bigint;
 *   v_seller_id text;
 *   v_subcategory_id integer;
 *   v_manufacture_year integer;
 *   v_model_year integer;
 *   v_city text;
 *   v_state text;
 *   v_is_private boolean;
 *   v_has_keyword boolean;
 *   v_is_closed boolean;
 *   v_data_complete boolean;
 *   v_reasons text[] := '{}';
 *   v_alerts jsonb;
 *   v_distance numeric;
 *   v_city_found boolean := false;
 *   v_status text;
 *   v_operation text;
 *   v_hide boolean := false;
 *   v_id uuid;
 *   v_text text;
 *   v_terms jsonb;
 *   v_accepts boolean;
 *   v_fipe_code text;
 *   v_on boolean;
 *   v_target text;
 *   v_missing text[] := '{}';
 *   v_fin jsonb;
 *   v_closed_reason text;
 * begin
 *   -- Execução e busca
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   select * into v_search from public.screening_searches where id = p_search_id;
 *   if not found or not v_search.is_active
 *      or (cardinality(v_run.search_ids) > 0 and not (p_search_id = any (v_run.search_ids))) then
 *     return jsonb_build_object('ok', false, 'error', 'search_not_in_run');
 *   end if;
 *
 *   -- Entrada
 *   if p_offer is null or jsonb_typeof(p_offer) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   begin
 *     v_offer_id := (p_offer->>'offer_id')::bigint;
 *     v_manager_id := nullif(p_offer->>'manager_id', '')::bigint;
 *     v_subcategory_id := nullif(p_offer->>'subcategory_id', '')::integer;
 *     v_manufacture_year := nullif(p_offer->>'manufacture_year', '')::integer;
 *     v_model_year := nullif(p_offer->>'model_year', '')::integer;
 *     v_is_private := coalesce((p_offer->>'is_private_event')::boolean, false);
 *     v_has_keyword := coalesce((p_offer->>'has_financing_keyword')::boolean, false);
 *     v_is_closed := coalesce((p_offer->>'is_closed')::boolean, false);
 *     v_data_complete := coalesce((p_offer->>'data_complete')::boolean, false);
 *     v_accepts := coalesce((p_offer->>'accepts_financing')::boolean, false);
 *   exception when others then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end;
 *   if v_offer_id is null or v_offer_id <= 0 then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   if p_offer ? 'offer_data' and jsonb_typeof(p_offer->'offer_data') <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   if p_offer ? 'alerts' and jsonb_typeof(p_offer->'alerts') <> 'array' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_offer');
 *   end if;
 *   v_seller_id := nullif(btrim(p_offer->>'seller_id'), '');
 *   v_city := nullif(btrim(p_offer->>'city'), '');
 *   v_state := upper(nullif(btrim(p_offer->>'state'), ''));
 *   if v_state is not null and v_state !~ '^[A-Z]{2}$' then
 *     v_state := null;
 *   end if;
 *
 *   select * into v_old from public.screening_offers where offer_id = v_offer_id;
 *   v_exists := found;
 *   -- O lote é de uma busca só. Veio aberto em outra: a Superbid mudou o tipo dele, e ele passa para ela
 *   if v_exists and v_old.search_id <> p_search_id and v_is_closed then
 *     return jsonb_build_object('ok', true, 'skipped', 'other_search', 'status', v_old.status);
 *   end if;
 *   -- Lote conhecido: campo que não veio (ex.: lote encerrado, fora da listagem) fica com o valor gravado
 *   if v_exists then
 *     if not (p_offer ? 'manager_id') then v_manager_id := v_old.manager_id; end if;
 *     if not (p_offer ? 'seller_id') then v_seller_id := v_old.seller_id; end if;
 *     if not (p_offer ? 'subcategory_id') then v_subcategory_id := v_old.subcategory_id; end if;
 *     if not (p_offer ? 'manufacture_year') then v_manufacture_year := v_old.manufacture_year; end if;
 *     if not (p_offer ? 'model_year') then v_model_year := v_old.model_year; end if;
 *     if not (p_offer ? 'is_private_event') then v_is_private := v_old.is_private_event; end if;
 *     v_city := coalesce(v_city, v_old.city);
 *     v_state := coalesce(v_state, v_old.state);
 *   end if;
 *
 *   -- Motivos de exclusão (pela configuração da busca; mesma regra do recálculo)
 *   -- Sem ano na ficha: tira do título
 *   if v_manufacture_year is null then
 *     declare
 *       v_years integer[] := public.screening_years_from_title(
 *         coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description'));
 *     begin
 *       v_manufacture_year := v_years[1];
 *       v_model_year := coalesce(v_model_year, v_years[2]);
 *     end;
 *   end if;
 *
 *   -- Texto para os termos: título (offer_data) + descrição; sem eles na entrada, os já gravados
 *   v_text := coalesce(p_offer->'offer_data'->'offer'->>'offer_description', v_old.offer_data->'offer'->>'offer_description', '')
 *             || ' | ' || coalesce(p_offer->>'description', v_old.description, '');
 *   v_reasons := public.get_screening_exclusion_reasons(p_search_id, v_manager_id, v_seller_id,
 *                                                       v_manufacture_year, v_model_year, v_subcategory_id, v_text,
 *                                                       coalesce(nullif(p_offer->>'offer_value', '')::numeric, v_old.offer_value), v_old.fipe_value,
 *                                                       coalesce(p_offer->'offer_data'->'channel', v_old.offer_data->'channel'));
 *
 *   -- Cidade (sem o " - UF" que a Superbid acrescenta), UF (deduzida pelo nome se vier vazia e o nome
 *   -- for único no país) e distância até a capital da UF: locate_screening_city
 *   select l.city, l.state, l.capital_distance_km, l.found
 *     into v_city, v_state, v_distance, v_city_found
 *     from public.locate_screening_city(v_city, v_state) l;
 *
 *   -- Alertas: os da Edge Function (sem os tipos que o banco calcula) + os do banco
 *   select coalesce(jsonb_agg(a), '[]'::jsonb) into v_alerts
 *     from jsonb_array_elements(coalesce(p_offer->'alerts', '[]'::jsonb)) a
 *    where jsonb_typeof(a) = 'object'
 *      and coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term');
 *   if v_is_private then
 *     v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'private_event'));
 *   end if;
 *   if not v_city_found then
 *     v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'city_not_found'));
 *   elsif v_search.max_capital_distance_km is not null and v_distance > v_search.max_capital_distance_km then
 *     v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'capital_distance', 'value', v_distance));
 *   end if;
 *   -- Termos achados no título/descrição: os que tiram da lista (excluded_term) e os de alerta (term)
 *   v_terms := public.screening_term_matches(v_search.exclusion_terms, v_text, 'excluded_term')
 *           || public.screening_term_matches(v_search.alert_terms, v_text, 'term');
 *   v_alerts := v_alerts || v_terms;
 *   -- Busca com idade máxima e lote sem ano de fabricação: entra, com alerta
 *   if v_search.max_age_years is not null and v_manufacture_year is null then
 *     v_alerts := v_alerts || jsonb_build_array(jsonb_build_object('type', 'year_missing'));
 *   end if;
 *
 *   -- Financiamento (A/F): ligado = palavra ou "Aceita financiamento" = Sim; completo = palavra + Sim
 *   -- + Código Fipe (só nas buscas com tabela FIPE). Ligado e incompleto = Habilitado com erro.
 *   v_fipe_code := nullif(btrim(coalesce(p_offer->>'superbid_fipe_code', '')), '');
 *   v_closed_reason := left(nullif(btrim(coalesce(p_offer->>'closed_reason', '')), ''), 50);
 *   v_on := v_has_keyword or v_accepts;
 *   if not v_has_keyword then v_missing := array_append(v_missing, 'keyword'); end if;
 *   if not v_accepts then v_missing := array_append(v_missing, 'accepts'); end if;
 *   if v_search.fipe_vehicle_type is not null and v_fipe_code is null then
 *     v_missing := array_append(v_missing, 'fipe_code');
 *   end if;
 *   v_target := case when cardinality(v_missing) = 0 then 'enabled' else 'enabled_error' end;
 *   -- Motor antigo (sem accepts_financing): só a palavra, sem "Habilitado com erro"
 *   if not (p_offer ? 'accepts_financing') then
 *     v_on := v_has_keyword;
 *     v_target := 'enabled';
 *     v_missing := '{}';
 *   end if;
 *   -- Lote lido na listagem (com os campos de financiamento): guarda em offer_data.financing
 *   if p_offer ? 'accepts_financing' then
 *     v_fin := jsonb_build_object('keyword', v_has_keyword, 'accepts', v_accepts, 'fipe_code', v_fipe_code,
 *                                'missing', to_jsonb(v_missing), 'read_at', now());
 *   end if;
 *
 *   -- Situação
 *   if not v_exists then
 *     if v_on then v_status := v_target; v_operation := 'ENABLE';
 *     elsif cardinality(v_reasons) > 0 then v_status := 'excluded'; v_operation := 'EXCLUDE';
 *     else v_status := 'preselected'; v_operation := 'PRESELECT';
 *     end if;
 *   else
 *     v_status := v_old.status;
 *     if v_on and v_old.status is distinct from v_target then
 *       v_status := v_target; v_operation := 'ENABLE';
 *     elsif not v_on and v_old.status in ('enabled', 'enabled_error') then
 *       v_status := 'disabled'; v_operation := 'DISABLE';
 *     elsif v_old.status = 'preselected' and cardinality(v_reasons) > 0 then
 *       v_status := 'excluded'; v_operation := 'EXCLUDE';
 *     elsif v_old.status = 'excluded' and cardinality(v_reasons) = 0 then
 *       v_status := 'preselected'; v_operation := 'REOPEN';
 *     end if;
 *   end if;
 *   -- Lote encerrado (conferido pelo id): não muda de situação (sem a listagem, a palavra de
 *   -- financiamento não vem; um Habilitado vira "Habilitado encerrado" pelo closed_at)
 *   if v_is_closed and v_exists then
 *     v_status := v_old.status;
 *     v_operation := null;
 *   end if;
 *   -- Encerrado sem avaliação: some da tela (o HIDE vem depois da mudança de situação, se houver)
 *   if v_is_closed and v_status in ('preselected', 'excluded')
 *      and (not v_exists or v_old.hidden_at is null) then
 *     v_hide := true;
 *   end if;
 *
 *   if not v_exists then
 *     insert into public.screening_offers (
 *       search_id, offer_id, event_id, event_description, is_private_event, manager_id, manager_name,
 *       seller_id, seller_name, subcategory_id, subcategory_name, manufacture_year, model_year,
 *       offer_value, city, state, capital_distance_km, end_date, offer_data, description, alerts,
 *       data_complete, fetched_at, status, exclusion_reasons, enabled_at, hidden_at, closed_at, visits, matched_terms, mileage_km
 *     ) values (
 *       p_search_id, v_offer_id, nullif(p_offer->>'event_id', '')::bigint, left(p_offer->>'event_description', 500),
 *       v_is_private, v_manager_id, left(p_offer->>'manager_name', 200),
 *       v_seller_id, left(p_offer->>'seller_name', 200), v_subcategory_id, left(p_offer->>'subcategory_name', 200),
 *       v_manufacture_year, v_model_year, nullif(p_offer->>'offer_value', '')::numeric(14, 2),
 *       left(v_city, 120), v_state, v_distance, nullif(p_offer->>'end_date', '')::timestamptz,
 *       coalesce(p_offer->'offer_data', '{}'::jsonb) || case when v_fin is null then '{}'::jsonb else jsonb_build_object('financing', v_fin) end,
 *       p_offer->>'description', v_alerts,
 *       v_data_complete, case when v_data_complete then now() end,
 *       v_status, case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end,
 *       case when v_operation = 'ENABLE' then now() end, case when v_hide then now() end,
 *       case when v_is_closed then now() end, nullif(p_offer->>'visits', '')::integer,
 *       public.screening_matched_terms(v_terms),
 *       public.screening_mileage_from_text(v_text)
 *     )
 *     returning id into v_id;
 *   else
 *     v_id := v_old.id;
 *     update public.screening_offers set
 *       search_id = p_search_id,
 *       event_id = coalesce(nullif(p_offer->>'event_id', '')::bigint, event_id),
 *       event_description = coalesce(left(p_offer->>'event_description', 500), event_description),
 *       is_private_event = v_is_private,
 *       manager_id = v_manager_id,
 *       manager_name = coalesce(left(p_offer->>'manager_name', 200), manager_name),
 *       seller_id = v_seller_id,
 *       seller_name = coalesce(left(p_offer->>'seller_name', 200), seller_name),
 *       subcategory_id = v_subcategory_id,
 *       subcategory_name = coalesce(left(p_offer->>'subcategory_name', 200), subcategory_name),
 *       manufacture_year = v_manufacture_year,
 *       model_year = v_model_year,
 *       offer_value = coalesce(nullif(p_offer->>'offer_value', '')::numeric(14, 2), offer_value),
 *       visits = coalesce(nullif(p_offer->>'visits', '')::integer, visits),
 *       matched_terms = public.screening_matched_terms(v_terms),
 *       mileage_km = coalesce(public.screening_mileage_from_text(v_text), mileage_km),
 *       city = coalesce(left(v_city, 120), city),
 *       state = coalesce(v_state, state),
 *       capital_distance_km = case when v_city_found then v_distance else capital_distance_km end,
 *       end_date = coalesce(nullif(p_offer->>'end_date', '')::timestamptz, end_date),
 *       -- Oferta completa e descrição: só troca quando vierem (a Edge Function pula a busca completa
 *       -- de lote já completo e atualizado)
 *       offer_data = (case when p_offer ? 'offer_data' then p_offer->'offer_data' else offer_data end)
 *                    || case when coalesce(v_fin, offer_data->'financing') is null then '{}'::jsonb
 *                         else jsonb_build_object('financing', coalesce(v_fin, offer_data->'financing')) end,
 *       description = case when p_offer ? 'description' then p_offer->>'description' else description end,
 *       -- Sem alertas na entrada: mantém os da Edge Function já gravados e refaz os do banco
 *       alerts = case when p_offer ? 'alerts' then v_alerts
 *                     else (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(alerts) a
 *                           where coalesce(a->>'type', '') not in ('private_event', 'capital_distance', 'city_not_found', 'year_missing', 'term', 'excluded_term'))
 *                          || v_alerts end,
 *       data_complete = data_complete or v_data_complete,
 *       fetched_at = case when v_data_complete then now() else fetched_at end,
 *       status = v_status,
 *       exclusion_reasons = case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end,
 *       enabled_at = case when v_operation = 'ENABLE' then now() else enabled_at end,
 *       hidden_at = case when v_hide then now() else hidden_at end,
 *       closed_at = case when v_is_closed then coalesce(closed_at, now()) else null end,
 *       last_seen_at = case when v_is_closed then last_seen_at else now() end
 *     where id = v_id;
 *   end if;
 *
 *   -- Histórico
 *   if v_operation is not null then
 *     insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *     values (v_id, v_operation, case when v_exists then v_old.status end, v_status, 'system',
 *             jsonb_build_object('run_id', p_run_id)
 *             || case when v_status = 'excluded' then jsonb_build_object('exclusion_reasons', to_jsonb(v_reasons))
 *                     else '{}'::jsonb end
 *             || case when v_status = 'enabled_error' then jsonb_build_object('missing', to_jsonb(v_missing))
 *                     else '{}'::jsonb end);
 *   end if;
 *   if v_hide then
 *     insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *     values (v_id, 'HIDE', v_status, v_status, 'system',
 *             jsonb_build_object('run_id', p_run_id) || case when v_closed_reason is null then '{}'::jsonb
 *                     else jsonb_build_object('reason', v_closed_reason) end);
 *   end if;
 *   -- Encerrado sem sumir da tela (Habilitado, Aprovado, Retirado...): registro CLOSE com o motivo
 *   if v_is_closed and v_exists and v_old.closed_at is null and not v_hide and v_closed_reason is not null then
 *     insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *     values (v_id, 'CLOSE', v_status, v_status, 'system', jsonb_build_object('run_id', p_run_id, 'reason', v_closed_reason));
 *   end if;
 *
 *   return jsonb_build_object('ok', true, 'status', v_status, 'operation', v_operation, 'hidden', v_hide,
 *                             'is_new', not v_exists,
 *                             'exclusion_reasons', to_jsonb(case when v_status in ('excluded', 'enabled', 'enabled_error') then v_reasons else '{}' end));
 * end;
 * $function$;
 * revoke execute on function public.save_screening_offer(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
 * grant execute on function public.save_screening_offer(uuid, uuid, jsonb) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_exclusion_reasons — migração 20261205280000; na 20261206110000 ganha o 9º
 *   argumento p_fipe_value numeric (motivo below_fipe: offer_value < p_fipe_value × min_fipe_percent / 100);
 *   o 10º, p_channel jsonb, é o canal do evento (motivo channel_not_allowed)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_exclusion_reasons(p_search_id uuid, p_manager_id bigint, p_seller_id text, p_manufacture_year integer, p_model_year integer, p_subcategory_id integer, p_text text DEFAULT NULL::text, p_offer_value numeric DEFAULT NULL::numeric, p_fipe_value numeric DEFAULT NULL::numeric, p_channel jsonb DEFAULT NULL::jsonb)
 *  RETURNS text[]
 *  LANGUAGE plpgsql
 *  STABLE
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_search public.screening_searches%rowtype;
 *   v_reasons text[] := '{}';
 *   v_laudo jsonb;
 * begin
 *   select * into v_search from public.screening_searches where id = p_search_id;
 *   if p_manager_id is null or not exists (
 *     select 1 from public.screening_managers
 *     where search_id = p_search_id and manager_id = p_manager_id and is_active) then
 *     v_reasons := v_reasons || 'manager_not_allowed'::text;
 *   end if;
 *   if p_seller_id is not null and exists (
 *     select 1 from public.screening_blocked_sellers
 *     where search_id = p_search_id and seller_id = p_seller_id and is_active) then
 *     v_reasons := v_reasons || 'seller_blocked'::text;
 *   end if;
 *   -- Idade: ano corrente - ano de fabricação; sem ano de fabricação não exclui (vira alerta)
 *   if v_search.max_age_years is not null and p_manufacture_year is not null
 *      and extract(year from (now() at time zone 'America/Sao_Paulo'))::integer - p_manufacture_year > v_search.max_age_years then
 *     v_reasons := v_reasons || 'above_max_age'::text;
 *   end if;
 *   if cardinality(v_search.allowed_subcategory_ids) > 0
 *      and (p_subcategory_id is null or not (p_subcategory_id = any (v_search.allowed_subcategory_ids))) then
 *     v_reasons := v_reasons || 'subcategory_not_allowed'::text;
 *   end if;
 *   -- Canal do evento: sem canal = opção da busca; com canal fora dos permitidos (lista vazia = qualquer) = retira.
 *   -- Sem a informação (lote gravado antes do campo): não retira.
 *   if jsonb_typeof(p_channel->'ids') = 'array' then
 *     if jsonb_array_length(p_channel->'ids') = 0 then
 *       if not v_search.allow_no_channel then
 *         v_reasons := v_reasons || 'channel_not_allowed'::text;
 *       end if;
 *     elsif cardinality(v_search.allowed_channel_ids) > 0 and not exists (
 *       select 1 from jsonb_array_elements_text(p_channel->'ids') c
 *        where c ~ '^\d+$' and c::integer = any (v_search.allowed_channel_ids)) then
 *       v_reasons := v_reasons || 'channel_not_allowed'::text;
 *     end if;
 *   end if;
 *   -- Termo que tira da lista no título ou na descrição
 *   if cardinality(v_search.exclusion_terms) > 0
 *      and jsonb_array_length(public.screening_term_matches(v_search.exclusion_terms, p_text, 'excluded_term')) > 0 then
 *     v_reasons := v_reasons || 'term_found'::text;
 *   end if;
 *   -- Quilometragem acima do máximo (pelo texto; sem km informada não exclui)
 *   if v_search.max_mileage_km is not null
 *      and coalesce(public.screening_mileage_from_text(p_text), 0) > v_search.max_mileage_km then
 *     v_reasons := v_reasons || 'above_max_mileage'::text;
 *   end if;
 *   -- Valor (lance atual/venda) abaixo do mínimo
 *   if v_search.min_offer_value is not null and p_offer_value is not null and p_offer_value < v_search.min_offer_value then
 *     v_reasons := v_reasons || 'below_min_value'::text;
 *   end if;
 *   -- Valor muito abaixo da FIPE (provável sinistro/destruído); sem FIPE não exclui
 *   if v_search.min_fipe_percent is not null and p_offer_value is not null and coalesce(p_fipe_value, 0) > 0
 *      and p_offer_value < p_fipe_value * v_search.min_fipe_percent / 100 then
 *     v_reasons := v_reasons || 'below_fipe'::text;
 *   end if;
 *   -- Laudo: itens avariados acima do máximo e motor ruim
 *   if v_search.max_damaged_items is not null or v_search.exclude_bad_engine then
 *     v_laudo := public.screening_laudo(p_text);
 *     if v_search.max_damaged_items is not null and (v_laudo->>'damaged_items')::integer > v_search.max_damaged_items then
 *       v_reasons := v_reasons || 'damaged_items'::text;
 *     end if;
 *     if v_search.exclude_bad_engine and (v_laudo->>'engine_bad')::boolean then
 *       v_reasons := v_reasons || 'bad_engine'::text;
 *     end if;
 *   end if;
 *   return v_reasons;
 * end;
 * $function$;
 * revoke execute on function public.get_screening_exclusion_reasons(uuid, bigint, text, integer, integer, integer, text, numeric, numeric, jsonb) from public, anon, authenticated, service_role;
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_progress — migração 20261205170000
 * -------------------------------------------------------------------------
 * create or replace function public.save_screening_progress(p_run_id uuid, p_progress jsonb, p_counts jsonb)
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * begin
 *   if p_progress is null or jsonb_typeof(p_progress) <> 'object'
 *      or p_counts is null or jsonb_typeof(p_counts) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_progress');
 *   end if;
 *   update public.screening_runs set progress = p_progress, counts = p_counts
 *    where id = p_run_id and status = 'running';
 *   if not found then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   return jsonb_build_object('ok', true);
 * end;
 * $$;
 * revoke execute on function public.save_screening_progress(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
 * grant execute on function public.save_screening_progress(uuid, jsonb, jsonb) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_missing_offers — migração 20261205170000
 * -------------------------------------------------------------------------
 * create or replace function public.get_screening_missing_offers(p_run_id uuid, p_search_id uuid, p_limit integer default 100)
 * returns jsonb
 * language plpgsql
 * stable security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_run public.screening_runs%rowtype;
 * begin
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   return jsonb_build_object('ok', true, 'offer_ids', coalesce((
 *     select jsonb_agg(o.offer_id order by o.last_seen_at)
 *       from (select offer_id, last_seen_at from public.screening_offers
 *              where search_id = p_search_id and hidden_at is null and closed_at is null
 *                and last_seen_at < v_run.started_at
 *              order by last_seen_at
 *              limit least(greatest(coalesce(p_limit, 100), 1), 500)) o), '[]'::jsonb));
 * end;
 * $$;
 * revoke execute on function public.get_screening_missing_offers(uuid, uuid, integer) from public, anon, authenticated, service_role;
 * grant execute on function public.get_screening_missing_offers(uuid, uuid, integer) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] disable_screening_missing_keyword — migração 20261205180000 (sem uso desde a
 *   20261206170000: perder a palavra não desliga sozinho; o lote é relido e o banco decide)
 * -------------------------------------------------------------------------
 * create or replace function public.disable_screening_missing_keyword(p_run_id uuid, p_search_id uuid, p_offer_ids bigint[])
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_run public.screening_runs%rowtype;
 *   v_offer record;
 *   v_count integer := 0;
 * begin
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   for v_offer in
 *     select id from public.screening_offers
 *      where search_id = p_search_id and status = 'enabled' and closed_at is null
 *        and not (offer_id = any (coalesce(p_offer_ids, '{}')))
 *      for update
 *   loop
 *     update public.screening_offers set status = 'disabled' where id = v_offer.id;
 *     insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *     values (v_offer.id, 'DISABLE', 'enabled', 'disabled', 'system',
 *             jsonb_build_object('run_id', p_run_id, 'reason', 'financing_keyword_removed'));
 *     v_count := v_count + 1;
 *   end loop;
 *   return jsonb_build_object('ok', true, 'disabled', v_count);
 * end;
 * $$;
 * revoke execute on function public.disable_screening_missing_keyword(uuid, uuid, bigint[]) from public, anon, authenticated, service_role;
 * grant execute on function public.disable_screening_missing_keyword(uuid, uuid, bigint[]) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] close_screening_expired_offers — migração 20261205180000
 * -------------------------------------------------------------------------
 * create or replace function public.close_screening_expired_offers(p_run_id uuid, p_search_id uuid)
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * declare
 *   v_run public.screening_runs%rowtype;
 *   v_offer record;
 *   v_closed integer := 0;
 *   v_hidden integer := 0;
 * begin
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   for v_offer in
 *     select id, status, hidden_at from public.screening_offers
 *      where search_id = p_search_id and closed_at is null and end_date < now()
 *      for update
 *   loop
 *     if v_offer.status in ('preselected', 'excluded') and v_offer.hidden_at is null then
 *       update public.screening_offers set closed_at = now(), hidden_at = now() where id = v_offer.id;
 *       insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *       values (v_offer.id, 'HIDE', v_offer.status, v_offer.status, 'system',
 *               jsonb_build_object('run_id', p_run_id, 'reason', 'end_date_passed'));
 *       v_hidden := v_hidden + 1;
 *     else
 *       update public.screening_offers set closed_at = now() where id = v_offer.id;
 *     end if;
 *     v_closed := v_closed + 1;
 *   end loop;
 *   return jsonb_build_object('ok', true, 'closed', v_closed, 'hidden', v_hidden);
 * end;
 * $$;
 * revoke execute on function public.close_screening_expired_offers(uuid, uuid) from public, anon, authenticated, service_role;
 * grant execute on function public.close_screening_expired_offers(uuid, uuid) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_daily_digest — migração 20261205370000 (SQL em screening-email.ts;
 *   chamada depois da busca agendada concluída)
 * -------------------------------------------------------------------------
 * [BANCO] finish_screening_run — migração 20261205150000
 * -------------------------------------------------------------------------
 * create or replace function public.finish_screening_run(
 *   p_run_id uuid,
 *   p_status text,
 *   p_counts jsonb default '{}'::jsonb,
 *   p_error_message text default null
 * )
 * returns jsonb
 * language plpgsql
 * volatile security definer
 * set search_path to 'public', 'pg_temp'
 * as $$
 * begin
 *   if p_status is null or p_status not in ('success', 'failed') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_status');
 *   end if;
 *   if p_counts is not null and jsonb_typeof(p_counts) <> 'object' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_counts');
 *   end if;
 *   update public.screening_runs
 *      set status = p_status, finished_at = now(), counts = coalesce(p_counts, '{}'::jsonb),
 *          error_message = left(p_error_message, 1000)
 *    where id = p_run_id and status = 'running';
 *   if not found then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   return jsonb_build_object('ok', true);
 * end;
 * $$;
 * revoke execute on function public.finish_screening_run(uuid, text, jsonb, text) from public, anon, authenticated, service_role;
 * grant execute on function public.finish_screening_run(uuid, text, jsonb, text) to db_edge_worker;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_fipe_targets(p_ids uuid[], p_limit int) e
 *   save_screening_offer_fipe(p_screening_offer_id uuid, p_result jsonb, p_actor text) — migração
 *   20261206110000; get_screening_fipe_targets devolve a descrição desde a 20261206130000 (SQL
 *   completo abaixo; resumo em supabase/functions/fipe-lookup/index.ts)
 * -------------------------------------------------------------------------
 *
 * [BANCO] get_screening_enabled_offers(p_run_id, p_search_id, p_skip_ids bigint[]) — migração
 *   20261206170000: Habilitados e com erro abertos fora de p_skip_ids → { ok, offer_ids[] }.
 * [BANCO] normalize_screening_name — migração 20261205150000
 * -------------------------------------------------------------------------
 * create or replace function public.normalize_screening_name(p_name text)
 * returns text
 * language sql
 * immutable
 * set search_path to 'public', 'pg_temp'
 * as $$
 *   select translate(lower(btrim(p_name)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
 * $$;
 * revoke execute on function public.normalize_screening_name(text) from public, anon, authenticated, service_role;
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_enabled_offers (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_enabled_offers(p_run_id uuid, p_search_id uuid, p_skip_ids bigint[] DEFAULT '{}'::bigint[])
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_run public.screening_runs%rowtype;
 * begin
 *   select * into v_run from public.screening_runs where id = p_run_id;
 *   if not found or v_run.status <> 'running' then
 *     return jsonb_build_object('ok', false, 'error', 'run_not_running');
 *   end if;
 *   return jsonb_build_object('ok', true, 'offer_ids', coalesce((
 *     select jsonb_agg(o.offer_id order by o.offer_id)
 *       from public.screening_offers o
 *      where o.search_id = p_search_id and o.status in ('enabled', 'enabled_error')
 *        and o.closed_at is null and o.hidden_at is null
 *        and not (o.offer_id = any (coalesce(p_skip_ids, '{}')))), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_screening_enabled_offers(uuid, uuid, bigint[]) from public, anon, authenticated, service_role;
 * grant execute on function public.get_screening_enabled_offers(uuid, uuid, bigint[]) to db_edge_worker;
 * comment on function public.get_screening_enabled_offers(uuid, uuid, bigint[]) is 'Screening: lotes Habilitados da busca para conferir a palavra de financiamento na execução.';
 *
 * -------------------------------------------------------------------------
 * [BANCO] get_screening_fipe_targets (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.get_screening_fipe_targets(p_ids uuid[] DEFAULT NULL::uuid[], p_limit integer DEFAULT 40)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  STABLE SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
 * begin
 *   return jsonb_build_object('ok', true, 'offers', coalesce((
 *     select jsonb_agg(jsonb_build_object(
 *       'id', o.id,
 *       'offer_id', o.offer_id,
 *       'vehicle_type', o.fipe_vehicle_type,
 *       'title', coalesce(o.offer_data->'offer'->>'offer_description', ''),
 *       'description', left(btrim(regexp_replace(regexp_replace(coalesce(o.description, ''), '<[^>]+>', ' ', 'g'), '\s+', ' ', 'g')), 3000),
 *       'model_year', o.model_year,
 *       'fipe_code', nullif(o.offer_data->'offer'->'vehicle_details'->>'fipe_code', '')) order by o.first_seen_at desc)
 *     from (
 *       select i.*, s.fipe_vehicle_type from public.screening_offers i
 *         join public.screening_searches s on s.id = i.search_id and s.fipe_vehicle_type is not null
 *        where i.status in ('preselected', 'approved', 'enabled', 'enabled_error')
 *          and i.hidden_at is null and i.closed_at is null
 *          and (case when cardinality(p_ids) > 0 then i.id = any (p_ids) else i.fipe_checked_at is null end)
 *        order by i.first_seen_at desc
 *        limit v_limit
 *     ) o), '[]'::jsonb));
 * end;
 * $function$;
 * revoke execute on function public.get_screening_fipe_targets(uuid[], integer) from public, anon, authenticated, service_role;
 * grant execute on function public.get_screening_fipe_targets(uuid[], integer) to db_edge_worker;
 * comment on function public.get_screening_fipe_targets(uuid[], integer) is 'Screening: lotes para consultar a FIPE (pendentes ou os informados; só pré-selecionados e aprovados de buscas com tabela FIPE), com título e descrição. Motor e fipe-lookup.';
 *
 * -------------------------------------------------------------------------
 * [BANCO] save_screening_offer_fipe (baseline 20261217210000)
 * -------------------------------------------------------------------------
 * CREATE OR REPLACE FUNCTION public.save_screening_offer_fipe(p_screening_offer_id uuid, p_result jsonb, p_actor text)
 *  RETURNS jsonb
 *  LANGUAGE plpgsql
 *  SECURITY DEFINER
 *  SET search_path TO 'public', 'pg_temp'
 * AS $function$
 * declare
 *   v_offer public.screening_offers%rowtype;
 *   v_status text := p_result->>'status';
 *   v_first jsonb;
 *   v_code text;
 *   v_value numeric(14,2);
 *   v_reasons text[];
 *   v_below boolean := false;
 * begin
 *   if p_result is null or jsonb_typeof(p_result) <> 'object' or v_status is null or v_status not in ('found', 'options', 'not_found', 'chosen') then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_payload');
 *   end if;
 *   select * into v_offer from public.screening_offers where id = p_screening_offer_id for update;
 *   if not found then
 *     return jsonb_build_object('ok', false, 'error', 'not_found');
 *   end if;
 *   -- chosen: a pessoa escolheu uma das versões já gravadas (fipe_candidates) pelo Código Fipe
 *   if v_status = 'chosen' then
 *     select c into v_first from jsonb_array_elements(v_offer.fipe_candidates) c
 *      where c->>'fipe_code' = p_result->>'fipe_code' limit 1;
 *     if v_first is null then
 *       return jsonb_build_object('ok', false, 'error', 'fipe_not_in_candidates');
 *     end if;
 *     v_status := 'found';
 *   elsif v_status = 'found' then
 *     v_first := p_result->'candidates'->0;
 *   end if;
 *
 *   v_code := nullif(v_first->>'fipe_code', '');
 *   if v_code is not null and v_code !~ '^\d{6}-\d$' then
 *     return jsonb_build_object('ok', false, 'error', 'invalid_fipe_code');
 *   end if;
 *   -- "R$ 478.440,00" -> 478440.00
 *   begin
 *     v_value := nullif(replace(replace(regexp_replace(coalesce(v_first->>'price', ''), '[^0-9,.]', '', 'g'), '.', ''), ',', '.'), '')::numeric;
 *   exception when others then
 *     v_value := null;
 *   end;
 *
 *   update public.screening_offers set
 *     fipe_code = v_code,
 *     fipe_model = case when v_status = 'found' then nullif(left(v_first->>'model', 200), '') end,
 *     fipe_value = case when v_value > 0 then v_value end,
 *     fipe_reference = case when v_status = 'found' then nullif(left(v_first->>'reference_month', 40), '') end,
 *     fipe_status = v_status,
 *     fipe_candidates = case when v_status = 'options' then coalesce(p_result->'candidates', '[]'::jsonb) else '[]'::jsonb end,
 *     fipe_checked_at = now()
 *   where id = v_offer.id;
 *
 *   -- Corte pela FIPE: só pré-selecionado sai sozinho; aprovado fica (decisão de quem aprovou)
 *   if v_offer.status = 'preselected' and v_value > 0 then
 *     v_reasons := public.get_screening_exclusion_reasons(v_offer.search_id, v_offer.manager_id, v_offer.seller_id,
 *       v_offer.manufacture_year, v_offer.model_year, v_offer.subcategory_id,
 *       coalesce(v_offer.offer_data->'offer'->>'offer_description', '') || ' | ' || coalesce(v_offer.description, ''),
 *       v_offer.offer_value, v_value, v_offer.offer_data->'channel');
 *     if 'below_fipe' = any (v_reasons) then
 *       v_below := true;
 *       update public.screening_offers set status = 'excluded', exclusion_reasons = v_reasons where id = v_offer.id;
 *       insert into public.screening_offer_updates (screening_offer_id, operation, previous_status, status, actor, details)
 *       values (v_offer.id, 'EXCLUDE', 'preselected', 'excluded', coalesce(nullif(btrim(p_actor), ''), 'system'),
 *               jsonb_build_object('reason', 'fipe', 'exclusion_reasons', to_jsonb(v_reasons),
 *                                  'fipe_code', v_code, 'fipe_value', v_value, 'offer_value', v_offer.offer_value));
 *     end if;
 *   end if;
 *   return jsonb_build_object('ok', true, 'status', v_status, 'below_fipe', v_below);
 * end;
 * $function$;
 * revoke execute on function public.save_screening_offer_fipe(uuid, jsonb, text) from public, anon, authenticated, service_role;
 * grant execute on function public.save_screening_offer_fipe(uuid, jsonb, text) to db_edge_worker;
 * comment on function public.save_screening_offer_fipe(uuid, jsonb, text) is 'Screening: grava o resultado da FIPE do lote e, em pré-selecionado, aplica o corte min_fipe_percent (below_fipe).';
 *
 * Histórico:
 * - 31/12/2026: SQL completo, neste cabeçalho, das funções do banco que o arquivo chama (v228). Nada muda no funcionamento.
 * - 31/12/2026: a chave secreta (`service_role`) não acessa mais o Screening (v219).
 * - 26/12/2026: a busca grava também a situação e o valor dos lotes em visit_offers e simulation_offers (páginas da
 *   listagem e releitura pelo id), pela `saveOfferStatuses` (`_shared/offer-status.ts`). Só muda lote com
 *   offer_available true ou null; falha só vai ao log e não muda a busca.
 * - 25/12/2026: SQL de save_screening_offers e get_screening_exclusion_reasons igual ao do banco (v104).
 * - 25/12/2026: screening_runs com mode depois de trigger_type e progress antes de counts; só a ordem das colunas (v103).
 * - 25/12/2026: comentários passam a citar o baseline (supabase/migrations/20261217210000_baseline.sql), versão única do banco, no lugar das migrations apagadas (v95).
 * - 25/12/2026: volta do comentário antigo de `buildSavePayload` (v111). Nada muda no funcionamento.
 *
 * @author César Ismael Pereira da Costa
 * @author Claude
 */

import { sql } from "./db.ts";
import { signCronCall } from "./hmac.ts";
import { resolveFipe, type FipeTarget } from "./fipe.ts";
import { debugLog, logError } from "./logger.ts";
import { queueScreeningDailyEmail } from "./screening-email.ts";
import { OFFER_BASE_URLS, UF_STATE_MAP, buildOfferCard } from "./offer-query.ts";
import { isOpenOffer, isPrivateEventOffer, type UpstreamOfferStatusFields, type UpstreamOfferWithId } from "./upstream-offer.ts";
import { buildOfferStatusItems, saveOfferStatuses } from "./offer-status.ts";
import type { UpstreamGroup, UpstreamOffer } from "./hydrate-data.ts";

// =========================================================================
// [1] LIMITES
// =========================================================================

/** Lotes por página na API de ofertas (mesmo teto da vitrine). */
const PAGE_SIZE = 60;
/** Teto de páginas por listagem (60 x 50 = 3.000 lotes por busca). */
const MAX_PAGES = 50;
/** Tempo de uma etapa; depois disso a próxima etapa continua (limite da Edge Function ~150 s). */
const STEP_BUDGET_MS = 75_000;
/** Lotes por execução na consulta da FIPE (gratuita: 500 por dia). */
const FIPE_BATCH = 60;
/** Tempo máximo de cada chamada à API de ofertas. */
const FETCH_TIMEOUT_MS = 20_000;
/** Espera antes da 2ª e da 3ª tentativa de uma página (a API devolve 503 em sequência rápida). */
const RETRY_DELAYS_MS = [2_000, 5_000];
/** Lotes sumidos da listagem gravados como encerrados por chamada ao banco (teto de save_screening_offers: 200). */
const CLOSED_BATCH = 200;
/** Lotes por consulta pelo id (releitura dos habilitados na incremental). */
const RECHECK_BATCH = 60;
/** Teto de etapas encadeadas numa execução (proteção contra laço). */
const MAX_CHAIN = 40;
/** Tamanho do trecho da descrição guardado no alerta de termo. */
const EXCERPT_RADIUS = 60;

const OFFER_BASE_URL = OFFER_BASE_URLS.production;
const UPSTREAM_INIT: RequestInit = {
  method: "GET",
  headers: { Accept: "application/json", Origin: "https://www.superbid.net", Referer: "https://www.superbid.net/" },
};

// =========================================================================
// [2] TIPOS
// =========================================================================

/** Lote como vem da listagem (campos do card + os de situação). */
type RawOffer = UpstreamOffer & { statusId?: number | null; visits?: number | null };

/** Busca ativa da execução (de `get_screening_run_config`). */
type ScreeningSearch = {
  id: string;
  search_key: string;
  name: string;
  offer_filter: string;
  financing_keyword: string | null;
  alert_terms: string[];
};

/** Contagens gravadas em `screening_runs.counts` (e repetidas em `progress.counts`). */
export type ScreeningCounts = {
  found: number;
  preselected: number;
  excluded: number;
  enabled: number;
  /** Habilitados com erro (financiamento ligado, faltando item) nesta execução. */
  enabled_error?: number;
  disabled: number;
  reopened: number;
  hidden: number;
  /** Lotes encerrados por terem saído da listagem completa. */
  closed_checked: number;
  errors: number;
  /** Lotes que entraram pela primeira vez nesta execução. */
  new_offers?: number;
  /** Lotes que encerraram pela data de fim nesta execução. */
  expired?: number;
};

type Phase = "keyword" | "recheck" | "list" | "closed" | "expire";
export type RunMode = "incremental" | "full";

/** Andamento da execução (`screening_runs.progress`). */
type RunProgress = {
  mode: RunMode;
  search_index: number;
  searches_total: number;
  search_name: string;
  phase: Phase;
  page: number;
  pages_total: number | null;
  keyword_ids: string[];
  /** Listagem da busca atual lida inteira (todas as páginas, até MAX_PAGES): libera a fase closed. */
  list_complete?: boolean;
  /** Lotes lidos na listagem da busca atual. */
  list_found?: number;
  chain: number;
  counts: ScreeningCounts;
};

/** Resultado de `startScreeningRun`. */
export type StartRunResult =
  | { ok: true; runId: string }
  | { ok: false; error: string; runningSince?: string };

/** Resposta das funções do banco (`{ ok, error?, ... }`). */
type DbResult = { ok?: boolean; error?: string; [key: string]: unknown };

/** Erro da API da Superbid depois das tentativas (a execução fecha como failed). */
class UpstreamUnavailableError extends Error {}

const emptyCounts = (): ScreeningCounts => ({
  found: 0, preselected: 0, excluded: 0, enabled: 0, disabled: 0, reopened: 0, hidden: 0, closed_checked: 0, errors: 0,
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));


// =========================================================================
// [3] UTILITÁRIOS
// =========================================================================

/** Texto em minúsculas e sem acento (mesma regra de `normalize_screening_name` no banco). */
function normalizeText(value: string): string {
  return value.normalize("NFC").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Estado como vem da Superbid (nome) → UF. Já em UF ou desconhecido: UF ou null. */
const UF_BY_STATE_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(UF_STATE_MAP).map(([uf, name]) => [normalizeText(name), uf]),
);
function stateToUf(state: string | undefined): string | null {
  const value = String(state ?? "").trim();
  if (/^[A-Za-z]{2}$/.test(value)) return value.toUpperCase();
  return UF_BY_STATE_NAME[normalizeText(value)] ?? null;
}

/** Valor de uma propriedade do template do produto (ex.: identificacao/anofabricacao). */
function templateValue(groups: UpstreamGroup[], groupId: string, propId: string): string | undefined {
  return groups.find((g) => g.id === groupId)?.properties.find((p) => p.id === propId)?.value;
}

/** Ano válido ou null. */
function toYear(value: string | undefined): number | null {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

/** Inteiro positivo ou null. */
function toPositiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Alertas de termos na descrição: cada termo da busca achado (sem diferenciar maiúsculas e
 * acentos) vira `{ type: "term", term, excerpt }`, com um trecho em volta. Desde a migração
 * 20261205220000 o banco refaz os termos (título + descrição, de alerta e de exclusão) em
 * save_screening_offer e descarta estes; ficam só como dado enviado.
 */
function findTermAlerts(description: string, terms: string[]): Array<Record<string, string>> {
  if (!description || terms.length === 0) return [];
  const original = description.normalize("NFC");
  const haystack = normalizeText(original);
  const alerts: Array<Record<string, string>> = [];
  for (const term of terms) {
    const needle = normalizeText(String(term ?? "").trim());
    if (!needle) continue;
    const at = haystack.indexOf(needle);
    if (at < 0) continue;
    const start = Math.max(0, at - EXCERPT_RADIUS);
    const end = Math.min(original.length, at + needle.length + EXCERPT_RADIUS);
    const excerpt = `${start > 0 ? "…" : ""}${original.slice(start, end).replace(/\s+/g, " ").trim()}${end < original.length ? "…" : ""}`;
    alerts.push({ type: "term", term: String(term).trim(), excerpt });
  }
  return alerts;
}

// =========================================================================
// [4] API DE OFERTAS DA SUPERBID
// =========================================================================

/** GET na API de ofertas com até 3 tentativas (503/429/5xx, tempo esgotado ou falha de rede). */
async function fetchUpstream(params: URLSearchParams): Promise<{ offers?: RawOffer[]; total?: number; totalElements?: number }> {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);
    try {
      const response = await fetch(`${OFFER_BASE_URL}/offers/?${params.toString()}`, {
        ...UPSTREAM_INIT,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.ok) return await response.json();
      // 4xx (fora 429) não melhora tentando de novo
      if (response.status < 500 && response.status !== 429) throw new UpstreamUnavailableError(`UPSTREAM_HTTP_${response.status}`);
      debugLog(`[screening] Superbid respondeu ${response.status} (tentativa ${attempt + 1}).`);
    } catch (err) {
      if (err instanceof UpstreamUnavailableError) throw err;
      debugLog(`[screening] Falha na chamada à Superbid (tentativa ${attempt + 1}): ${(err as Error)?.name}`);
    }
  }
  throw new UpstreamUnavailableError("UPSTREAM_UNAVAILABLE");
}

/**
 * Uma página de lotes abertos da busca, com ou sem a palavra de financiamento.
 * `orderBy`: `price:desc` (busca completa: maior valor primeiro) ou `id:desc` (diária: mais novos primeiro).
 */
async function fetchOffersPage(filter: string, keyword: string | null, pageNumber: number, orderBy = "price:desc"): Promise<{ offers: RawOffer[]; total: number }> {
  const params = new URLSearchParams();
  params.append("portalId", "[2,15]");
  params.append("locale", "pt_BR");
  params.append("timeZoneId", "America/Sao_Paulo");
  params.append("requestOrigin", "marketplace");
  if (keyword) params.append("keyword", keyword);
  // statusId:1 no filtro (e não searchType=opened): traz também lote de evento privado
  params.append("filter", `${filter};statusId:1`);
  params.append("orderBy", orderBy);
  params.append("pageNumber", String(pageNumber));
  params.append("pageSize", String(PAGE_SIZE));
  const data = await fetchUpstream(params);
  const offers = Array.isArray(data.offers) ? data.offers : [];
  const open = offers.filter((offer) => isOpenOffer(offer as unknown as UpstreamOfferStatusFields));
  return { offers: open, total: Number(data.total ?? data.totalElements ?? offers.length) || 0 };
}

/** Lotes abertos entre os ids pedidos (consulta pelo id, sem `searchType`: pega evento privado). */
async function fetchOffersByIds(offerIds: number[], keyword: string | null = null): Promise<RawOffer[]> {
  const params = new URLSearchParams({
    portalId: "[2,15]",
    locale: "pt_BR",
    timeZoneId: "America/Sao_Paulo",
    filter: `id:[${offerIds.join(",")}]`,
    pageNumber: "1",
    pageSize: String(offerIds.length),
    requestOrigin: "marketplace",
  });
  if (keyword) params.append("keyword", keyword);
  const data = await fetchUpstream(params);
  const offers = Array.isArray(data.offers) ? data.offers : [];
  return offers.filter((offer) => isOpenOffer(offer as unknown as UpstreamOfferStatusFields));
}

/** Total de páginas da listagem (até MAX_PAGES). */
const pagesFor = (total: number) => Math.min(Math.max(Math.ceil(total / PAGE_SIZE), 1), MAX_PAGES);

// =========================================================================
// [5] MONTAGEM DO LOTE PARA O BANCO
// =========================================================================

/** Dados do lote para `save_screening_offer` (o banco decide situação e motivos). */
/**
 * Card do lote com o número do produto da Superbid (`offer.product_id`): o Habilitar grava no
 * produto do Webdesk direto, sem perguntar de novo à API de ofertas.
 */
function withProductId<T>(card: T, raw: RawOffer): T {
  const productId = toPositiveInt((raw.product as { productId?: unknown } | undefined)?.productId);
  const offer = (card as { offer?: Record<string, unknown> } | null)?.offer;
  if (productId && offer) offer.product_id = productId;
  return card;
}

/** Canal do evento (auction.subMarketplaces): ids e nomes; listas vazias = evento sem canal. */
function eventChannel(raw: RawOffer): { ids: number[]; names: string[] } {
  const list = Array.isArray(raw.auction?.subMarketplaces) ? raw.auction.subMarketplaces : [];
  const ids: number[] = [];
  const names: string[] = [];
  for (const item of list) {
    const id = toPositiveInt(item?.subMarketplaceId);
    if (!id || ids.includes(id)) continue;
    ids.push(id);
    names.push(String(item?.subMarketplaceDesc ?? "").trim().slice(0, 40) || String(id));
  }
  return { ids, names };
}

/** Dados do lote para `save_screening_offers` (o banco decide situação e motivos). */
function buildSavePayload(raw: RawOffer, hasKeyword: boolean, alertTerms: string[]): Record<string, unknown> {
  const groups = raw.product?.template?.groups || [];
  const description = raw.offerDescription?.offerDescription || raw.product?.shortDesc || "";
  const location = raw.product?.location;
  return {
    offer_id: Number(raw.id),
    event_id: toPositiveInt(raw.auction?.id),
    event_description: raw.auction?.desc || null,
    is_private_event: isPrivateEventOffer(raw as unknown as UpstreamOfferStatusFields),
    manager_id: toPositiveInt(raw.manager?.id),
    manager_name: raw.manager?.name || null,
    seller_id: raw.seller?.id ? String(raw.seller.id) : null,
    seller_name: raw.seller?.company?.[0]?.fantasyName || raw.seller?.name || null,
    subcategory_id: toPositiveInt(raw.product?.subCategory?.id),
    subcategory_name: raw.product?.subCategory?.description || null,
    manufacture_year: toYear(templateValue(groups, "identificacao", "anofabricacao")),
    model_year: toYear(templateValue(groups, "identificacao", "anomodelo")),
    offer_value: raw.price || raw.offerDetail?.referenceValue || null,
    visits: typeof raw.visits === "number" ? raw.visits : null,
    city: location?.city || null,
    state: stateToUf(location?.state),
    end_date: raw.endDate || null,
    // Canal do evento em offer_data.channel (o banco retira o lote fora dos canais permitidos da busca)
    offer_data: { ...withProductId(buildOfferCard(raw), raw), channel: eventChannel(raw) },
    description,
    alerts: findTermAlerts(description, alertTerms),
    data_complete: true,
    has_financing_keyword: hasKeyword,
    // Grupo "Financiamento" do produto (carros e caminhões): Aceita financiamento e Código Fipe
    accepts_financing: normalizeText(String(templateValue(groups, "financiamento", "aceitafinanciamento") ?? "").trim()) === "sim",
    superbid_fipe_code: String(templateValue(groups, "financiamento", "codigofipe") ?? "").trim() || null,
    is_closed: false,
  };
}

// =========================================================================

// =========================================================================
// [6] BANCO (funções do Screening, só db_edge_worker executa)
// =========================================================================
// jsonb: passar o objeto direto (o postgres.js converte), como em `orchestrator/persist-data.ts`.
// JSON.stringify antes faz o banco receber um texto entre aspas (jsonb do tipo string).

/** Abre a execução. `searchId` = uma busca só; sem ele, todas as ativas. */
export async function startScreeningRun(
  triggerType: "schedule" | "manual",
  triggeredBy: string,
  searchId: string | null,
  mode: RunMode,
): Promise<StartRunResult> {
  const [row] = await sql`
    select public.start_screening_run(
      ${triggerType}, ${triggeredBy},
      case when ${searchId}::uuid is null then '{}'::uuid[] else array[${searchId}::uuid] end,
      ${mode}
    ) as r`;
  const result = (row?.r ?? {}) as DbResult;
  if (result.ok === true && typeof result.run_id === "string") return { ok: true, runId: result.run_id };
  return {
    ok: false,
    error: String(result.error || "start_failed"),
    runningSince: typeof result.running_since === "string" ? result.running_since : undefined,
  };
}

/** Grava uma lista de lotes (uma página), soma as contagens e devolve quantos eram novos. */
async function saveOffers(runId: string, searchId: string, payloads: Record<string, unknown>[], counts: ScreeningCounts): Promise<number> {
  if (payloads.length === 0) return 0;
  const [row] = await sql`
    select public.save_screening_offers(${runId}::uuid, ${searchId}::uuid, ${payloads as never}::jsonb) as r`;
  const result = (row?.r ?? {}) as DbResult & { counts?: Record<string, number> };
  if (result.ok !== true) throw new Error(`SAVE_${result.error || "failed"}`);
  const c = result.counts || {};
  counts.preselected += c.preselected || 0;
  counts.excluded += c.excluded || 0;
  counts.enabled += c.enabled || 0;
  counts.enabled_error = (counts.enabled_error || 0) + (c.enabled_error || 0);
  counts.disabled += c.disabled || 0;
  counts.reopened += c.reopened || 0;
  counts.hidden += c.hidden || 0;
  counts.errors += c.errors || 0;
  return c.new || 0;
}

/** Ids no formato de array do Postgres (`{1,2,3}`). */
const pgIds = (ids: number[]) => `{${ids.filter((id) => Number.isSafeInteger(id)).join(",")}}`;

/** Chama uma função do banco da busca e confere o `ok`. */
async function callRun(name: "close_screening_expired_offers", runId: string, searchId: string): Promise<Record<string, number>> {
  const [row] = await sql`select public.close_screening_expired_offers(${runId}::uuid, ${searchId}::uuid) as r`;
  const result = (row?.r ?? {}) as DbResult;
  if (result.ok !== true) throw new Error(`${name.toUpperCase()}_${result.error || "failed"}`);
  return result as unknown as Record<string, number>;
}

/** Guarda o andamento (renova updated_at: a execução não é tida como presa). */
async function saveProgress(runId: string, progress: RunProgress): Promise<void> {
  const [row] = await sql`
    select public.save_screening_progress(${runId}::uuid, ${progress as never}::jsonb, ${progress.counts as never}::jsonb) as r`;
  const result = (row?.r ?? {}) as DbResult;
  if (result.ok !== true) throw new Error(`PROGRESS_${result.error || "failed"}`);
}

/** Fecha a execução. */
async function finishRun(runId: string, status: "success" | "failed", counts: ScreeningCounts, errorMessage: string | null): Promise<void> {
  await sql`
    select public.finish_screening_run(${runId}::uuid, ${status}, ${counts as never}::jsonb, ${errorMessage}) as r`;
}

// =========================================================================
// [7] EXECUÇÃO EM ETAPAS
// =========================================================================

/** Andamento inicial da busca `index` (fase keyword se houver palavra; senão list). */
function startSearch(progress: RunProgress, searches: ScreeningSearch[], index: number): void {
  progress.search_index = index;
  progress.search_name = searches[index]?.name ?? "";
  progress.phase = searches[index]?.financing_keyword ? "keyword" : "list";
  progress.page = 1;
  progress.pages_total = null;
  progress.keyword_ids = [];
  progress.list_complete = false;
  progress.list_found = 0;
}

/**
 * Relê os lotes pelo id e grava os que estão abertos, com a palavra de financiamento conferida também pelo id
 * (a lista da palavra só traz os tipos da busca). Devolve os ids que não estão mais abertos.
 */
async function saveOpenOffersByIds(runId: string, search: ScreeningSearch, ids: number[], counts: ScreeningCounts): Promise<number[]> {
  const closed: number[] = [];
  for (let i = 0; i < ids.length; i += RECHECK_BATCH) {
    const batch = ids.slice(i, i + RECHECK_BATCH);
    const offers = await fetchOffersByIds(batch);
    const withKeyword = offers.length > 0 && search.financing_keyword
      ? new Set((await fetchOffersByIds(offers.map((raw) => Number(raw.id)), search.financing_keyword)).map((raw) => String(raw.id)))
      : new Set<string>();
    if (offers.length > 0) {
      await saveOffers(runId, search.id, offers.map((raw) => buildSavePayload(raw, withKeyword.has(String(raw.id)), search.alert_terms || [])), counts);
    }
    const open = new Set(offers.map((raw) => String(raw.id)));
    closed.push(...batch.filter((id) => !open.has(String(id))));
    // Situação dos mesmos lotes nas visitas e simulações (só muda quem está true ou null; falha só vai ao log)
    await saveOfferStatuses(sql, buildOfferStatusItems(batch.map(String), offers as unknown as UpstreamOfferWithId[]));
  }
  return closed;
}

/** Faz uma unidade de trabalho (uma página, a conferência dos encerrados ou dos vencidos) da busca atual. */
async function runUnit(runId: string, search: ScreeningSearch, progress: RunProgress, searches: ScreeningSearch[], deadline: number): Promise<void> {
  const counts = progress.counts;
  const alertTerms = search.alert_terms || [];

  if (progress.phase === "keyword") {
    // Lotes com a palavra de financiamento (o banco decide Habilitado ou Habilitado com erro)
    const { offers, total } = await fetchOffersPage(search.offer_filter, search.financing_keyword, progress.page);
    await saveOffers(runId, search.id, offers.map((raw) => buildSavePayload(raw, true, alertTerms)), counts);
    for (const offer of offers) progress.keyword_ids.push(String(offer.id));
    progress.pages_total = pagesFor(total);
    if (progress.page >= progress.pages_total || offers.length === 0) {
      // Completa: a listagem relê todos (inclusive o Habilitado que perdeu a palavra).
      // Incremental: relê pelo id os Habilitados que não vieram na lista da palavra.
      progress.phase = progress.mode === "incremental" ? "recheck" : "list";
      progress.page = 1;
      progress.pages_total = null;
    } else {
      progress.page++;
    }
    return;
  }

  if (progress.phase === "recheck") {
    // Habilitados e com erro abertos fora da lista da palavra: situação atual pelo id
    const [row] = await sql`
      select public.get_screening_enabled_offers(${runId}::uuid, ${search.id}::uuid, ${pgIds(progress.keyword_ids.map(Number))}::bigint[]) as r`;
    const result = (row?.r ?? {}) as DbResult & { offer_ids?: number[] };
    if (result.ok !== true) throw new Error(`GET_SCREENING_ENABLED_OFFERS_${result.error || "failed"}`);
    await saveOpenOffersByIds(runId, search, (result.offer_ids ?? []).map(Number), counts);
    progress.phase = "list";
    progress.page = 1;
    progress.pages_total = null;
    return;
  }

  if (progress.phase === "list") {
    const incremental = progress.mode === "incremental";
    const { offers, total } = await fetchOffersPage(search.offer_filter, null, progress.page, incremental ? "id:desc" : "price:desc");
    const keywordIds = new Set(progress.keyword_ids);
    const payloads = offers.map((raw) => buildSavePayload(raw, keywordIds.has(String(raw.id)), alertTerms));
    const created = await saveOffers(runId, search.id, payloads, counts);
    // Lotes abertos da página: situação e valor nas visitas e simulações (só muda quem está true ou null)
    await saveOfferStatuses(sql, buildOfferStatusItems(offers.map((raw) => String(raw.id)), offers as unknown as UpstreamOfferWithId[]));
    counts.found += payloads.length;
    counts.new_offers = (counts.new_offers || 0) + created;
    progress.list_found = (progress.list_found || 0) + payloads.length;
    progress.pages_total = pagesFor(total);
    // Diária: mais novos primeiro; página sem lote novo = o resto já está gravado
    const reachedKnown = incremental && created === 0;
    if (reachedKnown || progress.page >= progress.pages_total || offers.length === 0) {
      // Lida inteira: chegou à última página e a busca cabe no teto (MAX_PAGES x PAGE_SIZE)
      progress.list_complete = !incremental && progress.page >= progress.pages_total && total <= MAX_PAGES * PAGE_SIZE
        && (progress.list_found || 0) > 0;
      progress.phase = incremental ? "expire" : "closed";
    } else {
      progress.page++;
    }
    return;
  }

  if (progress.phase === "closed") {
    // Só na completa, com a listagem lida inteira e sem erro: lote não visto nesta execução é
    // consultado pelo id. Fora do site (alguém antecipou o encerramento) → encerrado, motivo
    // "not_listed"; ainda aberto (mudou de tipo) → regravado, segue aberto
    if (!progress.list_complete || counts.errors > 0) {
      debugLog(`[screening] ${search.search_key}: listagem incompleta; nenhum lote encerrado por ausência.`);
      progress.phase = "expire";
      return;
    }
    while (Date.now() < deadline) {
      const [row] = await sql`select public.get_screening_missing_offers(${runId}::uuid, ${search.id}::uuid, ${CLOSED_BATCH}) as r`;
      const result = (row?.r ?? {}) as DbResult & { offer_ids?: number[] };
      if (result.ok !== true) throw new Error(`GET_SCREENING_MISSING_OFFERS_${result.error || "failed"}`);
      const missing = result.offer_ids ?? [];
      if (missing.length === 0) {
        progress.phase = "expire";
        return;
      }
      const closed = await saveOpenOffersByIds(runId, search, missing.map(Number), counts);
      if (closed.length > 0) {
        await saveOffers(runId, search.id, closed.map((offerId) => ({ offer_id: offerId, is_closed: true, closed_reason: "not_listed" })), counts);
      }
      counts.closed_checked += missing.length;
      if (counts.errors > 0) {
        progress.phase = "expire"; // lote que não gravou voltaria sempre na lista
        return;
      }
    }
    return; // tempo da etapa: a próxima continua a fase closed
  }

  // expire: data de fim vencida, sem chamar a Superbid
  const result = await callRun("close_screening_expired_offers", runId, search.id);
  counts.hidden += result.hidden || 0;
  counts.expired = (counts.expired || 0) + (result.closed || 0);
  startSearch(progress, searches, progress.search_index + 1);
}

/**
 * Uma etapa da execução: continua de `progress` até acabar as buscas (fecha a execução) ou o
 * tempo da etapa (`"continue"`). Erro da Superbid depois das tentativas ou inesperado fecha como
 * "failed".
 */
async function runStep(runId: string): Promise<"done" | "continue"> {
  const deadline = Date.now() + STEP_BUDGET_MS;
  const [row] = await sql`select public.get_screening_run_config(${runId}::uuid) as r`;
  const config = (row?.r ?? {}) as DbResult & { searches?: ScreeningSearch[]; progress?: Partial<RunProgress>; mode?: RunMode; trigger_type?: string };
  if (config.ok !== true) {
    debugLog(`[screening] Execução ${runId} não está rodando (${config.error}).`);
    return "done";
  }
  const searches = config.searches || [];
  const saved = config.progress || {};
  const progress: RunProgress = saved.phase
    ? { ...(saved as RunProgress), counts: { ...emptyCounts(), ...(saved.counts || {}) }, chain: (saved.chain || 0) + 1 }
    : { mode: config.mode === "incremental" ? "incremental" : "full", search_index: 0, searches_total: searches.length, search_name: "", phase: "list", page: 1, pages_total: null, keyword_ids: [], chain: 0, counts: emptyCounts() };
  if (!saved.phase) startSearch(progress, searches, 0);
  progress.searches_total = searches.length;

  if (progress.chain > MAX_CHAIN) {
    await finishRun(runId, "failed", progress.counts, "Execução interrompida: passou do limite de etapas.");
    if (config.trigger_type === "schedule") await queueScreeningDailyEmail(runId);
    return "done";
  }

  try {
    while (progress.search_index < searches.length) {
      if (Date.now() > deadline) {
        await saveProgress(runId, progress);
        return "continue";
      }
      await runUnit(runId, searches[progress.search_index], progress, searches, deadline);
      await saveProgress(runId, progress);
    }
    const c = progress.counts;
    // FIPE dos lotes novos (pré-selecionados e aprovados sem consulta), no tempo que sobrou. Não lança.
    await checkPendingFipe(deadline);
    await finishRun(runId, c.errors > 0 ? "failed" : "success", c, c.errors > 0 ? `${c.errors} lote(s) com erro ao gravar ou conferir.` : null);
    debugLog(`[screening] Execução ${runId} encerrada.`, c);
    // Busca agendada: e-mail diário sempre (com falha, sem alterações ou com alterações; não lança)
    if (config.trigger_type === "schedule") await queueScreeningDailyEmail(runId);
    return "done";
  } catch (err) {
    const where = progress.phase === "expire" || progress.phase === "closed"
      ? `${progress.search_name}, conferência dos encerrados`
      : progress.phase === "recheck"
      ? `${progress.search_name}, releitura dos habilitados`
      : `${progress.search_name}, ${progress.phase === "keyword" ? "palavra de financiamento, " : ""}página ${progress.page}`;
    const message = err instanceof UpstreamUnavailableError
      ? `A Superbid não respondeu (${where}). Tente de novo mais tarde.`
      : `Erro inesperado (${where}); detalhe no log da Edge Function.`;
    logError("[screening] Etapa falhou", err, { runId, searchIndex: progress.search_index, phase: progress.phase, page: progress.page });
    try {
      await finishRun(runId, "failed", progress.counts, message);
    } catch (finishErr) {
      logError("[screening] Não foi possível fechar a execução", finishErr, { runId });
    }
    if (config.trigger_type === "schedule") await queueScreeningDailyEmail(runId);
    return "done";
  }
}

/**
 * FIPE dos lotes pendentes (get_screening_fipe_targets sem ids = pré-selecionados e aprovados sem
 * consulta), até o fim da etapa e no máximo FIPE_BATCH por execução (a consulta gratuita aceita
 * 500 por dia). Pré-selecionado abaixo do % mínimo da FIPE vai para Fora dos filtros
 * (save_screening_offer_fipe). Fonte fora do ar: para e deixa pendente. Nunca lança.
 */
async function checkPendingFipe(deadline: number): Promise<void> {
  try {
    if (deadline - Date.now() < 5_000) return;
    const [row] = await sql`select public.get_screening_fipe_targets(null, ${FIPE_BATCH}) as r`;
    const targets = ((row?.r as { offers?: FipeTarget[] })?.offers ?? []);
    let done = 0, below = 0;
    for (const t of targets) {
      if (Date.now() > deadline) break;
      const r = await resolveFipe(t);
      if (r.reason === "source_unavailable") break;
      const [saved] = await sql`
        select public.save_screening_offer_fipe(${t.id}::uuid, ${{ status: r.status, candidates: r.candidates } as never}::jsonb, 'system') as r`;
      if ((saved?.r as { below_fipe?: boolean })?.below_fipe === true) below++;
      done++;
    }
    debugLog(`[screening] FIPE: ${done} de ${targets.length} lote(s) consultados; ${below} abaixo do corte.`);
  } catch (err) {
    logError("[screening] Consulta da FIPE falhou", err);
  }
}

/** Pede a próxima etapa ao `screening-daily` (`{ run_id }`, assinatura do cron, `_shared/hmac.ts`). */
async function requestNextStep(runId: string): Promise<boolean> {
  const baseUrl = Deno.env.get("SUPABASE_URL");
  const signature = await signCronCall("screening-daily");
  if (!signature || !baseUrl) return false;
  try {
    const response = await fetch(`${baseUrl}/functions/v1/screening-daily`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...signature },
      body: JSON.stringify({ run_id: runId }),
      signal: AbortSignal.timeout(15_000),
    });
    return response.status === 202;
  } catch (err) {
    logError("[screening] Falha ao pedir a próxima etapa", err, { runId });
    return false;
  }
}

/**
 * Roda uma etapa e, se a busca não acabou, pede a próxima. Nunca lança: sem conseguir pedir a
 * próxima etapa, fecha a execução como "failed".
 */
export async function continueScreeningRun(runId: string): Promise<void> {
  try {
    const result = await runStep(runId);
    if (result === "continue" && !(await requestNextStep(runId))) {
      const [row] = await sql`select counts from public.screening_runs where id = ${runId}::uuid`;
      const counts = { ...emptyCounts(), ...((row?.counts as Partial<ScreeningCounts>) || {}) };
      await finishRun(runId, "failed", counts, "Não foi possível continuar a busca na etapa seguinte.");
    }
  } catch (err) {
    logError("[screening] Etapa interrompida", err, { runId });
  }
}

/** Roda em segundo plano quando o runtime permite (`EdgeRuntime.waitUntil`); senão, aguarda. */
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
export async function runInBackground(task: Promise<void>): Promise<void> {
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
    EdgeRuntime.waitUntil(task);
    return;
  }
  await task;
}
