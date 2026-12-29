-- ─────────────────────────────────────────────────────────
-- 119_insurance_step_skipped
--
-- Liability insurance is an optional item on the Tidy Pro
-- dashboard's onboarding card, after the background check.
-- Skipping it takes it off the card for good, on every device
-- (lib/onboardingStepper.ts INSURANCE_STEP). They can still add
-- insurance any time from Profile → Insurance.
-- ─────────────────────────────────────────────────────────

ALTER TABLE tidypro_profiles ADD COLUMN IF NOT EXISTS insurance_step_skipped_at timestamptz;
