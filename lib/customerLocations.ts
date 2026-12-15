import type { createAdminClient } from '@/lib/supabase/admin'
import { MAX_TRAVEL_RADIUS_MILES } from './cleanerMatching'
import { customersNearPro, type CustomerPoint } from './prosNearZip'
import { zipCoordinatesFor } from './zipCoordinates'

type Admin = ReturnType<typeof createAdminClient>

// Every customer (not suspended or banned) placed at their ZIP's center: their signup
// ZIP, else their saved address's. Used for "customers in area" on the admin Users page
// and in Tidy Pro onboarding reminders. Paged because PostgREST caps a response at
// 1,000 rows.
export async function customerPoints(admin: Admin): Promise<CustomerPoint[]> {
  const customers: { id: string; name: string; zip: string | null }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from('profiles')
      .select('id, first_name, last_name, zip_code')
      .eq('role', 'USER')
      .is('suspended_at', null)
      .is('banned_at', null)
      .order('id')
      .range(from, from + 999)
    if (error) throw new Error(`Failed to load customer locations: ${error.message}`)
    for (const c of data) customers.push({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') || 'Customer', zip: c.zip_code })
    if (data.length < 1000) break
  }
  const missingZip = customers.filter((c) => !zipCoordinatesFor(c.zip)).map((c) => c.id)
  const savedZip = new Map<string, string>()
  for (let i = 0; i < missingZip.length; i += 200) {
    const { data, error } = await admin
      .from('user_addresses')
      .select('user_id, zip_code')
      .in('user_id', missingZip.slice(i, i + 200))
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true })
    if (error) throw new Error(`Failed to load customer addresses: ${error.message}`)
    for (const a of data) if (a.zip_code && !savedZip.has(a.user_id)) savedZip.set(a.user_id, a.zip_code)
  }
  return customers.flatMap((c) => {
    const point = zipCoordinatesFor(c.zip) ?? zipCoordinatesFor(savedZip.get(c.id))
    return point ? [{ id: c.id, name: c.name, ...point }] : []
  })
}

// How many customers live within a Tidy Pro's travel radius, measured as on the admin
// Users page: from their saved address, else their ZIP's center (Tidy Pro profile's,
// else account's); their radius, else the most they could choose. null when there's
// nowhere to measure from.
export function customersInAreaCount(
  pro: { id: string; latitude: number | null; longitude: number | null; zip_code?: string | null; travel_radius_miles: number | null },
  accountZip: string | null | undefined,
  customers: CustomerPoint[]
): number | null {
  const point =
    pro.latitude != null && pro.longitude != null
      ? { latitude: pro.latitude, longitude: pro.longitude }
      : zipCoordinatesFor(pro.zip_code || accountZip || null)
  if (!point) return null
  return customersNearPro({ id: pro.id, ...point, radiusMiles: pro.travel_radius_miles ?? MAX_TRAVEL_RADIUS_MILES }, customers).length
}
