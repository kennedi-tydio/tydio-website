import type { createAdminClient } from '@/lib/supabase/admin'
import { NO_REPLACEMENT_REASON, expireBooking, getReplacementOptions } from '@/lib/bookingRequestGroups'
import { hasAcceptanceWindowClosed } from '@/lib/bookingTime'
import { notifyCustomer } from '@/lib/customerNotifications'
import { readSnapshot } from '@/lib/fullServiceBooking'
import { notifyNoReplacementAvailable, type NotificationPayload } from '@/lib/notifications'
import { CHAIN_BOOKING_COLUMNS, getChainReplacementOptions, type ChainBooking } from '@/lib/replacementChain'

type Admin = ReturnType<typeof createAdminClient>

// After a Tidy Pro declines, cancels, or lets a request expire, the customer is only
// asked to choose a replacement if another Tidy Pro is actually free to take it. If none
// is, the booking is canceled now and refunded, minus the nonrefundable booking fees, and
// their tasks go back on their list, instead of leaving them to wait for the cutoff.
//
// Every "choose a replacement" message goes through here. The text in it is held through
// the customer's quiet hours (lib/customerNotifications).

// Pure: what to do once the available Tidy Pros are counted. `null` means they couldn't
// be counted (e.g. Stripe was unreachable), and then the customer is asked anyway rather
// than having their booking canceled on a guess.
export function replacementOutcome(available: number | null): 'offer' | 'cancel' {
  return available === 0 ? 'cancel' : 'offer'
}

async function countReplacements(admin: Admin, booking: ChainBooking): Promise<number | null> {
  try {
    if (readSnapshot(booking.full_service)) return (await getChainReplacementOptions(admin, booking)).options.length
    return (await getReplacementOptions(admin, booking)).length
  } catch (err) {
    console.error('Counting replacement Tidy Pros failed', booking.id, err)
    return null
  }
}

export async function offerReplacementsOrCancel(
  admin: Admin,
  input: { bookingId: string; payload: NotificationPayload; why: 'declined' | 'expired' | 'cancelled' }
): Promise<'offered' | 'cancelled' | 'skipped'> {
  const { data } = await admin.from('bookings').select(CHAIN_BOOKING_COLUMNS).eq('id', input.bookingId).maybeSingle()
  const booking = data as ChainBooking | null
  // Already settled, or past the cutoff, where the existing expiry refunds it.
  if (!booking || booking.status !== 'declined' || booking.stripe_refund_id) return 'skipped'
  if (hasAcceptanceWindowClosed(booking.scheduled_date, booking.scheduled_time, new Date(), booking.time_zone)) return 'skipped'

  if (replacementOutcome(await countReplacements(admin, booking)) === 'cancel') {
    await expireBooking(admin, booking, { reason: NO_REPLACEMENT_REASON, payload: notifyNoReplacementAvailable(input.why) })
    return 'cancelled'
  }

  await notifyCustomer(admin, booking.user_id, input.payload, {
    holdTextInQuietHours: { bookingId: booking.id, timeZone: booking.time_zone },
  })
  return 'offered'
}
