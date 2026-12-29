-- ─────────────────────────────────────────────────────────
-- 120_onboarding_complete_seen
--
-- When a Tidy Pro finishes onboarding, the dashboard's
-- onboarding card shows "100% complete" once, then never again
-- (app/pro/dashboard/OnboardingProgressCard.tsx). This records
-- that they've seen it.
--
-- Tidy Pros who had already finished onboarding before this
-- (onboarding_completed_notified_at set) are marked as seen, so
-- they don't get a surprise "100%" card.
-- ─────────────────────────────────────────────────────────

ALTER TABLE tidypro_profiles ADD COLUMN IF NOT EXISTS onboarding_complete_seen_at timestamptz;

UPDATE tidypro_profiles
SET onboarding_complete_seen_at = onboarding_completed_notified_at
WHERE onboarding_complete_seen_at IS NULL
  AND onboarding_completed_notified_at IS NOT NULL;
