import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { TYDIO_ADMIN_EMAIL, emailShell, escapeHtml, sendEmail } from '@/lib/email'
import { userFacingError } from '@/lib/userFacingError'
import { ICA_TITLE, ICA_VERSION, SIGNED_AGREEMENTS_BUCKET, sha256Hex } from './contractorAgreement'
import { buildSignedAgreement, signedDate, type PartialSignatureLayout } from './signAgreement'
import { isTestAccount } from '@/lib/testAccounts'
import { signedCopyHasTerms } from './amendmentRequirements'

// Server-side only.
//
// Amendments to the Independent Contractor Agreement that named Tidy Pros sign in the
// app, without re-signing the whole agreement. Tydio's signature and date are already
// in the amendment PDF. Each signature is a row in agreement_signatures with the
// amendment's `version`, so it sits next to the agreement signature it amends (the
// unique index is per pro and version).

type Admin = ReturnType<typeof createAdminClient>

export type AgreementAmendment = {
  version: string
  number: number
  title: string
  consentText: string
  // Who it applies to, one of two ways:
  // - `signers`: named Tidy Pros, each with their own copy naming only them, so no one
  //   sees another Tidy Pro's name or signature. `layout` is where their signature and
  //   date lines are in that copy.
  // - `everyone`: every Tidy Pro who signed the agreement version given, except those
  //   whose signed copy already contains its terms (`exceptDocuments`, the SHA-256 of
  //   those agreement files) and those who agreed to them another way (`exceptSigners`),
  //   all shown one document whose Provider block is blank and filled in at signing, like
  //   the agreement itself (so each signed copy still names only them).
  signers?: Record<string, NamedSigner>
  // A combined document for Tidy Pros who owe all of these amendments: they sign it once,
  // and that records a signature for each (rows sharing one signed copy), so everything
  // that checks for a signed amendment sees each as signed. Not listed in AMENDMENTS.
  covers?: readonly AgreementAmendment[]
  everyone?: {
    agreementVersion: string
    exceptDocuments?: readonly string[]
    exceptSigners?: readonly string[]
    file: string
    layout: PartialSignatureLayout
  }
}

type NamedSigner = { legalName: string; file: string; layout: PartialSignatureLayout; test?: boolean }

const AMENDMENT_1_TITLE = `Amendment No. 1 to the ${ICA_TITLE}`
const legalFile = (name: string) => path.join(process.cwd(), 'lib', 'legal', name)

// Both copies share one layout: the signature page (page 3, 0-based index 2) is laid
// out at fixed positions by scripts/build-amendment-1-pdfs.mjs, which builds the PDFs.
// Change both together.
const AMENDMENT_1_LAYOUT: PartialSignatureLayout = {
  providerSignature: { page: 2, x: 216, y: 396 },
  providerDate: { page: 2, x: 216, y: 374 },
}

// Two Schedule A changes, for the two Tidy Pros who signed the agreement before them,
// each in a copy naming only them: the no-access wait (15 to 10 minutes, 2026-11-14),
// and late customer cancellations (12 hours / 40% of the Service Price to the Tidy Pro,
// now 2 hours / still 50% of their payout, i.e. 40% of the Service Price, 2026-11-16). The late-cancel change was folded in because neither
// had signed No. 1 yet; a Tidy Pro who has already signed an amendment gets any later
// change as a new amendment instead, since their signed copy can't change. Tydio's
// signature and date are already in each PDF.
export const AMENDMENT_1: AgreementAmendment = {
  version: `${ICA_VERSION}+amendment-1`,
  number: 1,
  title: AMENDMENT_1_TITLE,
  consentText:
    `I have read and agree to ${AMENDMENT_1_TITLE}. By checking this box and selecting Agree and Continue, ` +
    'I intend to sign this Amendment electronically.',
  signers: {
    '160e087e-70f6-4d2b-8876-ea9d59367c90': {
      legalName: 'Charonda Winfield',
      file: legalFile('amendment-1-charonda.pdf'),
      layout: AMENDMENT_1_LAYOUT,
    },
    '478e7d80-f3b7-4668-a891-2e9290573bd8': {
      legalName: 'LaShauna Young',
      file: legalFile('amendment-1-lashauna.pdf'),
      layout: AMENDMENT_1_LAYOUT,
    },
    // Kennedi's Tidy Pro test account, to try the signing flow and the admin status.
    // Left out of "still to sign" in the admin email.
    '853ac2a7-a148-4521-bf4a-b250319abc8e': {
      legalName: 'Kennedi Coats',
      file: legalFile('amendment-1-test.pdf'),
      layout: AMENDMENT_1_LAYOUT,
      test: true,
    },
  },
}

