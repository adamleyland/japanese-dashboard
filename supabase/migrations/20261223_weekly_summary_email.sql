-- Weekly summary email tracking table, aggregation RPC, and RLS cleanup for legacy empty dictionary tables

ALTER TABLE IF EXISTS public.words ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.examples ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.user_carousel ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.user_vocabulary ENABLE ROW LEVEL SECURITY;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.weekly_email_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  week_key text NOT NULL,
  is_test boolean NOT NULL DEFAULT false,
  resend_email_id text,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_weekly_email_runs_user_week
  ON public.weekly_email_runs (user_id, week_key, is_test, sent_at DESC);

ALTER TABLE public.weekly_email_runs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.get_weekly_summary_stats(
  p_user_id uuid,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
WITH bounds AS (
  SELECT
    p_now AS now_ts,
    p_now - interval '7 days' AS week_start,
    p_now - interval '14 days' AS prev_week_start
),
deduped AS (
  SELECT
    metric,
    amount::double precision AS amount,
    unit,
    kind,
    source,
    note,
    created_at,
    (created_at AT TIME ZONE 'Europe/London')::date AS london_day
  FROM (
    SELECT
      te.*,
      CASE
        WHEN te.client_event_id IS NULL THEN 1
        ELSE row_number() OVER (PARTITION BY te.client_event_id ORDER BY te.created_at ASC, te.id ASC)
      END AS rn
    FROM public.tracking_events te
    WHERE te.user_id = p_user_id
      AND te.amount IS NOT NULL
      AND te.amount <> 0
  ) s
  WHERE s.rn = 1
),
agg_all AS (
  SELECT
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'listening' AND unit = 'hours'), 0)) AS listening_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'shadowing' AND unit = 'hours'), 0)) AS shadowing_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'gaming' AND unit = 'hours'), 0)) AS gaming_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'listening' AND unit = 'hours' AND source IN ('youtube', 'youtube_v2', 'shorts', 'youtube-shorts')), 0) * 60) AS youtube_minutes,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'reading'), 0)) AS reading_words,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'writing'), 0)) AS writing_words,
    COUNT(DISTINCT lower(regexp_replace(btrim(note), '\s+', ' ', 'g'))) FILTER (WHERE metric = 'reading' AND source = 'kotonoha_reader' AND amount > 0 AND btrim(COALESCE(note, '')) <> '')
      + COUNT(*) FILTER (WHERE metric = 'reading' AND source = 'kotonoha_reader' AND amount > 0 AND btrim(COALESCE(note, '')) = '') AS articles_count,
    COUNT(*) FILTER (WHERE metric = 'writing' AND amount > 0 AND source IN ('kotonoha_retell', 'kotonoha_retell_dictated')) AS retell_count,
    COUNT(*) FILTER (WHERE metric = 'writing' AND amount > 0 AND source = 'kotonoha_retell_dictated') AS dictated_count
  FROM deduped
),
agg_before AS (
  SELECT
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'listening' AND unit = 'hours'), 0)) AS listening_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'shadowing' AND unit = 'hours'), 0)) AS shadowing_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'gaming' AND unit = 'hours'), 0)) AS gaming_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'listening' AND unit = 'hours' AND source IN ('youtube', 'youtube_v2', 'shorts', 'youtube-shorts')), 0) * 60) AS youtube_minutes,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'reading'), 0)) AS reading_words,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'writing'), 0)) AS writing_words,
    COUNT(DISTINCT lower(regexp_replace(btrim(note), '\s+', ' ', 'g'))) FILTER (WHERE metric = 'reading' AND source = 'kotonoha_reader' AND amount > 0 AND btrim(COALESCE(note, '')) <> '')
      + COUNT(*) FILTER (WHERE metric = 'reading' AND source = 'kotonoha_reader' AND amount > 0 AND btrim(COALESCE(note, '')) = '') AS articles_count,
    COUNT(*) FILTER (WHERE metric = 'writing' AND amount > 0 AND source IN ('kotonoha_retell', 'kotonoha_retell_dictated')) AS retell_count,
    COUNT(*) FILTER (WHERE metric = 'writing' AND amount > 0 AND source = 'kotonoha_retell_dictated') AS dictated_count
  FROM deduped, bounds
  WHERE created_at < bounds.week_start
),
agg_week AS (
  SELECT
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'listening' AND unit = 'hours'), 0)) AS listening_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'shadowing' AND unit = 'hours'), 0)) AS shadowing_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'gaming' AND unit = 'hours'), 0)) AS gaming_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'listening' AND unit = 'hours' AND source IN ('youtube', 'youtube_v2', 'shorts', 'youtube-shorts')), 0) * 60) AS youtube_minutes,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'reading'), 0)) AS reading_words,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'writing'), 0)) AS writing_words,
    COUNT(DISTINCT lower(regexp_replace(btrim(note), '\s+', ' ', 'g'))) FILTER (WHERE metric = 'reading' AND source = 'kotonoha_reader' AND amount > 0 AND btrim(COALESCE(note, '')) <> '')
      + COUNT(*) FILTER (WHERE metric = 'reading' AND source = 'kotonoha_reader' AND amount > 0 AND btrim(COALESCE(note, '')) = '') AS articles_count,
    COALESCE(array_agg(DISTINCT btrim(note)) FILTER (WHERE metric = 'reading' AND source = 'kotonoha_reader' AND amount > 0 AND btrim(COALESCE(note, '')) <> ''), ARRAY[]::text[]) AS article_titles,
    COUNT(*) FILTER (WHERE metric = 'writing' AND amount > 0 AND source IN ('kotonoha_retell', 'kotonoha_retell_dictated')) AS retell_count,
    COUNT(*) FILTER (WHERE metric = 'writing' AND amount > 0 AND source = 'kotonoha_retell_dictated') AS dictated_count,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'reading' AND source IN ('sushi_recall', 'sushi_game') AND amount > 0), 0)) AS kaiten_logged_words,
    COUNT(DISTINCT london_day) FILTER (WHERE kind = 'session' AND amount > 0) AS active_days
  FROM deduped, bounds
  WHERE created_at >= bounds.week_start AND created_at <= bounds.now_ts
),
agg_prev_week AS (
  SELECT
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'listening' AND unit = 'hours'), 0)) AS listening_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'shadowing' AND unit = 'hours'), 0)) AS shadowing_hours,
    GREATEST(0, COALESCE(SUM(amount) FILTER (WHERE metric = 'gaming' AND unit = 'hours'), 0)) AS gaming_hours
  FROM deduped, bounds
  WHERE created_at >= bounds.prev_week_start AND created_at < bounds.week_start
),
session_days AS (
  SELECT DISTINCT london_day
  FROM deduped
  WHERE kind = 'session' AND amount > 0
),
streak_anchor AS (
  SELECT
    CASE
      WHEN EXISTS (SELECT 1 FROM session_days WHERE london_day = (p_now AT TIME ZONE 'Europe/London')::date)
        THEN (p_now AT TIME ZONE 'Europe/London')::date
      ELSE ((p_now AT TIME ZONE 'Europe/London')::date - 1)
    END AS anchor_day
),
numbered_days AS (
  SELECT
    sd.london_day,
    (sa.anchor_day - sd.london_day) AS diff,
    row_number() OVER (ORDER BY sd.london_day DESC) - 1 AS rn
  FROM session_days sd, streak_anchor sa
  WHERE sd.london_day <= sa.anchor_day
),
streak_calc AS (
  SELECT COUNT(*) AS streak_days
  FROM numbered_days
  WHERE diff = rn
)
SELECT jsonb_build_object(
  'all_time', to_jsonb(agg_all.*),
  'before_this_week', to_jsonb(agg_before.*),
  'this_week', to_jsonb(agg_week.*),
  'prev_week', to_jsonb(agg_prev_week.*),
  'streak_days', (SELECT streak_days FROM streak_calc)
)
FROM agg_all, agg_before, agg_week, agg_prev_week;
$$;

REVOKE ALL ON FUNCTION public.get_weekly_summary_stats(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_weekly_summary_stats(uuid, timestamptz) TO service_role;
