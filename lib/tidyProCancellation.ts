import type { createAdminClient } from '@/lib/supabase/admin'
import type { TidyTask } from '@/app/dashboard/types'
import {
  CLEANER_CANCELLED_REASON,
  RESPONSE_EXPIRED_REASON,
  closeGroupIfNoRequestsLeft,
  refundLosingDifferences,
  refundBookingTotal,
  refundUpchargesForReplacement,
  restoreBookingTasks,
} from '@/lib/bookingRequestGroups'
import { hasAcceptanceWindowClosed } from '@/lib/bookingTime'
import { withdrawPendingProposals } from '@/lib/bookingTimeProposals'
import { dropPendingUpcharges, refundUpchargesOfUnpaidVisit } from '@/lib/bookingUpcharges'
import { notifyCustomer } from '@/lib/customerNotifications'
import {
  type NotificationPayload,
  notifyBookingDeclined,
  notifyCleanerCancelled,
  notifyCleanerCancelledRefunded,
  notifyRecurringVisitCancelledByTidyPro,
  notifyRequestExpiredForCustomer,
  notifyRequestResponseExpired,
} from '@/lib/notifications'
import { sendPushForPayload } from '@/lib/push'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { offerReplacementsOrCancel } from '@/lib/replacementOffer'
import { isUnpaidVisit } from '@/lib/recurringPayments'
import { userFacingError } from '@/lib/userFacingError'
import { markRequestAnswered } from '@/lib/responseStats'
import { emailAdminOfTidyProCancel } from '@/lib/tidyProCancelAlert'
import { handleUnansweredRequest, sentPolicyNotice } from '@/lib/unansweredRequestPolicy'

type Admin = ReturnType<typeof createAdminClient>

// A cleaner backing out of a booking they accepted, any time before they arrive. With an
// hour or more to go, the booking goes back to the customer like a decline: their payment
// stays held, and they can choose up to 3 other cleaners, whoever accepts being paid from
// it when they finish. Any later and there's no time for anyone else to accept, so the
// customer is refunded, minus the booking fees (never refunded unless they were charged
// twice). decision_status stays 'accepted', which keeps a canceled
// replacement visible to the customer (see isHiddenGroupRequest).
//
// A recurring visit that isn't paid yet (lib/recurringPayments) has no payment to hold or
// refund, so it's simply canceled; the customer can book that day themselves, and the
// rest of the series carries on.
//
// Used by the Tidy Pro's Cancel button, by dropping a whole recurring series, by suspending
// or banning them (lib/accountBookingCancellation), and by time
// off that covers a recurring visit.
//
// The admin is emailed about each cancel, except ones the admin caused (alertAdmin: false,
// for suspending or banning a Tidy Pro).
export async function cancelBookingForTidyPro(
  admin: Admin,
  input: {
    bookingId: string
    tidyProId: string
    reason: { cancellation_reason: string; cancellation_note: string | null }
    now?: Date
    alertAdmin?: boolean
  }
): Promise<{ success: true } | { error: string }> {
  const result = await cancelForTidyPro(admin, input)
  if ('success' in result && input.alertAdmin !== false) {
    await emailAdminOfTidyProCancel(admin, input).catch((err) => console.error('Tidy Pro cancel email to admin failed', input.bookingId, err))
  }
  return result
}

