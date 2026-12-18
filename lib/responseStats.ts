import type { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>

// A Tidy Pro's average response time and response rate (migration 116). Shown on their
// profile (customers, their own preview, admin) and in admin, and used to put Tidy Pros
// who respond poorly or are rated low at the end of search results (rankingPenalty).
//
// Response rate: of the requests they were sent, the share they answered (accepted,
// declined, or suggested another time) before their time ran out. Requests the customer
// canceled or another Tidy Pro took first don't count either way.
// Response time: the average time from a request being sent to their first answer, over
// answered requests only. Requests that expired are left out of it (they count against
// the response rate instead).

export type ResponseStats = {
  answered: number
  unanswered: number
  // Answers with a known time. Accepts from before migration 116 have none.
  timed: number
  avgMinutes: number | null
}

export const NO_RESPONSE_STATS: ResponseStats = { answered: 0, unanswered: 0, timed: 0, avgMinutes: null }

export const NO_RESPONSE_HISTORY = 'No response history'

export function hasResponseHistory(stats: ResponseStats): boolean {
  return stats.answered + stats.unanswered > 0
}

export function responseRate(stats: ResponseStats): number | null {
  const total = stats.answered + stats.unanswered
  return total === 0 ? null : stats.answered / total
}

// Whole percent, rounded down, so 79.9% never reads as "80%" while being ranked as low.
export function formatResponseRate(stats: ResponseStats): string | null {
  const rate = responseRate(stats)
  return rate == null ? null : `${Math.floor(rate * 100)}%`
}

// "Under 1 min", "4 min", "1 hr", "1.5 hrs", "2 days". The plain average: answers in 1
// hour and 2 hours read "1.5 hrs".
export function formatResponseTime(stats: ResponseStats): string | null {
  if (stats.timed === 0 || stats.avgMinutes == null) return null
  const minutes = Math.max(0, stats.avgMinutes)
  if (minutes < 1) return 'Under 1 min'
  if (Math.round(minutes) < 60) return `${Math.round(minutes)} min`
  const hours = oneDecimal(minutes / 60)
  if (hours < 24) return hours === 1 ? '1 hr' : `${hours} hrs`
  const days = oneDecimal(minutes / 60 / 24)
  return days === 1 ? '1 day' : `${days} days`
}

function oneDecimal(n: number): number {
  return Math.round(n * 10) / 10
}

// ── Low metrics: search ranking and the Tidy Pro's warning ──
// Response: below this rate, or slower than this on average. One set of lines for both:
// a Tidy Pro below either is warned of possible deactivation on their Messages tab, listed
// on the admin's Reports tab, and listed after other Tidy Pros in search. Judged from their
// first request.
export const LOW_RESPONSE_RATE = 0.8
export const SLOW_RESPONSE_MINUTES = 60
// Kept for the warning's wording; the same lines as above.
export const WARN_RESPONSE_RATE = LOW_RESPONSE_RATE
export const WARN_RESPONSE_MINUTES = SLOW_RESPONSE_MINUTES

// Rating: below this, once there are enough reviews that one bad review doesn't bury a
// new Tidy Pro. Only affects search order.
export const LOW_RATING = 4.5
export const MIN_REVIEWS_FOR_RANKING = 3

export function isResponseRateLow(stats: ResponseStats): boolean {
  const rate = responseRate(stats)
  return rate != null && rate < LOW_RESPONSE_RATE
}

export function isResponseSlow(stats: ResponseStats): boolean {
  return stats.timed > 0 && stats.avgMinutes != null && stats.avgMinutes > SLOW_RESPONSE_MINUTES
}

export function isRatingLow(rating: number, reviewCount: number): boolean {
  return reviewCount >= MIN_REVIEWS_FOR_RANKING && rating < LOW_RATING
}

export function needsResponseWarning(stats: ResponseStats): boolean {
  return isResponseRateLow(stats) || isResponseSlow(stats)
}

// Which response lines they've crossed, for the admin's Reports tab. Empty when none.
export function responseWarningReasons(stats: ResponseStats): string[] {
  const reasons: string[] = []
  if (isResponseRateLow(stats)) reasons.push(`Response rate below ${Math.round(LOW_RESPONSE_RATE * 100)}%`)
  if (isResponseSlow(stats)) reasons.push(`Average response time over ${SLOW_RESPONSE_MINUTES / 60} hour`)
  return reasons
}

// 0 for a Tidy Pro in good standing; 1 for low response metrics or a low rating; 2 for
// both. Search results are ordered by this first, then by distance (findAvailableCleaners),
// and lists re-sorted another way (by price) keep it first too.
export function rankingPenalty(stats: ResponseStats, rating: number, reviewCount: number): number {
  return (needsResponseWarning(stats) ? 1 : 0) + (isRatingLow(rating, reviewCount) ? 1 : 0)
}

// Why a Tidy Pro is listed lower in search. Empty when they aren't.
export function rankingReasons(stats: ResponseStats, rating: number, reviewCount: number): string[] {
  const reasons = responseWarningReasons(stats)
  if (isRatingLow(rating, reviewCount)) reasons.push(`Rating below ${LOW_RATING.toFixed(1)}`)
  return reasons
}

// ── Loading ──────────────────────────────────────────────
type StatsRow = {
  tidy_pro_id: string
  answered_count: number
  unanswered_count: number
  timed_count: number
  avg_response_minutes: number | null
}

const COLUMNS = 'tidy_pro_id, answered_count, unanswered_count, timed_count, avg_response_minutes'

function fromRow(row: StatsRow): ResponseStats {
  return {
    answered: row.answered_count,
    unanswered: row.unanswered_count,
    timed: row.timed_count,
    avgMinutes: row.avg_response_minutes == null ? null : Number(row.avg_response_minutes),
  }
}

export async function getResponseStats(admin: Admin, proIds: string[]): Promise<Map<string, ResponseStats>> {
  const byId = new Map<string, ResponseStats>()
  if (proIds.length === 0) return byId
  const { data, error } = await admin.from('tidypro_response_stats').select(COLUMNS).in('tidy_pro_id', proIds)
  if (error) throw new Error(`Failed to load response stats: ${error.message}`)
  for (const row of (data ?? []) as StatsRow[]) byId.set(row.tidy_pro_id, fromRow(row))
  return byId
}

export async function getAllResponseStats(admin: Admin): Promise<Map<string, ResponseStats>> {
  const { data, error } = await admin.from('tidypro_response_stats').select(COLUMNS)
  if (error) throw new Error(`Failed to load response stats: ${error.message}`)
  return new Map(((data ?? []) as StatsRow[]).map((row) => [row.tidy_pro_id, fromRow(row)]))
}

export async function getResponseStatsFor(admin: Admin, proId: string): Promise<ResponseStats> {
  return (await getResponseStats(admin, [proId])).get(proId) ?? NO_RESPONSE_STATS
}

// Records when the Tidy Pro first answered a request: accepting, declining or suggesting
// another time. Only the first answer counts, so a later one never moves it. Never throws:
// a failure here only loses the timing, not the answer.
export async function markRequestAnswered(admin: Admin, bookingId: string, at: Date = new Date()): Promise<void> {
  const { error } = await admin
    .from('bookings')
    .update({ responded_at: at.toISOString() })
    .eq('id', bookingId)
    .is('responded_at', null)
  if (error) console.error('Recording response time failed', bookingId, error.message)
}