const AMENDMENT_2_TITLE = `Amendment No. 2 to the ${ICA_TITLE}`

// The Provider block on the signature page (page 3, 0-based index 2), laid out at fixed
// positions by scripts/build-amendment-2-pdf.mjs, which builds the PDF. Change both together.
const AMENDMENT_2_LAYOUT: PartialSignatureLayout = {
  providerLegalName: { page: 2, x: 216, y: 440 },
  providerBusinessEntity: { page: 2, x: 216, y: 418 },
  providerSignature: { page: 2, x: 216, y: 396 },
  providerDate: { page: 2, x: 216, y: 374 },
}

// Responding to booking requests (lib/unansweredRequestPolicy), 2026-12-15: accept or
// decline each request in time; one unanswered is a warning, two in a row may end the
// agreement. Until a Tidy Pro signs it they get no new booking requests (see
// ./amendmentRequirements). It applies to everyone who signed agreement version
// 2026-11-04.2. On 2026-12-17 its terms were added to that agreement's Schedule A
// (scripts/build-ica-response-terms.mjs), so Tidy Pros who sign that file (or the later
// one with the 2-hour cutoff) don't sign it.
export const AMENDMENT_2: AgreementAmendment = {
  version: '2026-11-04.2+amendment-2',
  number: 2,
  title: AMENDMENT_2_TITLE,
  consentText:
    `I have read and agree to ${AMENDMENT_2_TITLE}. By checking this box and selecting Agree and Continue, ` +
    'I intend to sign this Amendment electronically.',
  everyone: {
    agreementVersion: '2026-11-04.2',
    exceptDocuments: ['a7852ab3c737a31ac8143f378b1294bb6423c32191d4fd0d0895adf59b698539', 'cc8bd082d68af2e0446c0e5037681cba0f85f7608c0fadb5f93186011191c9e8'],
    file: legalFile('amendment-2.pdf'),
    layout: AMENDMENT_2_LAYOUT,
  },
}

const AMENDMENT_3_TITLE = `Amendment No. 3 to the ${ICA_TITLE}`

// Same signature page as Amendment No. 2: scripts/build-amendment-3-pdf.mjs lays it out at
// the same fixed positions. Change both together.
const AMENDMENT_3_LAYOUT: PartialSignatureLayout = { ...AMENDMENT_2_LAYOUT }

// Late customer cancellations, 2026-12-17: the cutoff moves from 12 hours to 2 hours
// (LATE_CANCEL_WINDOW_HOURS), with the Tidy Pro's late-cancel pay unchanged. Amendment
// No. 1 already made this change for Charonda and LaShauna, but Kennedi asked them to sign
// this one too (2026-12-17), so only the test account is left out. On
// the same day the agreement's Schedule A was changed to 2 hours
// (scripts/build-ica-two-hour-cancel.mjs), so Tidy Pros who sign that file don't either.
// Until a Tidy Pro signs it they get no new booking requests (./amendmentRequirements).
export const AMENDMENT_3: AgreementAmendment = {
  version: '2026-11-04.2+amendment-3',
  number: 3,
  title: AMENDMENT_3_TITLE,
  consentText:
    `I have read and agree to ${AMENDMENT_3_TITLE}. By checking this box and selecting Agree and Continue, ` +
    'I intend to sign this Amendment electronically.',
  everyone: {
    agreementVersion: '2026-11-04.2',
    exceptDocuments: ['cc8bd082d68af2e0446c0e5037681cba0f85f7608c0fadb5f93186011191c9e8'],
    exceptSigners: Object.entries(AMENDMENT_1.signers ?? {}).filter(([, s]) => s.test).map(([id]) => id),
    file: legalFile('amendment-3.pdf'),
    layout: AMENDMENT_3_LAYOUT,
  },
}

