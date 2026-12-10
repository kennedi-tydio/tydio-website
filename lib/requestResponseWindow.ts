import { ACCEPTANCE_CUTOFF_MINUTES, DEFAULT_BOOKING_TIME_ZONE, bookingStartInstant } from '@/lib/bookingTime'

// How long a Tidy Pro has to accept or decline a request (migration 112). It depends on
// how far off the booking was when the request was sent:
//   under 24 hours → 2 hours, 24 to 48 hours → 6 hours, over 48 hours → 12 hours.
// Halfway through, and again shortly before the end, the Tidy Pro is reminded. When it
// runs out, the request ends as if they had declined it, and the customer can choose a
// replacement (endPendingRequest in lib/tidyProCancellation).
//
// A request never runs past the acceptance cutoff an hour before the booking starts: the
// window is cut short there, and the booking is canceled and refunded at the cutoff as
// before (expireUnacceptedBookings), not handed back for replacements.
//
// Every request is its own bookings row, inserted when it's sent (replacement rounds too),
// so its time starts at the row's created_at. Requests already waiting when this went live
// start from then instead (response_window_started_at, set by migration 112).

const MINUTE = 60_000
const HOUR = 60 * MINUTE

export const FINAL_REMINDER_MINUTES = 30

export function responseWindowMinutes(sentAt: Date, startAt: Date): number {
  const lead = startAt.getTime() - sentAt.getTime()
  if (lead < 24 * HOUR) return 2 * 60
  if (lead <= 48 * HOUR) return 6 * 60
  return 12 * 60
}

export type ResponseTimes = {
  // When the Tidy Pro's time is up: the end of their window, or the acceptance cutoff
  // if that comes first.
  deadline: Date
  // True when the deadline is the end of their window, so the request is handed back to
  // the customer then. False when it's the acceptance cutoff instead.
  expiresAtDeadline: boolean
  halfwayReminderAt: Date
  finalReminderAt: Date
}

export function responseTimes(sentAt: Date, startAt: Date): ResponseTimes {
  const windowEnd = sentAt.getTime() + responseWindowMinutes(sentAt, startAt) * MINUTE
  const cutoff = startAt.getTime() - ACCEPTANCE_CUTOFF_MINUTES * MINUTE
  const deadline = Math.min(windowEnd, cutoff)
  const span = Math.max(0, deadline - sentAt.getTime())
  return {
    deadline: new Date(deadline),
    expiresAtDeadline: windowEnd < cutoff,
    halfwayReminderAt: new Date(sentAt.getTime() + span / 2),
    // 30 minutes before, or a quarter of the way from the end if the time is that short.
    finalReminderAt: new Date(deadline - Math.min(FINAL_REMINDER_MINUTES * MINUTE, span / 4)),
  }
}

// "6 hours", "1 hour", "45 minutes": how long is left, for messages to the Tidy Pro.
// Rounded to the nearest 5 minutes under an hour, else to the nearest half hour.
export function durationLabel(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / MINUTE))
  if (minutes < 60) {
    const m = Math.max(5, Math.round(minutes / 5) * 5)
    return m === 60 ? '1 hour' : `${m} minutes`
  }
  const hours = Math.round((minutes / 60) * 2) / 2
  return hours === 1 ? '1 hour' : `${hours} hours`
}

// How long a request just sent gives the Tidy Pro, as words.
export function respondWithinLabel(sentAt: Date, startAt: Date): string {
  return durationLabel(responseTimes(sentAt, startAt).deadline.getTime() - sentAt.getTime())
}

// The same, from a booking's stored schedule; null without one.
export function respondWithinForSchedule(date: string | null, time: string | null, timeZone: string | null, sentAt: Date = new Date()): string | null {
  if (!date || !time) return null
  return respondWithinLabel(sentAt, bookingStartInstant(date, time, timeZone ?? DEFAULT_BOOKING_TIME_ZONE))
}

export type PendingRequestTiming = {
  created_at: string
  response_window_started_at?: string | null
  scheduled_date: string | null
  scheduled_time: string | null
  time_zone: string | null
  response_reminder_sent_at?: string | null
  response_final_reminder_sent_at?: string | null
}

export function requestResponseTimes(booking: PendingRequestTiming): ResponseTimes | null {
  if (!booking.scheduled_date || !booking.scheduled_time) return null
  const startAt = bookingStartInstant(booking.scheduled_date, booking.scheduled_time, booking.time_zone ?? DEFAULT_BOOKING_TIME_ZONE)
  return responseTimes(new Date(booking.response_window_started_at ?? booking.created_at), startAt)
}

export type ResponseAction = 'wait' | 'halfway_reminder' | 'final_reminder' | 'expire'

// What's due now for a pending request. A Tidy Pro who has suggested another time has
// answered, so nothing happens while the customer considers it. Reminders the cron ran
// too late for are skipped rather than sent together.
export function nextResponseAction(
  booking: PendingRequestTiming,
  now: Date,
  { hasPendingProposal = false }: { hasPendingProposal?: boolean } = {}
): ResponseAction {
  if (hasPendingProposal) return 'wait'
  const times = requestResponseTimes(booking)
  if (!times) return 'wait'
  const t = now.getTime()

  if (t >= times.deadline.getTime()) return times.expiresAtDeadline ? 'expire' : 'wait'
  if (t >= times.finalReminderAt.getTime()) return booking.response_final_reminder_sent_at ? 'wait' : 'final_reminder'
  if (t >= times.halfwayReminderAt.getTime() && !booking.response_reminder_sent_at) return 'halfway_reminder'
  return 'wait'
}
