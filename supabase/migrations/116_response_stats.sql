-- ─────────────────────────────────────────────────────────
-- 116_response_stats
--
-- A Tidy Pro's average response time and response rate, shown
-- on their profile and in admin, and used to rank search results
-- (lib/responseStats.ts).
--
-- bookings.responded_at
--   When the Tidy Pro first answered the request: accepted it,
--   declined it with the Decline button, or suggested another
--   start time. Set by the app, never overwritten. Null for a
--   request they never answered, and for accepts from before this
--   migration (nothing recorded when those happened). A decline an
--   admin action made for them (a ban) is left null too.
--
--   Backfilled from what was recorded: the decline reason they
--   gave (booking_declines, 088) and suggested start times
--   (booking_messages kind 'time_proposal').
--
-- tidypro_response_stats, per Tidy Pro, over requests they were
-- actually sent (not auto_accepted recurring visits, 077):
--   answered_count     accepted, declined, or a time suggested
--   unanswered_count   ran out of time: their response window
--                      (decision_status 'expired', 112) or the
--                      1-hour cutoff ('no_response'), with no
--                      suggested time
--   timed_count        answered with a known responded_at
--   avg_response_minutes  mean of responded_at - created_at over
--                      those (each request is its own row,
--                      inserted when it's sent)
-- Requests the customer canceled or another Tidy Pro took first
-- count neither way.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS responded_at timestamptz;

WITH first_answer AS (
  SELECT booking_id, min(at) AS at
  FROM (
    SELECT d.booking_id, d.created_at AS at
    FROM booking_declines d
    UNION ALL
    SELECT m.booking_id, m.created_at AS at
    FROM booking_messages m
    WHERE m.kind = 'time_proposal' AND m.sender_role = 'TIDYPRO'
  ) answers
  GROUP BY booking_id
)
UPDATE bookings b
SET responded_at = f.at
FROM first_answer f
WHERE b.id = f.booking_id
  AND b.responded_at IS NULL
  AND f.at >= b.created_at;

CREATE OR REPLACE VIEW tidypro_response_stats
WITH (security_invoker = true) AS
WITH requests AS (
  SELECT
    tidy_pro_id,
    created_at,
    responded_at,
    (responded_at IS NOT NULL OR decision_status IN ('accepted', 'declined')) AS answered,
    (decision_status = 'expired' OR (decision_status = 'pending' AND cancelled_reason = 'no_response')) AS ran_out
  FROM bookings
  WHERE tidy_pro_id IS NOT NULL
    AND NOT auto_accepted
)
SELECT
  tidy_pro_id,
  count(*) FILTER (WHERE answered)::int AS answered_count,
  count(*) FILTER (WHERE ran_out AND NOT answered)::int AS unanswered_count,
  count(*) FILTER (WHERE responded_at IS NOT NULL)::int AS timed_count,
  avg(greatest(0, extract(epoch FROM responded_at - created_at) / 60))
    FILTER (WHERE responded_at IS NOT NULL)::float8 AS avg_response_minutes
FROM requests
WHERE answered OR ran_out
GROUP BY tidy_pro_id;

REVOKE ALL ON tidypro_response_stats FROM anon, authenticated;
GRANT SELECT ON tidypro_response_stats TO service_role;

NOTIFY pgrst, 'reload schema';