export const AMENDMENTS: AgreementAmendment[] = [AMENDMENT_1, AMENDMENT_2, AMENDMENT_3]

const AMENDMENTS_2_AND_3_TITLE = `Amendments No. 2 and No. 3 to the ${ICA_TITLE}`

// For a Tidy Pro who owes both No. 2 and No. 3 (e.g. one who signed the agreement before
// either was added to it): one document with both, signed once (2026-12-17). Built by
// scripts/build-amendment-2-3-pdf.mjs with the same signature page as No. 2.
export const AMENDMENTS_2_AND_3: AgreementAmendment = {
  version: `${AMENDMENT_2.version} and ${AMENDMENT_3.version}`,
  number: 2,
  title: AMENDMENTS_2_AND_3_TITLE,
  consentText:
    `I have read and agree to ${AMENDMENTS_2_AND_3_TITLE}. By checking this box and selecting Agree and Continue, ` +
    'I intend to sign both Amendments electronically.',
  covers: [AMENDMENT_2, AMENDMENT_3],
  everyone: { agreementVersion: '2026-11-04.2', file: legalFile('amendment-2-3.pdf'), layout: AMENDMENT_2_LAYOUT },
}

const COMBINED_AMENDMENTS: AgreementAmendment[] = [AMENDMENTS_2_AND_3]

// The amendments a signature on this document records.
function amendmentsSignedBy(amendment: AgreementAmendment): readonly AgreementAmendment[] {
  return amendment.covers ?? [amendment]
}

// The agreement versions each Tidy Pro has signed (the agreement itself, not amendments),
// each with the SHA-256 of the copy they signed.
type SignedVersions = Map<string, string | null>
async function agreementVersionsSigned(admin: Admin, proIds: string[]): Promise<Map<string, SignedVersions>> {
  const versions = new Map<string, SignedVersions>()
  const wanted = [...new Set(AMENDMENTS.flatMap((a) => (a.everyone ? [a.everyone.agreementVersion] : [])))]
  if (proIds.length === 0 || wanted.length === 0) return versions
  const { data, error } = await admin
    .from('agreement_signatures')
    .select('pro_id, agreement_version, document_sha256')
    .in('pro_id', proIds)
    .in('agreement_version', wanted)
  if (error) throw new Error(`Failed to load agreement signatures: ${error.message}`)
  for (const row of data ?? []) {
    if (!row.pro_id) continue
    if (!versions.has(row.pro_id)) versions.set(row.pro_id, new Map())
    versions.get(row.pro_id)!.set(row.agreement_version, row.document_sha256)
  }
  return versions
}

function appliesTo(amendment: AgreementAmendment, proId: string, signedVersions: SignedVersions | undefined): boolean {
  if (amendment.signers?.[proId]) return true
  const everyone = amendment.everyone
  if (!everyone || !signedVersions?.has(everyone.agreementVersion)) return false
  if (everyone.exceptSigners?.includes(proId)) return false
  return !signedCopyHasTerms(signedVersions.get(everyone.agreementVersion) ?? null, everyone.exceptDocuments)
}