async function cancelForTidyPro(
  admin: Admin,
  input: {
    bookingId: string
    tidyProId: string
    reason: { cancellation_reason: string; cancellation_note: string | null }
    now?: Date
  }
): Promise<{ success: true } | { error: string }> {
  const now = input.now ?? new Date()
  const { data: booking } = await admin
    .from('bookings')
    .select('id, user_id, status, progress_status, scheduled_date, scheduled_time, time_zone, stripe_payment_intent_id, task_list, payment_due_at, full_service')
    .eq('id', input.bookingId)
    .eq('tidy_pro_id', input.tidyProId)
    .maybeSingle()

  if (!booking) return { error: 'Booking not found.' }
  if (booking.status !== 'scheduled' || (booking.progress_status != null && booking.progress_status !== 'on_the_way')) {
    return { error: 'This booking can no longer be canceled.' }
  }

  const { data: proProfile } = await admin.from('profiles').select('first_name').eq('id', input.tidyProId).maybeSingle()
  const cleanerName = proProfile?.first_name ?? 'Your Tidy Pro'

  await withdrawPendingProposals(admin, input.bookingId)

  if (isUnpaidVisit(booking) && !booking.stripe_payment_intent_id) {
    const { data: updated, error } = await admin
      .from('bookings')
      .update({
        status: 'cancelled',
        cancelled_reason: CLEANER_CANCELLED_REASON,
        ...input.reason,
        progress_status: null,
        payment_due_at: null,
        suspended_for_payment_at: null,
        user_unread: true,
        tidy_pro_unread: false,
      })
      .eq('id', input.bookingId)
      .eq('status', 'scheduled')
      .is('stripe_payment_intent_id', null)
      .select('id')
    if (error) return { error: userFacingError(error) }
    if (!updated?.length) return { error: 'This booking just changed. Please refresh the page and try again.' }

    await dropPendingUpcharges(admin, input.bookingId)
    await refundUpchargesOfUnpaidVisit(admin, input.bookingId)
    await notifyCustomer(admin, booking.user_id, notifyRecurringVisitCancelledByTidyPro(cleanerName, booking.scheduled_date ?? ''))
    return { success: true }
  }

  const tooLateToReplace = hasAcceptanceWindowClosed(booking.scheduled_date, booking.scheduled_time, now, booking.time_zone)

  if (tooLateToReplace) {
    let refundId: string | null = null
    if (booking.stripe_payment_intent_id) {
      try {
        refundId = (await refundBookingTotal(admin, { id: input.bookingId, stripe_payment_intent_id: booking.stripe_payment_intent_id }, 'minus_fee')).refundId
      } catch (err) {
        return { error: userFacingError(err, 'Failed to refund this booking.') }
      }
    }

    const { data: updated, error } = await admin
      .from('bookings')
      .update({ status: 'cancelled', cancelled_reason: CLEANER_CANCELLED_REASON, ...input.reason, progress_status: null, stripe_refund_id: refundId, user_unread: true, tidy_pro_unread: false })
      .eq('id', input.bookingId)
      .eq('status', 'scheduled')
      .select('id')
    if (error) return { error: userFacingError(error) }
    if (!updated?.length) return { error: 'This booking can no longer be canceled.' }

    await dropPendingUpcharges(admin, input.bookingId)
    await restoreBookingTasks(admin, booking.user_id, (booking.task_list as TidyTask[] | null) ?? [])
    await notifyCustomer(admin, booking.user_id, notifyCleanerCancelledRefunded(cleanerName))
  } else {
    const { data: updated, error } = await admin
      .from('bookings')
      .update({ status: 'declined', cancelled_reason: CLEANER_CANCELLED_REASON, ...input.reason, progress_status: null, user_unread: true, tidy_pro_unread: false })
      .eq('id', input.bookingId)
      .eq('status', 'scheduled')
      .select('id')
    if (error) return { error: userFacingError(error) }
    if (!updated?.length) return { error: 'This booking can no longer be canceled.' }

    // Whoever replaces them is paid from the original charge, so an upcharge for this
    // cleaner's visit comes back.
    await dropPendingUpcharges(admin, input.bookingId)
    await refundUpchargesForReplacement(admin, input.bookingId).catch((err) => console.error('Upcharge refund failed', input.bookingId, err))
    // Only if someone else is free to take it; otherwise it's canceled and refunded.
    await offerReplacementsOrCancel(admin, {
      bookingId: input.bookingId,
      payload: notifyCleanerCancelled(cleanerName, input.bookingId, booking.full_service != null),
      why: 'cancelled',
    })
  }

  return { success: true }
}

// A Tidy Pro declining a request they haven't answered yet. Used by the Decline button
// and when a Tidy Pro is suspended or banned. Conditional on the request still pending,
// so it can't undo an accept that just happened.
export async function declineRequestForTidyPro(
  admin: Admin,
  // Why they declined, for admins only. Left out when an admin action ends the request.
  input: { bookingId: string; tidyProId: string; reason?: { reason: string; note: string | null } }
): Promise<{ success: true } | { error: string }> {
  return endPendingRequest(admin, { ...input, why: 'declined' })
}

// A Tidy Pro who didn't accept or decline within their response window
// (lib/requestResponseWindow). The request ends exactly as if they'd declined it, so the
// customer can choose a replacement, and the Tidy Pro is told it expired.
export async function expireRequestForTidyPro(
  admin: Admin,
  input: { bookingId: string; tidyProId: string }
): Promise<{ success: true } | { error: string }> {
  const result = await endPendingRequest(admin, { ...input, why: 'expired' })
  if ('success' in result) {
    // The unanswered-request policy's warning or deactivation notice replaces the plain one.
    const outcome = await handleUnansweredRequest(admin, input)
    if (!sentPolicyNotice(outcome)) await notifyTidyPro(admin, input.tidyProId, notifyRequestResponseExpired(input.bookingId))
  }
  return result
}

