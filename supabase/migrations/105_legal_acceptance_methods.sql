-- ─────────────────────────────────────────────────────────
-- 105_legal_acceptance_methods
--
-- Two more ways a Terms / Privacy acceptance is logged in legal_acceptances (104):
--   reaccept        an existing account accepting a new version (Version 1.0 and
--                   later) on /legal/accept, which the app shows until they do
--   pro_onboarding  a Tidy Pro's Agreements & Disclosures checkbox, which also covers
--                   the Terms and the Privacy Policy
--
-- From Version 1.0, document_version is "<version> (<date>)", e.g. "1.0 (November 30,
-- 2026)" (lib/legal/legalAcceptances.ts); earlier rows hold only the date.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

ALTER TABLE legal_acceptances DROP CONSTRAINT IF EXISTS legal_acceptances_method_check;
ALTER TABLE legal_acceptances ADD CONSTRAINT legal_acceptances_method_check
  CHECK (method IN ('signup', 'google_signup', 'backfill', 'reaccept', 'pro_onboarding'));

NOTIFY pgrst, 'reload schema';
