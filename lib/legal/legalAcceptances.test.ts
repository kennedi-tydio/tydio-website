import { describe, expect, it } from 'vitest'
import {
  PRIVACY_DOCUMENT_VERSION,
  REACCEPT_CONSENT_TEXT,
  SIGNUP_CONSENT_TEXT,
  TERMS_DOCUMENT_VERSION,
  TERMS_LAST_UPDATED,
  acceptanceRows,
  coversCurrentVersions,
} from './legalAcceptances'

const input = {
  profileId: 'p1',
  email: 'a@example.com',
  name: 'Ann Lee',
  role: 'USER',
  method: 'signup' as const,
  ipAddress: '203.0.113.5',
  userAgent: 'Mozilla/5.0',
  acceptedAt: '2026-11-30T12:00:00.000Z',
}

describe('acceptanceRows', () => {
  it('logs one row per document with its current version', () => {
    const rows = acceptanceRows(input)
    expect(rows.map((r) => [r.document, r.document_version])).toEqual([
      ['terms', TERMS_DOCUMENT_VERSION],
      ['privacy', PRIVACY_DOCUMENT_VERSION],
    ])
    for (const r of rows) {
      expect(r).toMatchObject({
        profile_id: 'p1',
        account_email: 'a@example.com',
        ip_address: '203.0.113.5',
        user_agent: 'Mozilla/5.0',
        consent_text: SIGNUP_CONSENT_TEXT,
        accepted_at: input.acceptedAt,
      })
    }
  })

  it('drops the placeholder IP and caps the browser string', () => {
    const [row] = acceptanceRows({ ...input, ipAddress: 'unknown', userAgent: 'x'.repeat(900) })
    expect(row.ip_address).toBeNull()
    expect(row.user_agent).toHaveLength(500)
  })

  it('records the re-accept wording, or the wording the caller gives', () => {
    expect(acceptanceRows({ ...input, method: 'reaccept' })[0].consent_text).toBe(REACCEPT_CONSENT_TEXT)
    expect(acceptanceRows({ ...input, method: 'pro_onboarding', consentText: 'Agreements' })[0].consent_text).toBe('Agreements')
  })
})

describe('coversCurrentVersions', () => {
  it('needs the current version of both documents', () => {
    expect(coversCurrentVersions([{ document: 'terms', document_version: TERMS_DOCUMENT_VERSION }])).toBe(false)
    expect(
      coversCurrentVersions([
        { document: 'terms', document_version: TERMS_DOCUMENT_VERSION },
        { document: 'privacy', document_version: PRIVACY_DOCUMENT_VERSION },
      ])
    ).toBe(true)
  })

  it("doesn't count acceptances logged before Version 1.0, which record only a date", () => {
    expect(
      coversCurrentVersions([
        { document: 'terms', document_version: TERMS_LAST_UPDATED },
        { document: 'privacy', document_version: 'November 30, 2026' },
        { document: 'terms', document_version: null },
      ])
    ).toBe(false)
  })
})