// The signer's details for this amendment, or null if it doesn't apply to them. For an
// amendment for everyone, their name comes from the agreement they signed.
export async function amendmentSigner(
  admin: Admin,
  amendment: AgreementAmendment,
  profileId: string
): Promise<{ legalName: string; file: string; layout: PartialSignatureLayout; test: boolean } | null> {
  if (amendment.covers) {
    const signers = await Promise.all(amendment.covers.map((a) => amendmentSigner(admin, a, profileId)))
    if (signers.some((s) => !s) || !amendment.everyone) return null
    return { legalName: signers[0]!.legalName, file: amendment.everyone.file, layout: amendment.everyone.layout, test: signers[0]!.test }
  }
  const named = amendment.signers?.[profileId]
  if (named) return { ...named, test: !!named.test }
  if (!amendment.everyone || amendment.everyone.exceptSigners?.includes(profileId)) return null
  const { data } = await admin
    .from('agreement_signatures')
    .select('signed_name, document_sha256')
    .eq('pro_id', profileId)
    .eq('agreement_version', amendment.everyone.agreementVersion)
    .maybeSingle()
  if (!data || signedCopyHasTerms(data.document_sha256, amendment.everyone.exceptDocuments)) return null
  return { legalName: data.signed_name, file: amendment.everyone.file, layout: amendment.everyone.layout, test: isTestAccount(profileId) }
}

// The booking-request gate lives in ./amendmentRequirements so customer search can use it.
export { AMENDMENT_PENDING_BOOKING_MESSAGE, bookingBlockedByPendingAmendment, proIdsWithPendingAmendment } from './amendmentRequirements'
export const AMENDMENT_PATH = '/pro/onboarding/amendment'

// This Tidy Pro's own copy, or null if the amendment doesn't apply to them.
export async function readAmendmentPdf(admin: Admin, amendment: AgreementAmendment, profileId: string): Promise<Uint8Array | null> {
  const signer = await amendmentSigner(admin, amendment, profileId)
  return signer ? new Uint8Array(await readFile(signer.file)) : null
}

async function amendmentSignature(admin: Admin, profileId: string, amendment: AgreementAmendment) {
  for (const a of amendmentsSignedBy(amendment)) {
    const { data } = await admin
      .from('agreement_signatures')
      .select('id, signed_at, signed_pdf_path')
      .eq('pro_id', profileId)
      .eq('agreement_version', a.version)
      .maybeSingle()
    if (data) return data
  }
  return null
}

export type AmendmentStatus = {
  number: number
  title: string
  signatureId: string | null
  signedAt: string | null
}

// For the admin: every amendment that applies to each of these Tidy Pros, and whether
// they've signed it (with the signature, to open their signed copy).
export async function amendmentStatuses(admin: Admin, proIds: string[]): Promise<Map<string, AmendmentStatus[]>> {
  const statuses = new Map<string, AmendmentStatus[]>()
  const signedVersions = await agreementVersionsSigned(admin, proIds)
  const named = proIds.filter((id) => AMENDMENTS.some((a) => appliesTo(a, id, signedVersions.get(id))))
  if (named.length === 0) return statuses

  const { data, error } = await admin
    .from('agreement_signatures')
    .select('id, pro_id, agreement_version, signed_at')
    .in('pro_id', named)
    .in('agreement_version', AMENDMENTS.map((a) => a.version))
  if (error) throw new Error(`Failed to load amendment signatures: ${error.message}`)
  const signed = new Map((data ?? []).map((s) => [`${s.pro_id}|${s.agreement_version}`, s]))

  for (const proId of named) {
    statuses.set(
      proId,
      AMENDMENTS.filter((a) => appliesTo(a, proId, signedVersions.get(proId))).map((a) => {
        const signature = signed.get(`${proId}|${a.version}`)
        return { number: a.number, title: a.title, signatureId: signature?.id ?? null, signedAt: signature?.signed_at ?? null }
      })
    )
  }
  return statuses
}

