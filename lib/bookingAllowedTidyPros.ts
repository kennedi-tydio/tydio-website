import type { createAdminClient } from '@/lib/supabase/admin'
import { isAvailableForBooking } from '@/lib/cleanerMatching'
import { withPushStatus } from '@/lib/pushRequirement'

// Tidy Pros the admin dashboard counts as "Booking Allowed": every onboarding step
// done (the rules customer search uses, lib/cleanerMatching) AND a passed background
// check. booking_access_status alone isn't enough: a Tidy Pro gets booking_allowed as
// soon as they're taken off the signup waitlist, before onboarding or their check.
export async function bookingAllowedTidyProIds(admin: ReturnType<typeof createAdminClient>): Promise<string[]> {
  const { data: pros, error: prosError } = await admin
    .from('tidypro_profiles')
    .select('id, active_for_booking, cleaner_status, is_away, profile_photo_url, bio, availability, stripe_onboarding_completed, travel_radius_miles, services_provided, latitude, longitude')
    .eq('active_for_booking', true)
    .eq('cleaner_status', 'approved')
    .eq('is_away', false)
  if (prosError) throw new Error(`Failed to load Tidy Pro availability: ${prosError.message}`)
  const bookableIds = (await withPushStatus(admin, pros ?? [])).filter(isAvailableForBooking).map((p) => p.id)
  if (!bookableIds.length) return []

  const { data: passed, error: checksError } = await admin
    .from('background_checks')
    .select('pro_id')
    .eq('status', 'passed')
    .in('pro_id', bookableIds)
  if (checksError) throw new Error(`Failed to load background checks: ${checksError.message}`)
  const passedIds = new Set((passed ?? []).map((c) => c.pro_id))
  return bookableIds.filter((id) => passedIds.has(id))
}
