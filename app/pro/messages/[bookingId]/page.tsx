import { canSeeAccessDetails, homeAccessForPro, readHomeAccess } from '@/lib/homeAccess'
import type { Metadata } from 'next'
import { messagePhotoUrl } from '@/lib/messagePhotos'
import { redirect } from 'next/navigation'
import { isRecurrenceFrequency, recurrenceScheduleLabel } from '@/lib/recurrence'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { CLEANER_CANCELLED_REASON, cleanerCancelledNote } from '@/lib/bookingRequestGroups'
import { haversineDistanceMiles } from '@/lib/cleanerMatching'
import { canCall } from '@/lib/maskedCalls'
import { bookingStartInstant, scheduleForViewer } from '@/lib/bookingTime'
import { requestResponseTimes } from '@/lib/requestResponseWindow'
import type { ScheduledLocation } from '@/app/book/schedule/actions'
import type { TidyTask } from '@/app/dashboard/types'
import ProMessageThreadView, { type ChatMessage } from './ProMessageThreadView'
import { signedTaskPhotoUrls } from '@/lib/customerTaskPhotos'
import { getPendingTaskAddition, listTaskAdditions } from '@/lib/bookingTaskAdditions'
import { readSnapshot } from '@/lib/fullServiceBooking'
import { isBlockedBetween } from '@/lib/userBlocks'
import { bookedSquareFootage, squareFootageLabel } from '@/lib/squareFootage'
import { resolveLocationSquareFootage } from '@/app/dashboard/taskPricing'

export const metadata: Metadata = { title: 'Messages — Tydio' }

// The parts of a booking's Standard / Deep Cleaning the Tidy Pro is shown.
function proFullService(raw: unknown) {
  const snapshot = readSnapshot(raw)
  return snapshot ? { selection: { ...snapshot.selection, version: 1 as const, step: 'notes' as const }, lines: snapshot.lines } : null
}

