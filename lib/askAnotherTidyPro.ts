import { copyHomeAccessColumns } from './homeAccess'
import type { createAdminClient } from '@/lib/supabase/admin'
import type { TidyTask } from '@/app/dashboard/types'
import { getReplacementOptions } from '@/lib/bookingRequestGroups'
import { hasAcceptanceWindowClosed } from '@/lib/bookingTime'
import { checklistInsertRows, fullServiceLabel, readSnapshot } from '@/lib/fullServiceBooking'
import { bookedTaskName } from '@/lib/laundry'
import { notifyNewBookingRequest } from '@/lib/notifications'
import { sendPushForPayload } from '@/lib/push'
import {
  CHAIN_BOOKING_COLUMNS,
  chainHolding,
  chargeDifference,
  getChainReplacementOptions,
  priceReplacements,
  type ChainBooking,
  type ReplacementOption,
} from '@/lib/replacementChain'
import { respondWithinForSchedule } from '@/lib/requestResponseWindow'
import { canSendSms, sendSmsForPayload } from '@/lib/sms'
import { userFacingError } from '@/lib/userFacingError'

type Admin = ReturnType<typeof createAdminClient>

// Asking another Tidy Pro while a request is still waiting for an answer. The booking
// becomes a request group, the same as asking several Tidy Pros when booking
// (migration 062): every request shares the customer's payment, and the first to accept
// gets it (accept_booking_request), the others being withdrawn.
//
// A Standard / Deep Cleaning is priced with each Tidy Pro's own rates
// (lib/replacementChain):
//  - Costs more: the difference is charged before the request goes out, as a
//    price-difference upcharge on the new request. If that Tidy Pro doesn't end up with
//    the booking (declines, runs out of time, someone else accepts, or it's canceled),
//    it's refunded, minus its card fee (refundLosingDifferences).
//  - Costs less: nothing moves until they accept. Then the difference in the price of the
//    service is refunded; the booking fees aren't part of it (settleLowerPrice).
// Task bookings carry over at the price paid, as with replacements.
//
// Up to MAX_PENDING_REQUESTS can be waiting at once. Not for recurring bookings (whoever
// accepts takes every visit), or once the request is part of a replacement round.

export const MAX_PENDING_REQUESTS = 3

const ASK_ANOTHER_COLUMNS = `${CHAIN_BOOKING_COLUMNS}, recurring_booking_id, tidy_pro_name`

export type AskAnotherBooking = ChainBooking & { recurring_booking_id: string | null; tidy_pro_name: string | null }

type GroupInfo = { id: string; original_booking_id: string | null; primary_booking_id: string | null; chain: boolean; status: string }

export async function loadAskAnotherBooking(admin: Admin, bookingId: string, customerId: string): Promise<AskAnotherBooking | null> {
  const { data } = await admin.from('bookings').select(ASK_ANOTHER_COLUMNS).eq('id', bookingId).eq('user_id', customerId).maybeSingle()
  return (data as AskAnotherBooking | null) ?? null
}

async function groupOf(admin: Admin, groupId: string | null): Promise<GroupInfo | null> {
  if (!groupId) return null
  const { data } = await admin
    .from('booking_request_groups')
    .select('id, original_booking_id, primary_booking_id, chain, status')
    .eq('id', groupId)
    .maybeSingle()
  return (data as GroupInfo | null) ?? null
}

async function pendingInGroup(admin: Admin, groupId: string): Promise<number> {
  const { count } = await admin.from('bookings').select('id', { count: 'exact', head: true }).eq('request_group_id', groupId).eq('status', 'pending')
  return count ?? 0
}

// Pure: whether this pending request can go to another Tidy Pro too.
export function canAskAnother(
  booking: Pick<
    AskAnotherBooking,
    'id' | 'status' | 'request_group_id' | 'recurring_booking_id' | 'stripe_payment_intent_id' | 'stripe_refund_id' | 'scheduled_date' | 'scheduled_time' | 'time_zone'
  >,
  group: Pick<GroupInfo, 'original_booking_id' | 'primary_booking_id' | 'chain' | 'status'> | null,
  pendingCount: number,
  now: Date = new Date()
): boolean {
  if (booking.status !== 'pending' || booking.recurring_booking_id) return false
  if (!booking.stripe_payment_intent_id || booking.stripe_refund_id) return false
  if (hasAcceptanceWindowClosed(booking.scheduled_date, booking.scheduled_time, now, booking.time_zone)) return false
  if (booking.request_group_id) {
    // Only a group asked from the start, followed on this booking.
    if (!group || group.status !== 'open' || group.chain || group.original_booking_id != null || group.primary_booking_id !== booking.id) return false
  }
  return pendingCount < MAX_PENDING_REQUESTS
}

