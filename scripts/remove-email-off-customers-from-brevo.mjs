// One-time cleanup: takes customers who already had email notifications turned
// off in the app off the Brevo customer lists (Georgia and Out of State). From
// now on the app does this when they flip the switch (setEmailNotificationsAction).
// Tidy Pro lists and the Brevo contacts themselves are left alone.
//
//   node --env-file=.env.local scripts/remove-email-off-customers-from-brevo.mjs          # dry run
//   node --env-file=.env.local scripts/remove-email-off-customers-from-brevo.mjs --write  # apply
import { createClient } from '@supabase/supabase-js'

const write = process.argv.includes('--write')
const env = (name) => {
  const value = process.env[name]
  if (!value) {
    console.error(`${name} must be set (use --env-file=.env.local).`)
    process.exit(1)
  }
  return value
}
const admin = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const headers = { 'api-key': env('BREVO_API_KEY'), 'Content-Type': 'application/json', accept: 'application/json' }
const lists = [
  { name: 'Customers', id: Number(env('BREVO_CUSTOMERS_LIST_ID')) },
  { name: 'Out of State Customers', id: Number(env('BREVO_OUT_OF_STATE_CUSTOMERS_LIST_ID')) },
]

async function brevo(path, init = {}) {
  const res = await fetch(`https://api.brevo.com/v3/contacts/lists/${path}`, { ...init, headers, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text().catch(() => '')}`)
  return res.json()
}

async function emailOffCustomers() {
  const emails = new Set()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from('profiles')
      .select('id, email')
      .eq('role', 'USER')
      .eq('email_notifications_enabled', false)
      .order('id')
      .range(from, from + 999)
    if (error) throw new Error(`Loading customers failed: ${error.message}`)
    for (const row of data) if (row.email) emails.add(row.email.trim().toLowerCase())
    if (data.length < 1000) return emails
  }
}

async function listEmails(id) {
  const emails = []
  for (let offset = 0; ; offset += 500) {
    const { contacts = [] } = await brevo(`${id}/contacts?limit=500&offset=${offset}`)
    for (const c of contacts) if (c.email) emails.push(c.email)
    if (contacts.length < 500) return emails
  }
}

const mask = (email) => email.replace(/^(.{2})[^@]*/, '$1***')

const [off, ...members] = await Promise.all([emailOffCustomers(), ...lists.map((l) => listEmails(l.id))])
console.log(`Customers with email notifications off: ${off.size}`)

for (const [i, list] of lists.entries()) {
  const targets = members[i].filter((email) => off.has(email.toLowerCase()))
  console.log(`${list.name}: ${targets.length} of ${members[i].length} contacts to remove`)
  for (const email of targets) console.log(`  ${mask(email)}`)
  if (!write) continue
  // Brevo takes at most 150 emails per call.
  for (let n = 0; n < targets.length; n += 150) {
    const result = await brevo(`${list.id}/contacts/remove`, {
      method: 'POST',
      body: JSON.stringify({ emails: targets.slice(n, n + 150) }),
    })
    const failed = result.contacts?.failure ?? []
    console.log(`  Removed ${result.contacts?.success?.length ?? 0}, failed ${failed.length}`)
    if (failed.length) process.exitCode = 1
  }
}
if (!write) console.log('Dry run: nothing was removed. Run again with --write to remove them.')
