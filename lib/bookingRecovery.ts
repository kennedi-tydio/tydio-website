import { randomBytes } from 'crypto'
import type { createAdminClient } from '@/lib/supabase/admin'
import { emailShell, escapeHtml, sendEmail } from '@/lib/email'
import { sendPush } from '@/lib/push'
import { captureServerEvent } from '@/lib/posthogServer'
import { timeZoneForState } from '@/lib/serviceTimeZone'
import { readQuoteDetails } from '@/lib/quoteDetails'

type Admin = ReturnType<typeof createAdminClient>

// Abandoned booking recovery (migration 106). A customer who saw their price
// (lib/pricingQuotes) and left without booking gets up to three reminders, each timed
// from the last price they saw: a push at 30 minutes, an email at 2 hours, and a push at
// 24 hours. Never a text: texts are kept for booking updates.
//
//  - Standard / Deep Cleaning quotes pitch Tidy Tasks as the cheaper option. Tidy Task
//    quotes get reminders about their own tasks instead.
//  - One sequence per customer every COOLDOWN_DAYS.
//  - Booking anything stops it (recordRecoveryBooking, called as a booking is placed;
//    the cron also checks before every send). So does asking a Tidy Pro for a quote.
//  - Nothing goes out in quiet hours (9 p.m. – 9 a.m. where they live). A step that the
//    next one has overtaken is skipped, not sent late; so is any step their settings
//    rule out (push turned off or no device, email notifications off).
//  - A booking within ATTRIBUTION_DAYS of a reminder going out counts as recovered.
//
// Email buttons go to https://www.tydioapp.com and pushes open the customer home page
// (signed-out visitors land on the login screen); there are no booking deep links.
// Each reminder carries a click token, so taps and clicks are counted (recordRecoveryClick).
// Everything is also sent to PostHog as booking_recovery_* events.

export type RecoveryKind = 'full_service' | 'tidy_tasks'
export type RecoveryStep = 'push_30m' | 'email_2h' | 'push_24h'
export type RecoveryChannel = 'push' | 'email'
export type MessageStatus = 'sending' | 'sent' | 'skipped' | 'failed'

export const RECOVERY_STEPS: { step: RecoveryStep; channel: RecoveryChannel; offsetMinutes: number }[] = [
  { step: 'push_30m', channel: 'push', offsetMinutes: 30 },
  { step: 'email_2h', channel: 'email', offsetMinutes: 120 },
  { step: 'push_24h', channel: 'push', offsetMinutes: 24 * 60 },
]

export const STEP_LABELS: Record<RecoveryStep, string> = {
  push_30m: '30 min push',
  email_2h: '2 hr email',
  push_24h: '24 hr push',
}

export const COOLDOWN_DAYS = 7
export const ATTRIBUTION_DAYS = 7
// A quote first noticed this long after its last view is too old to start reminders for.
export const START_WINDOW_HOURS = 6
// Quiet hours, local time: from 9 p.m. to 9 a.m.
export const QUIET_START_HOUR = 21
export const QUIET_END_HOUR = 9
// The last step has no later one to overtake it; quiet hours hold a send back at most
// 12 hours, so past this it's stale.
export const LAST_STEP_GRACE_HOURS = 13
// Two reminders never go out closer together than this (after quiet hours, say).
export const MIN_GAP_MINUTES = 30
export const DEFAULT_RECOVERY_TIME_ZONE = 'America/New_York'

// Every email button links here.
export const RECOVERY_SITE = 'https://www.tydioapp.com'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

function siteUrl(path: string): string {
  return `${(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '')}${path}`
}

// ── Timing ───────────────────────────────────────────────────────────────────

export function localHour(now: Date, timeZone: string): number {
  const read = (tz: string) =>
    Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).formatToParts(now).find((p) => p.type === 'hour')?.value)
  try {
    return read(timeZone)
  } catch {
    return read(DEFAULT_RECOVERY_TIME_ZONE)
  }
}

export function inQuietHours(now: Date, timeZone: string): boolean {
  const hour = localHour(now, timeZone)
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR
}

export function recoveryTimeZone(state: string | null | undefined): string {
  return timeZoneForState(state) ?? DEFAULT_RECOVERY_TIME_ZONE
}

export type StepRecord = { step: RecoveryStep; status: MessageStatus; sent_at: string | null }

export type RecoveryDecision =
  | { action: 'wait'; reason: 'not_due' | 'quiet_hours' | 'gap' }
  | { action: 'skip'; step: RecoveryStep; reason: 'outdated' }
  | { action: 'send'; step: RecoveryStep }
  | { action: 'complete' }

// What to do next for a sequence. Steps go strictly in order, each claimed once.
export function nextRecoveryAction(
  seq: { anchorAt: string; timeZone: string; messages: StepRecord[] },
  now: Date
): RecoveryDecision {
  const done = new Set(seq.messages.map((m) => m.step))
  const index = RECOVERY_STEPS.findIndex((s) => !done.has(s.step))
  if (index === -1) return { action: 'complete' }

  const anchor = new Date(seq.anchorAt).getTime()
  const step = RECOVERY_STEPS[index]
  const due = anchor + step.offsetMinutes * MINUTE
  if (now.getTime() < due) return { action: 'wait', reason: 'not_due' }

  // Overtaken: the next reminder is already due (or, for the last, it's gone stale).
  const next = RECOVERY_STEPS[index + 1]
  const staleAt = next ? anchor + next.offsetMinutes * MINUTE : due + LAST_STEP_GRACE_HOURS * 60 * MINUTE
  if (now.getTime() >= staleAt) return { action: 'skip', step: step.step, reason: 'outdated' }

  const lastSent = Math.max(0, ...seq.messages.filter((m) => m.status === 'sent' && m.sent_at).map((m) => new Date(m.sent_at!).getTime()))
  if (lastSent && now.getTime() - lastSent < MIN_GAP_MINUTES * MINUTE) return { action: 'wait', reason: 'gap' }

  if (inQuietHours(now, seq.timeZone)) return { action: 'wait', reason: 'quiet_hours' }
  return { action: 'send', step: step.step }
}

// ── Copy ─────────────────────────────────────────────────────────────────────

const FULL_SERVICE_PATTERN = /\b(Standard|Deep) Cleaning\b/

