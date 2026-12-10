-- ─────────────────────────────────────────────────────────
-- 112_request_response_windows
--
-- A Tidy Pro has a set time to answer a booking request: 2
-- hours if the booking was under 24 hours away when it was
-- sent, 6 hours for 24-48 hours, 12 hours beyond that. They're
-- reminded halfway through and again shortly before the end;
-- each reminder is recorded here so it only goes out once.
-- When the time runs out, the request ends like a decline and
-- the customer can choose a replacement. See
-- lib/requestResponseWindow.ts.
--
-- customer_text_queue holds texts kept back during the
-- customer's quiet hours (9 p.m. - 9 a.m. local), sent at
-- send_after if they still apply (lib/customerTextQueue.ts).
-- Admin only: RLS on, no policies (service role only).
--
-- Checks every minute using the job runner from
-- 027_scheduled_jobs. Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS response_reminder_sent_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS response_final_reminder_sent_at timestamptz;

-- When a request's time to answer started counting, if not when it was sent
-- (created_at). Set here for requests already waiting when this goes live, so
-- their Tidy Pros get the full time and reminders instead of the request
-- expiring on the first run. Only when the column is first added, so
-- re-running doesn't restart anyone's time.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'response_window_started_at'
  ) THEN
    ALTER TABLE bookings ADD COLUMN response_window_started_at timestamptz;
    UPDATE bookings SET response_window_started_at = now() WHERE status = 'pending';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS bookings_pending_requests_idx ON bookings (created_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS customer_text_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES bookings(id) ON DELETE CASCADE,
  -- Why it was held, so the sender knows what to check before sending.
  kind text NOT NULL,
  payload jsonb NOT NULL,
  send_after timestamptz NOT NULL,
  sent_at timestamptz,
  skipped_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_text_queue_due_idx ON customer_text_queue (send_after) WHERE sent_at IS NULL AND skipped_at IS NULL;

ALTER TABLE customer_text_queue ENABLE ROW LEVEL SECURITY;

SELECT cron.schedule('tydio-request-response-windows', '* * * * *', $$SELECT public.run_scheduled_job('/api/cron/request-response-windows')$$);

NOTIFY pgrst, 'reload schema';
