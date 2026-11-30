-- ─────────────────────────────────────────────────────────
-- 104_legal_acceptances
--
-- One row each time someone accepts the Terms & Conditions or the Privacy
-- Policy (today: at signup, one row per document). It is the evidence that
-- the agreement was formed: who accepted (a snapshot of the account's name,
-- email and role), which version (the document's "Last updated" /
-- "Effective" date, whose text is in git history), the exact wording they
-- agreed to, how (password or Google signup), when, and from which IP and
-- browser. Shown on /admin/legal-acceptances.
--
-- profile_id is SET NULL on delete: like agreement_signatures, the record is
-- kept, no longer linked, after the account is deleted (Privacy Policy §7).
--
-- Accounts created before this table existed are backfilled from
-- profiles.terms_accepted_at / privacy_policy_accepted_at with
-- method = 'backfill' and no version, IP or browser, since those weren't
-- recorded at the time.
--
-- RLS is on with no policies, like every table since 038: only the service
-- role reads or writes it.
--
-- Safe to re-run (idempotent).
-- ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  document text NOT NULL CHECK (document IN ('terms', 'privacy')),
  document_version text,
  document_url text,
  consent_text text,
  method text NOT NULL CHECK (method IN ('signup', 'google_signup', 'backfill')),
  account_email text NOT NULL,
  account_name text,
  account_role text,
  ip_address text,
  user_agent text,
  accepted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS legal_acceptances_profile_idx ON legal_acceptances (profile_id);
CREATE INDEX IF NOT EXISTS legal_acceptances_accepted_at_idx ON legal_acceptances (accepted_at DESC);

ALTER TABLE legal_acceptances ENABLE ROW LEVEL SECURITY;

INSERT INTO legal_acceptances (profile_id, document, method, account_email, account_name, account_role, accepted_at)
SELECT p.id, 'terms', 'backfill', p.email, NULLIF(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.role::text, p.terms_accepted_at
FROM profiles p
WHERE p.terms_accepted_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM legal_acceptances a WHERE a.profile_id = p.id AND a.document = 'terms');

INSERT INTO legal_acceptances (profile_id, document, method, account_email, account_name, account_role, accepted_at)
SELECT p.id, 'privacy', 'backfill', p.email, NULLIF(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.role::text, p.privacy_policy_accepted_at
FROM profiles p
WHERE p.privacy_policy_accepted_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM legal_acceptances a WHERE a.profile_id = p.id AND a.document = 'privacy');

NOTIFY pgrst, 'reload schema';