// A quote is a Standard / Deep Cleaning one when it includes either (with or without Tidy
// Tasks alongside); otherwise it's Tidy Tasks only. Quotes saved before details were
// kept only have their task names, where the cleaning shows as e.g. "Deep Cleaning · …".
export function quoteKind(quote: { details?: unknown; task_names: string[] | null }): RecoveryKind {
  const details = readQuoteDetails(quote.details)
  if (details) return details.full_service ? 'full_service' : 'tidy_tasks'
  return (quote.task_names ?? []).some((name) => FULL_SERVICE_PATTERN.test(name)) ? 'full_service' : 'tidy_tasks'
}

// Each step has RECOVERY_VARIANTS versions of its copy; one is picked at random for each
// send and saved on the message (booking_recovery_messages.variant), so the admin page
// can compare how each does. Variant 1 is the original copy.
export const RECOVERY_VARIANTS = 3
export type RecoveryVariant = 1 | 2 | 3

export function pickVariant(random: () => number = Math.random): RecoveryVariant {
  return (Math.min(RECOVERY_VARIANTS - 1, Math.floor(random() * RECOVERY_VARIANTS)) + 1) as RecoveryVariant
}

type PushCopy = { title: string; body: string }

// The first push is general, so Standard / Deep Cleaning and Tidy Task quotes share it.
const FIRST_PUSH: PushCopy[] = [
  { title: 'Your clean home is one step away! ✨', body: 'Still thinking about booking? Let a Tidy Pro handle the mess.' },
  { title: 'Your booking is almost done! ✨', body: 'Pick up where you left off and let a Tidy Pro take care of the cleaning.' },
  { title: 'A tidy home is waiting for you 🏡', body: 'You’re just a few taps from booking. Let a Tidy Pro handle the mess.' },
]

// Standard / Deep Cleaning: pitch Tidy Tasks as the cheaper option.
const LAST_PUSH_FULL_SERVICE: PushCopy[] = [
  { title: 'Small tasks. Big relief. 🧹', body: 'Don’t need a full-home cleaning? Book individual Tidy Tasks and get the help you need for less.' },
  { title: 'Only need a little help? 🧽', body: 'With Tidy Tasks, book just the chores you want done, like the dishes or the shower, and pay only for what you need.' },
  { title: 'Clean what matters most ✨', body: 'Skip the full-home cleaning. Book individual Tidy Tasks and get help for less.' },
]

// Tidy Tasks: remind them of their own tasks, never pitch Tidy Tasks again.
const LAST_PUSH_TIDY_TASKS: PushCopy[] = [
  { title: 'Still need a hand? 🧹', body: 'Your Tidy Tasks are just a few taps away. Pick a Tidy Pro and check them off your list.' },
  { title: 'Your to-do list is waiting 📝', body: 'Book your Tidy Tasks today and let a Tidy Pro take them off your plate.' },
  { title: 'Let’s get those tasks done ✨', body: 'Your Tidy Tasks are almost booked. Choose a Tidy Pro and a time that works for you.' },
]

export function recoveryPush(step: 'push_30m' | 'push_24h', kind: RecoveryKind, variant: RecoveryVariant = 1): PushCopy {
  const options = step === 'push_30m' ? FIRST_PUSH : kind === 'full_service' ? LAST_PUSH_FULL_SERVICE : LAST_PUSH_TIDY_TASKS
  return options[variant - 1]
}

export type RecoveryCta = 'continue' | 'tidy_tasks'

// The button's link: the Tydio home page, tagged so the click is counted
// (app/components/RecoveryClickTracker) and shows in PostHog's UTM breakdowns.
export function recoveryEmailLink(cta: RecoveryCta, token: string): string {
  const params = new URLSearchParams({
    utm_source: 'tydio',
    utm_medium: 'email',
    utm_campaign: 'booking_recovery',
    utm_content: cta,
    rc: token,
  })
  return `${RECOVERY_SITE}/?${params}`
}

const P = 'margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;'
const H3 = 'margin:20px 0 8px;font-size:16px;font-weight:700;color:#1a2332;'
const PRIMARY_BUTTON =
  'display:inline-block;margin:8px 8px 8px 0;padding:14px 28px;background:#38C7CA;color:white;text-decoration:none;border-radius:12px;font-weight:700;font-size:15px;'
const SECONDARY_BUTTON =
  'display:inline-block;margin:8px 0;padding:12px 26px;background:white;color:#1a2332;text-decoration:none;border:2px solid #38C7CA;border-radius:12px;font-weight:700;font-size:15px;'
const MAX_LISTED_TASKS = 5

// Already HTML: apostrophes as &rsquo;. No customer text in here.
type FullServiceEmailCopy = { subject: string; intro: string; heading: string; pitch: string; tagline: string }
const FULL_SERVICE_EMAILS: FullServiceEmailCopy[] = [
  {
    subject: 'A cleaner home is still within reach ✨',
    intro: 'Still thinking about getting your home cleaned? Your booking is just a few steps away!',
    heading: 'Looking for a more budget-friendly option?',
    pitch:
      'With Tidy Tasks, you can book individual cleaning tasks instead of paying for a full-home cleaning. Whether it&rsquo;s scrubbing your shower, washing dishes or tackling that kitchen mess, you choose what gets cleaned.',
    tagline: 'Get the help you need without paying for more than you need.',
  },
  {
    subject: 'Your home cleaning is just a few steps away ✨',
    intro: 'You were so close to booking your home cleaning! Pick up right where you left off.',
    heading: 'Only need help with a few things?',
    pitch:
      'Tidy Tasks let you book just the cleaning you need instead of a full-home cleaning. From wiping down the kitchen to folding the laundry, you pick the tasks and a Tidy Pro takes care of them.',
    tagline: 'Pay for exactly what you need, nothing more.',
  },
  {
    subject: 'Still dreaming of a spotless home? ✨',
    intro: 'Your cleaning is still waiting for you. Finish booking in just a few steps!',
    heading: 'Want to spend a little less?',
    pitch:
      'With Tidy Tasks, you don&rsquo;t have to book a full-home cleaning. Choose individual tasks, like scrubbing the bathroom, doing the dishes or cleaning the kitchen, and get help with just those.',
    tagline: 'The help you need, at a price that fits.',
  },
]