// The first amendment that applies to this Tidy Pro that they haven't signed yet, or, when
// they owe every amendment a combined document covers, that document instead.
export async function pendingAmendment(admin: Admin, profileId: string): Promise<AgreementAmendment | null> {
  const signedVersions = (await agreementVersionsSigned(admin, [profileId])).get(profileId)
  const pending: AgreementAmendment[] = []
  for (const amendment of AMENDMENTS) {
    if (!appliesTo(amendment, profileId, signedVersions)) continue
    if (!(await amendmentSignature(admin, profileId, amendment))) pending.push(amendment)
  }
  if (pending.length === 0) return null
  const combined = COMBINED_AMENDMENTS.find((c) => c.covers!.includes(pending[0]) && c.covers!.every((a) => pending.includes(a)))
  return combined ?? pending[0]
}

// For Pro pages outside onboarding, after the agreement itself is signed.
export async function requireSignedAmendments(profileId: string, returnTo: string): Promise<void> {
  if (await pendingAmendment(createAdminClient(), profileId)) {
    redirect(`${AMENDMENT_PATH}?next=${encodeURIComponent(returnTo)}`)
  }
}

export async function signAmendment(
  admin: Admin,
  profileId: string,
  amendment: AgreementAmendment,
  signedName: string,
  request: { ipAddress: string | null; userAgent: string | null }
): Promise<{ signatureId: string; alreadySigned: boolean } | { error: string }> {
  const signer = await amendmentSigner(admin, amendment, profileId)
  if (!signer) return { error: 'This amendment doesn’t apply to your account.' }

  const existing = await amendmentSignature(admin, profileId, amendment)
  if (existing) return { signatureId: existing.id, alreadySigned: true }

  // The address and business entity come from the agreement signature this amends.
  const [{ data: profile }, { data: tidyPro }, { data: agreement }] = await Promise.all([
    admin.from('profiles').select('email, first_name, last_name').eq('id', profileId).maybeSingle(),
    admin.from('tidypro_profiles').select('time_zone').eq('id', profileId).maybeSingle(),
    admin
      .from('agreement_signatures')
      .select('address, business_entity, authorized_representative')
      .eq('pro_id', profileId)
      .eq('agreement_version', ICA_VERSION)
      .maybeSingle(),
  ])
  if (!profile) return { error: 'Account not found.' }
  if (!agreement) return { error: 'Sign the contractor agreement first.' }

  const original = await readAmendmentPdf(admin, amendment, profileId)
  if (!original) return { error: 'This amendment doesn’t apply to your account.' }
  const documentSha256 = sha256Hex(original)
  const signatureId = randomUUID()
  const signedAt = new Date()
  const accountName = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || null

  const signed = await buildSignedAgreement(
    original,
    {
      signatureId,
      title: amendment.title,
      version: amendment.version,
      documentSha256,
      signedName,
      businessEntity: agreement.business_entity,
      authorizedRepresentative: agreement.authorized_representative,
      address: agreement.address,
      accountName,
      accountEmail: profile.email,
      signedAt,
      timeZone: tidyPro?.time_zone ?? null,
      ipAddress: request.ipAddress,
      userAgent: request.userAgent,
      consentText: amendment.consentText,
      certificateNote:
        'The signer reviewed the amendment above and signed it electronically in the Tydio app by typing their ' +
        'name, checking the acceptance box, and selecting “Agree and Continue.” Tydio LLC’s signature and date were ' +
        'applied to the amendment by its authorized representative before it was presented. The SHA-256 value ' +
        'identifies the exact amendment document presented at the time of signing, including Tydio LLC’s ' +
        'signature. A copy of this signed amendment was emailed to the signer and to Tydio LLC.',
    },
    signer.layout
  )

  const filePath = `${signatureId}.pdf`
  const { error: uploadError } = await admin.storage
    .from(SIGNED_AGREEMENTS_BUCKET)
    .upload(filePath, signed, { contentType: 'application/pdf', upsert: false })
  if (uploadError) return { error: 'We couldn’t save your signed amendment. Please try again.' }

  // One row per amendment signed (two for a combined document), in one insert so they're
  // recorded together, each pointing at the same signed copy.
  const { error: insertError } = await admin.from('agreement_signatures').insert(
    amendmentsSignedBy(amendment).map((a, i) => ({
      id: i === 0 ? signatureId : randomUUID(),
      pro_id: profileId,
      agreement_version: a.version,
      document_sha256: documentSha256,
      signed_name: signedName,
      business_entity: agreement.business_entity,
      authorized_representative: agreement.authorized_representative,
      address: agreement.address,
      account_name: accountName,
      account_email: profile.email,
      ip_address: request.ipAddress,
      user_agent: request.userAgent,
      consent_text: amendment.consentText,
      signed_pdf_path: filePath,
      signed_at: signedAt.toISOString(),
    }))
  )
  if (insertError) {
    await admin.storage.from(SIGNED_AGREEMENTS_BUCKET).remove([filePath])
    // A second tab signing at the same moment hits the unique index; theirs counts.
    const raced = await amendmentSignature(admin, profileId, amendment)
    if (raced) return { signatureId: raced.id, alreadySigned: true }
    return { error: 'We couldn’t record your signature. Please try again.' }
  }

  return { signatureId, alreadySigned: false }
}

