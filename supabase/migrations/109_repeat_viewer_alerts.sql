-- ─────────────────────────────────────────────────────────
-- 109_repeat_viewer_alerts
--
-- When a customer has looked at the price of a cart they
-- abandoned more than 3 times (pricing_quotes.view_count, 081)
-- without booking, the abandoned-quotes cron emails
-- kennedicoats@tydioapp.com their name, email and view count,
-- suggesting a 15% discount. Once per cart; this records when.
-- See lib/pricingQuotes.ts (checkRepeatViewers).
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

ALTER TABLE pricing_quotes
  ADD COLUMN IF NOT EXISTS repeat_viewer_notified_at timestamptz;

NOTIFY pgrst, 'reload schema';
