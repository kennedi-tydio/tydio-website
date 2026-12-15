import type { Metadata } from 'next'
import { messagePhotoUrl } from '@/lib/messagePhotos'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { canCall } from '@/lib/maskedCalls'
import { noShowReportableAt } from '@/lib/bookingTime'
import { isRecurrenceFrequency, recurrenceScheduleLabel } from '@/lib/recurrence'
import { listTaskAdditions } from '@/lib/bookingTaskAdditions'
import { CLEANER_CANCELLED_REASON, RESPONSE_EXPIRED_REASON, canRequestReplacements, customerCancelledNote, liveReplacementGroup } from '@/lib/bookingRequestGroups'
import { requestResponseTimes } from '@/lib/requestResponseWindow'
import { askAnotherState, loadAskAnotherBooking } from '@/lib/askAnotherTidyPro'
import type { TidyTask } from '@/app/dashboard/types'
import MessageThreadView, { type ChatMessage } from './MessageThreadView'
import { isBlockedBetween } from '@/lib/userBlocks'
import { readSnapshot } from '@/lib/fullServiceBooking'

export const metadata: Metadata = { title: 'Messages — Tydio' }

export default async function MessageThreadPage({
  params,
  searchParams,
}: {
  params: Promise<{ bookingId: string }>
  searchParams: Promise<{ from?: string }>
}) {
  const session = await getSession()
  if (!session || session.role !== 'USER') redirect('/login')

  const { bookingId } = await params
  // Set when the customer lands here straight from sending a booking request.
  const { from } = await searchParams

  const admin = createAdminClient()

  const { data: booking, error } = await admin
    .from('bookings')
    .select(
      'id, tidy_pro_id, tidy_pro_name, tidy_pro_photo_url, scheduled_date, scheduled_time, estimated_duration_minutes, task_list, will_provide_supplies, total_customer_charge, status, decision_status, progress_status, user_unread, request_group_id, scheduled_date, stripe_payment_intent_id, stripe_refund_id, cancelled_reason, time_zone, recurring_booking_id, full_service, created_at, response_window_started_at'
    )
    .eq('id', bookingId)
    .eq('user_id', session.profileId)
    .maybeSingle()

  if (error) throw new Error(`Failed to load booking: ${error.message}`)
  if (!booking) redirect('/dashboard/messages')

  // Everything below only reads, and none of it depends on the rest, so it all
  // runs at once: this page is reloaded every few seconds while it's open.
  const [, { data: series }, replacementGroup, { data: chatRows }, blocked, canAskAnother, taskAdditions] = await Promise.all([
    booking.user_unread ? admin.from('bookings').update({ user_unread: false }).eq('id', bookingId) : null,
    // A visit of a recurring booking repeats on the same weekday and time.
    booking.recurring_booking_id
      ? admin.from('recurring_bookings').select('frequency').eq('id', booking.recurring_booking_id).maybeSingle()
      : { data: null },
    liveReplacementGroup(admin, bookingId),
    admin
      .from('booking_messages')
      .select('id, sender_role, body, created_at, kind, proposed_date, proposed_time, proposal_status, photo_path')
      .eq('booking_id', bookingId)
      .order('created_at', { ascending: true }),
    isBlockedBetween(admin, session.profileId, booking.tidy_pro_id),
    // While waiting, the customer can send it to another Tidy Pro too (lib/askAnotherTidyPro).
    booking.status === 'pending'
      ? loadAskAnotherBooking(admin, booking.id, session.profileId).then(async (b) => b != null && (await askAnotherState(admin, b)))
      : false,
    listTaskAdditions(admin, booking.id),
  ])
  const recurrence =
    series && isRecurrenceFrequency(series.frequency) ? recurrenceScheduleLabel(series.frequency, booking.scheduled_date, booking.scheduled_time) : null

  const messages: ChatMessage[] =(chatRows ?? []).map((m) => ({
    id: m.id,
    senderRole: m.sender_role as 'USER' | 'TIDYPRO',
    body: m.body,
    photoUrl: m.photo_path ? messagePhotoUrl(m.id) : null,
    createdAt: m.created_at,
    proposal:
      m.kind === 'time_proposal' && m.proposed_date && m.proposed_time
        ? { date: m.proposed_date, time: m.proposed_time, status: m.proposal_status ?? 'pending' }
        : null,
  }))

  const snapshot = readSnapshot(booking.full_service)

  const responseTimes = booking.status === 'pending' ? requestResponseTimes(booking) : null
  const respondBy = responseTimes ? { deadlineMs: responseTimes.deadline.getTime(), handsBack: responseTimes.expiresAtDeadline } : null

  return (
    <MessageThreadView
      blocked={blocked}
      bookingId={booking.id}
      cleanerName={booking.tidy_pro_name ?? 'your Tidy Pro'}
      cleanerPhotoUrl={booking.tidy_pro_photo_url}
      canCall={!blocked && canCall(booking)}
      scheduledDate={booking.scheduled_date}
      scheduledTime={booking.scheduled_time}
      durationMinutes={booking.estimated_duration_minutes ?? 30}
      tasks={(booking.task_list as TidyTask[] | null) ?? []}
      fullService={snapshot ? { selection: { ...snapshot.selection, version: 1, step: 'notes' }, lines: snapshot.lines } : null}
      suppliesProvided={booking.will_provide_supplies ?? false}
      totalPrice={booking.total_customer_charge ?? 0}
      canChooseReplacements={canRequestReplacements(booking, replacementGroup != null)}
      replacesOneAtATime={booking.full_service != null}
      cleanerCancelled={booking.cancelled_reason === CLEANER_CANCELLED_REASON}
      responseExpired={booking.cancelled_reason === RESPONSE_EXPIRED_REASON}
      respondBy={respondBy}
      askAnotherHref={canAskAnother ? `/dashboard/bookings/${booking.id}/ask-another` : null}
      cancelledNote={customerCancelledNote(booking.cancelled_reason)}
      status={booking.status ?? 'pending'}
      decisionStatus={booking.decision_status}
      progressStatus={booking.progress_status}
      messages={messages}
      recurrence={recurrence}
      taskAdditions={taskAdditions.map((r) => ({
        id: r.id,
        tasks: r.tasks,
        status: r.status,
        amount: r.charge,
        newDurationMinutes: r.newDurationMinutes,
        applyToSeries: r.applyToSeries,
      }))}
      backHref={from === 'booking' ? '/dashboard' : '/dashboard/messages'}
      noShowReportableAtMs={noShowReportableAt(booking.scheduled_date, booking.scheduled_time, booking.time_zone)?.getTime() ?? null}
    />
  )
}
