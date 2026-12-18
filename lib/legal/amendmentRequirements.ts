import type { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>

// Which Tidy Pros each agreement amendment applies to, without the documents themselves,
// so customer search (lib/cleanerMatching, also imported by client components) can check
// it. Keep in step with AMENDMENTS in lib/legal/agreementAmendments.ts: its test checks.
// An amendment applies to the named Tidy Pros, or to everyone who signed an agreement
// version, except those whose signed copy already contains its terms (exceptDocuments:
// the SHA-256 of those agreement files, as agreement_signatures.document_sha256 records)
// and those who agreed to its terms another way (exceptSignerIds).
const AMENDMENT_1_SIGNERS = ['160e087e-70f6-4d2b-8876-ea9d59367c90', '478e7d80-f3b7-4668-a891-2e9290573bd8', '853ac2a7-a148-4521-bf4a-b250319abc8e']

export const AMENDMENT_REQUIREMENTS: {
  version: string
  signerIds?: readonly string[]
  agreementVersion?: string
  exceptDocuments?: readonly string[]
  exceptSignerIds?: readonly string[]
}[] = [
  { version: '2026-11-04.2+amendment-1', signerIds: AMENDMENT_1_SIGNERS },
  {
    version: '2026-11-04.2+amendment-2',
    agreementVersion: '2026-11-04.2',
    // The agreement files with these terms in Schedule A (scripts/build-ica-response-terms.mjs,
    // then scripts/build-ica-two-hour-cancel.mjs).
    exceptDocuments: ['a7852ab3c737a31ac8143f378b1294bb6423c32191d4fd0d0895adf59b698539', 'cc8bd082d68af2e0446c0e5037681cba0f85f7608c0fadb5f93186011191c9e8'],
  },
  {
    version: '2026-11-04.2+amendment-3',
    agreementVersion: '2026-11-04.2',
    // The agreement file with the 2-hour cutoff (scripts/build-ica-two-hour-cancel.mjs).
    exceptDocuments: ['cc8bd082d68af2e0446c0e5037681cba0f85f7608c0fadb5f93186011191c9e8'],
    // Only Kennedi's test account: Charonda and LaShauna sign it even though Amendment No. 1
    // already moved them to 2 hours.
    exceptSignerIds: [AMENDMENT_1_SIGNERS[2]],
  },
]

export const AMENDMENT_PENDING_BOOKING_MESSAGE = 'This Tidy Pro isn’t taking new booking requests right now. Please choose another Tidy Pro.'

// Of these Tidy Pros, the ones with an amendment still to sign. They get no new booking
// requests until they sign: left out of search (lib/cleanerMatching), and refused when a
// request names them (lib/placeBooking, lib/quoteRequests).
export async function proIdsWithPendingAmendment(admin: Admin, proIds: (string | null | undefined)[]): Promise<Set<string>> {
  const pending = new Set<string>()
  const ids = [...new Set(proIds.filter((id): id is string => !!id))]
  if (ids.length === 0) return pending
  const versions = [
    ...AMENDMENT_REQUIREMENTS.map((r) => r.version),
    ...AMENDMENT_REQUIREMENTS.flatMap((r) => (r.agreementVersion ? [r.agreementVersion] : [])),
  ]
  const { data, error } = await admin
    .from('agreement_signatures')
    .select('pro_id, agreement_version, document_sha256')
    .in('pro_id', ids)
    .in('agreement_version', versions)
  if (error) throw new Error(`Failed to load agreement signatures: ${error.message}`)
  const signed = new Map((data ?? []).map((s) => [`${s.pro_id}|${s.agreement_version}`, (s.document_sha256 as string | null) ?? null]))
  for (const id of ids) {
    const owes = AMENDMENT_REQUIREMENTS.some((r) => {
      const key = `${id}|${r.agreementVersion}`
      const applies =
        r.signerIds?.includes(id) ||
        (!!r.agreementVersion &&
          signed.has(key) &&
          !r.exceptSignerIds?.includes(id) &&
          !signedCopyHasTerms(signed.get(key) ?? null, r.exceptDocuments))
      return applies && !signed.has(`${id}|${r.version}`)
    })
    if (owes) pending.add(id)
  }
  return pending
}

// Whether the agreement copy someone signed (by its SHA-256) already contains an
// amendment's terms, so they don't sign the amendment separately.
export function signedCopyHasTerms(documentSha256: string | null, exceptDocuments: readonly string[] | undefined): boolean {
  return !!documentSha256 && !!exceptDocuments?.includes(documentSha256)
}

// The error to show when a customer tries to send a request to a Tidy Pro who hasn't
// signed an amendment yet, or null.
export async function bookingBlockedByPendingAmendment(admin: Admin, tidyProIds: (string | null | undefined)[]): Promise<string | null> {
  return (await proIdsWithPendingAmendment(admin, tidyProIds)).size > 0 ? AMENDMENT_PENDING_BOOKING_MESSAGE : null
}
