import { it } from 'vitest'
import { readFile, writeFile } from 'node:fs/promises'
import { AMENDMENT_2 } from '@/lib/legal/agreementAmendments'
import { buildSignedAgreement } from '@/lib/legal/signAgreement'
import { sha256Hex } from '@/lib/legal/contractorAgreement'

// Writes a sample signed copy of Amendment No. 2 to PREVIEW_OUT, to check the Provider
// block lands on its lines. Nothing is saved or sent.
it('builds a sample signed Amendment No. 2', async () => {
  const original = new Uint8Array(await readFile(AMENDMENT_2.everyone!.file))
  const signed = await buildSignedAgreement(
    original,
    {
      signatureId: '00000000-0000-0000-0000-000000000000',
      title: AMENDMENT_2.title,
      version: AMENDMENT_2.version,
      documentSha256: sha256Hex(original),
      signedName: 'Sample Provider',
      businessEntity: 'Sample Cleaning LLC',
      authorizedRepresentative: null,
      address: '1 Main St, Atlanta, GA 30305',
      accountName: 'Sample Provider',
      accountEmail: 'sample@example.com',
      signedAt: new Date('2026-12-15T20:00:00Z'),
      timeZone: 'America/New_York',
      ipAddress: null,
      userAgent: null,
      consentText: AMENDMENT_2.consentText,
    },
    AMENDMENT_2.everyone!.layout
  )
  await writeFile(process.env.PREVIEW_OUT!, signed)
})
