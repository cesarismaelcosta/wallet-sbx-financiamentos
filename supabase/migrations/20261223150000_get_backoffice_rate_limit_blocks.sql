-- =============================================================================
-- Tela "Rate limit" do backoffice (/backoffice/rate-limit): duas RPCs de leitura.
--
-- 1) get_backoffice_rate_limit_blocks: estouros de limite de todas as Edge Functions
--    (edge_rate_limit_blocks), com a chave separada em função e IP.
-- 2) get_backoffice_ip_transactions: visitas ao site (visits) e acessos ao backoffice
--    (login_history) de um IP, numa lista só, por data.
--
-- Só admin. A segunda devolve o e-mail do usuário do backoffice, como a Auditoria já faz;
-- nenhuma devolve dado pessoal de cliente (por isso não chamam log_pii_view).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_backoffice_rate_limit_blocks(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_search text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor RECORD;
  v_pattern TEXT;
  v_result JSONB;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
    RETURN NULL;
  END IF;

  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  p_offset := GREATEST(COALESCE(p_offset, 0), 0);
  -- % e _ digitados na busca valem como texto, não como curinga.
  v_pattern := '%' || replace(replace(replace(NULLIF(btrim(p_search), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  WITH blocks AS (
    -- bucket_key = "função:IP". Corta só no primeiro ":", porque IPv6 também tem ":".
    SELECT
      split_part(b.bucket_key, ':', 1) AS function_name,
      substr(b.bucket_key, strpos(b.bucket_key, ':') + 1) AS ip_address,
      b.window_start, b.blocked_count, b.max_requests, b.window_seconds, b.last_blocked_at
    FROM edge_rate_limit_blocks b
    WHERE (p_date_from IS NULL OR b.last_blocked_at >= p_date_from)
      AND (p_date_to IS NULL OR b.last_blocked_at <= p_date_to)
  ), filtered AS (
    SELECT * FROM blocks k
    WHERE v_pattern IS NULL OR k.function_name ILIKE v_pattern OR k.ip_address ILIKE v_pattern
  ), paged AS (
    SELECT * FROM filtered f
    ORDER BY f.last_blocked_at DESC, f.function_name, f.ip_address
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'blocked_calls', (SELECT COALESCE(sum(f.blocked_count), 0) FROM filtered f),
    'unique_functions', (SELECT count(DISTINCT f.function_name) FROM filtered f),
    'unique_ips', (SELECT count(DISTINCT f.ip_address) FROM filtered f),
    'rows', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.last_blocked_at DESC, p.function_name, p.ip_address) FROM paged p), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_backoffice_ip_transactions(p_ip_address text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor RECORD;
  v_result JSONB;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
    RETURN NULL;
  END IF;

  p_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  p_offset := GREATEST(COALESCE(p_offset, 0), 0);

  WITH transactions AS (
    -- Endereço sem o que vem depois de "?" (pode ter identificadores da sessão).
    SELECT v.id, 'visit' AS source, v.created_at, v.action AS event, NULL::boolean AS success,
      split_part(v.target_url, '?', 1) AS page, NULL::text AS email,
      v.country, v.state, v.city, v.device_type, v.operating_system
    FROM visits v
    WHERE v.ip_address = p_ip_address
    UNION ALL
    SELECT lh.id, 'backoffice', lh.created_at, lh.event, lh.success,
      split_part(lh.origin_page, '?', 1), lh.email,
      lh.country, lh.state, lh.city, lh.device_type, lh.operating_system
    FROM login_history lh
    WHERE lh.ip_address = p_ip_address
  ), paged AS (
    SELECT * FROM transactions t
    ORDER BY t.created_at DESC, t.id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM transactions),
    'rows', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC, p.id) FROM paged p), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_backoffice_rate_limit_blocks(integer, integer, timestamp with time zone, timestamp with time zone, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_backoffice_rate_limit_blocks(integer, integer, timestamp with time zone, timestamp with time zone, text) TO authenticated;
REVOKE ALL ON FUNCTION public.get_backoffice_ip_transactions(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_backoffice_ip_transactions(text, integer, integer) TO authenticated;