type TidyTasksEmailCopy = { subject: string; intro: string; outro: string }
const TIDY_TASKS_EMAILS: TidyTasksEmailCopy[] = [
  {
    subject: 'Your Tidy Tasks are still waiting ✨',
    intro: 'Still thinking about it? Your Tidy Tasks are just a few steps away!',
    outro: 'Pick your Tidy Pro, choose a time that works for you, and check them off your list.',
  },
  {
    subject: 'Your to-do list is almost off your plate ✨',
    intro: 'You&rsquo;re just a few steps from getting help with your Tidy Tasks:',
    outro: 'Choose a Tidy Pro and a time, and let them take it from here.',
  },
  {
    subject: 'Let&rsquo;s get those Tidy Tasks done ✨',
    intro: 'Your Tidy Tasks are ready to book! Here&rsquo;s what you picked:',
    outro: 'Finish booking in just a few steps and enjoy a tidier home.',
  },
]

// Subjects are plain text, not HTML.
function plainSubject(subject: string): string {
  return subject.replace(/&rsquo;/g, '’')
}

export function recoveryEmailSubject(kind: RecoveryKind, variant: RecoveryVariant = 1): string {
  return plainSubject((kind === 'full_service' ? FULL_SERVICE_EMAILS : TIDY_TASKS_EMAILS)[variant - 1].subject)
}

export function recoveryEmail(opts: {
  firstName: string | null
  kind: RecoveryKind
  taskNames: string[]
  token: string
  variant?: RecoveryVariant
}): { subject: string; html: string } {
  const variant = opts.variant ?? 1
  const name = escapeHtml(opts.firstName?.trim() || 'there')
  const signOff = `<p style="${P}margin-top:20px;">Happy tidying,<br/>The Tydio Team</p>`
  const footer = `<p style="margin:16px 0 0;color:#94a3b8;font-size:13px;line-height:1.5;">
      You received this because you started a booking on Tydio. To stop booking emails, turn off Email notifications in
      Profile &rarr; Notifications in the Tydio app.
    </p>`
  const continueButton = `<a href="${escapeHtml(recoveryEmailLink('continue', opts.token))}" style="${PRIMARY_BUTTON}">Continue Booking</a>`

  if (opts.kind === 'full_service') {
    const copy = FULL_SERVICE_EMAILS[variant - 1]
    return {
      subject: recoveryEmailSubject('full_service', variant),
      html: emailShell(`
        <p style="${P}">Hey ${name},</p>
        <p style="${P}">${copy.intro}</p>
        <h3 style="${H3}">${copy.heading}</h3>
        <p style="${P}">${copy.pitch}</p>
        <p style="${P}">${copy.tagline}</p>
        ${continueButton}
        <a href="${escapeHtml(recoveryEmailLink('tidy_tasks', opts.token))}" style="${SECONDARY_BUTTON}">Explore Tidy Tasks</a>
        ${signOff}
        ${footer}
      `),
    }
  }

  const copy = TIDY_TASKS_EMAILS[variant - 1]
  const listed = opts.taskNames.slice(0, MAX_LISTED_TASKS)
  const more = opts.taskNames.length - listed.length
  const taskList =
    listed.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 12px;">
          ${listed
            .map(
              (task) => `<tr>
                <td valign="top" style="width:24px;padding:0 0 6px;color:#38C7CA;font-size:15px;font-weight:700;line-height:1.6;">&#10003;</td>
                <td valign="top" style="padding:0 0 6px;color:#1a2332;font-size:15px;line-height:1.6;">${escapeHtml(task)}</td>
              </tr>`
            )
            .join('')}
          ${more > 0 ? `<tr><td></td><td style="padding:0 0 6px;color:#94a3b8;font-size:14px;">and ${more} more</td></tr>` : ''}
        </table>`
      : ''
  return {
    subject: recoveryEmailSubject('tidy_tasks', variant),
    html: emailShell(`
      <p style="${P}">Hey ${name},</p>
      <p style="${P}">${copy.intro}</p>
      ${taskList}
      <p style="${P}">${copy.outro}</p>
      ${continueButton}
      ${signOff}
      ${footer}
    `),
  }
}

// What a version looks like, for the admin page: the push as sent, or the email with an
// example customer's name and tasks. The token is a dummy that matches no reminder.
export type RecoveryPreview =
  | { channel: 'push'; title: string; body: string }
  | { channel: 'email'; subject: string; html: string }

export const PREVIEW_FIRST_NAME = 'Jordan'
export const PREVIEW_TASK_NAMES = ['Wash the dishes', 'Scrub the shower', 'Wipe down the kitchen counters']

export function recoveryPreview(step: RecoveryStep, kind: RecoveryKind, variant: RecoveryVariant): RecoveryPreview {
  if (step === 'email_2h') {
    const { subject, html } = recoveryEmail({ firstName: PREVIEW_FIRST_NAME, kind, taskNames: PREVIEW_TASK_NAMES, token: '0'.repeat(32), variant })
    return { channel: 'email', subject, html }
  }
  return { channel: 'push', ...recoveryPush(step, kind, variant) }
}

// ── Database ─────────────────────────────────────────────────────────────────

type SequenceRow = {
  id: string
  customer_user_id: string
  quote_id: string | null
  kind: RecoveryKind
  quote_first_viewed_at: string
  anchor_at: string
  time_zone: string
  status: 'active' | 'completed' | 'cancelled' | 'recovered'
  created_at: string
}

const SEQUENCE_COLUMNS = 'id, customer_user_id, quote_id, kind, quote_first_viewed_at, anchor_at, time_zone, status, created_at'

type QuoteLite = { id: string; customer_user_id: string; task_names: string[]; details: unknown; first_viewed_at: string; last_viewed_at: string; booked_at: string | null }

type CustomerProfile = {
  id: string
  role: string
  first_name: string | null
  email: string | null
  state: string | null
  suspended_at: string | null
  banned_at: string | null
  booking_access_status: string | null
  push_consent: string | null
  email_notifications_enabled: boolean | null
}

const PROFILE_COLUMNS = 'id, role, first_name, email, state, suspended_at, banned_at, booking_access_status, push_consent, email_notifications_enabled'

// Only customers who can book right now are reminded to.
export function canBeReminded(p: Pick<CustomerProfile, 'role' | 'suspended_at' | 'banned_at' | 'booking_access_status'> | null): boolean {
  return !!p && p.role === 'USER' && !p.suspended_at && !p.banned_at && p.booking_access_status === 'booking_allowed'
}

async function loadProfile(admin: Admin, customerId: string): Promise<CustomerProfile | null> {
  const { data } = await admin.from('profiles').select(PROFILE_COLUMNS).eq('id', customerId).maybeSingle()
  return (data as CustomerProfile | null) ?? null
}

// Whether the customer has booked (or asked a Tidy Pro for a quote) since `since`.
// Visits a recurring series books by itself don't count.
async function bookedSince(admin: Admin, customerId: string, since: string): Promise<'booked' | 'quote_requested' | null> {
  const { data: bookings } = await admin
    .from('bookings')
    .select('id')
    .eq('user_id', customerId)
    .gte('created_at', since)
    .is('recurring_booking_id', null)
    .limit(1)
  if (bookings && bookings.length > 0) return 'booked'
  const { data: requests } = await admin.from('booking_quote_requests').select('id').eq('user_id', customerId).gte('created_at', since).limit(1)
  if (requests && requests.length > 0) return 'quote_requested'
  return null
}

async function cancelSequence(admin: Admin, sequenceId: string, reason: string, now: Date): Promise<void> {
  await admin
    .from('booking_recovery_sequences')
    .update({ status: 'cancelled', cancel_reason: reason, updated_at: now.toISOString() })
    .eq('id', sequenceId)
    .eq('status', 'active')
}

// Starts a sequence for each customer who saw a price at least 30 minutes ago and left.
export async function startRecoverySequences(admin: Admin, now: Date = new Date()): Promise<{ started: number }> {
  const firstOffset = RECOVERY_STEPS[0].offsetMinutes
  const { data: quotes, error } = await admin
    .from('pricing_quotes')
    .select('id, customer_user_id, task_names, details, first_viewed_at, last_viewed_at, booked_at')
    .is('booked_at', null)
    .lte('last_viewed_at', new Date(now.getTime() - firstOffset * MINUTE).toISOString())
    .gte('last_viewed_at', new Date(now.getTime() - START_WINDOW_HOURS * 60 * MINUTE).toISOString())
    .order('last_viewed_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(`Couldn't load pricing quotes: ${error.message}`)

  // Each customer's latest quote only.
  const latest = new Map<string, QuoteLite>()
  for (const q of (quotes ?? []) as QuoteLite[]) if (!latest.has(q.customer_user_id)) latest.set(q.customer_user_id, q)

  let started = 0
  for (const quote of latest.values()) {
    try {
      const customerId = quote.customer_user_id
      const { data: recent } = await admin
        .from('booking_recovery_sequences')
        .select('id')
        .eq('customer_user_id', customerId)
        .gte('created_at', new Date(now.getTime() - COOLDOWN_DAYS * DAY).toISOString())
        .limit(1)
      if (recent && recent.length > 0) continue

      const profile = await loadProfile(admin, customerId)
      if (!canBeReminded(profile)) continue
      if (await bookedSince(admin, customerId, quote.first_viewed_at)) continue

      const kind = quoteKind(quote)
      const { data: inserted, error: insertError } = await admin
        .from('booking_recovery_sequences')
        .insert({
          customer_user_id: customerId,
          quote_id: quote.id,
          kind,
          quote_first_viewed_at: quote.first_viewed_at,
          anchor_at: quote.last_viewed_at,
          time_zone: recoveryTimeZone(profile!.state),
        })
        .select('id')
        .single()
      if (insertError) {
        if (insertError.code !== '23505') console.error('[Tydio] Starting booking recovery failed:', quote.id, insertError.message)
        continue
      }
      started++
      await captureServerEvent(customerId, 'booking_recovery_started', { sequence_id: inserted.id, kind })
    } catch (err) {
      console.error('[Tydio] Starting booking recovery failed:', quote.id, err)
    }
  }
  return { started }
}

