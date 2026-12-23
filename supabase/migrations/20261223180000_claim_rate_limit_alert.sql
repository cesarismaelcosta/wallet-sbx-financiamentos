-- =============================================================================
-- Alerta de limite de chamadas: no máximo um por hora para cada função e IP.
--
-- claim_rate_limit_alert (versão 1): reserva a vez de mandar o alerta. Devolve true para quem
-- reservou e false se já houve alerta dessa chave na última hora. Vale para todas as instâncias.
-- Usa uma linha de edge_rate_limits com a chave 'alert:<função>:<ip>' (a limpeza diária já a apaga);
-- não grava em edge_rate_limit_blocks, então não aparece na tela Rate limit.
-- Só as Edge Functions chamam (service_role), em _shared/rate-limit.ts.
-- =============================================================================
create or replace function public.claim_rate_limit_alert(p_bucket_key text)
returns boolean
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  insert into public.edge_rate_limits (bucket_key, window_start, request_count)
  values ('alert:' || p_bucket_key, now(), 1)
  on conflict (bucket_key) do update set window_start = now(), request_count = 1
    where public.edge_rate_limits.window_start <= now() - interval '1 hour';
  return found;
end;
$$;

revoke all on function public.claim_rate_limit_alert(text) from public, anon, authenticated;
grant execute on function public.claim_rate_limit_alert(text) to service_role;