async function notifyTidyPro(admin: Admin, tidyProId: string, payload: NotificationPayload): Promise<void> {
  const { data: tidyPro } = await admin.from('tidypro_profiles').select('phone, sms_consent').eq('id', tidyProId).maybeSingle()
  if (canSendSms(tidyPro?.sms_consent ?? null, tidyPro?.phone ?? null)) await sendSmsForPayload(tidyPro!.phone!, payload).catch(() => {})
  await sendPushForPayload(tidyProId, payload).catch(() => {})
}

async function endPendingRequest(
  admin: Admin,
  input: { bookingId: string; tidyProId: string; why: 'declined' | 'expired'; reason?: { reason: string; note: string | null } }
): Promise<{ success: true } | { error: string }> {
  const expired = input.why === 'expired'
  const { data: booking } = await admin
    .from('bookings')
    .select('id, user_id, status, request_group_id, full_service, time_zone')
    .eq('id', input.bookingId)
    .eq('tidy_pro_id', input.tidyProId)
    .maybeSingle()
  if (!booking) return { error: 'Booking not found.' }
  if (booking.status !== 'pending') return { error: 'This request has already been resolved.' }

  await withdrawPendingProposals(admin, input.bookingId)

  // The customer's payment backs every request in a group, so one cleaner declining
  // mustn't touch it. The customer only hears about it if nobody is left to accept.
  // An expired request has status 'declined' too, with its own reason, so everything that
  // follows a decline (replacements, the replace page) works the same. Its decision_status
  // is 'expired', which leaves it out of the Tidy Pro's acceptance rate (057).
  const inGroup = booking.request_group_id != null
  const { data: declined, error } = await admin
    .from('bookings')
    .update({
      decision_status: expired ? 'expired' : 'declined',
      status: 'declined',
      tidy_pro_unread: expired,
      ...(expired ? { cancelled_reason: RESPONSE_EXPIRED_REASON } : {}),
      ...(inGroup ? {} : { user_unread: true }),
    })
    .eq('id', input.bookingId)
    .eq('status', 'pending')
    .select('id')
  if (error) return { error: userFacingError(error) }
  if (!declined?.length) return { error: 'This request has already been resolved.' }

  // The decline already happened, so a failed save only loses the admin's record of why.
  // A reason means the Tidy Pro declined it themselves, which also times their answer
  // (lib/responseStats); a decline an admin action made for them doesn't.
  if (input.reason) {
    await markRequestAnswered(admin, input.bookingId)
    const { error: reasonError } = await admin
      .from('booking_declines')
      .insert({ booking_id: input.bookingId, tidy_pro_id: input.tidyProId, reason: input.reason.reason, note: input.reason.note })
    if (reasonError) console.error('Saving decline reason failed', input.bookingId, reasonError)
  }

  if (booking.request_group_id) {
    // A price difference charged to ask this Tidy Pro (lib/askAnotherTidyPro) comes back now
    // they won't take it. Not in a replacement chain, where it goes back to the original.
    const { data: group } = await admin.from('booking_request_groups').select('chain').eq('id', booking.request_group_id).maybeSingle()
    if (group && !group.chain) {
      await refundLosingDifferences(admin, [input.bookingId]).catch((err) => console.error('Refunding a price difference failed', input.bookingId, err))
    }
    await closeGroupIfNoRequestsLeft(admin, booking.request_group_id)
  } else {
    // The payment stays where it is: the customer can send this to other cleaners with no
    // new charge. It's refunded if they cancel, or when the booking time arrives.
    // Only if someone else is free to take it; otherwise it's canceled and refunded.
    const fullService = booking.full_service != null
    await offerReplacementsOrCancel(admin, {
      bookingId: input.bookingId,
      payload: expired ? notifyRequestExpiredForCustomer(input.bookingId, fullService) : notifyBookingDeclined(input.bookingId, fullService),
      why: expired ? 'expired' : 'declined',
    })
  }
  return { success: true }
}

// Every visit of a series still ahead and not started that's on this Tidy Pro's schedule,
// for dropping the series.
export async function upcomingSeriesVisits(admin: Admin, seriesId: string, tidyProId: string): Promise<string[]> {
  const { data } = await admin
    .from('bookings')
    .select('id')
    .eq('recurring_booking_id', seriesId)
    .eq('tidy_pro_id', tidyProId)
    .eq('status', 'scheduled')
    .or('progress_status.is.null,progress_status.eq.on_the_way')
  return (data ?? []).map((b) => b.id)
}
