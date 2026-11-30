import { shiftDateISO } from '@/lib/bookingTime'

// How often a recurring booking repeats. Pure helpers, safe on the client; the series
// itself lives in lib/recurringBookings.

// A recurrence is stored as a short string (booking_drafts.recurrence_frequency,
// quote_requests.recurrence_frequency, recurring_bookings.frequency):
//   w<N>:<days>  every N weeks (1–8) on those weekdays, 0 = Sunday, e.g. "w1:1,4"
//   d<N>         every N days (1–6), e.g. "d1"
// The original three values still work, on the weekday of the date they're read with:
//   weekly = w1, biweekly = w2, every_4_weeks = w4.
export type RecurrenceFrequency = string

export const LEGACY_FREQUENCIES = ['weekly', 'biweekly', 'every_4_weeks'] as const
export const MAX_WEEK_INTERVAL = 8
export const MAX_DAY_INTERVAL = 6

export type RecurrenceRule =
  | { unit: 'week'; interval: number; weekdays: number[] }
  | { unit: 'day'; interval: number }

// Each next visit is booked this many days ahead, so the Tidy Pro has time to accept.
export const RECURRING_LEAD_DAYS = 7

const WEEK_RULE = /^w([1-8]):([0-6](?:,[0-6]){0,6})$/
const DAY_RULE = /^d([1-6])$/

export function isRecurrenceFrequency(value: unknown): value is RecurrenceFrequency {
  if (typeof value !== 'string') return false
  if ((LEGACY_FREQUENCIES as readonly string[]).includes(value)) return true
  if (DAY_RULE.test(value)) return true
  const week = WEEK_RULE.exec(value)
  if (!week) return false
  const days = week[2].split(',')
  return new Set(days).size === days.length
}

function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

// `anchorDate` gives the weekday of the original three values (any visit of the series).
export function parseRecurrence(frequency: RecurrenceFrequency, anchorDate: string | null): RecurrenceRule {
  const day = DAY_RULE.exec(frequency)
  if (day) return { unit: 'day', interval: Number(day[1]) }
  const week = WEEK_RULE.exec(frequency)
  if (week) {
    const weekdays = [...new Set(week[2].split(',').map(Number))].sort((a, b) => a - b)
    return { unit: 'week', interval: Number(week[1]), weekdays }
  }
  const interval = frequency === 'biweekly' ? 2 : frequency === 'every_4_weeks' ? 4 : 1
  return { unit: 'week', interval, weekdays: anchorDate ? [weekdayOf(anchorDate)] : [] }
}

export function encodeRecurrence(rule: RecurrenceRule): RecurrenceFrequency {
  if (rule.unit === 'day') return `d${rule.interval}`
  return `w${rule.interval}:${[...new Set(rule.weekdays)].sort((a, b) => a - b).join(',')}`
}

// Whether a first visit on `date` fits the rule: a week rule has to include its weekday.
export function includesDate(frequency: RecurrenceFrequency, date: string): boolean {
  const rule = parseRecurrence(frequency, date)
  return rule.unit === 'day' || rule.weekdays.includes(weekdayOf(date))
}

// The rule for a series starting on `date`: a week rule always includes that date's weekday
// (the first visit is on it). The original three values come back as week rules.
export function fitRecurrenceToDate(frequency: RecurrenceFrequency, date: string): RecurrenceFrequency {
  const rule = parseRecurrence(frequency, date)
  if (rule.unit === 'day') return encodeRecurrence(rule)
  return encodeRecurrence({ ...rule, weekdays: [...rule.weekdays, weekdayOf(date)] })
}

// Every weekday a series starting on `date` has visits on (0 = Sunday). Every N days
// (N from 1 to 6) lands on every day of the week sooner or later.
export function recurrenceWeekdays(frequency: RecurrenceFrequency, date: string): number[] {
  const rule = parseRecurrence(fitRecurrenceToDate(frequency, date), date)
  return rule.unit === 'day' ? [0, 1, 2, 3, 4, 5, 6] : rule.weekdays
}

