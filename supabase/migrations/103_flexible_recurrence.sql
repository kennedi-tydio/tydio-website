-- ─────────────────────────────────────────────────────────
-- 103_flexible_recurrence
--
-- Recurring bookings can repeat on chosen days of the week every
-- N weeks, or every N days, not just every 1, 2 or 4 weeks on
-- one weekday. The rule is stored as a short string in the same
-- columns (see lib/recurrence.ts):
--
--   w<N>:<days>   every N weeks (1–8) on those weekdays, 0 = Sunday
--   d<N>          every N days (1–6)
--
-- 'weekly', 'biweekly' and 'every_4_weeks' stay valid, so
-- existing series and drafts need no change.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

DO $$
DECLARE
  c record;
BEGIN
  -- The CHECKs from 069 were created inline, so their names are generated.
  FOR c IN
    SELECT con.conname, rel.relname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = rel.relnamespace
    WHERE ns.nspname = 'public'
      AND con.contype = 'c'
      AND (
        (rel.relname = 'booking_drafts' AND pg_get_constraintdef(con.oid) LIKE '%recurrence_frequency%')
        OR (rel.relname = 'recurring_bookings' AND pg_get_constraintdef(con.oid) LIKE '%frequency%')
      )
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c.relname, c.conname);
  END LOOP;
END $$;

ALTER TABLE booking_drafts
  ADD CONSTRAINT booking_drafts_recurrence_frequency_check
  CHECK (recurrence_frequency ~ '^(weekly|biweekly|every_4_weeks|w[1-8]:[0-6](,[0-6]){0,6}|d[1-6])$');

ALTER TABLE recurring_bookings
  ADD CONSTRAINT recurring_bookings_frequency_check
  CHECK (frequency ~ '^(weekly|biweekly|every_4_weeks|w[1-8]:[0-6](,[0-6]){0,6}|d[1-6])$');

NOTIFY pgrst, 'reload schema';
