import type { createAdminClient } from '@/lib/supabase/admin'
import { canRequestReplacements, liveReplacementGroup } from '@/lib/bookingRequestGroups'
import { REPLACEMENT_CHOICE_TEXT } from '@/lib/customerNotifications'
import type { NotificationPayload } from '@/lib/notifications'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { textingPhone } from '@/lib/smsPhone'

type Admin = ReturnType<typeof createAdminClient>

// Texts kept back in a customer's quiet hours (migration 112, queued by notifyCustomer).
// Each is sent once quiet hours end, only if it still applies: a "choose a replacement"
// text is dropped once the customer has chosen, canceled, or the booking has passed its
// cutoff. If several pile up for one booking overnight, only the latest goes out.

type QueuedText = { id: string; user_id: string; booking_id: string | null; kind: string; payload: unknown; created_at: string }

type ReplacementBooking = Parameters<typeof canRequestReplacements>[0]

export function shouldSendQueuedText(
  kind: string,
  booking: ReplacementBooking | null,
  hasLiveReplacementRound: boolean,
  now: Date
): boolean {
  if (kind !== REPLACEMENT_CHOICE_TEXT) return false
  return booking != null && canRequestReplacements(booking, hasLiveReplacementRound, now)
}

// The newest text per booking; the rest are skipped.
export function latestPerBooking<T extends { id: string; booking_id: string | null; created_at: string }>(rows: T[]): { send: T[]; superseded: T[] } {
  const latest = new Map<string, T>()
  for (const row of rows) {
    const key = row.booking_id ?? row.id
    const current = latest.get(key)
    if (!current || row.created_at > current.created_at) latest.set(key, row)
  }
  const send = [...latest.values()]
  const keep = new Set(send.map((r) => r.id))
  return { send, superseded: rows.filter((r) => !keep.has(r.id)) }
}

export async function flushCustomerTextQueue(admin: Admin, now: Date = new Date()): Promise<{ sent: number; skipped: number; failed: number }> {
  const { data: due } = await admin
    .from('customer_text_queue')
    .select('id, user_id, booking_id, kind, payload, created_at')
    .is('sent_at', null)
    .is('skipped_at', null)
    .lte('send_after', now.toISOString())
    .order('created_at', { ascending: true })
    .limit(200)

  const result = { sent: 0, skipped: 0, failed: 0 }
  if (!due?.length) return result

  const skip = async (ids: string[]) => {
    if (!ids.length) return
    await admin.from('customer_text_queue').update({ skipped_at: now.toISOString() }).in('id', ids).is('sent_at', null).is('skipped_at', null)
    result.skipped += ids.length
  }

  const { send, superseded } = latestPerBooking(due as QueuedText[])
  await skip(superseded.map((r) => r.id))

  for (const row of send) {
    try {
      const booking = row.booking_id
        ? (
            await admin
              .from('bookings')
              .select('status, request_group_id, cancelled_reason, scheduled_date, scheduled_time, time_zone, stripe_payment_intent_id, stripe_refund_id')
              .eq('id', row.booking_id)
              .maybeSingle()
          ).data
        : null
      const live = row.booking_id ? await liveReplacementGroup(admin, row.booking_id) : null
      if (!shouldSendQueuedText(row.kind, booking, live != null, now)) {
        await skip([row.id])
        continue
      }

      // Claimed first, so a text never goes out twice.
      const { data: claimed } = await admin
        .from('customer_text_queue')
        .update({ sent_at: now.toISOString() })
        .eq('id', row.id)
        .is('sent_at', null)
        .is('skipped_at', null)
        .select('id')
      if (!claimed?.length) continue

      const { data: customer } = await admin.from('profiles').select('phone, sms_phone, sms_consent').eq('id', row.user_id).maybeSingle()
      const to = textingPhone(customer)
      // They may have opted out overnight.
      if (!canSendSms(customer?.sms_consent ?? null, to)) continue
      await sendSmsForPayload(to!, row.payload as NotificationPayload)
      result.sent++
    } catch (err) {
      console.error('Sending queued customer text failed', row.id, err)
      result.failed++
    }
  }
  return result
}
