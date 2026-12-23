-- =============================================================================
-- Tela "Origem" do backoffice (/backoffice/origin): RPC get_backoffice_visit_origins.
--
-- Conta as visitas ao site (visits) por país, UF e município: por dia no período dos gráficos
-- (mês de referência inteiro ou, no mês em andamento, os últimos 31 dias) e por mês nos 6 meses
-- até o mês de referência. Datas no horário de São Paulo. Só admin. Devolve apenas
-- totais: nenhum IP, documento ou outro dado pessoal (por isso não chama log_pii_view).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_backoffice_visit_origins(p_reference_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor RECORD;
  v_today DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_current_month DATE := date_trunc('month', v_today)::date;
  v_first_month DATE;
  v_month DATE;
  v_table_start DATE;
  v_chart_start DATE;
  v_chart_end DATE;
  v_rows JSONB;
BEGIN
  SELECT * INTO v_actor FROM public.current_backoffice_actor();
  IF v_actor.role IS NULL OR v_actor.role != 'admin' THEN
    RETURN NULL;
  END IF;

  SELECT date_trunc('month', min(v.created_at) AT TIME ZONE 'America/Sao_Paulo')::date INTO v_first_month FROM visits v;
  v_first_month := COALESCE(v_first_month, v_current_month);

  -- Mês pedido, sempre entre a primeira visita e o mês atual.
  v_month := date_trunc('month', COALESCE(p_reference_month, v_current_month))::date;
  v_month := GREATEST(LEAST(v_month, v_current_month), v_first_month);
  v_table_start := (v_month - INTERVAL '5 months')::date;

  -- Gráficos: mês inteiro; mês em andamento = últimos 31 dias, contando hoje.
  IF v_month = v_current_month THEN
    v_chart_start := v_today - 30;
    v_chart_end := v_today;
  ELSE
    v_chart_start := v_month;
    v_chart_end := (v_month + INTERVAL '1 month' - INTERVAL '1 day')::date;
  END IF;

  WITH located AS (
    -- "N/A", vazio e IP local = sem localização (null; a tela mostra "Não identificado").
    SELECT
      CASE WHEN v.country IN ('', 'N/A', 'LOCAL') THEN NULL ELSE v.country END AS country,
      CASE WHEN v.state IN ('', 'N/A', 'Ambiente Local') THEN NULL ELSE v.state END AS state,
      CASE WHEN v.city IN ('', 'N/A', 'Localhost') THEN NULL ELSE v.city END AS city,
      (v.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS visit_day
    FROM visits v
    WHERE v.created_at >= (LEAST(v_table_start, v_chart_start)::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND v.created_at < ((v_month + INTERVAL '1 month')::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ), daily AS (
    SELECT l.country, l.state, l.city, l.visit_day,
      date_trunc('month', l.visit_day)::date AS visit_month, count(*) AS visit_count
    FROM located l
    GROUP BY l.country, l.state, l.city, l.visit_day
  ), grouped AS (
    SELECT d.country, d.state, d.city,
      -- Gráficos: {"AAAA-MM-DD": visitas}, só os dias com visita.
      COALESCE(jsonb_object_agg(d.visit_day, d.visit_count)
        FILTER (WHERE d.visit_day BETWEEN v_chart_start AND v_chart_end), '{}'::jsonb) AS day_counts,
      -- Tabelas: lista de 6 meses, do mais antigo para o mês de referência.
      jsonb_build_array(
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = v_table_start), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '1 month')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '2 months')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '3 months')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = (v_table_start + INTERVAL '4 months')::date), 0),
        COALESCE(sum(d.visit_count) FILTER (WHERE d.visit_month = v_month), 0)
      ) AS month_counts
    FROM daily d
    GROUP BY d.country, d.state, d.city
  )
  SELECT jsonb_agg(jsonb_build_object(
    'country', g.country, 'state', g.state, 'city', g.city,
    'day_counts', g.day_counts, 'month_counts', g.month_counts
  )) INTO v_rows FROM grouped g;

  RETURN jsonb_build_object(
    'first_month', v_first_month,
    'current_month', v_current_month,
    'reference_month', v_month,
    'chart_start', v_chart_start,
    'chart_end', v_chart_end,
    'rows', COALESCE(v_rows, '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_backoffice_visit_origins(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_backoffice_visit_origins(date) TO authenticated;