export function weekdayOfDate(date: string): number {
  return weekdayOf(date)
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

// "Sunday" for one day, "Mon & Thu" for more.
function weekdayNames(weekdays: number[]): string {
  return weekdays.length === 1 ? WEEKDAYS[weekdays[0]] : joinNames(weekdays.map((d) => WEEKDAYS_SHORT[d]))
}

function clockLabel(time: string): string {
  const [hour, minute] = time.split(':').map(Number)
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`
}

// How often, without the time, e.g. "Every 2 weeks" or "Every week on Mon & Thu".
export function recurrenceLabel(frequency: RecurrenceFrequency): string {
  if (frequency === 'weekly') return 'Every week'
  if (frequency === 'biweekly') return 'Every 2 weeks'
  if (frequency === 'every_4_weeks') return 'Every 4 weeks'
  const rule = parseRecurrence(frequency, null)
  if (rule.unit === 'day') return rule.interval === 1 ? 'Every day' : `Every ${rule.interval} days`
  const every = rule.interval === 1 ? 'Every week' : `Every ${rule.interval} weeks`
  return `${every} on ${weekdayNames(rule.weekdays)}`
}

// With the days and time, e.g. "Every Sunday at 9:00 AM" or "Every other Mon & Thu at
// 9:00 AM". `date` is any visit of the series (the weekday of the original three values).
// Falls back to recurrenceLabel when the date or time is unknown.
export function recurrenceScheduleLabel(frequency: RecurrenceFrequency, date: string | null, time: string | null): string {
  if (!date || !time) return recurrenceLabel(frequency)
  const clock = clockLabel(time)
  const rule = parseRecurrence(frequency, date)
  if (rule.unit === 'day') return rule.interval === 1 ? `Every day at ${clock}` : `Every ${rule.interval} days at ${clock}`
  const days = weekdayNames(rule.weekdays)
  if (rule.interval === 1) return `Every ${days} at ${clock}`
  if (rule.interval === 2) return `Every other ${days} at ${clock}`
  return `Every ${rule.interval} weeks on ${days} at ${clock}`
}

// One visit, e.g. "Sun, Nov 29 · 9:00 AM".
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function occurrenceLabel(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d))
  return `${SHORT_WEEKDAYS[day.getUTCDay()]}, ${SHORT_MONTHS[day.getUTCMonth()]} ${day.getUTCDate()} · ${clockLabel(time)}`
}

// The visit after the one on `date`. A week rule goes to the next chosen weekday later
// that week (weeks start on Sunday), or else to the first chosen weekday of the week N
// weeks on. Works from the last visit alone, so a series only has to keep its next date.
export function nextVisitDate(date: string, frequency: RecurrenceFrequency): string {
  const rule = parseRecurrence(frequency, date)
  if (rule.unit === 'day') return shiftDateISO(date, rule.interval)
  const today = weekdayOf(date)
  const weekdays = rule.weekdays.length > 0 ? rule.weekdays : [today]
  const later = weekdays.find((d) => d > today)
  if (later != null) return shiftDateISO(date, later - today)
  return shiftDateISO(date, 7 - today + weekdays[0] + 7 * (rule.interval - 1))
}

// Whether the visit on `nextDate` should be booked now.
export function isVisitDue(nextDate: string, todayISO: string): boolean {
  return nextDate <= shiftDateISO(todayISO, RECURRING_LEAD_DAYS)
}

// ── Paying for visits of an accepted series (see lib/recurringPayments) ──
// The Tidy Pro accepts the whole series with its first visit, so each later visit goes
// on their schedule unpaid, and the card is charged this long before it starts.
export const RECURRING_CHARGE_DAYS_BEFORE = 3
// A failed charge is tried again this often until the cutoff.
export const RECURRING_RETRY_HOURS = 24
// Still unpaid this close to the start, the visit is suspended: the customer has to pay
// and choose a new date, or it's canceled at its original start.
export const RECURRING_PAYMENT_CUTOFF_HOURS = 24

const HOUR_MS = 60 * 60 * 1000

export function recurringPaymentDueAt(start: Date): Date {
  return new Date(start.getTime() - RECURRING_CHARGE_DAYS_BEFORE * 24 * HOUR_MS)
}

export function recurringPaymentCutoff(start: Date): Date {
  return new Date(start.getTime() - RECURRING_PAYMENT_CUTOFF_HOURS * HOUR_MS)
}

export type UnpaidVisitState = {
  start: Date
  paymentDueAt: Date
  attemptedAt: Date | null
  suspended: boolean
}

// What the scheduled job does with an unpaid visit right now:
//   cancel   its start time came with it still unpaid
//   wait     suspended (the customer has to act), or not due to be tried yet
//   charge   due: the first try, a retry a day after the last, or the last try at the cutoff
export function unpaidVisitAction(visit: UnpaidVisitState, now: Date): 'cancel' | 'wait' | 'charge' {
  if (now.getTime() >= visit.start.getTime()) return 'cancel'
  if (visit.suspended) return 'wait'
  if (now.getTime() < visit.paymentDueAt.getTime()) return 'wait'
  if (!visit.attemptedAt) return 'charge'
  const cutoff = recurringPaymentCutoff(visit.start)
  if (now.getTime() >= cutoff.getTime() && visit.attemptedAt.getTime() < cutoff.getTime()) return 'charge'
  return now.getTime() - visit.attemptedAt.getTime() >= RECURRING_RETRY_HOURS * HOUR_MS ? 'charge' : 'wait'
}

// After a failed try: suspended once the cutoff has come.
export function shouldSuspendUnpaidVisit(start: Date, now: Date): boolean {
  return now.getTime() >= recurringPaymentCutoff(start).getTime()
}