// Emails the signed amendment to the Tidy Pro, with Tydio on bcc.
export async function emailSignedAmendment(
  admin: Admin,
  amendment: AgreementAmendment,
  signatureId: string
): Promise<{ success: true } | { error: string }> {
  const { data: signature } = await admin
    .from('agreement_signatures')
    .select('id, pro_id, signed_name, account_email, signed_at, signed_pdf_path')
    .eq('id', signatureId)
    .maybeSingle()
  if (!signature) return { error: 'Signature not found.' }

  const { data: file, error: downloadError } = await admin.storage.from(SIGNED_AGREEMENTS_BUCKET).download(signature.signed_pdf_path)
  if (downloadError || !file) return { error: 'Signed amendment file not found.' }
  const content = Buffer.from(await file.arrayBuffer()).toString('base64')

  let timeZone: string | null = null
  if (signature.pro_id) {
    const { data: tidyPro } = await admin.from('tidypro_profiles').select('time_zone').eq('id', signature.pro_id).maybeSingle()
    timeZone = tidyPro?.time_zone ?? null
  }
  const date = signedDate(new Date(signature.signed_at), timeZone)
  const numbers = amendmentsSignedBy(amendment).map((a) => a.number).join('-and-')
  const fileName = `Tydio-Agreement-Amendment-${numbers}-${signature.signed_name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'Provider'}-${signature.signed_at.slice(0, 10)}.pdf`

  try {
    await sendEmail({
      to: [{ email: signature.account_email, name: signature.signed_name }],
      bcc: signature.account_email.toLowerCase() === TYDIO_ADMIN_EMAIL ? undefined : [{ email: TYDIO_ADMIN_EMAIL }],
      subject: `Your signed ${amendment.title}`,
      htmlContent: emailShell(`
        <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">Your signed amendment</h2>
        <p style="margin:0 0 16px;font-size:15px;color:#475569;line-height:1.6;">
          Hi ${escapeHtml(signature.signed_name)}, thanks for signing ${escapeHtml(amendment.title)}. Your signed copy
          is attached. Please keep it with your agreement.
        </p>
        <table style="font-size:14px;color:#475569;line-height:1.6;">
          <tr><td style="padding-right:16px;color:#94a3b8;">Signed</td><td>${escapeHtml(date)}</td></tr>
          <tr><td style="padding-right:16px;color:#94a3b8;">Reference</td><td>${escapeHtml(signature.id)}</td></tr>
        </table>
      `),
      attachment: [{ name: fileName, content }],
    })
  } catch (err) {
    console.error(`Signed amendment email for ${signatureId} failed`, err)
    return { error: userFacingError(err, 'Email failed.') }
  }

  // Every amendment this copy records (two for a combined document).
  await admin.from('agreement_signatures').update({ emailed_at: new Date().toISOString() }).eq('signed_pdf_path', signature.signed_pdf_path)
  return { success: true }
}

