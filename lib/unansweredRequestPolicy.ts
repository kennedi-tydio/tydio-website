import type { createAdminClient } from '@/lib/supabase/admin'
import { TYDIO_ADMIN_EMAIL, emailShell, escapeHtml, sendEmail } from '@/lib/email'
import { type NotificationPayload, notifyUnansweredRequestWarning } from '@/lib/notifications'
import { sendPushForPayload } from '@/lib/push'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { AMENDMENT_REQUIREMENTS, proIdsWithPendingAmendment, signedCopyHasTerms } from '@/lib/legal/amendmentRequirements'

type Admin = ReturnType<typeof createAdminClient>

// The report filed on /admin/reports for each booking request a Tidy Pro let expire
// without accepting or declining it.
export const UNANSWERED_REQUEST_EVENT = 'request_unanswered'

// The policy: the first unanswered request is a warning to the Tidy Pro. A second one in a
// row, with no request answered in between, reaches the ban threshold: the admin is
// emailed and decides whether to ban them from /admin/reports. Nothing is banned
// automatically, and the Tidy Pro hears only the usual "Request expired" notice. Answering
// any request (accept, decline or suggest another time) starts the count over. Deleting
// a report on /admin/reports takes it out of the count.
export const BAN_AT_STREAK = 2

// Amendment No. 2 (lib/legal/agreementAmendments), which adds this policy to the agreement.
// Since 2026-12-17 the agreement itself contains it too, so a Tidy Pro who signed one of
// those agreement files agreed to it when they signed the agreement.
export const POLICY_AMENDMENT_VERSION = '2026-11-04.2+amendment-2'
const POLICY_REQUIREMENT = AMENDMENT_REQUIREMENTS.find((r) => r.version === POLICY_AMENDMENT_VERSION)!

// When this Tidy Pro agreed to the policy: signing Amendment No. 2, or signing an agreement
// file that already contains it. Null if they haven't.
export async function policyAgreedAt(admin: Admin, tidyProId: string): Promise<string | null> {
  const { data } = await admin
    .from('agreement_signatures')
    .select('agreement_version, signed_at, document_sha256')
    .eq('pro_id', tidyProId)
    .in('agreement_version', [POLICY_AMENDMENT_VERSION, POLICY_REQUIREMENT.agreementVersion!])
  const times = (data ?? [])
    .filter(
      (s) =>
        s.agreement_version === POLICY_AMENDMENT_VERSION || signedCopyHasTerms(s.document_sha256, POLICY_REQUIREMENT.exceptDocuments)
    )
    .map((s) => s.signed_at as string)
    .sort()
  return times[0] ?? null
}

// Whether this Tidy Pro had an agreement amendment to sign while the request was open: one
// they still owe, or one they signed after the request reached them. Either way they
// couldn't answer it for at least part of its window (the Pro actions refuse until they
// sign), so it isn't held against them.
export async function hadAmendmentToSign(admin: Admin, tidyProId: string, sentAtIso: string): Promise<boolean> {
  if ((await proIdsWithPendingAmendment(admin, [tidyProId])).size > 0) return true
  const { data } = await admin
    .from('agreement_signatures')
    .select('agreement_version, signed_at')
    .eq('pro_id', tidyProId)
    .in('agreement_version', AMENDMENT_REQUIREMENTS.map((r) => r.version))
  const sent = new Date(sentAtIso).getTime()
  return (data ?? []).some((s) => new Date(s.signed_at as string).getTime() > sent)
}

export type UnansweredAction = 'warning' | 'ban_threshold'

export function unansweredAction(streak: number): UnansweredAction {
  return streak >= BAN_AT_STREAK ? 'ban_threshold' : 'warning'
}

export type UnansweredOutcome =
  | { recorded: false; reason: 'answered' | 'not_tidy_pro' | 'already_recorded' | 'error' }
  // Filed on /admin/reports, but before the Tidy Pro agreed to the policy, or while they
  // had an agreement amendment to sign: no warning, and it doesn't count toward two in a row.
  | { recorded: false; reason: 'not_agreed' }
  | { recorded: true; streak: number; action: UnansweredAction }

type RequestTimes = { response_window_started_at: string | null; created_at: string }

// When the Tidy Pro got the request: its response window's start (lib/requestResponseWindow).
export function requestSentAt(b: RequestTimes): string {
  return b.response_window_started_at ?? b.created_at
}

type BookingRow = RequestTimes & { id: string; decision_status: string | null }

