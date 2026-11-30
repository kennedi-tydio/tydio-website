import type { createAdminClient } from '@/lib/supabase/admin'
import { TYDIO_ADMIN_EMAIL, emailShell, escapeHtml, sendEmail } from '@/lib/email'
import { bookingDetails } from '@/lib/manualTextEmail'
import { declineReasonLabel } from '@/lib/declineReasons'
import { cancelReasonLabel } from '@/lib/cancellationReasons'

type Admin = ReturnType<typeof createAdminClient>

// The admin's emails as a booking moves along: a Tidy Pro accepting or declining it, or the
// customer canceling it. New bookings (lib/newBookingAdminEmail), Tidy Pro cancels
// (lib/tidyProCancelAlert) and escalations have their own. Callers catch failures, so a
// failed email never stops the action itself.

const p = 'margin:0 0 8px;font-size:15px;color:#475569;line-height:1.6;'

function line(text: string): string {
  return `<p style="${p}">${escapeHtml(text)}</p>`
}

async function send(admin: Admin, bookingId: string, build: (names: { customer: string; tidyPro: string }) => { subject: string; heading: string; lines: string[] }) {
  const { data: booking } = await admin.from('bookings').select('*').eq('id', bookingId).maybeSingle()
  if (!booking) return
  const { html, customer, tidyPro } = await bookingDetails(admin, booking)
  const { subject, heading, lines } = build({
    customer: customer?.name ?? 'A customer',
    tidyPro: tidyPro?.name ?? booking.tidy_pro_name ?? 'A Tidy Pro',
  })
  await sendEmail({
    to: [{ email: TYDIO_ADMIN_EMAIL }],
    subject,
    htmlContent: emailShell(`
      <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">${escapeHtml(heading)}</h2>
      ${lines.map(line).join('')}
      ${html}
    `),
  })
}

export async function emailAdminBookingAccepted(admin: Admin, bookingId: string): Promise<void> {
  await send(admin, bookingId, ({ customer, tidyPro }) => ({
    subject: `${tidyPro} accepted ${customer}'s booking`,
    heading: 'Booking accepted',
    lines: [`${tidyPro} accepted ${customer}'s booking.`],
  }))
}

export async function emailAdminBookingDeclined(admin: Admin, bookingId: string, decline: { reason: string; note: string | null }): Promise<void> {
  // A request sent to several Tidy Pros at once is one row per Pro; say who's still deciding.
  const { data: booking } = await admin.from('bookings').select('request_group_id').eq('id', bookingId).maybeSingle()
  const { data: stillOut } = booking?.request_group_id
    ? await admin.from('bookings').select('tidy_pro_name').eq('request_group_id', booking.request_group_id).eq('status', 'pending')
    : { data: null }
  const others = (stillOut ?? []).map((b) => b.tidy_pro_name).filter(Boolean)

  await send(admin, bookingId, ({ customer, tidyPro }) => ({
    subject: `${tidyPro} declined ${customer}'s request`,
    heading: 'Request declined',
    lines: [
      `${tidyPro} declined ${customer}'s request.`,
      `Reason: ${declineReasonLabel(decline.reason) ?? decline.reason}`,
      ...(decline.note ? [`Note: ${decline.note}`] : []),
      ...(booking?.request_group_id
        ? [others.length > 0 ? `Still waiting on: ${others.join(', ')}` : 'No other Tidy Pros are left on this request.']
        : []),
    ],
  }))
}

export type CustomerCancelRefund = 'minus_fee' | 'late_cancel' | 'none'

const REFUND_TEXT: Record<CustomerCancelRefund, string> = {
  minus_fee: 'Refunded, minus the fees that aren’t refundable.',
  late_cancel: 'Late cancel (under 2 hours before): refunded 50%, and the Tidy Pro is paid their share.',
  none: 'Nothing was charged yet, so there was nothing to refund.',
}

export async function emailAdminCustomerCancel(
  admin: Admin,
  bookingId: string,
  input: { reason: string; note: string | null; refund: CustomerCancelRefund; wasAccepted: boolean }
): Promise<void> {
  const what = input.wasAccepted ? 'booking' : 'request'
  await send(admin, bookingId, ({ customer, tidyPro }) => ({
    subject: `${customer} canceled their ${what}`,
    heading: `Customer canceled a ${what}`,
    lines: [
      input.wasAccepted ? `${customer} canceled their booking with ${tidyPro}.` : `${customer} canceled their request while no Tidy Pro had it.`,
      `Reason: ${cancelReasonLabel(input.reason) ?? input.reason}`,
      ...(input.note ? [`Note: ${input.note}`] : []),
      REFUND_TEXT[input.refund],
    ],
  }))
}
