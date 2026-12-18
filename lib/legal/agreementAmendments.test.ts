import { describe, expect, it } from 'vitest'
import { AMENDMENTS_2_AND_3, AMENDMENT_2, AMENDMENT_3, pendingAmendment, signAmendment } from './agreementAmendments'
import { proIdsWithPendingAmendment } from './amendmentRequirements'

type Row = Record<string, unknown>

function fakeAdmin(tables: Record<string, Row[]>) {
  const uploads: string[] = []
  return {
    uploads,
    storage: {
      from: () => ({
        upload: async (path: string) => (uploads.push(path), { error: null }),
        remove: async () => ({ error: null }),
      }),
    },
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = []
      const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)))
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), q),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (resolve: (v: { data: Row[]; error: null }) => void) => resolve({ data: rows(), error: null }),
        insert: async (row: Row | Row[]) => {
          const list = Array.isArray(row) ? row : [row]
          const existing = tables[table] ?? []
          if (list.some((r) => existing.some((e) => e.pro_id === r.pro_id && e.agreement_version === r.agreement_version))) {
            return { error: { code: '23505', message: 'duplicate' } }
          }
          ;(tables[table] ??= []).push(...list)
          return { error: null }
        },
      }
      return q
    },
  }
}

const ICA = '2026-11-04.2'
// The agreement file Tidy Pros signed from 2026-11-16 to 2026-12-17: neither amendment's terms.
const OLD_ICA = 'b4cd10072822c815175cddcb08feda79623660fb999ca035cee5fd4a4eb70a1a'
const AMENDMENT_1_SIGNER = '160e087e-70f6-4d2b-8876-ea9d59367c90'

function agreement(proId: string) {
  return {
    pro_id: proId,
    agreement_version: ICA,
    document_sha256: OLD_ICA,
    signed_name: 'Lisa Example',
    address: '1 Main St, Atlanta, GA',
    business_entity: null,
    authorized_representative: null,
  }
}

describe('combined Amendments No. 2 and No. 3', () => {
  it('is what a Tidy Pro who owes both is asked to sign', async () => {
    const admin = fakeAdmin({ agreement_signatures: [agreement('p1')] })
    expect(await pendingAmendment(admin as never, 'p1')).toBe(AMENDMENTS_2_AND_3)
  })

  it('is offered to Amendment No. 1 signers too, since they sign No. 3 as well', async () => {
    const named = fakeAdmin({
      agreement_signatures: [agreement(AMENDMENT_1_SIGNER), { pro_id: AMENDMENT_1_SIGNER, agreement_version: `${ICA}+amendment-1` }],
    })
    expect(await pendingAmendment(named as never, AMENDMENT_1_SIGNER)).toBe(AMENDMENTS_2_AND_3)
  })

  it('isn’t offered to someone who owes only one of them', async () => {
    // Someone who already signed No. 3 owes only No. 2.
    const signedThree = fakeAdmin({ agreement_signatures: [agreement('p3'), { pro_id: 'p3', agreement_version: AMENDMENT_3.version }] })
    expect(await pendingAmendment(signedThree as never, 'p3')).toBe(AMENDMENT_2)
    // Someone who already signed No. 2 owes only No. 3.
    const signedTwo = fakeAdmin({ agreement_signatures: [agreement('p2'), { pro_id: 'p2', agreement_version: AMENDMENT_2.version }] })
    expect(await pendingAmendment(signedTwo as never, 'p2')).toBe(AMENDMENT_3)
  })

  it('records a signature for each amendment, sharing one signed copy, with one signing', async () => {
    const tables: Record<string, Row[]> = {
      agreement_signatures: [agreement('p1')],
      profiles: [{ id: 'p1', email: 'lisa@example.com', first_name: 'Lisa', last_name: 'Example' }],
      tidypro_profiles: [{ id: 'p1', time_zone: 'America/New_York' }],
    }
    const admin = fakeAdmin(tables)
    const result = await signAmendment(admin as never, 'p1', AMENDMENTS_2_AND_3, 'Lisa Example', { ipAddress: null, userAgent: null })
    expect(result).toMatchObject({ alreadySigned: false })

    const rows = tables.agreement_signatures.filter((r) => r.agreement_version !== ICA)
    expect(rows.map((r) => r.agreement_version)).toEqual([AMENDMENT_2.version, AMENDMENT_3.version])
    expect(new Set(rows.map((r) => r.signed_pdf_path)).size).toBe(1)
    expect(admin.uploads).toHaveLength(1)

    // Nothing is left to sign, and they get booking requests again.
    expect(await pendingAmendment(admin as never, 'p1')).toBeNull()
    expect((await proIdsWithPendingAmendment(admin as never, ['p1'])).size).toBe(0)
  })
})
