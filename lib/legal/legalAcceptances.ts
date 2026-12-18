import type { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>

// Each document has a version number and the date shown at the top of its page. Bump
// both when the text changes: every new acceptance is logged against
// TERMS_DOCUMENT_VERSION / PRIVACY_DOCUMENT_VERSION, the old text stays in git history
// under that version, and anyone whose latest acceptance is of an older version is asked
// to accept again the next time they open the app (hasAcceptedCurrentVersions).
//
// Version 1.0 is the first final version. Acceptances logged before it record only a
// date ("November 23, 2026"), so they don't count as accepting 1.0.
export const TERMS_VERSION = '1.2'
export const TERMS_LAST_UPDATED = 'December 17, 2026'
export const PRIVACY_VERSION = '1.0'
export const PRIVACY_EFFECTIVE_DATE = 'November 30, 2026'

export const TERMS_DOCUMENT_VERSION = `${TERMS_VERSION} (${TERMS_LAST_UPDATED})`
export const PRIVACY_DOCUMENT_VERSION = `${PRIVACY_VERSION} (${PRIVACY_EFFECTIVE_DATE})`

export const TERMS_URL = 'https://www.tydioapp.com/terms'
export const PRIVACY_URL = 'https://www.tydioapp.com/privacy'

// Must match the label next to the signup checkbox (app/(auth)/signup/SignupForm.tsx).
export const SIGNUP_CONSENT_TEXT = 'I agree to the Terms & Conditions and Privacy Policy'
// Must match the checkbox on the re-accept page (app/legal/accept/AcceptForm.tsx).
export const REACCEPT_CONSENT_TEXT = 'I have read and agree to the updated Terms & Conditions and the Privacy Policy'

// signup / google_signup: the signup checkbox. reaccept: an existing account accepting a
// new version (/legal/accept). pro_onboarding: a Tidy Pro's Agreements & Disclosures
// checkbox, which also covers the Terms and the Privacy Policy.
export type AcceptanceMethod = 'signup' | 'google_signup' | 'reaccept' | 'pro_onboarding'

export type AcceptanceInput = {
  profileId: string
  email: string
  name: string | null
  role: string
  method: AcceptanceMethod
  ipAddress: string | null
  userAgent: string | null
  acceptedAt: string
  // The wording they agreed to, when it isn't the signup checkbox's.
  consentText?: string
}

function defaultConsentText(method: AcceptanceMethod): string {
  return method === 'reaccept' ? REACCEPT_CONSENT_TEXT : SIGNUP_CONSENT_TEXT
}

export function acceptanceRows(input: AcceptanceInput) {
  const shared = {
    profile_id: input.profileId,
    consent_text: input.consentText ?? defaultConsentText(input.method),
    method: input.method,
    account_email: input.email,
    account_name: input.name,
    account_role: input.role,
    ip_address: input.ipAddress && input.ipAddress !== 'unknown' ? input.ipAddress : null,
    user_agent: input.userAgent?.slice(0, 500) ?? null,
    accepted_at: input.acceptedAt,
  }
  return [
    { ...shared, document: 'terms' as const, document_version: TERMS_DOCUMENT_VERSION, document_url: TERMS_URL },
    { ...shared, document: 'privacy' as const, document_version: PRIVACY_DOCUMENT_VERSION, document_url: PRIVACY_URL },
  ]
}

// Logs that the account accepted both documents. A failure is reported but doesn't undo
// the signup (profiles.terms_accepted_at still holds the time); the caller decides
// whether it matters (the re-accept page does check).
export async function recordLegalAcceptances(admin: Admin, input: AcceptanceInput): Promise<{ error: string | null }> {
  const { error } = await admin.from('legal_acceptances').insert(acceptanceRows(input))
  if (error) console.error(`[Tydio] Logging legal acceptance for ${input.profileId} failed:`, error.message)
  return { error: error?.message ?? null }
}

// Whether the rows found cover the current version of both documents.
export function coversCurrentVersions(rows: { document: string; document_version: string | null }[]): boolean {
  const has = (document: string, version: string) => rows.some((r) => r.document === document && r.document_version === version)
  return has('terms', TERMS_DOCUMENT_VERSION) && has('privacy', PRIVACY_DOCUMENT_VERSION)
}

// Whether this account has accepted the current Terms and Privacy Policy. If the lookup
// itself fails, it answers yes, so a database problem can't lock everyone out of the app.
export async function hasAcceptedCurrentVersions(admin: Admin, profileId: string): Promise<boolean> {
  const { data, error } = await admin
    .from('legal_acceptances')
    .select('document, document_version')
    .eq('profile_id', profileId)
    .in('document_version', [TERMS_DOCUMENT_VERSION, PRIVACY_DOCUMENT_VERSION])
  if (error) {
    console.error(`[Tydio] Checking legal acceptance for ${profileId} failed:`, error.message)
    return true
  }
  return coversCurrentVersions(data ?? [])
}