// Whether the Tidy Pro answered any request they got after `afterIso` and before
// `beforeIso`, which breaks the streak. A suggested time counts as an answer.
async function answeredBetween(admin: Admin, tidyProId: string, currentId: string, afterIso: string, beforeIso: string): Promise<boolean> {
  // The window starts at or after the booking's creation, so created_at <= beforeIso
  // narrows the query safely; the exact "received" time is checked below.
  const { data } = await admin
    .from('bookings')
    .select('id, decision_status, response_window_started_at, created_at')
    .eq('tidy_pro_id', tidyProId)
    .neq('id', currentId)
    .lte('created_at', beforeIso)
    .or(`created_at.gt.${afterIso},response_window_started_at.gt.${afterIso}`)
  const between = ((data ?? []) as BookingRow[]).filter((b) => {
    const sent = requestSentAt(b)
    return sent > afterIso && sent < beforeIso
  })
  if (between.some((b) => b.decision_status === 'accepted' || b.decision_status === 'declined')) return true
  if (between.length === 0) return false
  const { data: proposals } = await admin
    .from('booking_messages')
    .select('id')
    .in('booking_id', between.map((b) => b.id))
    .eq('kind', 'time_proposal')
    .limit(1)
  return !!proposals?.length
}

function metadataOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

// Called once a pending request has expired without an answer: at the end of its response
// window (lib/requestResponseJobs) or at the acceptance cutoff (lib/bookingRequestGroups).
// Files the report, then warns the Tidy Pro by email, text and push, or emails the admin
// that they've reached the ban threshold. Safe to call twice for the same request: a second call records nothing and sends
// nothing. sentPolicyNotice says whether the caller still needs its own expiry notice.
export async function handleUnansweredRequest(
  admin: Admin,
  input: { bookingId: string; tidyProId: string },
  now: Date = new Date()
): Promise<UnansweredOutcome> {
  try {
    const { data: profile } = await admin
      .from('profiles')
      .select('id, role, email, first_name, last_name')
      .eq('id', input.tidyProId)
      .maybeSingle()
    if (!profile || profile.role !== 'TIDYPRO') return { recorded: false, reason: 'not_tidy_pro' }

    // Suggesting another time is an answer, even if the customer never replied to it.
    const { data: proposals } = await admin
      .from('booking_messages')
      .select('id')
      .eq('booking_id', input.bookingId)
      .eq('kind', 'time_proposal')
      .limit(1)
    if (proposals?.length) return { recorded: false, reason: 'answered' }

    const { data: current } = await admin
      .from('bookings')
      .select('response_window_started_at, created_at')
      .eq('id', input.bookingId)
      .maybeSingle()
    const sentAt = current ? requestSentAt(current) : now.toISOString()

    const { data: earlier } = await admin
      .from('risk_events')
      .select('id, booking_id, metadata, created_at')
      .eq('event_type', UNANSWERED_REQUEST_EVENT)
      .eq('user_id', input.tidyProId)
      .order('created_at', { ascending: false })
    if ((earlier ?? []).some((e) => e.booking_id === input.bookingId)) return { recorded: false, reason: 'already_recorded' }

    // The policy covers only requests they got on or after agreeing to it (Amendment No. 2,
    // or an agreement that contains it). An earlier one is still filed, so the admin sees
    // it, but quietly: nothing is sent and it doesn't count.
    // Likewise a request they got while they still had an agreement amendment to sign:
    // it reached them, but they couldn't accept or decline it until they signed.
    const agreedAt = await policyAgreedAt(admin, input.tidyProId)
    const beforePolicy = !agreedAt || new Date(agreedAt).getTime() > new Date(sentAt).getTime()
    if (beforePolicy || (await hadAmendmentToSign(admin, input.tidyProId, sentAt))) {
      const { error: quietError } = await admin.from('risk_events').insert({
        event_type: UNANSWERED_REQUEST_EVENT,
        booking_id: input.bookingId,
        user_id: input.tidyProId,
        severity: 'low',
        description: beforePolicy
          ? 'Unanswered request from before they agreed to the policy (Amendment No. 2). Not sent to them and not counted.'
          : 'Unanswered request they got before signing an update to their agreement, when they couldn’t answer it. Not sent to them and not counted.',
        metadata: { streak: 0, action: 'warning', notified: false, request_sent_at: sentAt, expired_at: now.toISOString() },
        created_by: null,
      })
      if (quietError && quietError.code !== '23505') console.error('Unanswered request report failed', input.bookingId, quietError.message)
      return { recorded: false, reason: quietError?.code === '23505' ? 'already_recorded' : 'not_agreed' }
    }

    // The streak continues from the last counted unanswered request unless they answered
    // one they got after it. Quiet reports (notified: false) never count.
    let streak = 1
    const previous = (earlier ?? []).find((e) => metadataOf(e.metadata).notified !== false)
    if (previous) {
      const meta = metadataOf(previous.metadata)
      const previousSentAt = typeof meta.request_sent_at === 'string' ? meta.request_sent_at : previous.created_at
      const previousStreak = typeof meta.streak === 'number' ? meta.streak : 1
      if (!(await answeredBetween(admin, input.tidyProId, input.bookingId, previousSentAt, sentAt))) streak = previousStreak + 1
    }
    const action = unansweredAction(streak)

    // The unique index from migration 113 stops a second report for the same request if
    // two runs race; the loser sends nothing.
    const { error: insertError } = await admin.from('risk_events').insert({
      event_type: UNANSWERED_REQUEST_EVENT,
      booking_id: input.bookingId,
      user_id: input.tidyProId,
      severity: action === 'ban_threshold' ? 'high' : 'medium',
      description:
        action === 'ban_threshold'
          ? `${streak} unanswered requests in a row: reached the ban threshold. Not banned automatically; ban them here if you decide to.`
          : 'Unanswered request. The Tidy Pro was sent a warning.',
      metadata: { streak, action, request_sent_at: sentAt, expired_at: now.toISOString() },
      created_by: null,
    })
    if (insertError) {
      if (insertError.code === '23505') return { recorded: false, reason: 'already_recorded' }
      console.error('Unanswered request report failed', input.bookingId, insertError.message)
      return { recorded: false, reason: 'error' }
    }

    if (action === 'warning') await warnTidyPro(admin, profile, input.bookingId)
    const { subject, html } = unansweredAdminEmail(action, profile, streak)
    await sendEmail({ to: [{ email: TYDIO_ADMIN_EMAIL }], subject, htmlContent: html }).catch((err) => console.error(`[Tydio] "${subject}" email failed:`, err))
    return { recorded: true, streak, action }
  } catch (err) {
    console.error('Unanswered request policy failed', input.bookingId, err)
    return { recorded: false, reason: 'error' }
  }
}

