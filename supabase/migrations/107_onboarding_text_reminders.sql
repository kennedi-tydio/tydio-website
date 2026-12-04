-- 107_onboarding_text_reminders
--
-- Records when a Tidy Pro who hasn't finished onboarding was texted a
-- reminder (the first, then a final one at least 4 days later), so each
-- text goes out once. Kept apart from the email columns in 051: the
-- emails stop 14 days after sign-up, but Tidy Pros who signed up earlier
-- only ever got emails, so they get the two texts too, whatever their
-- age. Sent by the same daily job (tydio-onboarding-reminders).
--
-- Safe to re-run (idempotent).

ALTER TABLE tidypro_profiles ADD COLUMN IF NOT EXISTS onboarding_text_sent_at timestamptz;
ALTER TABLE tidypro_profiles ADD COLUMN IF NOT EXISTS onboarding_final_text_sent_at timestamptz;

NOTIFY pgrst, 'reload schema';
