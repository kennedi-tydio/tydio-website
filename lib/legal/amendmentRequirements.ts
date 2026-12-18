import type { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>

// Which Tidy Pros each agreement amendment applies to, without the documents themselves,
// so customer search (lib/cleanerMatching, also imported by client components) can check
// it. Keep in step with AMENDMENTS in lib/legal/agreementAmendments.ts: its test checks.
// An amendment applies to the named Tidy Pros, or to everyone who signed an agreement
// version before the amendment came out (agreementSignedBefore). Tidy Pros who sign the
// agreement after that never see the amendment.
export const AMENDMENT_REQUIREMENTS: {
  version: string
  signerIds?: readonly string[]
  agreementVersion?: string
  agreementSignedBefore?: string
}[] = [
  {
    version: '2026-11-04.2+amendment-1',
    signerIds: ['160e087e-70f6-4d2b-8876-ea9d59367c90', '478e7d80-f3b7-4668-a891-2e9290573bd8', '853ac2a7-a148-4521-bf4a-b250319abc8e'],
  },
  { version: '2026-11-04.2+amendment-2', agreementVersion: '2026-11-04.2', agreementSignedBefore: '2026-12-15T22:17:00Z' },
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
    .select('pro_id, agreement_version, signed_at')
    .in('pro_id', ids)
    .in('agreement_version', versions)
  if (error) throw new Error(`Failed to load agreement signatures: ${error.message}`)
  const signed = new Map((data ?? []).map((s) => [`${s.pro_id}|${s.agreement_version}`, (s.signed_at as string | null) ?? null]))
  for (const id of ids) {
    const owes = AMENDMENT_REQUIREMENTS.some((r) => {
      const key = `${id}|${r.agreementVersion}`
      const applies =
        r.signerIds?.includes(id) ||
        (!!r.agreementVersion && signed.has(key) && agreementSignedBefore(signed.get(key) ?? null, r.agreementSignedBefore))
      return applies && !signed.has(`${id}|${r.version}`)
    })
    if (owes) pending.add(id)
  }
  return pending
}

// True when there's no cutoff, or the agreement was signed before it. A missing date
// counts as before, so an earlier signer is never let off by accident.
export function agreementSignedBefore(signedAt: string | null, before: string | undefined): boolean {
  if (!before || !signedAt) return true
  return new Date(signedAt).getTime() < new Date(before).getTime()
}

// The error to show when a customer tries to send a request to a Tidy Pro who hasn't
// signed an amendment yet, or null.
export async function bookingBlockedByPendingAmendment(admin: Admin, tidyProIds: (string | null | undefined)[]): Promise<string | null> {
  return (await proIdsWithPendingAmendment(admin, tidyProIds)).size > 0 ? AMENDMENT_PENDING_BOOKING_MESSAGE : null
}