// Whether the Tidy Pro was already told about the expiry by the policy's own notice: only
// a warning is. At the ban threshold they get the usual "Request expired" notice.
export function sentPolicyNotice(outcome: UnansweredOutcome): boolean {
  return outcome.recorded && outcome.action === 'warning'
}

export function unansweredWarningPayload(bookingId: string): NotificationPayload {
  return notifyUnansweredRequestWarning(bookingId)
}

const P = 'margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;'

// The Tidy Pro's warning email.
export function unansweredWarningEmail(firstName: string | null): { subject: string; html: string } {
  const contact = `<a href="mailto:${TYDIO_ADMIN_EMAIL}" style="color:#38C7CA;">${TYDIO_ADMIN_EMAIL}</a>`
  return {
    subject: 'Warning: you didn’t answer a booking request',
    html: emailShell(`
      <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">Hi ${escapeHtml(firstName ?? 'there')},</h2>
      <p style="${P}">A booking request you were sent expired because it wasn’t accepted or declined in time. The customer has been told they can choose another Tidy Pro.</p>
      <p style="${P}"><strong>This is a warning.</strong> When a request comes in, please accept or decline it before the timer runs out, even if you can’t take the job. Declining is always fine and doesn’t count against you.</p>
      <p style="${P}">If the next booking request you get also expires without an answer, your Tydio account may be banned. Answering it starts the count over.</p>
      <p style="${P}">If something went wrong on our side, such as a notification you never received, let us know at ${contact}.</p>
    `),
  }
}

// The admin's copy, pointing at the report on /admin/reports.
export function unansweredAdminEmail(
  action: UnansweredAction,
  profile: { id: string; email: string | null; first_name: string | null; last_name: string | null },
  streak: number
): { subject: string; html: string } {
  const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || profile.email || 'A Tidy Pro'
  const link = `${process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'}/admin/reports?user=${profile.id}`
  const what =
    action === 'warning'
      ? 'They hadn’t missed the request before it, so they were sent a warning by email, text and push.'
      : `That's ${streak} in a row with no answer in between, so they've reached the ban threshold. They haven't been banned or told anything beyond the usual "Request expired" notice. If you decide to ban them, use Ban on the report.`
  const subject = action === 'warning' ? `Unanswered request: ${name} was warned` : `Ban review: ${name} left ${streak} requests unanswered in a row`
  return {
    subject,
    html: emailShell(`
      <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">${escapeHtml(subject)}</h2>
      <p style="${P}">${escapeHtml(name)} let a booking request expire without accepting or declining it. ${escapeHtml(what)}</p>
      <p style="${P}">A report has been filed. Review it, add notes, ban them, or delete it to take it out of the count:</p>
      <p style="${P}"><a href="${link}" style="color:#38C7CA;font-weight:600;">${action === 'warning' ? 'Open the report' : 'Review and decide'}</a></p>
    `),
  }
}

// A failed message never undoes the warning.
async function textAndPush(admin: Admin, tidyProId: string, payload: NotificationPayload): Promise<void> {
  const { data: tidyPro } = await admin.from('tidypro_profiles').select('phone, sms_consent').eq('id', tidyProId).maybeSingle()
  if (canSendSms(tidyPro?.sms_consent ?? null, tidyPro?.phone ?? null)) await sendSmsForPayload(tidyPro!.phone!, payload).catch(() => {})
  await sendPushForPayload(tidyProId, payload).catch(() => {})
}

async function warnTidyPro(admin: Admin, profile: { id: string; email: string | null; first_name: string | null }, bookingId: string): Promise<void> {
  await textAndPush(admin, profile.id, unansweredWarningPayload(bookingId))
  if (profile.email) {
    const { subject, html } = unansweredWarningEmail(profile.first_name)
    await sendEmail({ to: [{ email: profile.email, name: profile.first_name ?? undefined }], subject, htmlContent: html }).catch((err) =>
      console.error(`[Tydio] "${subject}" email failed:`, err)
    )
  }
}
