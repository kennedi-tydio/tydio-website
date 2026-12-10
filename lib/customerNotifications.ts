import type { createAdminClient } from '@/lib/supabase/admin'
import { emailShell, escapeHtml, sendEmail } from '@/lib/email'
import type { NotificationPayload } from '@/lib/notifications'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { sendPushForPayload } from '@/lib/push'
import { textingPhone } from '@/lib/smsPhone'
import { firstSendableTime, inQuietHours } from '@/lib/quietHours'
import { DEFAULT_BOOKING_TIME_ZONE } from '@/lib/bookingTime'

// customer_text_queue.kind for a held "choose a replacement Tidy Pro" text.
export const REPLACEMENT_CHOICE_TEXT = 'replacement_choice'

type Admin = ReturnType<typeof createAdminClient>

// Every notification to a customer goes through here, so each one reaches them by text,
// push, and email alike. A failure on one channel never stops the others, or the action
// that triggered it. Text needs their opt-in. Email is on unless they've turned it off,
// and is for booking updates, so chat messages pass `email: false`. Confirmations of
// something the customer just did themselves (e.g. canceling) pass `sms: false`: only
// the other side of a cancellation is texted.
//
// `holdTextInQuietHours`: a text asking them to choose a replacement Tidy Pro is kept back
// in their quiet hours (9 p.m. – 9 a.m. where the booking is) and sent at 9 a.m. if they
// still need to choose (lib/customerTextQueue). Push and email still go now.
export async function notifyCustomer(
  admin: Admin,
  customerId: string,
  payload: NotificationPayload,
  {
    email = true,
    sms = true,
    holdTextInQuietHours,
  }: { email?: boolean; sms?: boolean; holdTextInQuietHours?: { bookingId: string; timeZone: string | null } } = {}
): Promise<void> {
  const { data: customer } = await admin
    .from('profiles')
    .select('email, first_name, phone, sms_phone, sms_consent, email_notifications_enabled')
    .eq('id', customerId)
    .maybeSingle()

  // Their texting number if they gave a different one, else their profile phone.
  const to = textingPhone(customer)
  if (sms && canSendSms(customer?.sms_consent ?? null, to)) {
    const now = new Date()
    const timeZone = holdTextInQuietHours?.timeZone ?? DEFAULT_BOOKING_TIME_ZONE
    if (holdTextInQuietHours && inQuietHours(now, timeZone)) {
      const { error } = await admin.from('customer_text_queue').insert({
        user_id: customerId,
        booking_id: holdTextInQuietHours.bookingId,
        kind: REPLACEMENT_CHOICE_TEXT,
        payload,
        send_after: firstSendableTime(now, timeZone).toISOString(),
      })
      if (error) console.error('Queuing customer SMS failed', error)
    } else {
      await sendSmsForPayload(to!, payload).catch((err) => console.error('Customer SMS failed', err))
    }
  }

  await sendPushForPayload(customerId, payload).catch((err) => console.error('Customer push failed', err))

  if (email && customer?.email && customer.email_notifications_enabled !== false) {
    await sendEmail({
      to: [{ email: customer.email, name: customer.first_name ?? undefined }],
      subject: payload.title,
      htmlContent: emailShell(`
        <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a2332;">${escapeHtml(payload.title)}</h2>
        <p style="margin:0 0 20px;font-size:15px;color:#475569;line-height:1.6;">${escapeHtml(payload.body)}</p>
        <a href="${escapeHtml(payload.url)}" style="display:inline-block;padding:14px 28px;background:#38C7CA;color:white;text-decoration:none;border-radius:12px;font-weight:700;font-size:15px;">Open Tydio</a>
      `),
    }).catch((err) => console.error('Customer email failed', err))
  }
}