type MessageRow = {
  id: string
  sequence_id: string
  step: RecoveryStep
  channel: RecoveryChannel
  kind: RecoveryKind
  status: MessageStatus
  variant: RecoveryVariant | null
  skip_reason: string | null
  devices: number | null
  sent_at: string | null
  first_clicked_at: string | null
  first_opened_at: string | null
}

const MESSAGE_COLUMNS = 'id, sequence_id, step, channel, kind, status, variant, skip_reason, devices, sent_at, first_clicked_at, first_opened_at'

function newToken(): string {
  return randomBytes(16).toString('hex')
}

// Claims the step (the unique index makes a second claim fail), so it goes out once.
async function claimStep(
  admin: Admin,
  seq: SequenceRow,
  step: RecoveryStep,
  fields: { status: MessageStatus; skip_reason?: string | null; variant?: RecoveryVariant | null },
  now: Date
): Promise<{ id: string; token: string } | null> {
  const token = newToken()
  const { data, error } = await admin
    .from('booking_recovery_messages')
    .insert({
      sequence_id: seq.id,
      customer_user_id: seq.customer_user_id,
      step,
      channel: RECOVERY_STEPS.find((s) => s.step === step)!.channel,
      kind: seq.kind,
      click_token: token,
      status: fields.status,
      skip_reason: fields.skip_reason ?? null,
      variant: fields.variant ?? null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .select('id')
    .single()
  if (error) {
    if (error.code !== '23505') console.error('[Tydio] Claiming recovery step failed:', seq.id, step, error.message)
    return null
  }
  return { id: data.id, token }
}

async function finishStep(
  admin: Admin,
  messageId: string,
  fields: { status: MessageStatus; skip_reason?: string | null; devices?: number | null; sent_at?: string | null; brevo_message_id?: string | null }
): Promise<void> {
  await admin
    .from('booking_recovery_messages')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', messageId)
}

async function sendStep(admin: Admin, seq: SequenceRow, step: RecoveryStep, profile: CustomerProfile, taskNames: string[], now: Date): Promise<MessageStatus | null> {
  const variant = pickVariant()
  const claimed = await claimStep(admin, seq, step, { status: 'sending', variant }, now)
  if (!claimed) return null
  const channel = RECOVERY_STEPS.find((s) => s.step === step)!.channel

  try {
    if (channel === 'push') {
      if (profile.push_consent === 'declined') {
        await finishStep(admin, claimed.id, { status: 'skipped', skip_reason: 'push_off' })
        return 'skipped'
      }
      const { title, body } = recoveryPush(step as 'push_30m' | 'push_24h', seq.kind, variant)
      // The customer home page; signed out, the app sends them to the login screen.
      const devices = await sendPush(seq.customer_user_id, title, body, siteUrl('/dashboard'), siteUrl(`/api/recovery/click?t=${claimed.token}`))
      if (devices === 0) {
        await finishStep(admin, claimed.id, { status: 'skipped', skip_reason: 'no_push_device', devices: 0 })
        return 'skipped'
      }
      await finishStep(admin, claimed.id, { status: 'sent', devices, sent_at: new Date().toISOString() })
      await captureServerEvent(seq.customer_user_id, 'booking_recovery_message_sent', { sequence_id: seq.id, step, channel, kind: seq.kind, variant, devices })
      return 'sent'
    }

    if (!profile.email) {
      await finishStep(admin, claimed.id, { status: 'skipped', skip_reason: 'no_email' })
      return 'skipped'
    }
    if (profile.email_notifications_enabled === false) {
      await finishStep(admin, claimed.id, { status: 'skipped', skip_reason: 'email_off' })
      return 'skipped'
    }
    const { subject, html } = recoveryEmail({ firstName: profile.first_name, kind: seq.kind, taskNames, token: claimed.token, variant })
    const brevoId = await sendEmail({
      to: [{ email: profile.email, name: profile.first_name ?? undefined }],
      subject,
      htmlContent: html,
      tags: [RECOVERY_EMAIL_TAG],
    })
    await finishStep(admin, claimed.id, { status: 'sent', sent_at: new Date().toISOString(), brevo_message_id: brevoId })
    await captureServerEvent(seq.customer_user_id, 'booking_recovery_message_sent', { sequence_id: seq.id, step, channel, kind: seq.kind, variant })
    return 'sent'
  } catch (err) {
    console.error('[Tydio] Booking recovery send failed:', seq.id, step, err)
    await finishStep(admin, claimed.id, { status: 'failed', skip_reason: err instanceof Error ? err.message.slice(0, 200) : 'error' })
    return 'failed'
  }
}

// Moves every active sequence along: stops it if they've booked, then sends, skips or
// waits on its next step. At most one reminder per customer per run.
export async function processRecoverySequences(admin: Admin, now: Date = new Date()): Promise<{ checked: number; sent: number; skipped: number; cancelled: number; completed: number }> {
  const result = { checked: 0, sent: 0, skipped: 0, cancelled: 0, completed: 0 }
  const { data: sequences, error } = await admin
    .from('booking_recovery_sequences')
    .select(SEQUENCE_COLUMNS)
    .eq('status', 'active')
    .order('anchor_at', { ascending: true })
    .limit(200)
  if (error) throw new Error(`Couldn't load recovery sequences: ${error.message}`)

  for (const seq of (sequences ?? []) as SequenceRow[]) {
    result.checked++
    try {
      const stop = await bookedSince(admin, seq.customer_user_id, seq.quote_first_viewed_at)
      if (stop) {
        await cancelSequence(admin, seq.id, stop, now)
        result.cancelled++
        continue
      }
      const profile = await loadProfile(admin, seq.customer_user_id)
      if (!canBeReminded(profile)) {
        await cancelSequence(admin, seq.id, 'not_eligible', now)
        result.cancelled++
        continue
      }

      // Their latest look at a price: coming back pushes the rest of the reminders back,
      // and a newer quote (say, Tidy Tasks after a Deep Cleaning) sets which copy they get.
      const { data: latestQuotes } = await admin
        .from('pricing_quotes')
        .select('id, customer_user_id, task_names, details, first_viewed_at, last_viewed_at, booked_at')
        .eq('customer_user_id', seq.customer_user_id)
        .is('booked_at', null)
        .gte('last_viewed_at', seq.quote_first_viewed_at)
        .order('last_viewed_at', { ascending: false })
        .limit(1)
      const latest = (latestQuotes?.[0] as QuoteLite | undefined) ?? null
      if (latest && new Date(latest.last_viewed_at).getTime() > new Date(seq.anchor_at).getTime()) {
        seq.anchor_at = latest.last_viewed_at
        seq.kind = quoteKind(latest)
        await admin
          .from('booking_recovery_sequences')
          .update({ anchor_at: seq.anchor_at, kind: seq.kind, updated_at: now.toISOString() })
          .eq('id', seq.id)
      }
      // The cart behind it is gone and there's no other (the Stripe test harness deletes
      // its quotes when it cleans up, say): nothing left to remind them about.
      if (!latest && !seq.quote_id) {
        await cancelSequence(admin, seq.id, 'quote_deleted', now)
        result.cancelled++
        continue
      }
      const taskNames = latest?.task_names ?? []

      const { data: messageRows } = await admin.from('booking_recovery_messages').select(MESSAGE_COLUMNS).eq('sequence_id', seq.id)
      const messages = ((messageRows ?? []) as MessageRow[]).map((m) => ({ step: m.step, status: m.status, sent_at: m.sent_at }))

      for (let i = 0; i < RECOVERY_STEPS.length; i++) {
        const decision = nextRecoveryAction({ anchorAt: seq.anchor_at, timeZone: seq.time_zone, messages }, now)
        if (decision.action === 'wait') break
        if (decision.action === 'complete') {
          await admin
            .from('booking_recovery_sequences')
            .update({ status: 'completed', updated_at: now.toISOString() })
            .eq('id', seq.id)
            .eq('status', 'active')
          result.completed++
          break
        }
        if (decision.action === 'skip') {
          await claimStep(admin, seq, decision.step, { status: 'skipped', skip_reason: decision.reason }, now)
          messages.push({ step: decision.step, status: 'skipped', sent_at: null })
          result.skipped++
          continue
        }
        const status = await sendStep(admin, seq, decision.step, profile!, taskNames, now)
        if (status === 'sent') result.sent++
        else if (status === 'skipped') result.skipped++
        // A skipped push (no device, say) lets the next step go out on time; a sent one
        // waits for the next run.
        if (status !== 'skipped') break
        messages.push({ step: decision.step, status, sent_at: null })
      }
    } catch (err) {
      console.error('[Tydio] Booking recovery failed:', seq.id, err)
    }
  }
  return result
}

export async function runBookingRecovery(admin: Admin, now: Date = new Date()) {
  const { started } = await startRecoverySequences(admin, now)
  const processed = await processRecoverySequences(admin, now)
  // Opens every half hour is plenty; the admin page also syncs when it loads.
  let opened = 0
  if (now.getUTCMinutes() % 30 < 5) {
    opened = (await syncRecoveryEmailOpens(admin, now).catch((err) => {
      console.error('[Tydio] Syncing recovery email opens failed:', err)
      return { opened: 0 }
    })).opened
  }
  return { started, ...processed, opened }
}

// ── Email opens ──────────────────────────────────────────────────────────────

export const RECOVERY_EMAIL_TAG = 'booking_recovery'
// Opens are looked for on emails sent this recently.
export const OPEN_SYNC_DAYS = 14
const BREVO_EVENTS_URL = 'https://api.brevo.com/v3/smtp/statistics/events'
const BREVO_PAGE = 2500
const BREVO_MAX_PAGES = 10

export type BrevoOpenEvent = { email: string; date: string; messageId?: string; subject?: string }

export type UnopenedEmail = {
  id: string
  kind: RecoveryKind
  variant: RecoveryVariant | null
  sent_at: string
  brevo_message_id: string | null
  email: string | null
}

// The first open of each email, from Brevo's events: by Brevo's message id, or, for
// emails sent before it was saved, by address and subject on or after the send.
export function matchRecoveryOpens(emails: UnopenedEmail[], events: BrevoOpenEvent[]): Map<string, string> {
  const firstOpen = new Map<string, string>()
  for (const m of emails) {
    const sentAt = Date.parse(m.sent_at)
    const subject = recoveryEmailSubject(m.kind, m.variant ?? 1)
    const address = m.email?.trim().toLowerCase()
    let earliest: number | null = null
    for (const e of events) {
      const at = Date.parse(e.date)
      if (Number.isNaN(at)) continue
      const matches = m.brevo_message_id
        ? e.messageId === m.brevo_message_id
        : !!address && e.email?.toLowerCase() === address && e.subject === subject && at >= sentAt - 60_000
      if (matches && (earliest == null || at < earliest)) earliest = at
    }
    if (earliest != null) firstOpen.set(m.id, new Date(earliest).toISOString())
  }
  return firstOpen
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10)
}

async function fetchBrevoOpens(apiKey: string, since: Date, now: Date): Promise<BrevoOpenEvent[]> {
  const events: BrevoOpenEvent[] = []
  for (let page = 0; page < BREVO_MAX_PAGES; page++) {
    const params = new URLSearchParams({
      event: 'opened',
      startDate: ymd(since),
      // Brevo's dates are whole days; a day ahead covers time zones.
      endDate: ymd(new Date(now.getTime() + DAY)),
      limit: String(BREVO_PAGE),
      offset: String(page * BREVO_PAGE),
    })
    const res = await fetch(`${BREVO_EVENTS_URL}?${params}`, { headers: { 'api-key': apiKey, accept: 'application/json' }, cache: 'no-store' })
    if (!res.ok) throw new Error(`Brevo events ${res.status}`)
    const data = (await res.json().catch(() => ({}))) as { events?: BrevoOpenEvent[] }
    const batch = data.events ?? []
    events.push(...batch)
    if (batch.length < BREVO_PAGE) break
  }
  return events
}

// Records the first open of recent reminder emails that haven't been opened yet.
export async function syncRecoveryEmailOpens(admin: Admin, now: Date = new Date()): Promise<{ checked: number; opened: number }> {
  const apiKey = process.env.BREVO_API_KEY
  if (!apiKey) return { checked: 0, opened: 0 }
  const { data: rows, error } = await admin
    .from('booking_recovery_messages')
    .select('id, customer_user_id, kind, variant, sent_at, brevo_message_id')
    .eq('channel', 'email')
    .eq('status', 'sent')
    .is('first_opened_at', null)
    .gte('sent_at', new Date(now.getTime() - OPEN_SYNC_DAYS * DAY).toISOString())
    .limit(2000)
  if (error) throw new Error(error.message)
  const unopened = (rows ?? []).filter((r): r is typeof r & { sent_at: string } => !!r.sent_at)
  if (unopened.length === 0) return { checked: 0, opened: 0 }

  const customerIds = [...new Set(unopened.map((r) => r.customer_user_id))]
  const emailById = new Map<string, string | null>()
  for (let i = 0; i < customerIds.length; i += 200) {
    const { data } = await admin.from('profiles').select('id, email').in('id', customerIds.slice(i, i + 200))
    for (const p of data ?? []) emailById.set(p.id, p.email)
  }

  const oldest = new Date(Math.min(...unopened.map((r) => Date.parse(r.sent_at))))
  const events = await fetchBrevoOpens(apiKey, oldest, now)
  const opens = matchRecoveryOpens(
    unopened.map((r) => ({
      id: r.id,
      kind: r.kind as RecoveryKind,
      variant: r.variant as RecoveryVariant | null,
      sent_at: r.sent_at,
      brevo_message_id: r.brevo_message_id,
      email: emailById.get(r.customer_user_id) ?? null,
    })),
    events
  )
  for (const [id, openedAt] of opens) {
    await admin
      .from('booking_recovery_messages')
      .update({ first_opened_at: openedAt, updated_at: now.toISOString() })
      .eq('id', id)
      .is('first_opened_at', null)
  }
  return { checked: unopened.length, opened: opens.size }
}

// ── One-off backfill ─────────────────────────────────────────────────────────

// The first moment from `now` that isn't in the customer's quiet hours.
export function firstSendableTime(now: Date, timeZone: string): Date {
  let t = now.getTime()
  for (let i = 0; i < 24 * 12 && inQuietHours(new Date(t), timeZone); i++) t += 5 * MINUTE
  return new Date(t)
}

export type BackfillPlan = { customerId: string; quoteId: string; kind: RecoveryKind; hasPush: boolean; firstSendAt: string }

// Starts reminders for every customer whose latest cart was left unbooked, however long
// ago (the regular job only picks up carts from the last START_WINDOW_HOURS). Same rules
// otherwise: customers who can book, nothing booked or quoted since, no sequence in the
// last COOLDOWN_DAYS.
//
// Each sequence is timed so its first reminder is due straight away (or at 9 a.m. if it's
// quiet hours where they live), and the rest follow the usual schedule from there:
//  - with push: the push now, the email 1½ hours later, the last push the next day;
//  - without push: the push step is recorded as skipped and the email goes now.
// The regular job then sends them. `dryRun` only reports who would be included.
export async function backfillRecoverySequences(
  admin: Admin,
  { now = new Date(), dryRun = false }: { now?: Date; dryRun?: boolean } = {}
): Promise<{ started: number; plans: BackfillPlan[] }> {
  const { data: quotes, error } = await admin
    .from('pricing_quotes')
    .select('id, customer_user_id, task_names, details, first_viewed_at, last_viewed_at, booked_at')
    .is('booked_at', null)
    .order('last_viewed_at', { ascending: false })
    .limit(2000)
  if (error) throw new Error(`Couldn't load pricing quotes: ${error.message}`)

  const latest = new Map<string, QuoteLite>()
  for (const q of (quotes ?? []) as QuoteLite[]) if (!latest.has(q.customer_user_id)) latest.set(q.customer_user_id, q)

  const plans: BackfillPlan[] = []
  let started = 0
  for (const quote of latest.values()) {
    const customerId = quote.customer_user_id
    try {
      const { data: recent } = await admin
        .from('booking_recovery_sequences')
        .select('id')
        .eq('customer_user_id', customerId)
        .gte('created_at', new Date(now.getTime() - COOLDOWN_DAYS * DAY).toISOString())
        .limit(1)
      if (recent && recent.length > 0) continue
      const profile = await loadProfile(admin, customerId)
      if (!canBeReminded(profile)) continue
      if (await bookedSince(admin, customerId, quote.first_viewed_at)) continue

      const { count: devices } = await admin.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('profile_id', customerId)
      const hasPush = profile!.push_consent !== 'declined' && (devices ?? 0) > 0
      const timeZone = recoveryTimeZone(profile!.state)
      const firstSend = firstSendableTime(now, timeZone)
      // Back-dated so the first reminder they can get is due at firstSend.
      const leadMinutes = RECOVERY_STEPS.find((s) => s.step === (hasPush ? 'push_30m' : 'email_2h'))!.offsetMinutes
      const anchorAt = new Date(firstSend.getTime() - leadMinutes * MINUTE).toISOString()
      const kind = quoteKind(quote)
      plans.push({ customerId, quoteId: quote.id, kind, hasPush, firstSendAt: firstSend.toISOString() })
      if (dryRun) continue

      const { data: inserted, error: insertError } = await admin
        .from('booking_recovery_sequences')
        .insert({
          customer_user_id: customerId,
          quote_id: quote.id,
          kind,
          quote_first_viewed_at: quote.first_viewed_at,
          anchor_at: anchorAt,
          time_zone: timeZone,
        })
        .select(SEQUENCE_COLUMNS)
        .single()
      if (insertError) {
        if (insertError.code !== '23505') console.error('[Tydio] Booking recovery backfill failed:', quote.id, insertError.message)
        continue
      }
      if (!hasPush) {
        await claimStep(admin, inserted as SequenceRow, 'push_30m', { status: 'skipped', skip_reason: 'no_push_device' }, now)
      }
      started++
      await captureServerEvent(customerId, 'booking_recovery_started', { sequence_id: inserted.id, kind, backfill: true })
    } catch (err) {
      console.error('[Tydio] Booking recovery backfill failed:', quote.id, err)
    }
  }
  return { started, plans }
}

// ── Bookings and clicks ──────────────────────────────────────────────────────

// Called as a customer's booking is placed (lib/bookingPlacedFollowUp). Stops their
// reminders and, if one had gone out in the last ATTRIBUTION_DAYS, counts the booking
// as recovered. Never throws: the booking is already made.
export async function recordRecoveryBooking(admin: Admin, input: { customerId: string; bookingId: string }, now: Date = new Date()): Promise<void> {
  try {
    const { data: sequences } = await admin
      .from('booking_recovery_sequences')
      .select(SEQUENCE_COLUMNS)
      .eq('customer_user_id', input.customerId)
      .in('status', ['active', 'completed'])
      .gte('created_at', new Date(now.getTime() - (COOLDOWN_DAYS + ATTRIBUTION_DAYS) * DAY).toISOString())
      .order('created_at', { ascending: false })
    const list = (sequences ?? []) as SequenceRow[]
    if (list.length === 0) return

    const [latest, ...older] = list
    for (const seq of older) await cancelSequence(admin, seq.id, 'booked', now)

    const { data: messageRows } = await admin.from('booking_recovery_messages').select(MESSAGE_COLUMNS).eq('sequence_id', latest.id)
    const sent = ((messageRows ?? []) as MessageRow[]).filter((m) => m.status === 'sent' && m.sent_at)
    const firstSent = Math.min(...sent.map((m) => new Date(m.sent_at!).getTime()))
    if (sent.length === 0 || now.getTime() - firstSent > ATTRIBUTION_DAYS * DAY) {
      await cancelSequence(admin, latest.id, 'booked', now)
      return
    }

    const { data: booking } = await admin.from('bookings').select('total_customer_charge, full_service').eq('id', input.bookingId).maybeSingle()
    const revenue = booking?.total_customer_charge != null ? Math.round(Number(booking.total_customer_charge) * 100) / 100 : null
    const bookedKind: RecoveryKind = booking?.full_service ? 'full_service' : 'tidy_tasks'
    const afterClick = sent.some((m) => m.first_clicked_at && new Date(m.first_clicked_at).getTime() <= now.getTime())
    // They were pitched Tidy Tasks (a Standard / Deep Cleaning reminder went out) and booked them.
    const pitchedTidyTasks = sent.some((m) => m.kind === 'full_service')
    const convertedToTidyTasks = pitchedTidyTasks && bookedKind === 'tidy_tasks'

    const { data: updated } = await admin
      .from('booking_recovery_sequences')
      .update({
        status: 'recovered',
        recovered_booking_id: input.bookingId,
        recovered_at: now.toISOString(),
        recovered_revenue: revenue,
        recovered_kind: bookedKind,
        recovered_after_click: afterClick,
        updated_at: now.toISOString(),
      })
      .eq('id', latest.id)
      .in('status', ['active', 'completed'])
      .select('id')
    if (!updated || updated.length === 0) return

    await captureServerEvent(input.customerId, 'booking_recovery_converted', {
      sequence_id: latest.id,
      booking_id: input.bookingId,
      revenue,
      original_kind: latest.kind,
      booked_kind: bookedKind,
      converted_to_tidy_tasks: convertedToTidyTasks,
      after_click: afterClick,
      reminders_sent: sent.length,
    })
  } catch (err) {
    console.error('[Tydio] Recording recovered booking failed:', input.bookingId, err)
  }
}

export function isRecoveryCta(value: unknown): value is RecoveryCta | 'push' {
  return value === 'continue' || value === 'tidy_tasks' || value === 'push'
}

// A tap on a reminder push or a click on an email button. Returns false for an unknown token.
export async function recordRecoveryClick(admin: Admin, token: string, cta: RecoveryCta | 'push', now: Date = new Date()): Promise<boolean> {
  if (!/^[0-9a-f]{32}$/.test(token)) return false
  const { data: message } = await admin
    .from('booking_recovery_messages')
    .select('id, sequence_id, customer_user_id, step, channel, kind, status, variant, first_clicked_at, click_count')
    .eq('click_token', token)
    .maybeSingle()
  if (!message || message.status !== 'sent') return false

  const firstClick = !message.first_clicked_at
  await admin
    .from('booking_recovery_messages')
    .update({
      click_count: (message.click_count ?? 0) + 1,
      first_clicked_at: message.first_clicked_at ?? now.toISOString(),
      last_cta: cta,
      updated_at: now.toISOString(),
    })
    .eq('id', message.id)

  await captureServerEvent(message.customer_user_id, 'booking_recovery_clicked', {
    sequence_id: message.sequence_id,
    step: message.step,
    channel: message.channel,
    kind: message.kind,
    variant: message.variant,
    cta,
    first_click: firstClick,
  })
  return true
}

// ── Admin metrics ────────────────────────────────────────────────────────────

export type RecoverySequenceStat = Pick<SequenceRow, 'id' | 'kind' | 'status'> & {
  recovered_revenue: number | string | null
  recovered_kind: RecoveryKind | null
  recovered_after_click: boolean | null
  cancel_reason: string | null
}
export type RecoveryMessageStat = Pick<MessageRow, 'sequence_id' | 'step' | 'kind' | 'status' | 'variant' | 'skip_reason' | 'devices' | 'first_clicked_at'> & {
  // Emails only. Missing when the page didn't load it.
  first_opened_at?: string | null
}

// Opened an email: Brevo saw it opened, or they clicked a button (images can be blocked).
export function wasOpened(m: Pick<RecoveryMessageStat, 'first_clicked_at' | 'first_opened_at'>): boolean {
  return !!m.first_opened_at || !!m.first_clicked_at
}

export type RecoveryStepStats = {
  step: RecoveryStep
  sent: number
  skipped: number
  failed: number
  skipReasons: Record<string, number>
  // Emails only; null for pushes.
  opened: number | null
  openRate: number | null
  clicked: number
  clickRate: number | null
}

export type RecoveryVariantStats = {
  step: RecoveryStep
  variant: RecoveryVariant
  sent: number
  // Emails only; null for pushes.
  opened: number | null
  openRate: number | null
  clicked: number
  clickRate: number | null
  // Sequences that got this version of this step and then booked.
  recovered: number
  recoveryRate: number | null
}

export type RecoveryStats = {
  started: number
  active: number
  cancelled: number
  // Sequences at least one reminder actually reached.
  reached: number
  recovered: number
  recoveredAfterClick: number
  recoveryRate: number | null
  recoveredRevenue: number
  // Pitched Tidy Tasks (a Standard / Deep Cleaning reminder went out)…
  pitchedTidyTasks: number
  // …and booked Tidy Tasks.
  convertedToTidyTasks: number
  steps: RecoveryStepStats[]
  variants: RecoveryVariantStats[]
}

function isEmailStep(step: RecoveryStep): boolean {
  return RECOVERY_STEPS.find((s) => s.step === step)!.channel === 'email'
}

export function summarizeRecovery(sequences: RecoverySequenceStat[], messages: RecoveryMessageStat[]): RecoveryStats {
  const ids = new Set(sequences.map((s) => s.id))
  const ours = messages.filter((m) => ids.has(m.sequence_id))
  const sent = ours.filter((m) => m.status === 'sent')
  const reachedIds = new Set(sent.map((m) => m.sequence_id))
  const pitchedIds = new Set(sent.filter((m) => m.kind === 'full_service').map((m) => m.sequence_id))
  const recovered = sequences.filter((s) => s.status === 'recovered')

  const steps = RECOVERY_STEPS.map(({ step }): RecoveryStepStats => {
    const forStep = ours.filter((m) => m.step === step)
    const stepSent = forStep.filter((m) => m.status === 'sent')
    const skipReasons: Record<string, number> = {}
    for (const m of forStep.filter((m) => m.status === 'skipped')) {
      const reason = m.skip_reason ?? 'other'
      skipReasons[reason] = (skipReasons[reason] ?? 0) + 1
    }
    const clicked = stepSent.filter((m) => m.first_clicked_at).length
    const opened = isEmailStep(step) ? stepSent.filter(wasOpened).length : null
    return {
      step,
      sent: stepSent.length,
      skipped: forStep.filter((m) => m.status === 'skipped').length,
      failed: forStep.filter((m) => m.status === 'failed').length,
      skipReasons,
      opened,
      openRate: opened == null || stepSent.length === 0 ? null : opened / stepSent.length,
      clicked,
      clickRate: stepSent.length === 0 ? null : clicked / stepSent.length,
    }
  })

  const recoveredIds = new Set(recovered.map((s) => s.id))
  const variants = RECOVERY_STEPS.flatMap(({ step }) =>
    ([1, 2, 3] as RecoveryVariant[]).map((variant): RecoveryVariantStats => {
      const got = sent.filter((m) => m.step === step && m.variant === variant)
      const clicked = got.filter((m) => m.first_clicked_at).length
      const booked = got.filter((m) => recoveredIds.has(m.sequence_id)).length
      const opened = isEmailStep(step) ? got.filter(wasOpened).length : null
      return {
        step,
        variant,
        sent: got.length,
        opened,
        openRate: opened == null || got.length === 0 ? null : opened / got.length,
        clicked,
        clickRate: got.length === 0 ? null : clicked / got.length,
        recovered: booked,
        recoveryRate: got.length === 0 ? null : booked / got.length,
      }
    })
  )

  return {
    started: sequences.length,
    active: sequences.filter((s) => s.status === 'active').length,
    cancelled: sequences.filter((s) => s.status === 'cancelled').length,
    reached: reachedIds.size,
    recovered: recovered.length,
    recoveredAfterClick: recovered.filter((s) => s.recovered_after_click).length,
    recoveryRate: reachedIds.size === 0 ? null : recovered.length / reachedIds.size,
    recoveredRevenue: Math.round(recovered.reduce((sum, s) => sum + Number(s.recovered_revenue ?? 0), 0) * 100) / 100,
    pitchedTidyTasks: pitchedIds.size,
    convertedToTidyTasks: recovered.filter((s) => pitchedIds.has(s.id) && s.recovered_kind === 'tidy_tasks').length,
    steps,
    variants,
  }
}

export const SKIP_REASON_LABELS: Record<string, string> = {
  outdated: 'overtaken',
  push_off: 'push off',
  no_push_device: 'no device',
  email_off: 'email off',
  no_email: 'no email',
}
