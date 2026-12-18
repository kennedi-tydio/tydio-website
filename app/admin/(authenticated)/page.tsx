import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAvailableForBooking } from '@/lib/cleanerMatching'
import { withPushStatus } from '@/lib/pushRequirement'
import { bookingAllowedTidyProIds } from '@/lib/bookingAllowedTidyPros'
import { ACCEPTANCE_RATE_THRESHOLD, getAllAcceptanceStats, isAcceptanceRateLow } from '@/lib/acceptanceRate'
import { loadBookingParticipants } from '@/lib/adminUserBookingStats'
import { ACTIVE_USER_WINDOW_DAYS } from '@/lib/auth/session'
import { isFounderTestAccount } from '@/lib/privateTidyPros'
import { getAllResponseStats, needsResponseWarning } from '@/lib/responseStats'

// Approved Tidy Pros, and approved ones since paused, have been let into the app.
function isLetIn(cleanerStatus: string | null | undefined): boolean {
  return cleanerStatus === 'approved' || cleanerStatus === 'paused'
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

export default async function AdminOverviewPage() {
  const admin = createAdminClient()
  const sevenDaysAgo = daysAgoIso(7)

  const [
    { data: customers },
    { count: recentCount },
    { data: activationEvents },
    { data: unapprovedPros, error: tidyProWaitlistError },
    { data: approvedPros },
    { count: awayCount, error: awayError },
  ] = await Promise.all([
    admin.from('profiles').select('id, booking_access_status, suspended_at, banned_at, last_sign_in_at, created_at').eq('role', 'USER'),
    admin.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'USER').gte('created_at', sevenDaysAgo),
    admin.from('service_area_activation_events').select('*').order('created_at', { ascending: false }).limit(5),
    // Filtered down to the not-yet-approved ones below.
    admin
      .from('profiles')
      .select('id, tidypro_profiles(cleaner_status)')
      .eq('role', 'TIDYPRO')
      .neq('booking_access_status', 'denied')
      .is('suspended_at', null)
      .is('banned_at', null),
    // Prefiltered like customer search; isAvailableForBooking below applies the rest.
    admin
      .from('tidypro_profiles')
      .select('id, active_for_booking, cleaner_status, is_away, profile_photo_url, bio, availability, stripe_onboarding_completed, travel_radius_miles, services_provided, latitude, longitude')
      .eq('active_for_booking', true)
      .eq('cleaner_status', 'approved')
      .eq('is_away', false),
    // Tidy Pros who've set themselves to Away (same set as available=away on /admin/users).
    admin.from('tidypro_profiles').select('id', { count: 'exact', head: true }).eq('is_away', true),
  ])
  if (awayError) console.error('[Tydio] Counting away Tidy Pros failed:', awayError.message)

  // Every Tidy Pro not let into the app yet: still on the signup waitlist, or let in
  // but not yet approved as a cleaner. Denied, suspended and banned accounts aren't
  // waiting, so they're left out. Same set as the card's link (status=not_approved on
  // /admin/users). A failed count shows as "—" rather than a misleading 0.
  if (tidyProWaitlistError) console.error('[Tydio] Counting the Tidy Pro waitlist failed:', tidyProWaitlistError.message)
  const tidyProWaitlist = tidyProWaitlistError
    ? null
    : (unapprovedPros ?? []).filter((p) => {
        const tidyPro = Array.isArray(p.tidypro_profiles) ? p.tidypro_profiles[0] : p.tidypro_profiles
        return !isLetIn(tidyPro?.cleaner_status)
      }).length

  // A failed load shows as "—" rather than a misleading 0.
  const bookingParticipants = await loadBookingParticipants(admin).then(
    ({ customerIds, tidyProIds }) => ({ customers: customerIds.length, tidyPros: tidyProIds.length }),
    (err: Error) => {
      console.error('[Tydio] Counting customers who booked and Tidy Pros who accepted failed:', err.message)
      return null
    }
  )

  const lowAcceptanceCount = [...(await getAllAcceptanceStats(admin)).values()].filter(isAcceptanceRateLow).length
  // Tidy Pros warned of possible deactivation for their response rate or time (lib/responseStats);
  // listed on Reports. Banned Tidy Pros are no longer counted.
  const responseRiskCount = await (async () => {
    const atRisk = [...(await getAllResponseStats(admin)).entries()]
      .filter(([id, stats]) => !isFounderTestAccount(id) && needsResponseWarning(stats))
      .map(([id]) => id)
    if (atRisk.length === 0) return 0
    const { data } = await admin.from('profiles').select('id').in('id', atRisk).is('banned_at', null)
    return (data ?? []).length
  })().catch((err: Error) => {
    console.error('[Tydio] Counting Tidy Pros over the response warning line failed:', err.message)
    return null
  })

  const total = (customers ?? []).length
  const waitlisted = (customers ?? []).filter(u => u.booking_access_status === 'waitlisted').length
  // Waitlisted customers plus Tidy Pros not let in yet (status=all_waitlisted on /admin/users).
  const totalWaitlisted = tidyProWaitlist == null ? null : waitlisted + tidyProWaitlist
  // Active Tidy Pros: every onboarding step done and able to accept bookings right now,
  // the same rules customer search uses (lib/cleanerMatching). The founder's own test
  // Pros are left out. Same set as status=bookable on /admin/users.
  const activeTidyPros = (await withPushStatus(admin, approvedPros ?? []))
    .filter(isAvailableForBooking)
    .filter(p => !isFounderTestAccount(p.id)).length
  // Booking Allowed also needs a passed background check (status=booking_allowed on /admin/users).
  const bookingAllowed = (await bookingAllowedTidyProIds(admin)).length
  // Active Users: customers who signed in or created their account within the last 30
  // days (status=active on /admin/users). Banned accounts and the founder's test
  // account are left out.
  const signedInSince = daysAgoIso(ACTIVE_USER_WINDOW_DAYS)
  const activeUsers = (customers ?? []).filter(
    u =>
      ((!!u.last_sign_in_at && u.last_sign_in_at >= signedInSince) || u.created_at >= signedInSince) &&
      !u.banned_at &&
      !isFounderTestAccount(u.id)
  ).length

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900 mb-6">Overview</h1>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <StatCard label="Total Customers" value={total} href="/admin/users?role=USER&state=" />
        <StatCard label="Total Waitlisted" value={totalWaitlisted} color="amber" href="/admin/users?status=all_waitlisted&state=" />
        <StatCard
          label="Active Users"
          value={activeUsers}
          color="teal"
          href="/admin/users?status=active&state="
          note={`Customers who signed in or joined in the last ${ACTIVE_USER_WINDOW_DAYS} days`}
        />
        <StatCard
          label="Active Tidy Pros"
          value={activeTidyPros}
          color="teal"
          href="/admin/users?role=TIDYPRO&status=bookable&state="
          note="Finished onboarding and can accept bookings"
        />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard label="New Users (7d)" value={recentCount ?? 0} color="teal" href="/admin/users?role=USER&joined=7&state=" />
        <StatCard label="Tidy Pro Waitlist" value={tidyProWaitlist} color="amber" href="/admin/users?role=TIDYPRO&status=not_approved&state=" />
        <StatCard label="Tidy Pros Away" value={awayError ? null : awayCount ?? 0} color="amber" href="/admin/users?role=TIDYPRO&available=away&state=" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8 -mt-4">
        <StatCard label="Booking Allowed" value={bookingAllowed} color="teal" href="/admin/users?role=TIDYPRO&status=booking_allowed&state=" />
        <StatCard
          label={`Tidy Pros Below ${Math.round(ACCEPTANCE_RATE_THRESHOLD * 100)}% Acceptance`}
          value={lowAcceptanceCount}
          color="amber"
          href="/admin/users?role=TIDYPRO&acceptance=low&state="
        />
        <StatCard
          label="Tidy Pros at Risk: Response Rate / Time"
          value={responseRiskCount}
          color="amber"
          href="/admin/reports#response-metrics"
        />
        <BookingParticipantsCard counts={bookingParticipants} />
      </div>

      {(activationEvents ?? []).length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 text-sm">Recent Activations</h2>
          </div>
          <ul className="divide-y divide-slate-50">
            {(activationEvents ?? []).map(event => (
              <li key={event.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-800">
                    {event.previous_status} → {event.new_status}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {event.users_notified_count} users notified
                  </p>
                </div>
                <p className="text-xs text-slate-400 flex-shrink-0">
                  {new Date(event.created_at).toLocaleDateString()}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function BookingParticipantsCard({ counts }: { counts: { customers: number; tidyPros: number } | null }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm col-span-2">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Bookings So Far</p>
      <div className="grid grid-cols-2 gap-4">
        <Link href="/admin/users?status=booked&state=" className="block rounded-lg hover:bg-slate-50 transition-colors">
          <p className="text-3xl font-bold" style={{ color: 'var(--color-brand)' }}>
            {counts?.customers ?? '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">customers have booked</p>
        </Link>
        <Link href="/admin/users?status=accepted_booking&state=" className="block rounded-lg hover:bg-slate-50 transition-colors">
          <p className="text-3xl font-bold" style={{ color: 'var(--color-brand)' }}>
            {counts?.tidyPros ?? '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">Tidy Pros have accepted a booking</p>
        </Link>
      </div>
    </div>
  )
}

function StatCard({
  label,
  value,
  color,
  href,
  note,
}: {
  label: string
  value: number | null
  color?: 'teal' | 'amber'
  href: string
  note?: string
}) {
  const valueColor =
    color === 'teal' ? 'var(--color-brand)' : color === 'amber' ? '#f59e0b' : '#1a2332'
  return (
    <Link
      href={href}
      className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm hover:border-slate-200 hover:shadow-md transition-all block"
    >
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">{label}</p>
      <p className="text-3xl font-bold" style={{ color: valueColor }}>
        {value ?? '—'}
      </p>
      {note && <p className="text-xs text-slate-400 mt-1">{note}</p>}
    </Link>
  )
}