export async function askAnotherState(admin: Admin, booking: AskAnotherBooking): Promise<boolean> {
  const group = await groupOf(admin, booking.request_group_id)
  const pending = group ? await pendingInGroup(admin, group.id) : 1
  return canAskAnother(booking, group, pending)
}

// Who can be asked, each with what choosing them would do to the price. For tasks the
// price is always the same.
export async function getAskAnotherOptions(admin: Admin, booking: AskAnotherBooking): Promise<{ options: ReplacementOption[]; paidTotal: number }> {
  if (readSnapshot(booking.full_service)) {
    const { options, holding } = await getChainReplacementOptions(admin, booking)
    return { options, paidTotal: holding.heldTotal }
  }
  const paidTotal = booking.total_customer_charge ?? 0
  const cleaners = await getReplacementOptions(admin, booking)
  const same = { chargedPrice: Number(booking.charged_price ?? 0), difference: 0, extraCharge: 0, refund: 0, newTotal: paidTotal }
  return { options: cleaners.map((c) => ({ ...c, price: same })), paidTotal }
}

export async function askAnotherTidyPro(
  admin: Admin,
  input: { customerId: string; bookingId: string; tidyProId: string; expectedDifferenceCents: number }
): Promise<{ success: true } | { error: string; paymentFailed?: true }> {
  const booking = await loadAskAnotherBooking(admin, input.bookingId, input.customerId)
  if (!booking) return { error: 'Booking not found.' }
  if (!(await askAnotherState(admin, booking)) || booking.total_customer_charge == null) {
    return { error: 'This booking can no longer be sent to another Tidy Pro.' }
  }

  const fullService = readSnapshot(booking.full_service)
  // A cleaning is re-priced for whoever's chosen; Tidy Tasks keep the booking's
  // price, so only Tidy Pros whose add-on prices are no higher can be asked.
  const available = await getReplacementOptions(admin, booking, { anyPrice: fullService != null })
  const cleaner = available.find((c) => c.id === input.tidyProId)
  if (!cleaner) return { error: 'This Tidy Pro is no longer available. Please choose again.' }

  // What their request carries: their own price for a cleaning, otherwise the booking's.
  let request: {
    full_service: unknown
    pricing_breakdown: unknown
    customer_subtotal: number | null
    total_customer_charge: number
    charged_price: number | null
    cleaner_pay: number | null
    promo_discount: number | null
  }
  let difference = 0
  let extraCharge = 0
  let paymentMethodId: string | null = null
  if (fullService) {
    const holding = await chainHolding(booking)
    const price = (await priceReplacements(admin, booking, [cleaner.id], holding)).get(cleaner.id)
    if (!price) return { error: 'This Tidy Pro is no longer available. Please choose again.' }
    if (Math.round(price.difference * 100) !== input.expectedDifferenceCents) {
      return { error: 'This Tidy Pro’s price has changed. Please refresh the page to see it.' }
    }
    if (price.extraCharge > 0 && !holding.paymentMethodId) {
      return { error: 'We couldn’t find the card you booked with. Please contact us to choose this Tidy Pro.' }
    }
    difference = price.difference
    extraCharge = price.extraCharge
    paymentMethodId = holding.paymentMethodId
    request = {
      full_service: price.snapshot,
      pricing_breakdown: price.breakdown,
      customer_subtotal: price.breakdown.total_customer_charge,
      total_customer_charge: price.newTotal,
      charged_price: price.chargedPrice,
      cleaner_pay: price.cleanerPay,
      promo_discount: price.promoDiscount,
    }
  } else {
    if (input.expectedDifferenceCents !== 0) return { error: 'Please refresh the page and choose again.' }
    request = {
      full_service: booking.full_service,
      pricing_breakdown: booking.pricing_breakdown,
      customer_subtotal: booking.customer_subtotal,
      total_customer_charge: booking.total_customer_charge,
      charged_price: booking.charged_price,
      cleaner_pay: booking.cleaner_pay,
      promo_discount: booking.promo_discount,
    }
  }

  // The booking becomes the first request of a group, if it isn't one already.
  let groupId = booking.request_group_id
  let createdGroup = false
  if (!groupId) {
    const { data: group, error: groupError } = await admin
      .from('booking_request_groups')
      .insert({
        user_id: input.customerId,
        primary_booking_id: booking.id,
        stripe_payment_intent_id: booking.stripe_payment_intent_id!,
        amount_cents: Math.round(booking.total_customer_charge * 100),
      })
      .select('id')
      .single()
    if (groupError || !group) return { error: userFacingError(groupError, 'Something went wrong. Please try again.') }
    const { data: joined } = await admin
      .from('bookings')
      .update({ request_group_id: group.id })
      .eq('id', booking.id)
      .eq('status', 'pending')
      .is('request_group_id', null)
      .select('id')
    if (!joined?.length) {
      await admin.from('booking_request_groups').delete().eq('id', group.id)
      return { error: 'This booking just changed. Please refresh the page.' }
    }
    groupId = group.id
    createdGroup = true
  }

  const { data: inserted, error: insertError } = await admin
    .from('bookings')
    .insert({
      user_id: input.customerId,
      tidy_pro_id: cleaner.id,
      tidy_pro_name: cleaner.name,
      tidy_pro_photo_url: cleaner.photoUrl,
      scheduled_date: booking.scheduled_date,
      scheduled_time: booking.scheduled_time,
      time_zone: booking.time_zone,
      scheduled_location: booking.scheduled_location,
      estimated_duration_minutes: booking.estimated_duration_minutes,
      task_list: booking.task_list,
      pricing_version: booking.pricing_version,
      promo_code_id: booking.promo_code_id,
      tip: 0,
      will_provide_supplies: booking.will_provide_supplies,
      pets: booking.pets,
      notes: booking.notes,
      entry_instructions: booking.entry_instructions,
      ...copyHomeAccessColumns(booking),
      decision_status: 'pending',
      status: 'pending',
      tidy_pro_unread: true,
      stripe_payment_intent_id: booking.stripe_payment_intent_id,
      request_group_id: groupId,
      ...request,
    } as never)
    .select('id')
    .single()

  const undo = async (requestId: string | null) => {
    if (requestId) await admin.from('bookings').delete().eq('id', requestId).eq('status', 'pending')
    if (createdGroup) {
      await admin.from('bookings').update({ request_group_id: null }).eq('id', booking.id).eq('request_group_id', groupId!)
      await admin.from('booking_request_groups').delete().eq('id', groupId!)
    }
  }
  if (insertError || !inserted) {
    await undo(null)
    return { error: userFacingError(insertError, 'Something went wrong sending your request. Please try again.') }
  }

  // The first Tidy Pro may have accepted while this was being set up; if so, stop here.
  const { data: still } = await admin.from('bookings').select('status').eq('id', booking.id).maybeSingle()
  const { data: groupNow } = await admin.from('booking_request_groups').select('status').eq('id', groupId!).maybeSingle()
  const anyAccepted = await admin.from('bookings').select('id', { count: 'exact', head: true }).eq('request_group_id', groupId!).eq('decision_status', 'accepted')
  if (still?.status === 'scheduled' || groupNow?.status !== 'open' || (anyAccepted.count ?? 0) > 0) {
    await undo(inserted.id)
    return { error: 'Your booking was just accepted, so nothing was sent or charged.' }
  }

  // The money moves last, so anything above that fails leaves it untouched.
  if (extraCharge > 0) {
    const charged = await chargeDifference(admin, input.customerId, inserted.id, paymentMethodId!, { difference, extraCharge }, `ask-another-${inserted.id}`)
    if ('error' in charged) {
      await undo(inserted.id)
      return charged
    }
  }

  const snapshot = readSnapshot(request.full_service)
  const tasks = (booking.task_list as TidyTask[] | null) ?? []
  await admin.from('booking_tasks').insert([
    ...(snapshot ? checklistInsertRows(inserted.id, snapshot) : []),
    ...tasks.map((task) => ({
      booking_id: inserted.id,
      task_name: bookedTaskName(task),
      task_category: task.room,
      task_icon: task.room.toLowerCase(),
      is_completed: false,
    })),
  ] as never)

  const { data: profile } = await admin.from('profiles').select('first_name').eq('id', input.customerId).maybeSingle()
  const payload = notifyNewBookingRequest(
    profile?.first_name ?? 'A customer',
    inserted.id,
    fullServiceLabel(snapshot),
    respondWithinForSchedule(booking.scheduled_date, booking.scheduled_time, booking.time_zone)
  )
  const { data: tidyPro } = await admin.from('tidypro_profiles').select('phone, sms_consent').eq('id', cleaner.id).maybeSingle()
  if (canSendSms(tidyPro?.sms_consent ?? null, tidyPro?.phone ?? null)) await sendSmsForPayload(tidyPro!.phone!, payload).catch(() => {})
  await sendPushForPayload(cleaner.id, payload).catch(() => {})

  return { success: true }
}
