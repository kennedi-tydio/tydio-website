-- ─────────────────────────────────────────────────────────
-- 113_unanswered_request_reports
--
-- Unanswered booking request policy (lib/unansweredRequestPolicy).
-- Each request a Tidy Pro lets expire without accepting or declining
-- files a risk_events row with event_type 'request_unanswered',
-- shown on /admin/reports. The first is a warning, the second
-- deactivates the account.
--
-- One report per request: the expiry can be reached from the
-- response window job and the acceptance cutoff job, so this index
-- makes sure only one of them files it (and sends the notice).
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

CREATE UNIQUE INDEX IF NOT EXISTS risk_events_request_unanswered_once
  ON risk_events (booking_id, user_id)
  WHERE event_type = 'request_unanswered';

NOTIFY pgrst, 'reload schema';
