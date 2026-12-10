import type { createAdminClient } from '@/lib/supabase/admin'
import { notifyRequestResponseReminder } from '@/lib/notifications'
import { sendPushForPayload } from '@/lib/push'
import { durationLabel, nextResponseAction, requestResponseTimes } from '@/lib/requestResponseWindow'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { expireRequestForTidyPro } from '@/lib/tidyProCancellation'

type Admin = ReturnType<typeof createAdminClient>

// Runs every minute (app/api/cron/request-response-windows). Reminds Tidy Pros halfway
// through their time to answer a request and again shortly before it ends, and ends any
// request they let run out, which hands it back to the customer like a decline. The
// rules are in lib/requestResponseWindow. Safe to run as often as you like: each reminder
// is claimed on the booking before it's sent, and an expiry only touches a request that's
// still pending.
export async function runRequestResponseWindows(
  admin: Admin,
  now: Date = new Date()
): Promise<{ reminded: number; expired: number; failed: number }> {
  const { data: pending } = await admin
    .from('bookings')
    .select('id, user_id, tidy_pro_id, created_at, response_window_started_at, scheduled_date, scheduled_time, time_zone, response_reminder_sent_at, response_final_reminder_sent_at')
    .eq('status', 'pending')
    .not('tidy_pro_id', 'is', null)

  const result = { reminded: 0, expired: 0, failed: 0 }
  if (!pending?.length) return result

  // A Tidy Pro who suggested another time has answered; the customer's choice decides it.
  const { data: proposals } = await admin
    .from('booking_messages')
    .select('booking_id')
    .in('booking_id', pending.map((b) => b.id))
    .eq('kind', 'time_proposal')
    .eq('proposal_status', 'pending')
  const awaitingCustomer = new Set((proposals ?? []).map((p) => p.booking_id))

  const firstNames = new Map<string, string>()
  const customerName = async (userId: string) => {
    if (!firstNames.has(userId)) {
      const { data } = await admin.from('profiles').select('first_name').eq('id', userId).maybeSingle()
      firstNames.set(userId, data?.first_name ?? 'A customer')
    }
    return firstNames.get(userId)!
  }

  for (const booking of pending) {
    const action = nextResponseAction(booking, now, { hasPendingProposal: awaitingCustomer.has(booking.id) })
    if (action === 'wait') continue
    try {
      if (action === 'expire') {
        const outcome = await expireRequestForTidyPro(admin, { bookingId: booking.id, tidyProId: booking.tidy_pro_id! })
        if ('success' in outcome) result.expired++
        continue
      }

      const final = action === 'final_reminder'
      const column = final ? 'response_final_reminder_sent_at' : 'response_reminder_sent_at'
      const stamp = final ? { response_final_reminder_sent_at: now.toISOString() } : { response_reminder_sent_at: now.toISOString() }
      const { data: claimed } = await admin
        .from('bookings')
        .update(stamp)
        .eq('id', booking.id)
        .eq('status', 'pending')
        .is(column, null)
        .select('id')
      if (!claimed?.length) continue

      const times = requestResponseTimes(booking)!
      const payload = notifyRequestResponseReminder(await customerName(booking.user_id), durationLabel(times.deadline.getTime() - now.getTime()), booking.id, final)
      const { data: tidyPro } = await admin.from('tidypro_profiles').select('phone, sms_consent').eq('id', booking.tidy_pro_id!).maybeSingle()
      if (canSendSms(tidyPro?.sms_consent ?? null, tidyPro?.phone ?? null)) await sendSmsForPayload(tidyPro!.phone!, payload).catch(() => {})
      await sendPushForPayload(booking.tidy_pro_id!, payload).catch(() => {})
      result.reminded++
    } catch (err) {
      console.error('Request response window step failed', booking.id, action, err)
      result.failed++
    }
  }
  return result
}
