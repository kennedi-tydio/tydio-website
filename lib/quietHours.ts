// Quiet hours, in the customer's local time: from 9 p.m. to 9 a.m. Used by booking
// recovery (lib/bookingRecovery) and to hold back the "choose a replacement" text to a
// customer (lib/customerNotifications).

export const QUIET_START_HOUR = 21
export const QUIET_END_HOUR = 9
// Used when a zone is missing or not one Intl knows.
export const DEFAULT_QUIET_HOURS_TIME_ZONE = 'America/New_York'

const MINUTE = 60_000

export function localHour(now: Date, timeZone: string): number {
  const read = (tz: string) =>
    Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).formatToParts(now).find((p) => p.type === 'hour')?.value)
  try {
    return read(timeZone)
  } catch {
    return read(DEFAULT_QUIET_HOURS_TIME_ZONE)
  }
}

export function inQuietHours(now: Date, timeZone: string): boolean {
  const hour = localHour(now, timeZone)
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR
}

// The first moment from `now` that isn't in quiet hours where they are.
export function firstSendableTime(now: Date, timeZone: string): Date {
  let t = now.getTime()
  for (let i = 0; i < 24 * 12 && inQuietHours(new Date(t), timeZone); i++) t += 5 * MINUTE
  return new Date(t)
}
