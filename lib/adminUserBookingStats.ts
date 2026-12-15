import type { createAdminClient } from '@/lib/supabase/admin'
import { REQUEST_FILLED_REASON } from '@/lib/bookingRequestGroups'
import { isFounderTestAccount } from '@/lib/privateTidyPros'

type Admin = ReturnType<typeof createAdminClient>

// Per-user booking counts for the admin Users table.
//
// Customers: one request is one charge. A request sent to several Tidy Pros (or re-sent
// after a decline) is several booking rows sharing a payment, so rows are grouped by
// payment, then request group, then booking id, and each group counts once.
// Tidy Pros: every booking row addressed to them is a request they received.
//
// Refunds are the ones the app recorded on the booking (stripe_refund_id). Refunds made
// only in Stripe's dashboard aren't on the booking; the Refunds page lists those.

export type UserBookingStats = { requests: number; pending: number; completed: number; refunds: number }

export const NO_BOOKING_STATS: UserBookingStats = { requests: 0, pending: 0, completed: 0, refunds: 0 }

export type BookingStatsRow = {
  id: string
  user_id: string
  tidy_pro_id: string | null
  status: string | null
  decision_status: string | null
  request_group_id: string | null
  stripe_payment_intent_id: string | null
  stripe_refund_id: string | null
  cancelled_reason: string | null
}

function requestKey(b: BookingStatsRow): string {
  return b.stripe_payment_intent_id ?? b.request_group_id ?? b.id
}

export function customerBookingStats(rows: BookingStatsRow[]): Map<string, UserBookingStats> {
  const groups = new Map<string, { userId: string; rows: BookingStatsRow[] }>()
  for (const b of rows) {
    const key = `${b.user_id}:${requestKey(b)}`
    const group = groups.get(key) ?? { userId: b.user_id, rows: [] }
    group.rows.push(b)
    groups.set(key, group)
  }

  const stats = new Map<string, UserBookingStats>()
  for (const { userId, rows: group } of groups.values()) {
    const s = stats.get(userId) ?? { ...NO_BOOKING_STATS }
    s.requests += 1
    if (group.some((b) => b.status === 'completed')) s.completed += 1
    // Still waiting on a Tidy Pro: some copy is pending and none has been taken.
    else if (group.some((b) => b.status === 'pending') && !group.some((b) => b.status === 'scheduled')) s.pending += 1
    if (group.some((b) => b.stripe_refund_id)) s.refunds += 1
    stats.set(userId, s)
  }
  return stats
}

export function tidyProBookingStats(rows: BookingStatsRow[]): Map<string, UserBookingStats> {
  const stats = new Map<string, UserBookingStats>()
  for (const b of rows) {
    if (!b.tidy_pro_id) continue
    const s = stats.get(b.tidy_pro_id) ?? { ...NO_BOOKING_STATS }
    s.requests += 1
    if (b.status === 'pending') s.pending += 1
    if (b.status === 'completed') s.completed += 1
    // Only jobs this Pro actually took; a request someone else filled isn't theirs.
    if (b.stripe_refund_id && b.decision_status === 'accepted' && b.cancelled_reason !== REQUEST_FILLED_REASON) s.refunds += 1
    stats.set(b.tidy_pro_id, s)
  }
  return stats
}

const COLUMNS = 'id, user_id, tidy_pro_id, status, decision_status, request_group_id, stripe_payment_intent_id, stripe_refund_id, cancelled_reason'
const PAGE = 1000

async function loadAll(admin: Admin, column: 'user_id' | 'tidy_pro_id', ids: string[]): Promise<BookingStatsRow[]> {
  if (ids.length === 0) return []
  const rows: BookingStatsRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from('bookings').select(COLUMNS).in(column, ids).order('id').range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as BookingStatsRow[]))
    if (!data || data.length < PAGE) return rows
  }
}

export async function loadUserBookingStats(
  admin: Admin,
  customerIds: string[],
  tidyProIds: string[]
): Promise<Map<string, UserBookingStats>> {
  const [customerRows, proRows] = await Promise.all([loadAll(admin, 'user_id', customerIds), loadAll(admin, 'tidy_pro_id', tidyProIds)])
  return new Map([...customerBookingStats(customerRows), ...tidyProBookingStats(proRows)])
}

// Overview card: how many customers have sent at least one booking request, and how
// many Tidy Pros have accepted at least one (decision_status 'accepted', whatever
// happened to the booking afterwards). Bookings involving the founder's test accounts
// (lib/privateTidyPros) are left out on both sides.
export type BookingParticipantRow = { user_id: string | null; tidy_pro_id: string | null; decision_status: string | null }

export type BookingParticipants = { customerIds: string[]; tidyProIds: string[] }

export function bookingParticipants(rows: BookingParticipantRow[]): BookingParticipants {
  const customers = new Set<string>()
  const tidyPros = new Set<string>()
  for (const b of rows) {
    if (isFounderTestAccount(b.user_id) || isFounderTestAccount(b.tidy_pro_id)) continue
    if (b.user_id) customers.add(b.user_id)
    if (b.tidy_pro_id && b.decision_status === 'accepted') tidyPros.add(b.tidy_pro_id)
  }
  return { customerIds: [...customers], tidyProIds: [...tidyPros] }
}

export function bookingParticipantCounts(rows: BookingParticipantRow[]): { customers: number; tidyPros: number } {
  const { customerIds, tidyProIds } = bookingParticipants(rows)
  return { customers: customerIds.length, tidyPros: tidyProIds.length }
}

// The people behind the Overview's Bookings So Far card; /admin/users lists the same
// sets (status=booked, status=accepted_booking).
export async function loadBookingParticipants(admin: Admin): Promise<BookingParticipants> {
  const rows: BookingParticipantRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('bookings')
      .select('user_id, tidy_pro_id, decision_status')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as BookingParticipantRow[]))
    if (!data || data.length < PAGE) break
  }
  return bookingParticipants(rows)
}
