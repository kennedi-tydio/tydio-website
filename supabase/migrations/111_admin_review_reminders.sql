-- ─────────────────────────────────────────────────────────
-- 111_admin_review_reminders
--
-- Recurring admin to-dos, one row per reminder. The admin
-- Abandoned Carts page outlines the "Message versions" card in
-- red once 30 days have passed since reviewed_at, asking the
-- admin to review and adjust the booking recovery messages;
-- "Mark reviewed" sets reviewed_at to now and the 30 days
-- start over. See lib/adminReviewReminders.ts.
--
-- Seeded with the day booking recovery went live (106), so the
-- first review is due 30 days after launch.
--
-- Admin only: RLS on, no policies (service role only).
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS admin_review_reminders (
  key text PRIMARY KEY,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE admin_review_reminders ENABLE ROW LEVEL SECURITY;

INSERT INTO admin_review_reminders (key, reviewed_at)
VALUES ('recovery_messages', '2026-12-01T00:00:00Z')
ON CONFLICT (key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
