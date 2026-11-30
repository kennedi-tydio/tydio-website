// One-off: emails every Tidy Pro who's already off the waitlist (booking_allowed) the same
// "You're off the Tydio waitlist!" email Grant Access sends (app/admin/actions.ts). Skips
// anyone whose first name is in --skip (comma-separated, case-insensitive). One email per
// Tidy Pro, so no one sees anyone else's address.
//
//   node --env-file=.env.local scripts/email-off-waitlist-pros.mjs --skip=charonda,lashauna          # dry run
//   node --env-file=.env.local scripts/email-off-waitlist-pros.mjs --skip=charonda,lashauna --send   # send
import { createClient } from '@supabase/supabase-js'

const send = process.argv.includes('--send')
const skip = (process.argv.find((a) => a.startsWith('--skip='))?.slice('--skip='.length) ?? '')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (use --env-file=.env.local).')
  process.exit(1)
}
if (send && !process.env.BREVO_API_KEY) {
  console.error('BREVO_API_KEY must be set to send.')
  process.exit(1)
}

// .env.local points at localhost; emails must link to the live site.
const siteUrl = 'https://www.tydioapp.com'
const escapeHtml = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Same shell as emailShell in lib/email.ts.
function emailShell(body) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width"/></head>
<body style="margin:0;padding:0;background:#f5f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:white;border-radius:16px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.06);">
        <tr><td style="background:#EDFFFF;padding:20px 32px;">
          <img src="${siteUrl}/email-logo.png" alt="Tydio" width="140" height="48" style="display:block;border:0;outline:none;text-decoration:none;font-size:24px;font-weight:800;letter-spacing:-0.5px;color:#38C7CA;" />
        </td></tr>
        <tr><td style="padding:32px;">
          ${body}
        </td></tr>
        <tr><td style="padding:16px 32px 24px;border-top:1px solid #e2e8f0;">
          <p style="margin:0;color:#94a3b8;font-size:12px;">Cleaning made simple.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

const SUBJECT = "You're off the Tydio waitlist!"

// Same as the Tidy Pro email in grantAccessAction.
function emailHtml(firstName) {
  return emailShell(`
    <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">
      You're in, ${escapeHtml(firstName || 'there')}!
    </h2>
    <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">
      Your Tidy Pro account is ready. Sign in to finish setting up your cleaner profile and start accepting jobs.
    </p>
    <a href="${siteUrl}/pro/onboarding"
       style="display:inline-block;margin:8px 0 20px;padding:14px 28px;background:#38C7CA;color:white;text-decoration:none;border-radius:12px;font-weight:700;font-size:15px;">
      Get started
    </a>
    <p style="margin:0;color:#94a3b8;font-size:13px;">
      You were notified because you signed up for Tydio.
    </p>
  `)
}

const admin = createClient(url, key, { auth: { persistSession: false } })
const { data, error } = await admin
  .from('profiles')
  .select('id, first_name, last_name, email')
  .eq('role', 'TIDYPRO')
  .eq('booking_access_status', 'booking_allowed')
  .order('created_at')
if (error) throw error

const people = data ?? []
const recipients = []
for (const p of people) {
  const name = [p.first_name, p.last_name].filter(Boolean).join(' ') || '(no name)'
  let why = null
  if (skip.includes((p.first_name ?? '').trim().toLowerCase())) why = 'skipped by name'
  else if (!p.email) why = 'no email'
  console.log(`${why ? '  -' : '  +'} ${name} <${p.email}>${why ? `  [${why}]` : ''}`)
  if (!why) recipients.push(p)
}
console.log(`\n${people.length} Tidy Pros off the waitlist; ${recipients.length} will be emailed.`)
if (!send) {
  console.log('\nDry run. Add --send to send.')
  process.exit(0)
}

let sent = 0
for (const p of recipients) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { name: process.env.BREVO_SENDER_NAME ?? 'Tydio', email: process.env.BREVO_SENDER_EMAIL ?? 'kennedicoats@tydioapp.com' },
      to: [{ email: p.email, name: p.first_name ?? undefined }],
      subject: SUBJECT,
      htmlContent: emailHtml(p.first_name),
    }),
  })
  if (res.ok) { sent++; console.log(`sent: ${p.first_name} ${p.last_name ?? ''}`) }
  else console.error(`FAILED: ${p.email}: ${await res.text()}`)
}
console.log(`\nSent ${sent} of ${recipients.length}.`)
