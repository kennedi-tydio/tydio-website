import { describe, expect, it } from 'vitest'
import { AMENDMENTS } from './agreementAmendments'
import { AMENDMENT_REQUIREMENTS, proIdsWithPendingAmendment } from './amendmentRequirements'
import { readFileSync } from 'node:fs'
import { ICA_FILE, sha256Hex } from './contractorAgreement'

type Row = Record<string, unknown>

function fakeAdmin(signatures: Row[]) {
  return {
    from() {
      const filters: ((r: Row) => boolean)[] = []
      const q = {
        select: () => q,
        in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), q),
        then: (resolve: (v: { data: Row[]; error: null }) => void) => resolve({ data: signatures.filter((r) => filters.every((f) => f(r))), error: null }),
      }
      return q
    },
  } as never
}

const ICA = '2026-11-04.2'
const A1 = '2026-11-04.2+amendment-1'
const A2 = '2026-11-04.2+amendment-2'
const A3 = '2026-11-04.2+amendment-3'
const NAMED = '160e087e-70f6-4d2b-8876-ea9d59367c90'
// The agreement file Tidy Pros signed from 2026-11-16 to 2026-12-17, the one briefly live
// on 2026-12-17 with the response terms but the 12-hour cutoff, and today's.
const OLD_ICA = 'b4cd10072822c815175cddcb08feda79623660fb999ca035cee5fd4a4eb70a1a'
const RESPONSE_TERMS_ICA = 'a7852ab3c737a31ac8143f378b1294bb6423c32191d4fd0d0895adf59b698539'
const CURRENT_ICA = sha256Hex(readFileSync(ICA_FILE))

describe('amendment requirements', () => {
  it('exempt the agreement file as it is now from Amendments No. 2 and No. 3', () => {
    expect(AMENDMENT_REQUIREMENTS.find((r) => r.version === A2)?.exceptDocuments).toContain(CURRENT_ICA)
    expect(AMENDMENT_REQUIREMENTS.find((r) => r.version === A3)?.exceptDocuments).toContain(CURRENT_ICA)
  })

  it('match the amendments themselves', () => {
    expect(AMENDMENT_REQUIREMENTS.map((r) => r.version)).toEqual(AMENDMENTS.map((a) => a.version))
    for (const a of AMENDMENTS) {
      const r = AMENDMENT_REQUIREMENTS.find((x) => x.version === a.version)!
      expect([...(r.signerIds ?? [])].sort()).toEqual(Object.keys(a.signers ?? {}).sort())
      expect(r.agreementVersion).toEqual(a.everyone?.agreementVersion)
      expect(r.exceptDocuments).toEqual(a.everyone?.exceptDocuments)
      expect(r.exceptSignerIds).toEqual(a.everyone?.exceptSigners)
    }
  })

  it('holds back anyone who signed the agreement but not Amendment No. 2', async () => {
    const pending = await proIdsWithPendingAmendment(fakeAdmin([{ pro_id: 'p1', agreement_version: ICA }]), ['p1'])
    expect([...pending]).toEqual(['p1'])
  })

  it('lets them through once they sign it', async () => {
    const pending = await proIdsWithPendingAmendment(
      fakeAdmin([
        { pro_id: 'p1', agreement_version: ICA },
        { pro_id: 'p1', agreement_version: A2 },
        { pro_id: 'p1', agreement_version: A3 },
      ]),
      ['p1']
    )
    expect(pending.size).toBe(0)
  })

  it('still needs a named Tidy Pro’s Amendment No. 1', async () => {
    const pending = await proIdsWithPendingAmendment(
      fakeAdmin([
        { pro_id: NAMED, agreement_version: ICA },
        { pro_id: NAMED, agreement_version: A2 },
      ]),
      [NAMED]
    )
    expect([...pending]).toEqual([NAMED])
    const done = await proIdsWithPendingAmendment(
      fakeAdmin([
        { pro_id: NAMED, agreement_version: ICA },
        { pro_id: NAMED, agreement_version: A1 },
        { pro_id: NAMED, agreement_version: A2 },
        { pro_id: NAMED, agreement_version: A3 },
      ]),
      [NAMED]
    )
    expect(done.size).toBe(0)
  })

  it('holds back someone who signed an agreement copy without its terms', async () => {
    const pending = await proIdsWithPendingAmendment(fakeAdmin([{ pro_id: 'p4', agreement_version: ICA, document_sha256: OLD_ICA }]), ['p4'])
    expect([...pending]).toEqual(['p4'])
  })

  it('doesn’t apply to someone who signed the agreement with its terms in Schedule A', async () => {
    const pending = await proIdsWithPendingAmendment(fakeAdmin([{ pro_id: 'p3', agreement_version: ICA, document_sha256: CURRENT_ICA }]), ['p3'])
    expect(pending.size).toBe(0)
  })

  it('holds back someone who signed Amendment No. 2 but not No. 3', async () => {
    const pending = await proIdsWithPendingAmendment(
      fakeAdmin([
        { pro_id: 'p5', agreement_version: ICA, document_sha256: OLD_ICA },
        { pro_id: 'p5', agreement_version: A2 },
      ]),
      ['p5']
    )
    expect([...pending]).toEqual(['p5'])
  })

  it('asks for only Amendment No. 3 from someone whose agreement had the response terms but 12 hours', async () => {
    const rows = [{ pro_id: 'p6', agreement_version: ICA, document_sha256: RESPONSE_TERMS_ICA }]
    expect([...(await proIdsWithPendingAmendment(fakeAdmin(rows), ['p6']))]).toEqual(['p6'])
    expect((await proIdsWithPendingAmendment(fakeAdmin([...rows, { pro_id: 'p6', agreement_version: A3 }]), ['p6'])).size).toBe(0)
  })

  it('asks Amendment No. 1’s signers for Amendment No. 3 too, but not the test account', async () => {
    const signed = (id: string) => [
      { pro_id: id, agreement_version: ICA, document_sha256: OLD_ICA },
      { pro_id: id, agreement_version: A1 },
      { pro_id: id, agreement_version: A2 },
    ]
    expect([...(await proIdsWithPendingAmendment(fakeAdmin(signed(NAMED)), [NAMED]))]).toEqual([NAMED])
    const TEST = '853ac2a7-a148-4521-bf4a-b250319abc8e'
    expect((await proIdsWithPendingAmendment(fakeAdmin(signed(TEST)), [TEST])).size).toBe(0)
  })

  it('doesn’t apply to someone who hasn’t signed the agreement', async () => {
    expect((await proIdsWithPendingAmendment(fakeAdmin([]), ['p2'])).size).toBe(0)
  })
})
