-- ─────────────────────────────────────────────────────────
-- 108_recovery_email_opens
--
-- Email opens for abandoned booking reminders (106). Brevo
-- tracks opens itself; the booking recovery cron reads its
-- "opened" events and records the first one here, so the
-- admin Abandoned Carts page can show who opened each
-- reminder email.
--
-- brevo_message_id is Brevo's id for the email, saved as it's
-- sent. Emails sent before this migration have none and are
-- matched by address, subject and time instead.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

ALTER TABLE booking_recovery_messages
  ADD COLUMN IF NOT EXISTS brevo_message_id text,
  ADD COLUMN IF NOT EXISTS first_opened_at timestamptz;

NOTIFY pgrst, 'reload schema';
