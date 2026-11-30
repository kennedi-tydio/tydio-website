// One-off: texts Tidy Pros who are off the waitlist, opted in to texts, came back after
// they were let in, but haven't finished onboarding or paid for their background check,
// how many customers are near them, to nudge them to finish. Sign-ins aren't recorded, so
// "came back" means their Tidy Pro profile was saved on or after the day they were let in. "Near" is counted the same way as the admin Users page
// (customersNearPro in lib/prosNearZip): customers (not suspended or banned) whose ZIP
// center is within the Tidy Pro's travel radius (default and cap 25 mi), measured from
// their saved address, else their ZIP. Private Tidy Pros (lib/privateTidyPros) and
// Stripe test accounts are left out. Tidy Pros with 0 customers nearby aren't texted.
//
//   node --env-file=.env.local scripts/text-pros-customers-nearby.mjs --skip=charonda,lashauna          # dry run
//   node --env-file=.env.local scripts/text-pros-customers-nearby.mjs --skip=charonda,lashauna --send   # send
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import twilio from 'twilio'

const send = process.argv.includes('--send')
const skip = (process.argv.find((a) => a.startsWith('--skip='))?.slice('--skip='.length) ?? '')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

const MAX_RADIUS = 25 // MAX_TRAVEL_RADIUS_MILES in lib/cleanerMatching
const PRIVATE_PROS = ['26c6fa0a-3fff-4d86-97b5-340400c8d93d', '853ac2a7-a148-4521-bf4a-b250319abc8e']
const siteUrl = 'https://www.tydioapp.com'

const zipCoords = JSON.parse(readFileSync(new URL('../lib/zipCoordinates.json', import.meta.url), 'utf8'))
const zipPoint = (zip) => {
  const five = zip?.trim().match(/^(\d{5})(?:-\d{4})?$/)?.[1]
  const p = five ? zipCoords[five] : undefined
  return p ? { latitude: p[0], longitude: p[1] } : null
}
function miles(a, b) {
  const toRad = (d) => (d * Math.PI) / 180
  const h = Math.sin(toRad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(toRad(b.longitude - a.longitude) / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(h))
}

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// Customer locations, as customerPoints on the admin Users page.
const { data: customers, error: cErr } = await admin
  .from('profiles').select('id, zip_code').eq('role', 'USER').is('suspended_at', null).is('banned_at', null)
if (cErr) throw cErr
const { data: addresses } = await admin
  .from('user_addresses').select('user_id, zip_code').order('is_default', { ascending: false }).order('created_at')
const savedZip = new Map()
for (const a of addresses ?? []) if (a.zip_code && !savedZip.has(a.user_id)) savedZip.set(a.user_id, a.zip_code)
const customerPoints = customers
  .map((c) => zipPoint(c.zip_code) ?? zipPoint(savedZip.get(c.id)))
  .filter(Boolean)

const { data: pros, error: pErr } = await admin
  .from('profiles')
  .select('id, first_name, last_name, email, zip_code, phone, sms_consent, booking_access_granted_at')
  .eq('role', 'TIDYPRO').eq('booking_access_status', 'booking_allowed').order('created_at')
if (pErr) throw pErr
const { data: proRows } = await admin
  .from('tidypro_profiles')
  .select('id, phone, sms_consent, latitude, longitude, zip_code, travel_radius_miles, onboarding_completed_notified_at, updated_at')
  .in('id', pros.map((p) => p.id))
const proById = new Map((proRows ?? []).map((r) => [r.id, r]))
const { data: checks } = await admin.from('background_checks').select('pro_id, fee_paid_at').in('pro_id', pros.map((p) => p.id))
const paidBackgroundCheck = new Set((checks ?? []).filter((c) => c.fee_paid_at).map((c) => c.pro_id))

const recipients = []
for (const p of pros) {
  const name = [p.first_name, p.last_name].filter(Boolean).join(' ') || '(no name)'
  const tp = proById.get(p.id)
  const lastActive = tp?.updated_at ?? null
  const to = tp ? (tp.phone ?? p.phone) : p.phone
  const consent = tp ? tp.sms_consent : p.sms_consent

  const point = tp?.latitude != null && tp?.longitude != null
    ? { latitude: tp.latitude, longitude: tp.longitude }
    : zipPoint(tp?.zip_code || p.zip_code)
  const radius = Math.min(tp?.travel_radius_miles ?? MAX_RADIUS, MAX_RADIUS)
  const count = point ? customerPoints.filter((c) => miles(point, c) <= radius).length : null

  let why = null
  if (skip.includes((p.first_name ?? '').trim().toLowerCase())) why = 'skipped by name'
  else if (PRIVATE_PROS.includes(p.id) || /stripetest/i.test(p.email ?? '')) why = 'your own / test account'
  else if (tp?.onboarding_completed_notified_at) why = 'already finished onboarding'
  else if (consent !== 'opted_in' || !to) why = `not opted in to texts (${consent ?? 'never asked'})`
  else if (paidBackgroundCheck.has(p.id)) why = 'paid for background check'
  else if (!lastActive || (p.booking_access_granted_at && lastActive.slice(0, 10) < p.booking_access_granted_at.slice(0, 10))) why = 'no activity since let in'
  else if (count == null) why = 'no location to measure from'
  else if (count === 0) why = 'no customers nearby'

  console.log(`${why ? '  -' : '  +'} ${name}: ${count ?? '?'} customers within ${radius} mi, last active ${lastActive?.slice(0, 10) ?? 'never'}, let in ${p.booking_access_granted_at?.slice(0, 10) ?? '?'}${why ? `  [${why}]` : ''}`)
  if (!why) recipients.push({ name, to, text: textFor(count) })
}

function textFor(count) {
  const people = count === 1 ? '1 customer is' : `${count} customers are`
  return `Tydio: ${people} signed up near you on Tydio! Finish setting up your Tidy Pro profile so they can book you: ${siteUrl}/pro/onboarding`
}

console.log(`\n${recipients.length} will be texted.`)
for (const r of recipients) console.log(`  ${r.name}: ${r.text}`)
if (!send) { console.log('\nDry run. Add --send to send.'); process.exit(0) }

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
let sent = 0
for (const r of recipients) {
  try {
    await client.messages.create({ to: r.to, from: process.env.TWILIO_PHONE_NUMBER, body: r.text })
    sent++; console.log(`sent: ${r.name}`)
  } catch (err) { console.error(`FAILED: ${r.name}: ${err.message}`) }
}
console.log(`\nSent ${sent} of ${recipients.length}.`)