export default async function ProMessageThreadPage({
  params,
}: {
  params: Promise<{ bookingId: string }>
}) {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') redirect('/login')

  const { bookingId } = await params

  const admin = createAdminClient()

  const { data: booking, error } = await admin
    .from('bookings')
    .select(
      'id, user_id, tidy_pro_id, scheduled_date, scheduled_time, scheduled_location, estimated_duration_minutes, task_list, full_service, pets, notes, entry_instructions, entry_methods, entry_method_details, occupancy, cleaner_marked_complete_at, suspended_for_upcharge_at, suspended_for_payment_at, will_provide_supplies, cleaner_pay, status, decision_status, progress_status, tidy_pro_unread, cancelled_reason, time_zone, recurring_booking_id, payment_due_at, pricing_breakdown, created_at, response_window_started_at'
    )
    .eq('id', bookingId)
    .eq('tidy_pro_id', session.profileId)
    .maybeSingle()

  if (error) throw new Error(`Failed to load booking: ${error.message}`)
  if (!booking) redirect('/pro/messages')

  const location = booking.scheduled_location as ScheduledLocation | null
  const tasks = (booking.task_list as TidyTask[] | null) ?? []

  // Everything below only reads (bar clearing the unread flag), and none of it
  // depends on the rest, so it all runs at once: this page is reloaded every few
  // seconds while it's open.
  const [
    ,
    { data: customerProfile },
    { data: myStats },
    { data: chatRows },
    squareFootage,
    { data: series },
    pendingAddition,
    blocked,
    photoUrls,
    taskAdditionHistory,
  ] = await Promise.all([
    booking.tidy_pro_unread ? admin.from('bookings').update({ tidy_pro_unread: false }).eq('id', bookingId) : null,
    admin.from('profiles').select('first_name, last_name, photo_url').eq('id', booking.user_id).maybeSingle(),
    admin.from('tidypro_profiles').select('latitude, longitude, time_zone').eq('id', session.profileId).maybeSingle(),
    admin
      .from('booking_messages')
      .select('id, sender_role, body, created_at, kind, proposed_date, proposed_time, proposal_status, photo_path')
      .eq('booking_id', bookingId)
      .order('created_at', { ascending: true }),
    // The home's size, so the Tidy Pro knows how big the place is before accepting.
    bookedSquareFootage(booking.full_service, booking.pricing_breakdown) ?? resolveLocationSquareFootage(admin, booking.user_id, location),
    booking.recurring_booking_id
      ? admin.from('recurring_bookings').select('frequency, tidy_pro_id, status').eq('id', booking.recurring_booking_id).maybeSingle()
      : { data: null },
    // The customer asking to add tasks to this booking (see lib/bookingTaskAdditions).
    booking.status === 'scheduled' ? getPendingTaskAddition(admin, booking.id) : null,
    isBlockedBetween(admin, booking.user_id, session.profileId),
    signedTaskPhotoUrls(admin, tasks),
    listTaskAdditions(admin, booking.id),
  ])
  const taskAdditionPhotoUrls = pendingAddition ? await signedTaskPhotoUrls(admin, pendingAddition.tasks) : {}

  const schedule = scheduleForViewer(booking.scheduled_date, booking.scheduled_time, booking.time_zone, myStats?.time_zone ?? null)

  const messages: ChatMessage[] = (chatRows ?? []).map((m) => {
    // Suggested times are stored in the booking's time zone; show them in the cleaner's.
    const proposed =
      m.kind === 'time_proposal' && m.proposed_date && m.proposed_time
        ? scheduleForViewer(m.proposed_date, m.proposed_time, booking.time_zone, myStats?.time_zone ?? null)
        : null
    return {
      id: m.id,
      senderRole: m.sender_role as 'USER' | 'TIDYPRO',
      body: m.body,
      photoUrl: m.photo_path ? messagePhotoUrl(m.id) : null,
      createdAt: m.created_at,
      proposal: proposed ? { date: proposed.date, time: proposed.time, status: m.proposal_status ?? 'pending' } : null,
    }
  })

  const distanceMiles =
    location?.latitude != null && location?.longitude != null && myStats?.latitude != null && myStats?.longitude != null
      ? haversineDistanceMiles(
          { latitude: location.latitude, longitude: location.longitude },
          { latitude: myStats.latitude, longitude: myStats.longitude }
        )
      : null

  const addressLabel =
    location?.type === 'address' ? location.label : location?.type === 'current_location' ? 'Current Location' : null
  const addressLine = location?.type === 'address' ? location.line : null
  const customerName = [customerProfile?.first_name, customerProfile?.last_name].filter(Boolean).join(' ') || 'the customer'

  // A visit of a recurring booking. "mine" while this Tidy Pro still has the series, so
  // they can drop all of it, not just this visit.
  const recurrence =
    series && isRecurrenceFrequency(series.frequency)
      ? {
          label: recurrenceScheduleLabel(series.frequency, booking.scheduled_date, booking.scheduled_time),
          mine: series.status === 'active' && series.tidy_pro_id === session.profileId,
          unpaid: booking.payment_due_at != null,
        }
      : null

  const responseTimes = booking.status === 'pending' ? requestResponseTimes(booking) : null
  const respondBy = responseTimes ? { deadlineMs: responseTimes.deadline.getTime(), handsBack: responseTimes.expiresAtDeadline } : null

  return (
    <ProMessageThreadView
      blocked={blocked}
      taskAddition={
        pendingAddition
          ? {
              id: pendingAddition.id,
              tasks: pendingAddition.tasks,
              extraPay: pendingAddition.cleanerPay,
              newDurationMinutes: pendingAddition.newDurationMinutes,
              applyToSeries: pendingAddition.applyToSeries,
            }
          : null
      }
      taskAdditionPhotoUrls={taskAdditionPhotoUrls}
      taskAdditionHistory={taskAdditionHistory.map((r) => ({
        id: r.id,
        tasks: r.tasks,
        status: r.status,
        amount: r.cleanerPay,
        applyToSeries: r.applyToSeries,
      }))}
      bookingId={booking.id}
      customerName={customerName}
      customerPhotoUrl={customerProfile?.photo_url ?? null}
      canCall={!blocked && canCall({ ...booking, tidy_pro_id: session.profileId })}
      scheduledDate={schedule.date}
      scheduledTime={schedule.time}
      startsAtMs={
        booking.scheduled_date && booking.scheduled_time
          ? bookingStartInstant(booking.scheduled_date, booking.scheduled_time, booking.time_zone).getTime()
          : null
      }
      customerLocalTime={schedule.converted ? booking.scheduled_time : null}
      durationMinutes={booking.estimated_duration_minutes ?? 30}
      distanceMiles={distanceMiles}
      addressLabel={addressLabel}
      addressLine={addressLine}
      homeSize={squareFootageLabel(squareFootage)}
      tasks={tasks}
      fullService={proFullService(booking.full_service)}
      photoUrls={photoUrls}
      pets={booking.pets}
      notes={booking.notes}
      homeAccess={homeAccessForPro(readHomeAccess(booking), booking.entry_instructions, canSeeAccessDetails(booking, session.profileId))}
      suppliesProvided={booking.will_provide_supplies ?? false}
      payout={booking.cleaner_pay ?? 0}
      status={booking.status ?? 'pending'}
      cancelledNote={cleanerCancelledNote(booking.cancelled_reason)}
      cancelledByMe={booking.cancelled_reason === CLEANER_CANCELLED_REASON}
      decisionStatus={booking.decision_status}
      respondBy={respondBy}
      progressStatus={booking.progress_status}
      messages={messages}
      recurrence={recurrence}
    />
  )
}
