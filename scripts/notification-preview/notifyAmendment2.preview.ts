import { it } from 'vitest'
import { createAdminClient } from '@/lib/supabase/admin'
import { emailShell, escapeHtml, sendEmail } from '@/lib/email'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { sendPush } from '@/lib/push'
import { AMENDMENT_2 } from '@/lib/legal/agreementAmendments'
import { isTestAccount } from '@/lib/testAccounts'
import { signedCopyHasTerms } from '@/lib/legal/amendmentRequirements'

// One-off: asks every Tidy Pro who signed agreement version 2026-11-04.2 but not
// Amendment No. 2 to sign it, by email, text (with consent) and push. Until they sign,
// they get no new booking requests (lib/legal/amendmentRequirements). Skips the founder's
// test accounts, the Stripe test harness's Tidy Pros and banned accounts.
//   npx vitest run --config scripts/notification-preview/vitest.config.ts scripts/notification-preview/notifyAmendment2.preview.ts            # dry run
//   SEND=1 npx vitest run --config scripts/notification-preview/vitest.config.ts scripts/notification-preview/notifyAmendment2.preview.ts     # send
//
// SINCE=<ISO time> limits it to Tidy Pros who signed the agreement after then, to reach
// those who joined after an earlier send (the first went out 2026-12-15, so SINCE=2026-12-15T22:17:00Z).
// Tidy Pros whose signed agreement already contains the terms never get it.

const SITE = 'https://tydioapp.com'
const SIGN_URL = `${SITE}/pro/onboarding/amendment`
const P = 'margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;'
const SUBJECT = 'Please sign Amendment No. 2 to your Tydio agreement'

function emailHtml(firstName: string | null): string {
  return emailShell(`
    <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">An amendment to your agreement is ready to sign</h2>
    <p style="${P}">Hi ${escapeHtml(firstName || 'there')},</p>
    <p style="${P}">We&rsquo;ve added <strong>Amendment No. 2</strong> to your Tidy Pro Independent Contractor and Platform Agreement. It&rsquo;s about responding to booking requests:</p>
    <ul style="margin:0 0 12px;padding-left:20px;color:#475569;font-size:15px;line-height:1.6;">
      <li>Accept or decline each booking request before its timer runs out. <strong>Declining is always fine</strong> and doesn&rsquo;t count against you.</li>
      <li>If a request expires without an answer, you&rsquo;ll get a warning. If the next request you get also expires without an answer, we may review your account.</li>
      <li>Answering any request starts the count over. Nothing changes about which jobs you take or when you work.</li>
    </ul>
    <p style="${P}"><strong>You won&rsquo;t receive new booking requests until you sign it.</strong> Bookings you&rsquo;ve already accepted aren&rsquo;t affected. The full amendment is in the app to read before you sign.</p>
    <p style="margin:20px 0;">
      <a href="${SIGN_URL}" style="display:inline-block;background:#38C7CA;color:white;font-weight:600;font-size:15px;text-decoration:none;padding:12px 20px;border-radius:12px;">Review and sign</a>
    </p>
    <p style="${P}">Questions? Just reply to this email.</p>
    <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">&mdash; The Tydio team</p>
  `)
}

const PAYLOAD = {
  title: 'Please sign Amendment No. 2',
  body: 'Please sign Amendment No. 2 to your Tidy Pro agreement (responding to booking requests). You won’t get new booking requests until you sign. Accepted bookings aren’t affected.',
  url: SIGN_URL,
}

it('asks Tidy Pros to sign Amendment No. 2', async () => {
  process.env.NEXT_PUBLIC_SITE_URL = SITE
  const send = process.env.SEND === '1'
  const admin = createAdminClient()
  const version = AMENDMENT_2.everyone!.agreementVersion
  const [{ data: agreements }, { data: signed }] = await Promise.all([
    admin.from('agreement_signatures').select('pro_id, signed_at, document_sha256').eq('agreement_version', version),
    admin.from('agreement_signatures').select('pro_id').eq('agreement_version', AMENDMENT_2.version),
  ])
  const done = new Set((signed ?? []).map((s) => s.pro_id))
  const since = process.env.SINCE ? new Date(process.env.SINCE).getTime() : null
  const owing = (agreements ?? []).filter(
    (a) => !signedCopyHasTerms(a.document_sha256, AMENDMENT_2.everyone!.exceptDocuments) && (since === null || new Date(a.signed_at).getTime() > since)
  )
  const ids = [...new Set(owing.map((a) => a.pro_id).filter((id): id is string => !!id && !done.has(id) && !isTestAccount(id)))]
  const [{ data: profiles }, { data: pros }] = await Promise.all([
    admin.from('profiles').select('id, first_name, last_name, email, role, banned_at').in('id', ids),
    admin.from('tidypro_profiles').select('id, phone, sms_consent').in('id', ids),
  ])
  const proById = new Map((pros ?? []).map((p) => [p.id, p]))
  const recipients = (profiles ?? []).filter((p) => p.role === 'TIDYPRO' && !p.banned_at && !(p.email ?? '').includes('+stripetest'))

  console.log(`${recipients.length} Tidy Pros${send ? '' : ' (dry run)'}:`)
  for (const r of recipients) {
    const pro = proById.get(r.id)
    const sms = canSendSms(pro?.sms_consent ?? null, pro?.phone ?? null)
    const line = `${[r.first_name, r.last_name].filter(Boolean).join(' ')} <${r.email}> text:${sms ? 'yes' : 'no'}`
    if (!send) {
      console.log('  ' + line)
      continue
    }
    const results: string[] = []
    if (r.email) {
      await sendEmail({ to: [{ email: r.email, name: r.first_name ?? undefined }], subject: SUBJECT, htmlContent: emailHtml(r.first_name) })
        .then(() => results.push('email ok'))
        .catch((e) => results.push(`email FAILED ${e}`))
    }
    if (sms) await sendSmsForPayload(pro!.phone!, PAYLOAD).then(() => results.push('text ok')).catch((e) => results.push(`text FAILED ${e}`))
    const devices = await sendPush(r.id, PAYLOAD.title, PAYLOAD.body, PAYLOAD.url).catch(() => -1)
    results.push(`push ${devices < 0 ? 'FAILED' : `${devices} device(s)`}`)
    console.log(`  ${line}: ${results.join(', ')}`)
  }
}, 300_000)
