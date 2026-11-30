// One-off: texts every customer who's already off the waitlist (booking_allowed) and has
// opted in to texts the same "You're off the waitlist" text Grant Access now sends
// (lib/waitlistText.ts). They were let in before that text existed. Skips anyone whose
// first name is in --skip (comma-separated, case-insensitive).
//
//   node --env-file=.env.local scripts/text-off-waitlist-customers.mjs --skip=tamara,monica          # dry run
//   node --env-file=.env.local scripts/text-off-waitlist-customers.mjs --skip=tamara,monica --send   # send
import { createClient } from '@supabase/supabase-js'
import twilio from 'twilio'

const send = process.argv.includes('--send')
const skip = (process.argv.find((a) => a.startsWith('--skip='))?.slice('--skip='.length) ?? '')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (use --env-file=.env.local).')
  process.exit(1)
}

// .env.local points at localhost; texts must link to the live site.
const siteUrl = 'https://tydioapp.com'
// Same as textBody(offWaitlistPayload('USER')) in lib.
const TEXT = `Tydio: You're off the waitlist! Your Tydio account is ready. Sign in to book your first cleaning. ${siteUrl}/dashboard`

const admin = createClient(url, key, { auth: { persistSession: false } })
const { data, error } = await admin
  .from('profiles')
  .select('id, first_name, last_name, email, phone, sms_phone, sms_consent')
  .eq('role', 'USER')
  .eq('booking_access_status', 'booking_allowed')
  .order('created_at')
if (error) throw error

const people = data ?? []
const recipients = []
for (const p of people) {
  const name = [p.first_name, p.last_name].filter(Boolean).join(' ') || '(no name)'
  const to = p.sms_phone || p.phone
  let why = null
  if (skip.includes((p.first_name ?? '').trim().toLowerCase())) why = 'skipped by name'
  else if (p.sms_consent !== 'opted_in') why = `not opted in (${p.sms_consent ?? 'never asked'})`
  else if (!to) why = 'no phone'
  console.log(`${why ? '  -' : '  +'} ${name} <${p.email}> ${to ? '...' + to.replace(/\D/g, '').slice(-4) : ''}${why ? `  [${why}]` : ''}`)
  if (!why) recipients.push({ name, to })
}

console.log(`\n${people.length} customers off the waitlist; ${recipients.length} will be texted.`)
console.log(`Text: ${TEXT}`)
if (!send) {
  console.log('\nDry run. Add --send to send.')
  process.exit(0)
}

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
let sent = 0
for (const r of recipients) {
  try {
    await client.messages.create({ to: r.to, from: process.env.TWILIO_PHONE_NUMBER, body: TEXT })
    sent++
    console.log(`sent: ${r.name}`)
  } catch (err) {
    console.error(`FAILED: ${r.name}: ${err.message}`)
  }
}
console.log(`\nSent ${sent} of ${recipients.length}.`)
