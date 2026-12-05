-- =============================================================================
-- Screening: busca agendada no máximo uma vez a cada 20 h
--
-- start_screening_run recusa trigger 'schedule' se já existe busca agendada rodando ou concluída
-- (status running ou success) iniciada nas últimas 20 h: { ok: false, error: 'scheduled_already_ran' }.
-- Motivo: a chamada do cron é assinada (HMAC) mas pode ser repetida dentro da janela da assinatura;
-- assim, uma repetição não gera outra busca nem outro e-mail. Busca agendada com falha não conta
-- (pode rodar de novo). Busca manual (botão) não muda.
-- Demais regras iguais à versão da migração 20261205180000.
-- =============================================================================

begin;

create or replace function public.start_screening_run(
  p_trigger_type text,
  p_triggered_by text,
  p_search_ids uuid[] default '{}'::uuid[],
  p_mode text default 'full'::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_search_ids uuid[] := coalesce(p_search_ids, '{}');
  v_run_id uuid;
  v_running record;
begin
  if p_trigger_type is null or p_trigger_type not in ('schedule', 'manual') then
    return jsonb_build_object('ok', false, 'error', 'invalid_trigger_type');
  end if;
  if p_mode is null or p_mode not in ('incremental', 'full') then
    return jsonb_build_object('ok', false, 'error', 'invalid_mode');
  end if;
  if p_trigger_type = 'schedule' and p_triggered_by is distinct from 'system' then
    return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
  end if;
  if p_trigger_type = 'manual'
     and (p_triggered_by is null or p_triggered_by !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_triggered_by) > 200) then
    return jsonb_build_object('ok', false, 'error', 'invalid_triggered_by');
  end if;
  if cardinality(v_search_ids) > 20 then
    return jsonb_build_object('ok', false, 'error', 'invalid_search_ids');
  end if;
  -- Busca pedida tem que existir e estar ativa
  if cardinality(v_search_ids) > 0 and exists (
    select 1 from unnest(v_search_ids) as s(id)
    where not exists (select 1 from public.screening_searches ss where ss.id = s.id and ss.is_active)
  ) then
    return jsonb_build_object('ok', false, 'error', 'search_not_active');
  end if;
  if cardinality(v_search_ids) = 0 and not exists (select 1 from public.screening_searches where is_active) then
    return jsonb_build_object('ok', false, 'error', 'no_active_search');
  end if;

  -- Agendada: no máximo uma (rodando ou concluída) a cada 20 h; repetição da chamada não roda de novo
  if p_trigger_type = 'schedule' and exists (
    select 1 from public.screening_runs r
     where r.trigger_type = 'schedule'
       and r.status in ('running', 'success')
       and r.started_at > now() - interval '20 hours'
  ) then
    return jsonb_build_object('ok', false, 'error', 'scheduled_already_ran');
  end if;

  -- Libera a execução presa: 5 min sem avançar (cada página gravada atualiza updated_at)
  update public.screening_runs
     set status = 'failed', finished_at = now(),
         error_message = 'Execução interrompida: ficou 5 minutos sem avançar.'
   where status = 'running' and updated_at < now() - interval '5 minutes';

  begin
    insert into public.screening_runs (trigger_type, triggered_by, search_ids, mode)
    values (p_trigger_type, p_triggered_by, v_search_ids, p_mode)
    returning id into v_run_id;
  exception when unique_violation then
    select id, started_at, triggered_by into v_running
      from public.screening_runs where status = 'running' limit 1;
    return jsonb_build_object('ok', false, 'error', 'run_in_progress',
                              'running_since', v_running.started_at,
                              'running_triggered_by', v_running.triggered_by);
  end;

  return jsonb_build_object('ok', true, 'run_id', v_run_id);
end;
$$;

commit;
