-- ─────────────────────────────────────────────────────────
-- 106_booking_recovery
--
-- Abandoned booking recovery. When a customer sees their
-- price (a pricing_quotes row, 081) and leaves without
-- booking, they get up to three reminders, timed from the
-- last price they saw:
--   push_30m   push, 30 minutes after
--   email_2h   email, 2 hours after
--   push_24h   push, 24 hours after
-- Standard / Deep Cleaning quotes suggest Tidy Tasks as a
-- cheaper option; Tidy Task quotes get reminders about their
-- own tasks instead. Never by text.
--
-- One sequence per customer every 7 days. Booking anything
-- (or asking a Tidy Pro for a quote) stops it. Nothing is sent
-- 9 p.m. – 9 a.m. in the customer's local time, and a step
-- that's been overtaken by the next one is skipped rather than
-- sent late. A booking placed within 7 days of a reminder
-- going out counts as recovered, with its revenue.
--
-- Every step has three versions of its copy; each send picks
-- one at random and records it (variant), so the admin page
-- can compare them.
--
-- Each reminder gets its own click token, so clicks on the
-- push or either email button are counted
-- (/api/recovery/click). Everything is also sent to PostHog
-- (booking_recovery_* events). See lib/bookingRecovery.ts.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS booking_recovery_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- The quote that started it. One sequence per quote at most.
  quote_id uuid REFERENCES pricing_quotes(id) ON DELETE SET NULL,
  -- What they were booking: a Standard / Deep Cleaning, or only Tidy Tasks.
  -- Follows their latest quote while reminders are still going out.
  kind text NOT NULL CHECK (kind IN ('full_service', 'tidy_tasks')),
  -- When they first saw the price that started it: bookings from then on stop it.
  quote_first_viewed_at timestamptz NOT NULL,
  -- The last price they saw. Each step is timed from this, so coming back to look
  -- again pushes the remaining reminders back.
  anchor_at timestamptz NOT NULL,
  time_zone text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled', 'recovered')),
  cancel_reason text,
  recovered_booking_id uuid REFERENCES bookings(id) ON DELETE SET NULL,
  recovered_at timestamptz,
  recovered_revenue numeric(10, 2),
  recovered_kind text CHECK (recovered_kind IN ('full_service', 'tidy_tasks')),
  -- They'd tapped a reminder before booking.
  recovered_after_click boolean,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS booking_recovery_sequences_quote_idx
  ON booking_recovery_sequences (quote_id);

-- The 7-day limit and the booking hook's lookup.
CREATE INDEX IF NOT EXISTS booking_recovery_sequences_customer_idx
  ON booking_recovery_sequences (customer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS booking_recovery_sequences_active_idx
  ON booking_recovery_sequences (anchor_at)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS booking_recovery_sequences_created_idx
  ON booking_recovery_sequences (created_at DESC);

ALTER TABLE booking_recovery_sequences ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS booking_recovery_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence_id uuid NOT NULL REFERENCES booking_recovery_sequences(id) ON DELETE CASCADE,
  customer_user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  step text NOT NULL CHECK (step IN ('push_30m', 'email_2h', 'push_24h')),
  channel text NOT NULL CHECK (channel IN ('push', 'email')),
  -- Which copy went out (the sequence's kind at the time).
  kind text NOT NULL CHECK (kind IN ('full_service', 'tidy_tasks')),
  -- Each step has three versions of its copy, one picked at random per send.
  -- Null for a step that was skipped before any copy was chosen.
  variant smallint CHECK (variant BETWEEN 1 AND 3),
  -- 'sending' claims the step before anything goes out, so it's never sent twice.
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'skipped', 'failed')),
  -- Why a step was skipped: outdated, push_off, no_push_device, email_off, no_email.
  skip_reason text,
  -- Push: devices the push service accepted it for.
  devices integer,
  click_token text NOT NULL,
  first_clicked_at timestamptz,
  click_count integer NOT NULL DEFAULT 0,
  -- Push: 'push'. Email: 'continue' or 'tidy_tasks'.
  last_cta text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS booking_recovery_messages_step_idx
  ON booking_recovery_messages (sequence_id, step);

CREATE UNIQUE INDEX IF NOT EXISTS booking_recovery_messages_token_idx
  ON booking_recovery_messages (click_token);

ALTER TABLE booking_recovery_messages ENABLE ROW LEVEL SECURITY;

-- Every 5 minutes.
SELECT cron.unschedule('tydio-booking-recovery')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'tydio-booking-recovery');
SELECT cron.schedule('tydio-booking-recovery', '*/5 * * * *', $$SELECT public.run_scheduled_job('/api/cron/booking-recovery')$$);

NOTIFY pgrst, 'reload schema';
