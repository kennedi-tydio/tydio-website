import { it } from 'vitest'
import { createAdminClient } from '@/lib/supabase/admin'
import { emailShell, escapeHtml, sendEmail } from '@/lib/email'
import { AMENDMENT_2 } from '@/lib/legal/agreementAmendments'
import { isTestAccount } from '@/lib/testAccounts'

// One-off (2026-12-15): tells every Tidy Pro who signed agreement version 2026-11-04.2 that
// it has been amended (Amendment No. 2, responding to booking requests) and what it covers.
// Those who already signed it are told they're all set. If they signed before e4ae524 went
// live, they also get an apology that the in-app summary then described Amendment No. 1.
// Everyone else is asked to sign. Skips the founder's test accounts, the Stripe test
// harness's Tidy Pros and banned accounts. Email only.
//   npx vitest run --config scripts/notification-preview/vitest.config.ts scripts/notification-preview/notifyIcaAmended.preview.ts          # dry run
//   SEND=1 npx vitest run --config scripts/notification-preview/vitest.config.ts scripts/notification-preview/notifyIcaAmended.preview.ts   # send

const SITE = 'https://tydioapp.com'
const SIGN_URL = `${SITE}/pro/onboarding/amendment`
// When the signing page started showing Amendment No. 2's own summary (deployment of e4ae524).
const SUMMARY_FIXED_AT = '2026-12-16T02:31:47Z'
const SUBJECT = 'Your Tydio agreement has been amended (Amendment No. 2)'
const P = 'margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;'
const H = 'margin:0 0 6px;color:#1a2332;font-size:15px;font-weight:700;'
const LI = 'margin:0 0 6px;'

type Status = { signedAt: string | null }

function emailHtml(firstName: string | null, { signedAt }: Status): string {
  const signed = !!signedAt
  const sawWrongSummary = signed && signedAt! < SUMMARY_FIXED_AT
  const intro = signed
    ? `Your Tidy Pro Independent Contractor and Platform Agreement has been amended by <strong>Amendment No. 2</strong>, about responding to booking requests. Thank you for already signing it. Your signed copy was emailed to you.`
    : `Your Tidy Pro Independent Contractor and Platform Agreement has been amended by <strong>Amendment No. 2</strong>, about responding to booking requests. It&rsquo;s ready for you to sign in the app.`
  const apology = sawWrongSummary
    ? `<p style="${P}">When you signed, the summary on the page in the app was describing Amendment No. 1 by mistake. We&rsquo;re sorry about that. The PDF you read and signed was the correct Amendment No. 2. Here&rsquo;s what it covers in plain words.</p>`
    : ''
  const status = signed
    ? `<p style="${P}">Since you&rsquo;ve signed, you&rsquo;re all set and will keep receiving booking requests.</p>`
    : `<p style="${P}"><strong>You won&rsquo;t receive new booking requests until you sign it.</strong> Bookings you&rsquo;ve already accepted aren&rsquo;t affected. The full amendment is in the app to read before you sign.</p>
       <p style="margin:20px 0;">
         <a href="${SIGN_URL}" style="display:inline-block;background:#38C7CA;color:white;font-weight:600;font-size:15px;text-decoration:none;padding:12px 20px;border-radius:12px;">Review and sign</a>
       </p>`

  return emailShell(`
    <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">Your agreement has been amended</h2>
    <p style="${P}">Hi ${escapeHtml(firstName || 'there')},</p>
    <p style="${P}">${intro}</p>
    ${apology}
    <p style="${H}">Responding to booking requests</p>
    <ul style="margin:0 0 12px;padding-left:20px;color:#475569;font-size:15px;line-height:1.6;">
      <li style="${LI}">Each booking request shows how long you have to respond. Accept it, decline it or suggest another time before the timer runs out.</li>
      <li style="${LI}"><strong>Declining is always fine</strong> and never counts against you.</li>
      <li style="${LI}">If a request expires without an answer, you&rsquo;ll get a warning. If the next request you get also expires without an answer, we may review your account and may end the agreement.</li>
      <li style="${LI}">Answering any request starts the count over.</li>
      <li style="${LI}">A request that expires because of a problem on our side doesn&rsquo;t count, and you can always ask us to review an expiry.</li>
    </ul>
    <p style="${H}">What stays the same</p>
    <p style="${P}">You still choose your availability and which jobs you take, and there&rsquo;s no minimum number of bookings. Your pay and everything else in your agreement are unchanged.</p>
    ${status}
    <p style="${P}">Questions? Just reply to this email.</p>
    <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">&mdash; The Tydio team</p>
  `)
}

it('tells Tidy Pros their agreement has been amended', async () => {
  process.env.NEXT_PUBLIC_SITE_URL = SITE
  const send = process.env.SEND === '1'
  const admin = createAdminClient()
  const [{ data: agreements }, { data: signedIt }] = await Promise.all([
    admin.from('agreement_signatures').select('pro_id').eq('agreement_version', AMENDMENT_2.everyone!.agreementVersion),
    admin.from('agreement_signatures').select('pro_id, signed_at').eq('agreement_version', AMENDMENT_2.version),
  ])
  const signedAt = new Map((signedIt ?? []).map((s) => [s.pro_id, s.signed_at]))
  const ids = [...new Set((agreements ?? []).map((a) => a.pro_id).filter((id): id is string => !!id && !isTestAccount(id)))]
  const { data: profiles } = await admin.from('profiles').select('id, first_name, last_name, email, role, banned_at').in('id', ids)
  const recipients = (profiles ?? []).filter((p) => p.role === 'TIDYPRO' && !p.banned_at && !!p.email && !p.email.includes('+stripetest'))

  console.log(`${recipients.length} Tidy Pros${send ? '' : ' (dry run)'}:`)
  for (const r of recipients) {
    const status: Status = { signedAt: signedAt.get(r.id) ?? null }
    const kind = !status.signedAt ? 'asked to sign' : status.signedAt < SUMMARY_FIXED_AT ? 'signed (with apology)' : 'signed'
    const line = `${[r.first_name, r.last_name].filter(Boolean).join(' ')} <${r.email}> ${kind}`
    if (!send) {
      console.log('  ' + line)
      continue
    }
    const result = await sendEmail({ to: [{ email: r.email!, name: r.first_name ?? undefined }], subject: SUBJECT, htmlContent: emailHtml(r.first_name, status) })
      .then(() => 'email ok')
      .catch((e) => `email FAILED ${e}`)
    console.log(`  ${line}: ${result}`)
  }
}, 300_000)
