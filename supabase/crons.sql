-- =============================================================================
-- CRONS — os 8 jobs do banco (pg_cron), iguais em todos os ambientes
-- Não é migration nem seed: os jobs que chamam Edge Functions dependem do Vault do ambiente.
--
-- Ordem num ambiente novo (Ajuda do Sandbox, aba Ambiente novo, itens 3 e 4):
--  1. Edge Functions publicadas e com os Secrets.
--  2. Vault: project_self_url e cron_signing_secret (igual ao Secret CRON_SIGNING_SECRET).
--  3. Este arquivo, inteiro, no SQL Editor. Sem os dois valores do Vault ele para e não cria nada.
--  4. Teste de cada job (fim do arquivo).
--
-- Pode rodar de novo: cron.schedule com um nome que já existe substitui o job.
-- Horários em UTC (Brasília + 3 horas). Nenhum endereço nem segredo aqui: os jobs leem do Vault.
-- Mudou um job? Mude aqui, no cabeçalho da função que ele chama e na aba Crons da Ajuda.
-- Histórico:
-- - 01/01/2027: ip_geo_cache_cleanup usa a validade da tela Parâmetros e, sem ela, o padrão da app_setting_rules (antes, 24 fixo).
-- - 01/01/2027: job ip_geo_cache_cleanup, de hora em hora, que apaga os IPs vencidos do cache de IPs.
-- =============================================================================
begin;

do $check$
begin
  if (select count(*) from vault.secrets where name in ('project_self_url', 'cron_signing_secret')) < 2 then
    raise exception 'Vault incompleto: crie project_self_url e cron_signing_secret antes dos crons.';
  end if;
end
$check$;

-- processar-notificacoes-pendentes: a cada minuto; envia os e-mails da fila (notification-dispatcher)
select cron.schedule('processar-notificacoes-pendentes', '* * * * *', $cron$
WITH params AS (
  SELECT extract(epoch FROM now())::bigint::text AS ts,
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_signing_secret') AS secret,
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_self_url') AS base_url
)
SELECT net.http_post(
  url := p.base_url || '/functions/v1/notification-dispatcher',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-timestamp', p.ts,
    'x-signature', encode(hmac('cron:v1|notification-dispatcher|' || p.ts, p.secret, 'sha256'), 'hex')),
  body := '{}'::jsonb)
FROM params p;
$cron$);

-- resolver-geo-login-history: a cada 5 minutos; completa a cidade dos acessos ao backoffice (log-access)
select cron.schedule('resolver-geo-login-history', '*/5 * * * *', $cron$
WITH params AS (
  SELECT extract(epoch FROM now())::bigint::text AS ts,
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_signing_secret') AS secret,
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_self_url') AS base_url
)
SELECT net.http_post(
  url := p.base_url || '/functions/v1/log-access',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-timestamp', p.ts,
    'x-signature', encode(hmac('cron:v1|log-access|' || p.ts, p.secret, 'sha256'), 'hex')),
  body := '{}'::jsonb)
FROM params p;
$cron$);

-- screening-daily: todo dia, 20:00 de Brasília; busca diária do Screening e e-mail de resumo (screening-daily)
select cron.schedule('screening-daily', '0 23 * * *', $cron$
WITH params AS (
  SELECT extract(epoch FROM now())::bigint::text AS ts,
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_signing_secret') AS secret,
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_self_url') AS base_url
)
SELECT net.http_post(
  url := p.base_url || '/functions/v1/screening-daily',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-timestamp', p.ts,
    'x-signature', encode(hmac('cron:v1|screening-daily|' || p.ts, p.secret, 'sha256'), 'hex')),
  body := '{}'::jsonb,
  timeout_milliseconds := 10000)
FROM params p;
$cron$);

-- edge_rate_limits_cleanup: todo dia, 00:00 de Brasília; apaga contadores (1 dia) e bloqueios (90 dias) do rate limit
select cron.schedule('edge_rate_limits_cleanup', '0 3 * * *', $cron$
    delete from public.edge_rate_limits where window_start < now() - interval '1 day';
    delete from public.edge_rate_limit_blocks where window_start < now() - interval '90 days';
$cron$);

-- ip_geo_cache_cleanup: de hora em hora, no minuto 17; apaga do cache de IPs o que passou da validade (app_settings
-- ip_geo_cache.validity_hours, que muda na tela Parâmetros; sem o parâmetro, o padrão da app_setting_rules).
-- Cabeçalho de _shared/infrastructure.ts.
select cron.schedule('ip_geo_cache_cleanup', '17 * * * *', $cron$
    delete from public.ip_geo_cache
     where resolved_at < now() - make_interval(hours => (
       select (coalesce(s.value, r.default_value) #>> '{}')::integer
         from public.app_setting_rules() r
         left join public.app_settings s on s.key = r.key
        where r.key = 'ip_geo_cache.validity_hours'));
$cron$);

-- limpar-net-http-response: todo dia, 00:00 de Brasília; apaga respostas das chamadas dos crons com mais de 1 dia
select cron.schedule('limpar-net-http-response', '0 3 * * *', $cron$DELETE FROM net._http_response WHERE created < now() - interval '1 day';$cron$);

-- purge-cron-job-details: todo dia, 00:00 de Brasília; apaga o histórico de execução com mais de 7 dias
select cron.schedule('purge-cron-job-details', '0 3 * * *', $cron$DELETE FROM cron.job_run_details WHERE start_time < now() - interval '7 days';$cron$);

-- limpar-logs-cron-diario: todo dia, 00:30 de Brasília; libera o espaço do histórico apagado pelo job anterior
select cron.schedule('limpar-logs-cron-diario', '30 3 * * *', $cron$VACUUM cron.job_run_details$cron$);

commit;

-- Conferir: 8 linhas, todas com active = true
select jobname, schedule, active from cron.job order by jobname;

-- Teste, um job por vez (tirar o "--" e trocar o nome):
--   do $$ begin execute (select command from cron.job where jobname = '<nome>'); end $$;
--   Nos três que chamam função, ver a resposta: 200 ou 202 = certo; 401 = segredo diferente nos dois cofres.
--   select created, status_code, left(content, 200) from net._http_response order by created desc limit 5;
--   screening-daily: dispara a busca completa e o e-mail de resumo.
--   limpar-logs-cron-diario: o "do" não aceita VACUUM; rodar sozinho: vacuum cron.job_run_details;