// Tells Tydio a Tidy Pro signed an amendment, separately from the bcc on their signed
// copy, so it stands out in the inbox.
export async function notifyAdminAmendmentSigned(
  admin: Admin,
  amendment: AgreementAmendment,
  signatureId: string
): Promise<void> {
  const { data: signature } = await admin
    .from('agreement_signatures')
    .select('id, pro_id, signed_name, business_entity, account_email, signed_at')
    .eq('id', signatureId)
    .maybeSingle()
  if (!signature) return

  const covered = amendmentsSignedBy(amendment)
  const lines: string[] = []
  for (const a of covered) {
    const names = await stillToSign(admin, a, signature.pro_id)
    const label = covered.length > 1 ? `Amendment No. ${a.number}: ` : ''
    lines.push(
      names.length === 0
        ? `${label}Everyone named in this amendment has now signed it.`
        : `${label}Still to sign: ${escapeHtml(names.join(', '))}.`
    )
  }
  const date = signedDate(new Date(signature.signed_at), 'America/New_York')
  const row = (label: string, value: string) =>
    `<tr><td style="padding-right:16px;color:#94a3b8;">${label}</td><td>${escapeHtml(value)}</td></tr>`

  await sendEmail({
    to: [{ email: TYDIO_ADMIN_EMAIL }],
    subject: `${signature.signed_name} signed ${amendment.title}`,
    htmlContent: emailShell(`
      <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">Amendment signed</h2>
      <p style="margin:0 0 16px;font-size:15px;color:#475569;line-height:1.6;">
        ${escapeHtml(signature.signed_name)} signed ${escapeHtml(amendment.title)}. Their signed copy was emailed to
        them, with you on bcc.
      </p>
      <table style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 16px;">
        ${row('Signed', date)}
        ${row('Business entity', signature.business_entity ?? 'N/A')}
        ${row('Email', signature.account_email)}
        ${row('Reference', signature.id)}
      </table>
      ${lines.map((l) => `<p style="margin:0 0 8px;font-size:14px;color:#475569;line-height:1.6;">${l}</p>`).join('')}
    `),
  })
}

// Real Tidy Pros (not test accounts, not the one who just signed) this amendment still
// applies to who haven't signed it.
async function stillToSign(admin: Admin, amendment: AgreementAmendment, signedProId: string | null): Promise<string[]> {
  const outstanding: string[] = []
  for (const [proId, signer] of Object.entries(amendment.signers ?? {})) {
    if (signer.test || proId === signedProId) continue
    if (!(await amendmentSignature(admin, proId, amendment))) outstanding.push(signer.legalName)
  }
  if (amendment.everyone) {
    const { data: agreements } = await admin
      .from('agreement_signatures')
      .select('pro_id, signed_name, document_sha256')
      .eq('agreement_version', amendment.everyone.agreementVersion)
    const { data: signedIt } = await admin.from('agreement_signatures').select('pro_id').eq('agreement_version', amendment.version)
    const done = new Set((signedIt ?? []).map((s) => s.pro_id))
    for (const a of agreements ?? []) {
      if (!a.pro_id || a.pro_id === signedProId || isTestAccount(a.pro_id) || done.has(a.pro_id)) continue
      if (signedCopyHasTerms(a.document_sha256, amendment.everyone.exceptDocuments)) continue
      if (amendment.everyone.exceptSigners?.includes(a.pro_id)) continue
      outstanding.push(a.signed_name)
    }
  }
  return outstanding
}
